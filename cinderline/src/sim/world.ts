import destructionJson from '../../data/destruction.json';
import economyJson from '../../data/economy.json';
import tacticsJson from '../../data/tactics.json';
import { BLEED_SECONDS, coverAt, damage, lineOfSight, rangeSlack, reachOf, SUPPRESSED, updateCombat, against } from './combat';
import { parseDestruction, parseEconomy, parseTactics, type DestructionDef, type EconomyDef, type MapDef, type TacticsDef, type TerrainTable, type UnitDef, type WeaponDef, parseAi, type Level } from './data';
import { Destruction, type StructureKind } from './destruction';
import { Economy } from './economy';
import { Engineering } from './engineering';
import type { MoveClass } from './grid';
import { Alerts, type AlertKind } from './alerts';
import { Air, GLIDE, type Cargo } from './air';
import { Capture } from './capture';
import { findSlots, nearestInRegion } from './formation';
import { Logistics } from './logistics';
import { casualty, retreatSpot, threatTo, updateMorale } from './morale';
import type { Grid } from './grid';
import { buildGrid } from './mapLoader';
import { findPath, searchStats, type Point } from './pathfinding';
import { makeRng } from './rng';
import { Smoke } from './smoke';
import { Support } from './support';
import { updateSupply } from './supply';
import { updateTactics } from './tactics';
import aiJson from '../../data/ai.json';
import { Commander } from './commander';
import { Vision } from './vision';

export const TICK_RATE = 20;
export const DT = 1 / TICK_RATE;
/** Caps path work per tick, in units and searched tiles, so large orders never stall a frame. */
const PATHS_PER_TICK = 12;
const TILES_PER_TICK = 12000;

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
  needsPath: boolean;
  team: number;
  hp: number;
  /** 0 calm to 1 flattened by incoming fire. */
  suppression: number;
  /** Tick until which having fired gives this unit away. */
  revealedUntil: number;
  /** The garrison this soldier is in. */
  inside: number | null;
  /** Flat on the ground until the fire properly lets up. */
  pinned: boolean;
  /** Where the last incoming fire came from, and how long ago. */
  threat: Point | null;
  threatAge: number;
  cooldown: number;
  /** Rounds left and tiles of fuel left; Infinity where supply does not apply. */
  ammo: number;
  fuel: number;
  targetId: number | null;
  moving: boolean;
  /** Carrying out a player or attack order, as opposed to moving on their own. */
  ordered: boolean;
  /** The spot to stay close to when looking for cover. */
  home: Point;
  /** Spot the player has ordered shelled; `structure` is -1 for open ground. */
  fireAt: (Point & { structure: number }) | null;
  down: boolean;
  bleed: number;
  /** An aircraft on its way to fill up, and where it goes back to. */
  refit: { back: Point } | null;
  /** What a flight is to do when it arrives. */
  errand: { kind: 'sweep'; at: Point } | { kind: 'load'; squad: number } | null;
  /** The squad a transport is carrying. */
  cargo: Cargo | null;
  carriedBy: number | null;
  rescue: { patient: number; phase: 'reach' | 'drag' | 'aid'; progress: number } | null;
}

export type GameEvent =
  | { type: 'shot'; from: Point; to: Point; splash: number; heavy: boolean; skyFrom?: boolean; skyTo?: boolean }
  | { type: 'burst'; at: Point; radius: number }
  | { type: 'death'; at: Point; vehicle: boolean }
  | { type: 'collapse'; kind: StructureKind; tiles: Point[] }
  | { type: 'alert'; kind: AlertKind; name: string; at: Point };

