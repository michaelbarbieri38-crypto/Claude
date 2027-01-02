# Cinderline (working title)

A browser real-time strategy game against AI. TypeScript + Three.js.

```sh
npm install
npm run dev     # play at the address it prints
npm test        # simulation tests
npm run smoke   # builds the game and plays it in a headless browser (needs Playwright)
npm run single  # builds dist/cinderline.html, the one file that gets published
```

## Status

**Milestone 2, combat and cover: done.** Take out the enemy squads across the
river.

- Soldiers fire on their own when standing still. A move order comes first.
- Under fire they look for cover nearby. Walls, rocks and buildings stop 60% of
  hits from that side, forest 30%. Heavy fire pins them flat.
- A wounded soldier has 30 seconds. A squadmate drags them to cover and revives
  them; a move order takes priority over rescuing.
- Buildings, hill crests and deep forest block line of sight.

On screen: red cross = wounded (the ring is time left), yellow chevron = under
heavy fire, blue dot = in cover.

**Milestone 3, destruction: done.** The map falls apart as you fight.

- Tanks and rocket teams can shell a spot. Buildings and walls collapse into
  rubble that gives cover; a bridge falls whole, with everyone on it,
  and leaves shallows that soldiers can wade but vehicles cannot.
- Heavy hits dig craters (cover) and set forest alight. Fire spreads, hurts
  soldiers in it, and leaves bare ground.
- A shallow ford crosses the river; infantry only.
- If a fallen bridge means nobody can ever reach anybody, it is a draw.
- **Controls** has a frame-rate readout and a stress test with 100 soldiers and
  20 vehicles a side. Slow devices get a lower picture quality automatically.

**Milestone 4a, economy and supply: done.** Destroy the enemy headquarters; lose
yours and the battle is lost.

- Mines and pumps on marked deposits feed your HQ by truck. The HQ also turns
  alloy into ammo.
- The HQ sells squads, vehicles and trucks. You place mines, pumps and supply
  caches.
- Soldiers and vehicles run out of ammo, vehicles out of fuel. They refill within
  8 tiles of the HQ or a cache.
- Trucks drive themselves, along your waypoints if you set them. Rifles can kill
  them, so raid the enemy's and guard your own.
- The enemy hauls and resupplies but does not buy or build yet.

**Milestone 4b-1, under fire: done.** Pinned soldiers stay down until the fire
properly lets up, and shoot badly. Losses and crossfire wear a squad's nerve until
it breaks and runs. **Fall back** (R) throws smoke, which blocks fire both ways,
and runs a squad to cover.

**Milestone 4b-2, position and firepower: done.** Shooting downhill reaches
farther and hits more often. **Overwatch** (V) holds fire until an enemy walks into
range. **Mortar** (M) and **artillery** (N) strikes, bought from the HQ panel, land
on a spot your units can see and hurt everyone there.

**Milestone 4b-3, engineers: done.** An engineer squad from the HQ lays
**sandbags** and **mines** the enemy cannot see, **repairs** fallen bridges and
raises **garrison** buildings. Soldiers inside are hard to hit, see over low
ground and shoot farther, and their wounded are tended, until the building is
brought down on them.

**Milestone 4c, fog of war: done.** You see only what your soldiers, vehicles
and buildings see. Buildings, hills, smoke and deep forest block the view; unseen
ground is darkened and enemies there are hidden. Anyone who fires gives
themselves away for a moment, so scouts are worth having.

**Enemy AI: done.** The enemy now buys an army, scouts, guards its supply,
raids yours, calls mortar and artillery strikes and attacks in growing waves.
It plays by your rules and sees only what its own units see. Pick **Easy**,
**Normal** or **Hard** under Controls; changing it restarts the battle.
Numbers are in `data/ai.json`.

**Air, first part: done.** Buy a **Drone** (a scout that sees far, unarmed) or a
**Gunship**, and order it like any squad. Aircraft fly over everything. Low on
fuel or ammo, they go to a **Landing pad** that your trucks stock, fill up and
return; with no stocked pad they wait at your HQ. Only **Missile teams** and
**AA turrets** shoot them down well. The enemy uses all of it on Normal and
Hard once it has money to spare; Easy only defends itself. Numbers are in
`data/units.json` and `data/weapons.json`.

