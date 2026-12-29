> **DRAFT: not confirmed. Do not implement.**

# Master Plan: Cinderline milestone 3, destruction

Replaces `2026-12-29-cinderline-destruction.md` (also a draft). Added: the design-size battle (N8), the path spikes, effect instancing and the flaky smoke test.

## Unverified
- How fast the game runs on a real phone or computer. This container renders in software, so only counts and CPU times can be measured. Verify: open the play link on your devices and read the frame-rate readout (P).
- Every number in F1–F7 (hit points, fire rates, costs, cover values) is a starting guess. Verify: play it and tune `data/destruction.json`.
- Whether design-size battles stay smooth on a phone. Verify: run **Stress test** (N3) on your phone and report the readout.
- What causes the step-time spikes at 240 units (path planning is the likely cause, not profiled). Verify: profile in phase 0.
- The 30 fps cap in iOS Low Power Mode is sourced from WebKit reports of 2017–2024 [S1], not from a current iOS device.

## Objective
The map falls apart as you fight: buildings become rubble cover, blasts leave craters, bridges drop, forests burn, and paths and sight lines update at once [R2]. Done when all of that is playable by mouse and touch, the 42 existing tests and the smoke test still pass, and the single-file build is live on the same play link. It must also hold up at the design size of 100 soldiers and 20 vehicles per side (N8). Tier M, effort medium.