export interface Squad {
  id: number;
  type: string;
  def: UnitDef;
  unitIds: number[];
  team: number;
  /** Enemy squad this one has been told to destroy. */
  attack: number | null;
  attackAfter: number | null;
  /** Where the squad under attack was last seen. */
  lastSeen: Point | null;
  /** Nerve, from 1 down to 0. A broken squad runs and takes no orders until it rallies. */
  morale: number;
  broken: boolean;
  /** Holding its fire until an enemy walks into it. */
  overwatch: boolean;
  /** Tick until which its opening fire has the edge of surprise. */
  ambushUntil: number;
  /** Jobs an engineer squad has been given, the current one first. */
  jobs: number[];
  /** The garrison it is on its way into. */
  entering: number | null;
  /** The tick from which it may fall back again. */
  fallBackAt: number;
  /** Harm done to the enemy, which earns its rank. */
  damageDone: number;
  /** The name a veteran squad goes by. */
  title: string | null;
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
  readonly alerts: Alerts;
  rng: () => number;
  readonly destruction: Destruction;
  readonly economy: Economy;
  readonly logistics = new Logistics(this);
  readonly smoke: Smoke;
  readonly support = new Support(this);
  readonly engineering = new Engineering(this);
  readonly vision: Vision;
  readonly air: Air;
  readonly capture: Capture;
  /** Computer players. Empty when the map's scripted attack is in charge. */
  commanders: Commander[] = [];
  /** How hard team 1 plays from the next restart, or null for the scripted attack. */
  difficulty: Level | null = null;
  readonly ai = parseAi(aiJson);
  /** Off for battles that should never run short, like the stress test. */
  supplied = true;
  /** The map as it started, to restore on a restart. */
  private readonly pristine: Grid;
  private stalemate = false;

  constructor(
    readonly map: MapDef,
    terrain: TerrainTable,
    private unitDefs: Record<string, UnitDef>,
    readonly weapons: Record<string, WeaponDef>,
    destruction: DestructionDef = parseDestruction(destructionJson),
    economy: EconomyDef = parseEconomy(economyJson),
    readonly tactics: TacticsDef = parseTactics(tacticsJson),
  ) {
    for (const [id, def] of Object.entries(unitDefs)) {
      if (def.weapon && !weapons[def.weapon]) throw new Error(`Unit "${id}" uses unknown weapon "${def.weapon}"`);
    }
    this.grid = buildGrid(map, terrain, economy);
    this.pristine = buildGrid(map, terrain, economy);
    this.grid.takeNavChanges();
    this.smoke = new Smoke(this.grid);
    this.destruction = new Destruction(this.grid, map, destruction, (id, kind, tiles) => this.collapsed(id, kind, tiles), (id) => this.alerts.structure(id));
    this.alerts = new Alerts(this);
    this.economy = new Economy(this, map, economy);
    this.rng = makeRng(map.seed);
    this.vision = new Vision(this);
    this.air = new Air(this);
    this.capture = new Capture(this);
    this.spawnAll();
    this.vision.reset();
  }

  private spawnAll(): void {
    for (const s of this.map.spawns) this.spawn(s.unit, s, s.team ?? 0, s.attackAfter ?? null);
  }

  /** Starts the battle over, with the map's own armies unless `muster` fields others. */
  reset(muster?: () => void): void {
    this.units.clear();
    this.squads.clear();
    this.pathQueue = [];
    this.events = [];
    this.alerts.reset();
    this.tick = 0;
    this.nextId = 1;
    this.stalemate = false;
    this.grid.copyFrom(this.pristine);
    this.destruction.reset();
    this.supplied = true;
    this.economy.reset();
    this.logistics.reset();
    this.smoke.reset();
    this.support.reset();
    this.engineering.reset();
    this.rng = makeRng(this.map.seed);
    this.vision.enabled = true;
    this.commanders = [];
    if (muster) muster();
    else this.spawnAll();
    this.air.reset();
    this.capture.reset();
    this.vision.reset();
    // A set-up of one's own, like the stress test, is left to its script.
    if (this.difficulty && !muster) this.command(1, this.difficulty);
  }

  /** Hands a side to the computer. Its squads forget the map's scripted orders. */
  command(team: number, level: Level): Commander {
    for (const s of this.squads.values()) if (s.team === team) s.attackAfter = null;
    const commander = new Commander(this, team, this.ai[level]);
    this.commanders.push(commander);
    return commander;
  }

  commanded(team: number): boolean {
    return this.commanders.some((c) => c.team === team);
  }

  /**
   * Where both sides have an HQ, destroying it decides. Otherwise 'won' or 'lost' once
   * one side has nobody left standing, and 'draw' if the two can never meet.
   */
  outcome(): 'won' | 'lost' | 'draw' | null {
    if (this.economy.contested) {
      const ours = this.economy.hq(0);
      const theirs = this.economy.hq(1);
      if (ours && theirs) return null;
      return ours ? 'won' : theirs ? 'lost' : 'draw';
    }
    let mine = false;
    let theirs = false;
    let enemiesOnMap = false;
    for (const s of this.map.spawns) enemiesOnMap ||= s.team === 1;
    for (const u of this.units.values()) {
      if (u.down) continue;
      // Passengers are still in the battle.
      if (u.cargo) {
        if (u.team === 0) mine = true;
        else theirs = true;
      }
      if (u.team === 0) mine = true;
      else theirs = true;
    }
    if (!mine) return 'lost';
    if (!theirs && enemiesOnMap) return 'won';
    return this.stalemate ? 'draw' : null;
  }

