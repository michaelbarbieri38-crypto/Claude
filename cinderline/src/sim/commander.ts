/**
 * The computer opponent. It gives the same orders a player can, and learns about the
 * other side only through what its own units see.
 */
import { DEPOSIT_SIZE, type AiProfile, type BaseKind } from './data';
import { centreOf, type Base } from './economy';
import type { Point } from './pathfinding';
import { TICK_RATE, type Squad, type World } from './world';

/** A squad it has seen, where it was, and when. */
export interface Sighting {
  at: Point;
  type: string;
  tick: number;
}

interface Target {
  /** A squad to hunt, a base to knock down, or just a place to look at. */
  squad?: number;
  base?: number;
  /** A capture point to stand on. */
  point?: number;
  at: Point;
}

interface Wave {
  squads: number[];
  phase: 'gather' | 'attack';
  since: number;
  /** What it was worth when it set out. */
  strength: number;
  target: Target | null;
  /** When the target was picked. */
  chosen: number;
}

/** Seconds a sighting is believed once nobody can check it. */
const MEMORY = 90;
/** Below this many rounds in store it buys nothing that would starve its ammunition works. */
const AMMO_RESERVE = 300;
/** Aircraft keep this far from anti-air it knows about. */
const FLAK = 15;
/** Anti-air squads bought once the other side has been seen flying. */
const MISSILE_TEAMS = 2;
/** It saves up for a gunship only while it has at least this much of an army. */
const ARMY_FIRST = 8;
/** Air is bought from money to spare; buying it sooner cost Hard its matches against Easy. */
const AIR_SURPLUS = 500;
/** Seconds after buying a gunship before it will buy another, so losses do not drain the army. */
const GUNSHIP_EVERY = 240;
/** Seconds between drone sweeps. */
const SWEEP_EVERY = 90;
/** Enemies this close to something of its own are answered. */
const ALARM = 13;
const ARMY = [
  { type: 'rifle_squad', share: 0.4, vsArmour: 0 },
  { type: 'rocket_team', share: 0.15, vsArmour: 0.25 },
  { type: 'battle_tank', share: 0.2, vsArmour: 0.1 },
  { type: 'scout_car', share: 0.15, vsArmour: 0 },
  { type: 'recon_team', share: 0.1, vsArmour: 0 },
];
const VALUE: Record<string, number> = { truck: 30, pump: 22, mine: 22, cache: 16, pad: 24, turret: 6, point: 18 };

const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

export class Commander {
  readonly squads = new Map<number, Sighting>();
  readonly bases = new Map<number, { kind: BaseKind; at: Point }>();
  wave: Wave | null = null;
  wavesSent = 0;
  /** Set for good once an enemy aircraft has been seen. */
  seenAir = false;
  private droneLeg = 0;
  private nextGunship = 0;
  private nextBomber = 0;
  private nextSweep = 0;
  /** Who it believes holds each capture point. */
  readonly owners = new Map<number, number>();
  /** Squads sent to take a point, by point. */
  private captors = new Map<number, number>();
  private nextThink = 0;
  private nextWave: number;
  private scout: number | null = null;
  private scoutLeg = 0;

  constructor(
    private world: World,
    readonly team: number,
    readonly profile: AiProfile,
  ) {
    this.nextWave = profile.firstWaveSeconds * TICK_RATE;
  }

  private get foe(): number {
    return 1 - this.team;
  }

  step(): void {
    const { world } = this;
    if (world.tick < this.nextThink || !world.economy.hq(this.team)) return;
    this.nextThink = world.tick + Math.round(this.profile.thinkSeconds * TICK_RATE);
    this.remember();
    if (this.profile.tactics) this.fallBack();
    const alarmed = this.defend();
    this.spend();
    this.reconnoitre();
    this.hold();
    this.campaign();
    this.posts(alarmed);
    this.fly();
    this.strike();
  }

