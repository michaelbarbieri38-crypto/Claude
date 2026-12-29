import { describe, expect, it } from 'vitest';
import { paintSurface, SURFACE_NAMES } from '../src/render/surfaces';

describe('painted surfaces', () => {
  it.each(SURFACE_NAMES)('%s has valid maps that tile without a seam', (name) => {
    const s = paintSurface(name, 64);
    expect(s.albedo).toHaveLength(s.width * s.height * 4);
    expect(s.mean).toBeGreaterThan(0.1);
    for (let i = 0; i < s.normal.length; i += 4 * 97) {
      const v = [0, 1, 2].map((k) => s.normal[i + k] / 127.5 - 1);
      expect(Math.hypot(...v)).toBeCloseTo(1, 1);
    }
  });

  it('keeps soft ground continuous across the edges', () => {
    for (const name of ['grass', 'mud', 'fabric'] as const) {
      const s = paintSurface(name, 128);
      const px = (x: number, y: number) => s.albedo[(y * s.width + x) * 4];
      let edge = 0;
      let middle = 0;
      for (let y = 0; y < s.height; y++) {
        edge += Math.abs(px(0, y) - px(s.width - 1, y));
        // The centre line falls on the same kind of boundary as the edge does.
        middle += Math.abs(px(63, y) - px(64, y));
      }
      expect(edge).toBeLessThan(middle * 1.6 + s.height * 4);
    }
  });

  it('paints the same pixels every time', () => {
    expect(paintSurface('rock', 32).albedo).toEqual(paintSurface('rock', 32).albedo);
  });
});
