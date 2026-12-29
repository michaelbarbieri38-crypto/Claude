import { describe, expect, it } from 'vitest';
import { QualityGovernor } from '../src/render/quality';

/** Runs frames of one length for a stretch of time and returns the final level. */
function play(g: QualityGovernor, ms: number, seconds: number, from = 0, hidden = false): number {
  for (let t = from; t < from + seconds; t += ms / 1000) g.push(ms, t, hidden);
  return g.level;
}

describe('quality governor', () => {
  it('steps down on a slow device, waiting between steps, and stops at the last level', () => {
    const g = new QualityGovernor();
    expect(play(g, 70, 4.9)).toBe(0);
    expect(play(g, 70, 4, 4.9)).toBe(1);
    expect(play(g, 70, 60, 8.9)).toBe(3);
  });

  it('leaves a 30 fps cap, a single stall and a hidden tab alone', () => {
    expect(play(new QualityGovernor(), 33.4, 60)).toBe(0);
    const stall = new QualityGovernor();
    play(stall, 16, 10);
    stall.push(4000, 14, false);
    expect(play(stall, 16, 10, 14)).toBe(0);
    expect(play(new QualityGovernor(), 500, 60, 0, true)).toBe(0);
  });
});
