import veterancyJson from '../../data/veterancy.json';
import { parseVeterancy } from './data';
import type { Squad, World } from './world';

export const VETERANCY = parseVeterancy(veterancyJson);
export const MAX_NAME = 20;

/** 0 for a green squad, then one for each rank it has earned. */
export const rankOf = (squad: Squad): number => VETERANCY.ranks.filter((r) => squad.damageDone >= r.damage).length;

/** The share of each hit a squad of this rank shrugs off. */
export const toughness = (squad: Squad): number => VETERANCY.ranks[rankOf(squad) - 1]?.protection ?? 0;

/** Credits a squad with harm done. Your squads take a name with their first rank. */
export function credit(world: World, squad: Squad, amount: number): void {
  squad.damageDone += amount;
  if (squad.team === 0 && squad.title === null && rankOf(squad) > 0) {
    const taken = new Set([...world.squads.values()].map((s) => s.title));
    squad.title = VETERANCY.names.find((n) => !taken.has(n)) ?? VETERANCY.names[squad.id % VETERANCY.names.length];
  }
}

/** Renames a veteran squad. A blank name, or a squad with no rank yet, changes nothing. */
export function rename(squad: Squad, name: string): boolean {
  const title = name.trim().slice(0, MAX_NAME);
  if (!title || rankOf(squad) === 0) return false;
  squad.title = title;
  return true;
}
