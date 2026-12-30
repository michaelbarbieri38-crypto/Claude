/** What soldiers decide for themselves: taking cover, rescuing friends, pressing attacks. */
import type { MoveClass } from './grid';
import { canShell, canShoot, coverAt, rangeSlack, reachOf, sight } from './combat';
import { centreOf } from './economy';
import { findSlots } from './formation';
import type { Point } from './pathfinding';
import { DT, type Squad, type Unit, type World } from './world';

const COVER_REACH = 5;
/** How far from the ordered spot a soldier may wander to find cover. */
const LEASH = 6;
const RESCUE_REACH = 12;
const AID_SECONDS = 4;

/** The nearest tile out of the flames. */
function safeGround(world: World, u: Unit): Point | null {
  const { grid } = world;
  // Only soldiers flee flames.
  const region = grid.regionAt(u.x, u.y, u.def.kind as MoveClass);
  const labels = grid.regions(u.def.kind as MoveClass);
  const ux = Math.floor(u.x);
  const uy = Math.floor(u.y);
  for (let r = 1; r <= 12; r++) {
    let best: Point | null = null;
    let bestD = Infinity;
    for (let y = uy - r; y <= uy + r; y++) {
      for (let x = ux - r; x <= ux + r; x++) {
        if (Math.max(Math.abs(x - ux), Math.abs(y - uy)) !== r) continue;
        if (!grid.inBounds(x, y) || grid.burning(x, y) || labels[grid.index(x, y)] !== region) continue;
        const d = Math.hypot(x + 0.5 - u.x, y + 0.5 - u.y);
        if (d < bestD) {
          best = { x: x + 0.5, y: y + 0.5 };
          bestD = d;
        }
      }
    }
    if (best) return best;
  }
  return null;
}

/** Soldiers with no order to follow get out of a burning tile on their own. */
function leaveFire(world: World, u: Unit): void {
  const { grid } = world;
  if (u.def.kind !== 'infantry' || u.rescue || u.ordered || u.inside !== null) return;
  if (!grid.burning(Math.floor(u.x), Math.floor(u.y))) return;
  if (u.goal && !grid.burning(Math.floor(u.goal.x), Math.floor(u.goal.y))) return;
  const spot = safeGround(world, u);
  if (spot) world.walkTo(u, spot);
}

/** The closest reachable, unclaimed tile from which the ordered spot can be shelled. */
function firingSpot(world: World, u: Unit): Point | null {
  const { grid } = world;
  const aim = u.fireAt!;
  const range = world.weaponOf(u).range + rangeSlack(world);
  const region = grid.regionAt(u.x, u.y, u.def.kind as MoveClass);
  const labels = grid.regions(u.def.kind as MoveClass);
  const spots: (Point & { d: number })[] = [];
  for (let y = Math.floor(aim.y - range); y <= Math.floor(aim.y + range); y++) {
    for (let x = Math.floor(aim.x - range); x <= Math.floor(aim.x + range); x++) {
      if (!grid.inBounds(x, y) || grid.burning(x, y) || labels[grid.index(x, y)] !== region) continue;
      // Half a tile inside range, so arriving a touch short still counts.
      if (Math.hypot(x + 0.5 - aim.x, y + 0.5 - aim.y) > reachOf(world, u, aim, { x: x + 0.5, y: y + 0.5 }) - 0.5) continue;
      spots.push({ x: x + 0.5, y: y + 0.5, d: Math.hypot(x + 0.5 - u.x, y + 0.5 - u.y) });
    }
  }
  spots.sort((a, b) => a.d - b.d);
  const room = u.def.kind === 'vehicle' ? u.def.radius * 2.2 : 0.8;
  const others = [...world.units.values()].filter((o) => o !== u && o.team === u.team && !o.down);
  return (
    spots.find(
      (p) =>
        others.every((o) => Math.hypot((o.goal ?? o).x - p.x, (o.goal ?? o).y - p.y) >= room) &&
        canShell(world, u, p),
    ) ?? null
  );
}

