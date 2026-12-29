/**
 * Original PBR surfaces painted by code: colour, normal and roughness/metalness maps.
 * No rendering library here, so the generator can be tested on its own.
 */
import { makeRng } from '../sim/rng';

export interface SurfaceMaps {
  width: number;
  height: number;
  /** sRGB colour detail. Kept near white so the game's own colours tint it. */
  albedo: Uint8Array;
  /** Tangent-space normals. */
  normal: Uint8Array;
  /** Green = roughness, blue = metalness, as Three.js expects. */
  orm: Uint8Array;
  /** Mean linear brightness of the colour map, used to keep tints at full strength. */
  mean: number;
}

interface Texel {
  /** Height for the normal map, 0..1. */
  h: number;
  r: number;
  g: number;
  b: number;
  rough: number;
  metal: number;
}

type Noise = (u: number, v: number, cells: number, cellsV?: number) => number;

/** Value noise that wraps at the texture edges, so surfaces tile without seams. */
function periodicNoise(seed: number): Noise {
  const rng = makeRng(seed);
  const table = Float32Array.from({ length: 4096 }, () => rng());
  const at = (x: number, y: number) => table[(x * 73 + y * 179 + ((x * y) % 37) * 11) & 4095];
  const fade = (t: number) => t * t * (3 - 2 * t);
  return (u, v, cells, cellsV = cells) => {
    const x = u * cells;
    const y = v * cellsV;
    const x0 = Math.floor(x);
    const y0 = Math.floor(y);
    const tx = fade(x - x0);
    const ty = fade(y - y0);
    const ax = ((x0 % cells) + cells) % cells;
    const ay = ((y0 % cellsV) + cellsV) % cellsV;
    const bx = (ax + 1) % cells;
    const by = (ay + 1) % cellsV;
    const top = at(ax, ay) + (at(bx, ay) - at(ax, ay)) * tx;
    const bottom = at(ax, by) + (at(bx, by) - at(ax, by)) * tx;
    return top + (bottom - top) * ty;
  };
}

const clamp = (x: number) => Math.max(0, Math.min(1, x));
const grey = (h: number, value: number, rough: number, metal = 0): Texel => ({ h, r: value, g: value, b: value, rough, metal });

type Painter = (u: number, v: number, n: Noise) => Texel;
const fbm = (n: Noise, u: number, v: number, c: number) =>
  n(u, v, c) * 0.55 + n(u, v, c * 2) * 0.3 + n(u, v, c * 4) * 0.15;

