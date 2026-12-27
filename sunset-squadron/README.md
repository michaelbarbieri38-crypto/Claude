# Sunset Squadron

An original arcade jet-combat game for phones. No dependencies and no build step; all meshes, textures and audio are generated in code. Needs WebGL 2.

## Play

Open `index.html` in a browser (keep `gfx.js` next to it). To play on a phone on the same Wi-Fi:

    python3 -m http.server 8000

then visit `http://<your-computer's-IP>:8000` on the phone. "Add to Home Screen" gives a full-screen app on iPhone and Android.

## Controls

| Action | Touch | Keyboard |
| --- | --- | --- |
| Fly | Drag anywhere | Arrow keys |
| Cannon | Automatic when a bandit is lined up | Automatic |
| Missile (after LOCK) | MSL | Space |
| Flare | FLARE | F |
| Barrel roll | ROLL | R |
| Pause | II | P |

## A mission

Catapult launch, shoot down the bandits, beat the enemy ace, then land on the carrier by keeping the ball centered. There are three missions; after the third they repeat and get harder.

## Rendering (`gfx.js`)

- **Procedural geometry:** lofted and extruded jet, missile and carrier meshes.
- **PBR:** GGX metallic/roughness shading with generated albedo, normal and occlusion/roughness/metal maps, lit by the sun and the sky.
- **Atmospheric scattering:** single-scattering Rayleigh and Mie, baked to an environment map per mission.
- **Volumetric clouds:** ray-marched through 3D noise at one third resolution.
- **GPU particles:** ring buffer of 24,000; motion, size and colour are computed in the vertex shader.
- **Motion blur:** per-pixel velocity buffer; particles stretch along their motion.

Render resolution drops automatically when frames run slow.