  /** Only for units that carry a weapon. */
  weaponOf(u: Unit): WeaponDef {
    return this.weapons[u.def.weapon!];
  }

  unitDef(type: string): UnitDef {
    const def = this.unitDefs[type];
    if (!def) throw new Error(`Unknown unit type "${type}"`);
    return def;
  }

  emit(e: GameEvent): void {
    if (this.events.length < 500) this.events.push(e);
  }

  spawn(type: string, at: Point, team = 0, attackAfter: number | null = null): Squad {
    const def = this.unitDef(type);
    const supplied = this.economy.supplied(team);
    const cls = def.kind;
    const squad: Squad = { id: this.nextId++, type, def, unitIds: [], team, attack: null, attackAfter, lastSeen: null, morale: 1, broken: false, overwatch: false, ambushUntil: 0, jobs: [], entering: null, fallBackAt: 0, damageDone: 0, title: null };

    if (cls !== 'air') this.spawnOnGround(squad, def, cls, at, team, supplied);
    else {
      for (let i = 0; i < def.squadSize; i++) this.addUnit(squad, def, { x: at.x + i * def.radius * 2, y: at.y }, team, supplied);
    }
    this.squads.set(squad.id, squad);
    return squad;
  }

  private spawnOnGround(squad: Squad, def: UnitDef, cls: MoveClass, at: Point, team: number, supplied: boolean): void {
    const labels = this.grid.regions(cls);
    // Largest connected area, so a squad never spawns sealed inside a pocket.
    const sizes = new Map<number, number>();
    for (const l of labels) if (l >= 0) sizes.set(l, (sizes.get(l) ?? 0) + 1);
    const main = [...sizes].sort((a, b) => b[1] - a[1])[0]?.[0];
    if (main === undefined) throw new Error('Map has no open ground');

    const taken = [...this.units.values()].map((u) => ({ x: u.x, y: u.y, spacing: u.def.radius * 2 }));
    const slots = findSlots(this.grid, at, def.squadSize, def.radius * 2, main, cls, taken);
    for (const p of slots) this.addUnit(squad, def, p, team, supplied);
  }

