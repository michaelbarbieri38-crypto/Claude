import type { TerrainId, WeaponDef } from './data';
import type { Grid } from './grid';
import { shaken } from './morale';
import type { Point } from './pathfinding';
import { DT, TICK_RATE, type Unit, type World, type Squad } from './world';
import { credit, toughness } from './veterancy';

export const HEAVY_COVER = 0.6;
export const LIGHT_COVER = 0.3;
export const RUBBLE_COVER = 0.5;
/** Above this a soldier shoots badly and moves slowly. */
export const SUPPRESSED = 0.45;
/** Above this a soldier drops flat and will not move on their own. */
export const PINNED = 0.85;
export const BLEED_SECONDS = 30;
const EYE = 0.7;
const FOREST_SIGHT = 3.5;
const OWN_COVER: Partial<Record<TerrainId, number>> = { forest: LIGHT_COVER, crater: LIGHT_COVER, rubble: RUBBLE_COVER, sandbags: HEAVY_COVER };

/**
 * Buildings, hill crests and deep forest block sight; low walls and rocks do not.
 * Tiles in `ignore` are the thing being aimed at, so they do not get in its way.
 */
export function lineOfSight(grid: Grid, a: Point, b: Point, ignore?: ReadonlySet<number>, lift = 0): boolean {
  const dist = Math.hypot(b.x - a.x, b.y - a.y);
  if (dist < 1.5) return true;
  const tile = (p: Point) => ({
    x: Math.max(0, Math.min(grid.width - 1, Math.floor(p.x))),
    y: Math.max(0, Math.min(grid.height - 1, Math.floor(p.y))),
  });
  const from = tile(a);
  const to = tile(b);
  const ha = grid.level(from.x, from.y) + EYE + lift;
  const hb = grid.level(to.x, to.y) + EYE;
  const step = 0.25;
  let woods = 0;
  for (let d = step; d < dist; d += step) {
    const t = d / dist;
    const x = Math.floor(a.x + (b.x - a.x) * t);
    const y = Math.floor(a.y + (b.y - a.y) * t);
    if ((x === from.x && y === from.y) || (x === to.x && y === to.y)) continue;
    if (ignore?.has(grid.index(x, y))) continue;
    if (grid.obstacle(x, y) === 'building' || grid.smoky(x, y)) return false;
    if (grid.level(x, y) > ha + (hb - ha) * t) return false;
    if (grid.terrain(x, y) === 'forest' && (woods += step) > FOREST_SIGHT) return false;
  }
  return true;
}

/** How much of the incoming fire from `from` is stopped for someone standing at `at`. */
export function coverAt(grid: Grid, at: Point, from: Point): number {
  const tx = Math.floor(at.x);
  const ty = Math.floor(at.y);
  const own = grid.inBounds(tx, ty) ? OWN_COVER[grid.terrain(tx, ty)] ?? 0 : 0;
  const dx = from.x - at.x;
  const dy = from.y - at.y;
  const d = Math.hypot(dx, dy);
  // At point-blank range the shooter is round the side of anything.
  if (d < 1.8) return own;
  const sx = Math.abs(dx / d) > 0.38 ? Math.sign(dx) : 0;
  const sy = Math.abs(dy / d) > 0.38 ? Math.sign(dy) : 0;
  const solid = (x: number, y: number) => grid.inBounds(x, y) && grid.obstacle(x, y) !== 'none';
  if (solid(tx + sx, ty + sy) || (sx && solid(tx + sx, ty)) || (sy && solid(tx, ty + sy))) {
    return HEAVY_COVER;
  }
  return own;
}

/** Levels `from` stands above `to`, counted only when positive. */
function above(grid: Grid, from: Point, to: Point): number {
  const level = (p: Point) => grid.level(Math.max(0, Math.min(grid.width - 1, Math.floor(p.x))), Math.max(0, Math.min(grid.height - 1, Math.floor(p.y))));
  return Math.max(0, level(from) - level(to));
}

/** The most that position can ever add to a weapon's range. */
export const rangeSlack = (world: World): number => world.tactics.highGround.maxRange + world.tactics.engineering.garrison.range;

/** How far `u` can reach something at `target` when firing from `from`: high ground helps. */
export function reachOf(world: World, u: Unit, target: Point, from: Point = u): number {
  const { range, maxRange } = world.tactics.highGround;
  const upstairs = held(from) === null ? 0 : world.tactics.engineering.garrison.range;
  return world.weaponOf(u).range + Math.min(maxRange, above(world.grid, from, target) * range) + upstairs;
}