const PAINTERS = {
  grass: (u, v, n) => {
    const clump = fbm(n, u, v, 8);
    const blade = n(u, v, 64, 32);
    const dry = clamp((n(u, v, 4) - 0.55) * 3);
    const l = 0.66 + clump * 0.3 + blade * 0.18;
    return { h: clump * 0.6 + blade * 0.4, r: l + dry * 0.14, g: l + dry * 0.04, b: l - dry * 0.08, rough: 0.95, metal: 0 };
  },
  litter: (u, v, n) => {
    const soil = fbm(n, u, v, 8);
    const leaf = n(u, v, 32) > 0.68 ? 1 : 0;
    const l = 0.6 + soil * 0.35 + leaf * 0.15;
    return { h: soil * 0.5 + leaf * 0.5, r: l + leaf * 0.12, g: l, b: l - leaf * 0.1, rough: 0.97, metal: 0 };
  },
  gravel: (u, v, n) => {
    const stone = n(u, v, 64);
    const patch = fbm(n, u, v, 4);
    const pebble = clamp((stone - 0.6) * 4);
    return grey(patch * 0.3 + pebble * 0.7, 0.74 + patch * 0.2 + pebble * 0.14 - clamp((0.3 - stone) * 2) * 0.2, 0.92 - pebble * 0.15);
  },
  mud: (u, v, n) => {
    const m = fbm(n, u, v, 6);
    return grey(m, 0.55 + m * 0.4, 0.6 + m * 0.3);
  },
  cliff: (u, v, n) => {
    const wobble = n(u, v, 6) * 0.08;
    const band = n(0, v + wobble, 1, 12);
    const grit = fbm(n, u, v, 16);
    const h = band * 0.7 + grit * 0.3;
    return grey(h, 0.55 + band * 0.3 + grit * 0.25, 0.95);
  },
  planks: (u, v, n) => {
    const row = Math.floor(v * 8);
    const gap = (v * 8) % 1 < 0.07 ? 1 : 0;
    const joint = Math.abs(((u + row * 0.37) % 1) - 0.5) < 0.006 ? 1 : 0;
    const grain = n(u, v, 6, 96);
    const tone = n((row + 0.5) / 8, 0.3, 8);
    const seam = gap || joint;
    const l = seam ? 0.3 : 0.64 + grain * 0.22 + tone * 0.22;
    return grey(seam ? 0 : 0.7 + grain * 0.2, l, 0.75 + grain * 0.15);
  },
  masonry: (u, v, n) => {
    const row = Math.floor(v * 4);
    const bu = u * 2 + (row % 2) * 0.5;
    const mortar = bu % 1 < 0.035 || (v * 4) % 1 < 0.07;
    const grit = fbm(n, u, v, 24);
    const block = n((Math.floor(bu) % 2 + 0.5) / 2, (row + 0.5) / 4, 8);
    return grey(mortar ? 0.1 : 0.7 + grit * 0.3, mortar ? 0.6 : 0.68 + block * 0.2 + grit * 0.2, 0.9);
  },
  rock: (u, v, n) => {
    const m = fbm(n, u, v, 6);
    const crack = clamp(1 - Math.abs(n(u, v, 10) - 0.5) * 14);
    return grey(m - crack * 0.35, 0.66 + m * 0.4 - crack * 0.25, 0.86);
  },
  bark: (u, v, n) => {
    const ridge = n(u, v, 24, 4);
    return grey(ridge, 0.55 + ridge * 0.45, 0.95);
  },
  needles: (u, v, n) => {
    const tuft = n(u, v, 24, 16);
    const fine = n(u, v, 64, 48);
    return grey(tuft * 0.7 + fine * 0.3, 0.5 + tuft * 0.45 + fine * 0.3, 0.85);
  },
  /** One building bay, two floors, each with a framed glass window. */
  facade: (u, v, n) => {
    const fy = (v * 2) % 1;
    const inX = u > 0.2 && u < 0.8;
    const inY = fy > 0.3 && fy < 0.74;
    const frame = u > 0.16 && u < 0.84 && fy > 0.26 && fy < 0.78;
    const grit = fbm(n, u, v, 24);
    if (inX && inY && Math.abs(u - 0.5) > 0.015) {
      const glint = n(u + v, v, 4) * 0.12;
      return { h: 0.1, r: 0.2 + glint, g: 0.3 + glint, b: 0.42 + glint, rough: 0.08, metal: 0.85 };
    }
    if (frame) return grey(0.9, 0.55, 0.45, 0.6);
    const ledge = fy < 0.05 ? 1 : 0;
    const stain = clamp((n(u, v, 8, 3) - 0.55) * 2) * 0.15;
    return grey(0.55 + ledge * 0.45 + grit * 0.1, 0.82 + grit * 0.16 - stain + ledge * 0.05, 0.85);
  },
  roof: (u, v, n) => {
    const seam = (u * 4) % 1 < 0.04 || (v * 2) % 1 < 0.02;
    const grit = fbm(n, u, v, 32);
    return grey(seam ? 1 : grit * 0.4, seam ? 0.95 : 0.74 + grit * 0.26, seam ? 0.45 : 0.8, seam ? 0.7 : 0.1);
  },
  /** Painted armour: panel seams, rivets and paint worn down to bare metal. */
  armour: (u, v, n) => {
    const seam = (u * 2) % 1 < 0.035 || (v * 2) % 1 < 0.035;
    const rivet = Math.hypot(((u * 8) % 1) - 0.5, ((v * 8) % 1) - 0.5) < 0.16 && ((v * 2) % 1 < 0.15 || (u * 2) % 1 < 0.15);
    const wear = clamp((fbm(n, u, v, 8) - 0.66) * 7);
    const dirt = fbm(n, u, v, 4);
    return {
      h: seam ? 0.2 : rivet ? 1 : 0.6 - wear * 0.15,
      r: seam ? 0.45 : 0.82 + dirt * 0.18 + wear * 0.1,
      g: seam ? 0.45 : 0.82 + dirt * 0.18 + wear * 0.1,
      b: seam ? 0.45 : 0.82 + dirt * 0.18 + wear * 0.18,
      rough: clamp(0.55 + dirt * 0.2 - wear * 0.3),
      metal: clamp(0.25 + wear * 0.7),
    };
  },
  fabric: (u, v, n) => {
    const weave = ((Math.floor(u * 32) + Math.floor(v * 32)) % 2) * 0.5 + n(u, v, 32) * 0.5;
    const camo = n(u, v, 4) > 0.55 ? 0.14 : 0;
    return grey(weave, 0.84 + weave * 0.16 - camo, 0.9);
  },
  ripples: (u, v, n) => grey(fbm(n, u, v, 8), 1, 0.08, 0.1),
} satisfies Record<string, Painter>;

export type SurfaceName = keyof typeof PAINTERS;
export const SURFACE_NAMES = Object.keys(PAINTERS) as SurfaceName[];

const linear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);

/** How strongly each surface's height turns into bumps. */
const BUMP: Partial<Record<SurfaceName, number>> = { grass: 2, gravel: 1.1, cliff: 3, masonry: 3, rock: 4, facade: 2.5, ripples: 1.2, fabric: 0.8 };

export function paintSurface(name: SurfaceName, size = 256): SurfaceMaps {
  const width = size;
  const height = name === 'facade' ? size * 2 : size;
  const noise = periodicNoise(SURFACE_NAMES.indexOf(name) * 131 + 17);
  const paint: Painter = PAINTERS[name];
  const heights = new Float32Array(width * height);
  const albedo = new Uint8Array(width * height * 4);
  const orm = new Uint8Array(width * height * 4);
  const normal = new Uint8Array(width * height * 4);
  let sum = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      const t = paint((x + 0.5) / width, (y + 0.5) / height, noise);
      heights[i] = t.h;
      const rgb = [clamp(t.r), clamp(t.g), clamp(t.b)];
      albedo.set([rgb[0] * 255, rgb[1] * 255, rgb[2] * 255, 255], i * 4);
      orm.set([255, clamp(t.rough) * 255, clamp(t.metal) * 255, 255], i * 4);
      sum += linear(rgb[0]) * 0.2126 + linear(rgb[1]) * 0.7152 + linear(rgb[2]) * 0.0722;
    }
  }
  const strength = ((BUMP[name] ?? 1.5) * size) / 128;
  const at = (x: number, y: number) => heights[((y + height) % height) * width + ((x + width) % width)];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const nx = (at(x - 1, y) - at(x + 1, y)) * strength;
      const ny = (at(x, y - 1) - at(x, y + 1)) * strength;
      const len = Math.hypot(nx, ny, 1);
      normal.set([(nx / len) * 127.5 + 127.5, (ny / len) * 127.5 + 127.5, (1 / len) * 127.5 + 127.5, 255], (y * width + x) * 4);
    }
  }
  return { width, height, albedo, normal, orm, mean: sum / (width * height) };
}
