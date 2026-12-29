/** A design-size battle: 100 soldiers and 20 vehicles a side. */
import type { World } from './world';

export function fillStress(w: World): void {
  for (const team of [0, 1]) {
    let soldiers = 0;
    for (let i = 0; soldiers < 100; i++) {
      const s = w.spawn('rifle_squad', { x: 8 + (i % 8) * 11, y: team ? 6 + Math.floor(i / 8) * 8 : 90 - Math.floor(i / 8) * 8 }, team);
      soldiers += s.unitIds.length;
    }
    for (let v = 0; v < 20; v++) {
      const row = Math.floor(v / 10) * 6;
      w.spawn(v % 2 ? 'battle_tank' : 'scout_car', { x: 6 + (v % 10) * 9, y: team ? 22 + row : 66 + row }, team);
    }
  }
}

export function marchStress(w: World): void {
  for (const team of [0, 1]) {
    const ids = [...w.squads.values()].filter((s) => s.team === team).map((s) => s.id);
    w.orderMove(ids, { x: 48, y: team ? 70 : 24 });
  }
}
