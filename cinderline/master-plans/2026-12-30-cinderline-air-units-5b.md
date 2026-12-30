# Plan: Cinderline milestone 5b, bombers, transports and recon sweep

Recon sweep is under Agreed in the ideas doc; bombers and transports are in the design doc.

## Decisions (the user's)
- A bomber is a unit you own: tap a target, it flies the run, then rearms at a pad.
- A transport carries one infantry squad.
- A recon sweep needs a drone you own and costs fuel.
- The enemy uses bombers and sweeps, not transports.

## Requirements
| ID | Requirement |
|---|---|
| F1 | A bomber drops one load on a squad (attack order) or a spot (Fire), then flies to a pad. Its blast hits both sides and damages buildings. It does not shoot on its own. |
| F2 | Load: a transport flies to an infantry squad (a selected one, else the nearest within 10 tiles) and takes it aboard. Unload: it sets the squad down where it is, on open ground only. |
| F3 | A squad aboard is safe from everything but losing the transport, which kills it. It still counts toward the army limit and the battle. |
| F4 | Sweep: the drone flies to the spot and lifts a wide circle of fog for a few seconds, for fuel. Without the fuel nothing happens. |
| F5 | The enemy bombs buildings and bunched squads it has seen, clear of known anti-air, and sweeps with its drone when fuel allows. |
| F6 | Buy and order buttons fit both phone shapes. |

## Assumptions (not confirmed)
Bomber 450 alloy + 150 fuel, 160 damage within 3.5 tiles. Transport 200 alloy + 80 fuel. Sweep: 18 tiles, 8 seconds, 30 fuel. Easy does not bomb.

## Phases
1. Simulation and tests (F1-F4).
2. Drawing, buttons, help, smoke step (F6).
3. Enemy (F5); AI match tests keep passing.
4. README, push, play link.
