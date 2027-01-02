import type { Point } from './pathfinding';
import { TICK_RATE, type Unit, type World } from './world';

/** A fight stays "the same fight" until it has been quiet this long, and this far apart. */
const QUIET_SECONDS = 10;
const SAME_FIGHT = 15;

export type AlertKind = 'base' | 'truck' | 'squad';

/** Tells the player, once per fight, that something of theirs is being hit. */
export class Alerts {
  private fights: { kind: AlertKind; x: number; y: number; until: number }[] = [];

  constructor(private world: World) {}

  reset(): void {
    this.fights = [];
  }

  unit(u: Unit): void {
    const squad = this.world.squads.get(u.squadId);
    if (u.team !== 0 || !squad) return;
    this.report(squad.type === 'truck' ? 'truck' : 'squad', u, squad.title ?? squad.def.name);
  }

  structure(id: number): void {
    const base = this.world.economy.bases.get(id);
    if (base?.team === 0) this.report('base', { x: base.x + base.w / 2, y: base.y + base.h / 2 }, 'Base');
  }

  private report(kind: AlertKind, at: Point, name: string): void {
    const { tick } = this.world;
    this.fights = this.fights.filter((f) => f.until > tick);
    const until = tick + QUIET_SECONDS * TICK_RATE;
    const known = this.fights.find((f) => f.kind === kind && Math.hypot(f.x - at.x, f.y - at.y) < SAME_FIGHT);
    if (known) {
      // The fight may drift, so it is remembered where it is now.
      Object.assign(known, { x: at.x, y: at.y, until });
      return;
    }
    this.fights.push({ kind, x: at.x, y: at.y, until });
    this.world.emit({ type: 'alert', kind, name, at: { x: at.x, y: at.y } });
  }
}
