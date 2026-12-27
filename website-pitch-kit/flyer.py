#!/usr/bin/env python3
"""Make a printable one-page leave-behind with your own details and prices.

Usage: python3 flyer.py me.json flyer.html

me.json: {"name": "", "phone": "", "email": "", "area": "", "setup": "", "monthly": ""}
Keep me.json out of a public repository. Print the page from a browser.
"""
import json
import sys
from html import escape
from pathlib import Path

FIELDS = ("name", "phone", "email", "area", "setup", "monthly")


def flyer(me):
    missing = [f for f in FIELDS if not str(me.get(f, "")).strip()]
    if missing:
        raise ValueError(f"Missing: {', '.join(missing)}")
    v = {f: escape(str(me[f])) for f in FIELDS}
    return f"""<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>Websites for local businesses</title>
<style>
@page{{margin:0.6in}}
body{{max-width:7in;margin:0 auto;padding:20px;font:18px/1.5 system-ui,sans-serif;color:#111}}
h1{{font-size:34px;line-height:1.2;border-bottom:6px solid #1f5f8b;padding-bottom:10px}}
.price{{display:flex;gap:16px;flex-wrap:wrap}}
.price div{{flex:1;min-width:200px;border:2px solid #111;border-radius:12px;padding:14px;text-align:center}}
b{{font-size:30px;display:block}}
</style>
</head>
<body>
<h1>A simple website for your business, made to work on phones</h1>
<p>I'm {v['name']}. I build websites for local businesses {v['area']}.</p>
<ul><li>A big call button</li><li>Your hours, services or menu</li><li>Directions and your social links</li>
<li>I make the changes for you</li></ul>
<div class="price"><div><b>${v['setup']}</b>one time, built and online</div>
<div><b>${v['monthly']}</b>a month, hosting and changes</div></div>
<p>Want to see a free sample for your business? Call or email me.</p>
<p><strong>{v['phone']}</strong><br>{v['email']}</p>
</body>
</html>
"""


def main():
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    try:
        page = flyer(json.loads(Path(sys.argv[1]).read_text(encoding="utf-8")))
    except (OSError, ValueError) as error:
        sys.exit(f"Error: {error}")
    Path(sys.argv[2]).write_text(page, encoding="utf-8")
    print(f"Wrote {sys.argv[2]}")


if __name__ == "__main__":
    main()
