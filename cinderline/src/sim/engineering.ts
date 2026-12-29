/** What engineers build, mines going off, and squads holding the buildings they raise. */
import type { MoveClass } from './grid';
import { blast } from './combat';
import { DEPOSIT_SIZE } from './data';
import type { Placement } from './economy';
import type { Point } from './pathfinding';
import { DT, type Squad, type Unit, type World } from './world';

export type WorkKind = 'sandbags' | 'mine' | 'repair' | 'garrison';

export interface Work {
  id: number;
  team: number;
  kind: WorkKind;
  x: number;
  y: number;
  w: number;
  h: number;
  /** Seconds of work done. */
  progress: number;
  /** The bridge being repaired. */
  structure: number;
}

export interface Garrison {
  id: number;
  team: number;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Mine {
  x: number;
  y: number;
  team: number;
}

type Rect = { x: number; y: number; w: number; h: number };
const gap = (r: Rect, p: Point): number => Math.hypot(Math.max(r.x - p.x, 0, p.x - r.x - r.w), Math.max(r.y - p.y, 0, p.y - r.y - r.h));
const overlaps = (a: Rect, b: Rect): boolean => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
/** Ground that can be built on or dug into. */
const DIGGABLE = ['grass', 'burnt', 'crater'];

export class Engineering {
  readonly works = new Map<number, Work>();
  readonly garrisons = new Map<number, Garrison>();
  mines: Mine[] = [];
  /** Tiles that have had sandbags laid on them. */
  readonly sandbags = new Set<number>();
  private nextId = 1;
  /** Seconds each wounded soldier in a garrison has been tended. */
  private tending = new Map<number, number>();

  constructor(private world: World) {}

  reset(): void {
    this.works.clear();
    this.garrisons.clear();
    this.mines = [];
    this.sandbags.clear();
    this.tending.clear();
    this.nextId = 1;
  }

  private def(kind: WorkKind) {
    return this.world.tactics.engineering[kind];
  }

  /** The area a job of this kind would cover with the pointer at `at`. */
  private area(kind: WorkKind, at: Point): Rect & { structure: number } {
    const { grid, destruction } = this.world;
    if (kind === 'repair') {
      const structure = destruction.fallenBridgeAt(Math.floor(at.x), Math.floor(at.y));
      if (structure >= 0) {
        const xs = destruction.tilesOf(structure).map((i) => i % grid.width);
        const ys = destruction.tilesOf(structure).map((i) => Math.floor(i / grid.width));
        const x = Math.min(...xs);
        const y = Math.min(...ys);
        return { x, y, w: Math.max(...xs) - x + 1, h: Math.max(...ys) - y + 1, structure };
      }
    }
    if (kind === 'garrison') {
      const { w, h } = this.world.tactics.engineering.garrison;
      return { x: Math.round(at.x - w / 2), y: Math.round(at.y - h / 2), w, h, structure: -1 };
    }
    return { x: Math.floor(at.x), y: Math.floor(at.y), w: 1, h: 1, structure: -1 };
  }

  /** An unfinished job of this kind at this spot, which another squad can take over. */
  private unfinished(team: number, kind: WorkKind, at: Point): Work | undefined {
    for (const work of this.works.values()) {
      if (work.team === team && work.kind === kind && gap(work, at) < 0.01) return work;
    }
    return undefined;
  }

