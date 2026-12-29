/** A squad's nerve: losses and crossfire wear it down until the squad breaks and runs. */
import { SUPPRESSED } from './combat';
import { distanceTo } from './economy';
import type { Point } from './pathfinding';
import { DT, type Squad, type Unit, type World } from './world';

const EVERY = 5;
/** How recent a shot has to be to count toward being flanked. */
const FLANK_MEMORY = 1.5;

export function casualty(world: World, u: Unit): void {
  const squad = world.squads.get(u.squadId);
  if (!squad || squad.def.kind !== 'infantry') return;
  squad.morale = Math.max(0, squad.morale - world.tactics.morale.casualty / squad.def.squadSize);
}

export const shaken = (world: World, squad: Squad): boolean => squad.morale < world.tactics.morale.shaken;

/** The middle of where a squad's recent fire has come from. */
export function threatTo(world: World, squad: Squad): Point | null {
  const from = world.squadUnits(squad.id).filter((u) => !u.down && u.threat && u.threatAge < 6).map((u) => u.threat!);
  if (!from.length) return null;
  return { x: from.reduce((s, p) => s + p.x, 0) / from.length, y: from.reduce((s, p) => s + p.y, 0) / from.length };
}

function flanked(world: World, squad: Squad, units: Unit[]): boolean {
  const c = world.squadCentre(squad.id);
  const angles = units.filter((u) => u.threat && u.threatAge < FLANK_MEMORY).map((u) => Math.atan2(u.threat!.y - c.y, u.threat!.x - c.x));
  const apart = (world.tactics.morale.flankAngle * Math.PI) / 180;
  return angles.some((a) => angles.some((b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b))) > apart));
}

/**
 * Where a squad would go to get away from `threat`: cover, or at least out of
 * sight, a short dash further from it.
 */
export function retreatSpot(world: World, squad: Squad, threat: Point): Point {
  const { grid } = world;
  const { near, far } = world.tactics.fallBack;
  const c = world.squadCentre(squad.id);
  const u = world.squadUnits(squad.id).find((o) => !o.down)!;
  const region = grid.regionAt(u.x, u.y, 'infantry');
  const labels = grid.regions('infantry');
  const away = Math.hypot(c.x - threat.x, c.y - threat.y) || 1;
  let best: Point | null = null;
  let bestScore = -Infinity;
  for (let y = Math.floor(c.y - far); y <= c.y + far; y++) {
    for (let x = Math.floor(c.x - far); x <= c.x + far; x++) {
      if (!grid.inBounds(x, y) || labels[grid.index(x, y)] !== region || grid.burning(x, y)) continue;
      const p = { x: x + 0.5, y: y + 0.5 };
      const run = Math.hypot(p.x - c.x, p.y - c.y);
      const gained = Math.hypot(p.x - threat.x, p.y - threat.y) - away;
      if (run < near || run > far || gained < near - 2) continue;
      const score = world.coverAt(p, threat) * 10 + (world.sees(p, threat) ? 0 : 4) + gained * 0.3 - run * 0.1;
      if (score > bestScore) {
        best = p;
        bestScore = score;
      }
    }
  }
  return best ?? { x: c.x + ((c.x - threat.x) / away) * far, y: c.y + ((c.y - threat.y) / away) * far };
}

function flee(world: World, squad: Squad): void {
  const threat = threatTo(world, squad);
  // Nowhere is safer than inside walls.
  if (!threat || world.squadUnits(squad.id).some((u) => u.inside !== null)) return;
  for (const u of world.squadUnits(squad.id)) {
    if (u.down) continue;
    u.pinned = false;
    u.suppression = Math.min(u.suppression, SUPPRESSED);
  }
  world.march([squad.id], retreatSpot(world, squad, threat));
}

export function updateMorale(world: World): void {
  if (world.tick % EVERY) return;
  const def = world.tactics.morale;
  const dt = EVERY * DT;
  for (const squad of world.squads.values()) {
    if (squad.def.kind !== 'infantry') continue;
    const units = world.squadUnits(squad.id).filter((u) => !u.down);
    if (!units.length) continue;
    const shotAt = units.some((u) => u.threat && u.threatAge < def.calmSeconds);
    let change = 0;
    if (shotAt) {
      if (flanked(world, squad, units)) change -= def.flankDrain;
      if (units.filter((u) => u.pinned).length * 2 >= units.length) change -= def.pinnedDrain;
    } else {
      const c = world.squadCentre(squad.id);
      const hq = world.economy.hq(squad.team);
      change = def.recover * (hq && distanceTo(hq, c) <= def.hqRadius ? def.hqBonus : 1);
    }
    squad.morale = Math.max(0, Math.min(1, squad.morale + change * dt));
    if (!squad.broken && squad.morale <= def.breaks) {
      world.orderStop([squad.id]);
      squad.broken = true;
      // One dash, not a running chase: after it they cower where they stop.
      flee(world, squad);
    } else if (squad.broken && squad.morale >= def.rallies) {
      squad.broken = false;
      world.orderStop([squad.id]);
    }
  }
}
