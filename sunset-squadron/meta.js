'use strict';
/*
 * Career features: campaign map, medals, achievements, paint schemes, the daily
 * challenge and flight training. Loaded before the game script; the functions
 * here use the game's globals only when they are called.
 */

/* ---------- saved career ---------- */
const CAREER_KEY = 'sunsetSquadronCareer';
const career = (() => {
  const blank = { medals: {}, awards: {}, daily: { date: '', best: 0, done: false }, streak: 0, lastDone: '', dailies: 0, trained: false, veteran: false };
  try { return Object.assign(blank, JSON.parse(localStorage.getItem(CAREER_KEY)) || {}); } catch { return blank; }
})();
const saveCareer = () => { try { localStorage.setItem(CAREER_KEY, JSON.stringify(career)); } catch {} };

/* ---------- medals and achievements ---------- */
const MEDALS = ['', 'BRONZE', 'SILVER', 'GOLD'];
const MEDAL_COLOR = ['#666', '#d98e4a', '#d8e0ea', '#ffd166'];
// bronze: finish. silver: half your hull left. gold: three quarters left and a good landing.
const medalFor = (hullFraction, trap) => hullFraction >= 0.75 && trap !== 'ROUGH LANDING' ? 3 : hullFraction >= 0.5 ? 2 : 1;
const clearedCount = () => MISSIONS.filter((_, i) => career.medals[i]).length;
const unlocked = i => i === 0 || !!career.medals[i - 1] || !!career.medals[i];

const AWARDS = [
  ['splash', 'First Splash', 'Shoot down a bandit'],
  ['ace', 'Ace Hunter', 'Shoot down an enemy ace'],
  ['bomber', 'Heavy Lifting', 'Shoot down a bomber'],
  ['drone', 'Swatter', 'Shoot down a drone'],
  ['guns', 'Up Close', 'Win a mission without firing a missile'],
  ['trap', 'Three Wire', 'Land a perfect trap'],
  ['flawless', 'Untouched', 'Win a mission without taking damage'],
  ['trained', 'Graduate', 'Finish flight training'],
  ['daily', 'Reporting In', 'Complete a daily challenge'],
  ['campaign', 'Top of the Squadron', 'Complete every campaign mission']
];
function award(id) {
  if (career.awards[id]) return;
  const a = AWARDS.find(x => x[0] === id);
  career.awards[id] = 1; saveCareer();
  say('AWARD: ' + a[1].toUpperCase(), '#8ff', 2.6);
  tone(880, 0.12, 'triangle', 0.2); tone(1320, 0.3, 'triangle', 0.15);
}
const awardCount = () => Object.keys(career.awards).length;

/* ---------- paint schemes ---------- */
const PAINTS = [
  { name: 'FACTORY', livery: null, open: () => true, how: 'Standard paint' },
  { name: 'CRIMSON', livery: 'crimson', open: () => awardCount() >= 3, how: 'Earn 3 awards' },
  { name: 'ARCTIC', livery: 'arctic', open: () => Object.values(career.medals).includes(3), how: 'Earn a gold medal' },
  { name: 'NEON', livery: 'neon', open: () => career.dailies > 0, how: 'Complete a daily challenge' },
  { name: 'BLACK AND GOLD', livery: 'ace', open: () => clearedCount() >= MISSIONS.length, how: 'Complete the campaign' }
];
const paintFor = (jet, i) => { const p = PAINTS[i] || PAINTS[0]; return p.livery && p.open() ? p.livery : jet.livery; };

