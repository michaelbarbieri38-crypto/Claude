# Sunset Squadron

An original arcade jet-combat game for phones. No dependencies and no build step; all meshes, textures and audio are generated in code. Needs WebGL 2.

## Play

Open `index.html` in a browser (keep `gfx.js` next to it). To play on a phone on the same Wi-Fi:

    python3 -m http.server 8000

then visit `http://<your-computer's-IP>:8000` on the phone. "Add to Home Screen" gives a full-screen app on iPhone and Android.

## Controls

| Action | Touch | Keyboard |
| --- | --- | --- |
| Turn, climb, dive | Hold and drag anywhere | Arrow keys |
| Boost / brake | BOOST / BRAKE (hold) | Shift / B |
| Cannon | Automatic when a bandit is near the sight | Automatic |
| Missile (after LOCK) | MSL | Space |
| Flare | FLARE | F |
| Barrel roll | ROLL | R |
| Pause (also invert pitch, restart, hangar) | II | P |

## A mission

Pick a jet and loadout in the hangar, launch from the carrier, dogfight the bandits and their ace, then fly the approach and land. Red arrows and the radar show where enemies are. There are seven missions, ending in a night storm. Missions four and five have heavy bombers with tail guns (attack from the side or above), and mission six has a drone swarm. After the seventh they repeat and get harder.

## Career

- **Campaign map:** missions unlock in order. Each awards a medal: bronze to finish, silver with half your hull, gold with three quarters and a good landing. Finish them all to unlock veteran difficulty.
- **Flight training:** eight short lessons, from the map.
- **Daily challenge:** a new mission, loadout and twist each day, with a streak.
- **Awards and paint:** ten achievements; they and your medals unlock paint schemes.

Progress is saved in the browser.

## Jets and loadouts

- **Jets:** Kestrel (all-rounder), Wasp (agile, fragile), Mammoth (tough, carries more), Stiletto (fastest), Nightjar (stealthy).
- **Missiles:** Heatseeker, Longbow (long range), Swarm (three per shot).
- **Guns:** Vulcan, 30mm cannon.
- **Modules:** flare pod, armor plate, drop tank, jammer.

## Rendering (`gfx.js`)

- **Procedural geometry:** lofted and extruded jet, missile and carrier meshes.
- **PBR:** GGX metallic/roughness shading with generated albedo, normal and occlusion/roughness/metal maps, lit by the sun and the sky.
- **Atmospheric scattering:** single-scattering Rayleigh and Mie, baked to an environment map per mission.
- **Volumetric clouds:** ray-marched through 3D noise at one third resolution.
- **GPU particles:** ring buffer of 24,000; motion, size and colour are computed in the vertex shader.
- **Motion blur:** per-pixel velocity buffer; particles stretch along their motion.

Render resolution drops automatically when frames run slow.