  /** Updates what it knows from what its side can see right now. */
  private remember(): void {
    const { world } = this;
    const seen = new Map<number, Point[]>();
    for (const u of world.units.values()) {
      if (u.team !== this.foe || u.down || !world.vision.sees(this.team, u)) continue;
      if (u.def.kind === 'air') this.seenAir = true;
      seen.set(u.squadId, [...(seen.get(u.squadId) ?? []), { x: u.x, y: u.y }]);
    }
    for (const [id, spots] of seen) {
      const at = { x: spots.reduce((s, p) => s + p.x, 0) / spots.length, y: spots.reduce((s, p) => s + p.y, 0) / spots.length };
      this.squads.set(id, { at, type: world.squads.get(id)!.type, tick: world.tick });
    }
    for (const [id, s] of this.squads) {
      if (seen.has(id)) continue;
      // Looked where they were and found nothing, or too long ago to mean much.
      if (world.vision.tile(this.team, s.at) || world.tick - s.tick > MEMORY * TICK_RATE) this.squads.delete(id);
    }
    for (const p of world.capture.points) {
      if (p.owner === this.team || world.vision.tile(this.team, p)) {
        if (p.owner === null) this.owners.delete(p.id);
        else this.owners.set(p.id, p.owner);
      }
    }
    for (const b of world.economy.bases.values()) {
      if (b.team === this.foe && this.sighted(b)) this.bases.set(b.id, { kind: b.kind, at: centreOf(b) });
    }
    for (const [id, b] of this.bases) {
      if (!world.economy.bases.has(id) && world.vision.tile(this.team, b.at)) this.bases.delete(id);
    }
  }

  private sighted(b: Base): boolean {
    for (let y = b.y; y < b.y + b.h; y++) {
      for (let x = b.x; x < b.x + b.w; x++) if (this.world.vision.tile(this.team, { x, y })) return true;
    }
    return false;
  }

  /** Its ground army. Aircraft and missile teams have jobs of their own. */
  private armed(): Squad[] {
    return this.mine().filter((s) => s.def.weapon && s.def.kind !== 'air' && s.type !== 'missile_team');
  }

  private mine(): Squad[] {
    return [...this.world.squads.values()].filter((s) => s.team === this.team);
  }

  /** How many of a type it has, counting those being built. */
  private owned(type: string): number {
    return this.mine().filter((s) => s.type === type).length + this.world.economy.teams[this.team].queue.filter((q) => q.type === type).length;
  }

  /** Whether a squad of its own can do anything to a squad of this type. */
  private hurts(s: Squad, type: string): boolean {
    const flying = this.world.unitDef(type).kind === 'air';
    return !!s.def.weapon && (flying ? this.world.weapons[s.def.weapon].vsAir >= 0.1 : s.type !== 'missile_team');
  }

  /** Fit to be sent somewhere: nerve, ammunition and somebody standing. */
  private fit(s: Squad): boolean {
    const units = this.world.squadUnits(s.id).filter((u) => !u.down);
    return !s.broken && units.length > 0 && units.some((u) => u.ammo >= (s.def.ammo ?? 0) * 0.25);
  }

  /** Alloy's worth of what is left of a squad. */
  private worth(s: Squad): number {
    const full = s.def.squadSize * s.def.health;
    const have = this.world.squadUnits(s.id).reduce((sum, u) => sum + (u.down ? 0 : u.hp), 0);
    return ((s.def.cost.alloy + (s.def.cost.fuel ?? 0)) * have) / full;
  }

  private hurtsBuildings(id: number): boolean {
    return this.world.canShellSquad(id);
  }

  /** Where home guards wait: a few steps out from the HQ, toward the enemy. */
  private rally(forward = 9): Point {
    const hq = centreOf(this.world.economy.hq(this.team)!);
    const theirs = this.world.economy.hq(this.foe);
    const to = theirs ? centreOf(theirs) : { x: this.world.grid.width / 2, y: this.world.grid.height / 2 };
    const d = dist(hq, to) || 1;
    return { x: hq.x + ((to.x - hq.x) / d) * forward, y: hq.y + ((to.y - hq.y) / d) * forward };
  }

  private send(s: Squad, to: Point): void {
    const units = this.world.squadUnits(s.id);
    // Re-ordering a squad already on its way would make it stop and think again.
    if (units.some((u) => u.goal && dist(u.goal, to) < 6)) return;
    if (dist(this.world.squadCentre(s.id), to) < 4) return;
    this.world.orderMove([s.id], to);
  }