/* ---------- daily challenge ---------- */
const TWISTS = [
  { name: 'GUNS ONLY', blurb: 'No missiles aboard', apply: p => { p.msl = p.maxMsl = 0; } },
  { name: 'NO FLARES', blurb: 'Roll to survive missiles', apply: p => { p.flr = p.maxFlr = 0; } },
  { name: 'PAPER HULL', blurb: 'Your jet takes far less damage before failing', apply: p => { p.hp = p.maxHp = Math.round(p.maxHp * 0.6); } },
  { name: 'COLD ENGINES', blurb: 'No boost', apply: p => { p.boost = 0; p.recharge = 0; } },
  { name: 'CROWDED SKIES', blurb: 'More bandits at once', apply: (p, m) => { m.kills += 3; m.max += 1; } }
];
const dateKey = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
function dailyPlan(key = dateKey()) {
  let h = 2166136261;
  for (const c of key) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
  const next = n => { h = Math.imul(h ^ (h >>> 15), 2246822519) >>> 0; h ^= h >>> 13; return (h >>> 0) % n; };
  return { key, mission: next(MISSIONS.length), twist: next(TWISTS.length),
    pick: { jet: next(JETS.length), msl: next(MISSILES.length), gun: next(GUNS.length), mod: next(MODULES.length) } };
}
function todaysRecord(key) {
  if (career.daily.date !== key) career.daily = { date: key, best: 0, done: false };
  return career.daily;
}
function finishDaily(plan, points) {
  const rec = todaysRecord(plan.key);
  rec.best = Math.max(rec.best, points);
  if (!rec.done) {
    rec.done = true; career.dailies++;
    const y = new Date(); y.setDate(y.getDate() - 1);
    career.streak = career.lastDone === dateKey(y) ? career.streak + 1 : 1;
    career.lastDone = plan.key;
  }
  saveCareer(); award('daily');
}
const streakNow = () => {
  const y = new Date(); y.setDate(y.getDate() - 1);
  return career.lastDone === dateKey() || career.lastDone === dateKey(y) ? career.streak : 0;
};

/* ---------- flight training ---------- */
const TRAINING_SORTIE = { name: 'FLIGHT TRAINING', brief: '', kills: 99, max: 0, fireEvery: 99, aceHp: 1,
  elevation: 30, azimuth: 40, mie: 4e-6, exposure: 0.68, cover: 0.42 };
