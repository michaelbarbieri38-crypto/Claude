// A guided practice fight. Each step waits until the player has actually done it.
(function (DG) {
  'use strict';

  function createTutorial(faction) {
    const enemy = faction === 'cantons' ? 'compact' : 'cantons';
    const game = DG.createGame({ seed: 7, theme: 'village', factions: [faction, enemy], empty: true, recordEvents: true });
    const flag = game.points[3];
    const line = DG.FACTIONS[faction].units[0];
    const mine = [-3, 3].map((dx) => {
      const s = DG.spawnSquad(game, 0, line, flag.x - 3 + dx, flag.y + 12);
      // Tougher than usual, so that a first attempt survives its mistakes.
      for (const m of s.men) { m.hp *= 1.6; m.maxHp = m.hp; }
      return s;
    });
    game.teams[0].req = 700;
    let foe = null;
    let start = null;

    const steps = [
      { text: 'Tap one of your squads, or its card at the bottom.', done: (app) => app.view.selected.size > 0 },
      {
        text: 'Now tap the ground a little way north. Your soldiers will walk there and find cover by themselves.',
        enter: () => { start = mine.map((s) => ({ x: s.x, y: s.y })); },
        done: () => mine.some((s, i) => Math.hypot(s.x - start[i].x, s.y - start[i].y) > 3 && !s.moving),
      },
      {
        text: 'Buildings are strong cover. With a squad selected, tap a house to move inside.',
        done: () => mine.some((s) => s.building >= 0),
      },
      {
        text: 'An enemy band is holding the mill flag. Select your squads (try “All troops”) and tap near the flag. Drive them off.',
        enter: () => {
          const other = DG.FACTIONS[enemy].units[0];
          foe = DG.spawnSquad(game, 1, other, flag.x, flag.y - 1);
          for (const m of foe.men.splice(4)) m.alive = false;
        },
        done: () => !DG.aliveMen(foe) || foe.broken,
      },
      { text: 'Keep your soldiers inside the circle until the flag turns your colour.', done: () => flag.owner === 0 },
      {
        text: 'Flags earn supply. Tap “+ Recruit” and call up another squad.',
        done: () => game.teams[0].queue.length > 0 || game.teams[0].stats.recruited > 0,
      },
      { text: 'That is the job. In a real battle, hold more flags than the enemy until their morale runs out.', last: true, done: () => false },
    ];

    const T = {
      game, step: 0, steps,
      start() { if (steps[0].enter) steps[0].enter(); },
      // Returns true when the player has just moved on to a new step.
      update(app) {
        // Nobody can lose the practice fight.
        for (const t of game.teams) t.tickets = DG.RULES.tickets;
        if (game.time > 600) game.time = 600;
        const current = steps[T.step];
        if (!current || !current.done(app)) return false;
        T.advance();
        return true;
      },
      advance() {
        if (T.step >= steps.length - 1) return;
        T.step++;
        if (steps[T.step].enter) steps[T.step].enter();
      },
    };
    return T;
  }

  DG.createTutorial = createTutorial;
})(typeof globalThis.DG === 'object' ? globalThis.DG : (globalThis.DG = {}));