  /** Meets anything seen near its buildings or trucks. True if something was. */
  private defend(): boolean {
    const { world } = this;
    const mine: Point[] = [...world.economy.bases.values()].filter((b) => b.team === this.team).map(centreOf);
    for (const u of world.units.values()) if (u.team === this.team && u.def.soft && !u.down) mine.push(u);
    const threats = [...this.squads].filter(([, s]) => s.tick === world.tick && mine.some((p) => dist(p, s.at) < ALARM));
    if (!threats.length) return false;
    const home = centreOf(world.economy.hq(this.team)!);
    const desperate = threats.some(([, s]) => world.unitDef(s.type).kind !== 'air' && dist(home, s.at) < ALARM);
    if (desperate && this.wave) this.callOff();
    const free = [...this.armed(), ...this.mine().filter((s) => s.type === 'missile_team')]
      .filter((s) => this.fit(s) && !this.wave?.squads.includes(s.id) && s.id !== this.scout);
    for (const s of free) {
      const answerable = threats.filter(([, t]) => this.hurts(s, t.type));
      if (!answerable.length || (s.attack !== null && answerable.some(([id]) => id === s.attack))) continue;
      const here = world.squadCentre(s.id);
      // Rockets go for armour, everyone else for whoever is nearest.
      const score = ([, t]: [number, Sighting]) =>
        dist(here, t.at) - (s.def.weapon === 'rocket' && world.unitDef(t.type).kind === 'vehicle' ? 15 : 0);
      const [id] = answerable.reduce((a, b) => (score(b) < score(a) ? b : a));
      world.orderAttack([s.id], id);
    }
    return true;
  }

  /** Lost sites first, then trucks, then whatever the army is shortest of. */
  private spend(): void {
    const { world } = this;
    const { economy } = world;
    const stock = economy.teams[this.team];
    if (this.rebuild()) return;
    if (stock.queue.length >= 2) return;
    if (this.guardSky()) return;
    // A bigger army than it can use only clogs the roads and slows the game.
    const full = this.armed().length + stock.queue.length >= this.profile.maxSquads;
    const have = economy.count(this.team);
    const sites = economy.sites(this.team).length;
    if (have.trucks < Math.min(economy.def.caps.trucks, sites + 1)) {
      economy.buy(this.team, 'truck');
      return;
    }
    if (this.airForce() || full) return;
    const count = new Map<string, number>();
    for (const s of this.armed()) count.set(s.type, (count.get(s.type) ?? 0) + 1);
    for (const q of stock.queue) count.set(q.type, (count.get(q.type) ?? 0) + 1);
    const armour = [...this.squads.values()].some((s) => world.unitDef(s.type).kind === 'vehicle' && !world.unitDef(s.type).soft);
    const total = [...count.values()].reduce((a, b) => a + b, 0);
    const wanted = ARMY.filter((a) => {
      const cost = world.unitDef(a.type).cost;
      // Do not sit on a full purse waiting for fuel that is not coming.
      return !(cost.fuel ?? 0) || stock.fuel >= cost.fuel!;
    })
      .map((a) => ({ type: a.type, short: (a.share + (armour ? a.vsArmour : 0)) * (total + 1) - (count.get(a.type) ?? 0) }))
      .sort((a, b) => b.short - a.short);
    if (!count.get('recon_team')) wanted.unshift({ type: 'recon_team', short: 1 });
    const next = wanted[0];
    // Saving for the right thing beats buying the wrong one; `buy` refuses until then.
    if (!next) return;
    // Alloy under the armory's floor is not turned into rounds, so a dry army comes first.
    const floor = stock.ammo < AMMO_RESERVE ? economy.def.armory.alloyFloor : 0;
    if (stock.alloy - world.unitDef(next.type).cost.alloy >= floor) economy.buy(this.team, next.type);
  }

  /** Once it has seen aircraft: missile teams, then turrets by the HQ. */
  private guardSky(): boolean {
    const { economy } = this.world;
    if (!this.seenAir) return false;
    if (this.owned('missile_team') < MISSILE_TEAMS) {
      economy.buy(this.team, 'missile_team');
      return true;
    }
    const have = [...economy.bases.values()].filter((b) => b.team === this.team && b.kind === 'turret').length;
    if (have < this.profile.turrets && economy.teams[this.team].alloy >= economy.def.bases.turret.cost + 100) this.build('turret');
    return false;
  }

