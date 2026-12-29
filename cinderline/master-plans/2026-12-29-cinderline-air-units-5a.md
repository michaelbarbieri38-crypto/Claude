# Master Plan: Cinderline milestone 5a, drones, gunships and anti-air

## Objective
You and the enemy can fly drones and gunships from supplied landing pads and shoot them down; Normal becomes easier. Done when both can be bought, flown, starved and shot down on your phone, and the enemy does the same. Tier L, effort medium. Bombers and transports are 5b.

## Context
- Units are `infantry` or `vehicle` (`src/sim/data.ts:9`), and about 57 places branch on that. Flying units need a third kind checked at each.
- Pads can follow the cache: a placed building that trucks stock (`src/sim/economy.ts`, `src/sim/logistics.ts`).
- Ammo and fuel per unit, resupply near stock, fog, strikes and the computer opponent already exist.
- Conventions: simulation in `src/sim`, seeded randomness, numbers in zod-checked JSON, Vitest, `e2e/smoke.mjs`. No new dependency.

## Requirements
| ID | Requirement |
|---|---|
| F1 | **Easier Normal:** smaller army and waves (first guesses: at most 11 squads, not 16; waves grow by 1, not 2; 210 s apart, not 180). Easy caps at 9. Hard is unchanged. |
| F2 | **Flight:** aircraft fly straight over everything, and are not affected by cover, suppression, morale, mines, fire, craters or garrisons. Ground explosions do not hit them. |
| F3 | **Control:** selected, moved and ordered to attack like ground units. |
| F4 | **Drone:** cheap, unarmed, long sight that looks over buildings and hills; limited battery. |
| F5 | **Gunship:** strong against vehicles, trucks and infantry; limited ammo and fuel. |
| F6 | **Landing pad:** placed like a cache, stocked by trucks. An aircraft low on fuel or out of ammo flies to the nearest stocked pad, refills and returns to where it was. |
| F7 | **Anti-air:** a Missile Team squad and a placed AA Turret shoot only aircraft. Rifles and machine guns scratch them; cannon and rocket teams cannot. |
| F8 | **Enemy:** Normal and Hard build pads, scout with drones and raid with gunships. All levels buy anti-air once they have seen your aircraft. Easy does not fly. |
| F9 | **On screen:** aircraft drawn above the ground with a shadow, so you can tell where they are; shown on the minimap; new buy and place buttons fit on both phone orientations. |
| N1 | Deterministic. Existing tests keep their asserts. |
| N2 | With 12 aircraft in the big battle, draw calls stay under 160. |

## Edge Cases
| ID | Req | Case | Expected | Test |
|---|---|---|---|---|
| E1 | F6 | No pad, or pad empty | Aircraft flies home to HQ and waits there, not refilled | unit |
| E2 | F6 | Fuel runs out in the air | It glides home slowly and cannot fight | unit |
| E3 | F6 | Pad destroyed while landing | Picks another, or E1 | unit |
| E4 | F6 | Several aircraft, one pad | They share it in turn | unit |
| E5 | F3 | Mixed ground and air selection | Each gets a valid order; ground-only orders skip aircraft | unit |
| E6 | F3 | Tapping an aircraft over a ground unit | The aircraft is picked | smoke |
| E7 | F4 F7 | Aircraft in fog | Hidden until seen; no one fires at it unseen | unit |
| E8 | F7 | Attack order on aircraft by squads that cannot hit it | They do not chase it | unit |
| E9 | F2 | Aircraft destroyed | Removed; no wounded to rescue | unit |
| E10 | F8 | Your aircraft never seen | It buys no anti-air for them | unit |

## Architecture
- `data/units.json`, `weapons.json`: kind `air`; `drone`, `gunship`, `missile_team`; weapons gain `vsAir` (0 unless stated). `data/economy.json`: `pad` and `turret` buildings.
- `src/sim/air.ts`: flight, the return-to-pad cycle, and turret fire, stepped by `World`. Aircraft skip pathfinding, separation and ground hazards.
- `combat.ts` and `vision.ts`: line of sight to and from the air ignores ground obstacles except smoke.
- `render`: aircraft models and shadows in `unitView.ts`; pad and turret in `baseView.ts`.
- `commander.ts`: pad, drone, gunship raids on trucks and weak sites, avoiding seen anti-air.

## Implementation Phases
1. **Easier Normal** (`data/ai.json`). Done when AI tests pass and your play link is updated with it.
2. **Flight and pads** (F2, F3, F6; E1-E5, E9). Done when its tests pass.
3. **Drone, gunship, anti-air** (F4, F5, F7; E7, E8). Done when its tests pass.
4. **Screen and buttons** (F9; E6). Done when the smoke test passes with air steps at all three sizes.
5. **Enemy air** (F8; E10). Done when AI matches still finish and it flies on Normal.
6. **Ship.** README, commit, push, play link.

## Pitfalls
- Code that treats "not infantry" as a vehicle will treat aircraft as tanks: audit every `def.kind` branch (`grep -rn "def.kind" src`).
- Regions and pathfinding have no air layer: aircraft must never reach them.
- A tap ray hits the ground under an aircraft: pick by on-screen position of the model.
- This machine is slow; the smoke test takes 30 minutes or more, and the speed test in `tests/scale.test.ts` fails without any change.

## Verification
`npm test`, `npm run smoke`, `npm run single`. N2 is read from the smoke test's stress battle. You judge the feel.

## Risks
| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| Aircraft too strong | high | medium | Ammo, fuel and anti-air numbers in data |
| A new kind breaks ground behaviour | medium | high | Audit and existing tests |
| Too many buttons on phones | medium | medium | Smoke checks every button is on screen |

## Out of Scope
Bombers, transports, factions, engineers for the enemy.

## Assumptions
Not confirmed by you: every number; what happens with no pad or no fuel (E1, E2); Easy does not fly; "Too many at once" is met by smaller armies and waves, with attack timing otherwise as it was.

## As built
- The turret needs no supply and has no ammo limit.
- The enemy buys a pad and aircraft only from a surplus of 500 alloy, with ammo to spare, after its first wave. Buying sooner cost Hard its matches against Easy.
- Gunship rounds cost 1 depot ammo, not 2.
- Gunship cannons cannot damage buildings.

