/** Mortar and artillery strikes called in from off the map. */
import { coverAt, damage, lineOfSight, spring, suppress } from './combat';
import type { TacticsDef } from './data';
import type { Point } from './pathfinding';
import { TICK_RATE, type World } from './world';

export type StrikeKind = keyof TacticsDef['strikes'];

export interface Strike {
  team: number;
  kind: StrikeKind;
  x: number;
  y: number;
  /** The tick the next shell lands. */
  next: number;
  left: number;
}

export class Support {
  pending: Strike[] = [];
  /** Tick from which each team may call each kind again. */
  private ready: Partial<Record<StrikeKind, number>>[] = [{}, {}];

  constructor(private world: World) {}

  reset(): void {
    this.pending = [];
    this.ready = [{}, {}];
  }

  /** Whole seconds until this kind can be called again. */
  cooling(team: number, kind: StrikeKind): number {
    return Math.max(0, Math.ceil(((this.ready[team][kind] ?? 0) - this.world.tick) / TICK_RATE));
  }

  /** Why a strike cannot be called at all right now, or null. */
  refusal(team: number, kind: StrikeKind): string | null {
    const { economy, tactics } = this.world;
    const def = tactics.strikes[kind];
    if (!economy.hq(team)) return 'no HQ';
    if (this.cooling(team, kind)) return 'reloading';
    if (economy.teams[team].alloy < def.alloy) return 'not enough alloy';
    if (economy.teams[team].ammo < def.ammo) return 'not enough ammo';
    return null;
  }

  /** Whether one of the team's units can see the spot. */
  private spotted(team: number, at: Point): boolean {
    const { grid, destruction, units } = this.world;
    const structure = destruction.structureAt(Math.floor(at.x), Math.floor(at.y));
    const own = structure < 0 ? undefined : new Set(destruction.tilesOf(structure));
    for (const u of units.values()) {
      if (u.team === team && !u.down && Math.hypot(u.x - at.x, u.y - at.y) <= u.def.sight && lineOfSight(grid, u, at, own)) return true;
    }
    return false;
  }

  private clamp(at: Point): Point {
    const { width, height } = this.world.grid;
    return { x: Math.max(0.5, Math.min(width - 0.5, at.x)), y: Math.max(0.5, Math.min(height - 0.5, at.y)) };
  }

  canCall(team: number, kind: StrikeKind, at: Point): string | null {
    return this.refusal(team, kind) ?? (this.spotted(team, this.clamp(at)) ? null : 'no unit can see it');
  }

  call(team: number, kind: StrikeKind, at: Point): string | null {
    const reason = this.canCall(team, kind, at);
    if (reason) return reason;
    const def = this.world.tactics.strikes[kind];
    const stock = this.world.economy.teams[team];
    stock.alloy -= def.alloy;
    stock.ammo -= def.ammo;
    this.ready[team][kind] = this.world.tick + def.cooldown * TICK_RATE;
    this.pending.push({ team, kind, ...this.clamp(at), next: this.world.tick + def.delay * TICK_RATE, left: def.shells });
    return null;
  }

  private land(s: Strike): void {
    const { world } = this;
    const def = world.tactics.strikes[s.kind];
    const angle = world.rng() * Math.PI * 2;
    const r = Math.sqrt(world.rng()) * def.spread;
    const at = { x: s.x + Math.cos(angle) * r, y: s.y + Math.sin(angle) * r };
    world.emit({ type: 'burst', at, radius: def.splash });
    // Shells do not care whose side anyone is on.
    for (const u of [...world.units.values()]) {
      const d = Math.hypot(u.x - at.x, u.y - at.y);
      if (d < def.splash + 1.5) {
        suppress(u, def.suppression, at);
        spring(world, u.squadId);
      }
      if (d >= def.splash) continue;
      const armoured = u.def.kind === 'vehicle' && !u.def.soft;
      const spared = u.def.kind === 'vehicle' ? 0 : coverAt(world.grid, u, at);
      damage(world, u, def.damage * (1 - (d / def.splash) * 0.6) * (armoured ? def.vsVehicle : 1) * (1 - spared));
    }
    world.destruction.hit(at, def);
  }

  step(): void {
    const tick = this.world.tick;
    for (const s of this.pending) {
      if (tick < s.next) continue;
      this.land(s);
      s.left--;
      s.next = tick + Math.round(this.world.tactics.strikes[s.kind].interval * TICK_RATE);
    }
    this.pending = this.pending.filter((s) => s.left > 0);
  }
}