/** Ends a squad's overwatch: it opens up, and for a moment does so with surprise. */
export function spring(world: World, squadId: number): void {
  const squad = world.squads.get(squadId);
  if (!squad?.overwatch) return;
  squad.overwatch = false;
  squad.ambushUntil = world.tick + world.tactics.overwatch.seconds * TICK_RATE;
}

/** Overwatch gives way to anything walking into its sights, or anyone getting close. */
function watch(world: World): void {
  if (world.tick % 5) return;
  for (const squad of world.squads.values()) {
    if (!squad.overwatch) continue;
    const units = world.squadUnits(squad.id).filter((u) => !u.down && u.def.weapon && u.ammo >= 1);
    for (const e of world.units.values()) {
      if (e.team === squad.team || e.down) continue;
      const seen = units.some((u) => {
        const d = Math.hypot(e.x - u.x, e.y - u.y);
        const reach = reachOf(world, u, e);
        return d <= (e.moving ? reach : reach / 2) && world.vision.sees(squad.team, e) && sight(world, u, e);
      });
      if (seen) {
        spring(world, squad.id);
        break;
      }
    }
  }
}

/** The garrison a point is a unit holding, if it is one. */
const held = (p: Point): number | null => (p as Partial<Unit>).inside ?? null;

const flies = (p: Point): boolean => (p as Partial<Unit>).def?.kind === 'air';

function smokeBetween(grid: Grid, a: Point, b: Point): boolean {
  const n = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) * 2);
  for (let i = 1; i < n; i++) {
    const x = Math.floor(a.x + ((b.x - a.x) * i) / n);
    const y = Math.floor(a.y + ((b.y - a.y) * i) / n);
    if (grid.inBounds(x, y) && grid.smoky(x, y)) return true;
  }
  return false;
}

/** Sight between two units or spots, seeing out of and into garrisons. */
export function sight(world: World, a: Point, b: Point, also?: ReadonlySet<number>): boolean {
  // Nothing on the ground gets between an aircraft and what it looks at, except smoke.
  if (flies(a) || flies(b)) return !smokeBetween(world.grid, a, b);
  const from = held(a);
  const to = held(b);
  if (from === null && to === null) return lineOfSight(world.grid, a, b, also);
  const own = new Set(also);
  for (const id of [from, to]) if (id !== null) for (const i of world.destruction.tilesOf(id)) own.add(i);
  return lineOfSight(world.grid, a, b, own, from === null ? 0 : world.tactics.engineering.garrison.lift);
}

/** How much of the fire from `from` is stopped for this unit: walls all round beat any cover. */
export function protection(world: World, u: Unit, from: Point): number {
  if (u.def.kind !== 'infantry') return 0;
  return u.inside !== null ? world.tactics.engineering.garrison.cover : coverAt(world.grid, u, from);
}

/** An explosion that does not care whose side anyone is on: shells and mines. */
export function blast(
  world: World,
  at: Point,
  def: { damage: number; splash: number; vsVehicle: number; suppression: number; structure: number; ignite: number },
  by?: Squad,
): void {
  for (const u of [...world.units.values()]) {
    if (u.def.kind === 'air') continue;
    const d = Math.hypot(u.x - at.x, u.y - at.y);
    if (d < def.splash + 1.5) {
      suppress(u, def.suppression, at);
      spring(world, u.squadId);
    }
    if (d >= def.splash) continue;
    const armoured = u.def.kind === 'vehicle' && !u.def.soft;
    damage(world, u, def.damage * (1 - (d / def.splash) * 0.6) * (armoured ? def.vsVehicle : 1) * (1 - protection(world, u, at)), by);
  }
  world.destruction.hit(at, def);
}

/** Whether a unit can put a shell on the spot it was ordered to, from where `from` is. */
export function canShell(world: World, u: Unit, from: Point = u): boolean {
  const aim = u.fireAt;
  if (!u.def.weapon || !aim || Math.hypot(aim.x - from.x, aim.y - from.y) > reachOf(world, u, aim, from)) return false;
  const own = aim.structure < 0 ? undefined : new Set(world.destruction.tilesOf(aim.structure));
  return sight(world, from, aim, own);
}

export function canShoot(world: World, u: Unit, target: Unit): boolean {
  return (
    !!u.def.weapon &&
    Math.hypot(target.x - u.x, target.y - u.y) <= reachOf(world, u, target) &&
    world.vision.sees(u.team, target) &&
    sight(world, u, target)
  );
}

/** How well a weapon does against this kind of target; trucks are as soft as infantry. */
export function against(w: WeaponDef, target: Unit): number {
  if (target.def.kind === 'air') return w.vsAir;
  return target.def.kind === 'vehicle' && !target.def.soft ? w.vsVehicle : w.vsInfantry;
}

