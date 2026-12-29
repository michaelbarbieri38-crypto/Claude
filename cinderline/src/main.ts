import * as THREE from 'three';
import mapJson from '../data/maps/crossing.json';
import terrainJson from '../data/terrain.json';
import unitsJson from '../data/units.json';
import weaponsJson from '../data/weapons.json';
import { Input } from './input';
import { CameraRig } from './render/cameraRig';
import { Effects } from './render/effects';
import { skyEnvironment } from './render/materials';
import { buildTerrain } from './render/terrainView';
import { UnitView } from './render/unitView';
import { PINNED, SUPPRESSED } from './sim/combat';
import { parseMap, parseTerrain, parseUnits, parseWeapons } from './sim/data';
import { DT, World } from './sim/world';
import { Minimap } from './ui/minimap';
import { StatusOverlay } from './ui/status';
import './ui/style.css';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const map = parseMap(mapJson);
const world = new World(map, parseTerrain(terrainJson), parseUnits(unitsJson), parseWeapons(weaponsJson));

const canvas = $<HTMLCanvasElement>('view');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.toneMapping = THREE.NeutralToneMapping;

const scene = new THREE.Scene();
scene.background = new THREE.Color('#12161c');
scene.environment = skyEnvironment(renderer);
scene.environmentIntensity = 0.7;
scene.add(new THREE.HemisphereLight('#dfe9ff', '#4a4335', 0.7));
const sun = new THREE.DirectionalLight('#fff1dc', 2.6);
const half = Math.max(map.width, map.height) / 2;
sun.position.set(map.width / 2 - 40, 70, map.height / 2 + 25);
sun.target.position.set(map.width / 2, 0, map.height / 2);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -half * 1.45, right: half * 1.45, top: half * 1.45, bottom: -half * 1.45, far: 200 });
sun.shadow.bias = -0.0005;
scene.add(sun, sun.target);

const terrain = buildTerrain(world.grid);
const unitView = new UnitView(world);
const effects = new Effects(world.grid);
scene.add(terrain.group, unitView.group, effects.group);

const rig = new CameraRig(map.width, map.height);
rig.moveTo(24, 80);
// Start closer in on small screens so soldiers stay big enough to tap.
rig.zoom = Math.max(9, Math.min(14, window.innerHeight / 56));

let paused = false;
const SPEEDS = [0.5, 1, 2, 3];
let speedIndex = 1;

const help = $('help');
if (window.matchMedia('(pointer: coarse)').matches) {
  document.body.classList.add('touch');
  help.hidden = true;
}
// Laptops with touch screens get the touch buttons the first time they are touched.
window.addEventListener('pointerdown', (e) => {
  if (e.pointerType === 'touch') document.body.classList.add('touch');
}, true);
const toggleHelp = () => (help.hidden = !help.hidden);
$('help-toggle').addEventListener('click', toggleHelp);
$('mapname').textContent = `${map.name} · milestone 2: combat`;

const input = new Input(canvas, $('box'), world, rig, unitView, terrain.ground, {
  togglePause: () => (paused = !paused),
  changeSpeed: (step) => (speedIndex = Math.max(0, Math.min(SPEEDS.length - 1, speedIndex + step))),
  toggleHelp,
});
const minimap = new Minimap($<HTMLCanvasElement>('minimap'), world, rig, (x, y) =>
  world.orderMove([...input.selected], { x, y }),
);

const press = (id: string, fn: () => void) => $(id).addEventListener('click', fn);
press('t-all', () => input.selectAll());
press('t-box', () => (input.boxMode = !input.boxMode));
press('t-none', () => input.selected.clear());
press('t-stop', () => world.orderStop([...input.selected]));
press('t-left', () => rig.rotate(-1));
press('t-right', () => rig.rotate(1));
press('t-pause', () => (paused = !paused));
press('t-speed', () => (speedIndex = (speedIndex + 1) % SPEEDS.length));

const status = new StatusOverlay($<HTMLCanvasElement>('status'), world, rig, unitView);
const result = $('result');
press('again', () => {
  world.reset();
  effects.clear();
  unitView.reset();
  input.selected.clear();
  rig.moveTo(24, 80);
  paused = false;
  result.hidden = true;
});

const squadsEl = $('squads');
const clock = $('clock');
let hudKey = '';
function updateHud(): void {
  const seconds = Math.floor(world.tick * DT);
  clock.textContent = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')} · ${SPEEDS[speedIndex]}×${paused ? ' · PAUSED' : ''}`;
  $('t-box').setAttribute('aria-pressed', String(input.boxMode));
  $('t-pause').setAttribute('aria-pressed', String(paused));
  $('t-speed').textContent = `${SPEEDS[speedIndex]}×`;
  const rows = [...input.selected].map((id) => {
    const s = world.squads.get(id)!;
    const units = world.squadUnits(id);
    const able = units.filter((u) => !u.down);
    const wounded = units.length - able.length;
    const state = !able.length ? 'bleeding out'
      : able.some((u) => u.suppression >= PINNED) ? 'pinned'
      : able.some((u) => u.rescue) ? 'rescuing'
      : able.some((u) => u.suppression >= SUPPRESSED) ? 'under fire'
      : able.some((u) => u.targetId !== null) ? 'firing'
      : able.some((u) => u.goal) ? 'moving' : 'holding';
    const strength = s.def.squadSize > 1 ? `${able.length}/${s.def.squadSize}` : `${Math.ceil((100 * units[0].hp) / s.def.health)}%`;
    return { id, name: s.def.name, detail: `${strength}${wounded ? ` · ${wounded} wounded` : ''} · ${state}` };
  });
  const key = JSON.stringify(rows);
  if (key === hudKey) return;
  hudKey = key;
  squadsEl.replaceChildren(
    ...rows.map((r) => {
      const card = document.createElement('button');
      card.className = 'card';
      card.type = 'button';
      const small = document.createElement('small');
      small.textContent = r.detail;
      card.append(r.name, small);
      card.addEventListener('click', () => input.select([r.id]));
      return card;
    }),
  );
}

function resize(): void {
  renderer.setSize(canvas.clientWidth, canvas.clientHeight, false);
  rig.resize(canvas.clientWidth, canvas.clientHeight);
}
window.addEventListener('resize', resize);
resize();

let last = performance.now();
let pending = 0;
renderer.setAnimationLoop((now: number) => {
  const dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
  last = now;
  if (!paused) pending += dt * SPEEDS[speedIndex];
  while (pending >= DT) {
    world.step();
    pending -= DT;
  }
  input.update(dt);
  rig.update(dt);
  input.prune();
  unitView.update(pending / DT, dt, input.selected);
  terrain.update(dt);
  effects.update(world.events, paused ? 0 : dt * SPEEDS[speedIndex]);
  renderer.render(scene, rig.camera);
  status.draw(pending / DT, input.selected);
  const outcome = world.outcome();
  if (outcome && result.hidden) {
    $('result-title').textContent = outcome === 'won' ? 'VICTORY' : 'DEFEAT';
    result.hidden = false;
  }
  minimap.draw(input.selected);
  updateHud();
});

// Handle for the browser smoke test and for poking around in the console.
declare global {
  interface Window {
    game: { world: World; rig: CameraRig; input: Input };
  }
}
window.game = { world, rig, input };