/** Keeps units with a fire order closing until they have a shot. */
function pressShelling(world: World): void {
  for (const u of world.units.values()) {
    // An empty magazine holds the order until there is something to fire.
    if (!u.fireAt || u.down || u.ammo < 1 || u.def.kind === 'air') continue;
    if (u.fireAt.structure >= 0 && !world.destruction.standing(u.fireAt.structure)) {
      world.endShelling(u);
    } else if (canShell(world, u)) {
      if (u.goal) world.halt(u);
    } else if (u.inside !== null) {
      // Nobody leaves a building to find a better angle.
      world.endShelling(u);
    } else if (!u.goal || ((world.tick + u.id) % 20 === 0 && !canShell(world, u, u.goal))) {
      const spot = firingSpot(world, u);
      // No ground gives a shot: the order is dropped.
      if (spot) world.approach(u, spot);
      else world.endShelling(u);
    }
  }
}

/** Where the fire is coming from, or the closest enemy in view. */
function threatFor(world: World, u: Unit): Point | null {
  if (u.threat && u.threatAge < 6) return u.threat;
  if (u.targetId !== null) return world.units.get(u.targetId) ?? null;
  return null;
}

/** The best nearby tile to shelter in against `threat`, if clearly better than here. */
export function findCover(world: World, u: Unit, threat: Point, leashFrom: Point): Point | null {
  const { grid } = world;
  const region = grid.regions('infantry')[grid.index(Math.floor(u.x), Math.floor(u.y))];
  const score = (p: Point) => {
    const fire = Math.hypot(threat.x - p.x, threat.y - p.y) <= reachOf(world, u, threat, p) && sight(world, p, threat);
    return coverAt(grid, p, threat) * 12 + (fire ? 3 : 0) - Math.hypot(p.x - u.x, p.y - u.y) * 0.5;
  };
  let best: Point | null = null;
  let bestScore = score(u) + 1.5;
  for (let y = Math.floor(u.y) - COVER_REACH; y <= Math.floor(u.y) + COVER_REACH; y++) {
    for (let x = Math.floor(u.x) - COVER_REACH; x <= Math.floor(u.x) + COVER_REACH; x++) {
      if (!grid.inBounds(x, y) || grid.regions('infantry')[grid.index(x, y)] !== region) continue;
      const p = { x: x + 0.5, y: y + 0.5 };
      if (Math.hypot(p.x - leashFrom.x, p.y - leashFrom.y) > LEASH) continue;
      // Craters shelter whoever is in one, but nobody crawls into a shell hole under fire.
      if (grid.burning(x, y) || grid.terrain(x, y) === 'crater' || coverAt(grid, p, threat) === 0) continue;
      // One soldier to a spot.
      let free = true;
      for (const o of world.units.values()) {
        if (o === u) continue;
        const q = o.goal ?? o;
        if (Math.abs(q.x - p.x) < 0.7 && Math.abs(q.y - p.y) < 0.7) free = false;
      }
      if (!free) continue;
      const s = score(p);
      if (s > bestScore) {
        best = p;
        bestScore = s;
      }
    }
  }
  return best;
}

function seekCover(world: World, u: Unit): void {
  if (u.inside !== null || world.squads.get(u.squadId)!.entering !== null || world.squads.get(u.squadId)!.overwatch || u.def.kind !== 'infantry' || u.rescue || u.fireAt || u.goal || u.pinned || world.squads.get(u.squadId)!.broken) return;
  if ((world.tick + u.id * 3) % 24 !== 0) return;
  const threat = threatFor(world, u);
  if (!threat) return;
  const spot = findCover(world, u, threat, u.home);
  if (spot) world.walkTo(u, spot);
}

function endRescue(world: World, u: Unit): void {
  const patient = u.rescue && world.units.get(u.rescue.patient);
  if (patient) patient.carriedBy = null;
  u.rescue = null;
}

/** Sends one able squadmate to each wounded soldier. */
function assignRescuers(world: World): void {
  for (const patient of world.units.values()) {
    // The wounded in a garrison are tended where they are.
    if (!patient.down || patient.carriedBy !== null || patient.inside !== null) continue;
    let best: Unit | null = null;
    let bestD = RESCUE_REACH;
    for (const u of world.squadUnits(patient.squadId)) {
      // Player orders come first, and pinned soldiers stay down.
      if (u.down || u.inside !== null || u.rescue || u.ordered || u.fireAt || u.pinned || world.squads.get(u.squadId)!.broken) continue;
      const d = Math.hypot(u.x - patient.x, u.y - patient.y);
      if (d < bestD) {
        best = u;
        bestD = d;
      }
    }
    if (!best) continue;
    patient.carriedBy = best.id;
    best.rescue = { patient: patient.id, phase: 'reach', progress: 0 };
    world.walkTo(best, patient);
  }
}

