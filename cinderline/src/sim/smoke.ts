/** Smoke clouds: they block sight and fire, never movement. */
import type { Grid } from './grid';
import type { Point } from './pathfinding';

export interface Cloud {
  x: number;
  y: number;
  radius: number;
  left: number;
  tiles: [number, number][];
}

export class Smoke {
  clouds: Cloud[] = [];

  constructor(private grid: Grid) {}

  add(at: Point, radius: number, seconds: number): void {
    const tiles: [number, number][] = [];
    for (let y = Math.floor(at.y - radius); y <= at.y + radius; y++) {
      for (let x = Math.floor(at.x - radius); x <= at.x + radius; x++) {
        if (!this.grid.inBounds(x, y) || Math.hypot(x + 0.5 - at.x, y + 0.5 - at.y) > radius) continue;
        tiles.push([x, y]);
        this.grid.addSmoke(x, y, 1);
      }
    }
    this.clouds.push({ x: at.x, y: at.y, radius, left: seconds, tiles });
  }

  step(dt: number): void {
    this.clouds = this.clouds.filter((c) => {
      if ((c.left -= dt) > 0) return true;
      for (const [x, y] of c.tiles) this.grid.addSmoke(x, y, -1);
      return false;
    });
  }

  /** The grid is restored separately and comes back clear. */
  reset(): void {
    this.clouds = [];
  }
}
