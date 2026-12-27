'use strict';
/*
 * WebGL2 renderer for Sunset Squadron.
 * World space: x east, y up (sea level is 0), z north. The camera has a position
 * and a right/up/forward basis. A point at (X, Y, Z) in camera space lands on
 * screen at (cx + F*X/Z, cy - F*Y/Z); the game's HUD uses the same formula.
 */
const GFX = (() => {
  let gl, cv, hdr, W = 1, H = 1, rw = 1, rh = 1, quality = 1, slow = 0, fast = 0;
  let prog = {}, mesh = {}, tex = {}, fbo = {}, quadVao, mission = null, sunDir, sunCol, exposure = 1, cover = 0.5;
  let clock = 0, prevView = null;
  const prevModels = new WeakMap();

  /* ================= shaders ================= */
  const FULL_VS = `#version 300 es
  out vec2 vUv;
  void main(){ vec2 p = vec2(gl_VertexID==1?3.:-1., gl_VertexID==2?3.:-1.); vUv = p*.5+.5; gl_Position = vec4(p,0,1); }`;

  const COMMON = `
  const float PI = 3.14159265;
  vec2 equirect(vec3 d){ return vec2(atan(d.x,d.z)/(2.*PI)+.5, asin(clamp(d.y,-1.,1.))/PI+.5); }
  float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233)))*43758.5453); }`;

  // Single-scattering atmosphere (Rayleigh + Mie), baked once per mission.
  const SKY_FS = `#version 300 es
  precision highp float;
  in vec2 vUv; out vec4 o;
  uniform vec3 uSun, uDim; uniform float uMie;
  ${COMMON}
  const float RE = 6371e3, RA = 6471e3;
  const vec3 BR = vec3(5.8e-6, 13.5e-6, 33.1e-6);
  const float HR = 8000., HM = 1200.;
  float exitDist(vec3 o_, vec3 d, float r){ float b = dot(o_,d), c = dot(o_,o_)-r*r; return -b + sqrt(max(0.,b*b-c)); }
  vec3 scatter(vec3 d){
    vec3 org = vec3(0., RE+500., 0.);
    float ds = exitDist(org,d,RA)/24., odR = 0., odM = 0.;
    vec3 sr = vec3(0), sm = vec3(0);
    for(int i=0;i<24;i++){
      vec3 p = org + d*(float(i)+.5)*ds;
      float h = length(p)-RE, dr = exp(-h/HR)*ds, dm = exp(-h/HM)*ds;
      odR += dr; odM += dm;
      float ls = exitDist(p,uSun,RA)/8., lr = 0., lm = 0.; bool lit = true;
      for(int j=0;j<8;j++){
        vec3 q = p + uSun*(float(j)+.5)*ls; float hq = length(q)-RE;
        if(hq<0.){ lit=false; break; }
        lr += exp(-hq/HR)*ls; lm += exp(-hq/HM)*ls;
      }
      if(!lit) continue;
      vec3 t = exp(-(BR*(odR+lr) + uMie*1.1*(odM+lm)));
      sr += t*dr; sm += t*dm;
    }
    float mu = dot(d,uSun), g = .76;
    float pr = 3./(16.*PI)*(1.+mu*mu);
    float pm = 3./(8.*PI)*((1.-g*g)*(1.+mu*mu))/((2.+g*g)*pow(1.+g*g-2.*g*mu,1.5));
    return 22.*(sr*BR*pr + sm*uMie*pm);
  }
  void main(){
    float az = (vUv.x-.5)*2.*PI, el = (vUv.y-.5)*PI;
    vec3 d = vec3(cos(el)*sin(az), sin(el), cos(el)*cos(az));
    vec3 c = scatter(normalize(vec3(d.x, max(d.y,.003), d.z)));
    // below the horizon the environment is dim ocean, for reflections and bounce light
    if(d.y<0.) c = mix(c, c*vec3(.08,.13,.2)+vec3(.004,.01,.02), smoothstep(0.,.12,-d.y));
    o = vec4(c*uDim,1);
  }`;

  // World-space ray through a screen pixel.
  const RAY = `
  uniform vec2 uRes, uC; uniform float uF; uniform vec3 uCam, uR, uU, uW;
  vec3 viewRay(vec2 uv){
    vec2 q = vec2(uv.x, 1.-uv.y)*uRes - uC;
    return normalize(uR*q.x - uU*q.y + uW*uF);
  }`;

  const CLOUD_FS = `#version 300 es
  precision highp float; precision highp sampler3D;
  in vec2 vUv; out vec4 o;
  uniform sampler3D uNoise; uniform sampler2D uEnv;
  uniform vec3 uSun, uSunCol; uniform float uCover, uTime;
  ${COMMON} ${RAY}
  const float BASE = 1300., TOP = 2100.;
  float density(vec3 p, bool fine){
    float h = (p.y-BASE)/(TOP-BASE);
    if(h<0.||h>1.) return 0.;
    vec3 q = vec3(p.x + uTime*6., p.y, p.z);
    float n = texture(uNoise, q/4200.).r;
    if(fine) n -= (1.-texture(uNoise, q/820. + vec3(0,uTime*.008,0)).g)*.18;
    float shape = smoothstep(0.,.18,h)*smoothstep(1.,.45,h);
    return clamp((n*shape - (1.-uCover))*3.2, 0., 1.);
  }
  void main(){
    vec3 d = viewRay(vUv);
    o = vec4(0);
    if(d.y<=.012) return;
    float t0 = (BASE-uCam.y)/d.y, t1 = min((TOP-uCam.y)/d.y, t0+3200.);
    const int N = 36;
    float ds = (t1-t0)/float(N), t = t0 + ds*hash(gl_FragCoord.xy);
    float trans = 1., mu = dot(d,uSun);
    float phase = mix(.55/pow(1.36-1.2*mu,1.5)*.25, .12, .4);
    vec3 amb = textureLod(uEnv, vec2(.5,.85), 6.).rgb, col = vec3(0);
    for(int i=0;i<N && trans>.03;i++, t+=ds){
      vec3 p = uCam + d*t;
      float dens = density(p, true);
      if(dens<=0.) continue;
      float shade = 0.;
      for(int j=1;j<=4;j++) shade += density(p + uSun*float(j*j)*14., false)*float(j)*16.;
      vec3 light = uSunCol*phase*exp(-shade*.032) + amb*(.5+.7*(p.y-BASE)/(TOP-BASE));
      float a = 1.-exp(-dens*ds*.014);
      col += trans*a*light; trans *= 1.-a;
    }
    float fade = exp(-max(0.,t0-4500.)/11000.);
    o = vec4(col*fade, (1.-trans)*fade);
  }`;

  const BG_FS = `#version 300 es
  precision highp float;
  in vec2 vUv;
  layout(location=0) out vec4 o; layout(location=1) out vec4 oVel;
  uniform sampler2D uEnv, uCloud;
  uniform vec3 uSun, uSunCol, uPrevCam, uPrevR, uPrevU, uPrevW; uniform float uTime; uniform vec2 uPrevC;
  ${COMMON} ${RAY}
  float vn(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
    return mix(mix(hash(i),hash(i+vec2(1,0)),f.x), mix(hash(i+vec2(0,1)),hash(i+1.),f.x), f.y); }
  float waves(vec2 p){
    float h = 0., a = 7., f = .011; mat2 m = mat2(.8,.6,-.6,.8);
    for(int i=0;i<4;i++){ h += a*(1.-abs(vn(p*f + uTime*(.25+float(i)*.12))*2.-1.)); p = m*p; a*=.48; f*=2.15; }
    return h;
  }
  void main(){
    vec3 d = viewRay(vUv), col; vec3 P = uCam + d*40000.;
    if(d.y<-.002){
      float t = uCam.y/-d.y; P = uCam + d*t;
      vec2 p = P.xz;
      float e = 3., h = waves(p);
      float amp = exp(-t/2600.);
      vec3 n = normalize(vec3(-(waves(p+vec2(e,0))-h)/e*amp, 1., -(waves(p+vec2(0,e))-h)/e*amp));
      vec3 v = -d, r = reflect(d,n); r.y = abs(r.y);
      float fres = .02 + .98*pow(1.-max(dot(n,v),0.), 5.);
      vec3 deep = vec3(.004,.022,.035)*(length(uSunCol)*.35+.4);
      col = mix(deep, textureLod(uEnv, equirect(r), 1.5).rgb, fres);
      vec3 hv = normalize(v+uSun);
      col += uSunCol*pow(max(dot(n,hv),0.), mix(90.,500.,amp))*fres*1.4;
      col += vec3(.6)*smoothstep(10.5,13.,h)*amp*.18*(uSunCol.g+.3);
      vec3 haze = textureLod(uEnv, equirect(normalize(vec3(d.x,.01,d.z))), 0.).rgb;
      col = mix(col, haze, 1.-exp(-t/9000.));
    } else {
      col = textureLod(uEnv, equirect(d), 0.).rgb;
      col += uSunCol*6.*smoothstep(.99955,.99975,dot(d,uSun));
      vec4 c = texture(uCloud, vUv);
      col = col*(1.-c.a) + c.rgb;
    }
    // where was this point on screen last frame?
    vec3 Q = P - uPrevCam;
    float qz = dot(Q,uPrevW);
    vec2 vel = vec2(0);
    if(qz>1.){
      vec2 prev = uPrevC + uF*vec2(dot(Q,uPrevR), -dot(Q,uPrevU))/qz;
      vel = vec2(vUv.x - prev.x/uRes.x, vUv.y - (1.-prev.y/uRes.y))*.7;
    }
    o = vec4(col,1); oVel = vec4(vel*4.+.5, 0, 1);
  }`;

  const PROJECT = `
  uniform vec2 uRes, uC; uniform float uF; uniform vec3 uCam, uR, uU, uW;
  vec4 projectAt(vec3 world, vec3 cam, vec3 R, vec3 U, vec3 W, vec2 c){
    vec3 d = world - cam, r = vec3(dot(d,R), dot(d,U), dot(d,W));
    const float n=4., f=30000.;
    return vec4(2.*uF/uRes.x*r.x + (2.*c.x/uRes.x-1.)*r.z,
                2.*uF/uRes.y*r.y + (1.-2.*c.y/uRes.y)*r.z,
                (f+n)/(f-n)*r.z - 2.*f*n/(f-n), r.z);
  }`;

  const MESH_VS = `#version 300 es
  layout(location=0) in vec3 aPos; layout(location=1) in vec3 aNor; layout(location=2) in vec2 aUv; layout(location=3) in float aMat;
  uniform mat4 uModel, uPrevModel; uniform vec3 uPrevCam, uPrevR, uPrevU, uPrevW; uniform vec2 uPrevC;
  out vec3 vW, vN; out vec2 vUv; out vec4 vNow, vPrev; flat out int vMat;
  ${PROJECT}
  void main(){
    vec4 w = uModel*vec4(aPos,1);
    vW = w.xyz; vN = mat3(uModel)*aNor; vUv = aUv; vMat = int(aMat+.5);
    vNow = projectAt(w.xyz, uCam, uR, uU, uW, uC);
    vPrev = projectAt((uPrevModel*vec4(aPos,1)).xyz, uPrevCam, uPrevR, uPrevU, uPrevW, uPrevC);
    gl_Position = vNow;
  }`;

  // Metallic/roughness PBR (GGX + Smith + Schlick) lit by the sun and the baked sky.
  const MESH_FS = `#version 300 es
  precision highp float;
  in vec3 vW, vN; in vec2 vUv; in vec4 vNow, vPrev; flat in int vMat;
  layout(location=0) out vec4 o; layout(location=1) out vec4 oVel;
  uniform sampler2D uEnv, uAlbedo, uNormal, uOrm;
  uniform vec3 uSun, uSunCol, uCam; uniform vec3 uTint[6]; uniform float uFlash;
  ${COMMON}
  vec3 bumped(vec3 N, vec3 p, vec2 uv){
    vec3 dp1 = dFdx(p), dp2 = dFdy(p); vec2 du1 = dFdx(uv), du2 = dFdy(uv);
    vec3 a = cross(dp2,N), b = cross(N,dp1);
    vec3 T = a*du1.x + b*du2.x, B = a*du1.y + b*du2.y;
    float s = inversesqrt(max(max(dot(T,T), dot(B,B)), 1e-12));
    vec3 m = texture(uNormal, uv).xyz*2.-1.;
    return normalize(mat3(T*s, B*s, N)*m);
  }
  void main(){
    vec3 V = normalize(uCam - vW), N = normalize(vN);
    if(dot(N,V)<0.) N = normalize(N - 2.*dot(N,V)*V*.5);
    N = bumped(N, vW, vUv);
    vec3 albedo = texture(uAlbedo, vUv).rgb; albedo = albedo*albedo*uTint[vMat];
    vec3 orm = texture(uOrm, vUv).rgb;
    float ao = orm.r, rough = orm.g, metal = orm.b;
    if(vMat==3){ rough = .06; metal = 1.; albedo = uTint[3]; }           // canopy
    if(vMat==5){ rough = .34; metal = 1.; }                              // nozzles
    rough = clamp(rough, .05, 1.);
    vec3 F0 = mix(vec3(.04), albedo, metal);
    float NV = max(dot(N,V), 1e-3), a = rough*rough;
    vec3 col = vec3(0);
    // the sun, plus a soft fill from behind the camera so silhouettes stay readable
    for(int i=0;i<2;i++){
      vec3 L = i==0 ? uSun : normalize(vec3(-.35,.8,-.5));
      vec3 lc = i==0 ? uSunCol*2.6 : vec3(.35,.42,.55);
      vec3 Hv = normalize(L+V);
      float NL = max(dot(N,L),0.), NH = max(dot(N,Hv),0.), VH = max(dot(V,Hv),0.);
      float den = NH*NH*(a*a-1.)+1., D = a*a/(PI*den*den);
      float k = (rough+1.)*(rough+1.)/8.;
      float G = NV/(NV*(1.-k)+k) * NL/(NL*(1.-k)+k);
      vec3 Fr = F0 + (1.-F0)*pow(1.-VH,5.);
      vec3 spec = D*G*Fr/max(4.*NV*NL, 1e-3);
      col += ((1.-Fr)*(1.-metal)*albedo/PI + spec)*lc*NL;
    }
    vec3 R = reflect(-V,N);
    vec3 Fe = F0 + (max(vec3(1.-rough),F0)-F0)*pow(1.-NV,5.);
    vec3 irr = textureLod(uEnv, equirect(N), 7.).rgb;
    vec3 pre = textureLod(uEnv, equirect(R), rough*7.).rgb;
    col += ao*((1.-Fe)*(1.-metal)*albedo*irr + Fe*pre);
    col = mix(col, vec3(3.), uFlash);
    o = vec4(col,1);
    vec2 vel = (vNow.xy/vNow.w - vPrev.xy/vPrev.w)*.5;
    oVel = vec4(vel*4.+.5, 0, 1);
  }`;

  /* GPU particles: the CPU writes spawn data once; position, size, colour
     and motion stretch are all evaluated here from the particle's age. */
  const PART_VS = `#version 300 es
  layout(location=0) in vec3 aPos; layout(location=1) in vec3 aVel; layout(location=2) in vec4 aTime; layout(location=3) in vec2 aKind;
  uniform float uClock; uniform vec3 uBackCam;
  out vec2 vQ; out vec4 vCol; flat out int vType;
  ${PROJECT}
  vec3 at(float t, float drag, float grav){
    float k = drag>0. ? (1.-exp(-drag*t))/drag : t;
    return aPos + aVel*k + vec3(0, grav*t*t*.5, 0);
  }
  void main(){
    float birth=aTime.x, life=aTime.y, t=uClock-birth;
    int type = int(aKind.x+.5); float seed = aKind.y;
    if(t<0. || t>life){ gl_Position = vec4(2,2,2,1); vQ=vec2(0); vCol=vec4(0); vType=0; return; }
    float u = t/life;
    float drag = type==1 ? 1.6 : type==0 ? 2.4 : 0.;
    // type 7 is rain: thin, faint streaks
    float grav = type==2 ? -90. : type==1 ? 7. : type==3 ? -30. : 0.;
    vec3 p = at(t,drag,grav), q = at(max(0.,t-.022),drag,grav);
    vec4 c = projectAt(p,uCam,uR,uU,uW,uC), c2 = projectAt(q,uBackCam,uR,uU,uW,uC);
    float size = mix(aTime.z, aTime.w, u) * (.8+.4*seed);
    vec2 corner = vec2(gl_VertexID&1, gl_VertexID>>1)*2.-1.;
    vQ = corner; vType = type;
    float hr = uF*size/max(c.w,1.);                       // half size in pixels
    hr = min(hr, uRes.x*.22);
    vec2 dpx = (c.xy/c.w - c2.xy/max(c2.w,1.))*.5*uRes;    // motion over one shutter
    float len = min(length(dpx), uRes.x*.09);
    vec2 dir = len>.5 ? normalize(dpx) : vec2(1,0), side = vec2(-dir.y,dir.x);
    vec2 off = dir*corner.x*(hr+len*.5) + side*corner.y*hr - dir*len*.5;
    c.xy += off*2./uRes*c.w;
    gl_Position = c.w>4. ? c : vec4(2,2,2,1);
    float fade = 1.-u;
    if(type==0) vCol = vec4(mix(mix(vec3(9,7,3), vec3(5,1.6,.25), min(1.,u*2.5)), vec3(.7,.08,.03), max(0.,u*2.-1.)), fade);
    else if(type==1) vCol = vec4(vec3(.36,.34,.37)*(.7+.5*seed), fade*.5*min(1.,u*8.));
    else if(type==2) vCol = vec4(vec3(8,4.5,1.2), fade);
    else if(type==3) vCol = vec4(vec3(8,5,2), min(1.,fade*2.));
    else if(type==4) vCol = vec4(vec3(2.2,4.5,11), fade*.8);   // afterburner core
    else if(type==5) vCol = vec4(vec3(9,7,2), 1.);             // tracer
    else if(type==7) vCol = vec4(vec3(.35,.45,.65), .4);        // rain
    else vCol = vec4(vec3(9,.5,.3), fade);                     // hostile exhaust
    vCol.a *= smoothstep(4.,40.,c.w);
  }`;

  const PART_FS = `#version 300 es
  precision highp float;
  in vec2 vQ; in vec4 vCol; flat in int vType;
  layout(location=0) out vec4 o;
  void main(){
    float r = dot(vQ,vQ);
    float a = vType==5 ? max(0.,1.-abs(vQ.y)) : max(0.,1.-r);
    a *= a*vCol.a;
    // premultiplied: alpha 0 adds light (fire), alpha > 0 occludes (smoke)
    o = vec4(vCol.rgb*a, vType==1 ? a : 0.);
  }`;

  // Per-pixel motion blur, bloom, ACES tone map.
  const POST_FS = `#version 300 es
  precision highp float;
  in vec2 vUv; out vec4 o;
  uniform sampler2D uColor, uVel; uniform float uExposure, uBlur, uHit;
  ${COMMON}
  vec3 aces(vec3 x){ return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14), 0., 1.); }
  void main(){
    vec2 vel = (textureLod(uVel,vUv,0.).xy - .5)/4. * uBlur;
    float l = length(vel); if(l>.06) vel *= .06/l;
    vec3 c = vec3(0);
    float j = hash(gl_FragCoord.xy)-.5;
    for(int i=0;i<10;i++) c += textureLod(uColor, vUv - vel*((float(i)+j)/9.-.5), 0.).rgb;
    c /= 10.;
    vec3 bloom = vec3(0);
    for(int i=3;i<=6;i++){
      vec2 e = vec2(1.)/vec2(textureSize(uColor,i));
      vec3 b = vec3(0);
      for(int k=0;k<4;k++) b += textureLod(uColor, vUv + e*(vec2(k&1,k>>1)-.5), float(i)).rgb;
      bloom += max(b*.25 - 1.1/uExposure, 0.);
    }
    c += bloom*.06;
    c = aces(c*uExposure);
    c = pow(c, vec3(1./2.2));
    vec2 d = vUv-.5;
    c *= 1. - dot(d,d)*.45;
    c = mix(c, vec3(.8,.05,.05), uHit*dot(d,d)*2.);
    o = vec4(c + j/255., 1);
  }`;

  /* ================= procedural geometry ================= */
  const sub = (a, b) => [a[0]-b[0], a[1]-b[1], a[2]-b[2]];
  const cross = (a, b) => [a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0]];
  const norm = v => { const l = Math.hypot(...v) || 1; return [v[0]/l, v[1]/l, v[2]/l]; };

  class Builder {
    constructor() { this.v = []; }
    vert(p, n, uv, m) { this.v.push(p[0], p[1], p[2], n[0], n[1], n[2], uv[0], uv[1], m); }
    // flat triangle whose normal points away from `inside`
    tri(a, b, c, inside, m, uvf) {
      let n = norm(cross(sub(b, a), sub(c, a)));
      const mid = [(a[0]+b[0]+c[0])/3, (a[1]+b[1]+c[1])/3, (a[2]+b[2]+c[2])/3], out = sub(mid, inside);
      if (n[0]*out[0] + n[1]*out[1] + n[2]*out[2] < 0) n = [-n[0], -n[1], -n[2]];
      const an = n.map(Math.abs);
      const uv = uvf || (p => an[1] >= an[0] && an[1] >= an[2] ? [p[0]*2.2, p[2]*2.2] : an[0] >= an[2] ? [p[2]*2.2, p[1]*2.2] : [p[0]*2.2, p[1]*2.2]);
      for (const p of [a, b, c]) this.vert(p, n, uv(p), m);
    }
    // convex polygon prism between two matching outlines
    prism(top, bottom, m, sideM = m, uvTop) {
      const all = top.concat(bottom), c = [0, 1, 2].map(i => all.reduce((s, p) => s + p[i], 0) / all.length);
      for (let i = 1; i < top.length - 1; i++) {
        this.tri(top[0], top[i], top[i+1], c, m, uvTop);
        this.tri(bottom[0], bottom[i], bottom[i+1], c, sideM);
      }
      for (let i = 0; i < top.length; i++) {
        const j = (i + 1) % top.length;
        this.tri(top[i], top[j], bottom[j], c, sideM);
        this.tri(top[i], bottom[j], bottom[i], c, sideM);
      }
    }
    // smooth surface lofted through superellipse cross-sections [z, halfW, halfH, yCentre, xCentre]
    loft(rings, m, seg = 20, pow = 0.8, cap = null) {
      const pt = (r, k) => {
        const a = k / seg * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
        return [(r[4] || 0) + Math.sign(c) * Math.abs(c) ** pow * r[1], r[3] + Math.sign(s) * Math.abs(s) ** pow * r[2], r[0]];
      };
      const nrm = (i, k) => {
        const along = sub(pt(rings[Math.min(i+1, rings.length-1)], k), pt(rings[Math.max(i-1, 0)], k));
        const around = sub(pt(rings[i], k+1), pt(rings[i], k-1));
        let n = norm(cross(around, along));
        const out = sub(pt(rings[i], k), [rings[i][4] || 0, rings[i][3], rings[i][0]]);
        if (n[0]*out[0] + n[1]*out[1] + n[2]*out[2] < 0) n = [-n[0], -n[1], -n[2]];
        return n;
      };
      const v = (i, k) => this.vert(pt(rings[i], k), nrm(i, k), [k / seg * 2, rings[i][0] * 2.2], m);
      for (let i = 0; i < rings.length - 1; i++) for (let k = 0; k < seg; k++) {
        v(i, k); v(i+1, k); v(i+1, k+1); v(i, k); v(i+1, k+1); v(i, k+1);
      }
      if (cap !== null) for (const r of [rings[0], rings[rings.length-1]]) {
        const c = [r[4] || 0, r[3], r[0]], inside = [c[0], c[1], (rings[0][0] + rings[rings.length-1][0]) / 2];
        for (let k = 0; k < seg; k++) this.tri(c, pt(r, k), pt(r, k+1), inside, cap);
      }
    }
    upload() {
      const vao = gl.createVertexArray(), buf = gl.createBuffer();
      gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(this.v), gl.STATIC_DRAW);
      [[3, 0], [3, 12], [2, 24], [1, 32]].forEach(([n, off], i) => {
        gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, n, gl.FLOAT, false, 36, off);
      });
      gl.bindVertexArray(null);
      return { vao, count: this.v.length / 9 };
    }
  }
  // Material slots: 0 fuselage, 1 wing, 2 dark, 3 glass, 4 trim, 5 nozzle metal

  // Four original airframes. Wingspan is about 1 unit, nose toward +z.
  const AIRFRAMES = [
    // wing: [rootLE z, tip half-span, tipLE z, tipTE z, rootTE z]
    { fat: 1,    wing: [.2, .5, -.17, -.29, -.27], tails: 2, cant: .08, engines: [-1, 1], tail: .25, canards: false, stab: true },
    { fat: .85,  wing: [.22, .43, -.2, -.3, -.24], tails: 1, cant: 0,   engines: [0],     tail: .27, canards: false, stab: true },
    { fat: 1.25, wing: [.13, .56, -.02, -.19, -.22], tails: 2, cant: .02, engines: [-1.35, 1.35], tail: .2, canards: false, stab: true },
    { fat: .9,   wing: [.24, .46, -.36, -.43, -.4], tails: 1, cant: 0,   engines: [-.8, .8], tail: .26, canards: true, stab: false },
    { fat: 1.15, wing: [.3, .52, -.22, -.36, -.45], tails: 2, cant: .13, engines: [-.7, .7], tail: .17, canards: false, stab: false }
  ];
  function buildJet(a) {
    const b = new Builder(), F = a.fat, E = .064;
    const single = a.engines.length === 1;
    b.loft([[0.74,.004,.004,0], [0.64,.028,.025,.002], [0.48,.052,.048,.006], [0.3,.072*F,.062,.01], [0.12,.1*F,.064,.006],
            [-0.12,(single ? .1 : .135)*F,.058,0], [-0.34,(single ? .085 : .13)*F,.05,0], [-0.46,(single ? .06 : .12)*F,.045,0]], 0, 22, .8, 2);
    b.loft([[0.45,.002,.002,.05], [0.38,.033,.033,.058], [0.26,.043,.048,.062], [0.13,.032,.032,.06], [0.03,.004,.004,.052]], 3, 16, 1);
    const [le, span, tle, tte, te] = a.wing;
    for (const s of [-1, 1]) {
      const P = (x, y, z) => [x * s, y, z];
      b.prism([P(.09,.012,le), P(span,.006,tle), P(span,.006,tte), P(.09,.012,te)], [P(.09,-.018,le), P(span,-.004,tle), P(span,-.004,tte), P(.09,-.018,te)], 1);
      if (a.canards) b.prism([P(.07,.02,.36), P(.23,.02,.2), P(.23,.02,.15), P(.07,.02,.2)], [P(.07,.008,.36), P(.23,.012,.2), P(.23,.012,.15), P(.07,.008,.2)], 4);
      else b.prism([P(.05,.016,.4), P(.13,.014,.16), P(.08,.016,.12)], [P(.05,0,.4), P(.13,0,.16), P(.08,0,.12)], 1);
      if (a.stab) b.prism([P(.1,.006,-.33), P(.3,0,-.52), P(.3,0,-.6), P(.1,.006,-.52)], [P(.1,-.008,-.33), P(.3,-.006,-.52), P(.3,-.006,-.6), P(.1,-.008,-.52)], 1);
      b.loft([[0.0,.008,.008,.004,(span+.006)*s], [-0.08,.015,.015,.004,(span+.006)*s], [-0.34,.012,.012,.004,(span+.006)*s], [-0.38,.003,.003,.004,(span+.006)*s]].map(r => [r[0] + tle + .1, r[1], r[2], r[3], r[4]]), 4, 10, 1, 4);
    }
    const h = a.tail;
    for (const s of a.tails === 2 ? [-1, 1] : [0]) {
      const x = .095 * s * F, top = x + a.cant * s, t = .011;
      const fin = (dx) => [[x+dx,.03,-.18], [top+dx,h,-.39], [top+dx,h,-.48], [x+dx,.03,-.44]];
      b.prism(fin(-t), fin(t), 0);
      const cap = (dx) => [[top+dx,h-.03,-.36], [top+dx,h+.012,-.4], [top+dx,h+.012,-.49], [top+dx,h-.03,-.47]];
      b.prism(cap(-t-.004), cap(t+.004), 4);
    }
    for (const k of a.engines) {
      const x = E * k;
      b.loft([[0.24,.036,.036,-.012,x*1.65], [0.05,.046,.042,-.014,x*1.7], [-0.3,.052,.046,-.008,x*1.33], [-0.48,.05,.048,0,x]], 0, 14, .6, 2);
      b.loft([[-0.46,.052,.052,0,x], [-0.55,.043,.043,0,x], [-0.6,.036,.036,0,x]], 5, 16, 1);
      b.loft([[-0.585,.032,.032,0,x], [-0.59,.031,.031,0,x]], 2, 16, 1, 2);
    }
    return b.upload();
  }
  // Four-engine heavy bomber, in the same units (wingspan about 1.5).
  function buildBomber() {
    const b = new Builder();
    b.loft([[.62,.004,.004,0], [.54,.045,.045,0], [.38,.075,.072,0], [-.2,.075,.072,0], [-.48,.045,.045,.012], [-.66,.012,.012,.03]], 0, 18, .9, 2);
    b.loft([[.5,.003,.003,.04], [.44,.042,.026,.05], [.36,.045,.024,.058], [.3,.004,.004,.066]], 3, 14, 1);
    for (const s of [-1, 1]) {
      const P = (x, y, z) => [x * s, y, z];
      b.prism([P(.06,.05,.17), P(.75,.03,-.13), P(.75,.03,-.24), P(.06,.05,-.12)], [P(.06,.022,.17), P(.75,.022,-.13), P(.75,.022,-.24), P(.06,.022,-.12)], 1);
      b.prism([P(.04,.03,-.45), P(.3,.03,-.6), P(.3,.03,-.67), P(.04,.03,-.6)], [P(.04,.016,-.45), P(.3,.022,-.6), P(.3,.022,-.67), P(.04,.016,-.6)], 1);
      for (const [x, z] of [[.24, .08], [.46, -.01]]) {
        b.loft([[z+.1,.03,.03,0,x*s], [z+.06,.038,.038,0,x*s], [z-.14,.032,.032,0,x*s], [z-.18,.022,.022,0,x*s]], 0, 12, 1);
        b.loft([[z+.101,.026,.026,0,x*s], [z+.104,.025,.025,0,x*s]], 2, 12, 1, 2);
        b.loft([[z-.181,.019,.019,0,x*s], [z-.184,.018,.018,0,x*s]], 2, 12, 1, 2);
      }
      b.prism([P(.72,.034,-.13), P(.76,.034,-.14), P(.76,.034,-.24), P(.72,.034,-.23)], [P(.72,.02,-.13), P(.76,.02,-.14), P(.76,.02,-.24), P(.72,.02,-.23)], 4);
    }
    const fin = x => [[x,.06,-.4], [x,.3,-.6], [x,.3,-.68], [x,.05,-.62]];
    b.prism(fin(-.012), fin(.012), 0);
    return b.upload();
  }

  // Wheels touch y = -GEAR in model units.
  const GEAR = .15;
  function buildGear() {
    const b = new Builder();
    for (const [x, z] of [[0, .36], [-.11, -.14], [.11, -.14]]) {
      const box = (hw, y0, y1, hd, m) => b.prism([[x-hw,y1,z-hd], [x+hw,y1,z-hd], [x+hw,y1,z+hd], [x-hw,y1,z+hd]], [[x-hw,y0,z-hd], [x+hw,y0,z-hd], [x+hw,y0,z+hd], [x-hw,y0,z+hd]], m);
      box(.007, -GEAR+.02, -.03, .007, 1);
      box(.014, -GEAR, -GEAR+.05, .025, 2);
    }
    return b.upload();
  }

  function buildMissile() {
    const b = new Builder();
    b.loft([[.5,.003,.003,0], [.38,.05,.05,0], [-.45,.05,.05,0]], 0, 10, 1, 2);
    for (const [x, y] of [[1,0], [-1,0], [0,1], [0,-1]]) {
      const P = (r, z, t) => [x*r + y*t, y*r - x*t, z];
      b.prism([P(.04,-.2,.006), P(.15,-.42,.006), P(.04,-.45,.006)], [P(.04,-.2,-.006), P(.15,-.42,-.006), P(.04,-.45,-.006)], 4);
    }
    return b.upload();
  }

  // Deck top is at y = 0; 100 wide, 330 long, bow toward +z.
  function buildCarrier() {
    const deck = new Builder(), hull = new Builder();
    const outline = [[-38,-165], [38,-165], [50,-60], [50,60], [30,165], [-30,165], [-58,40], [-58,-90]];
    const at = (y, sx = 1, sz = 1) => outline.map(([x, z]) => [x * sx, y, z * sz]);
    const deckUv = p => [(p[0] + 60) / 120, 1 - (p[2] + 165) / 330];
    for (let i = 1; i < outline.length - 1; i++) deck.tri(at(0)[0], at(0)[i], at(0)[i+1], [0, -10, 0], 0, deckUv);
    hull.prism(at(-.3), at(-7), 2);
    hull.prism(at(-7, .72, .95), at(-42, .5, .86), 0);
    const box = (x0, x1, y0, y1, z0, z1, m) => hull.prism([[x0,y1,z0], [x1,y1,z0], [x1,y1,z1], [x0,y1,z1]], [[x0,y0,z0], [x1,y0,z0], [x1,y0,z1], [x0,y0,z1]], m);
    box(33, 46, 0, 18, -20, 35, 0); box(34, 45, 18, 26, -8, 28, 1); box(35, 44, 22, 23.5, -9, 29, 3);
    box(38.5, 40.5, 26, 52, 6, 8, 2); box(33, 46, 40, 41, 6.5, 7.5, 2); box(36, 43, 30, 33, -2, 3, 4);
    return { deck: deck.upload(), hull: hull.upload() };
  }

  /* ================= procedural textures ================= */
  function noise2(size, cells, seed) {
    const g = new Float32Array(cells * cells);
    let s = seed;
    for (let i = 0; i < g.length; i++) { s = (s * 16807) % 2147483647; g[i] = s / 2147483647; }
    return (x, y) => {
      const fx = x / size * cells, fy = y / size * cells, ix = Math.floor(fx), iy = Math.floor(fy);
      let u = fx - ix, v = fy - iy; u = u*u*(3-2*u); v = v*v*(3-2*v);
      const G = (a, b) => g[((b % cells + cells) % cells) * cells + ((a % cells + cells) % cells)];
      return (G(ix,iy)*(1-u) + G(ix+1,iy)*u)*(1-v) + (G(ix,iy+1)*(1-u) + G(ix+1,iy+1)*u)*v;
    };
  }
  function texture2d(size, data, srcCanvas) {
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    if (srcCanvas) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, srcCanvas);
    else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, size, size, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
    return t;
  }
  function normalFrom(size, height, strength) {
    const d = new Uint8Array(size * size * 4);
    const h = (x, y) => height[((y + size) % size) * size + ((x + size) % size)];
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const n = norm([(h(x-1,y) - h(x+1,y)) * strength, (h(x,y-1) - h(x,y+1)) * strength, 1]);
      d.set([n[0]*127+128, n[1]*127+128, n[2]*127+128, 255], (y*size+x)*4);
    }
    return texture2d(size, d);
  }
  // Painted, riveted airframe skin: albedo, normal, and occlusion/roughness/metal.
  function airframe() {
    const S = 256, a = new Uint8Array(S*S*4), orm = new Uint8Array(S*S*4), h = new Float32Array(S*S);
    const n1 = noise2(S, 8, 11), n2 = noise2(S, 32, 23), n3 = noise2(S, 128, 37), tone = noise2(S, 4, 51);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const i = y*S + x, row = Math.floor(y / 64), px = (x + row * 37) % 96, py = y % 64;
      const seam = px < 2 || py < 2;
      const rivet = (py >= 6 && py < 9 && px % 12 < 3) || (px >= 6 && px < 9 && py % 12 < 3);
      const grime = n1(x,y)*.6 + n2(x,y)*.3 + n3(x,y)*.1;
      const panel = .9 + .1 * tone(Math.floor((x + row*37) / 96) * 61, row * 67);
      const wear = n2(x + 90, y + 40) > .74 ? .12 : 0;
      h[i] = (seam ? -1 : 0) + (rivet ? .6 : 0) + n3(x,y) * .12;
      const v = Math.min(255, (215 * panel - grime * 55 + wear * 120) * (seam ? .55 : 1));
      a.set([v, v, v, 255], i*4);
      orm.set([seam ? 140 : 255, Math.max(30, 70 + grime * 110 - wear * 200), 55 + wear * 900, 255], i*4);
    }
    return { albedo: texture2d(S, a), normal: normalFrom(S, h, 1.4), orm: texture2d(S, orm) };
  }
  function flightDeck() {
    const S = 512, c = document.createElement('canvas'); c.width = c.height = S;
    const g = c.getContext('2d');
    g.fillStyle = '#55585e'; g.fillRect(0, 0, S, S);
    for (let i = 0; i < 9000; i++) { const v = 55 + Math.random()*55 | 0; g.fillStyle = `rgba(${v},${v},${v+4},.5)`; g.fillRect(Math.random()*S, Math.random()*S, 2, 2); }
    g.fillStyle = 'rgba(15,15,18,.35)';                       // skid marks
    for (let i = 0; i < 70; i++) g.fillRect(S*.42 + Math.random()*S*.16, S*.45 + Math.random()*S*.5, 3, 25 + Math.random()*60);
    g.strokeStyle = '#e8e8e8'; g.lineWidth = 6; g.setLineDash([26, 18]);
    g.beginPath(); g.moveTo(S/2, 0); g.lineTo(S/2, S); g.stroke(); g.setLineDash([]);
    g.lineWidth = 4; for (const x of [S*.3, S*.7]) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, S); g.stroke(); }
    g.strokeStyle = '#e9b53c'; g.lineWidth = 3; for (const y of [.66, .74, .82]) { g.beginPath(); g.moveTo(S*.3, S*y); g.lineTo(S*.7, S*y); g.stroke(); }
    g.fillStyle = '#e8e8e8'; g.font = '900 64px system-ui, sans-serif'; g.textAlign = 'center'; g.fillText('27', S/2, S*.96);
    const h = new Float32Array(256*256), n = noise2(256, 128, 77), orm = new Uint8Array(256*256*4), flat = noise2(256, 16, 5);
    for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) {
      h[y*256+x] = n(x,y) + (y % 32 < 1 || x % 32 < 1 ? -1 : 0);
      orm.set([255, 170 + flat(x,y)*70, 0, 255], (y*256+x)*4);
    }
    return { albedo: texture2d(S, null, c), normal: normalFrom(256, h, .7), orm: texture2d(256, orm) };
  }
  // Tileable 3D noise for the clouds: r = billowy shape, g = fine cellular detail.
  function cloudNoise() {
    const S = 64, data = new Uint8Array(S*S*S*2);
    const rnd = (x, y, z, s) => { const v = Math.sin(x*127.1 + y*311.7 + z*74.7 + s*19.19) * 43758.5453; return v - Math.floor(v); };
    const points = c => { const p = []; for (let i = 0; i < c*c*c; i++) p.push([rnd(i,0,0,c), rnd(i,1,0,c), rnd(i,0,1,c)]); return p; };
    const worley = (x, y, z, c, pts) => {
      const fx = x*c, fy = y*c, fz = z*c, ix = fx|0, iy = fy|0, iz = fz|0; let best = 1;
      for (let dz = -1; dz < 2; dz++) for (let dy = -1; dy < 2; dy++) for (let dx = -1; dx < 2; dx++) {
        const p = pts[(((iz+dz+c)%c)*c + (iy+dy+c)%c)*c + (ix+dx+c)%c];
        const d = (ix+dx+p[0]-fx)**2 + (iy+dy+p[1]-fy)**2 + (iz+dz+p[2]-fz)**2;
        if (d < best) best = d;
      }
      return 1 - Math.sqrt(best);
    };
    const value = (x, y, z, c) => {
      const fx = x*c, fy = y*c, fz = z*c, ix = fx|0, iy = fy|0, iz = fz|0;
      const s = t => t*t*(3-2*t), u = s(fx-ix), v = s(fy-iy), w = s(fz-iz);
      const R = (a, b, d) => rnd((ix+a)%c, (iy+b)%c, (iz+d)%c, c);
      const L = (a, b, t) => a + (b-a)*t;
      return L(L(L(R(0,0,0),R(1,0,0),u), L(R(0,1,0),R(1,1,0),u), v), L(L(R(0,0,1),R(1,0,1),u), L(R(0,1,1),R(1,1,1),u), v), w);
    };
    const p4 = points(4), p8 = points(8), p16 = points(16);
    for (let z = 0; z < S; z++) for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const u = x/S, v = y/S, w = z/S, i = (z*S*S + y*S + x)*2;
      const w8 = worley(u,v,w,8,p8);
      const shape = value(u,v,w,4)*.55 + value(u,v,w,8)*.25 + worley(u,v,w,4,p4)*.3 + w8*.12 - .08;
      data[i] = Math.max(0, Math.min(255, shape*255));
      data[i+1] = Math.max(0, Math.min(255, (w8*.65 + worley(u,v,w,16,p16)*.35)*255));
    }
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_3D, t);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage3D(gl.TEXTURE_3D, 0, gl.RG8, S, S, S, 0, gl.RG, gl.UNSIGNED_BYTE, data);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    for (const w of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T, gl.TEXTURE_WRAP_R]) gl.texParameteri(gl.TEXTURE_3D, w, gl.REPEAT);
    return t;
  }

  /* ================= GL plumbing ================= */
  function program(vs, fs) {
    const p = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
      const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      gl.attachShader(p, s);
    }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    const u = {};
    for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) {
      const info = gl.getActiveUniform(p, i);
      u[info.name.replace('[0]', '')] = gl.getUniformLocation(p, info.name);
    }
    return { p, u };
  }
  function use(P, values) {
    gl.useProgram(P.p);
    let unit = 0;
    for (const k in values) {
      const loc = P.u[k], v = values[k];
      if (loc === undefined) continue;
      if (v && v.tex) { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(v.dim || gl.TEXTURE_2D, v.tex); gl.uniform1i(loc, unit++); }
      else if (typeof v === 'number') gl.uniform1f(loc, v);
      else if (v.length === 2) gl.uniform2fv(loc, v);
      else if (v.length === 3) gl.uniform3fv(loc, v);
      else if (v.length === 16) gl.uniformMatrix4fv(loc, false, v);
      else gl.uniform3fv(loc, v);
    }
  }
  function target(w, h, mips = false) {
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    const levels = mips ? Math.floor(Math.log2(Math.max(w, h))) + 1 : 1;
    gl.texStorage2D(gl.TEXTURE_2D, levels, hdr ? gl.RGBA16F : gl.RGBA8, w, h);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mips ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  }
  function framebuffer(colors, depth) {
    const f = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    colors.forEach((t, i) => gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, t, 0));
    if (depth) gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depth);
    gl.drawBuffers(colors.map((_, i) => gl.COLOR_ATTACHMENT0 + i));
    return f;
  }
  function allocate() {
    const dpr = Math.min(window.devicePixelRatio || 1, 1.6) * quality;
    rw = Math.max(64, Math.round(W * dpr)); rh = Math.max(64, Math.round(H * dpr));
    cv.width = rw; cv.height = rh;
    if (fbo.scene) {
      for (const f of [fbo.scene, fbo.cloud]) gl.deleteFramebuffer(f);
      for (const t of [fbo.color, fbo.vel, fbo.cloudTex]) gl.deleteTexture(t);
      gl.deleteRenderbuffer(fbo.depth);
    }
    fbo.color = target(rw, rh, true); fbo.vel = target(rw, rh);
    fbo.depth = gl.createRenderbuffer();
    gl.bindRenderbuffer(gl.RENDERBUFFER, fbo.depth);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, rw, rh);
    fbo.scene = framebuffer([fbo.color, fbo.vel], fbo.depth);
    fbo.cw = Math.max(32, rw / 3 | 0); fbo.ch = Math.max(32, rh / 3 | 0);
    fbo.cloudTex = target(fbo.cw, fbo.ch); fbo.cloud = framebuffer([fbo.cloudTex]);
  }

  /* ================= particles ================= */
  const CAP = 24000, STRIDE = 12;
  const pdata = new Float32Array(CAP * STRIDE);
  let head = 0, pending = 0, pbuf, pvao;
  function initParticles() {
    pvao = gl.createVertexArray(); pbuf = gl.createBuffer();
    gl.bindVertexArray(pvao); gl.bindBuffer(gl.ARRAY_BUFFER, pbuf);
    pdata.fill(-1);
    gl.bufferData(gl.ARRAY_BUFFER, pdata, gl.DYNAMIC_DRAW);
    [[3, 0], [3, 12], [4, 24], [2, 40]].forEach(([n, off], i) => {
      gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, n, gl.FLOAT, false, STRIDE * 4, off); gl.vertexAttribDivisor(i, 1);
    });
    gl.bindVertexArray(null);
  }
  function emit(type, x, y, z, vx, vy, vz, life, size0, size1) {
    pdata.set([x, y, z, vx, vy, vz, clock, life, size0, size1, type, Math.random()], head * STRIDE);
    head = (head + 1) % CAP; pending = Math.min(CAP, pending + 1);
  }
  function flushParticles() {
    if (!pending) return;
    gl.bindBuffer(gl.ARRAY_BUFFER, pbuf);
    const start = (head - pending + CAP) % CAP, first = Math.min(pending, CAP - start);
    gl.bufferSubData(gl.ARRAY_BUFFER, start * STRIDE * 4, pdata, start * STRIDE, first * STRIDE);
    if (pending > first) gl.bufferSubData(gl.ARRAY_BUFFER, 0, pdata, 0, (pending - first) * STRIDE);
    pending = 0;
  }

  /* ================= frame ================= */
  // Right, up and forward vectors for a heading; positive roll drops the right wing.
  function basis(yaw, pitch = 0, roll = 0) {
    const sy = Math.sin(yaw), cy = Math.cos(yaw), sp = Math.sin(pitch), cp = Math.cos(pitch), sr = Math.sin(roll), cr = Math.cos(roll);
    const f = [sy*cp, sp, cy*cp], r0 = [cy, 0, -sy], u0 = cross(f, r0);
    return { r: [0,1,2].map(i => r0[i]*cr - u0[i]*sr), u: [0,1,2].map(i => u0[i]*cr + r0[i]*sr), f };
  }
  function model(o) {
    const b = basis(o.yaw || 0, o.pitch || 0, o.roll || 0), s = o.scale;
    return new Float32Array([b.r[0]*s, b.r[1]*s, b.r[2]*s, 0, b.u[0]*s, b.u[1]*s, b.u[2]*s, 0, b.f[0]*s, b.f[1]*s, b.f[2]*s, 0, o.x, o.y, o.z, 1]);
  }
  const lin = h => [1, 3, 5].map(i => (parseInt(h.slice(i, i+2), 16) / 255) ** 2.2);
  const livery = list => new Float32Array(list.flatMap(lin));
  const LIVERY = {
    blue: livery(['#b4bfce', '#98a5ba', '#3c4452', '#ffc24d', '#ff6a2a', '#8d8580']),
    red:  livery(['#8d5a58', '#6f4446', '#2b2529', '#59e8ff', '#ff3342', '#7d746e']),
    ace:  livery(['#35323c', '#26242c', '#17161a', '#ff3030', '#ffc53d', '#8a7a60']),
    olive: livery(['#8f9a7c', '#788366', '#353a30', '#8fe0ff', '#f2d14a', '#8d8580']),
    sand: livery(['#c9b08a', '#b09873', '#4c4335', '#9fd8ff', '#2aa6a0', '#8d8580']),
    white: livery(['#d8dce4', '#b9c0cc', '#3a4048', '#ff9a3d', '#d8323c', '#8d8580']),
    night: livery(['#3f4a63', '#333d55', '#151a26', '#ff5ad0', '#35e0d0', '#6d6a72']),
    drone: livery(['#c9902f', '#a87422', '#2a2418', '#ff2d2d', '#f4f4f4', '#6d665f']),
    crimson: livery(['#b0303a', '#8c2430', '#2a1216', '#ffd27a', '#f2f2f2', '#8d8580']),
    arctic: livery(['#eef3f8', '#c9d6e4', '#5a6b80', '#7fe0ff', '#2f74c0', '#8d8580']),
    neon: livery(['#2b1a4a', '#3a2464', '#140c26', '#3dffd0', '#ff3fd0', '#7a7090']),
    bomber: livery(['#56604f', '#495243', '#1d211b', '#7ff0ff', '#e0742a', '#6d665f']),
    ship: livery(['#8b919c', '#767c88', '#3a3e46', '#8fd8ff', '#d9a23a', '#8a8480']),
    deck: livery(['#ffffff', '#ffffff', '#ffffff', '#ffffff', '#ffffff', '#ffffff'])
  };

  function init(canvas) {
    cv = canvas;
    gl = cv.getContext('webgl2', { alpha: false, antialias: false, depth: false, powerPreference: 'high-performance' });
    if (!gl) return false;
    hdr = !!(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'));
    prog.sky = program(FULL_VS, SKY_FS); prog.cloud = program(FULL_VS, CLOUD_FS); prog.bg = program(FULL_VS, BG_FS);
    prog.mesh = program(MESH_VS, MESH_FS); prog.part = program(PART_VS, PART_FS); prog.post = program(FULL_VS, POST_FS);
    quadVao = gl.createVertexArray();
    AIRFRAMES.forEach((a, i) => { mesh['jet' + i] = buildJet(a); }); mesh.gear = buildGear(); mesh.bomber = buildBomber(); mesh.missile = buildMissile(); Object.assign(mesh, buildCarrier());
    tex.air = airframe(); tex.deck = flightDeck(); tex.noise = cloudNoise();
    tex.env = target(512, 256, true);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    fbo.env = framebuffer([tex.env]);
    initParticles();
    return true;
  }
  function resize(w, h) { W = w; H = h; allocate(); prevView = null; }

  // m: { elevation, azimuth (degrees), mie, exposure, cover }
  function setMission(m) {
    if (m === mission) return;
    mission = m;
    const el = m.elevation * Math.PI / 180, az = m.azimuth * Math.PI / 180;
    sunDir = [Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az)];
    // sunlight reddens with the length of its path through the air
    const air = 1 / (Math.sin(el) + 0.15 * Math.pow(m.elevation + 3.885, -1.253));
    sunCol = [5.8, 13.5, 33.1].map(b => 3.2 * Math.exp(-(b * 1e-6 * 8000 + m.mie * 1200) * air * 0.85));
    // at night the "sun" is a dim blue moon
    const dim = m.night ? [0.05, 0.075, 0.15] : [1, 1, 1];
    sunCol = sunCol.map((v, i) => v * dim[i]);
    exposure = m.exposure; cover = m.cover;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo.env);
    gl.viewport(0, 0, 512, 256); gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND);
    use(prog.sky, { uSun: sunDir, uMie: m.mie, uDim: dim });
    gl.bindVertexArray(quadVao); gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindTexture(gl.TEXTURE_2D, tex.env); gl.generateMipmap(gl.TEXTURE_2D);
  }

  // Drop render resolution when the phone can't keep up, restore it when it can.
  function adapt(ms) {
    if (ms > 24) { slow++; fast = 0; } else if (ms < 18) { fast++; slow = 0; }
    if (slow > 45 && quality > 0.45) { quality *= 0.82; slow = 0; allocate(); }
    if (fast > 600 && quality < 1) { quality = Math.min(1, quality * 1.15); fast = 0; allocate(); }
  }

  // advance the particle clock before the game emits this frame's particles
  const tick = dt => { clock += dt; };
  const cut = () => { prevView = null; };

  /* s: { dt, time, F, c:[x,y], cam:{pos,r,u,f}, hit, objects:[] }
     objects: { key, type:'jet0'..'jet3'|'gear'|'missile'|'carrier', x, y, z, scale, roll, pitch, yaw, livery, flash } */
  function render(s) {
    const view = { pos: s.cam.pos, r: s.cam.r, u: s.cam.u, f: s.cam.f, c: s.c };
    const still = s.dt <= 0;
    const prev = prevView && !still ? prevView : view;
    const camU = { uRes: [W, H], uF: s.F, uCam: view.pos, uR: view.r, uU: view.u, uW: view.f, uC: view.c };
    const prevU = { uPrevCam: prev.pos, uPrevR: prev.r, uPrevU: prev.u, uPrevW: prev.f, uPrevC: prev.c };
    const light = { uSun: sunDir, uSunCol: sunCol, uEnv: { tex: tex.env } };
    gl.disable(gl.BLEND); gl.disable(gl.DEPTH_TEST);
    gl.bindVertexArray(quadVao);

    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo.cloud); gl.viewport(0, 0, fbo.cw, fbo.ch);
    use(prog.cloud, { ...camU, ...light, uTime: s.time, uCover: cover, uNoise: { tex: tex.noise, dim: gl.TEXTURE_3D } });
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo.scene); gl.viewport(0, 0, rw, rh);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    use(prog.bg, { ...camU, ...prevU, ...light, uTime: s.time, uCloud: { tex: fbo.cloudTex } });
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    gl.enable(gl.DEPTH_TEST);
    for (const o of s.objects) {
      const m = model(o), pm = (!still && prevModels.get(o.key)) || m;
      if (!still) prevModels.set(o.key, m);
      const parts = o.type === 'carrier' ? [[mesh.deck, tex.deck, LIVERY.deck], [mesh.hull, tex.air, LIVERY.ship]]
        : [[mesh[o.type], tex.air, LIVERY[o.livery]]];
      for (const [geo, t, tint] of parts) {
        use(prog.mesh, { ...camU, ...prevU, ...light, uModel: m, uPrevModel: pm, uTint: tint, uFlash: o.flash || 0,
          uAlbedo: { tex: t.albedo }, uNormal: { tex: t.normal }, uOrm: { tex: t.orm } });
        gl.bindVertexArray(geo.vao); gl.drawArrays(gl.TRIANGLES, 0, geo.count);
      }
    }

    flushParticles();
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.NONE]);
    gl.depthMask(false); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    const k = still ? 0 : Math.min(2, 0.022 / s.dt);
    use(prog.part, { ...camU, uClock: clock, uBackCam: view.pos.map((v, i) => v - (v - prev.pos[i]) * k) });
    gl.bindVertexArray(pvao); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, CAP);
    gl.depthMask(true); gl.disable(gl.BLEND); gl.disable(gl.DEPTH_TEST);

    gl.bindTexture(gl.TEXTURE_2D, fbo.color); gl.generateMipmap(gl.TEXTURE_2D);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, rw, rh);
    gl.bindVertexArray(quadVao);
    // shutter is half a 60 Hz frame-time, whatever the actual frame rate
    use(prog.post, { uColor: { tex: fbo.color }, uVel: { tex: fbo.vel }, uExposure: exposure,
      uBlur: still ? 0 : Math.min(1, 0.009 / s.dt), uHit: s.hit });
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    prevView = view;
  }

  const clearParticles = () => { pdata.fill(-1); pending = CAP; head = 0; };
  return { init, resize, setMission, render, emit, adapt, clearParticles, tick, cut, basis, GEAR };
})();