  /** A pad and aircraft, after the first wave. True while it is buying or saving for one. */
  private airForce(): boolean {
    const { economy } = this.world;
    const { drones, gunships } = this.profile;
    if (!this.wavesSent || drones + gunships === 0 || this.armed().length < ARMY_FIRST) return false;
    const stock = economy.teams[this.team];
    // Pads and gunships drink from the same store as the army's rifles.
    if (stock.ammo < AMMO_RESERVE || stock.alloy < AIR_SURPLUS) return false;
    if (!economy.sites(this.team).some((b) => b.kind === 'pad')) {
      if (stock.alloy >= economy.def.bases.pad.cost) this.build('pad');
      return true;
    }
    if (this.owned('drone') < drones) {
      economy.buy(this.team, 'drone');
      return true;
    }
    const bomber = this.world.unitDef('bomber').cost;
    if (this.world.tick >= this.nextBomber && this.owned('bomber') < this.profile.bombers && stock.alloy >= bomber.alloy && stock.fuel >= bomber.fuel!) {
      if (!economy.buy(this.team, 'bomber')) this.nextBomber = this.world.tick + GUNSHIP_EVERY * TICK_RATE;
      return true;
    }
    if (this.world.tick < this.nextGunship || this.owned('gunship') >= gunships || stock.fuel < this.world.unitDef('gunship').cost.fuel!) return false;
    if (!economy.buy(this.team, 'gunship')) this.nextGunship = this.world.tick + GUNSHIP_EVERY * TICK_RATE;
    return true;
  }

  /** Puts a building on the first open ground it can find behind the HQ. */
  private build(kind: 'pad' | 'turret'): void {
    const at = this.rally(kind === 'pad' ? 6 : 9);
    for (let r = 0; r <= 12; r += 3) {
      for (const [dx, dy] of [[r, 0], [-r, 0], [0, r], [0, -r], [r, r], [-r, r], [r, -r], [-r, -r]]) {
        if (!this.world.economy.place(this.team, kind, { x: at.x + dx, y: at.y + dy })) return;
      }
    }
  }

  /** Whether anti-air it knows of covers a spot. */
  private flak(at: Point): boolean {
    return (
      [...this.bases.values()].some((b) => b.kind === 'turret' && dist(b.at, at) < FLAK) ||
      [...this.squads.values()].some((s) => s.type === 'missile_team' && dist(s.at, at) < FLAK)
    );
  }

  /** A building it has seen, or a knot of soldiers, clear of anti-air and of its own people. */
  private bombTarget(): Point | null {
    const { world } = this;
    const safe = (at: Point) => !this.flak(at) && ![...world.units.values()].some((u) => u.team === this.team && u.def.kind !== 'air' && dist(u, at) < 7);
    const bases = [...this.bases]
      .filter(([id, b]) => world.economy.bases.has(id) && b.kind !== 'turret' && safe(b.at))
      .sort(([, a], [, b]) => (VALUE[b.kind] ?? 26) - (VALUE[a.kind] ?? 26));
    if (bases.length) return bases[0][1].at;
    const bunch = [...world.units.values()].filter((u) => u.team === this.foe && !u.down && u.def.kind === 'infantry' && world.vision.sees(this.team, u));
    const thick = bunch.find((u) => bunch.filter((o) => dist(o, u) < 3.5).length >= 4 && safe(u));
    return thick ? { x: thick.x, y: thick.y } : null;
  }

  /** Drones look around; gunships hunt trucks and whatever else is out of anti-air's reach. */
  private fly(): void {
    const { world } = this;
    const theirs = world.economy.hq(this.foe);
    if (!theirs) return;
    const home = centreOf(world.economy.hq(this.team)!);
    const places = [...(world.map.deposits ?? []).map((d) => ({ x: d.x + 1.5, y: d.y + 1.5 })), centreOf(theirs)]
      .filter((p) => dist(p, centreOf(theirs)) < dist(p, home))
      .sort((a, b) => dist(a, home) - dist(b, home));
    for (const s of this.mine()) {
      if (s.def.kind !== 'air') continue;
      const u = world.squadUnits(s.id)[0];
      // On its way to fill up: leave it to it.
      if (u.refit) continue;
      if (this.flak(u)) {
        world.orderMove([s.id], this.rally(5));
        continue;
      }
      if (s.def.bomber) {
        if (u.ammo >= 1 && !u.fireAt) {
          const at = this.bombTarget();
          if (at) world.orderFireAt([s.id], at);
          else if (!u.goal && dist(u, this.rally(5)) > 4) world.orderMove([s.id], this.rally(5));
        }
        continue;
      }
      if (!s.def.weapon) {
        if (u.errand) continue;
        const goal = places[this.droneLeg % places.length];
        // Now and then it takes a long look before moving on.
        if (dist(u, goal) < 12 && world.tick >= this.nextSweep && world.economy.teams[this.team].fuel > 150 && !world.air.sweep(s.id, goal)) {
          this.nextSweep = world.tick + SWEEP_EVERY * TICK_RATE;
        } else if (dist(u, goal) < 12 || this.flak(goal)) this.droneLeg++;
        else if (!u.goal) world.orderMove([s.id], goal);
        continue;
      }
      const prey = [...this.squads]
        .filter(([, t]) => world.unitDef(t.type).kind !== 'air' && t.type !== 'missile_team' && !this.flak(t.at))
        .sort(([, a], [, b]) => dist(u, a.at) - (a.type === 'truck' ? 30 : 0) - (dist(u, b.at) - (b.type === 'truck' ? 30 : 0)));
      if (prey.length) {
        if (s.attack !== prey[0][0]) world.orderAttack([s.id], prey[0][0]);
        continue;
      }
      if (s.attack !== null || u.goal) continue;
      // Nothing in sight: go where their trucks have to come.
      const site = [...this.bases.values()].find((b) => (b.kind === 'mine' || b.kind === 'pump') && !this.flak(b.at) && dist(u, b.at) > 4);
      world.orderMove([s.id], site?.at ?? this.rally(5));
    }
  }

