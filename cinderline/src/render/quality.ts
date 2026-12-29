/** Lowers rendering quality, one step at a time, on devices that cannot keep up. */
export const QUALITY_LEVELS = [
  { pixelRatio: 2, shadows: true },
  { pixelRatio: 1.5, shadows: true },
  { pixelRatio: 1, shadows: true },
  { pixelRatio: 1, shadows: false },
];

/** Frames may average this long before quality drops; a 30 fps cap stays under it. */
const SLOW_MS = 40;
const WINDOW = 3;
const SETTLE = 5;
/** One stalled frame counts no more than this. */
const STALL_MS = 200;

export class QualityGovernor {
  level = 0;
  private samples: { at: number; ms: number }[] = [];
  private since: number | null = null;

  /** Feed one frame; `now` is in seconds. True when the level has just dropped. */
  push(ms: number, now: number, hidden: boolean): boolean {
    if (hidden) {
      this.samples = [];
      this.since = null;
      return false;
    }
    // Loading, returning to the tab and each change all get time to settle.
    this.since ??= now;
    if (now - this.since < SETTLE || this.level === QUALITY_LEVELS.length - 1) return false;
    this.samples.push({ at: now, ms: Math.min(ms, STALL_MS) });
    while (this.samples[0].at < now - WINDOW) this.samples.shift();
    if (now - this.samples[0].at < WINDOW * 0.9 || this.samples.length < 5) return false;
    const average = this.samples.reduce((sum, s) => sum + s.ms, 0) / this.samples.length;
    if (average <= SLOW_MS) return false;
    this.level++;
    this.samples = [];
    this.since = now;
    return true;
  }
}
