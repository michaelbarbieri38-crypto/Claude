# Cinderline (working title)

A browser real-time strategy game against AI. TypeScript + Three.js.

```sh
npm install
npm run dev     # play at the address it prints
npm test        # simulation tests
npm run smoke   # builds the game and plays it in a headless browser (needs Playwright)
```

## Status

**Milestone 1, map and movement: done.** No enemies, combat or fog yet.

Next: 2 combat and cover AI, 3 destruction, 4 economy and supply, 5 air units,
6 factions and AI opponent, 7 balance and polish.

## Controls

| Action | Input |
| --- | --- |
| Select | Click or drag a box; Shift adds; double-click selects all of a type |
| Move | Right-click the ground or minimap |
| Stop | X |
| Pan | WASD, arrows, screen edge, middle-drag |
| Zoom / rotate | Wheel / Q and E |
| Find selection | F |
| Control groups | Ctrl or Alt + 1–9 to set, 1–9 to recall |
| Pause / speed | Space / − and = |

On phones and tablets:

| Action | Touch |
| --- | --- |
| Select | Tap a squad; double-tap for all of a type; **Box** then drag for several |
| Move | Tap the ground with squads selected |
| Pan / zoom | Drag / pinch |
| Rotate, stop, pause, speed | Buttons along the bottom |

## Editing the game

| File | Holds |
| --- | --- |
| `data/units.json` | Unit stats (placeholders until the factions arrive) |
| `data/terrain.json` | Movement cost and colour per terrain; `null` means impassable |
| `data/maps/crossing.json` | Map layout and starting units |

Files are checked on load, so a misspelled stat fails with an error instead of
being ignored. `src/sim` is the game itself and never touches rendering;
`src/render` and `src/ui` only read from it.
