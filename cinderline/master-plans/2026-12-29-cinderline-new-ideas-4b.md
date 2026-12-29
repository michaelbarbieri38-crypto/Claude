# Master Plan: Cinderline milestone 4b, the agreed ideas

Confirmed by your instruction "can you do all of 4b?" before you went to sleep. No design questions were asked, so every choice below that the ideas doc does not settle is a default for you to change. Effort medium, tier M per step.

## Objective
Everything marked 4b under Agreed in the ideas doc is playable by mouse and touch, in three steps that each pass the tests and smoke test, are pushed to `claude/futuristic-rts-game-hw99nq` and replace the page at the play link.

## References
- R1 ideas doc (https://claude.ai/artifact/UHshFkYTTCzSmbDFtfvmpN, revision 25): the eight 4b ideas and their wording.
- R2 design doc (https://claude.ai/artifact/5NxPKpUduMUv6iSL2tFC76): soldiers build up suppression; numbers live in checked JSON; smoke blocks sight; fixed ticks and seeded randomness.
- R3 `master-plans/2026-12-29-cinderline-economy-supply.md`: the enemy does not buy or build; limits N1 (step time) and N2 (≤160 draw calls).

## Context
4a is built (`17b512f`): 98 tests and the smoke test pass, and you played it on your phone. Suppression lives in `src/sim/combat.ts` (`SUPPRESSED` 0.45, `PINNED` 0.85); pinned soldiers already stay put (`src/sim/world.ts` `advance`). The eight-button touch bar is full, so new orders need their own row. All paths are under `cinderline/`.

## Requirements
Numbers go in a new checked `data/tactics.json` and are first guesses.

### 4b-1 Under fire
- F1 **Stronger suppression.** A soldier who reaches `PINNED` stays pinned until suppression falls under 0.55. While pinned: no advancing, half accuracy, 1.5× slower fire.
- F2 **Morale**, per infantry squad, 1 to 0. A casualty costs 1.2 ÷ squad size. Fire from two sides more than 100° apart drains 0.15/s; being pinned drains 0.03/s. It recovers 0.05/s once nobody has been shot at for 4 s, three times as fast within 8 tiles of the HQ. Under 0.5 the squad is **shaken** (accuracy ×0.75). At 0.25 it **breaks**: it cannot shoot or take orders and runs from the threat, until morale is back to 0.6.
- F3 **Fall back** (R). A squad under fire or pinned throws smoke, shakes off the pin and runs to cover 6–12 tiles further from the threat. Once every 30 s.
- F4 **Smoke** blocks sight and fire for 12 s in a radius of 3.

### 4b-2 Position and firepower
- F5 **High ground.** Each level a shooter stands above the target adds 1.5 tiles of range (at most 3) and 10% accuracy.
- F6 **Overwatch** (V). The squad holds still and holds fire. It opens up, with ×1.5 accuracy and double suppression for 3 s, when an enemy moving in its sight comes into range, any enemy closes to half range, or it is fired on. Another order cancels it.
- F7 **Strikes** (M mortar, N artillery) from off the map, on a spot within sight of one of your units. Mortar: 80 alloy, 40 ammo, lands after 4 s, 6 light bombs, again after 30 s. Artillery: 200 alloy, 120 ammo, after 8 s, 4 heavy shells, again after 90 s. Strikes hurt both sides.

### 4b-3 Engineers
- F8 **Engineer squad**, 4 soldiers, bought at the HQ for 130 alloy. Only it builds. A job progresses only while an engineer stands next to it.
- F9 **Sandbags**: 25 alloy, 6 s a tile. Passable ground that stops 60% of hits for whoever stands on it.
- F10 **Mines**: 40 alloy, 5 s, at most 20. The enemy cannot see them; the first enemy unit or truck on one sets it off.
- F11 **Bridge repair**: 120 alloy, 30 s, puts a fallen bridge back.
- F12 **Garrison**: 150 alloy, 20 s, a 3×2 building with 500 hit points. One infantry squad moves in: 75% of hits stopped, +2 range, seeing over low ground. Its wounded are tended. Shelled down, everyone inside is hit hard.

**Non-functional**
- N1 Step time and draw-call limits of R3 still hold.
- N2 New buttons are ≥40×44 px and on screen at 390×664 and 750×342.
- N3 Same orders and seed give the same battle. A restart clears every new thing.
- N4 `src/sim` imports nothing from `src/render` or `src/ui`.

## Edge Cases
| ID | Req | Case | Expected |
|---|---|---|---|
| E1 | F1 F3 | Pinned in fire | Still leaves a burning tile |
| E2 | F2 | Vehicles, trucks, squads of wounded only | No morale |
| E3 | F2 | Broken with nowhere to run | Stays put, still broken, rallies |
| E4 | F2 F6 | Orders to a broken squad | Ignored; HUD says broken |
| E5 | F3 | Not under fire, cooling down, broken, vehicle | Button dimmed, nothing happens |
| E6 | F4 | Restart or expiry | Sight returns |
| E7 | F5 | Shelling and attack orders from a hill | Use the longer range |
| E8 | F7 | No money, cooling down, no spotter, no HQ | Refused, nothing spent |
| E9 | F7 | Strike off the map edge | No out-of-bounds write |
| E10 | F8 | Engineers leave, fall or break mid-job | Progress waits; another can resume |
| E11 | F9–F12 | Spot taken, on water, no money | Refused with a reason, nothing spent |
| E12 | F11 | Bridge not fallen, or already being repaired | Refused |
| E13 | F12 | Vehicle, second squad, occupant ordered to move | Refused, refused, leaves first |
| E14 | F12 | Collapses with people inside | All are put outside, hurt; none stuck |

Each row has a test in `tests/underfire.test.ts`, `tests/firepower.test.ts` or `tests/engineers.test.ts`.

## Tech Stack
No new dependency: TypeScript, Three.js, zod, Vite, Vitest, Playwright, as in `package.json`.

## Architecture
- `src/sim/morale.ts`, `smoke.ts`, `support.ts`, `engineering.ts`: each owns its state and clears it on restart. `world.ts` calls them; `combat.ts` and `tactics.ts` ask them.
- Smoke is a layer on the grid that sight reads and movement ignores.
- `src/ui/actions.ts`: one row of buttons above the squad cards for the new orders, shown only when they can apply. `src/input.ts` gains one "pick a spot" mode that all of them share.
- `src/render/tacticsView.ts`: instanced smoke, strike warnings, mines, building sites.

## Implementation Phases
1. 4b-1: F1–F4, E1–E6, then commit, push, update the page.
2. 4b-2: F5–F7, E7–E9, the same.
3. 4b-3: F8–F12, E10–E14, the same, plus README.

Done for each: `npm test`, `npm run build` and `npm run smoke` pass, and screenshots look right.

## Pitfalls
| Pitfall | Countermeasure |
|---|---|
| Morale changes how long existing fights last | Fix by data; never loosen an existing assert |
| Sight is called very often | Smoke check is one array read |
| Units inside a building are on a blocked tile | Every movement, separation and cover path skips them |

## Out of Scope
Fog of war (4c). The enemy using fall back, overwatch, strikes or engineers, and its garrisons (milestone 6). Factions, air units.

## Assumptions
1. Every number above.
2. Fall back also works under heavy fire, not only when pinned: a button that flickers with the pin would be hard to tap.
3. Morale applies to both sides; vehicles have none.
4. Strikes are bought per call, off the map, and need a spotter.
5. No engineers in the starting army; you buy them.
6. Garrisons are only the ones engineers build, not the map's houses.
7. Your own mines never go off under your own units.

## As built
All three phases are done. Differences from the text above:
- A broken squad runs once, then cowers where it stops; running again each time it was shot turned the last survivor into an endless chase.
- A squad that breaks inside a garrison stays inside.
- Overwatch ends once it has fired; it does not re-arm on its own.
- Engineers keep a list of jobs, so a line of sandbags can be marked in one go.
- Heavy shells destroy sandbags.
