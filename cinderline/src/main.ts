import * as THREE from 'three';
import mapJson from '../data/maps/crossing.json';
import terrainJson from '../data/terrain.json';
import unitsJson from '../data/units.json';
import weaponsJson from '../data/weapons.json';
import { Input } from './input';
import { BaseView } from './render/baseView';
import { CameraRig } from './render/cameraRig';
import { Effects } from './render/effects';
import { FireView } from './render/fire';
import { FogView } from './render/fogView';
import { TacticsView } from './render/tacticsView';
import { skyEnvironment } from './render/materials';
import { QUALITY_LEVELS, QualityGovernor } from './render/quality';
import { buildTerrain } from './render/terrainView';
import { UnitView } from './render/unitView';
import { holdReason, SUPPRESSED } from './sim/combat';
import type { WorkKind } from './sim/engineering';
import { shaken } from './sim/morale';
import { LEVELS, parseMap, parseTerrain, parseUnits, parseWeapons, type Level } from './sim/data';
import { musterStress } from './sim/stress';
import { DT, World, type GameEvent } from './sim/world';
import { ActionBar } from './ui/actions';
import { BasePanel } from './ui/basePanel';
import { AlertBanner } from './ui/alertBanner';
import { Namer } from './ui/namer';
import { rankOf } from './sim/veterancy';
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
const fire = new FireView(world);
const baseView = new BaseView(world, map);
const tacticsView = new TacticsView(world);
const fogView = new FogView(world);
/** Deaths and shots that happen wholly out of sight make no show. */
const witnessed = (e: GameEvent) =>
  e.type === 'shot' ? world.vision.tile(0, e.from) || world.vision.tile(0, e.to) : e.type === 'death' ? world.vision.tile(0, e.at) : true;
scene.add(terrain.group, unitView.group, effects.group, fire.group, baseView.group, tacticsView.group);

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
const toggleHelp = () => {
  help.hidden = !help.hidden;
  // The two share the same corner.
  if (!help.hidden) panel.close();
};
$('help-toggle').addEventListener('click', toggleHelp);
$('mapname').textContent = `${map.name} · enemy AI`;

const input = new Input(canvas, $('box'), world, rig, unitView, terrain.ground, {
  togglePause: () => (paused = !paused),
  changeSpeed: (step) => (speedIndex = Math.max(0, Math.min(SPEEDS.length - 1, speedIndex + step))),
  toggleHelp,
  openShop: () => panel.openShop(),
  toggleShop: () => panel.toggle(),
  openSite: (id) => panel.openSite(id),
  closePanels: () => panel.close(),
});
const panel = new BasePanel(world, input);
const minimap = new Minimap($<HTMLCanvasElement>('minimap'), world, rig, (x, y) =>
  world.orderMove([...input.selected], { x, y }), map,
);
const alerts = new AlertBanner($('alert'), rig, minimap);
const namer = new Namer($<HTMLFormElement>('namer'));
const veterans = (ids: number[]) => ids.map((id) => world.squads.get(id)).filter((s) => s !== undefined && rankOf(s) > 0);

const builders = (ids: number[]) => ids.filter((id) => world.squads.get(id)?.def.builder);
/** An engineers' button: pick the spot, and for small things keep picking. */
const build = (kind: WorkKind, label: string, key: string, hint: string, repeat: boolean) => ({
  id: kind,
  label,
  key,
  show: (ids: number[]) => builders(ids).length > 0,
  enabled: (ids: number[]) => builders(ids).length > 0 && world.economy.teams[0].alloy >= world.tactics.engineering[kind].alloy,
  pressed: () => input.picking?.hint.startsWith(label) ?? false,
  run: (ids: number[]) => {
    const squads = builders(ids);
    panel.close();
    input.setPicking({
      hint: `${label} (${world.tactics.engineering[kind].alloy} alloy): ${hint}`,
      preview: (at) => world.engineering.preview(0, squads, kind, at),
      commit: (at) => world.engineering.order(0, squads, kind, at),
      repeat,
    });
  },
});
const ship = (id: number) => (world.squads.get(id)?.def.carrier ? world.squadUnits(id)[0] : undefined);
const drones = (ids: number[]) => ids.filter((id) => world.squads.get(id)?.type === 'drone');
const holding = (id: number) => world.squads.get(id)?.entering != null || world.squadUnits(id).some((u) => u.inside !== null);