function rescue(world: World, u: Unit): void {
  const task = u.rescue!;
  const patient = world.units.get(task.patient);
  if (!patient?.down) return endRescue(world, u);
  const near = Math.hypot(u.x - patient.x, u.y - patient.y) < 1.1;
  if (task.phase === 'reach') {
    if (near) {
      u.path = [];
      u.goal = null;
      const threat = threatFor(world, u) ?? patient.threat;
      const spot = (threat && findCover(world, u, threat, u)) ??
        (world.grid.burning(Math.floor(u.x), Math.floor(u.y)) ? safeGround(world, u) : null);
      task.phase = spot ? 'drag' : 'aid';
      if (spot) world.walkTo(u, spot);
    } else if (!u.goal) {
      world.walkTo(u, patient);
      if (!u.goal) endRescue(world, u);
    }
  } else if (task.phase === 'drag') {
    // The patient trails one short step behind the rescuer.
    const d = Math.hypot(u.x - patient.x, u.y - patient.y);
    if (d > 0.5) {
      patient.x = u.x + ((patient.x - u.x) / d) * 0.5;
      patient.y = u.y + ((patient.y - u.y) / d) * 0.5;
    }
    if (!u.goal) task.phase = 'aid';
  } else if (world.grid.burning(Math.floor(patient.x), Math.floor(patient.y)) && safeGround(world, u)) {
    // Nobody treats a wound in the flames.
    task.phase = 'drag';
    world.walkTo(u, safeGround(world, u)!);
  } else {
    task.progress += DT / AID_SECONDS;
    if (task.progress >= 1) {
      world.revive(patient);
      endRescue(world, u);
    }
  }
}

/** Whether a soldier standing here would be on top of a friend who has already stopped. */
function crowded(world: World, u: Unit): boolean {
  if (u.def.kind !== 'infantry') return false;
  for (const o of world.units.values()) {
    if (o === u || o.team !== u.team || o.down || o.moving || o.goal) continue;
    if (Math.hypot(o.x - u.x, o.y - u.y) < (o.def.kind === 'vehicle' ? o.def.radius + 0.4 : 0.8)) return true;
  }
  return false;
}

/** Sends the soldiers who cannot shoot yet toward separate spots near the target. */
function advanceOn(world: World, units: Unit[], target: Point): void {
  const { grid } = world;
  const cls = units[0].def.kind;
  if (cls === 'air') {
    // Aircraft need no ground of their own: they hang a little short of the target.
    units.forEach((u, i) => {
      const d = Math.hypot(u.x - target.x, u.y - target.y) || 1;
      const short = Math.min(d, world.weaponOf(u).range * 0.7) / d;
      world.approach(u, { x: target.x + (u.x - target.x) * short + (i % 3) - 1, y: target.y + (u.y - target.y) * short });
    });
    return;
  }
  const region = grid.regions(cls)[grid.index(Math.floor(units[0].x), Math.floor(units[0].y))];
  const taken = [...world.units.values()]
    .filter((o) => o.team === units[0].team && !units.includes(o))
    .map((o) => ({ ...(o.goal ?? { x: o.x, y: o.y }), spacing: o.def.kind === 'vehicle' ? o.def.radius * 2 : 1 }));
  const spacing = cls === 'vehicle' ? units[0].def.radius * 2.4 : 1.3;
  const slots = findSlots(grid, target, units.length, spacing, region, cls, taken);
  slots.forEach((slot, i) => world.approach(units[i], slot));
}

/**
 * The attack wave turns its heavy guns on the player's HQ once close, unless an armed
 * squad is nearer. Returns true while the squad is busy with the HQ.
 */
