import { BLEED_SECONDS, PINNED, SUPPRESSED, updateCombat } from './combat';
import type { MapDef, TerrainTable, UnitDef, WeaponDef } from './data';
import { findSlots, nearestInRegion } from './formation';
import type { Grid } from './grid';
import { buildGrid } from './mapLoader';
import { findPath, searchStats, type Point } from './pathfinding';
import { makeRng } from './rng';
import { updateTactics } from './tactics';

export const TICK_RATE = 20;
export const DT = 1 / TICK_RATE;
/** Caps path work per tick, in units and searched tiles, so large orders never stall a frame. */
const PATHS_PER_TICK = 12;
const TILES_PER_TICK = 6000;

export interface Unit {
  id: number;
  squadId: number;
  def: UnitDef;
  x: number;
  y: number;
  /** Position last tick, for smooth rendering between ticks. */
  px: number;
  py: number;
  heading: number;
  goal: Point | null;
  path: Point[];
  pathVersion: number;
  needsPath: boolean;
  team: number;
  hp: number;
  /** 0 calm to 1 flattened by incoming fire. */
  suppression: number;
  /** Where the last incoming fire came from, and how long ago. */
  threat: Point | null;
  threatAge: number;
  cooldown: number;
  targetId: number | null;
  moving: boolean;
  /** Carrying out a player or attack order, as opposed to moving on their own. */
  ordered: boolean;
  /** The spot to stay close to when looking for cover. */
  home: Point;
  down: boolean;
  bleed: number;
  carriedBy: number | null;
  rescue: { patient: number; phase: 'reach' | 'drag' | 'aid'; progress: number } | null;
}

export type GameEvent =
  | { type: 'shot'; from: Point; to: Point; splash: number; heavy: boolean }
  | { type: 'death'; at: Point; vehicle: boolean };

export interface Squad {
  id: number;
  type: string;
  def: UnitDef;
  unitIds: number[];
  team: number;
  /** Enemy squad this one has been told to destroy. */
  attack: number | null;
  attackAfter: number | null;
}

export class World {
  readonly grid: Grid;
  readonly units = new Map<number, Unit>();
  readonly squads = new Map<number, Squad>();
  tick = 0;
  private nextId = 1;
  private pathQueue: number[] = [];
  /** Things that happened, for the view to draw. The view empties it. */
  events: GameEvent[] = [];
  rng: () => number;

  constructor(
    private map: MapDef,
    terrain: TerrainTable,
    private unitDefs: Record<string, UnitDef>,
    private weapons: Record<string, WeaponDef>,
  ) {
    for (const [id, def] of Object.entries(unitDefs)) {
      if (!weapons[def.weapon]) throw new Error(`Unit "${id}" uses unknown weapon "${def.weapon}"`);
    }
    this.grid = buildGrid(map, terrain);
    this.rng = makeRng(map.seed);
    this.spawnAll();
  }

  private spawnAll(): void {
    for (const s of this.map.spawns) this.spawn(s.unit, s, s.team ?? 0, s.attackAfter ?? null);
  }

  /** Starts the battle over. */
  reset(): void {
    this.units.clear();
    this.squads.clear();
    this.pathQueue = [];
    this.events = [];
    this.tick = 0;
    this.nextId = 1;
    this.rng = makeRng(this.map.seed);
    this.spawnAll();
  }

  /** 'won' or 'lost' once one side has nobody left standing. */
  outcome(): 'won' | 'lost' | null {
    let mine = false;
    let theirs = false;
    let enemiesOnMap = false;
    for (const s of this.map.spawns) enemiesOnMap ||= s.team === 1;
    for (const u of this.units.values()) {
      if (u.down) continue;
      if (u.team === 0) mine = true;
      else theirs = true;
    }
    if (!mine) return 'lost';
    return !theirs && enemiesOnMap ? 'won' : null;
  }

  weaponOf(u: Unit): WeaponDef {
    return this.weapons[u.def.weapon];
  }

  emit(e: GameEvent): void {
    if (this.events.length < 500) this.events.push(e);
  }