## References
- R1 `cinderline/README.md`: controls, data files, `src/sim` never touches rendering. Used in Context, F8, F10, N7.
- R2 Design doc (https://claude.ai/artifact/5NxPKpUduMUv6iSL2tFC76, same doc as `…/code/artifact/23754e54-…`): battles of up to about 100 soldiers and 20 vehicles per side; milestone 3 is "Rubble, craters, bridges, forest fire", tested by "Paths and sight update after damage"; one tile grid holds height, cover, movement cost, sight and health; art built in code; data in checked JSON; fixed 20 ticks with seeded randomness.
- R3 Play link https://claude.ai/artifact/7hQYSK9Yxja1J9eerywj5S: one `index.html`, 712,127 bytes, script and style inlined, version `1798506030-cbf8`. Used in phase 5.

## Context
Baseline on this checkout (game code at `ab49a08`): `npm test` 42 passed and `npm run build` passed. `npm run smoke` is flaky: 4 runs, 2 passed, 2 failed on "squads moved" (`e2e/smoke.mjs:172`). All paths below are under `cinderline/`.

| Fact | Where | Consequence |
|---|---|---|
| Frame time is capped at 0.1 s; at 1280×800 this container renders 3.1 fps, so the game runs at 0.31× (390×664: 10.5 fps, 0.99×) | `src/main.ts:153`, measured | The smoke test waits on wall time, so it must wait on `world.tick` (E24) |
| 240 units over 60 s of game time: `step()` average 1.1 ms, 99th percentile 35 ms, maximum 67 ms; 12 paths are planned per tick whatever they cost | measured with a temporary test; `src/sim/world.ts:377` | Stutter at design size; destruction adds replans (N1) |
| Every muzzle flash, blast and scorch allocates a mesh and material | `src/render/effects.ts:40-60` | All effects must be instanced for N8 |
| Grid setters bump one `version` | `src/sim/grid.ts:56-73` | Views, sight and paths all see every change |
| Any version change empties every moving unit's path until replanned, 12 per tick | `src/sim/world.ts:365-381` | Measured, 22 units over 10 s: 37.8 tiles with no changes, 34.0 with a change every 5 ticks, 20.1 with one every tick. Fire would freeze armies (F7) |
| `reset()` keeps the grid | `src/sim/world.ts:104-112` | A restart would keep the ruins (F9) |
| Obstacles are always solid | `src/sim/grid.ts:75-79` | Passable rubble must be a terrain, not an obstacle |
| Terrain mesh, contours and props are built once | `src/render/terrainView.ts:179-213` | The view must rebuild changed parts (F8) |
| Minimap already repaints on `version` | `src/ui/minimap.ts:58` | No change needed beyond new colours |
| Only `cannon` has splash; splash skips own team | `data/weapons.json`, `src/sim/combat.ts:148-153` | Structure damage is separate from soldier splash |
| Ground clicks raycast the ground mesh only | `src/input.ts:162-167` | A click on a building's face lands behind it (F3) |
| 8 touch buttons; smoke test requires each ≥40×44 px | `index.html:39-48`, `e2e/smoke.mjs:93` | A 9th button would be 38 px wide at 390 px |
| At start: 44 draw calls; painting 15 surfaces took 493 ms here | measured | Baseline for N2, N4 |
| Rebuilding both region maps took 2.3 ms | measured | Fine per collapse, wasteful per fire tick |

Conventions: strict TypeScript, zod-checked JSON data, short doc comments, sim tests in vitest, behaviour in `tests/`.

## Requirements
**Functional**
- F1 **Damage.** `weapons.json` gains `structure` damage per hit: cannon 100, rocket 60, others 0. A heavy hit (`structure` > 0) damages structures within `max(splash, 0.5)` of where it lands, whoever fired, hit or miss. Rocks are indestructible.
- F2 **Structures.** A building (its whole footprint, 400 hp) collapses into rubble. A wall tile (100 hp) collapses into rubble. A bridge (600 hp) falls whole into water, and every unit on it dies. Rubble: infantry cost 1.5, vehicle 1.6, stops 50% of hits for soldiers standing on it, blocks no sight [R2].
- F3 **Fire-at-ground order.** Tanks and rocket teams can be told to shell a spot: they move until in range with a view, then fire. Aimed at a building, wall or bridge, they keep firing until it falls. Aimed elsewhere, each fires one round. Move, Attack and Stop cancel it. Other selected units ignore it. Picking takes building and wall height into account [R2].
- F4 **Controls.** Desktop: G, then left-click (Esc or right-click cancels). Touch: a **Fire** button, then tap. Fire is disabled when nothing selected can shell. The two rotate buttons merge into one (one direction) so there are still 8 buttons. A marker shows the target, and the help text explains the order.
- F5 **Craters.** A heavy hit on open grass, road or burnt ground leaves a crater: infantry and vehicle cost 1.3, stops 30% of hits for soldiers in it.
- F6 **Forest fire.** A heavy hit on forest ignites it (cannon 50%, rocket 35%). A burning tile lasts 10 s, has a 12% chance per second to light each forest neighbour, deals 6 damage per second to soldiers in it, still blocks sight, and costs infantry 6× so paths avoid it. Soldiers without a player order step out, even when pinned; the wounded bleed 3× faster. It ends as burnt ground: no cover, no sight block, infantry 1.1, vehicle 1.3.
- F7 **Paths and sight update at once** [R2]. A unit keeps walking while its new path is queued. It replans only if a tile turned passable or impassable, or a changed tile lies on its remaining path. It never steps onto a tile that is now impassable. Sight and cover read the grid, so they update the same tick.
- F8 **Looks.** Rubble heaps, craters, falling-bridge splash and stumps, flames and smoke, all built in code [R2], reusing the 15 surfaces (no new ones). Minimap shows each new terrain.
- F9 **Restart** restores every structure, tree, tile and fire.
- F10 **Ford.** A new `ford` map feature puts a shallow crossing at x 44–46 over the river: infantry cost 2.5, vehicles cannot cross, no cover. It is drawn shallow and soldiers wade.
- F11 **Never stuck.** After a bridge falls, the battle ends in **DRAW** if your units can no longer get into firing position on any enemy and no attacking enemy can get to you.

**Non-functional**
- N1 Simulation: in a test here with 240 units, fire burning and all units moving, `step()` averages under 5 ms and its 99th percentile is under 16 ms. Path planning per tick is limited by a budget of searched tiles, not by wall time, so N5 holds.
- N2 Rendering: at most 160 draw calls a frame at full zoom-out on a 390×664 view, including a 240-unit firefight. Ground is split into 32×32-tile chunks; at most one chunk rebuilds per frame; effects use instanced meshes with fixed capacity.
- N3 **Frame-rate readout**: the P key, or a button in the Controls panel (touch), shows fps, worst frame time, draw calls and quality level. The Controls panel also gets a **Stress test** button that starts a design-size battle (N8); Restart returns to the normal map.
- N4 **Auto quality**: if the 3 s average frame time exceeds 40 ms, drop one level and wait 5 s: (0) pixel ratio ≤2 with shadows, (1) ≤1.5, (2) ≤1, (3) ≤1 without shadows. Never steps back up. Ignores the first 5 s and hidden tabs. 40 ms stays above the 30 fps cap of Low Power Mode [S1].
- N5 Same orders and seed give the same battle. Fire uses its own seeded generator, so combat rolls are unchanged while nothing burns.
- N6 Works on phones, portrait and landscape, and on desktop.
- N7 `src/sim` imports nothing from `src/render` or `src/ui` [R1]. Destruction numbers live in a checked `data/destruction.json`.
- N8 Scale: 100 soldiers and 20 vehicles per side [R2] can select, move, fight and burn forest without breaking N1 or N2. Frame rate on real devices is measured, not promised.

## Edge Cases
Tests live in a new `tests/destruction.test.ts` unless marked smoke.

| ID | Req | Case | Expected | Test |
|---|---|---|---|---|
| E1 | F1 | Several shells on one dead structure, or one blast over two structures | Collapses once; each structure takes its own damage once | collapse twice, count events |
| E2 | F1 | Hit at the map edge | No out-of-bounds write | shell (0,0) and (95,95) |
| E3 | F2 F7 | Building collapses | Sight opens and a path now crosses the footprint, same tick | `lineOfSight`, `findPath` before and after |
| E4 | F2 | Wall breached | Units route through the gap; its cover is gone | path length and `coverAt` |
| E5 | F2 F7 | Bridge falls under a moving column | Units on it die, including wounded and carried ones; rescue links clear; others reroute by ford or other bridge, vehicles by bridge only | drop mid-crossing |
| E6 | F2 F7 | Goal now unreachable | Unit heads to the nearest reachable ground (existing `plan` fallback) | both bridges down, vehicle ordered across |
| E7 | F3 | Target out of range, out of sight or unreachable | Moves to the closest firing spot; if none exists the order is dropped | rocket team behind a building; tank with no route |
| E8 | F3 | Aimed at the middle of a large building | The building's own tiles do not block the shot | shell a 6×4 footprint |
| E9 | F3 | Structure falls while others are still moving up, or nothing selected can shell | Order clears for all; rifle-only selection changes nothing | two tanks, one building |
| E10 | F3 F4 | Fire pressed twice, or selection lost while aiming | Aiming mode turns off | smoke |
| E11 | F3 F4 | Click on a building face, at all 4 rotations | Targets that building | smoke |
| E12 | F4 N6 | 390×664 and 750×342 | All 8 buttons on screen and ≥40×44 px | smoke (existing assert) |
| E13 | F5 | Second hit on a crater, or hit on water, ford, rubble or bridge | No change (bridge takes damage) | terrain unchanged |
| E14 | F6 | Fire meets a gap, road or water | Stops; it only spreads between forest tiles and always burns out | run 5 min, none burning |
| E15 | F6 F7 | Fire spreads across a marching column's path | Units replan round it and keep moving | ≥85% of the no-fire distance |
| E16 | F6 | Soldier ordered into fire, pinned in fire, or wounded in fire | Ordered ones keep going and take damage; idle or pinned ones leave; wounded bleed faster and can be rescued | three cases |
| E17 | F9 | Restart while burning, shelling or aiming | Grid equals a fresh build; no leftover flames, rubble or order | compare arrays; smoke |
| E18 | F10 | Vehicle ordered to the ford | Stops at the bank or uses a bridge | path never enters ford |
| E19 | F11 | Both bridges down, only tanks left on your side, enemies out of range | DRAW. With infantry left, or an enemy in range, play continues | both cases |
| E20 | N4 | Tab hidden, one long stall, or 30 fps cap | Quality unchanged | unit test on the governor with fake frame times |
| E21 | N5 | Same battle twice with shelling and fire | Identical units and grid | replay compare |
| E22 | F1 F7 N7 | `destruction.json` or `structure` missing or misspelled | Load fails with an error | schema test |
| E23 | N1 N8 | All 240 units ordered at once, then fighting beside a fire | No step spike over the N1 limit; every unit still gets a path | `tests/scale.test.ts` |
| E24 | N6 | Smoke test on a machine running at 3 fps | Movement check waits for game ticks, so it passes | smoke, 5 runs in a row |

F8 has none (visuals only, checked by screenshot). N2 and N3 have none; they are proven under Verification.

## Tech Stack
| Layer | Choice | Version | Serves |
|---|---|---|---|
| Language, build, test | TypeScript, Vite, Vitest (kept, `package.json`) | 7.1.2, 8.4.6, 5.1.2 | all |
| Rendering | Three.js (kept) | 0.188.0 | F8, N2 |
| Data checks | zod (kept) | 4.6.7 | N7 |
| Browser test | Playwright (kept, preinstalled) | installed | E10–E12, N2 |

No new dependency. Publishing needs one small script of our own, `scripts/single-file.mjs`, that inlines the build into one HTML file; a plugin would add a dependency for the same few lines.

## Architecture
- `src/sim/grid.ts`: add terrains `ford`, `rubble`, `crater`, `burnt`. Keep `version` (any change: sight, views, minimap). Add `navVersion` (passability changed; region cache keys on it) and a log of changed tiles. Add `copyFrom` so restart keeps the same object.
- `src/sim/destruction.ts` (new): structure registry built from the map (tile → structure id, hp), `hit(point, weapon)`, fire state and its tick, burning cost. Emits `collapse` events.
- `src/sim/world.ts`: owns destruction, `orderFireAt`, path invalidation per F7, stalemate check once a second, `reset` restores the grid.
- `src/sim/combat.ts`: call `hit` from `fire`; ground targets; own-tile cover for rubble and crater; `lineOfSight` can ignore the target's own structure.
- `src/render/terrainView.ts`: ground, contours and props per chunk; rebuild dirty chunks one per frame.
- `src/render/fire.ts` (new): instanced flames and smoke. Meshes whose instances change set `frustumCulled = false`, because Three caches an instanced mesh's bounding sphere (`Frustum.js:152`).
- `src/render/quality.ts` (new): pure governor (testable without a browser) plus the readout.

## Implementation Phases
0. **Baseline.** Make the smoke test wait on game ticks. Add `tests/scale.test.ts` (240 units), profile the spikes, and budget path planning (and formation slot search if the profile shows it). Files: `e2e/smoke.mjs`, `tests/scale.test.ts`, `src/sim/world.ts`, `pathfinding.ts`. N1, N8. Done when E23, E24 and all 42 tests pass.
1. **Grid and damage.** `data/destruction.json`, `data.ts`, `terrain.json`, `weapons.json`, `crossing.json` (ford), `grid.ts`, `mapLoader.ts`, `destruction.ts`, `world.ts`, `combat.ts`, minimal entries in `terrainView.ts` so it compiles. F1, F2, F5, F7, F9, F10, N5, N7. Done when E1–E6, E13, E18, E22 and all 42 old tests pass.
2. **Fire and stalemate.** `destruction.ts`, `tactics.ts` (step out of fire), `world.ts`, `main.ts` (DRAW). F6, F11, N1. Done when E14–E17, E19, E21 and N1 pass.
3. **Fire order.** `world.ts`, `combat.ts`, `tactics.ts`, `input.ts`, `main.ts`, `index.html`, `style.css`. F3, F4. Done when E7–E12 pass, by mouse and touch.
4. **Looks and performance.** `terrainView.ts`, `effects.ts` (instance bursts and scorches), `fire.ts`, `quality.ts`, `status.ts`, `minimap.ts`, `main.ts`. F8, N2, N3, N4, N8. Done when E20 passes, the smoke test asserts draw calls ≤160 in the stress battle too and screenshots of rubble, craters, a broken bridge and fire look right.
5. **Ship.** README, milestone label, `scripts/single-file.mjs` (escape `</script` inside the script). Diff the live page against a build of `ab49a08` first, so no change made on the page is lost. Publish to R3, commit and push to `claude/futuristic-rts-game-hw99nq`. Done when the published version is read back and matches the build.

## Pitfalls
| Pitfall | Countermeasure |
|---|---|
| Path wipe on every grid change (`world.ts:335-339`) | F7, E15 |
| Forest, bridge and building tests in the current suite depend on today's map | Ford only replaces water tiles; rerun the 42 tests in every phase |
| New materials compile on first blast and can hitch | Create and pre-compile them at load |
| A restarted world leaves the view showing ruins | A grid generation number forces a full rebuild |
| Vehicles need a clear 3×3 (`grid.ts:85-91`), so a half-cleared building may not open for tanks | Whole footprint collapses together |
| iOS caps frames at 30 in Low Power Mode [S1] | N4 threshold at 40 ms |

## Verification
`npm test`, `npm run build`, `npm run smoke` after each phase. N1 and N8: `tests/scale.test.ts`. N2 and N3: smoke test counts draw calls and reads the readout. Screenshots (desktop, portrait, landscape) checked by eye. By you, on real hardware: open the link, turn on the readout, start a fire, drop a bridge, run Stress test, and report fps and quality level.

## Risks
| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| Still slow on a weak phone at level 3 | Medium | High | Readout numbers tell us what to cut next |
| Phones cannot hold 240 units even at quality level 3 | Medium | Medium | Stress test shows it now; unit rendering detail is the next cut |
| Numbers feel wrong (too fragile, fire too weak) | High | Low | All in JSON |
| Enemy tank levels things the player needs | Low | Medium | Restart; AI behaviour is milestone 6 |
| Chunked ground shows seams at chunk edges | Low | Low | Side faces are computed from the whole grid; check screenshots |

## Out of Scope
Enemy deliberately demolishing anything; repairing or rebuilding; smoke as a sight blocker beyond the burning tile; fog of war, economy, engineers; friendly-fire changes to soldier splash; new weapons or units.

## Assumptions
Confirmed by you: fire-at-ground order; shallow ford; fire spreads and hurts; readout plus auto quality; stay smooth at design-doc battle size; merge the rotate buttons; units on a falling bridge die. Not asked, so these are my defaults:
1. Vehicles can drive over rubble and burnt ground, slowly.
2. A heavy shot at units also damages the terrain, so stray shells wreck things.
3. Structure damage and fire hurt both sides.
4. The enemy does not aim at structures.
5. The Stress test button (N3) ships in the public build, so you can try design size on your phone.
6. The N1 and N2 limits and the numbers in F1–F6.
7. The design doc is left as it is, although it still names desktop as the only device.

## Sources
S1: WebKit bug 215745, rAF throttled to 30 fps in iOS Low Power Mode: https://bugs.webkit.org/show_bug.cgi?id=215745
