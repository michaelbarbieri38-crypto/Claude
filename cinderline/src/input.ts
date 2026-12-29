import * as THREE from 'three';
import type { CameraRig } from './render/cameraRig';
import type { UnitView } from './render/unitView';
import type { World } from './sim/world';

export interface GameControls {
  togglePause(): void;
  changeSpeed(step: number): void;
  toggleHelp(): void;
}

const EDGE = 6;

export class Input {
  readonly selected = new Set<number>();
  private groups = new Map<number, number[]>();
  private keys = new Set<string>();
  private dragStart: { x: number; y: number } | null = null;
  private mouse: { x: number; y: number } | null = null;
  private middle = false;
  private ray = new THREE.Raycaster();

  constructor(
    private canvas: HTMLCanvasElement,
    private box: HTMLElement,
    private world: World,
    private rig: CameraRig,
    private units: UnitView,
    private ground: THREE.Mesh,
    controls: GameControls,
  ) {
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    canvas.addEventListener('pointerdown', (e) => this.down(e));
    canvas.addEventListener('pointerup', (e) => this.up(e));
    canvas.addEventListener('dblclick', (e) => this.selectType(e));
    window.addEventListener('pointermove', (e) => this.move(e));
    document.addEventListener('pointerleave', () => (this.mouse = null));
    window.addEventListener('blur', () => {
      this.keys.clear();
      this.mouse = null;
      this.middle = false;
    });
    canvas.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        rig.zoomBy(Math.exp(Math.sign(e.deltaY) * 0.12));
      },
      { passive: false },
    );
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('keydown', (e) => this.key(e, controls));
  }

  private key(e: KeyboardEvent, controls: GameControls): void {
    const digit = /^Digit([1-9])$/.exec(e.code);
    if (digit) {
      e.preventDefault();
      const n = Number(digit[1]);
      if (e.ctrlKey || e.altKey || e.metaKey) this.groups.set(n, [...this.selected]);
      else {
        const group = this.groups.get(n);
        if (!group) return;
        const again = group.length === this.selected.size && group.every((id) => this.selected.has(id));
        this.select(group);
        if (again) this.focusSelection();
      }
      return;
    }
    if (e.ctrlKey || e.metaKey) {
      if (e.code === 'KeyA') {
        e.preventDefault();
        this.select([...this.world.squads.keys()]);
      }
      return;
    }
    if (e.code === 'Space') {
      e.preventDefault();
      if (!e.repeat) controls.togglePause();
    } else if (e.code === 'KeyX') this.world.orderStop([...this.selected]);
    else if (e.code === 'KeyQ') this.rig.rotate(-1);
    else if (e.code === 'KeyE') this.rig.rotate(1);
    else if (e.code === 'KeyF') this.focusSelection();
    else if (e.code === 'KeyH') controls.toggleHelp();
    else if (e.code === 'Minus') controls.changeSpeed(-1);
    else if (e.code === 'Equal') controls.changeSpeed(1);
    else if (e.code === 'Escape') this.selected.clear();
    else this.keys.add(e.code);
  }

  select(ids: number[], add = false): void {
    if (!add) this.selected.clear();
    for (const id of ids) if (this.world.squads.has(id)) this.selected.add(id);
  }

  focusSelection(): void {
    const ids = [...this.selected];
    if (!ids.length) return;
    const pts = ids.map((id) => this.world.squadCentre(id));
    this.rig.moveTo(
      pts.reduce((s, p) => s + p.x, 0) / pts.length,
      pts.reduce((s, p) => s + p.y, 0) / pts.length,
    );
  }

  /** Screen position of a world point, in CSS pixels. */
  toScreen(p: THREE.Vector3): { x: number; y: number } {
    const v = p.clone().project(this.rig.camera);
    const r = this.canvas.getBoundingClientRect();
    return { x: r.left + ((v.x + 1) / 2) * r.width, y: r.top + ((1 - v.y) / 2) * r.height };
  }

  private unitScreen(id: number) {
    const u = this.world.units.get(id)!;
    const p = this.units.position(u, 1, new THREE.Vector3());
    p.y += u.def.kind === 'vehicle' ? 0.6 : 0.4;
    return { u, ...this.toScreen(p) };
  }

  private squadAt(x: number, y: number): number | null {
    const pxPerTile = this.canvas.clientHeight / (2 * this.rig.zoom);
    let best: number | null = null;
    let bestScore = 1;
    for (const id of this.world.units.keys()) {
      const s = this.unitScreen(id);
      const reach = Math.max(10, pxPerTile * (s.u.def.kind === 'vehicle' ? s.u.def.radius : 0.45));
      const score = Math.hypot(s.x - x, s.y - y) / reach;
      if (score < bestScore) {
        bestScore = score;
        best = s.u.squadId;
      }
    }
    return best;
  }

  private down(e: PointerEvent): void {
    if (e.button === 1) {
      e.preventDefault();
      this.middle = true;
    } else if (e.button === 0) {
      this.dragStart = { x: e.clientX, y: e.clientY };
      this.canvas.setPointerCapture(e.pointerId);
    } else if (e.button === 2 && this.selected.size) {
      const r = this.canvas.getBoundingClientRect();
      this.ray.setFromCamera(
        new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2),
        this.rig.camera,
      );
      const hit = this.ray.intersectObject(this.ground)[0];
      if (hit) this.world.orderMove([...this.selected], { x: hit.point.x, y: hit.point.z });
    }
  }

  private move(e: PointerEvent): void {
    if (this.middle) {
      const perPx = (2 * this.rig.zoom) / this.canvas.clientHeight;
      this.rig.pan(-e.movementX * perPx, -e.movementY * perPx);
    }
    // Edge scrolling only applies while the pointer is over the battlefield.
    this.mouse = e.target === this.canvas ? { x: e.clientX, y: e.clientY } : null;
    if (!this.dragStart) return;
    const x = Math.min(e.clientX, this.dragStart.x);
    const y = Math.min(e.clientY, this.dragStart.y);
    const w = Math.abs(e.clientX - this.dragStart.x);
    const h = Math.abs(e.clientY - this.dragStart.y);
    this.box.hidden = w + h < 6;
    Object.assign(this.box.style, { left: `${x}px`, top: `${y}px`, width: `${w}px`, height: `${h}px` });
  }

  private up(e: PointerEvent): void {
    if (e.button === 1) this.middle = false;
    if (e.button !== 0 || !this.dragStart) return;
    const a = this.dragStart;
    this.dragStart = null;
    this.box.hidden = true;
    if (Math.abs(e.clientX - a.x) + Math.abs(e.clientY - a.y) < 6) {
      const id = this.squadAt(e.clientX, e.clientY);
      if (id === null) {
        if (!e.shiftKey) this.selected.clear();
      } else if (e.shiftKey && this.selected.has(id)) this.selected.delete(id);
      else this.select([id], e.shiftKey);
      return;
    }
    const inside: number[] = [];
    for (const id of this.world.units.keys()) {
      const s = this.unitScreen(id);
      if (
        s.x >= Math.min(a.x, e.clientX) && s.x <= Math.max(a.x, e.clientX) &&
        s.y >= Math.min(a.y, e.clientY) && s.y <= Math.max(a.y, e.clientY)
      ) inside.push(s.u.squadId);
    }
    this.select(inside, e.shiftKey);
  }

  private selectType(e: MouseEvent): void {
    const id = this.squadAt(e.clientX, e.clientY);
    if (id === null) return;
    const type = this.world.squads.get(id)!.type;
    const onScreen = [...this.world.units.keys()]
      .map((u) => this.unitScreen(u))
      .filter((s) => s.x >= 0 && s.y >= 0 && s.x <= window.innerWidth && s.y <= window.innerHeight)
      .map((s) => s.u.squadId)
      .filter((sq) => this.world.squads.get(sq)!.type === type);
    this.select(onScreen, e.shiftKey);
  }

  /** Keyboard and screen-edge camera movement, run every frame. */
  update(dt: number): void {
    const held = (...codes: string[]) => codes.some((c) => this.keys.has(c));
    let x = Number(held('KeyD', 'ArrowRight')) - Number(held('KeyA', 'ArrowLeft'));
    let y = Number(held('KeyS', 'ArrowDown')) - Number(held('KeyW', 'ArrowUp'));
    if (this.mouse && !this.dragStart && !this.middle && document.hasFocus()) {
      if (this.mouse.x <= EDGE) x = -1;
      if (this.mouse.x >= window.innerWidth - EDGE) x = 1;
      if (this.mouse.y <= EDGE) y = -1;
      if (this.mouse.y >= window.innerHeight - EDGE) y = 1;
    }
    const speed = this.rig.zoom * 1.6 * dt;
    if (x || y) this.rig.pan(x * speed, y * speed);
  }
}
