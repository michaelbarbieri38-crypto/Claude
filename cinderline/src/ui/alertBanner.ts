import * as THREE from 'three';
import type { CameraRig } from '../render/cameraRig';
import type { GameEvent } from '../sim/world';
import type { Minimap } from './minimap';

const SHOW_MS = 6000;
const RANK = { squad: 0, truck: 1, base: 2 };

/** The warning for a fight off screen. Pressing it moves the view there. */
export class AlertBanner {
  private shown: Extract<GameEvent, { type: 'alert' }> | null = null;
  private until = 0;

  constructor(private el: HTMLElement, private rig: CameraRig, private minimap: Minimap) {
    el.addEventListener('click', () => {
      if (this.shown) rig.moveTo(this.shown.at.x, this.shown.at.y);
      this.hide();
    });
  }

  update(events: GameEvent[]): void {
    for (const e of events) {
      if (e.type !== 'alert' || this.onScreen(e.at.x, e.at.y)) continue;
      this.minimap.ping(e.at);
      // A lesser alarm does not cover a greater one.
      if (this.shown && RANK[e.kind] < RANK[this.shown.kind]) continue;
      this.shown = e;
      this.until = performance.now() + SHOW_MS;
      this.el.textContent = `${e.kind === 'base' ? 'Base' : e.kind === 'truck' ? 'Supply truck' : e.name} under attack ▸`;
      this.el.hidden = false;
    }
    if (this.shown && performance.now() > this.until) this.hide();
  }

  reset(): void {
    this.hide();
    this.minimap.clearPings();
  }

  private hide(): void {
    this.shown = null;
    this.el.hidden = true;
  }

  private onScreen(x: number, y: number): boolean {
    const p = new THREE.Vector3(x, 0, y).project(this.rig.camera);
    return Math.abs(p.x) < 0.9 && Math.abs(p.y) < 0.8;
  }
}
