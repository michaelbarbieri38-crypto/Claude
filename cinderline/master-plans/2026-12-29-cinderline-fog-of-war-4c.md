# Master Plan: Cinderline milestone 4c, fog of war

Confirmed by your instruction "start it". No design questions were asked; every choice under Decisions is a default to change.

## Objective
Enemy units are hidden until one of yours can see them. Source: the design doc ("you see only what your units can see"; milestone 4 test "hidden enemies stay hidden").

## Decisions
1. The whole map and its buildings are known from the start. Ground you cannot see now is darkened; there is no black shroud.
2. Enemy units and trucks are hidden outside your sight: in the view, minimap, health bars, shot effects and taps. An enemy base gets its banner once seen, and keeps it.
3. A unit sees as far as its `sight` in `data/units.json`, farther downhill and from a garrison. Buildings see 8 tiles. Smoke, buildings, hills and deep forest block sight.
4. Low walls do **not** block sight, though the design doc says walls do: shooting already passes over them, and one rule for both means nothing can shoot you that you could never see.
5. Nobody, on either side, shoots at what their side cannot see. Firing reveals the shooter for 2 s.
6. An attack order on an enemy who vanishes goes to where they were last seen, then ends.
7. The enemy's attack wave still knows where to march (the real AI is milestone 6).

## Parts
`src/sim/vision.ts` (what each team sees), `src/render/fogView.ts` (darkening), and hiding in the views and input. Tests in `tests/fog.test.ts` and the smoke test. No new dependency.