**Capture points: done.** Two fuel stations and a radio tower stand on the map.
Keep soldiers inside a ring for 8 seconds to take one. A station adds fuel; the
tower lets you see far around it. Enemy soldiers in the ring stop the count.
Numbers are in `data/capture.json`.

**Air, second part: done.** A **Bomber** drops one heavy load on the squad you
send it at, or the spot you choose with Fire, hurting anyone there, then rearms
at a pad. A **Transport** takes one infantry squad with **Load** and sets it
down with **Unload**; if it is shot down, they are lost. With a drone selected,
**Sweep** lifts the fog over a spot for a few seconds, for fuel. The enemy uses
bombers and sweeps on Normal and Hard.

**Attack alerts: done.** When your base, trucks or squads are hit off screen, a
red warning appears with a ring on the minimap. Press the warning to go there.

**Veteran squads: done.** A squad that does enough harm and survives earns a
star, takes 15% less damage and gets a name; with more it becomes elite and takes
30% less. Select it and press **Name** to pick a name or type one. Enemy squads
harden the same way. Ranks last for one battle.

Next: 6 factions, 7 balance and polish.

Ideas for later milestones are listed in
[Cinderline: ideas to add after milestone 3](https://claude.ai/artifact/UHshFkYTTCzSmbDFtfvmpN).
Build only what is under "Agreed", and re-read it when starting a milestone.

## Controls

| Action | Input |
| --- | --- |
| Select | Click or drag a box; Shift adds; double-click selects all of a type |
| Move | Right-click the ground or minimap |
| Attack | Right-click an enemy (tap it on a touch screen) |
| Buy and place | B, or click your HQ |
| Set a truck route | Click a mine, pump or cache, then **Set route** |
| Fall back, overwatch | R, V |
| Mortar, artillery | M, N, or the HQ panel |
| Engineers: sandbags, mines, repair, garrison | J, K, L, U |
| Enter or leave a garrison | Click it with soldiers selected; O |
| Fire at a spot | G then click (**Fire** then tap); right-click or Esc cancels |
| Frame rate | P |
| Stop | X |
| Pan | WASD, arrows, screen edge, middle-drag |
| Zoom / rotate | Wheel / Q and E |
| Find selection | F |
| Control groups | Ctrl or Alt + 1–9 to set, 1–9 to recall |
| Pause / speed | Space / − and = |

On phones and tablets:

| Action | Touch |
| --- | --- |
| Select | Tap a squad, again to deselect; double-tap for all of a type; **Box** then drag for several |
| Move | Tap the ground with squads selected |
| Pan / zoom | Drag / pinch |
| Buy and place | **Base** button, or tap your HQ |
| Truck route | Tap a mine, pump or cache |
| Fall back, overwatch, engineer jobs | Buttons that appear above the squad cards |
| Mortar, artillery | **Base**, then the strike, then a spot |
| Garrison | Tap your building with soldiers selected; **Leave** to get out |
| Fire, rotate, stop, pause, speed | Buttons along the bottom |

## Editing the game

| File | Holds |
| --- | --- |
| `data/units.json` | Unit stats (placeholders until the factions arrive) |
| `data/weapons.json` | Range, damage, rate of fire, accuracy, suppression |
| `data/terrain.json` | Movement cost and colour per terrain; `null` means impassable |
| `data/destruction.json` | Structure hit points and how fire behaves |
| `data/tactics.json` | Suppression, morale, fall back, smoke, high ground, overwatch, strikes and engineering |
| `data/economy.json` | Stocks, truck loads, resupply, building costs and caps |
| `data/maps/crossing.json` | Map layout, both armies, when enemies attack |

Surface textures (colour, normal, roughness, metalness) are painted by code in
`src/render/surfaces.ts`, so there are no image files to load.

Files are checked on load, so a misspelled stat fails with an error instead of
being ignored. `src/sim` is the game itself and never touches rendering;
`src/render` and `src/ui` only read from it.