  /** Puts back a lost mine or pump, or takes a spare deposit near home when rich. */
  private rebuild(): boolean {
    const { world } = this;
    const { economy, map } = world;
    const stock = economy.teams[this.team];
    const home = centreOf(economy.hq(this.team)!);
    const theirs = economy.hq(this.foe);
    for (const kind of ['mine', 'pump'] as const) {
      const have = economy.sites(this.team).filter((b) => b.kind === kind).length;
      const rich = stock.alloy > economy.def.bases[kind].cost + 300;
      if (have >= 1 && !(rich && have < 2)) continue;
      if (stock.alloy < economy.def.bases[kind].cost) continue;
      const spots = (map.deposits ?? [])
        .filter((d) => d.kind === (kind === 'mine' ? 'alloy' : 'fuel'))
        .map((d) => ({ x: d.x + DEPOSIT_SIZE / 2, y: d.y + DEPOSIT_SIZE / 2 }))
        .filter((p) => !economy.baseAt(p.x, p.y) && (!theirs || dist(p, home) < dist(p, centreOf(theirs))))
        .sort((a, b) => dist(a, home) - dist(b, home));
      for (const p of spots) {
        const spot = economy.canPlace(this.team, kind, p);
        if (!spot.reason) {
          economy.place(this.team, kind, p);
          return true;
        }
        if (spot.reason === 'no friendly unit nearby' || spot.reason === 'units in the way') {
          const near = this.armed().find((s) => this.fit(s) && s.attack === null && !this.wave?.squads.includes(s.id) && s.id !== this.scout);
          // Stand beside the plot, not on it.
          if (near) this.send(near, { x: p.x, y: p.y + 6 });
          break;
        }
      }
    }
    return false;
  }

  private holding(id: number): boolean {
    return [...this.captors.values()].includes(id);
  }

  /** Sends a few squads to the points on its half and in the middle that are not its own. */
  private hold(): void {
    const { world, profile } = this;
    const home = centreOf(world.economy.hq(this.team)!);
    const theirs = world.economy.hq(this.foe);
    for (const [point, id] of this.captors) {
      const s = world.squads.get(id);
      if (!s || !this.fit(s) || this.wave?.squads.includes(id) || this.owners.get(point) === this.team) this.captors.delete(point);
    }
    const wanted = world.capture.points
      .filter((p) => this.owners.get(p.id) !== this.team && (!theirs || dist(p, home) < dist(p, centreOf(theirs)) + 12))
      .sort((a, b) => dist(a, home) - dist(b, home));
    for (const p of wanted) {
      let squad = world.squads.get(this.captors.get(p.id) ?? -1);
      if (!squad) {
        if (this.captors.size >= profile.captors) continue;
        squad = this.armed()
          .filter((s) => s.def.kind === 'infantry' && this.fit(s) && s.attack === null && s.id !== this.scout && !this.holding(s.id) && !this.wave?.squads.includes(s.id))
          .sort((a, b) => dist(world.squadCentre(a.id), p) - dist(world.squadCentre(b.id), p))[0];
        if (!squad) continue;
        this.captors.set(p.id, squad.id);
      }
      if (squad.attack === null) this.send(squad, p);
    }
  }