  private problem(team: number, kind: WorkKind, area: Rect & { structure: number }): string | null {
    const { grid, destruction, economy } = this.world;
    const { x, y, w, h } = area;
    if (kind === 'repair') {
      if (area.structure < 0) return 'no fallen bridge there';
      if ([...this.works.values()].some((o) => o.structure === area.structure)) return 'already being repaired';
    } else {
      const margin = kind === 'garrison' ? 1 : 0;
      for (let ty = y - margin; ty < y + h + margin; ty++) {
        for (let tx = x - margin; tx < x + w + margin; tx++) {
          if (!grid.inBounds(tx, ty)) return 'off the map';
          if (grid.obstacle(tx, ty) !== 'none') return 'blocked';
          const terrain = grid.terrain(tx, ty);
          if (terrain === 'water' || terrain === 'ford' || terrain === 'bridge') return 'too close to water';
          const inside = tx >= x && ty >= y && tx < x + w && ty < y + h;
          if (!inside) continue;
          if (grid.burning(tx, ty)) return 'on fire';
          if (!DIGGABLE.includes(terrain) && !(kind !== 'garrison' && (terrain === 'road' || terrain === 'rubble'))) return 'needs open ground';
          if (grid.level(tx, ty) !== grid.level(x, y)) return 'ground is not flat';
        }
      }
      if ([...this.works.values()].some((o) => overlaps(o, area))) return 'already being built on';
      if (this.mines.some((m) => overlaps({ x: m.x, y: m.y, w: 1, h: 1 }, area))) return 'there is a mine there';
      if (kind === 'garrison') {
        const deposit = { w: DEPOSIT_SIZE, h: DEPOSIT_SIZE };
        if (this.world.map.deposits?.some((d) => overlaps({ ...d, ...deposit }, area))) return 'on a deposit';
      }
      if (kind === 'mine') {
        const laid = this.mines.filter((m) => m.team === team).length + [...this.works.values()].filter((o) => o.team === team && o.kind === 'mine').length;
        if (laid >= this.world.tactics.engineering.mine.cap) return 'limit reached';
      }
    }
    if (destruction.structureAt(x, y) >= 0) return 'blocked';
    if (economy.teams[team].alloy < this.def(kind).alloy) return 'not enough alloy';
    return null;
  }

  private builders(team: number, squadIds: number[]): Squad[] {
    return squadIds
      .map((id) => this.world.squads.get(id))
      .filter((s): s is Squad => !!s && s.team === team && !!s.def.builder && !s.broken && this.world.squadUnits(s.id).some((u) => !u.down));
  }

  /** The outline for a build at `at`, and what is wrong with it. */
  preview(team: number, squadIds: number[], kind: WorkKind, at: Point): Placement {
    const area = this.area(kind, at);
    const reason = !this.builders(team, squadIds).length ? 'needs engineers'
      : this.unfinished(team, kind, at) ? null
      : this.problem(team, kind, area);
    return { x: area.x, y: area.y, w: area.w, h: area.h, reason };
  }

  /** Puts a job on the engineers' list, paying for it unless it was already started. */
  order(team: number, squadIds: number[], kind: WorkKind, at: Point): string | null {
    const spot = this.preview(team, squadIds, kind, at);
    if (spot.reason) return spot.reason;
    let work = this.unfinished(team, kind, at);
    if (!work) {
      const area = this.area(kind, at);
      this.world.economy.teams[team].alloy -= this.def(kind).alloy;
      work = { id: this.nextId++, team, kind, progress: 0, ...area };
      this.works.set(work.id, work);
    }
    for (const squad of this.builders(team, squadIds)) {
      // The first job sends them off at once; later ones wait their turn.
      if (!squad.jobs.length) this.world.orderStop([squad.id]);
      if (!squad.jobs.includes(work.id)) squad.jobs.push(work.id);
    }
    return null;
  }

  /** Open ground beside an area, the closest to `from` that can be walked to. */
  private approach(area: Rect, from: Unit): Point | null {
    const { grid } = this.world;
    const reach = this.world.tactics.engineering.reach;
    const region = grid.regionAt(from.x, from.y, 'infantry');
    const labels = grid.regions('infantry');
    let best: Point | null = null;
    let bestD = Infinity;
    for (let y = area.y - 2; y < area.y + area.h + 2; y++) {
      for (let x = area.x - 2; x < area.x + area.w + 2; x++) {
        if (!grid.inBounds(x, y) || labels[grid.index(x, y)] !== region) continue;
        const p = { x: x + 0.5, y: y + 0.5 };
        const off = gap(area, p);
        if (off === 0 || off > reach - 0.3) continue;
        const d = Math.hypot(p.x - from.x, p.y - from.y);
        if (d < bestD) {
          bestD = d;
          best = p;
        }
      }
    }
    return best;
  }

