# Website pitch kit

- `build.py` + `business.example.json`: make a one-page, phone-friendly mock-up.
- `sample/index.html`: the generic sample built from the example file.
- `price-sheet.template.md`: fill in your own details.

    cp business.example.json client.json     # edit with checked facts only
    python3 build.py client.json out/index.html

Every page carries an "unofficial mock-up" label and a noindex tag. noindex is
not access control: anyone with the link can still open a hosted page.

Get permission before using a business's photos on a public address.
This repository is public, so keep client files and messages out of it.