function assault(world: World, squad: Squad): boolean {
  const hq = world.economy.hq(0);
  if (!hq || !world.canShellSquad(squad.id)) return false;
  const units = world.squadUnits(squad.id);
  const here = world.squadCentre(squad.id);
  const target = centreOf(hq);
  const reach = Math.hypot(target.x - here.x, target.y - here.y);
  const busy = units.some((u) => u.fireAt?.structure === hq.id);
  const threatened = [...world.squads.values()].some((s) => {
    if (s.team === squad.team || !s.def.weapon) return false;
    const c = world.squadCentre(s.id);
    return Math.hypot(c.x - here.x, c.y - here.y) < Math.min(reach, world.weaponOf(units[0]).range);
  });
  if (reach > world.economy.def.assaultRange || threatened) {
    if (busy) for (const u of units) if (u.fireAt?.structure === hq.id) world.endShelling(u);
    return false;
  }
  if (!busy) world.orderFireAt([squad.id], target);
  squad.attack = null;
  return true;
}

/** Keeps squads with an attack order closing until they can shoot. */
function pressAttacks(world: World): void {
  if (world.tick % 20 !== 0) return;
  for (const squad of world.squads.values()) {
    if (squad.broken) continue;
    if (squad.team !== 0 && squad.attackAfter !== null && world.tick * DT >= squad.attackAfter) {
      if (assault(world, squad)) continue;
      if (squad.attack === null || !world.squads.has(squad.attack)) {
        const here = world.squadCentre(squad.id);
        let best: number | null = null;
        let bestD = Infinity;
        for (const other of world.squads.values()) {
          if (other.team === squad.team) continue;
          const c = world.squadCentre(other.id);
          const d = Math.hypot(c.x - here.x, c.y - here.y);
          if (d < bestD) {
            best = other.id;
            bestD = d;
          }
        }
        squad.attack = best;
      }
      // Nobody left to fight: head for the HQ.
      const hq = world.economy.hq(0);
      if (squad.attack === null && hq) {
        const idle = world.squadUnits(squad.id).filter((u) => !u.down && !u.goal && u.ammo >= 1);
        if (idle.length) advanceOn(world, idle, centreOf(hq));
      }
    }
    if (squad.attack === null) continue;
    const enemies = world.squadUnits(squad.attack).filter((e) => !e.down);
    if (!enemies.length) {
      squad.attack = null;
      for (const u of world.squadUnits(squad.id)) u.ordered = false;
      continue;
    }
    const late: Unit[] = [];
    let c = world.squadCentre(squad.attack);
    // The player's squads only know what they can see; the scripted wave is told where to march.
    if ((squad.team === 0 || world.commanded(squad.team)) && world.vision.enabled) {
      if (enemies.some((e) => world.vision.sees(squad.team, e))) squad.lastSeen = c;
      else {
        const here = world.squadCentre(squad.id);
        const last = squad.lastSeen ?? c;
        if (Math.hypot(here.x - last.x, here.y - last.y) < 4) {
          squad.attack = null;
          for (const u of world.squadUnits(squad.id)) u.ordered = false;
          continue;
        }
        c = last;
      }
    }
    for (const u of world.squadUnits(squad.id)) {
      // One heading home to fill up keeps going.
      if (u.down || u.rescue || u.inside !== null || u.refit) continue;
      // A dry unit does not drive or walk into a fight it cannot take part in.
      if (u.ammo < 1) {
        if (u.ordered) world.halt(u);
        continue;
      }
      if (enemies.some((e) => canShoot(world, u, e)) && !crowded(world, u)) {
        // In range with a clear view: stop and fight from here.
        if (u.ordered) {
          u.ordered = false;
          u.path = [];
          u.goal = null;
          u.needsPath = false;
          u.home = { x: u.x, y: u.y };
        }
      } else if (!u.pinned && (!u.goal || Math.hypot(u.goal.x - c.x, u.goal.y - c.y) > 6)) {
        late.push(u);
      }
    }
    if (late.length) advanceOn(world, late, c);
  }
}

export function updateTactics(world: World): void {
  pressAttacks(world);
  pressShelling(world);
  if (world.tick % 10 === 0) assignRescuers(world);
  for (const u of world.units.values()) {
    if (u.down) continue;
    if (u.rescue) rescue(world, u);
    else {
      leaveFire(world, u);
      seekCover(world, u);
    }
  }
}
