# Website pitch kit

Make a phone-friendly sample page for a local business, pitch it, and launch it.

## Make a sample
1. Open `intake.html` in a browser, fill in checked facts, save `client.json`.
2. `python3 build.py client.json out/index.html`
3. Open `out/index.html` on a phone.

`python3 check.py client.json` lists what is missing. `node shots.js out/index.html out`
saves phone and desktop pictures.

After the owner approves in writing, add `approval` to the file and rebuild with `--approved`.

## What's here
| Path | What it is |
|---|---|
| `build.py`, `styles.py` | Page builder and six colour themes |
| `examples/` | Demo client files: restaurant (English and Spanish), auto, hobby shop, salon, contractor |
| `sample/index.html` | Gallery of the demo pages (rebuild with `python3 gallery.py`) |
| `followups.py` | Who is due a follow-up, from a private `prospects.csv`. Sends nothing |
| `flyer.py` | Printable leave-behind with your details and prices |
| `intake.html` | Offline form that writes a client file |
| `docs/` | Questions, pitch, proposal, approval, launch checklist, replies, prospect list |
| `price-sheet.template.md` | Fill in your own prices |
| `test_build.py` | `python3 -m unittest` |

## Client file fields
`name` (required), `industry` (general, restaurant, auto, salon, retail, contractor), `theme`
(harbor, salsa, garage, forest, plum, slate), `tagline`, `announcement`, `about`, `phone`, `email`,
`address`, `order_url`, `booking_url`, `facebook_url`, `instagram_url`, `services`, `highlights`,
`lang` (`en` or `es`: the builder's own words; you supply the rest in that language), `menu`, `photos` (`file` relative to the client file, plus `alt`), `hours`, `timezone`, `faq`, `approval`.

`hours` looks like `{"mon": [["11:00", "21:00"]], "tue": []}`. `[]` means closed.

## Care
- Mock-ups carry a label and a noindex tag. noindex is not access control: anyone with the
  link can open a hosted page.
- Get permission before putting a business's photos on a public address.
- This repository is public. Keep client files, messages and prospect lists out of it.