export type HoldReason = 'can\'t hurt armor' | 'out of range' | 'view blocked';

/**
 * Why a squad is not shooting at enemies it can see, for the squad card.
 * Null when there is nobody to see, or somebody it can shoot.
 */
export function holdReason(world: World, squadId: number): HoldReason | null {
  let reason: HoldReason | null = null;
  // The most useful thing to say wins: an enemy merely out of view beats one out of reach.
  const rank = { 'can\'t hurt armor': 1, 'out of range': 2, 'view blocked': 3 };
  for (const u of world.squadUnits(squadId)) {
    if (u.down || !u.def.weapon || u.def.bomber) continue;
    for (const e of world.units.values()) {
      if (e.team === u.team || e.down) continue;
      const d = Math.hypot(e.x - u.x, e.y - u.y);
      if (d > Math.max(u.def.sight, reachOf(world, u, e)) || !world.vision.sees(u.team, e)) continue;
      const useless = against(world.weaponOf(u), e) < 0.1;
      const far = d > reachOf(world, u, e);
      if (!useless && !far && sight(world, u, e)) return null;
      const why: HoldReason = useless ? 'can\'t hurt armor' : far ? 'out of range' : 'view blocked';
      if (!reason || rank[why] > rank[reason]) reason = why;
    }
  }
  return reason;
}

/** Nearest sensible enemy this unit can hit right now. */
function pickTarget(world: World, u: Unit): Unit | null {
  const weapon = world.weaponOf(u);
  const wanted = world.squads.get(u.squadId)!.attack;
  let best: Unit | null = null;
  let bestScore = Infinity;
  for (const e of world.units.values()) {
    if (e.team === u.team || e.down) continue;
    const d = Math.hypot(e.x - u.x, e.y - u.y);
    if (d > reachOf(world, u, e) || !world.vision.sees(u.team, e)) continue;
    // Rockets and cannon save themselves for armour; rifles leave it alone.
    const bonus = against(weapon, e);
    if (bonus < 0.1) continue;
    const score = (d / Math.max(0.2, bonus)) * (e.squadId === wanted ? 0.25 : 1);
    if (score < bestScore && sight(world, u, e)) {
      best = e;
      bestScore = score;
    }
  }
  return best;
}

export function suppress(u: Unit, amount: number, from: Point): void {
  if (u.def.kind !== 'infantry' || u.down) return;
  u.suppression = Math.min(1, u.suppression + amount);
  if (u.suppression >= PINNED) u.pinned = true;
  u.threat = { x: from.x, y: from.y };
  u.threatAge = 0;
}

export function damage(world: World, u: Unit, amount: number, by?: Squad): void {
  if (u.down) return;
  world.alerts.unit(u);
  const squad = world.squads.get(u.squadId);
  if (squad) amount *= 1 - toughness(squad);
  // Only harm to the other side counts, and no more than there was left to harm.
  if (by && by.team !== u.team) credit(world, by, Math.max(0, Math.min(amount, u.hp)));
  u.hp -= amount;
  if (u.hp > 0) return;
  // A very heavy hit kills outright; otherwise infantry go down wounded.
  if (u.def.kind !== 'infantry' || amount > u.def.health * 0.8 || world.rng() < 0.3) {
    world.remove(u);
  } else {
    world.knockDown(u);
  }
}

function reload(world: World, u: Unit, w: WeaponDef): number {
  return w.cooldown * (0.85 + world.rng() * 0.3) * (u.pinned ? world.tactics.suppression.pinnedCooldown : 1);
}

/** What every shot does where it lands, whatever it was aimed at. */
function impact(world: World, u: Unit, w: WeaponDef, at: Point, target: Unit | null, calm: number): void {
  world.emit({
    type: 'shot', from: { x: u.x, y: u.y }, to: at, splash: w.splash, heavy: w.damage > 40,
    skyFrom: u.def.kind === 'air', skyTo: target?.def.kind === 'air',
  });
  for (const n of world.units.values()) {
    if (n !== target && n.team !== u.team && Math.hypot(n.x - at.x, n.y - at.y) < 1.8) {
      suppress(n, w.suppression * 0.4 * calm, u);
    }
  }
  if (w.splash > 0) {
    for (const n of [...world.units.values()]) {
      if (n.team === u.team || n === target || n.def.kind !== 'infantry') continue;
      const d = Math.hypot(n.x - at.x, n.y - at.y);
      if (d >= w.splash) continue;
      spring(world, n.squadId);
      damage(world, n, w.damage * 0.6 * (1 - d / w.splash) * (1 - protection(world, n, at)), world.squads.get(u.squadId));
    }
  }
}