const actions = new ActionBar(
  $('actions'),
  [
    {
      id: 'fallback',
      label: 'Fall back',
      key: 'KeyR',
      show: (ids) => ids.some((id) => world.squads.get(id)?.def.kind === 'infantry'),
      enabled: (ids) => ids.some((id) => world.canFallBack(id)),
      run: (ids) => world.orderFallBack(ids),
    },
    {
      id: 'overwatch',
      label: 'Overwatch',
      key: 'KeyV',
      show: (ids) => ids.some((id) => {
        const def = world.squads.get(id)?.def;
        return !!def?.weapon && !def.bomber;
      }),
      enabled: (ids) => ids.some((id) => world.squads.get(id)?.broken === false),
      pressed: () => [...input.selected].every((id) => world.squads.get(id)?.overwatch),
      run: (ids) => {
        if (ids.every((id) => world.squads.get(id)?.overwatch)) world.orderStop(ids);
        else world.orderOverwatch(ids);
      },
    },
    {
      id: 'sweep',
      label: 'Sweep',
      key: 'KeyC',
      show: (ids) => drones(ids).length > 0,
      enabled: () => true,
      run: (ids) => {
        const [drone] = drones(ids);
        input.setPicking({
          hint: `Sweep (${world.air.def.sweep.fuel} fuel): tap where to look`,
          preview: (at) => ({
            x: Math.floor(at.x) - 1, y: Math.floor(at.y) - 1, w: 3, h: 3,
            reason: world.economy.teams[0].fuel < world.air.def.sweep.fuel ? 'not enough fuel' : null,
          }),
          commit: (at) => world.air.sweep(drone, at),
        });
      },
    },
    {
      id: 'load',
      label: 'Load',
      key: 'KeyP',
      show: (ids) => ids.some((id) => ship(id) && !ship(id)!.cargo),
      enabled: (ids) => ids.some((id) => !world.air.load(id, ids, true)),
      run: (ids) => {
        for (const id of ids) if (ship(id) && !world.air.load(id, ids)) return;
      },
    },
    {
      id: 'unload',
      label: 'Unload',
      key: 'KeyI',
      show: (ids) => ids.some((id) => ship(id)?.cargo),
      enabled: (ids) => ids.some((id) => !world.air.unload(id, true)),
      run: (ids) => {
        for (const id of ids) world.air.unload(id);
      },
    },
    {
      id: 'name',
      label: 'Name',
      key: 'KeyT',
      show: (ids) => veterans(ids).length === 1,
      enabled: () => true,
      run: (ids) => namer.open(veterans(ids)[0]!),
    },
    build('sandbags', 'Sandbags', 'KeyJ', 'tap tiles to lay them', true),
    build('mine', 'Mines', 'KeyK', 'tap tiles to lay them', true),
    build('repair', 'Repair', 'KeyL', 'tap a fallen bridge', false),
    build('garrison', 'Garrison', 'KeyU', 'choose open ground', false),
    {
      id: 'leave',
      label: 'Leave',
      key: 'KeyO',
      show: (ids) => ids.some(holding),
      enabled: () => true,
      run: (ids) => {
        for (const id of ids) {
          const squad = world.squads.get(id);
          if (squad && holding(id)) world.engineering.leave(squad);
        }
      },
    },
  ],
  () => [...input.selected],
);