  private addUnit(squad: Squad, def: UnitDef, p: Point, team: number, supplied: boolean): void {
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
      needsPath: false,
      team,
      hp: def.health,
      suppression: 0,
      pinned: false,
      inside: null,
      revealedUntil: 0,
      threat: null,
      threatAge: 0,
      cooldown: 0,
      ammo: !def.weapon ? 0 : supplied ? def.ammo! : Infinity,
      fuel: supplied && def.tank ? def.tank : Infinity,
      targetId: null,
      moving: false,
      ordered: false,
      home: { x: p.x, y: p.y },
      fireAt: null,
      down: false,
      refit: null,
      errand: null,
      cargo: null,
      bleed: 0,
      carriedBy: null,
      rescue: null,
    };
    // The enemy starts facing south, toward the player.
    if (team === 1) unit.heading = Math.PI / 2;
    this.units.set(unit.id, unit);
    squad.unitIds.push(unit.id);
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
      if (!squad || squad.broken || squad.team === enemy.team) continue;
      // A bomber takes an attack order as a spot to hit.
      if (squad.def.bomber) {
        const at = this.squadCentre(enemySquad);
        if (enemy.def.kind !== 'air') this.orderFireAt([id], at);
        continue;
      }
      // Nobody chases an aircraft they cannot hurt.
      if (enemy.def.kind === 'air' && !(squad.def.weapon && this.weapons[squad.def.weapon].vsAir >= 0.1)) continue;
      squad.attack = enemySquad;
      squad.lastSeen = this.squadCentre(enemySquad);
      squad.overwatch = false;
      squad.jobs = [];
      for (const u of this.squadUnits(id)) {
        if (u.down) continue;
        this.dropRescue(u);
        this.halt(u);
        u.fireAt = null;
        u.errand = null;
        if (u.refit) u.refit.back = { x: u.x, y: u.y };
      }
    }
  }

  orderMove(squadIds: number[], target: Point): void {
    this.march(squadIds.filter((id) => !this.squads.get(id)?.broken), target);
  }

  /** Moves squads whether or not they would listen to an order. `working` keeps their job list. */
  march(squadIds: number[], target: Point, working = false): void {
    const t = {
      x: Math.max(0.5, Math.min(this.grid.width - 0.5, target.x)),
      y: Math.max(0.5, Math.min(this.grid.height - 0.5, target.y)),
    };
    let ids = squadIds.filter((id) => this.squadUnits(id).some((u) => !u.down));
    for (const id of ids) {
      const squad = this.squads.get(id)!;
      if (!working) squad.jobs = [];
      this.engineering.leave(squad);
    }
    const dist = (id: number) => {
      const c = this.squadCentre(id);
      return Math.hypot(c.x - t.x, c.y - t.y);
    };
    ids = this.flyTo(ids, t);
    // Vehicles claim room first, then the closest squads.
    ids.sort(
      (a, b) =>
        Number(this.squads.get(b)!.def.kind === 'vehicle') -
          Number(this.squads.get(a)!.def.kind === 'vehicle') || dist(a) - dist(b),
    );

    const taken: { x: number; y: number; spacing: number }[] = [];
    for (const id of ids) {
      this.squads.get(id)!.attack = null;
      this.squads.get(id)!.overwatch = false;
      const units = this.squadUnits(id).filter((u) => !u.down);
      const def = this.squads.get(id)!.def;
      const cls = def.kind as MoveClass;
      const spacing = cls === 'vehicle' ? def.radius * 2.4 : 1;
      // A unit shoved onto a blocked tile takes the area of the nearest open one.
      const region = this.grid.regionAt(units[0].x, units[0].y, cls);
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
        u.fireAt = null;
        u.home = slot;
        u.goal = slot;
        u.path = [];
        u.needsPath = true;
        if (!this.pathQueue.includes(u.id)) this.pathQueue.push(u.id);
      }
    }
  }

  /** Sends the aircraft among these squads straight there, and hands back the rest. */
  private flyTo(ids: number[], t: Point): number[] {
    let n = 0;
    return ids.filter((id) => {
      const squad = this.squads.get(id)!;
      if (squad.def.kind !== 'air') return true;
      squad.attack = null;
      for (const u of this.squadUnits(id)) {
        // Aircraft spread out in a ring round the spot.
        const a = n * 2.4;
        const r = n ? 1.2 * Math.sqrt(n) : 0;
        n++;
        const to = {
          x: Math.max(0.5, Math.min(this.grid.width - 0.5, t.x + Math.cos(a) * r)),
          y: Math.max(0.5, Math.min(this.grid.height - 0.5, t.y + Math.sin(a) * r)),
        };
        u.home = to;
        u.errand = null;
        u.fireAt = null;
        // One on its way to a pad goes there first and flies here afterwards.
        if (u.refit) u.refit.back = to;
        else {
          this.walkTo(u, to);
          u.ordered = true;
        }
      }
      return false;
    });
  }

  orderStop(squadIds: number[]): void {
    for (const id of squadIds) {
      const squad = this.squads.get(id);
      if (!squad || squad.broken) continue;
      squad.attack = null;
      squad.overwatch = false;
      squad.jobs = [];
      squad.entering = null;
      for (const u of this.squadUnits(id)) {
        if (u.down) continue;
        this.dropRescue(u);
        this.halt(u);
        u.fireAt = null;
        u.home = { x: u.x, y: u.y };
      }
    }
  }

  /** Whether a squad carries anything that can damage the battlefield. */
  canShellSquad(squadId: number): boolean {
    const squad = this.squads.get(squadId);
    return !!squad?.def.weapon && this.weapons[squad.def.weapon].structure > 0;
  }

  /** Orders the heavy weapons among these squads to shell a spot; the rest carry on. */
  orderFireAt(squadIds: number[], target: Point): void {
    const x = Math.max(0.5, Math.min(this.grid.width - 0.5, target.x));
    const y = Math.max(0.5, Math.min(this.grid.height - 0.5, target.y));
    const structure = this.destruction.structureAt(Math.floor(x), Math.floor(y));
    for (const id of squadIds) {
      if (!this.canShellSquad(id) || this.squads.get(id)!.broken) continue;
      this.squads.get(id)!.attack = null;
      this.squads.get(id)!.overwatch = false;
      this.squads.get(id)!.jobs = [];
      for (const u of this.squadUnits(id)) {
        if (u.down) continue;
        this.dropRescue(u);
        this.halt(u);
        u.fireAt = { x, y, structure };
      }
    }
  }

  hurt(u: Unit, amount: number): void {
    damage(this, u, amount);
  }

  coverAt(at: Point, from: Point): number {
    return coverAt(this.grid, at, from);
  }

  sees(a: Point, b: Point): boolean {
    return lineOfSight(this.grid, a, b);
  }

  /** Whether a squad is under enough fire, and rested enough, to fall back now. */
  canFallBack(squadId: number): boolean {
    const squad = this.squads.get(squadId);
    if (!squad || squad.def.kind !== 'infantry' || squad.broken || this.tick < squad.fallBackAt) return false;
    return this.squadUnits(squadId).some((u) => !u.down && u.threat && (u.pinned || u.suppression >= SUPPRESSED || u.threatAge < 3));
  }

  /** Squads under fire throw smoke and run back to cover. */
  orderFallBack(squadIds: number[]): void {
    for (const id of squadIds) {
      if (!this.canFallBack(id)) continue;
      const squad = this.squads.get(id)!;
      const threat = threatTo(this, squad);
      if (!threat) continue;
      const c = this.squadCentre(id);
      const d = Math.hypot(threat.x - c.x, threat.y - c.y) || 1;
      const spot = retreatSpot(this, squad, threat);
      this.smoke.add({ x: c.x + ((threat.x - c.x) / d) * 2, y: c.y + ((threat.y - c.y) / d) * 2 }, this.tactics.smoke.radius, this.tactics.smoke.seconds);
      for (const u of this.squadUnits(id)) {
        if (u.down) continue;
        u.pinned = false;
        u.suppression = Math.min(u.suppression, 0.3);
      }
      squad.fallBackAt = this.tick + this.tactics.fallBack.cooldown * TICK_RATE;
      this.march([id], spot);
    }
  }

  /** Armed squads stop where they are and wait for a target worth the surprise. */
  orderOverwatch(squadIds: number[]): void {
    for (const id of squadIds) {
      const squad = this.squads.get(id);
      if (!squad?.def.weapon || squad.broken) continue;
      this.orderStop([id]);
      squad.overwatch = true;
    }
  }

  endShelling(u: Unit): void {
    u.fireAt = null;
    this.halt(u);
    u.home = { x: u.x, y: u.y };
  }

  halt(u: Unit): void {
    u.goal = null;
    u.path = [];
    u.needsPath = false;
    u.ordered = false;
  }

  /** A short move a soldier decides on alone; leaves the player's order untouched. */
  walkTo(u: Unit, to: Point): void {
    const path = u.def.kind === 'air' ? [{ x: to.x, y: to.y }] : findPath(this.grid, u, to, u.def.kind);
    if (!path) return;
    u.goal = { x: to.x, y: to.y };
    u.path = path;
    u.needsPath = false;
  }

  /** Heads to an attack position, planned through the shared path queue. */
  approach(u: Unit, goal: Point): void {
    u.goal = goal;
    u.home = goal;
    u.ordered = true;
    if (u.def.kind === 'air') return this.walkTo(u, goal);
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
    casualty(this, u);
    this.dropRescue(u);
    this.halt(u);
    u.down = true;
    u.fireAt = null;
    u.moving = false;
    u.hp = 0;
    u.suppression = 0;
    u.pinned = false;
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
    if (!u.down) casualty(this, u);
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
    if (cls === 'air') return this.walkTo(u, u.goal);
    let path = findPath(this.grid, u, u.goal, cls);
    if (!path) {
      // The goal was cut off: head for the closest ground that can still be reached.
      const region = this.grid.regionAt(u.x, u.y, cls);
      const alt = region >= 0 ? nearestInRegion(this.grid, u.goal, region, cls) : null;
      path = alt ? findPath(this.grid, u, alt, cls) : null;
      u.goal = alt;
    }
    if (!path) return this.halt(u);
    u.path = path;
  }

  private collapsed(id: number, kind: StructureKind, tiles: number[]): void {
    const at = tiles.map((i) => ({ x: (i % this.grid.width) + 0.5, y: Math.floor(i / this.grid.width) + 0.5 }));
    this.emit({ type: 'collapse', kind, tiles: at });
    this.economy.collapsed(id);
    this.engineering.collapsed(id);
    const fallen = new Set(tiles);
    for (const u of [...this.units.values()]) {
      if (kind === 'bridge' && u.def.kind !== 'air' && fallen.has(this.grid.index(Math.floor(u.x), Math.floor(u.y)))) this.remove(u);
      else if (u.fireAt?.structure === id) this.endShelling(u);
    }
  }

  private queuePath(u: Unit): void {
    u.needsPath = true;
    if (!this.pathQueue.includes(u.id)) this.pathQueue.push(u.id);
  }

  /** Whether a unit's remaining path runs over any of these tiles. */
  private crosses(u: Unit, tiles: Set<number>): boolean {
    let from: Point = u;
    for (const to of u.path) {
      const steps = Math.max(1, Math.ceil(Math.hypot(to.x - from.x, to.y - from.y) * 2));
      for (let s = 0; s <= steps; s++) {
        const x = Math.floor(from.x + ((to.x - from.x) * s) / steps);
        const y = Math.floor(from.y + ((to.y - from.y) * s) / steps);
        if (tiles.has(this.grid.index(x, y))) return true;
      }
      from = to;
    }
    return false;
  }

  /** After the map changes, units keep walking while a fresh path waits its turn. */
  private refreshPaths(): void {
    const { tiles, flipped } = this.grid.takeNavChanges();
    if (!tiles.size) return;
    for (const u of this.units.values()) {
      if (u.def.kind !== 'air' && u.goal && !u.needsPath && (flipped || this.crosses(u, tiles))) this.queuePath(u);
    }
  }

  /** Whether `u` has ground, now or reachable, from which it can hurt `e`. */
  private canEverShoot(u: Unit, e: Unit): boolean {
    if (!u.def.weapon) return false;
    const w = this.weaponOf(u);
    if (against(w, e) < 0.1) return false;
    // Anything that flies can get there, and a dry one can be refilled.
    if (u.def.kind === 'air') return true;
    const region = this.grid.regionAt(u.x, u.y, u.def.kind);
    const labels = this.grid.regions(u.def.kind);
    const far = w.range + rangeSlack(this);
    for (let y = Math.floor(e.y - far); y <= Math.floor(e.y + far); y++) {
      for (let x = Math.floor(e.x - far); x <= Math.floor(e.x + far); x++) {
        if (!this.grid.inBounds(x, y) || labels[this.grid.index(x, y)] !== region) continue;
        const p = { x: x + 0.5, y: y + 0.5 };
        if (Math.hypot(p.x - e.x, p.y - e.y) <= reachOf(this, u, e, p) && lineOfSight(this.grid, p, e)) return true;
      }
    }
    return false;
  }

  /** True once nobody can get at anybody who would let them. */
  private checkStalemate(): boolean {
    const able = [...this.units.values()].filter((u) => !u.down && u.def.weapon);
    const mine = able.filter((u) => u.team === 0);
    const theirs = able.filter((u) => u.team !== 0);
    if (!mine.length || !theirs.length) return false;
    // Units of one kind in one area with one weapon share an answer.
    const distinct = (units: Unit[]) => [
      ...new Map(units.map((u) => [`${u.def.weapon}:${u.def.kind}:${this.grid.regionAt(u.x, u.y, u.def.kind as MoveClass)}`, u])).values(),
    ];
    // Only squads that will come looking count as a threat on the move.
    const hunters = theirs.filter((u) => this.squads.get(u.squadId)!.attackAfter !== null);
    for (const u of distinct(mine)) if (theirs.some((e) => this.canEverShoot(u, e))) return false;
    for (const u of distinct(hunters)) if (mine.some((e) => this.canEverShoot(u, e))) return false;
    return !theirs.some((u) => mine.some((e) => {
      return Math.hypot(e.x - u.x, e.y - u.y) <= reachOf(this, u, e) && lineOfSight(this.grid, u, e);
    }));
  }

  step(): void {
    this.tick++;
    for (const u of this.units.values()) {
      u.px = u.x;
      u.py = u.y;
    }
    this.refreshPaths();
    this.economy.step();
    this.logistics.step();
    const start = searchStats.expanded;
    for (let n = 0; n < PATHS_PER_TICK && searchStats.expanded - start < TILES_PER_TICK && this.pathQueue.length; ) {
      const u = this.units.get(this.pathQueue.shift()!);
      if (!u?.needsPath) continue;
      this.plan(u);
      n++;
    }
    for (const u of this.units.values()) this.advance(u);
    this.separate();
    this.smoke.step(DT);
    this.support.step();
    this.engineering.step();
    this.vision.step();
    for (const c of this.commanders) c.step();
    this.air.step();
    this.capture.step();
    updateCombat(this);
    updateMorale(this);
    updateTactics(this);
    updateSupply(this);
    this.burn();
    for (const u of [...this.units.values()]) {
      if (!u.down) continue;
      // Bleeding stops while someone is treating the wound.
      const by = u.carriedBy === null ? undefined : this.units.get(u.carriedBy);
      if (by?.rescue?.phase !== 'aid') u.bleed -= this.onFire(u) ? DT * this.destruction.def.fire.bleedFactor : DT;
      if (u.bleed <= 0) this.remove(u);
    }
    if (this.tick % TICK_RATE === 0) this.stalemate = !this.economy.contested && this.destruction.bridgesDown > 0 && this.checkStalemate();
  }

  private onFire(u: Unit): boolean {
    return this.grid.burning(Math.floor(u.x), Math.floor(u.y));
  }

  private burn(): void {
    if (this.tick % TICK_RATE === 0) this.destruction.burnSecond();
    if (!this.destruction.fires.size) return;
    const hurt = this.destruction.def.fire.damagePerSecond * DT;
    for (const u of [...this.units.values()]) {
      if (u.def.kind === 'infantry' && u.inside === null && this.onFire(u)) damage(this, u, hurt);
    }
  }

  private advance(u: Unit): void {
    u.moving = false;
    if (u.def.kind === 'air') return this.fly(u);
    // A dry vehicle keeps its order and can still turn and shoot.
    if (u.down || u.inside !== null || !u.path.length || u.fuel <= 0) return;
    // Flattened soldiers stay put until the fire eases, unless the ground is burning.
    if (u.pinned && !this.onFire(u)) return;
    const cls = u.def.kind;
    const cost = this.grid.pace(Math.floor(u.x), Math.floor(u.y), cls);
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
      const arrives = d <= budget;
      const x = arrives ? p.x : u.x + ((p.x - u.x) / d) * budget;
      const y = arrives ? p.y : u.y + ((p.y - u.y) / d) * budget;
      const tx = Math.floor(x);
      const ty = Math.floor(y);
      // The way ahead has just closed: wait here for a new path.
      if ((tx !== Math.floor(u.x) || ty !== Math.floor(u.y)) && !this.grid.passable(tx, ty, cls)) {
        u.path = [];
        u.moving = false;
        this.queuePath(u);
        return;
      }
      u.fuel = Math.max(0, u.fuel - Math.min(d, budget));
      u.x = x;
      u.y = y;
      if (arrives) u.path.shift();
      budget = arrives ? budget - d : 0;
    }
    if (!u.path.length) {
      u.goal = null;
      u.ordered = false;
    }
  }

  /** Aircraft go straight over everything, burning fuel for as long as they are up. */
  private fly(u: Unit): void {
    // Down on a pad or waiting at home, the engine is off.
    if (u.refit && !u.path.length) return;
    let budget = u.def.speed * DT * (u.fuel > 0 ? 1 : GLIDE);
    u.fuel = Math.max(0, u.fuel - u.def.speed * DT);
    const p = u.path[0];
    if (!p) return;
    u.moving = true;
    const want = Math.atan2(p.y - u.y, p.x - u.x);
    u.heading = want;
    const d = Math.hypot(p.x - u.x, p.y - u.y);
    budget = Math.min(budget, d);
    if (d > 0) {
      u.x += ((p.x - u.x) / d) * budget;
      u.y += ((p.y - u.y) / d) * budget;
    }
    if (budget < d) return;
    u.path = [];
    u.goal = null;
    u.ordered = false;
  }

  /** Nudges overlapping units apart without pushing anyone into a wall. */
  private separate(): void {
    const all = [...this.units.values()].filter((u) => !u.down && u.inside === null && u.def.kind !== 'air');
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
      !this.grid.canStep(from.x, from.y, to.x, to.y, u.def.kind as MoveClass)
    ) return;
    u.x = x;
    u.y = y;
  }
}
