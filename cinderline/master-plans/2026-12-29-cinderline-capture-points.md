# Plan: Cinderline capture points

Agreed in the ideas doc (milestone 4b, added after the 4b plan was written). Build after milestone 5a is shipped.

## Decisions (the user's)
- Infantry standing by a point for a few seconds takes it; enemy infantry nearby stops the count. It stays until retaken.
- Two fuel stations (one on each flank) and one radio tower in the middle.
- A point cannot be destroyed.

## Requirements
| ID | Requirement |
|---|---|
| F1 | The map places the three points; nobody owns them at the start. |
| F2 | Unbroken, standing infantry within range fill the count; with both sides there it holds still; a taken point stays. Vehicles and aircraft do not capture. |
| F3 | An owned fuel station adds fuel to its side's store over time. |
| F4 | An owned radio tower gives its side sight over a wide circle round it. |
| F5 | Each point shows its owner and count on the field and the minimap. |
| F6 | The enemy goes for unowned and lost points and attacks ones you hold. |

## Edge cases
| Case | Expected |
|---|---|
| Capturers leave or die mid-count | The count runs back down |
| Point never seen | Its owner is unknown: the minimap keeps the last owner you saw |
| Restart | All points unowned |
| Building or cache placed on a point | Refused |

## Assumptions (not confirmed)
Capture takes 8 seconds within 5 tiles; a station gives 1 fuel a second; a tower sees 26 tiles.

As built: the tower sees 22 tiles, which kept the Hard against Easy test within its time limit. Easy and Normal send one squad to hold points, Hard two.

## Phases
1. Simulation and tests (F1-F4): `src/sim/capture.ts`, map data.
2. Field, minimap, help text (F5): smoke step.
3. Enemy (F6): `src/sim/commander.ts`; the AI match tests keep passing.
4. README, ideas doc tick, push, play link.