function fire(world: World, u: Unit, target: Unit, moving: boolean): void {
  const w = world.weaponOf(u);
  u.cooldown = reload(world, u, w);
  u.ammo--;
  world.vision.reveal(u);
  const dist = Math.hypot(target.x - u.x, target.y - u.y);
  const cover = protection(world, target, u);
  const squad = world.squads.get(u.squadId)!;
  const surprise = world.tick < squad.ambushUntil ? world.tactics.overwatch : null;
  let chance = w.accuracy * (1 - 0.35 * (dist / reachOf(world, u, target))) * (1 - 0.6 * u.suppression);
  chance *= 1 + above(world.grid, u, target) * world.tactics.highGround.accuracy;
  if (surprise) chance *= surprise.accuracy;
  if (moving) chance *= 0.55;
  if (u.pinned) chance *= world.tactics.suppression.pinnedAccuracy;
  if (shaken(world, squad)) chance *= world.tactics.morale.shakenAccuracy;
  if (target.moving) chance *= 0.75;
  if (target.def.kind === 'infantry') {
    chance *= 1 - cover;
    if (target.pinned) chance *= 0.6;
  }
  const hit = world.rng() < chance;
  const at = { x: target.x, y: target.y };
  if (!hit) {
    at.x += (world.rng() - 0.5) * 1.6;
    at.y += (world.rng() - 0.5) * 1.6;
  }
  const calm = 1 - cover * 0.6;
  suppress(target, w.suppression * calm * (surprise?.suppression ?? 1), u);
  spring(world, target.squadId);
  impact(world, u, w, at, target, calm);
  if (hit) damage(world, target, w.damage * against(w, target), squad);
  world.destruction.hit(at, w, !hit);
}

/** A shot at the ground or a structure, on the player's order. */
function shell(world: World, u: Unit): void {
  const w = world.weaponOf(u);
  const aim = u.fireAt!;
  u.cooldown = reload(world, u, w);
  u.ammo--;
  world.vision.reveal(u);
  const at = { x: aim.x, y: aim.y };
  // A shot at open ground is spent; a structure is shelled until it falls.
  if (aim.structure < 0) u.fireAt = null;
  impact(world, u, w, at, null, 1);
  world.destruction.hit(at, w);
}

/** Swings toward a point; true once close enough to fire. */
function turnTo(u: Unit, at: Point): boolean {
  const want = Math.atan2(at.y - u.y, at.x - u.x);
  const diff = Math.atan2(Math.sin(want - u.heading), Math.cos(want - u.heading));
  const turn = (u.def.turnRate ?? 20) * DT;
  u.heading += Math.max(-turn, Math.min(turn, diff));
  return Math.abs(diff) <= 0.5;
}

/** One tick of aiming and shooting for every unit that is able to. */
export function updateCombat(world: World): void {
  watch(world);
  for (const u of [...world.units.values()]) {
    if (!world.units.has(u.id) || u.down) continue;
    u.suppression = Math.max(0, u.suppression - 0.16 * DT);
    // Once flat, a soldier stays flat until the fire has properly let up.
    if (u.suppression >= PINNED) u.pinned = true;
    else if (u.suppression < world.tactics.suppression.pinnedRelease) u.pinned = false;
    u.threatAge += DT;
    u.cooldown = Math.max(0, u.cooldown - DT);
    if (!u.def.weapon || u.def.bomber || u.ammo < 1 || (u.def.kind === 'air' && (u.fuel <= 0 || u.refit)) || world.squads.get(u.squadId)!.broken) {
      u.targetId = null;
      continue;
    }
    // Overwatch holds its fire until something sets it off.
    if (world.squads.get(u.squadId)!.overwatch) {
      u.targetId = null;
      continue;
    }
    // Soldiers cannot fire on the run or with a wounded friend in their arms.
    if (u.rescue || (u.moving && u.def.kind === 'infantry')) {
      u.targetId = null;
      continue;
    }
    if (u.fireAt && !u.moving && canShell(world, u)) {
      u.targetId = null;
      if (turnTo(u, u.fireAt) && u.cooldown === 0) shell(world, u);
      continue;
    }
    let target = u.targetId === null ? undefined : world.units.get(u.targetId);
    if ((world.tick + u.id) % 10 === 0 || !target || target.down) {
      target = (world.tick + u.id) % 5 === 0 ? pickTarget(world, u) ?? undefined : undefined;
      if (target) u.targetId = target.id;
      else if ((world.tick + u.id) % 5 === 0) u.targetId = null;
    }
    if (!target) continue;
    if (!u.moving && !turnTo(u, target)) continue;
    if (u.cooldown === 0 && canShoot(world, u, target)) fire(world, u, target, u.moving);
  }
}