  private labour(squad: Squad): void {
    while (squad.jobs.length && !this.works.has(squad.jobs[0])) squad.jobs.shift();
    const work = this.works.get(squad.jobs[0]);
    if (!work || squad.broken) return;
    const units = this.world.squadUnits(squad.id).filter((u) => !u.down);
    if (!units.length) return;
    const near = units.some((u) => !u.pinned && u.inside === null && gap(work, u) <= this.world.tactics.engineering.reach);
    if (near) {
      // One squad or three, a job takes as long.
      work.progress += DT;
      if (work.progress >= this.def(work.kind).seconds) this.complete(work);
    } else if (this.world.tick % 20 === 0 && units.every((u) => !u.goal && !u.pinned)) {
      const spot = this.approach(work, units[0]);
      if (spot) this.world.march([squad.id], spot, true);
      else squad.jobs.shift();
    }
  }

  private complete(work: Work): void {
    const { grid, destruction } = this.world;
    this.works.delete(work.id);
    if (work.kind === 'sandbags') {
      grid.setTerrain(work.x, work.y, 'sandbags');
      this.sandbags.add(grid.index(work.x, work.y));
    } else if (work.kind === 'mine') {
      this.mines.push({ x: work.x, y: work.y, team: work.team });
    } else if (work.kind === 'repair') {
      destruction.rebuild(work.structure);
    } else {
      // Anyone standing on the plot is moved off before the walls go up.
      for (const u of this.world.units.values()) {
        if (u.inside === null && u.x >= work.x && u.y >= work.y && u.x < work.x + work.w && u.y < work.y + work.h) this.putOutside(u, work);
      }
      const tiles: number[] = [];
      for (let y = work.y; y < work.y + work.h; y++) {
        for (let x = work.x; x < work.x + work.w; x++) {
          grid.setObstacle(x, y, 'building');
          tiles.push(grid.index(x, y));
        }
      }
      const id = destruction.add('garrison', tiles, this.world.tactics.engineering.garrison.hp);
      this.garrisons.set(id, { id, team: work.team, x: work.x, y: work.y, w: work.w, h: work.h });
    }
  }

  /** Moves a unit to open ground beside an area, before or after it was on it. */
  private putOutside(u: Unit, area: Rect): void {
    const { grid } = this.world;
    // Only soldiers and builders end up here.
    const cls = u.def.kind as MoveClass;
    let best: Point | null = null;
    for (let r = 1; r <= 4 && !best; r++) {
      for (let y = area.y - r; y < area.y + area.h + r && !best; y++) {
        for (let x = area.x - r; x < area.x + area.w + r; x++) {
          const outside = x < area.x || y < area.y || x >= area.x + area.w || y >= area.y + area.h;
          if (!outside || !grid.passable(x, y, cls)) continue;
          const p = { x: x + 0.5, y: y + 0.5 };
          if ([...this.world.units.values()].some((o) => o !== u && o.inside === null && Math.hypot(o.x - p.x, o.y - p.y) < 0.6)) continue;
          best = p;
          break;
        }
      }
    }
    if (!best) return;
    Object.assign(u, { x: best.x, y: best.y, px: best.x, py: best.y, home: best });
    u.inside = null;
  }

  /** The squad holding or heading into a garrison. */
  occupant(id: number): Squad | undefined {
    for (const s of this.world.squads.values()) {
      if (s.entering === id) return s;
    }
    for (const u of this.world.units.values()) if (u.inside === id) return this.world.squads.get(u.squadId);
    return undefined;
  }

  garrisonAt(x: number, y: number): Garrison | undefined {
    return this.garrisons.get(this.world.destruction.structureAt(Math.floor(x), Math.floor(y)));
  }