  /** Keeps one scout walking a round of the places the enemy is likely to use. */
  private reconnoitre(): void {
    const { world } = this;
    const scouts = this.armed().filter((s) => this.fit(s) && (s.type === 'recon_team' || s.type === 'scout_car') && !this.wave?.squads.includes(s.id));
    let squad = scouts.find((s) => s.id === this.scout);
    if (!squad) {
      squad = scouts.find((s) => s.type === 'recon_team') ?? scouts[0];
      this.scout = squad?.id ?? null;
    }
    const theirs = world.economy.hq(this.foe);
    if (!squad || !theirs || squad.attack !== null) return;
    const home = centreOf(world.economy.hq(this.team)!);
    const hq = centreOf(theirs);
    const places = [
      ...(world.map.deposits ?? []).map((d) => ({ x: d.x + 1.5, y: d.y + 1.5 })).filter((p) => dist(p, hq) < dist(p, home)),
      hq,
    ].sort((a, b) => dist(a, home) - dist(b, home));
    // Look from a distance; a scout has long sight.
    const goal = places[this.scoutLeg % places.length];
    const d = dist(goal, home) || 1;
    const stand = { x: goal.x + ((home.x - goal.x) / d) * 11, y: goal.y + ((home.y - goal.y) / d) * 11 };
    const units = world.squadUnits(squad.id);
    if (dist(world.squadCentre(squad.id), stand) < 5 || world.vision.tile(this.team, goal) || units.every((u) => !u.goal && u.ordered)) this.scoutLeg++;
    else this.send(squad, stand);
  }

  /** Gathers a wave, picks what to hit, and calls it off if it goes badly. */
  private campaign(): void {
    const { world, profile } = this;
    if (!this.wave) {
      if (world.tick < this.nextWave) return;
      const ready = this.armed().filter((s) => this.fit(s) && s.id !== this.scout && !this.holding(s.id) && s.type !== 'recon_team' && s.type !== 'engineer_squad');
      const size = profile.firstWaveSquads + profile.waveGrowth * this.wavesSent;
      const spare = ready.length - (this.wavesSent ? profile.guardSquads : 0);
      if (spare < Math.min(size, 2)) return;
      // The ones nearest the front go first; something that can break walls comes along.
      const front = this.rally(20);
      ready.sort((a, b) => dist(world.squadCentre(a.id), front) - dist(world.squadCentre(b.id), front));
      const chosen = ready.slice(0, Math.min(size, spare));
      // The opening probe needs one wall-breaker; later waves are half of them if it has them.
      const want = this.wavesSent ? Math.ceil(chosen.length / 2) : 1;
      const spareHeavy = ready.slice(chosen.length).filter((s) => this.hurtsBuildings(s.id));
      for (let i = chosen.length - 1; i >= 0 && spareHeavy.length; i--) {
        if (chosen.filter((s) => this.hurtsBuildings(s.id)).length >= want) break;
        if (!this.hurtsBuildings(chosen[i].id)) chosen[i] = spareHeavy.shift()!;
      }
      this.wave = { squads: chosen.map((s) => s.id), phase: 'gather', since: world.tick, strength: chosen.reduce((n, s) => n + this.worth(s), 0), target: null, chosen: 0 };
      this.wavesSent++;
    }
    const wave = this.wave;
    const squads = wave.squads.map((id) => world.squads.get(id)).filter((s): s is Squad => !!s && this.fit(s));
    const strength = squads.reduce((n, s) => n + this.worth(s), 0);
    const spent = world.tick - wave.since > 300 * TICK_RATE;
    if (strength < wave.strength * 0.4 || spent) {
      for (const s of squads) this.send(s, this.rally());
      this.callOff();
      return;
    }
    if (wave.phase === 'gather') {
      const point = this.rally(16);
      const there = squads.filter((s) => dist(world.squadCentre(s.id), point) < 9).length;
      if (there < squads.length * 0.7 && world.tick - wave.since < 45 * TICK_RATE) {
        for (const s of squads) if (s.attack === null) this.send(s, point);
        return;
      }
      wave.phase = 'attack';
      this.depot();
    }
    if (!wave.target || this.over(wave)) {
      wave.target = this.choose(wave, strength);
      wave.chosen = world.tick;
    }
    if (wave.target) for (const s of squads) this.press(s, wave.target);
  }

