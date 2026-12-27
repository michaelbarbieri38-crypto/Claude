// Sound effects synthesised with WebAudio, so the game ships no audio files.
(function (DG) {
  'use strict';

  function createAudio() {
    let ctx = null, master = null, noise = null;
    const last = {};
    const A = { muted: false };

    // Browsers only allow audio after a touch.
    A.unlock = function () {
      if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      ctx = new AC();
      master = ctx.createGain(); master.gain.value = 0.55; master.connect(ctx.destination);
      noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
      const d = noise.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    };

    function burst(freq, q, dur, vol, type, sweep) {
      const t = ctx.currentTime;
      const src = ctx.createBufferSource(); src.buffer = noise;
      const f = ctx.createBiquadFilter(); f.type = type || 'bandpass'; f.frequency.setValueAtTime(freq, t); f.Q.value = q;
      if (sweep) f.frequency.exponentialRampToValueAtTime(sweep, t + dur);
      const g = ctx.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
      src.connect(f); f.connect(g); g.connect(master);
      src.start(t, Math.random() * 0.5, dur + 0.05);
    }
    function tone(f0, f1, dur, vol, type) {
      const t = ctx.currentTime;
      const o = ctx.createOscillator(); o.type = type || 'sine';
      o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur);
      const g = ctx.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
      o.connect(g); g.connect(master); o.start(t); o.stop(t + dur + 0.02);
    }

    const SOUNDS = {
      rifle: (v) => burst(1500, 0.8, 0.09, 0.45 * v),
      smg: (v) => burst(2200, 1, 0.05, 0.3 * v),
      mg: (v) => burst(1100, 1, 0.07, 0.4 * v),
      hmg: (v) => { burst(700, 1.1, 0.09, 0.55 * v); tone(160, 60, 0.07, 0.15 * v); },
      sniper: (v) => { burst(2600, 0.6, 0.22, 0.55 * v); tone(220, 70, 0.14, 0.2 * v); },
      shotgun: (v) => burst(600, 0.5, 0.18, 0.6 * v),
      cannon: (v) => { burst(500, 0.8, 0.13, 0.5 * v); tone(130, 45, 0.12, 0.3 * v); },
      boom: (v) => { burst(900, 0.3, 0.7, 0.8 * v, 'lowpass', 80); tone(90, 30, 0.45, 0.55 * v); },
      rocket: (v) => burst(500, 2, 0.5, 0.4 * v, 'bandpass', 2400),
      mortar: (v) => { tone(200, 60, 0.16, 0.45 * v); burst(400, 1, 0.1, 0.3 * v); },
      thump: (v) => tone(180, 70, 0.1, 0.35 * v),
      fire: (v) => burst(700, 0.4, 0.3, 0.3 * v, 'lowpass'),
      click: (v) => tone(900, 700, 0.05, 0.14 * v, 'triangle'),
      order: (v) => { tone(520, 620, 0.07, 0.12 * v, 'triangle'); },
      deploy: (v) => { tone(392, 392, 0.1, 0.14 * v, 'square'); setTimeout(() => ctx && tone(523, 523, 0.14, 0.14 * v, 'square'), 110); },
      alert: (v) => { tone(660, 440, 0.25, 0.16 * v, 'sawtooth'); },
      point: (v) => { tone(523, 784, 0.25, 0.18 * v, 'triangle'); },
    };

    A.play = function (name, vol) {
      if (!ctx || A.muted || ctx.state !== 'running') return;
      const v = vol === undefined ? 1 : vol;
      if (v < 0.04 || !SOUNDS[name]) return;
      const now = performance.now();
      const gap = name === 'boom' ? 60 : 45;
      if (now - (last[name] || 0) < gap) return;
      last[name] = now;
      SOUNDS[name](v);
    };
    return A;
  }

  DG.createAudio = createAudio;
})(typeof globalThis.DG === 'object' ? globalThis.DG : (globalThis.DG = {}));
