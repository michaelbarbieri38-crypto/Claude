/* Shared engine for the three games. Needs the global THREE. */
(function () {
  'use strict';
  const T = window.THREE;
  const E = (window.E = {});

  /* ---------- noise ---------- */
  function hash(x, y, z, s) {
    let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(z, 1274126177) + Math.imul(s, 1442695041)) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }
  const fade = (t) => t * t * (3 - 2 * t);
  const lerp = (a, b, t) => a + (b - a) * t;
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const smooth = (a, b, v) => fade(clamp((v - a) / (b - a), 0, 1));
  const mod = (n, p) => ((n % p) + p) % p;

  /* 2D value noise; px/py make it tile */
  function noise2(x, y, seed, px, py) {
    const xi = Math.floor(x), yi = Math.floor(y);
    const u = fade(x - xi), v = fade(y - yi);
    const x0 = px ? mod(xi, px) : xi, x1 = px ? mod(xi + 1, px) : xi + 1;
    const y0 = py ? mod(yi, py) : yi, y1 = py ? mod(yi + 1, py) : yi + 1;
    return lerp(lerp(hash(x0, y0, 0, seed), hash(x1, y0, 0, seed), u),
      lerp(hash(x0, y1, 0, seed), hash(x1, y1, 0, seed), u), v);
  }
  function fbm(x, y, oct, seed, period) {
    let a = 0.5, f = 1, sum = 0, norm = 0;
    for (let i = 0; i < oct; i++) {
      sum += a * noise2(x * f, y * f, seed + i, period ? period * f : 0, period ? period * f : 0);
      norm += a; a *= 0.5; f *= 2;
    }
    return sum / norm;
  }
  function noise3(x, y, z, seed) {
    const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
    const u = fade(x - xi), v = fade(y - yi), w = fade(z - zi);
    const c = (dx, dy, dz) => hash(xi + dx, yi + dy, zi + dz, seed);
    return lerp(
      lerp(lerp(c(0, 0, 0), c(1, 0, 0), u), lerp(c(0, 1, 0), c(1, 1, 0), u), v),
      lerp(lerp(c(0, 0, 1), c(1, 0, 1), u), lerp(c(0, 1, 1), c(1, 1, 1), u), v), w);
  }
  function rng(seed) {
    let s = seed >>> 0;
    return function () {
      s = (s + 0x6d2b79f5) | 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  Object.assign(E, { noise2, noise3, fbm, rng, lerp, clamp, smooth });

  /* ---------- procedural colour, normal and roughness maps ---------- */
  let maxAniso = 4;
  function dataTex(data, size, srgb, repeat) {
    const t = new T.DataTexture(data, size, size, T.RGBAFormat);
    t.wrapS = t.wrapT = T.RepeatWrapping;
    t.magFilter = T.LinearFilter;
    t.minFilter = T.LinearMipmapLinearFilter;
    t.generateMipmaps = true;
    t.anisotropy = maxAniso;
    if (srgb) t.colorSpace = T.SRGBColorSpace;
    if (repeat) t.repeat.set(repeat, repeat);
    t.needsUpdate = true;
    return t;
  }
  /* height(u,v)->0..1, color(h,u,v)->[r,g,b] 0..255, rough(h,u,v)->0..1 */
  E.maps = function (o) {
    const n = o.size || 256, H = new Float32Array(n * n);
    const col = new Uint8Array(n * n * 4), nor = new Uint8Array(n * n * 4), rou = new Uint8Array(n * n * 4);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) H[y * n + x] = o.height(x / n, y / n);
    const k = (o.bump || 2) * n / 256;
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const i = y * n + x, p = i * 4, h = H[i];
      const dx = (H[y * n + ((x + 1) % n)] - H[y * n + ((x + n - 1) % n)]) * k;
      const dy = (H[((y + 1) % n) * n + x] - H[((y + n - 1) % n) * n + x]) * k;
      const l = Math.hypot(dx, dy, 1);
      nor[p] = (-dx / l) * 127.5 + 127.5;
      nor[p + 1] = (-dy / l) * 127.5 + 127.5;
      nor[p + 2] = (1 / l) * 127.5 + 127.5;
      const c = o.color(h, x / n, y / n);
      col[p] = clamp(c[0], 0, 255); col[p + 1] = clamp(c[1], 0, 255); col[p + 2] = clamp(c[2], 0, 255);
      const r = clamp(o.rough(h, x / n, y / n), 0.03, 1) * 255;
      rou[p] = rou[p + 1] = rou[p + 2] = r;
      col[p + 3] = nor[p + 3] = rou[p + 3] = 255;
    }
    return {
      map: dataTex(col, n, true, o.repeat),
      normalMap: dataTex(nor, n, false, o.repeat),
      roughnessMap: dataTex(rou, n, false, o.repeat),
    };
  };
  E.mix = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
  E.mat = function (maps, o) {
    return new T.MeshStandardMaterial(Object.assign({ roughness: 1, metalness: 0 }, maps || {}, o || {}));
  };

  /* ---------- subsurface scattering ----------
     Light wraps past the terminator and leaks through toward the camera when the
     sun is behind the object. `glow` adds a faint inner light so it reads in shade. */
  E.sss = function (mat, o) {
    const u = {
      sssColor: { value: new T.Color(o.color) },
      sssParams: { value: new T.Vector4(o.strength ?? 1, o.power ?? 4, o.distort ?? 0.35, o.wrap ?? 0.35) },
      sssGlow: { value: o.glow ?? 0.04 },
    };
    const prev = mat.onBeforeCompile;
    mat.onBeforeCompile = function (s, r) {
      if (prev) prev.call(mat, s, r);
      Object.assign(s.uniforms, u);
      s.fragmentShader = 'uniform vec3 sssColor;\nuniform vec4 sssParams;\nuniform float sssGlow;\n' +
        s.fragmentShader.replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        #if NUM_DIR_LIGHTS > 0
        {
          vec3 L = directionalLights[0].direction;
          vec3 lc = directionalLights[0].color;
          float back = pow(saturate(dot(geometryViewDir, -normalize(L + geometryNormal * sssParams.z))), sssParams.y);
          float NdL = dot(geometryNormal, L);
          float wrap = saturate((NdL + sssParams.w) / (1.0 + sssParams.w)) - saturate(NdL);
          float rim = pow(1.0 - saturate(dot(geometryNormal, geometryViewDir)), 2.0);
          reflectedLight.directDiffuse += sssColor * lc * (back * (0.55 + rim) + wrap * 0.6) * sssParams.x * RECIPROCAL_PI;
        }
        #endif
        reflectedLight.indirectDiffuse += sssColor * sssGlow;`);
    };
    const key = mat.customProgramCacheKey.bind(mat);
    mat.customProgramCacheKey = () => key() + '|sss';
    mat.userData.sss = u;
    return mat;
  };

  /* ---------- renderer, sky, sun with soft shadows ---------- */
  E.init = function (canvas) {
    const renderer = new T.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = T.PCFSoftShadowMap;
    renderer.toneMapping = T.ACESFilmicToneMapping;
    maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    const scene = new T.Scene();
    const camera = new T.PerspectiveCamera(62, 1, 0.3, 900);

    const sun = new T.DirectionalLight(0xffffff, 3);
    sun.castShadow = true;
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.06;
    scene.add(sun, sun.target);
    const hemi = new T.HemisphereLight(0xffffff, 0x444444, 0.6);
    scene.add(hemi);

    const skyU = {
      top: { value: new T.Color() }, mid: { value: new T.Color() }, low: { value: new T.Color() },
      sunDir: { value: new T.Vector3(0, 1, 0) }, sunCol: { value: new T.Color() }, stars: { value: 0 }, time: { value: 0 },
    };
    const skyMat = new T.ShaderMaterial({
      uniforms: skyU, side: T.BackSide, depthWrite: false, fog: false,
      vertexShader: 'varying vec3 d; void main(){ d = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: `varying vec3 d; uniform vec3 top, mid, low, sunDir, sunCol; uniform float stars, time;
        float h(vec3 p){ return fract(sin(dot(p, vec3(12.9898,78.233,37.719))) * 43758.5453); }
        float n(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
          return mix(mix(h(vec3(i,1.0)),h(vec3(i+vec2(1,0),1.0)),f.x), mix(h(vec3(i+vec2(0,1),1.0)),h(vec3(i+vec2(1,1),1.0)),f.x), f.y); }
        void main(){
          vec3 v = normalize(d);
          vec3 c = mix(low, mid, smoothstep(-0.02, 0.18, v.y));
          c = mix(c, top, smoothstep(0.15, 0.75, v.y));
          float s = max(dot(v, sunDir), 0.0);
          c += sunCol * (pow(s, 900.0) * 6.0 + pow(s, 12.0) * 0.28);
          vec2 q = v.xz / (v.y + 0.25) * 2.2 + time * 0.008;
          float cl = n(q) * 0.55 + n(q * 2.1) * 0.3 + n(q * 4.3) * 0.15;
          c = mix(c, mix(low, sunCol, 0.35) * 1.15, smoothstep(0.55, 0.85, cl) * smoothstep(0.02, 0.3, v.y) * 0.7);
          c += vec3(step(0.9975, h(floor(v * 220.0)))) * stars * smoothstep(0.05, 0.4, v.y);
          gl_FragColor = vec4(c, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    const sky = new T.Mesh(new T.SphereGeometry(600, 32, 16), skyMat);
    sky.frustumCulled = false;
    scene.add(sky);

    const pmrem = new T.PMREMGenerator(renderer);
    let envRT = null, quality = 'high', sunOffset = new T.Vector3(1, 2, 1);

    const G = { renderer, scene, camera, sun, hemi, sky, skyU };

    G.resize = function () {
      const w = innerWidth, h = innerHeight;
      const cap = quality === 'high' ? 1.75 : quality === 'medium' ? 1.25 : 0.85;
      renderer.setPixelRatio(Math.min(devicePixelRatio || 1, cap));
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.fov = w < h ? 74 : 60;
      camera.updateProjectionMatrix();
    };
    G.setQuality = function (q) {
      quality = q;
      const s = q === 'high' ? 2048 : q === 'medium' ? 1024 : 512;
      sun.shadow.mapSize.set(s, s);
      if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
      G.resize();
    };
    G.setShadowArea = function (r) {
      const c = sun.shadow.camera;
      c.left = c.bottom = -r; c.right = c.top = r; c.near = 1; c.far = r * 6;
      c.updateProjectionMatrix();
      sunOffset.copy(skyU.sunDir.value).multiplyScalar(r * 2.5);
      G.shadowR = r;
    };
    /* p: {top, mid, low, sun, sunPower, elev, azim, hemiSky, hemiGround, hemi, fog, fogNear, fogFar, stars, exposure} */
    G.setMood = function (p) {
      skyU.top.value.set(p.top); skyU.mid.value.set(p.mid); skyU.low.value.set(p.low);
      skyU.sunCol.value.set(p.sun); skyU.stars.value = p.stars || 0;
      skyU.sunDir.value.set(Math.cos(p.elev) * Math.sin(p.azim), Math.sin(p.elev), Math.cos(p.elev) * Math.cos(p.azim));
      sun.color.set(p.sun); sun.intensity = p.sunPower;
      hemi.color.set(p.hemiSky); hemi.groundColor.set(p.hemiGround); hemi.intensity = p.hemi;
      scene.fog = new T.Fog(p.fog, p.fogNear, p.fogFar);
      renderer.toneMappingExposure = p.exposure || 1;
      G.setShadowArea(G.shadowR || 40);
      const s2 = new T.Scene(), dome = new T.SphereGeometry(50, 32, 16);
      s2.add(new T.Mesh(dome, skyMat));
      if (envRT) envRT.dispose();
      envRT = pmrem.fromScene(s2, 0.02);
      dome.dispose();
      scene.environment = envRT.texture;
    };
    /* keep the shadow map centred on the action, snapped to texels to stop shimmer */
    G.follow = function (pos) {
      const step = (G.shadowR * 2) / sun.shadow.mapSize.x * 4;
      const x = Math.round(pos.x / step) * step, z = Math.round(pos.z / step) * step;
      sun.target.position.set(x, pos.y, z);
      sun.position.set(x + sunOffset.x, pos.y + sunOffset.y, z + sunOffset.z);
      sky.position.copy(camera.position);
    };
    /* in landscape menus, slide the subject left so the side panel does not cover it */
    let shifted = false;
    G.frameMenu = function (menu) {
      const want = menu && innerWidth > innerHeight && innerHeight < 600;
      if (want) camera.setViewOffset(innerWidth, innerHeight, innerWidth * 0.27, 0, innerWidth, innerHeight);
      else if (shifted) camera.clearViewOffset();
      shifted = want;
    };
    G.render = () => renderer.render(scene, camera);
    addEventListener('resize', G.resize);
    G.setShadowArea(40);
    G.resize();
    return G;
  };

  /* ---------- geometry helpers ---------- */
  E.mesh = function (geo, mat, x, y, z, parent, shadow) {
    const m = new T.Mesh(geo, mat);
    m.position.set(x || 0, y || 0, z || 0);
    m.castShadow = shadow !== false;
    m.receiveShadow = true;
    if (parent) parent.add(m);
    return m;
  };
  /* box with rounded edges and smooth shading */
  E.rbox = function (w, h, d, r) {
    r = Math.min(r ?? 0.12, w / 2, h / 2, d / 2);
    const g = new T.BoxGeometry(w, h, d, 6, 6, 6);
    const p = g.attributes.position, n = g.attributes.normal, v = new T.Vector3(), c = new T.Vector3();
    const hx = w / 2 - r, hy = h / 2 - r, hz = d / 2 - r;
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i);
      c.set(clamp(v.x, -hx, hx), clamp(v.y, -hy, hy), clamp(v.z, -hz, hz));
      v.sub(c).normalize();
      n.setXYZ(i, v.x, v.y, v.z);
      v.multiplyScalar(r).add(c);
      p.setXYZ(i, v.x, v.y, v.z);
    }
    return g;
  };
  /* empty a group and free its shapes; materials are shared, so they stay */
  E.dispose = function (group) {
    group.traverse((o) => { if (o.geometry) o.geometry.dispose(); });
    group.clear();
  };
  /* bake several shapes into one, so they draw in a single call */
  E.merge = function (parts) {
    const flat = parts.map((g) => (g.index ? g.toNonIndexed() : g));
    const out = new T.BufferGeometry();
    ['position', 'normal', 'uv'].forEach((name) => {
      const size = name === 'uv' ? 2 : 3;
      const all = new Float32Array(flat.reduce((n, g) => n + g.attributes[name].array.length, 0));
      let at = 0;
      flat.forEach((g) => { all.set(g.attributes[name].array, at); at += g.attributes[name].array.length; });
      out.setAttribute(name, new T.BufferAttribute(all, size));
    });
    return out;
  };
  /* noisy boulder / iceberg */
  E.rock = function (radius, detail, rough, seed, sy) {
    const g = new T.IcosahedronGeometry(radius, detail);
    const p = g.attributes.position, v = new T.Vector3();
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).normalize();
      const k = 1 + (noise3(v.x * 1.7 + 9, v.y * 1.7, v.z * 1.7, seed) - 0.5) * rough * 2 +
        (noise3(v.x * 4.1, v.y * 4.1 + 3, v.z * 4.1, seed + 1) - 0.5) * rough * 0.7;
      v.multiplyScalar(radius * k);
      p.setXYZ(i, v.x, v.y * (sy || 1), v.z);
    }
    g.computeVertexNormals();
    return g;
  };
  E.instances = function (geo, mat, list, parent, shadow) {
    const m = new T.InstancedMesh(geo, mat, list.length);
    const o = new T.Object3D();
    list.forEach((t, i) => {
      o.position.set(t.x, t.y, t.z);
      o.rotation.set(t.rx || 0, t.ry || 0, t.rz || 0);
      o.scale.set(t.sx || t.s || 1, t.sy || t.s || 1, t.sz || t.s || 1);
      o.updateMatrix();
      m.setMatrixAt(i, o.matrix);
    });
    m.castShadow = shadow !== false;
    m.receiveShadow = true;
    m.frustumCulled = false;
    parent.add(m);
    return m;
  };

  /* soft round particles for dust, spray, pollen */
  E.particles = function (scene, count, size, color, additive) {
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const x = c.getContext('2d'), gr = x.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.4, 'rgba(255,255,255,.55)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = gr; x.fillRect(0, 0, 64, 64);
    const geo = new T.BufferGeometry();
    const pos = new Float32Array(count * 3).fill(-9999), vel = new Float32Array(count * 3), life = new Float32Array(count);
    geo.setAttribute('position', new T.BufferAttribute(pos, 3));
    const mat = new T.PointsMaterial({
      size, color, map: new T.CanvasTexture(c), transparent: true, depthWrite: false,
      opacity: additive ? 0.9 : 0.5, blending: additive ? T.AdditiveBlending : T.NormalBlending,
    });
    const pts = new T.Points(geo, mat);
    pts.frustumCulled = false;
    scene.add(pts);
    let next = 0;
    return {
      mat,
      emit(px, py, pz, vx, vy, vz, l) {
        const i = next; next = (next + 1) % count;
        pos[i * 3] = px; pos[i * 3 + 1] = py; pos[i * 3 + 2] = pz;
        vel[i * 3] = vx; vel[i * 3 + 1] = vy; vel[i * 3 + 2] = vz;
        life[i] = l;
      },
      update(dt, gravity) {
        for (let i = 0; i < count; i++) {
          if (life[i] <= 0) continue;
          life[i] -= dt;
          if (life[i] <= 0) { pos[i * 3 + 1] = -9999; continue; }
          vel[i * 3 + 1] -= (gravity || 0) * dt;
          pos[i * 3] += vel[i * 3] * dt; pos[i * 3 + 1] += vel[i * 3 + 1] * dt; pos[i * 3 + 2] += vel[i * 3 + 2] * dt;
        }
        geo.attributes.position.needsUpdate = true;
      },
    };
  };

  /* ---------- storage ---------- */
  E.load = function (key, def) {
    try { return Object.assign({}, def, JSON.parse(localStorage.getItem(key) || '{}')); } catch (e) { return Object.assign({}, def); }
  };
  E.save = function (key, val) { try { localStorage.setItem(key, JSON.stringify(val)); } catch (e) { /* private mode */ } };

  E.records = function (key, field) {
    const data = E.load(key, { [field]: 0, easy: 0, hard: 0, by: {} });
    const slot = (diff) => (diff === 'normal' ? field : diff);
    return {
      best: (diff) => data[slot(diff)] || 0,
      vehicle: (diff, v) => data.by[diff + ':' + v] || 0,
      /* returns true when this is a new best for the difficulty */
      submit(score, diff, v) {
        const top = score > (data[slot(diff)] || 0), k = diff + ':' + v;
        if (top) data[slot(diff)] = score;
        if (score > (data.by[k] || 0)) data.by[k] = score;
        E.save(key, data);
        return top;
      },
    };
  };
  E.difficulty = () => ({ id: 'diff', label: 'Difficulty', options: [{ id: 'normal', name: 'Normal' }, { id: 'easy', name: 'Relaxed' }, { id: 'hard', name: 'Hard' }] });

  /* ---------- sound ---------- */
  let ac = null, drone = null, muted = false, bus = null, amb = null, chirpT = 0;
  E.audio = {
    unlock() {
      try {
        if (!ac) ac = new (window.AudioContext || window.webkitAudioContext)();
        if (!bus) { bus = ac.createGain(); bus.connect(ac.destination); E.audio.bus = bus; E.audio.context = ac; }
        if (ac.state === 'suspended') ac.resume();
      } catch (e) { ac = null; }
    },
    setMuted(m) { muted = m; if (bus) bus.gain.setTargetAtTime(m ? 0 : 1, ac.currentTime, 0.02); },
    /* looping filtered noise: 'wind', 'water' or 'forest'; null fades it out */
    ambient(kind) {
      if (!ac) return;
      clearInterval(chirpT);
      if (!amb) {
        const len = ac.sampleRate * 2, buf = ac.createBuffer(1, len, ac.sampleRate), d = buf.getChannelData(0);
        for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
        const src = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain(), lfo = ac.createOscillator(), depth = ac.createGain();
        src.buffer = buf; src.loop = true; g.gain.value = 0;
        src.connect(f).connect(g).connect(bus);
        lfo.connect(depth).connect(f.frequency);
        src.start(); lfo.start();
        amb = { f, g, lfo, depth };
      }
      const p = { wind: ['bandpass', 420, 0.13, 220, 0.09], water: ['lowpass', 620, 0.35, 320, 0.11], forest: ['bandpass', 3200, 0.08, 600, 0.018] }[kind];
      if (p) { amb.f.type = p[0]; amb.f.frequency.value = p[1]; amb.lfo.frequency.value = p[2]; amb.depth.gain.value = p[3]; }
      amb.g.gain.setTargetAtTime(p ? p[4] : 0, ac.currentTime, 0.3);
      if (kind === 'forest') chirpT = setInterval(() => { if (Math.random() < 0.5) E.audio.beep(1800 + Math.random() * 1400, 0.09, 'sine', 0.025, 2600 + Math.random() * 900); }, 700);
    },
    tune(notes) { notes.forEach((f, i) => setTimeout(() => E.audio.beep(f, 0.28, 'triangle', 0.14), i * 130)); },
    beep(freq, dur, type, vol, slide) {
      if (!ac || muted) return;
      const o = ac.createOscillator(), g = ac.createGain(), t = ac.currentTime;
      o.type = type || 'sine'; o.frequency.setValueAtTime(freq, t);
      if (slide) o.frequency.exponentialRampToValueAtTime(slide, t + dur);
      g.gain.setValueAtTime(vol || 0.12, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
      o.connect(g).connect(bus); o.start(t); o.stop(t + dur);
    },
    hum(freq, vol, type) {
      if (!ac) return;
      if (!drone) {
        const o = ac.createOscillator(), f = ac.createBiquadFilter(), g = ac.createGain();
        o.type = type || 'sawtooth'; f.type = 'lowpass'; f.frequency.value = 420; g.gain.value = 0;
        o.connect(f).connect(g).connect(bus); o.start();
        drone = { o, g };
      }
      drone.o.frequency.setTargetAtTime(Math.max(freq, 1), ac.currentTime, 0.08);
      drone.g.gain.setTargetAtTime(vol, ac.currentTime, 0.1);
    },
  };

  /* ---------- touch and keyboard input ---------- */
  E.input = function (root, buttons) {
    const state = { x: 0, y: 0, btn: {} }, keys = {}, held = {};
    const pad = el('div', 'pad', root);
    const base = el('div', 'stick', pad), knob = el('i', '', base);
    const bar = el('div', 'btns', root);
    let id = null, ox = 0, oy = 0, sx = 0, sy = 0;
    const move = (e) => {
      let dx = e.clientX - ox, dy = e.clientY - oy;
      const d = Math.hypot(dx, dy), max = 52;
      if (d > max) { dx *= max / d; dy *= max / d; }
      knob.style.transform = `translate(${dx}px,${dy}px)`;
      sx = dx / max; sy = -dy / max;
    };
    const end = (e) => {
      if (e && e.pointerId !== id) return;
      id = null; sx = sy = 0; knob.style.transform = ''; base.style.left = base.style.top = base.style.bottom = '';
    };
    pad.addEventListener('pointerdown', (e) => {
      if (id !== null) return;
      id = e.pointerId; ox = e.clientX; oy = e.clientY;
      try { pad.setPointerCapture(id); } catch (err) { /* synthetic event */ }
      const r = pad.getBoundingClientRect();
      base.style.left = ox - r.left - 60 + 'px'; base.style.top = oy - r.top - 60 + 'px'; base.style.bottom = 'auto';
      e.preventDefault();
    });
    pad.addEventListener('pointermove', (e) => { if (e.pointerId === id) move(e); });
    pad.addEventListener('pointerup', end);
    pad.addEventListener('pointercancel', end);
    buttons.forEach((b) => {
      const n = el('button', 'act ' + b.id, bar, b.label);
      const set = (v) => (e) => { held[b.id] = v; n.classList.toggle('on', v); e.preventDefault(); };
      n.addEventListener('pointerdown', set(true));
      ['pointerup', 'pointercancel', 'pointerleave'].forEach((t) => n.addEventListener(t, set(false)));
      n.addEventListener('contextmenu', (e) => e.preventDefault());
    });
    addEventListener('keydown', (e) => { keys[e.code] = true; if (!pad.hidden && /Arrow|Space/.test(e.code)) e.preventDefault(); });
    addEventListener('keyup', (e) => { keys[e.code] = false; });
    addEventListener('blur', () => { for (const k in keys) keys[k] = false; for (const k in held) held[k] = false; end(); });
    state.poll = function () {
      const kx = (keys.ArrowRight || keys.KeyD ? 1 : 0) - (keys.ArrowLeft || keys.KeyA ? 1 : 0);
      const ky = (keys.ArrowUp || keys.KeyW ? 1 : 0) - (keys.ArrowDown || keys.KeyS ? 1 : 0);
      state.x = kx || sx; state.y = ky || sy;
      buttons.forEach((b) => { state.btn[b.id] = !!held[b.id] || (b.keys || []).some((k) => keys[k]); });
      return state;
    };
    state.show = (v) => { pad.hidden = bar.hidden = !v; if (!v) { end(); for (const k in held) held[k] = false; } };
    state.show(false);
    return state;
  };

  /* ---------- menu, HUD, results ---------- */
  function el(tag, cls, parent, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    if (parent) parent.appendChild(n);
    return n;
  }
  E.el = el;

  E.ui = function (cfg) {
    const root = document.getElementById('ui');
    const sel = E.load(cfg.key, Object.assign({ quality: 'high', sound: 'on' },
      Object.fromEntries(cfg.groups.map((g) => [g.id, g.options[0].id]))));
    cfg.groups.push(
      { id: 'quality', label: 'Graphics', options: [{ id: 'high', name: 'High' }, { id: 'medium', name: 'Medium' }, { id: 'low', name: 'Battery saver' }] },
      { id: 'sound', label: 'Sound', options: [{ id: 'on', name: 'On' }, { id: 'off', name: 'Off' }] });
    cfg.groups.forEach((g) => { if (!g.options.some((o) => o.id === sel[g.id])) sel[g.id] = g.options[0].id; });

    const hud = el('div', 'hud', root);
    const stats = {};
    cfg.hud.forEach((h) => {
      const b = el('div', 'stat', hud); el('span', '', b, h.label); stats[h.id] = el('b', '', b, '0');
    });
    const pauseBtn = el('button', 'pause', hud, 'Menu');
    const toastEl = el('div', 'toast', root);
    const input = E.input(root, cfg.buttons);

    const menu = el('div', 'menu', root);
    const head = el('header', '', menu);
    el('h1', '', head, cfg.title);
    el('p', '', head, cfg.tagline);
    const sheet = el('div', 'sheet', menu);
    const scroll = el('div', 'scroll', sheet);
    cfg.groups.forEach((g) => {
      const f = el('fieldset', '', scroll);
      el('legend', '', f, g.label);
      const row = el('div', 'row', f);
      g.options.forEach((o) => {
        const b = el('button', 'opt', row);
        b.type = 'button';
        if (o.swatch) el('i', 'sw', b).style.background = o.swatch;
        el('strong', '', b, o.name);
        if (o.note) el('small', '', b, o.note);
        b.setAttribute('aria-pressed', sel[g.id] === o.id);
        b.dataset.id = g.id + ':' + o.id;
        b.onclick = () => {
          sel[g.id] = o.id;
          if (g.id === 'quality') sel.picked = true;
          [...row.children].forEach((c) => c.setAttribute('aria-pressed', c === b));
          E.save(cfg.key, sel);
          E.audio.unlock(); E.audio.setMuted(sel.sound === 'off'); E.audio.beep(520, 0.07, 'triangle', 0.08);
          cfg.onChange(sel, g.id);
          best.textContent = cfg.bestText(sel);
          if (mode === 'pause') resume.hidden = changed();
        };
      });
    });
    const foot = el('div', 'foot', sheet);
    const best = el('p', 'best', foot);
    const resume = el('button', 'ghost', foot, 'Resume');
    const go = el('button', 'go', foot, cfg.startLabel);

    const end = el('div', 'end', root);
    const card = el('div', 'card', end);
    const eh = el('h2', '', card), ep = el('p', '', card);
    const again = el('button', 'go', card, 'Play again');
    const back = el('button', 'ghost', card, 'Change setup');

    let mode = 'menu', live = false, runKey = '';
    const key = () => sel[cfg.groups[0].id] + '|' + sel.level + '|' + sel.diff;
    const changed = () => key() !== runKey;
    const bank = () => { if (live && cfg.onQuit) cfg.onQuit(); };
    function setMode(m) {
      mode = m;
      menu.hidden = !(m === 'menu' || m === 'pause');
      resume.hidden = m !== 'pause' || changed();
      E.audio.ambient(m === 'play' ? cfg.ambient : null);
      if (m === 'pause') bank();
      go.textContent = m === 'pause' ? 'Restart' : cfg.startLabel;
      hud.hidden = m !== 'play';
      end.hidden = m !== 'over';
      input.show(m === 'play');
      if (m !== 'play') E.audio.hum(0, 0);
      if (m === 'menu' || m === 'pause') best.textContent = cfg.bestText(sel);
    }
    const start = () => { bank(); E.audio.unlock(); E.audio.setMuted(sel.sound === 'off'); runKey = key(); live = true; cfg.onStart(sel); setMode('play'); };
    go.onclick = start; again.onclick = start;
    resume.onclick = () => setMode('play');
    back.onclick = () => { live = false; cfg.onMenu(); setMode('menu'); };
    addEventListener('pagehide', bank);
    pauseBtn.onclick = () => setMode('pause');
    addEventListener('keydown', (e) => { if (e.code !== 'Escape') return; if (mode === 'play') setMode('pause'); else if (mode === 'pause' && !changed()) setMode('play'); });
    document.addEventListener('visibilitychange', () => { if (document.hidden && mode === 'play') setMode('pause'); });

    let toastT = 0;
    function toast(msg) { toastEl.textContent = msg; toastEl.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => toastEl.classList.remove('on'), 1600); }
    let then = 0, spent = 0, frames = 0;
    (function watch(now) {
      const gap = now - then; then = now;
      if (mode === 'play' && !sel.picked && gap > 0 && gap < 1000) { spent += gap; frames++; } else if (mode !== 'play') spent = frames = 0;
      if (spent > 4000) {
        const next = sel.quality === 'high' ? 'medium' : 'low';
        if (spent / frames > 29 && sel.quality !== next) {
          sel.quality = next; E.save(cfg.key, sel);
          menu.querySelectorAll('[data-id^="quality:"]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.id === 'quality:' + next));
          cfg.onChange(sel, 'quality'); toast('Graphics lowered for smoother play');
        }
        spent = frames = 0;
      }
      requestAnimationFrame(watch);
    })(0);
    setMode('menu');
    return {
      sel, input,
      get mode() { return mode; },
      stat(id, v) { if (stats[id].textContent !== String(v)) stats[id].textContent = v; },
      toast,
      over(title, text, isBest) {
        eh.textContent = title; ep.textContent = text; live = false; setMode('over');
        E.audio.tune(isBest ? [523, 659, 784, 1046] : [392, 330, 262]);
      },
    };
  };

  E.loop = function (fn) {
    let last = performance.now(), t = 0;
    (function frame(now) {
      const dt = Math.min(0.05, Math.max(0, ((now || last) - last) / 1000));
      last = now || last; t += dt;
      fn(dt, t);
      requestAnimationFrame(frame);
    })(last);
  };

  E.fail = function (msg) {
    const d = el('div', 'fail', document.body, msg);
    d.setAttribute('role', 'alert');
  };
})();
