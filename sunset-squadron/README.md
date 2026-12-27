# Sunset Squadron

An original arcade jet-combat game for phones. One HTML file, no dependencies, no build step; all art and audio are generated in code.

## Play

Open `index.html` in a browser. To play on a phone on the same Wi-Fi:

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