const press = (id: string, fn: () => void) => $(id).addEventListener('click', fn);
press('t-all', () => input.selectAll());
press('t-box', () => (input.boxMode = !input.boxMode));
press('t-none', () => input.selected.clear());
press('t-stop', () => world.orderStop([...input.selected]));
press('t-fire', () => input.toggleAim());
press('t-rotate', () => rig.rotate(1));
press('t-pause', () => (paused = !paused));
press('t-speed', () => (speedIndex = (speedIndex + 1) % SPEEDS.length));

const status = new StatusOverlay($<HTMLCanvasElement>('status'), world, rig, unitView);
const result = $('result');
let stress = false;
function restart(): void {
  world.reset(stress ? () => musterStress(world) : undefined);
  effects.clear();
  unitView.reset();
  input.selected.clear();
  input.cancelModes();
  panel.close();
  rig.moveTo(24, stress ? 66 : 80);
  alerts.reset();
  namer.close();
  paused = false;
  result.hidden = true;
}
/** The chosen difficulty is kept on this device; storage may be off, and then it is Normal. */
const LEVEL_KEY = 'cinderline.difficulty';
function savedLevel(): Level {
  try {
    const saved = localStorage.getItem(LEVEL_KEY) as Level;
    return LEVELS.includes(saved) ? saved : 'normal';
  } catch {
    return 'normal';
  }
}
function setLevel(level: Level): void {
  world.difficulty = level;
  try {
    localStorage.setItem(LEVEL_KEY, level);
  } catch {
    // Nothing to keep it in.
  }
  for (const b of document.querySelectorAll<HTMLElement>('#levels button')) b.setAttribute('aria-pressed', String(b.dataset.level === level));
}
for (const b of document.querySelectorAll<HTMLElement>('#levels button')) {
  b.addEventListener('click', () => {
    if (b.dataset.level === world.difficulty) return;
    setLevel(b.dataset.level as Level);
    restart();
  });
}
setLevel(savedLevel());
world.reset();
press('again', restart);
press('stress', () => {
  stress = !stress;
  $('stress').textContent = stress ? 'Normal battle' : 'Stress test';
  restart();
});

const perf = $<HTMLOutputElement>('perf');
function togglePerf(): void {
  perf.hidden = !perf.hidden;
  $('perf-toggle').setAttribute('aria-pressed', String(!perf.hidden));
}
press('perf-toggle', togglePerf);
window.addEventListener('keydown', (e) => {
  if (e.code === 'KeyP' && !e.ctrlKey && !e.metaKey) togglePerf();
});

const governor = new QualityGovernor();
function applyQuality(): void {
  const q = QUALITY_LEVELS[governor.level];
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, q.pixelRatio));
  sun.castShadow = q.shadows;
  resize();
}
let frames = 0;
let worst = 0;
let sampled = performance.now();
/** Frame rate, the slowest frame and draw calls over the last half second. */
function measure(ms: number, now: number): void {
  if (governor.push(ms, now / 1000, document.hidden)) applyQuality();
  frames++;
  worst = Math.max(worst, ms);
  if (now - sampled < 500) return;
  if (!perf.hidden) {
    perf.textContent = `${Math.round((frames * 1000) / (now - sampled))} fps · worst ${Math.round(worst)} ms · ${renderer.info.render.calls} draws · quality ${governor.level}`;
  }
  frames = 0;
  worst = 0;
  sampled = now;
}

