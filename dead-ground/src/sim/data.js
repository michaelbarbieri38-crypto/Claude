// All weapon, unit and faction numbers live here. Balance changes belong in this file.
// Distances are in tiles (one tile is about 2 metres), times in seconds.
(function (DG) {
  'use strict';

  // acc: hit chance in the open at close range. rof: shots per second.
  // supp: suppression added by each shot (hit or miss). ap: damage to armour.
  // blast: explosion radius (0 = aimed bullet). setup: seconds still before firing.
  // crew: a squad mate takes the weapon over if its user falls.
  const WEAPONS = {
    rifle:    { name: 'Rifle',        range: 11,  dmg: 42,  rof: 0.55, acc: 0.34, supp: 5,  ap: 0, snd: 'rifle' },
    carbine:  { name: 'Carbine',      range: 8.5, dmg: 36,  rof: 0.7,  acc: 0.33, supp: 4,  ap: 0, snd: 'rifle' },
    oldrifle: { name: 'Bolt rifle',   range: 9.5, dmg: 48,  rof: 0.36, acc: 0.28, supp: 4,  ap: 0, snd: 'rifle' },
    smg:      { name: 'SMG',          range: 6,   dmg: 22,  rof: 2.2,  acc: 0.26, supp: 4,  ap: 0, snd: 'smg' },
    shotgun:  { name: 'Shotgun',      range: 4.5, dmg: 70,  rof: 0.7,  acc: 0.55, supp: 10, ap: 0, snd: 'shotgun' },
    lmg:      { name: 'Light MG', crew: true,     range: 11,  dmg: 30,  rof: 2.0,  acc: 0.15, supp: 8,  ap: 0, snd: 'mg' },
    hmg:      { name: 'Heavy MG', crew: true,     range: 14,  dmg: 34,  rof: 4.0,  acc: 0.15, supp: 12,  ap: 0.6, snd: 'hmg', setup: 2.0, arc: 1.3 },
    marksman: { name: 'Marksman rifle', crew: true, range: 17, dmg: 105, rof: 0.36, acc: 0.74, supp: 24, ap: 0, snd: 'sniper', setup: 1.0 },
    hunting:  { name: 'Hunting rifle', crew: true,  range: 15, dmg: 100, rof: 0.3, acc: 0.64, supp: 20, ap: 0, snd: 'sniper', setup: 1.0 },
    autocannon: { name: 'Autocannon', range: 12,  dmg: 45,  rof: 1.6,  acc: 0.30, supp: 14, ap: 14, snd: 'cannon' },
    tankgun:  { name: 'Tank gun',     range: 13,  dmg: 120, rof: 0.16, acc: 0.6,  supp: 40, ap: 170, blast: 1.7, snd: 'boom', speed: 40 },
    coax:     { name: 'Coax MG',      range: 10,  dmg: 28,  rof: 2.4,  acc: 0.15, supp: 7,  ap: 0, snd: 'mg' },
    pintle:   { name: 'Pintle HMG',   range: 11,  dmg: 34,  rof: 2.4,  acc: 0.13, supp: 9,  ap: 3, snd: 'hmg' },
    // Anti-armour. "atOnly" weapons fire at vehicles, and at buildings full of enemies.
    atgm:     { name: 'Guided missile', crew: true, range: 15, minRange: 4, dmg: 130, rof: 0.11, acc: 0.88, supp: 30, ap: 210, blast: 1.2, snd: 'rocket', speed: 16, atOnly: true, setup: 1.5 },
    rpg:      { name: 'RPG', crew: true,          range: 8.5, dmg: 110, rof: 0.16, acc: 0.58, supp: 30, ap: 120, blast: 1.3, snd: 'rocket', speed: 18, atOnly: true },
    atlauncher: { name: 'Recoilless gun', crew: true, range: 11, dmg: 120, rof: 0.15, acc: 0.68, supp: 30, ap: 150, blast: 1.4, snd: 'rocket', speed: 24, atOnly: true, setup: 1.0 },
    // Explosives
    grenade:  { name: 'Grenade',      range: 4.5, dmg: 90,  rof: 0.09, acc: 0.8,  supp: 35, ap: 10, blast: 1.6, snd: 'boom', speed: 8, limited: 3, lob: true },
    molotov:  { name: 'Molotov',      range: 4,   dmg: 30,  rof: 0.1,  acc: 0.8,  supp: 45, ap: 45, blast: 1.6, snd: 'fire', speed: 7, limited: 2, lob: true, fire: 6 },
    ugl:      { name: 'Grenade launcher', crew: true, range: 9, minRange: 2, dmg: 70, rof: 0.12, acc: 0.6, supp: 28, ap: 8, blast: 1.4, snd: 'thump', speed: 12, lob: true },
    mortar:   { name: 'Mortar', crew: true,       range: 24, minRange: 6, dmg: 80, rof: 0.14, acc: 0.5, supp: 45, ap: 15, blast: 2.1, snd: 'mortar', speed: 9, indirect: true, setup: 3.0, lob: true, crater: true },
    fieldgun: { name: 'Field howitzer', crew: true, range: 30, minRange: 9, dmg: 130, rof: 0.085, acc: 0.45, supp: 60, ap: 60, blast: 2.7, snd: 'boom', speed: 13, indirect: true, setup: 5.0, lob: true, crater: true },
    flamer:   { name: 'Flamethrower', crew: true, range: 5,   dmg: 17,  rof: 3.0,  acc: 0.85, supp: 14, ap: 2, snd: 'fire', flame: true },
  };

  // cost: requisition to recruit. pop: command slots. speed: tiles per second.
  // sight: spotting range. morale: resistance (higher breaks later).
  const UNITS = {
    // ---------------- The Compact: professional, accurate, combined arms ----------------
    c_rifles: {
      faction: 'compact', name: 'Rifle Section', cost: 260, pop: 4, time: 8, speed: 2.0, sight: 13, morale: 1.15, hp: 105,
      men: ['rifle', 'rifle', 'rifle', 'rifle', 'lmg', 'ugl+carbine'], abilities: ['smoke'],
      role: 'line', desc: 'Accurate all-rounders with a light machine gun and grenade launcher. Can pop smoke.',
    },
    c_marksman: {
      faction: 'compact', name: 'Marksman Team', cost: 220, pop: 3, time: 10, speed: 2.0, sight: 18, morale: 1.0, hp: 90,
      men: ['marksman', 'marksman'], stealth: 0.55, role: 'sniper',
      desc: 'Long-range precision. Very hard to spot while still.',
    },
    c_gpmg: {
      faction: 'compact', name: 'Machine Gun Team', cost: 250, pop: 4, time: 10, speed: 1.55, sight: 14, morale: 1.1, hp: 100,
      men: ['hmg', 'rifle', 'rifle', 'carbine'], role: 'mg',
      desc: 'Sets up, then pins whatever it can see. Weak on the move and from the flank.',
    },
    c_javelin: {
      faction: 'compact', name: 'Javelin Team', cost: 320, pop: 4, time: 12, speed: 1.7, sight: 15, morale: 1.0, hp: 95,
      men: ['atgm', 'carbine', 'rifle'], role: 'at',
      desc: 'Guided missile that kills armour from very far away.',
    },
    c_engineers: {
      faction: 'compact', name: 'Field Engineers', cost: 170, pop: 3, time: 8, speed: 2.0, sight: 12, morale: 1.0, hp: 100,
      men: ['carbine', 'carbine', 'carbine', 'carbine'], builds: ['sandbags', 'trench', 'fob'], role: 'engineer',
      desc: 'Builds sandbags, trenches and Forward Posts.',
    },
    c_medics: {
      faction: 'compact', name: 'Medic Team', cost: 160, pop: 2, time: 8, speed: 2.2, sight: 11, morale: 1.0, hp: 100,
      men: ['carbine', 'carbine'], medic: true, role: 'medic',
      desc: 'Heals nearby soldiers and gets the fallen back on their feet.',
    },
    c_mortar: {
      faction: 'compact', name: 'Mortar Team', cost: 340, pop: 4, time: 14, speed: 1.5, sight: 11, morale: 0.95, hp: 95,
      men: ['mortar', 'carbine', 'carbine'], role: 'arty',
      desc: 'Lobs shells over walls onto anything your side can see.',
    },
    c_warden: {
      faction: 'compact', name: 'Warden IFV', cost: 580, pop: 6, time: 18, speed: 2.4, sight: 14, morale: 1, hp: 520,
      vehicle: { armor: 1, radius: 0.8 }, men: ['autocannon'], extra: ['coax'], role: 'vehicle',
      desc: 'Fast armoured carrier with a 30mm autocannon.',
    },

    // ---------------- The Free Cantons: numbers, ambush, tunnels ----------------
    f_militia: {
      faction: 'cantons', name: 'Militia Band', cost: 170, pop: 4, time: 5, speed: 2.15, sight: 11, morale: 0.85, hp: 95,
      men: ['oldrifle', 'oldrifle', 'oldrifle', 'oldrifle', 'oldrifle', 'carbine', 'carbine', 'smg', 'molotov+carbine'],
      role: 'line', desc: 'Nine volunteers for the price of a section. Break sooner, but there are always more.',
    },
    f_ambushers: {
      faction: 'cantons', name: 'Ambushers', cost: 200, pop: 4, time: 8, speed: 2.45, sight: 12, morale: 1.0, hp: 110,
      men: ['smg', 'smg', 'shotgun', 'shotgun', 'smg+grenade'], stealth: 0.62, ambush: 1.8, abilities: ['rush'], role: 'assault',
      desc: 'Invisible while still in cover. Their opening volley is devastating.',
    },
    f_hunters: {
      faction: 'cantons', name: 'Hunter Pair', cost: 190, pop: 3, time: 9, speed: 2.3, sight: 17, morale: 0.95, hp: 90,
      men: ['hunting', 'hunting'], stealth: 0.65, role: 'sniper',
      desc: 'Two deer hunters who know how to stay unseen.',
    },
    f_dshk: {
      faction: 'cantons', name: 'Heavy MG Nest', cost: 220, pop: 4, time: 10, speed: 1.5, sight: 13, morale: 0.9, hp: 100,
      men: ['hmg', 'oldrifle', 'oldrifle', 'oldrifle'], role: 'mg',
      desc: 'An old heavy machine gun that still pins anything it sees.',
    },
    f_rpg: {
      faction: 'cantons', name: 'RPG Cell', cost: 230, pop: 3, time: 9, speed: 2.2, sight: 12, morale: 0.95, hp: 95,
      men: ['rpg', 'rpg', 'carbine'], stealth: 0.75, role: 'at',
      desc: 'Cheap rocket teams. Get close, fire, vanish.',
    },
    f_sappers: {
      faction: 'cantons', name: 'Tunnel Sappers', cost: 170, pop: 3, time: 8, speed: 2.1, sight: 12, morale: 1.0, hp: 100,
      men: ['carbine', 'carbine', 'carbine', 'smg'], builds: ['mine', 'trench', 'tunnel'], role: 'engineer',
      desc: 'Lays mines, digs trenches and opens tunnel mouths where reinforcements appear.',
    },
    f_technical: {
      faction: 'cantons', name: 'Technical', cost: 290, pop: 4, time: 10, speed: 3.6, sight: 13, morale: 1, hp: 210,
      vehicle: { armor: 0.25, radius: 0.65 }, men: ['pintle'], extra: [], role: 'vehicle',
      desc: 'Pickup with a heavy gun. Very fast, very fragile.',
    },

    // ---------------- The Directorate: armoured assault and heavy fire ----------------
    d_shock: {
      faction: 'directorate', name: 'Shock Troopers', cost: 320, pop: 5, time: 10, speed: 1.85, sight: 11, morale: 1.2, hp: 135,
      men: ['smg', 'smg', 'smg', 'shotgun', 'carbine+grenade', 'carbine+grenade', 'lmg'], abilities: ['rush'], role: 'assault',
      desc: 'Body armour, submachine guns and grenades. Built to take the trench.',
    },
    d_line: {
      faction: 'directorate', name: 'Guard Riflemen', cost: 240, pop: 4, time: 8, speed: 1.9, sight: 12, morale: 1.05, hp: 115,
      men: ['rifle', 'rifle', 'rifle', 'rifle', 'rifle', 'rifle', 'lmg'], role: 'line',
      desc: 'Seven solid riflemen. Slower to shoot straight than the Compact, harder to kill.',
    },
    d_flamer: {
      faction: 'directorate', name: 'Flame Squad', cost: 260, pop: 4, time: 10, speed: 1.9, sight: 10, morale: 1.15, hp: 140,
      men: ['flamer', 'flamer', 'smg', 'smg'], role: 'assault',
      desc: 'Burns out trenches and buildings. Cover means nothing to fire.',
    },
    d_mg: {
      faction: 'directorate', name: 'Heavy Weapons Team', cost: 290, pop: 4, time: 11, speed: 1.35, sight: 13, morale: 1.15, hp: 120,
      men: ['hmg', 'hmg', 'carbine'], role: 'mg',
      desc: 'Two heavy machine guns. Nothing moves in front of them.',
    },
    d_gunners: {
      faction: 'directorate', name: 'Recoilless Gun Crew', cost: 290, pop: 4, time: 11, speed: 1.5, sight: 13, morale: 1.05, hp: 115,
      men: ['atlauncher', 'carbine', 'carbine'], role: 'at',
      desc: 'Hard-hitting anti-armour gun on a tripod.',
    },
    d_pioneers: {
      faction: 'directorate', name: 'Pioneers', cost: 190, pop: 3, time: 8, speed: 1.85, sight: 11, morale: 1.1, hp: 120,
      men: ['carbine', 'carbine', 'carbine', 'shotgun'], builds: ['bunker', 'trench', 'fob'], role: 'engineer',
      desc: 'Pours concrete bunkers, digs trenches and raises Forward Posts.',
    },
    d_officer: {
      faction: 'directorate', name: 'Commissar', cost: 140, pop: 2, time: 8, speed: 1.9, sight: 13, morale: 1.6, hp: 130,
      men: ['smg', 'smg', 'carbine'], aura: 7, role: 'officer',
      desc: 'Nearby squads refuse to break and shake off suppression quickly.',
    },
    d_howitzer: {
      faction: 'directorate', name: 'Field Howitzer', cost: 360, pop: 5, time: 16, speed: 0.9, sight: 10, morale: 1.0, hp: 115,
      men: ['fieldgun', 'carbine', 'carbine', 'carbine'], role: 'arty',
      desc: 'Flattens whole buildings from across the map. Very slow to move.',
    },
    d_mauler: {
      faction: 'directorate', name: 'Mauler Tank', cost: 850, pop: 9, time: 25, speed: 1.6, sight: 12, morale: 1, hp: 850,
      vehicle: { armor: 1, radius: 1.0 }, men: ['tankgun'], extra: ['coax'], role: 'vehicle',
      desc: 'Heavy tank. Without anti-armour weapons you cannot stop it.',
    },
  };

  const FACTIONS = {
    compact: {
      id: 'compact', name: 'The Compact', short: 'Compact',
      color: '#4f9df7', dark: '#1d4b85', helmet: '#c4d8f2',
      tagline: 'Small, professional, precise.',
      blurb: 'Highly trained sections that shoot straight and hold together. Smoke, medics and guided missiles. Expensive to replace.',
      units: ['c_rifles', 'c_engineers', 'c_gpmg', 'c_marksman', 'c_medics', 'c_javelin', 'c_mortar', 'c_warden'],
      start: ['c_rifles', 'c_rifles', 'c_engineers'],
      reviveChance: 0.4,
      support: { id: 'airstrike', name: 'Air Strike', cost: 260, cooldown: 90, delay: 4, desc: 'A jet drops a tight line of bombs. Devastating against anything that stays put.' },
    },
    cantons: {
      id: 'cantons', name: 'Free Cantons', short: 'Cantons',
      color: '#e9a23b', dark: '#80531a', helmet: '#6f7f3a',
      tagline: 'Many, hidden, everywhere.',
      blurb: 'Cheap bands of volunteers, invisible ambushers, mines and tunnels. Lose the firefight, win the war.',
      units: ['f_militia', 'f_ambushers', 'f_sappers', 'f_dshk', 'f_hunters', 'f_rpg', 'f_technical'],
      start: ['f_militia', 'f_militia', 'f_ambushers', 'f_sappers'],
      reviveChance: 0.25,
      support: { id: 'uprising', name: 'Uprising', cost: 200, cooldown: 110, delay: 3, desc: 'A militia band rises from hiding at the spot you choose.' },
    },
    directorate: {
      id: 'directorate', name: 'The Directorate', short: 'Directorate',
      color: '#e2524a', dark: '#7c201c', helmet: '#4a4440',
      tagline: 'Armour, fire and iron discipline.',
      blurb: 'Armoured shock troops, flamethrowers, heavy guns and a tank that ignores rifles. Slow and dear, but hard to stop.',
      units: ['d_line', 'd_shock', 'd_pioneers', 'd_mg', 'd_flamer', 'd_officer', 'd_gunners', 'd_howitzer', 'd_mauler'],
      start: ['d_line', 'd_line', 'd_pioneers'],
      reviveChance: 0.25,
      support: { id: 'barrage', name: 'Rocket Barrage', cost: 260, cooldown: 100, delay: 5, desc: 'A salvo of rockets saturates a wide area.' },
    },
  };

  const STRUCTURES = {
    sandbags: { name: 'Sandbags', cost: 30, time: 6, desc: 'A short wall of cover.' },
    trench:   { name: 'Trench', cost: 50, time: 10, desc: 'The best cover there is, short of concrete.' },
    bunker:   { name: 'Bunker', cost: 160, time: 18, desc: 'Concrete strongpoint your soldiers can garrison.' },
    mine:     { name: 'Mines', cost: 60, time: 5, desc: 'A hidden cluster of three mines.' },
    fob:      { name: 'Forward Post', cost: 220, time: 16, desc: 'Deploy and reinforce squads here. Resupplies ammunition.' },
    tunnel:   { name: 'Tunnel Mouth', cost: 160, time: 12, desc: 'Hidden entrance where squads deploy and reinforce.' },
  };

  const RULES = {
    dt: 0.1,
    startRequisition: 600,
    baseIncome: 6,
    pointIncome: 1.6,
    popCap: 36,
    fobPopBonus: 6,
    maxFobs: 2,
    tickets: 650,
    ticketDrain: 0.4,         // per second per flag of difference
    ticketDrainCap: 3,
    ticketPerDeath: 0.6,
    captureTime: 9,
    captureRadius: 4.5,
    timeLimit: 1200,
    reinforceRadius: 7,
  };

  const DIFFICULTY = {
    easy:   { name: 'Recruit', income: 0.75, think: 5.0, micro: false, support: false },
    normal: { name: 'Regular', income: 1.0,  think: 2.0, micro: true,  support: true },
    hard:   { name: 'Veteran', income: 1.25, think: 1.0, micro: true,  support: true },
  };

  DG.WEAPONS = WEAPONS;
  DG.UNITS = UNITS;
  DG.FACTIONS = FACTIONS;
  DG.STRUCTURES = STRUCTURES;
  DG.RULES = RULES;
  DG.DIFFICULTY = DIFFICULTY;
})(typeof globalThis.DG === 'object' ? globalThis.DG : (globalThis.DG = {}));
