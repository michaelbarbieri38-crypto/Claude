# Master Plan: Cinderline milestone 4a, economy and supply

## Unverified
- Every number in F1–F12 is a starting guess. Verify: play it and tune `data/economy.json`.
- Frame rate on a real phone, still unmeasured since milestone 3. Verify: run Stress test with Frame rate on and report fps and quality level.
- How Defilade's supply works in detail comes from fan guides [S1][S2], not the developer. Nothing below depends on it.

## Objective
The player mines alloy, pumps fuel, buys reinforcements and keeps the army fed by truck; cutting the enemy's supply makes its guns fall silent and its vehicles stall. Done when a battle can be played by mouse and touch from a working base to the destruction of an HQ, the tests and smoke test pass, and the single-file build is live on the play link. Tier M, effort medium.

## References
- R1 design doc (https://claude.ai/artifact/5NxPKpUduMUv6iSL2tFC76): harvesters mine alloy and pumps draw fuel; an armory turns alloy into ammo; trucks carry ammo and fuel from depots to forward caches; "guns fall silent and vehicles stall"; destroying the enemy HQ wins; up to 100 soldiers and 20 vehicles a side; numbers live in checked JSON. Used in F1–F12, N1–N5.
- R2 ideas doc (https://claude.ai/artifact/UHshFkYTTCzSmbDFtfvmpN), Agreed: 4a is economy and supply, with drawn supply routes and ammo limits with truck resupply; everything marked 4b stays out. Used in F4–F8, Out of Scope.
- R3 `cinderline/README.md`: `src/sim` never touches rendering; data files are strict. Used in N4, N7.
- R4 `master-plans/2026-12-29-cinderline-destruction-2.md`: play link, limits N1/N2, the enemy never aims at structures (its assumption 4, changed by F11).

## Context
Milestone 3 is built (`cf4290f`): 68 tests and the smoke test pass; 64–67 draw calls in the stress battle. All paths below are under `cinderline/`. There is no economy, ammo, fuel or HQ.

| Fact | Where | Consequence |
|---|---|---|
| Every unit must have a weapon | `src/sim/data.ts:13`, `src/sim/world.ts:92,137` | Trucks need `weapon` optional and a guard at every `weaponOf` use (`combat.ts`, `tactics.ts`, `world.ts:298,441,470`) |
| Rifles do 0.05 to vehicles; targets under 0.1 are ignored | `data/weapons.json`, `src/sim/combat.ts:93-94` | Infantry could never raid a truck (F5) |
| Vehicles need a clear 3×3 | `src/sim/grid.ts` `recost` | A truck can never touch a building: it loads at the nearest open tile |
| A cut-off goal is silently replaced by the nearest reachable one | `src/sim/world.ts:388-395` | A truck must check distance to its real stop, not `goal === null` |
| Prop meshes are sized from the starting map | `src/render/terrainView.ts:181-183` | Buildings placed in play would not be drawn |
| Structures are read from `map.features` only | `src/sim/destruction.ts` `reset` | Bases and placed buildings must be registered too |
| `outcome()` counts units | `src/sim/world.ts:122-135` | HQ rule and unarmed trucks change it |
| Stalemate check reads every unit's weapon | `src/sim/world.ts:456-473` | Must skip trucks |
| Eight touch buttons, each ≥40×44 px; the bar is full at 390 px | `index.html`, `e2e/smoke.mjs` | Economy controls go in a separate panel |
| `selectAll` takes every friendly squad; smoke expects 7 | `src/input.ts:117`, `e2e/smoke.mjs:209,252,275` | Trucks must be left out |
| Smoke and tests count 49 units; five tests order every squad on the shipped map | `e2e/smoke.mjs:44,57`, `tests/combat.test.ts:189`, `tests/sim.test.ts:36-150` | Starting trucks change both |
| Unit meshes hold 512 per type | `src/render/unitView.ts:92` | Enough under the population cap (F9) |

Conventions: strict TypeScript, zod strict objects for JSON, short doc comments, vitest sim tests in `tests/`.

## Requirements
**Functional**
- F1 **Stocks** [R1]. Each team holds alloy, fuel and ammo. Start: 300, 200, 400. The HQ adds 1 alloy/s on its own. The HQ armory turns 1 alloy into 2 ammo, up to 4 ammo/s, while ammo < 600 and alloy > 200 (above a mine's price, or a lost mine could never be rebuilt). The player sees all three stocks.
- F2 **Bases and deposits.** The map gains `bases` (HQ, mine, pump, cache; per team) and `deposits` (alloy or fuel, 3×3). Each side starts with an HQ, one mine, one pump, one cache and their trucks; two more deposits a side lie forward. All bases are solid buildings that fall to rubble. Hit points: HQ 1500, mine 400, pump 300, cache 300.
- F3 **Hauling** [R1]. A truck drives between a site and its HQ: load 2 s, drive, unload 2 s. A mine load is 40 alloy, a pump load 30 fuel; stock rises only on delivery. A cache holds up to 200 ammo and 100 fuel; its truck fills it from HQ stock and takes only what fits.
- F4 **Trucks** are automatic: never selected or commanded. They have 160 hp, speed 4.0 and no weapon. A new site comes with one truck; a lost truck stays lost until bought, and a bought one goes to the link with fewest (ties: oldest link). A truck lost loses its load.
- F5 **Raiding.** Trucks are soft targets: every weapon uses its `vsInfantry` value against them, so rifles can kill them.
- F6 **Routes** [R2]. By default a truck takes the cheapest path. Tapping a friendly site opens its panel; **Route** then takes up to 4 taps as waypoints, **Done** saves, **Auto** clears. Trucks follow waypoints both ways, skipping any they cannot reach. The route shows on the ground while its panel is open and on the minimap.
- F7 **Ammo** [R1][R2]. Every armed unit carries rounds: rifle 60, carbine 75, mg 150, rocket 6, cannon 20. Each shot uses one. At 0 it cannot fire; a shelling order waits. Within 8 tiles of its HQ or a friendly cache, a unit refills 10% of full per second from that depot. Cost per round: rifle 1, carbine 1, mg 0.5, rocket 10, cannon 8.
- F8 **Fuel** [R1]. Scout car tank 300 tiles, battle tank 200. At 0 the vehicle stops and can still turn and fire. It refills as in F7; a full tank costs 40 fuel. Infantry and trucks use none. A cache placed beside a stalled vehicle rescues it.
- F9 **Buying** [R1]. The HQ panel sells rifle squad 100, recon team 80, rocket team 120, scout car 150 alloy + 50 fuel, tank 300 + 100, truck 80. One order builds at a time (8–25 s), queue of 5; the unit appears beside the HQ. Caps per side: 100 soldiers, 20 vehicles, 6 trucks. A dimmed button says why.
- F10 **Placing** [R1]. Mine 150, pump 150, cache 120 alloy, built at once. A mine or pump goes on a free deposit of its kind. A cache needs flat open ground with a 1-tile clear margin, not on road, bridge, ford or fire. Each needs a friendly unit within 10 tiles. A ghost shows green or red before the tap; right-click or Esc cancels.
- F11 **Enemy** [R2]. It hauls, converts, consumes and resupplies by F1–F8 but never buys, places or sets routes. Its attack wave (with a rocket team added) shells your HQ once within 20 tiles of it, when no armed squad of yours is nearer.
- F12 **Winning** [R1]. Destroying the enemy HQ wins; losing yours loses; both in one tick is a draw. Losing all units does not end the battle. Maps without HQs keep today's rules, including the bridge stalemate.

**Non-functional**
- N1 With 240 units, 16 trucks and supply on, `step()` averages < 5 ms and its 99th percentile is < 16 ms [R4].
- N2 ≤ 160 draw calls at full zoom-out, stress battle included [R4].
- N3 Panels work at 390×664 and 750×342: every button on screen, ≥ 40×44 px.
- N4 All costs, rates, capacities and radii are in `data/economy.json`, checked on load [R3].
- N5 Same orders and seed give the same battle; the economy draws no random numbers.
- N6 The stress battle has supply off (unlimited ammo and fuel), so it still measures a full fight.
- N7 `src/sim` imports nothing from `src/render` or `src/ui` [R3].

## Edge Cases
Sim cases go in `tests/economy.test.ts` and `tests/supply.test.ts`.

| ID | Req | Case | Expected | Test |
|---|---|---|---|---|
| E1 | F1 F12 | Mine lost and alloy at 0 | The HQ trickle lets you rebuild | run 200 s, then place a mine |
| E2 | F1 | Stock would go below 0 or two spends in one tick | Second is refused; never negative | buy twice with money for one |
| E3 | F2 | Every base and deposit on the shipped map | In bounds, not overlapping, each with a vehicle-reachable loading tile; no squad spawns on one | map test |
| E4 | F3 F4 | Site destroyed while its truck is under way | Truck returns to HQ, unloads, then serves the link with fewest trucks or waits | destroy mid-trip |
| E5 | F3 | Both bridges down or route blocked | Truck waits at the nearest point, delivers nothing, retries every 5 s; never counts a delivery short of its stop | drop bridges, check stocks |
| E6 | F3 F6 | Bridge falls under a loaded truck | Truck and load lost (existing bridge rule) | collapse under it |
| E7 | F3 F7 | Cache full, or HQ stock empty | Truck takes only what fits or exists; empty-handed it waits at HQ | both |
| E8 | F4 | Box select, double-click, Select all, control groups, tap on own truck | Trucks never selected; tapping one opens its link's panel | unit test and smoke counts stay 7 |
| E9 | F5 | Rifle squad beside an enemy truck | Kills it | sim |
| E10 | F6 | Waypoint on water, in a building, off the map, or 5th tap | Snapped to nearest open tile or clamped; 5th ignored | order each |
| E11 | F6 | Waypoint becomes unreachable later, or site destroyed while editing | Skipped; panel and edit mode close | block it; destroy it |
| E12 | F7 | Unit at 0 rounds with attack or fire order, seeking cover | No shots, order kept, still takes cover, fires after refill | dry unit in range |
| E13 | F7 F8 | Depot empty, two depots in reach, depot destroyed while filling | Takes from the nearest with stock; partial fill stays | three cases |
| E14 | F8 | Tank runs out on a bridge, mid-turn, or with wounded near | Stops where it is, keeps its goal, drives on when refuelled | sim |
| E15 | F9 | Money, cap or queue reached; HQ surrounded | Refused with reason; queued unit appears at the nearest open tile; queued units count toward caps | each |
| E16 | F9 F12 | HQ destroyed with orders queued, or panel open | Queue dropped, panel closes | sim and smoke |
| E17 | F10 | Deposit taken, ground sloped, on fire, unit standing there, enemy adjacent | Refused; units in the footprint block it; enemies alone do not give sight | placement table test |
| E18 | F10 F2 | Placed building shelled, then restart | Falls to rubble; restart removes it and restores starting bases, stocks, ammo, fuel, routes, queue | compare to a fresh world |
| E19 | F10 | Cache placed across a squad's path | Paths replan, nobody enters it | existing replan rule |
| E20 | F11 | Enemy tank out of ammo or fuel | Stops attacking until refilled; never drives in to stall on purpose | cut its cache |
| E21 | F12 | Every unit of one side dies; stray shell hits your own HQ | No result until an HQ falls; your shells count | both |
| E22 | F7 F8 | Maps and tests without bases | Unlimited supply, as today | existing tests unchanged |
| E23 | N3 F9 F10 | Panel open while aiming, placing or paused | Only one mode at a time; orders work while paused but nothing builds | smoke |
| E24 | N4 | Missing or misspelled economy field; unit naming no ammo | Load fails | schema test |
| E25 | N5 | Same battle twice with trucks, buying, placing | Identical | replay compare |
| E26 | N1 N6 | Stress battle and scale test | Limits hold | `tests/scale.test.ts`, with trucks added |

## Tech Stack
| Layer | Choice | Version | Serves |
|---|---|---|---|
| Language, build, test | TypeScript, Vite, Vitest, kept (`package.json`) | 7.1.2, 8.4.6, 5.1.2 | all |
| Rendering | Three.js, kept | 0.188.0 | F6, F10, N2 |
| Data checks | zod, kept | 4.6.7 | N4 |
| Browser test | Playwright, kept | preinstalled | N2, N3 |

No new dependency: the panels are a few HTML buttons, and truck routes reuse `findPath`.

## Architecture
- `data/economy.json` (new): F1–F10 numbers. `units.json` gains `truck`, `ammo`, `tank`, `soft`, `cost`, `buildSeconds`; `weapons.json` gains `roundCost`; `weapon` is optional for unarmed units.
- `src/sim/economy.ts` (new): per team stocks, bases, build queue, armory and trickle; `buy`, `canPlace`, `place`, `setRoute`; serialisable state for the UI. A team without an HQ is unsupplied-exempt (E22).
- `src/sim/logistics.ts` (new): one **link** per site (site ↔ HQ) with waypoints and cargo; a truck state machine `toSite → load → toHQ → unload`, reversed for caches. Trucks are ordinary units in one-unit squads, moved through `world.approach`.
- `src/sim/supply.ts` (new): every 10 ticks, refill units within reach of a depot.
- `world.ts`: owns the three, decrements fuel in `advance`, new events `built` and `delivered`. `combat.ts`: ammo checks, soft targets. `destruction.ts`: `add(kind, tiles)` for bases, forgotten on `reset`.
- `src/render/baseView.ts` (new): instanced team-coloured markers, deposits, placement ghost, route line. `terrainView.ts`: room in `blocks`/`roofs` for every tile bases may cover (cap on placed caches: 6).
- `src/ui/basePanel.ts` (new): stock strip under the top bar; **Base** button (and key B, or tapping your HQ) opens the buy/place panel; site panel for routes. `status.ts`: empty-ammo and empty-fuel icons. HUD cards show ammo and fuel.

## Implementation Phases
Each ends with `npm test` and `npm run build` passing.
0. **Bases and HQ.** `data.ts`, `economy.json`, `crossing.json`, `economy.ts`, `destruction.ts`, `world.ts`. F2, F12, N4, N7. Done when E3, E21, E24 pass.
1. **Trucks and hauling.** `units.json`, `logistics.ts`, `combat.ts`, `tactics.ts`, `input.ts`, truck model; exclude trucks in the five crossing tests. F1, F3–F6, N5. Done when E1, E4–E11, E25 pass.
2. **Ammo and fuel.** `supply.ts`, `combat.ts`, `world.ts`, `stress.ts`. F7, F8, N6. Done when E12–E14, E22 pass.
3. **Buying and placing.** `economy.ts`, `world.ts`. F9, F10. Done when E2, E15–E19 pass.
4. **Enemy.** `tactics.ts`, `crossing.json`. F11. Done when E20 passes and a scripted run loses the player HQ if nobody defends it.
5. **Interface and looks.** `basePanel.ts`, `baseView.ts`, `terrainView.ts`, `minimap.ts`, `status.ts`, `main.ts`, `index.html`, `style.css`, `e2e/smoke.mjs` (win by HQ, unit counts, buy, place, route, both phone sizes). N1–N3. Done when E8, E16, E23, E26 and the smoke test pass and screenshots look right.
6. **Ship.** README, "milestone 4a" label, `npm run single`; check the live page against a build of `cf4290f` first, publish to https://claude.ai/artifact/7hQYSK9Yxja1J9eerywj5S, commit and push to `claude/futuristic-rts-game-hw99nq` without rebasing. Done when the published version reads back equal to the build.

## Pitfalls
| Pitfall | Countermeasure |
|---|---|
| A building by a road closes it to vehicles (3×3 clearance) | F10 margin; E3 on the shipped map |
| `plan()` swaps an unreachable goal (`world.ts:388-395`) | Arrival is measured to the real stop (E5) |
| Trucks have no weapon; one missed guard crashes a step | Single `armed(u)` helper; E25 runs the whole battle |
| Placed buildings invisible (`terrainView.ts:183`) | Fixed spare capacity; smoke screenshot after placing |
| Auto-planned trucks crowd the path queue | At most 16 trucks, replanned only per leg |
| Rocket and mg ammo lasts only 30–45 s of steady fire, so long fights in existing tests may change | Turn supply off in a test that is not about supply; never loosen its asserts |

## Verification
`npm test`, `npm run build`, `npm run smoke` after each phase; N1 by `tests/scale.test.ts`, N2 and N3 by the smoke test. By you, on a phone and a computer: buy a tank, place a cache, draw a route, raid an enemy truck until its guns stop, and report fps and quality level.

## Risks
| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| Economy pacing feels wrong | High | Medium | All numbers in JSON |
| After the one enemy wave, you can hardly lose | High | Low | Real AI is milestone 6 |
| Resupply feels like chores | Medium | Medium | Trucks automatic, wide refill radius |
| Phone screen too crowded with stock strip and panels | Medium | Medium | Panels closed by default; smoke checks both sizes |

## Out of Scope
Fog of war (4c, your decision). Everything marked 4b: engineers, garrisons, field works, high ground, fall back, overwatch, artillery, stronger suppression, morale. Enemy buying or building; factions; air units; repairing buildings; selling or cancelling placed buildings.

## Assumptions
You chose: fog of war as its own step 4c; fixed deposits with automatic trucks; alloy buys units and supply posts; enemy has raidable supply only; armory inside HQ; HQ destruction decides; battle starts with a working base; tap waypoints.

My defaults, not asked:
1. All numbers in F1–F10, and the caps.
2. A dry vehicle stops fully; dry soldiers keep moving but cannot fire.
3. Trucks use no fuel or ammo.
4. Infantry weapons hurt trucks at full strength (F5).
5. The enemy now shells your HQ, and gets one more rocket team in its wave (F11).
6. No draw on maps with HQs: a rocket team can always cross the ford.
7. Buildings appear at once when placed; only units take time.
8. The design doc and ideas doc are left unchanged, although neither mentions 4c.
9. The finished build replaces milestone 3 on the same play link.

## Sources
- S1: https://wikily.gg/defilade/supply
- S2: https://allthings.how/defilade-ammo-truck-supply-lorry/