  spawn(type: string, at: Point, team = 0, attackAfter: number | null = null): Squad {
    const def = this.unitDefs[type];
    if (!def) throw new Error(`Unknown unit type "${type}"`);
    const cls = def.kind;
    const squad: Squad = { id: this.nextId++, type, def, unitIds: [], team, attack: null, attackAfter };

    const labels = this.grid.regions(cls);
    // Largest connected area, so a squad never spawns sealed inside a pocket.
    const sizes = new Map<number, number>();
    for (const l of labels) if (l >= 0) sizes.set(l, (sizes.get(l) ?? 0) + 1);
    const main = [...sizes].sort((a, b) => b[1] - a[1])[0]?.[0];
    if (main === undefined) throw new Error('Map has no open ground');

    const taken = [...this.units.values()].map((u) => ({ x: u.x, y: u.y, spacing: u.def.radius * 2 }));
    const slots = findSlots(this.grid, at, def.squadSize, def.radius * 2, main, cls, taken);
    for (const p of slots) {
      const unit: Unit = {
        id: this.nextId++,
        squadId: squad.id,
        def,
        x: p.x,
        y: p.y,
        px: p.x,
        py: p.y,
        heading: -Math.PI / 2,
        goal: null,
        path: [],
        pathVersion: this.grid.version,
        needsPath: false,
        team,
        hp: def.health,
        suppression: 0,
        threat: null,
        threatAge: 0,
        cooldown: 0,
        targetId: null,
        moving: false,
        ordered: false,
        home: { x: p.x, y: p.y },
        down: false,
        bleed: 0,
        carriedBy: null,
        rescue: null,
      };
      // The enemy starts facing south, toward the player.
      if (team === 1) unit.heading = Math.PI / 2;
      this.units.set(unit.id, unit);
      squad.unitIds.push(unit.id);
    }
    this.squads.set(squad.id, squad);
    return squad;
  }

  squadUnits(squadId: number): Unit[] {
    return this.squads.get(squadId)?.unitIds.map((id) => this.units.get(id)!) ?? [];
  }

  squadCentre(squadId: number): Point {
    const all = this.squadUnits(squadId);
    const able = all.filter((u) => !u.down);
    const us = able.length ? able : all;
    return {
      x: us.reduce((s, u) => s + u.x, 0) / us.length,
      y: us.reduce((s, u) => s + u.y, 0) / us.length,
    };
  }

  orderAttack(squadIds: number[], enemySquad: number): void {
    const enemy = this.squads.get(enemySquad);
    if (!enemy) return;
    for (const id of squadIds) {
      const squad = this.squads.get(id);
      if (!squad || squad.team === enemy.team) continue;
      squad.attack = enemySquad;
      for (const u of this.squadUnits(id)) {
        if (u.down) continue;
        this.dropRescue(u);
        this.halt(u);
      }
    }
  }

  orderMove(squadIds: number[], target: Point): void {
    const t = {
      x: Math.max(0.5, Math.min(this.grid.width - 0.5, target.x)),
      y: Math.max(0.5, Math.min(this.grid.height - 0.5, target.y)),
    };
    const ids = squadIds.filter((id) => this.squadUnits(id).some((u) => !u.down));
    const dist = (id: number) => {
      const c = this.squadCentre(id);
      return Math.hypot(c.x - t.x, c.y - t.y);
    };
    // Vehicles claim room first, then the closest squads.
    ids.sort(
      (a, b) =>
        Number(this.squads.get(b)!.def.kind === 'vehicle') -
          Number(this.squads.get(a)!.def.kind === 'vehicle') || dist(a) - dist(b),
    );

    const taken: { x: number; y: number; spacing: number }[] = [];
    for (const id of ids) {
      this.squads.get(id)!.attack = null;
      const units = this.squadUnits(id).filter((u) => !u.down);
      const def = this.squads.get(id)!.def;
      const cls = def.kind;
      const spacing = cls === 'vehicle' ? def.radius * 2.4 : 1;
      const labels = this.grid.regions(cls);
      // A unit shoved onto a blocked tile takes the area of the nearest open one.
      const first = units[0];
      let region = labels[this.grid.index(Math.floor(first.x), Math.floor(first.y))];
      if (region < 0) {
        for (let r = 1; region < 0 && r < 4; r++) {
          for (const [dx, dy] of [[r, 0], [-r, 0], [0, r], [0, -r]]) {
            const x = Math.floor(first.x) + dx;
            const y = Math.floor(first.y) + dy;
            if (region < 0 && this.grid.inBounds(x, y)) region = labels[this.grid.index(x, y)];
          }
        }
      }
      // Anchor each squad on the nearest free spot, then fill in around it so it stays together.
      const [anchor] = findSlots(this.grid, t, 1, spacing, region, cls, [...taken]);
      if (!anchor) continue;
      const slots = findSlots(this.grid, anchor, units.length, spacing, region, cls, taken);
      const free = [...units];
      for (const slot of slots) {
        // Each spot goes to the closest soldier still waiting for one.
        let best = 0;
        for (let i = 1; i < free.length; i++) {
          if (
            Math.hypot(free[i].x - slot.x, free[i].y - slot.y) <
            Math.hypot(free[best].x - slot.x, free[best].y - slot.y)
          ) best = i;
        }
        const u = free.splice(best, 1)[0];
        this.dropRescue(u);
        u.ordered = true;
        u.home = slot;
        u.goal = slot;
        u.path = [];
        u.needsPath = true;
        if (!this.pathQueue.includes(u.id)) this.pathQueue.push(u.id);
      }
    }
  }

