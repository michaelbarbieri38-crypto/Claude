import * as THREE from 'three';
import type { CameraRig } from './render/cameraRig';
import { groundY } from './render/terrainView';
import type { UnitView } from './render/unitView';
import type { World } from './sim/world';

export interface GameControls {
  togglePause(): void;
  changeSpeed(step: number): void;
  toggleHelp(): void;
}

const EDGE = 6;
const TAP_SLOP = 10;
const DOUBLE_TAP_MS = 320;
/** How tall each obstacle is drawn, so clicking its face picks it and not the ground behind. */
const HEIGHT = { none: 0, building: 2.15, wall: 0.7, rock: 0.6 };

export class Input {
  readonly selected = new Set<number>();
  private groups = new Map<number, number[]>();
  private keys = new Set<string>();
  private dragStart: { x: number; y: number } | null = null;
  private mouse: { x: number; y: number } | null = null;
  private middle = false;
  private ray = new THREE.Raycaster();
  private touches = new Map<number, { x: number; y: number }>();
  private tap: { x: number; y: number } | null = null;
  private lastTap = { time: 0, squad: -1 };
  /** Touch only: the next drag draws a selection box instead of panning. */
  boxMode = false;
  /** The next click or tap chooses a spot to shell. */
  aiming = false;

  constructor(
    private canvas: HTMLCanvasElement,
    private box: HTMLElement,
    private world: World,
    private rig: CameraRig,
    private units: UnitView,
    private ground: THREE.Object3D,
    controls: GameControls,
  ) {
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    canvas.addEventListener('pointerdown', (e) => this.down(e));
    canvas.addEventListener('pointerup', (e) => this.up(e));
    canvas.addEventListener('pointercancel', (e) => this.cancel(e));
    canvas.addEventListener('dblclick', (e) => {
      if ((e as PointerEvent).pointerType !== 'touch' && !document.body.classList.contains('touch')) {
        this.selectType(e.clientX, e.clientY, e.shiftKey);
      }
    });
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
        this.selectAll();
      }
      return;
    }
    if (e.code === 'Space') {
      e.preventDefault();
      if (!e.repeat) controls.togglePause();
    } else if (e.code === 'KeyG') this.toggleAim();
    else if (e.code === 'KeyX') this.world.orderStop([...this.selected]);
    else if (e.code === 'KeyQ') this.rig.rotate(-1);
    else if (e.code === 'KeyE') this.rig.rotate(1);
    else if (e.code === 'KeyF') this.focusSelection();
    else if (e.code === 'KeyH') controls.toggleHelp();
    else if (e.code === 'Minus') controls.changeSpeed(-1);
    else if (e.code === 'Equal') controls.changeSpeed(1);
    else if (e.code === 'Escape') {
      if (this.aiming) this.setAim(false);
      else this.selected.clear();
    }
    else this.keys.add(e.code);
  }

  select(ids: number[], add = false): void {
    if (!add) this.selected.clear();
    for (const id of ids) if (this.world.squads.get(id)?.team === 0) this.selected.add(id);
  }

  selectAll(): void {
    this.select([...this.world.squads.keys()]);
  }

  /** Whether anything selected can damage the battlefield. */
  canFire(): boolean {
    return [...this.selected].some((id) => this.world.canShellSquad(id));
  }

  toggleAim(): void {
    this.setAim(!this.aiming && this.canFire());
  }

  private setAim(on: boolean): void {
    this.aiming = on;
    this.canvas.style.cursor = on ? 'crosshair' : '';
  }

  /** The tile under the pointer, counting the height of whatever stands on it. */
  private pick(clientX: number, clientY: number): { x: number; y: number } | null {
    this.cast(clientX, clientY);
    const { origin, direction } = this.ray.ray;
    const { grid } = this.world;
    const p = new THREE.Vector3();
    // Walk down the view ray from above the tallest roof until it meets something.
    for (let t = Math.max(0, (8 - origin.y) / direction.y); ; t += 0.05) {
      p.copy(direction).multiplyScalar(t).add(origin);
      if (p.y < -1) return null;
      const x = Math.floor(p.x);
      const y = Math.floor(p.z);
      if (grid.inBounds(x, y) && p.y <= groundY(grid, p.x, p.z) + HEIGHT[grid.obstacle(x, y)]) return { x: p.x, y: p.z };
    }
  }

  private cast(clientX: number, clientY: number): void {
    const r = this.canvas.getBoundingClientRect();
    this.ray.setFromCamera(
      new THREE.Vector2(((clientX - r.left) / r.width) * 2 - 1, 1 - ((clientY - r.top) / r.height) * 2),
      this.rig.camera,
    );
  }

  private fireAt(clientX: number, clientY: number): void {
    const spot = this.pick(clientX, clientY);
    if (spot) this.world.orderFireAt([...this.selected], spot);
    this.setAim(false);
  }

  /** Forgets squads that no longer exist. */
  prune(): void {
    for (const id of this.selected) if (!this.world.squads.has(id)) this.selected.delete(id);
    if (this.aiming && !this.canFire()) this.setAim(false);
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

  private squadAt(x: number, y: number, team: number, minReach = 10): number | null {
    const pxPerTile = this.canvas.clientHeight / (2 * this.rig.zoom);
    let best: number | null = null;
    let bestScore = 1;
    for (const [id, unit] of this.world.units) {
      if (unit.team !== team || unit.down) continue;
      const s = this.unitScreen(id);
      const reach = Math.max(minReach, pxPerTile * (s.u.def.kind === 'vehicle' ? s.u.def.radius : 0.45));
      const score = Math.hypot(s.x - x, s.y - y) / reach;
      if (score < bestScore) {
        bestScore = score;
        best = s.u.squadId;
      }
    }
    return best;
  }

  private orderTo(clientX: number, clientY: number, reach = 10): void {
    const enemy = this.squadAt(clientX, clientY, 1, reach);
    if (enemy !== null) return this.world.orderAttack([...this.selected], enemy);
    this.cast(clientX, clientY);
    const hit = this.ray.intersectObject(this.ground, true)[0];
    if (hit) this.world.orderMove([...this.selected], { x: hit.point.x, y: hit.point.z });
  }

  private down(e: PointerEvent): void {
    if (e.pointerType === 'touch') return this.touchDown(e);
    if (e.button === 1) {
      e.preventDefault();
      this.middle = true;
    } else if (this.aiming && (e.button === 0 || e.button === 2)) {
      if (e.button === 0) this.fireAt(e.clientX, e.clientY);
      else this.setAim(false);
    } else if (e.button === 0) {
      this.dragStart = { x: e.clientX, y: e.clientY };
      this.canvas.setPointerCapture(e.pointerId);
    } else if (e.button === 2 && this.selected.size) {
      this.orderTo(e.clientX, e.clientY);
    }
  }

  private move(e: PointerEvent): void {
    if (e.pointerType === 'touch') return this.touchMove(e);
    if (this.middle) {
      const perPx = (2 * this.rig.zoom) / this.canvas.clientHeight;
      this.rig.pan(-e.movementX * perPx, -e.movementY * perPx);
    }
    // Edge scrolling only applies while the pointer is over the battlefield.
    this.mouse = e.target === this.canvas ? { x: e.clientX, y: e.clientY } : null;
    if (this.dragStart) this.drawBox(this.dragStart, e);
  }

  private up(e: PointerEvent): void {
    if (e.pointerType === 'touch') return this.touchUp(e);
    if (e.button === 1) this.middle = false;
    if (e.button !== 0 || !this.dragStart) return;
    const a = this.dragStart;
    this.dragStart = null;
    this.box.hidden = true;
    if (Math.abs(e.clientX - a.x) + Math.abs(e.clientY - a.y) < 6) {
      const id = this.squadAt(e.clientX, e.clientY, 0);
      if (id === null) {
        if (!e.shiftKey) this.selected.clear();
      } else if (e.shiftKey && this.selected.has(id)) this.selected.delete(id);
      else this.select([id], e.shiftKey);
      return;
    }
    this.selectBox(a, e, e.shiftKey);
  }

  private cancel(e: PointerEvent): void {
    this.touches.delete(e.pointerId);
    this.tap = null;
    this.dragStart = null;
    this.box.hidden = true;
  }

  private touchDown(e: PointerEvent): void {
    this.canvas.setPointerCapture(e.pointerId);
    this.touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    this.mouse = null;
    if (this.touches.size === 1) {
      this.tap = { x: e.clientX, y: e.clientY };
      if (this.boxMode && !this.aiming) this.dragStart = this.tap;
    } else {
      // A second finger turns the gesture into pan and zoom.
      this.tap = null;
      this.dragStart = null;
      this.box.hidden = true;
    }
  }

  private touchMove(e: PointerEvent): void {
    const last = this.touches.get(e.pointerId);
    if (!last) return;
    const now = { x: e.clientX, y: e.clientY };
    const perPx = (2 * this.rig.zoom) / this.canvas.clientHeight;
    const other = [...this.touches].find(([id]) => id !== e.pointerId)?.[1];
    this.touches.set(e.pointerId, now);
    if (other) {
      // The midpoint moves half as far as the finger, and the spread sets the zoom.
      this.rig.pan(((last.x - now.x) / 2) * perPx, ((last.y - now.y) / 2) * perPx);
      const before = Math.hypot(last.x - other.x, last.y - other.y);
      const after = Math.hypot(now.x - other.x, now.y - other.y);
      if (before > 20 && after > 20) this.rig.zoomBy(before / after);
      return;
    }
    if (this.dragStart) return this.drawBox(this.dragStart, e);
    if (this.tap) {
      if (Math.hypot(now.x - this.tap.x, now.y - this.tap.y) < TAP_SLOP) return;
      this.tap = null;
    }
    this.rig.pan((last.x - now.x) * perPx, (last.y - now.y) * perPx);
  }

  private touchUp(e: PointerEvent): void {
    if (!this.touches.delete(e.pointerId)) return;
    const box = this.dragStart;
    this.dragStart = null;
    this.box.hidden = true;
    const tap = this.tap;
    this.tap = null;
    if (box && Math.hypot(e.clientX - box.x, e.clientY - box.y) >= TAP_SLOP) {
      this.selectBox(box, e, false);
      this.boxMode = false;
      return;
    }
    if (!tap) return;
    if (this.aiming) return this.fireAt(tap.x, tap.y);
    const id = this.squadAt(tap.x, tap.y, 0, 26);
    if (id === null) {
      if (this.selected.size) this.orderTo(tap.x, tap.y, 24);
    } else if (id === this.lastTap.squad && e.timeStamp - this.lastTap.time < DOUBLE_TAP_MS) {
      this.selectType(tap.x, tap.y, false);
    } else this.select([id]);
    this.lastTap = { time: e.timeStamp, squad: id ?? -1 };
  }

  private drawBox(a: { x: number; y: number }, e: PointerEvent): void {
    const x = Math.min(e.clientX, a.x);
    const y = Math.min(e.clientY, a.y);
    const w = Math.abs(e.clientX - a.x);
    const h = Math.abs(e.clientY - a.y);
    this.box.hidden = w + h < 6;
    Object.assign(this.box.style, { left: `${x}px`, top: `${y}px`, width: `${w}px`, height: `${h}px` });
  }

  private selectBox(a: { x: number; y: number }, e: PointerEvent, add: boolean): void {
    const inside: number[] = [];
    for (const id of this.world.units.keys()) {
      const s = this.unitScreen(id);
      if (
        s.x >= Math.min(a.x, e.clientX) && s.x <= Math.max(a.x, e.clientX) &&
        s.y >= Math.min(a.y, e.clientY) && s.y <= Math.max(a.y, e.clientY)
      ) inside.push(s.u.squadId);
    }
    this.select(inside, add);
  }

  private selectType(x: number, y: number, add: boolean): void {
    const id = this.squadAt(x, y, 0, 20);
    if (id === null) return;
    const type = this.world.squads.get(id)!.type;
    const onScreen = [...this.world.units.keys()]
      .map((u) => this.unitScreen(u))
      .filter((s) => s.x >= 0 && s.y >= 0 && s.x <= window.innerWidth && s.y <= window.innerHeight)
      .map((s) => s.u.squadId)
      .filter((sq) => this.world.squads.get(sq)!.type === type);
    this.select(onScreen, add);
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