  /**
   * Whether it is time to think again about what a wave is after: the target is gone or
   * reached, or half a minute has passed. Flitting between targets gets nowhere.
   */
  private over(wave: Wave): boolean {
    const { world } = this;
    const t = wave.target!;
    if (t.squad !== undefined) return !this.squads.has(t.squad);
    if (t.base !== undefined && !world.economy.bases.has(t.base)) return true;
    // A point is done when it is taken; until then whoever is there stays put.
    if (t.point !== undefined && this.owners.get(t.point) === this.team) return true;
    const arrived = wave.squads.some((id) => world.squads.has(id) && dist(world.squadCentre(id), t.at) < 6);
    if (t.base !== undefined || t.point !== undefined) return world.tick - wave.chosen > 30 * TICK_RATE && !arrived;
    return arrived;
  }

  private callOff(): void {
    this.wave = null;
    this.nextWave = this.world.tick + this.profile.waveSeconds * TICK_RATE;
  }

  /** A forward cache behind the wave, if it can be had. */
  private depot(): void {
    const { economy } = this.world;
    const stock = economy.teams[this.team];
    if (!this.profile.tactics || stock.alloy < economy.def.bases.cache.cost + 150) return;
    if (economy.sites(this.team).filter((b) => b.kind === 'cache').length >= 2) return;
    const at = this.rally(16);
    for (const [dx, dy] of [[0, 0], [5, 0], [-5, 0], [0, 4], [0, -4], [7, 3], [-7, -3]]) {
      if (!economy.place(this.team, 'cache', { x: at.x + dx, y: at.y + dy })) return;
    }
  }

  /** The weakest worthwhile thing it knows of, or the HQ when it clearly has the edge. */
  choose(wave: Wave, strength: number): Target | null {
    const { world } = this;
    const theirs = world.economy.hq(this.foe);
    const lead = world.squads.get(wave.squads[0]);
    const from = lead ? world.squadCentre(lead.id) : this.rally();
    const guarded = (at: Point) =>
      [...this.squads.values()].reduce((n, s) => n + (world.unitDef(s.type).weapon && dist(s.at, at) < 12 ? world.unitDef(s.type).cost.alloy : 0), 0);
    const known = [...this.squads.values()].reduce((n, s) => n + (world.unitDef(s.type).weapon ? world.unitDef(s.type).cost.alloy : 0), 0);
    const breakers = wave.squads.some((id) => world.squads.has(id) && this.hurtsBuildings(id));
    const hq: Target | null = theirs && breakers ? { base: theirs.id, at: centreOf(theirs) } : null;
    const earning = [...this.bases.values()].some((b) => b.kind === 'mine' || b.kind === 'pump');
    if (hq && this.wavesSent > 1 && strength > 600 && strength > known * 1.2) return hq;
    // Nothing left of their economy, as far as it knows: finish it.
    if (hq && this.wavesSent > 3 && !earning) return hq;

    const options: { target: Target; cost: number }[] = [];
    for (const [id, s] of this.squads) {
      if (s.type !== 'truck') continue;
      options.push({ target: { squad: id, at: s.at }, cost: dist(from, s.at) + guarded(s.at) / 10 - VALUE.truck });
    }
    for (const [id, b] of this.bases) {
      if (b.kind === 'hq' || !breakers || !world.economy.bases.has(id)) continue;
      options.push({ target: { base: id, at: b.at }, cost: dist(from, b.at) + guarded(b.at) / 10 - VALUE[b.kind] });
    }
    // Points the other side holds, or that nobody has taken, if it brought anyone who can.
    const onFoot = wave.squads.some((id) => world.squads.get(id)?.def.kind === 'infantry');
    for (const p of onFoot ? world.capture.points : []) {
      if (this.owners.get(p.id) === this.team) continue;
      const value = this.owners.get(p.id) === this.foe ? VALUE.point : VALUE.point / 2;
      options.push({ target: { point: p.id, at: { x: p.x, y: p.y } }, cost: dist(from, p) + guarded(p) / 10 - value });
    }
    const reachable = options.filter((o) => this.reaches(from, o.target.at)).sort((a, b) => a.cost - b.cost);
    if (reachable.length) return reachable[0].target;
    // Past the opening probe, a wave with nothing better to do goes for the throat.
    if (hq && this.wavesSent > 1) return hq;
    // Nothing scouted yet: probe the nearest ground they would want.
    const home = centreOf(world.economy.hq(this.team)!);
    const probe = theirs && (world.map.deposits ?? [])
      .map((d) => ({ x: d.x + 1.5, y: d.y + 1.5 }))
      .filter((p) => dist(p, centreOf(theirs)) < dist(p, home) && this.reaches(from, p) && !world.vision.tile(this.team, p))
      .sort((a, b) => dist(a, from) - dist(b, from))[0];
    return probe ? { at: probe } : hq;
  }