  orderStop(squadIds: number[]): void {
    for (const id of squadIds) {
      const squad = this.squads.get(id);
      if (squad) squad.attack = null;
      for (const u of this.squadUnits(id)) {
        if (u.down) continue;
        this.dropRescue(u);
        this.halt(u);
        u.home = { x: u.x, y: u.y };
      }
    }
  }

  private halt(u: Unit): void {
    u.goal = null;
    u.path = [];
    u.needsPath = false;
    u.ordered = false;
  }

  /** A short move a soldier decides on alone; leaves the player's order untouched. */
  walkTo(u: Unit, to: Point): void {
    const path = findPath(this.grid, u, to, u.def.kind);
    if (!path) return;
    u.goal = { x: to.x, y: to.y };
    u.path = path;
    u.pathVersion = this.grid.version;
    u.needsPath = false;
  }

  /** Heads to an attack position, planned through the shared path queue. */
  approach(u: Unit, goal: Point): void {
    u.goal = goal;
    u.home = goal;
    u.ordered = true;
    u.path = [];
    u.needsPath = true;
    if (!this.pathQueue.includes(u.id)) this.pathQueue.push(u.id);
  }

  private dropRescue(u: Unit): void {
    const patient = u.rescue && this.units.get(u.rescue.patient);
    if (patient) patient.carriedBy = null;
    u.rescue = null;
  }

  knockDown(u: Unit): void {
    this.dropRescue(u);
    this.halt(u);
    u.down = true;
    u.moving = false;
    u.hp = 0;
    u.suppression = 0;
    u.targetId = null;
    u.bleed = BLEED_SECONDS;
  }

  revive(u: Unit): void {
    u.down = false;
    u.carriedBy = null;
    u.hp = u.def.health * 0.45;
    u.home = { x: u.x, y: u.y };
  }

  remove(u: Unit): void {
    this.dropRescue(u);
    this.units.delete(u.id);
    const squad = this.squads.get(u.squadId)!;
    squad.unitIds = squad.unitIds.filter((id) => id !== u.id);
    if (!squad.unitIds.length) this.squads.delete(squad.id);
    this.emit({ type: 'death', at: { x: u.x, y: u.y }, vehicle: u.def.kind === 'vehicle' });
  }

  private plan(u: Unit): void {
    u.needsPath = false;
    if (!u.goal) return;
    const cls = u.def.kind;
    let path = findPath(this.grid, u, u.goal, cls);
    if (!path) {
      // The goal was cut off: head for the closest ground that can still be reached.
      const region = this.grid.regions(cls)[this.grid.index(Math.floor(u.x), Math.floor(u.y))];
      const alt = region >= 0 ? nearestInRegion(this.grid, u.goal, region, cls) : null;
      path = alt ? findPath(this.grid, u, alt, cls) : null;
      u.goal = alt;
    }
    if (!path) return this.halt(u);
    u.path = path;
    u.pathVersion = this.grid.version;
  }

