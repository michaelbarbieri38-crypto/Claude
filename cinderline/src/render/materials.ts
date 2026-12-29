import * as THREE from 'three';
import { paintSurface, type SurfaceName } from './surfaces';

interface Loaded {
  map: THREE.DataTexture;
  normalMap: THREE.DataTexture;
  orm: THREE.DataTexture;
  mean: number;
}

const cache = new Map<SurfaceName, Loaded>();

function texture(data: Uint8Array, width: number, height: number, colour: boolean): THREE.DataTexture {
  const t = new THREE.DataTexture(data, width, height);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  if (colour) t.colorSpace = THREE.SRGBColorSpace;
  t.needsUpdate = true;
  return t;
}

function load(name: SurfaceName): Loaded {
  let s = cache.get(name);
  if (!s) {
    const m = paintSurface(name);
    s = {
      map: texture(m.albedo, m.width, m.height, true),
      normalMap: texture(m.normal, m.width, m.height, false),
      orm: texture(m.orm, m.width, m.height, false),
      mean: m.mean,
    };
    cache.set(name, s);
  }
  return s;
}

/** A physically based material using one of the painted surfaces, tinted by `color`. */
export function pbr(
  name: SurfaceName,
  color: THREE.ColorRepresentation = '#ffffff',
  extra: THREE.MeshStandardMaterialParameters = {},
): THREE.MeshStandardMaterial {
  const s = load(name);
  return new THREE.MeshStandardMaterial({
    color: new THREE.Color(color).multiplyScalar(1 / s.mean),
    map: s.map,
    normalMap: s.normalMap,
    roughnessMap: s.orm,
    metalnessMap: s.orm,
    roughness: 1,
    metalness: 1,
    ...extra,
  });
}

/** A plain sky for surfaces to reflect. */
export function skyEnvironment(renderer: THREE.WebGLRenderer): THREE.Texture {
  const sky = new THREE.Scene();
  const geo = new THREE.SphereGeometry(10, 24, 16);
  const pos = geo.getAttribute('position');
  const colours = new Float32Array(pos.count * 3);
  const zenith = new THREE.Color('#6d93c4');
  const horizon = new THREE.Color('#dfe6ee');
  const ground = new THREE.Color('#4d4638');
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const up = pos.getY(i) / 10;
    c.copy(horizon).lerp(up > 0 ? zenith : ground, Math.min(1, Math.abs(up) * (up > 0 ? 1.4 : 4)));
    colours.set([c.r, c.g, c.b], i * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colours, 3));
  sky.add(new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })));
  const pmrem = new THREE.PMREMGenerator(renderer);
  const env = pmrem.fromScene(sky).texture;
  pmrem.dispose();
  return env;
}
