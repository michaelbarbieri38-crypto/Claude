// Every sound is synthesized with WebAudio. Nothing is loaded.
(function (root) {
  const CD = (root.CD = root.CD || {});
  let ctx = null, master = null, sfxBus = null, musicBus = null, timer = null;
  const prefs = { sfx: true, music: true };

  function ensure() {
    if (ctx) { if (ctx.state === 'suspended') ctx.resume().catch(() => {}); return true; }
    const AC = root.AudioContext || root.webkitAudioContext;
    if (!AC) return false;
    try { ctx = new AC(); } catch (e) { return false; }
    master = ctx.createDynamicsCompressor();
    master.connect(ctx.destination);
    sfxBus = ctx.createGain(); sfxBus.gain.value = 0.5; sfxBus.connect(master);
    musicBus = ctx.createGain(); musicBus.gain.value = 0.13; musicBus.connect(master);
    return true;
  }

  function tone(freq, when, dur, opts) {
    opts = opts || {};
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = opts.type || 'sine';
    o.frequency.setValueAtTime(freq, when);
    if (opts.slide) o.frequency.exponentialRampToValueAtTime(opts.slide, when + dur);
    g.gain.setValueAtTime(0.0001, when);
    g.gain.exponentialRampToValueAtTime(opts.vol || 0.3, when + (opts.attack || 0.008));
    g.gain.exponentialRampToValueAtTime(0.0001, when + dur);
    o.connect(g); g.connect(opts.bus || sfxBus);
    o.start(when); o.stop(when + dur + 0.05);
  }

  const SOUNDS = {
    tap: t => tone(520, t, 0.05, { type: 'triangle', vol: 0.14 }),
    step: t => tone(760, t, 0.035, { type: 'square', vol: 0.05 }),
    bell: t => {
      // A struck brass bell: a few detuned partials, twice.
      for (const hit of [0, 0.26]) {
        [[660, 0.34], [1327, 0.18], [1760, 0.1], [2640, 0.07], [3520, 0.04]].forEach(([f, v], i) =>
          tone(f * (1 + i * 0.002), t + hit, 1.5 - i * 0.22, { vol: v }));
      }
    },
    coin: t => { tone(988, t, 0.09, { type: 'square', vol: 0.09 }); tone(1319, t + 0.07, 0.3, { type: 'square', vol: 0.08 }); },
    up: t => [523, 659, 784].forEach((f, i) => tone(f, t + i * 0.07, 0.22, { type: 'triangle', vol: 0.2 })),
    down: t => [392, 330, 262].forEach((f, i) => tone(f, t + i * 0.09, 0.26, { type: 'triangle', vol: 0.2 })),
    news: t => { tone(1200, t, 0.03, { type: 'square', vol: 0.06 }); tone(900, t + 0.05, 0.03, { type: 'square', vol: 0.06 }); },
    star: t => { tone(1047, t, 0.5, { vol: 0.25 }); tone(1568, t + 0.05, 0.6, { vol: 0.16 }); },
    fanfare: t => [523, 659, 784, 1047, 784, 1047].forEach((f, i) => tone(f, t + i * 0.12, 0.35, { type: 'triangle', vol: 0.24 })),
    no: t => tone(180, t, 0.18, { type: 'sawtooth', vol: 0.09, slide: 120 }),
    thunder: t => { tone(90, t, 1.1, { type: 'sawtooth', vol: 0.2, slide: 35 }); tone(61, t + 0.1, 1.3, { type: 'square', vol: 0.12, slide: 30 }); }
  };

  function play(name) {
    if (!prefs.sfx || !ensure()) return;
    SOUNDS[name](ctx.currentTime + 0.01);
  }

  // A slow harbor-office waltz, made up as it goes from four chords.
  const CHORDS = [[196.0, 246.9, 293.7], [164.8, 196.0, 246.9], [130.8, 164.8, 196.0], [146.8, 185.0, 220.0]];
  const SCALE = [392, 440, 493.9, 587.3, 659.3, 784, 880];
  let bar = 0, nextAt = 0, note = 3;
  function schedule() {
    if (!ctx || ctx.state !== 'running') return;
    const beat = 0.52;
    if (nextAt < ctx.currentTime) nextAt = ctx.currentTime + 0.1;
    while (nextAt < ctx.currentTime + 1.2) {
      const ch = CHORDS[Math.floor(bar / 2) % CHORDS.length];
      tone(ch[0] / 2, nextAt, beat * 1.4, { type: 'triangle', vol: 0.5, bus: musicBus, attack: 0.02 });
      for (const b of [1, 2]) for (const f of ch) tone(f, nextAt + beat * b, beat * 0.7, { vol: 0.13, bus: musicBus, attack: 0.03 });
      for (const b of [0, 1.5, 2]) {
        if (Math.random() < 0.55) {
          note = Math.max(0, Math.min(SCALE.length - 1, note + Math.floor(Math.random() * 5) - 2));
          tone(SCALE[note], nextAt + beat * b, beat * 1.6, { type: 'sine', vol: 0.28, bus: musicBus, attack: 0.04 });
        }
      }
      nextAt += beat * 3;
      bar++;
    }
  }

  function music(on) {
    if (timer) { clearInterval(timer); timer = null; }
    if (on && prefs.music && ensure()) timer = setInterval(schedule, 300);
  }

  function set(k, v) {
    prefs[k] = !!v;
    if (k === 'music') music(prefs.music);
  }

  // Browsers only allow audio after a touch.
  function unlock() {
    if (!(prefs.sfx || prefs.music)) return;
    if (ensure() && prefs.music && !timer) music(true);
  }
  if (typeof document !== 'undefined') {
    document.addEventListener('pointerdown', unlock, { passive: true });
    document.addEventListener('visibilitychange', () => {
      if (!ctx) return;
      if (document.hidden) ctx.suspend().catch(() => {});
      else ctx.resume().catch(() => {});
    });
  }

  CD.audio = { play, set, prefs, unlock };
})(typeof window !== 'undefined' ? window : globalThis);