  step(): void {
    this.tick++;
    for (const u of this.units.values()) {
      u.px = u.x;
      u.py = u.y;
      if (u.goal && !u.needsPath && u.pathVersion !== this.grid.version) {
        u.needsPath = true;
        u.path = [];
        this.pathQueue.push(u.id);
      }
    }
    const start = searchStats.expanded;
    for (let n = 0; n < PATHS_PER_TICK && searchStats.expanded - start < TILES_PER_TICK && this.pathQueue.length; ) {
      const u = this.units.get(this.pathQueue.shift()!);
      if (!u?.needsPath) continue;
      this.plan(u);
      n++;
    }
    for (const u of this.units.values()) this.advance(u);
    this.separate();
    updateCombat(this);
    updateTactics(this);
    for (const u of [...this.units.values()]) {
      if (!u.down) continue;
      // Bleeding stops while someone is treating the wound.
      const by = u.carriedBy === null ? undefined : this.units.get(u.carriedBy);
      if (by?.rescue?.phase !== 'aid') u.bleed -= DT;
      if (u.bleed <= 0) this.remove(u);
    }
  }

  private advance(u: Unit): void {
    u.moving = false;
    if (u.down || !u.path.length) return;
    // Flattened soldiers stay put until the fire eases.
    if (u.suppression >= PINNED) return;
    const cls = u.def.kind;
    const cost = this.grid.cost(Math.floor(u.x), Math.floor(u.y), cls);
    let budget = (u.def.speed * DT) / (Number.isFinite(cost) ? cost : 1);
    if (u.suppression >= SUPPRESSED) budget *= 0.55;
    if (u.rescue?.phase === 'drag') budget *= 0.5;
    u.moving = true;

    const next = u.path[0];
    const want = Math.atan2(next.y - u.y, next.x - u.x);
    if (u.def.turnRate) {
      const diff = Math.atan2(Math.sin(want - u.heading), Math.cos(want - u.heading));
      const turn = u.def.turnRate * DT;
      u.heading += Math.max(-turn, Math.min(turn, diff));
      // Vehicles swing round before driving off.
      if (Math.abs(diff) > 0.9) return;
    } else {
      u.heading = want;
    }

    while (budget > 0 && u.path.length) {
      const p = u.path[0];
      const d = Math.hypot(p.x - u.x, p.y - u.y);
      if (d <= budget) {
        u.x = p.x;
        u.y = p.y;
        u.path.shift();
        budget -= d;
      } else {
        u.x += ((p.x - u.x) / d) * budget;
        u.y += ((p.y - u.y) / d) * budget;
        budget = 0;
      }
    }
    if (!u.path.length) {
      u.goal = null;
      u.ordered = false;
    }
  }

  /** Nudges overlapping units apart without pushing anyone into a wall. */
  private separate(): void {
    const all = [...this.units.values()].filter((u) => !u.down);
    for (let i = 0; i < all.length; i++) {
      for (let j = i + 1; j < all.length; j++) {
        const a = all[i];
        const b = all[j];
        const min = a.def.radius + b.def.radius;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        if (Math.abs(dx) >= min || Math.abs(dy) >= min) continue;
        const d = Math.hypot(dx, dy);
        if (d >= min) continue;
        const nx = d > 1e-6 ? dx / d : 1;
        const ny = d > 1e-6 ? dy / d : 0;
        const push = Math.min(0.04, (min - d) / 2);
        // Vehicles shoulder infantry aside.
        const wa = a.def.kind === b.def.kind ? 1 : a.def.kind === 'vehicle' ? 0 : 2;
        this.nudge(a, -nx * push * wa, -ny * push * wa);
        this.nudge(b, nx * push * (2 - wa), ny * push * (2 - wa));
      }
    }
  }

  private nudge(u: Unit, dx: number, dy: number): void {
    const x = u.x + dx;
    const y = u.y + dy;
    const from = { x: Math.floor(u.x), y: Math.floor(u.y) };
    const to = { x: Math.floor(x), y: Math.floor(y) };
    if (
      (from.x !== to.x || from.y !== to.y) &&
      !this.grid.canStep(from.x, from.y, to.x, to.y, u.def.kind)
    ) return;
    u.x = x;
    u.y = y;
  }
}
