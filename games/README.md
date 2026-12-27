# Mobile 3D games

| Game | File | What you do |
| --- | --- | --- |
| Mesa Rush | `mesa-rush.html` | Off-road desert gate racing |
| Iceline | `iceline.html` | Boat run through an iceberg fjord |
| Sporelight | `sporelight.html` | Fly a giant mushroom forest |

Each game has three levels, four vehicles, Relaxed, Normal and Hard difficulty, and saved best scores.

`engine.js` and `ui.css` are shared: procedural noise textures (colour, normal and
roughness maps), soft directional shadows, a subsurface-scattering shader patch,
touch controls and menus. Three.js r160 loads from jsDelivr.

Run locally with any static server, e.g. `python3 -m http.server` in this folder.
