/** What soldiers decide for themselves: taking cover, rescuing friends, pressing attacks. */
import { canShoot, coverAt, lineOfSight, PINNED } from './combat';
import { findSlots } from './formation';
import type { Point } from './pathfinding';
import { DT, type Unit, type World } from './world';

const COVER_REACH = 5;
/** How far from the ordered spot a soldier may wander to find cover. */
const LEASH = 6;
const RESCUE_REACH = 12;
const AID_SECONDS = 4;

/** Where the fire is coming from, or the closest enemy in view. */
function threatFor(world: World, u: Unit): Point | null {
  if (u.threat && u.threatAge < 6) return u.threat;
  if (u.targetId !== null) return world.units.get(u.targetId) ?? null;
  return null;
}

/** The best nearby tile to shelter in against `threat`, if clearly better than here. */
export function findCover(world: World, u: Unit, threat: Point, leashFrom: Point): Point | null {
  const { grid } = world;
  const range = world.weaponOf(u).range;
  const region = grid.regions('infantry')[grid.index(Math.floor(u.x), Math.floor(u.y))];
  const score = (p: Point) => {
    const fire = Math.hypot(threat.x - p.x, threat.y - p.y) <= range && lineOfSight(grid, p, threat);
    return coverAt(grid, p, threat) * 12 + (fire ? 3 : 0) - Math.hypot(p.x - u.x, p.y - u.y) * 0.5;
  };
  let best: Point | null = null;
  let bestScore = score(u) + 1.5;
  for (let y = Math.floor(u.y) - COVER_REACH; y <= Math.floor(u.y) + COVER_REACH; y++) {
    for (let x = Math.floor(u.x) - COVER_REACH; x <= Math.floor(u.x) + COVER_REACH; x++) {
      if (!grid.inBounds(x, y) || grid.regions('infantry')[grid.index(x, y)] !== region) continue;
      const p = { x: x + 0.5, y: y + 0.5 };
      if (Math.hypot(p.x - leashFrom.x, p.y - leashFrom.y) > LEASH) continue;
      if (coverAt(grid, p, threat) === 0) continue;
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
  if (u.def.kind !== 'infantry' || u.rescue || u.goal || u.suppression >= PINNED) return;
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
    if (!patient.down || patient.carriedBy !== null) continue;
    let best: Unit | null = null;
    let bestD = RESCUE_REACH;
    for (const u of world.squadUnits(patient.squadId)) {
      // Player orders come first, and pinned soldiers stay down.
      if (u.down || u.rescue || u.ordered || u.suppression >= PINNED) continue;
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
      const spot = threat && findCover(world, u, threat, u);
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
  if (u.def.kind === 'vehicle') return false;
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
  const region = grid.regions(cls)[grid.index(Math.floor(units[0].x), Math.floor(units[0].y))];
  const taken = [...world.units.values()]
    .filter((o) => o.team === units[0].team && !units.includes(o))
    .map((o) => ({ ...(o.goal ?? { x: o.x, y: o.y }), spacing: o.def.kind === 'vehicle' ? o.def.radius * 2 : 1 }));
  const spacing = cls === 'vehicle' ? units[0].def.radius * 2.4 : 1.3;
  const slots = findSlots(grid, target, units.length, spacing, region, cls, taken);
  slots.forEach((slot, i) => world.approach(units[i], slot));
}

/** Keeps squads with an attack order closing until they can shoot. */
function pressAttacks(world: World): void {
  if (world.tick % 20 !== 0) return;
  for (const squad of world.squads.values()) {
    if (squad.team !== 0 && squad.attackAfter !== null && world.tick * DT >= squad.attackAfter) {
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
    }
    if (squad.attack === null) continue;
    const enemies = world.squadUnits(squad.attack).filter((e) => !e.down);
    if (!enemies.length) {
      squad.attack = null;
      for (const u of world.squadUnits(squad.id)) u.ordered = false;
      continue;
    }
    const late: Unit[] = [];
    const c = world.squadCentre(squad.attack);
    for (const u of world.squadUnits(squad.id)) {
      if (u.down || u.rescue) continue;
      if (enemies.some((e) => canShoot(world, u, e)) && !crowded(world, u)) {
        // In range with a clear view: stop and fight from here.
        if (u.ordered) {
          u.ordered = false;
          u.path = [];
          u.goal = null;
          u.needsPath = false;
          u.home = { x: u.x, y: u.y };
        }
      } else if (u.suppression < PINNED && (!u.goal || Math.hypot(u.goal.x - c.x, u.goal.y - c.y) > 6)) {
        late.push(u);
      }
    }
    if (late.length) advanceOn(world, late, c);
  }
}

export function updateTactics(world: World): void {
  pressAttacks(world);
  if (world.tick % 10 === 0) assignRescuers(world);
  for (const u of world.units.values()) {
    if (u.down) continue;
    if (u.rescue) rescue(world, u);
    else seekCover(world, u);
  }
}
