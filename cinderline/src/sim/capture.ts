/** Fuel stations and radio towers: whoever's infantry holds the ground takes them. */
import captureJson from '../../data/capture.json';
import { parseCapture, type CaptureDef } from './data';
import type { Point } from './pathfinding';
import { DT, type World } from './world';

const EVERY = 10;

export interface CapturePoint extends Point {
  readonly id: number;
  readonly kind: 'fuel' | 'tower';
  owner: number | null;
  /** Who is taking it, and how far along they are, 0 to 1. */
  claim: number | null;
  progress: number;
  /** The owner as the player last saw it. */
  known: number | null;
}

export class Capture {
  readonly def: CaptureDef = parseCapture(captureJson);
  points: CapturePoint[] = [];

  constructor(private world: World) {
    this.reset();
  }

  reset(): void {
    this.points = (this.world.map.points ?? []).map((p, id) => ({
      id, kind: p.kind, x: p.x + 0.5, y: p.y + 0.5, owner: null, claim: null, progress: 0, known: null,
    }));
  }

  /** Which sides have soldiers fit to hold ground here. */
  private present(p: Point): [boolean, boolean] {
    const out: [boolean, boolean] = [false, false];
    for (const u of this.world.units.values()) {
      if (u.down || u.inside !== null || u.def.kind !== 'infantry' || Math.hypot(u.x - p.x, u.y - p.y) > this.def.radius) continue;
      if (!this.world.squads.get(u.squadId)!.broken) out[u.team] = true;
    }
    return out;
  }

  step(): void {
    const { world, def } = this;
    if (world.tick % EVERY) return;
    const time = DT * EVERY;
    for (const p of this.points) {
      if (p.owner !== null && p.kind === 'fuel' && world.economy.supplied(p.owner)) {
        world.economy.teams[p.owner].fuel += def.fuelPerSecond * time;
      }
      const [a, b] = this.present(p);
      // Contested ground changes nothing until one side is gone.
      if (!(a && b)) {
        const side = a ? 0 : b ? 1 : null;
        const share = time / def.seconds;
        if (side === null || side === p.owner || (p.claim !== null && p.claim !== side)) {
          p.progress = Math.max(0, p.progress - share);
          if (p.progress === 0) p.claim = null;
        } else {
          p.claim = side;
          p.progress = Math.min(1, p.progress + share);
          if (p.progress > 1 - 1e-9) {
            p.owner = side;
            p.claim = null;
            p.progress = 0;
          }
        }
      }
      if (p.owner === 0 || !world.vision.enabled || world.vision.tile(0, p)) p.known = p.owner;
    }
  }

  /** Whether a building over these tiles would sit on a point. */
  covers(x: number, y: number, w: number, h: number): boolean {
    return this.points.some((p) => p.x > x - 1 && p.x < x + w + 1 && p.y > y - 1 && p.y < y + h + 1);
  }
}