  /** Sends the first infantry squad that can into a building. Returns why none could. */
  enter(squadIds: number[], id: number): string | null {
    const g = this.garrisons.get(id);
    if (!g) return 'no building there';
    const holder = this.occupant(id);
    if (holder) return squadIds.includes(holder.id) ? null : 'already held';
    for (const squadId of squadIds) {
      const squad = this.world.squads.get(squadId);
      if (!squad || squad.team !== g.team || squad.def.kind !== 'infantry' || squad.broken) continue;
      const lead = this.world.squadUnits(squad.id).find((u) => !u.down);
      if (!lead) continue;
      this.world.orderStop([squad.id]);
      const door = this.approach(g, lead);
      if (!door) return 'cannot get there';
      this.world.march([squad.id], door);
      squad.entering = id;
      return null;
    }
    return 'only soldiers fit';
  }

  /** Takes a squad out of its building, onto open ground beside it. */
  leave(squad: Squad): void {
    squad.entering = null;
    for (const u of this.world.squadUnits(squad.id)) {
      const g = u.inside === null ? undefined : this.garrisons.get(u.inside);
      if (g) this.putOutside(u, g);
    }
  }

  private admit(squad: Squad): void {
    const g = this.garrisons.get(squad.entering!);
    if (!g) {
      squad.entering = null;
      return;
    }
    for (const u of this.world.squadUnits(squad.id)) {
      if (u.down || u.inside !== null || gap(g, u) > this.world.tactics.engineering.reach) continue;
      const held = [...this.world.units.values()].filter((o) => o.inside === g.id);
      const slot = held.length % (g.w * g.h);
      const p = { x: g.x + (slot % g.w) + 0.5, y: g.y + Math.floor(slot / g.w) + 0.5 };
      this.world.halt(u);
      Object.assign(u, { x: p.x, y: p.y, px: p.x, py: p.y, home: p, pinned: false });
      u.inside = g.id;
    }
    if (this.world.squadUnits(squad.id).every((u) => u.down || u.inside === g.id)) squad.entering = null;
  }

  /** A building has come down on whoever was in it. */
  collapsed(id: number): void {
    const g = this.garrisons.get(id);
    if (!g) return;
    this.garrisons.delete(id);
    for (const squad of this.world.squads.values()) if (squad.entering === id) squad.entering = null;
    for (const u of [...this.world.units.values()]) {
      if (u.inside !== id) continue;
      // The rubble left behind is open ground, so they are already clear of walls.
      u.inside = null;
      u.suppression = 1;
      u.pinned = true;
      this.world.hurt(u, u.def.health * this.world.tactics.engineering.garrison.collapseDamage);
    }
  }

  private tend(): void {
    for (const u of this.world.units.values()) {
      if (!u.down || u.inside === null) continue;
      if (!this.world.squadUnits(u.squadId).some((o) => !o.down && o.inside === u.inside)) continue;
      const done = (this.tending.get(u.id) ?? 0) + DT;
      this.tending.set(u.id, done);
      u.bleed += DT;
      if (done >= this.world.tactics.engineering.garrison.tendSeconds) {
        this.tending.delete(u.id);
        this.world.revive(u);
      }
    }
  }

  private trip(): void {
    const def = this.world.tactics.engineering.mine;
    this.mines = this.mines.filter((m) => {
      const at = { x: m.x + 0.5, y: m.y + 0.5 };
      for (const u of this.world.units.values()) {
        if (u.team === m.team || u.down || u.inside !== null || u.def.kind === 'air') continue;
        if (Math.hypot(u.x - at.x, u.y - at.y) > Math.max(0.6, u.def.radius)) continue;
        this.world.emit({ type: 'burst', at, radius: def.splash });
        blast(this.world, at, def);
        return false;
      }
      return true;
    });
  }

  step(): void {
    for (const squad of this.world.squads.values()) {
      if (squad.jobs.length) this.labour(squad);
      if (squad.entering !== null) this.admit(squad);
    }
    this.trip();
    this.tend();
  }
}