const economyOn = () => world.economy.supplied(0);
const squadsEl = $('squads');
const clock = $('clock');
let hudKey = '';
function updateHud(): void {
  const seconds = Math.floor(world.tick * DT);
  clock.textContent = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')} · ${SPEEDS[speedIndex]}×${paused ? ' · PAUSED' : ''}`;
  $('t-box').setAttribute('aria-pressed', String(input.boxMode));
  $('t-fire').setAttribute('aria-pressed', String(input.aiming));
  $<HTMLButtonElement>('t-fire').disabled = !input.canFire();
  // Gone when nothing selected can use it, keeping its place so its neighbours do not jump.
  $('t-fire').style.visibility = input.canFire() ? '' : 'hidden';
  $('t-pause').setAttribute('aria-pressed', String(paused));
  $('t-speed').textContent = `${SPEEDS[speedIndex]}×`;
  const rows = [...input.selected].map((id) => {
    const s = world.squads.get(id)!;
    const units = world.squadUnits(id);
    const able = units.filter((u) => !u.down);
    const wounded = units.length - able.length;
    const state = !able.length ? 'bleeding out'
      : s.broken ? 'broken'
      : able.some((u) => u.pinned) ? 'pinned'
      : s.def.weapon && able.every((u) => u.ammo < 1) ? 'no ammo'
      : able.some((u) => u.fuel <= 0) ? 'no fuel'
      : able.some((u) => u.rescue) ? 'rescuing'
      : s.overwatch ? 'overwatch'
      : able.some((u) => u.fireAt) ? 'shelling'
      : able.some((u) => u.targetId !== null) ? (able.some((u) => u.suppression >= SUPPRESSED) ? 'under fire' : 'firing')
      : !able.some((u) => u.goal) && holdReason(world, id) ? holdReason(world, id)!
      : able.some((u) => u.suppression >= SUPPRESSED) ? 'under fire'
      : s.jobs.length ? 'building'
      : able.some((u) => u.inside !== null) ? 'inside'
      : able.some((u) => u.goal) ? 'moving' : 'holding';
    const nerve = !s.broken && s.def.kind === 'infantry' && shaken(world, s) ? ' · shaken' : '';
    const strength = s.def.squadSize > 1 ? `${able.length}/${s.def.squadSize}` : `${Math.ceil((100 * units[0].hp) / s.def.health)}%`;
    const share = (have: (u: (typeof able)[number]) => number, full: number) =>
      Math.round((100 * able.reduce((sum, u) => sum + have(u), 0)) / (full * Math.max(1, able.length)));
    const supply = economyOn() && able.length
      ? `${s.def.ammo ? ` · ammo ${share((u) => u.ammo, s.def.ammo)}%` : ''}${s.def.tank ? ` · fuel ${share((u) => u.fuel, s.def.tank)}%` : ''}`
      : '';
    const aboard = units[0].cargo;
    const called = s.title ? `${'★'.repeat(rankOf(s))} ${s.title}` : s.def.name;
    const kind = s.title ? `${s.def.name} · ` : '';
    return { id, name: aboard ? `${called} + ${aboard.squad.title ?? aboard.squad.def.name}` : called, detail: kind + `${strength}${wounded ? ` · ${wounded} wounded` : ''} · ${state}${nerve}${supply}` };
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
  measure(now - last, now);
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
  alerts.update(world.events);
  effects.update(world.events.filter(witnessed), paused ? 0 : dt * SPEEDS[speedIndex]);
  world.events.length = 0;
  fire.update(paused ? 0 : dt);
  tacticsView.update(paused ? 0 : dt);
  const shown = panel.shownSite === null ? undefined : world.economy.bases.get(panel.shownSite);
  // While a route is being marked, it previews the points chosen so far.
  const route = shown ? world.logistics.routeLine(shown, input.routing?.points) : [];
  baseView.update(input.placement, route);
  fogView.update([terrain.group, baseView.group, fire.group]);
  renderer.render(scene, rig.camera);
  status.draw(pending / DT, input.selected);
  const outcome = world.outcome();
  if (outcome && result.hidden) {
    $('result-title').textContent = outcome === 'won' ? 'VICTORY' : outcome === 'lost' ? 'DEFEAT' : 'DRAW';
    result.hidden = false;
  }
  minimap.draw(input.selected, route);
  panel.update();
  actions.update();
  updateHud();
});

// Handle for the browser smoke test and for poking around in the console.
declare global {
  interface Window {
    game: { world: World; rig: CameraRig; input: Input; panel: BasePanel; renderer: THREE.WebGLRenderer };
  }
}
window.game = { world, rig, input, panel, renderer };
