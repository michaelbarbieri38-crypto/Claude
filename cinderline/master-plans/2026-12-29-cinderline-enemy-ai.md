# Master Plan: Cinderline enemy AI

## Objective
A computer opponent that buys an army, scouts, guards its supply, raids yours and attacks your HQ, at three strengths, by the same rules as you. Done when, left alone on Normal, it destroys a passive player's HQ, and a player who fights back can still beat it. Tier M, effort medium.

This moves the design doc's milestone 6 (AI) ahead of milestone 5 (air units). Factions stay later.

## Context
- The enemy today is a script: four squads with `attackAfter: 90` (`data/maps/crossing.json:84-87`) chase the nearest squad and shell your HQ within 20 tiles (`src/sim/tactics.ts:245-300`). Five squads stand guard.
- The scripted attackers are told where you are (`src/sim/tactics.ts:323`).
- Already works for either side: income, buying and placing (`src/sim/economy.ts:151-246`), trucks, strikes (`src/sim/support.ts`), vision (`src/sim/vision.ts`), and the orders on `World`.
- Conventions: pure simulation in `src/sim` with seeded randomness, numbers in zod-checked JSON in `data/`, Vitest tests, `e2e/smoke.mjs`.

## Requirements
| ID | Requirement |
|---|---|
| F1 | Easy, Normal and Hard, picked in the game; Normal by default. Changing it restarts the battle. The choice is remembered on the device. |
| F2 | **Fair:** the AI learns about your units only through its own side's vision, remembering what it saw; it has your prices, income, caps and cooldowns. It knows the map and where your HQ is, as you know the map. |
| F3 | **Economy:** keeps buying a mixed army suited to what it has seen (rockets or tanks against armor), replaces lost trucks, rebuilds lost mines and pumps, and places a forward cache when attacking. |
| F4 | **Scouting:** sends a scout to look around and remembers bases and squads with their last position. |
| F5 | **Defence:** answers attacks on its bases and trucks; keeps a home guard. |
| F6 | **Attacks:** first a small probe (Normal about 3 minutes), then larger waves. Each goes for the weakest worthwhile thing it has scouted (truck, pump, mine, cache), and for your HQ when its army clearly outweighs what it has seen of yours. A wave that is badly beaten pulls back and regroups. |
| F7 | **Tools:** mortar (Normal, Hard) and artillery (Hard) on clustered squads and bases it can see; fall back for squads under heavy fire; overwatch for waiting defenders. No engineers. |
| N1 | Deterministic: the same seed and orders give the same battle. |
| N2 | AI thinking takes under 2 ms on average per turn with 240 units. No new dependency. |
| N3 | Existing tests keep their asserts. The AI is off unless switched on, so tests and the stress battle behave as before. |

## Difficulty (first guesses, in `data/ai.json`)
| | Easy | Normal | Hard |
|---|---|---|---|
| Thinks every | 6 s | 3 s | 1.5 s |
| First probe | 5 min | 3 min | 2 min |
| Between waves | 4 min | 3 min | 2 min |
| Strikes | none | mortar | mortar, artillery |
| Falls back, sets overwatch | no | yes | yes |

## Edge Cases
| ID | Req | Case | Expected | Test |
|---|---|---|---|---|
| E1 | F2 | You are hidden | It sends no attack or strike at a unit it has never seen | unit |
| E2 | F2 | A remembered target has gone | It goes, looks, and forgets it | unit |
| E3 | F3 | Out of alloy or at a cap | Waits; no repeated failed orders | unit |
| E4 | F3 | Deposit or cache spot blocked | Tries another, or skips | unit |
| E5 | F5 F6 | Base attacked while its wave is out | Guard answers; wave returns only if the HQ is threatened | unit |
| E6 | F4 | Scout dies | Buys another later | unit |
| E7 | F6 | Bridge or ford unreachable | Picks a target it can reach | unit |
| E8 | F6 | Squads broken or out of ammo | Not sent; they go home to resupply | unit |
| E9 | F3 | Its HQ is destroyed | Stops thinking; you win | unit |
| E10 | F1 | Saved choice missing or unreadable | Normal | smoke |
| E11 | N1 | Restart | Memory and timers cleared; same battle again | unit |

## Architecture
`src/sim/commander.ts`: a `Commander(world, team, profile)` with its own memory and timers, stepped by `World`. It only reads its side's vision and gives the same orders you can. `World.setDifficulty(level | null)`: null keeps the scripted wave; a level clears `attackAfter` and adds a commander for team 1. In `src/sim/tactics.ts`, a commanded team's attack orders use last-seen positions, as yours do. A commander can also run team 0, so tests can play AI against AI.

Each turn, in order: update memory; defend; buy and rebuild; scout; manage the wave (gather, advance, retreat); tools.

## Implementation Phases
1. **Memory, economy, scouting** (`commander.ts`, `data/ai.json`, `data.ts`, `world.ts`, `tests/commander.test.ts`; F2-F4). Done when its tests for E1, E3, E4, E6 pass.
2. **Defence and attacks** (`commander.ts`, `tactics.ts`; F5, F6). Done when it destroys a passive HQ in a test match.
3. **Tools and difficulty** (F7, F1). Done when Hard beats Easy in most of a set of seeded AI-against-AI matches.
4. **Game and publish** (`main.ts`, `index.html`, smoke test, README). Picker in the Controls panel; map label. Done when tests and smoke pass, it is pushed and your play link is updated.

## Pitfalls
- Vision remembers discovered bases only for you (`src/sim/vision.ts:73`): the commander keeps its own memory.
- `canPlace` needs a friendly unit nearby: send one before building.
- Draws are detected using `attackAfter` (`src/sim/world.ts:621`): a commanded army must still count as coming.
- This machine is slower than before and the speed test in `tests/scale.test.ts` fails without any change.

## Verification
`npm test`, `npm run smoke`, `npm run single`. A headless script reports each level's time to destroy a passive HQ. You judge whether it is fun.

## Risks
| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| Too hard or too easy | high | medium | Three levels; numbers in data |
| Looks dumb (squads dither, trickle in) | medium | medium | Gather before attacking; match tests |
| Slows phones | low | medium | Thinks every few seconds, not every tick |

## Out of Scope
Factions, engineers for the AI, air units, difficulty that cheats, more maps.

## Assumptions
Not confirmed by you: every number in the difficulty table except Normal's first probe; the picker lives in the Controls panel; Normal is the default; the enemy starts with the same nine squads as today; Easy also skips fall back and overwatch.