// each step: what to show, what to set up, and when it counts as done
const LESSONS = [
  { say: 'Hold and drag left or right to turn', done: t => t.turned > 2.5 },
  { say: 'Drag up to climb, down to dive', done: t => t.climbed > 140 },
  { say: 'Hold BOOST (Shift)', done: t => t.boosted > 1.2 },
  { say: 'Hold BRAKE (B) to turn tighter', done: t => t.braked > 1.2 },
  { say: 'Tap ROLL (R) to barrel roll', done: () => player.roll > 0 },
  { say: 'Put the sight on the drone. The gun fires itself', enemy: { drone: true, hp: 4 }, done: () => !enemies.length },
  { say: 'Hold the sight near the jet until LOCK, then tap MSL', enemy: { hp: 10 }, done: () => !enemies.length },
  { say: 'Missile coming! Tap FLARE (F)', missile: true, done: t => t.flared && !hostile.some(m => !m.decoyed) }
];
let lesson = null;
function startTraining() {
  mode = 'training';
  resetWorld(); paused = false; sortie = TRAINING_SORTIE; player = newPlayer();
  Object.assign(player, { p: [0, 320, 500], v: player.speed, gear: false, flr: 9, msl: player.maxMsl });
  camYaw = 0; camPitch = 0; lesson = { i: -1, wait: 0 };
  setState('fight'); GFX.cut(); nextLesson();
}
function nextLesson() {
  lesson = { i: lesson.i + 1, wait: 0, turned: 0, climbed: 0, boosted: 0, braked: 0, flared: false, yaw: player.yaw, y: player.p[1], t: 0 };
  hostile = [];
}
function dummy(spec) {
  const b = player.yaw + rand(-0.25, 0.25);
  enemies.push({ ace: false, bomber: false, dummy: true, drone: !!spec.drone, hp: spec.hp,
    p: [player.p[0] + Math.sin(b) * 450, clamp(player.p[1], 120, 700), player.p[2] + Math.cos(b) * 450],
    yaw: player.yaw, pitch: 0, bank: 0, vel: [0, 0, 0], fire: 99, gun: 99, evade: 0, evadeCd: 99, side: 1, flashT: 0 });
}
function incoming() {
  const back = GFX.basis(player.yaw).f, p = V.mad(player.p, back, -900);
  hostile.push({ p, dir: V.norm(V.sub(player.p, p)), t: 0, decoyed: null, jammed: false });
  beepT = 0;
}
function updateTraining(dt) {
  if (lesson.i >= LESSONS.length) {
    lesson.wait += dt;
    if (lesson.wait > 3) openMap();
    return;
  }
  const L = LESSONS[lesson.i];
  lesson.t += dt;
  lesson.turned += Math.abs(wrap(player.yaw - lesson.yaw)); lesson.yaw = player.yaw;
  lesson.climbed += Math.abs(player.p[1] - lesson.y); lesson.y = player.p[1];
  if ((held.boost || keys.ShiftLeft || keys.ShiftRight)) lesson.boosted += dt;
  if (held.brake || keys.KeyB) lesson.braked += dt;
  player.hp = player.maxHp; player.flr = Math.max(player.flr, 3); player.msl = Math.max(player.msl, 2);
  if (L.enemy) {
    // keep one practice target somewhere reachable
    if (!lesson.spawned) { dummy(L.enemy); lesson.spawned = true; }
    else if (enemies.length && V.len(V.sub(enemies[0].p, player.p)) > 1200) { enemies = []; dummy(L.enemy); }
  }
  if (L.missile && !lesson.flared && !hostile.length && lesson.t > 1) incoming();
  if (lesson.t > 0.3 && L.done(lesson)) {
    say('GOOD', '#9f9', 1); tone(990, 0.15, 'square', 0.12);
    nextLesson();
    if (lesson.i >= LESSONS.length) {
      career.trained = true; saveCareer(); award('trained');
      say('TRAINING COMPLETE', '#ffd166', 3);
    }
  }
}
function drawLesson() {
  if (lesson.i >= LESSONS.length) return;
  const str = LESSONS[lesson.i].say, y = H * 0.3;
  box(12, y - 30, W - 24, 56);
  text(`LESSON ${lesson.i + 1} OF ${LESSONS.length}`, W / 2, y - 14, 11, '#ffd166');
  text(str, W / 2, y + 8, fit(str, 15, W - 44));
}

/* ---------- screens ---------- */
function openMap() { mode = 'campaign'; resetWorld(); paused = false; score = 0; setState('map'); GFX.cut(); }
function openScreen(s) { setState(s); }