  /** Whether infantry could walk from here to near there. */
  private reaches(from: Point, to: Point): boolean {
    const { grid } = this.world;
    const region = grid.regionAt(from.x, from.y, 'infantry');
    for (let r = 0; r <= 6; r += 2) {
      for (const [dx, dy] of [[0, r], [r, 0], [0, -r], [-r, 0]]) {
        const x = to.x + dx;
        const y = to.y + dy;
        if (grid.inBounds(Math.floor(x), Math.floor(y)) && grid.regionAt(x, y, 'infantry') === region) return true;
      }
    }
    return false;
  }

  /** One wave squad's part: fight what is in front of it, otherwise get on with the target. */
  private press(s: Squad, target: Target): void {
    const { world } = this;
    const here = world.squadCentre(s.id);
    const reach = world.weaponOf(world.squadUnits(s.id)[0]).range + 2;
    const foes = [...this.squads].filter(([, t]) => t.tick === world.tick && dist(here, t.at) < reach && this.hurts(s, t.type));
    if (foes.length) {
      if (s.attack === null || !foes.some(([id]) => id === s.attack)) {
        const [id] = foes.reduce((a, b) => (dist(here, b[1].at) < dist(here, a[1].at) ? b : a));
        world.orderAttack([s.id], id);
      }
      return;
    }
    if (target.squad !== undefined && this.squads.get(target.squad)?.tick === world.tick) {
      if (s.attack !== target.squad) world.orderAttack([s.id], target.squad);
      return;
    }
    if (target.base !== undefined && this.hurtsBuildings(s.id) && dist(here, target.at) < 20) {
      const base = world.economy.bases.get(target.base);
      if (base && !world.squadUnits(s.id).some((u) => u.fireAt?.structure === base.id)) world.orderFireAt([s.id], target.at);
      return;
    }
    this.send(s, target.at);
  }

  /** Guards with nothing to do go back to their post and lie in wait. */
  private posts(alarmed: boolean): void {
    if (alarmed) return;
    const { world } = this;
    const post = this.rally();
    for (const s of this.armed()) {
      if (this.wave?.squads.includes(s.id) || s.id === this.scout || this.holding(s.id) || s.broken || s.attack !== null) continue;
      const units = world.squadUnits(s.id);
      if (units.some((u) => u.goal || u.fireAt)) continue;
      // Empty magazines and tanks are filled back home.
      if (!this.fit(s)) {
        this.send(s, this.rally(5));
        continue;
      }
      // Those the map set to watch the crossings stay there until a wave needs them.
      const away = dist(world.squadCentre(s.id), post) > 14 && this.wavesSent > 0;
      if (away) this.send(s, post);
      else if (this.profile.tactics && !s.overwatch) world.orderOverwatch([s.id]);
    }
  }

  private fallBack(): void {
    const { world } = this;
    for (const s of this.armed()) {
      if (s.morale < 0.45 && world.canFallBack(s.id)) world.orderFallBack([s.id]);
    }
  }

  /** Shells whatever it can see that is bunched up, or a building, clear of its own people. */
  private strike(): void {
    const { world, profile } = this;
    const foes = [...world.units.values()].filter((u) => u.team === this.foe && !u.down && world.vision.sees(this.team, u));
    const clear = (at: Point) => ![...world.units.values()].some((u) => u.team === this.team && dist(u, at) < 7);
    // Strikes come out of the same stores as the army's bullets, so only from a surplus.
    const spare = (kind: 'mortar' | 'artillery') => {
      const { alloy, ammo } = world.economy.teams[this.team];
      return alloy >= world.tactics.strikes[kind].alloy + 100 && ammo >= world.tactics.strikes[kind].ammo + AMMO_RESERVE;
    };
    if (profile.artillery && spare('artillery')) {
      const armour = foes.find((u) => u.def.kind === 'vehicle' && !u.def.soft && !u.moving && clear(u));
      const base = [...this.bases].find(([id, b]) => world.economy.bases.has(id) && clear(b.at))?.[1];
      const at = armour ?? base?.at;
      if (at && !world.support.call(this.team, 'artillery', at)) return;
    }
    if (profile.mortar && spare('mortar')) {
      const bunch = foes.find((u) => u.def.kind === 'infantry' && foes.filter((o) => dist(o, u) < 3.5).length >= 4 && clear(u));
      if (bunch) world.support.call(this.team, 'mortar', { x: bunch.x, y: bunch.y });
    }
  }
}