function drawMap() {
  const n = MISSIONS.length, top = safeT + 78, bottom = H - safeB - 84, gap = (bottom - top) / (n - 1);
  const node = i => ({ x: W / 2 + (i % 2 ? 1 : -1) * W * 0.23, y: bottom - i * gap });
  g.fillStyle = 'rgba(6,14,34,.55)'; g.fillRect(0, 0, W, H);
  text('CAMPAIGN', W / 2, safeT + 26, 24, '#ffd166');
  g.strokeStyle = 'rgba(255,255,255,.35)'; g.lineWidth = 2; g.setLineDash([6, 7]);
  g.beginPath(); for (let i = 0; i < n; i++) { const p = node(i); i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y); } g.stroke(); g.setLineDash([]);
  const r = clamp(gap * 0.3, 15, 24);
  for (let i = 0; i < n; i++) {
    const p = node(i), open = unlocked(i), medal = career.medals[i] || 0, left = i % 2 === 0;
    g.fillStyle = open ? 'rgba(20,30,60,.95)' : 'rgba(30,30,40,.8)'; g.beginPath(); g.arc(p.x, p.y, r, 0, TAU); g.fill();
    g.strokeStyle = medal ? MEDAL_COLOR[medal] : open ? '#8ff' : '#555'; g.lineWidth = medal ? 5 : 3; g.stroke();
    text(open ? i + 1 : '🔒', p.x, p.y + 1, r * 0.8, open ? '#fff' : '#888');
    const tx = p.x + (left ? r + 10 : -r - 10), align = left ? 'left' : 'right';
    text(MISSIONS[i].name, tx, p.y - 7, 13, open ? '#fff' : '#889', align);
    text(medal ? MEDALS[medal] : open ? 'READY' : 'LOCKED', tx, p.y + 9, 10, medal ? MEDAL_COLOR[medal] : open ? '#8ff' : '#778', align);
    if (open) hits.push({ x: left ? p.x - r - 6 : p.x - 150, y: p.y - gap / 2, w: 156 + r, h: gap, act: () => {
      level = i + (career.veteran ? MISSIONS.length : 0); openHangar(); } });
  }
  if (clearedCount() >= n) uiButton(W - 108, safeT + 10, 96, 30, career.veteran ? 'VETERAN' : 'NORMAL',
    () => { career.veteran = !career.veteran; saveCareer(); }, career.veteran ? '#ff5d5d' : '#8ff', 13);
  const w = (W - 40) / 3, y = H - safeB - 56;
  uiButton(10, y, w, 46, 'TRAINING', startTraining, career.trained ? '#8ff' : '#ffd166', 14);
  uiButton(20 + w, y, w, 46, 'DAILY', () => openScreen('daily'), '#8ff', 14);
  uiButton(30 + w * 2, y, w, 46, 'AWARDS', () => openScreen('awards'), '#8ff', 14);
}
function drawDaily() {
  const plan = dailyPlan(), rec = todaysRecord(plan.key), m = MISSIONS[plan.mission], t = TWISTS[plan.twist], p = plan.pick;
  g.fillStyle = 'rgba(6,14,34,.62)'; g.fillRect(0, 0, W, H);
  const line = (str, y, size, color) => text(str, W / 2, y, fit(str, size), color);
  let y = H * 0.14;
  line('DAILY CHALLENGE', y, 26, '#ffd166'); line(plan.key, y += 30, 13, '#cdd');
  line(m.name, y += 48, 24); line(t.name, y += 38, 18, '#ff9b3d'); line(t.blurb, y += 24, 13, '#dde');
  line(`${JETS[p.jet].name} · ${MISSILES[p.msl].name}`, y += 42, 15); line(`${GUNS[p.gun].name} · ${MODULES[p.mod].name}`, y += 22, 15);
  line(rec.done ? `Done today. Best ${rec.best.toLocaleString()}` : 'Not completed yet', y += 42, 14, rec.done ? '#9f9' : '#cdd');
  line(`Streak: ${streakNow()} day${streakNow() === 1 ? '' : 's'}`, y += 22, 14, '#8ff');
  uiButton(24, H - safeB - 118, W - 48, 48, 'FLY', () => startDaily(plan), '#ffd166', 22);
  uiButton(24, H - safeB - 60, W - 48, 42, 'BACK', () => openScreen('map'), '#8ff', 16);
}
function drawAwards() {
  g.fillStyle = 'rgba(6,14,34,.7)'; g.fillRect(0, 0, W, H);
  text('AWARDS', W / 2, safeT + 28, 24, '#ffd166');
  text(`${awardCount()} of ${AWARDS.length}`, W / 2, safeT + 52, 13, '#cdd');
  const top = safeT + 70, rowH = Math.min(52, (H - safeB - 64 - top) / AWARDS.length);
  AWARDS.forEach(([id, name, how], i) => {
    const y = top + i * rowH, got = !!career.awards[id];
    box(14, y, W - 28, rowH - 5, got ? 'rgba(60,50,10,.6)' : 'rgba(10,8,30,.55)');
    text(got ? '★' : '☆', 34, y + rowH / 2 - 2, 20, got ? '#ffd166' : '#778');
    text(name, 56, y + rowH * 0.3, 13, got ? '#fff' : '#aab', 'left');
    text(how, 56, y + rowH * 0.66, 11, '#cdd', 'left', 600);
  });
  uiButton(24, H - safeB - 54, W - 48, 42, 'BACK', () => openScreen('map'), '#8ff', 16);
}
