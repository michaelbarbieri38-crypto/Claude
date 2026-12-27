#!/usr/bin/env python3
"""Build a one-page unofficial mock-up from a JSON file of business facts.

Usage: python3 build.py business.example.json sample/index.html

Put in only facts you have checked. An empty or missing field leaves its
section off the page. There is deliberately no field for reviews or ratings.
"""
import html
import json
import re
import sys
from pathlib import Path
from urllib.parse import quote


def esc(value):
    return html.escape(str(value), quote=True)


def web_url(value):
    if value and not value.startswith(("https://", "http://")):
        sys.exit(f"Link must start with http:// or https://: {value}")
    return value


def build(b):
    name = b.get("name", "").strip()
    if not name:
        sys.exit("'name' is required")
    accent = b.get("accent", "#1f5f8b")
    if not re.fullmatch(r"#[0-9a-fA-F]{6}", accent):
        sys.exit("'accent' must look like #1f5f8b")
    phone = b.get("phone", "").strip()
    digits = re.sub(r"[^\d+]", "", phone)
    address = b.get("address", "").strip()

    buttons = []
    if digits:
        buttons.append((f"tel:{digits}", f"Call {phone}"))
    if web_url(b.get("order_url", "")):
        buttons.append((b["order_url"], "Order online"))
    if address:
        buttons.append(("https://www.google.com/maps/search/?api=1&query=" + quote(address), "Directions"))
    if web_url(b.get("facebook_url", "")):
        buttons.append((b["facebook_url"], "Facebook"))
    button_html = "".join(f'<a class="btn" href="{esc(u)}">{esc(t)}</a>' for u, t in buttons)
    if not buttons:
        button_html = '<span class="btn">Call button goes here</span>'

    sections = []
    if b.get("about"):
        sections.append(f"<section><h2>About</h2><p>{esc(b['about'])}</p></section>")
    if b.get("services"):
        cards = "".join(
            f"<li><h3>{esc(s['title'])}</h3><p>{esc(s.get('detail', ''))}</p></li>" for s in b["services"]
        )
        sections.append(f"<section><h2>{esc(b.get('services_heading', 'Services'))}</h2><ul class=\"cards\">{cards}</ul></section>")
    if b.get("hours"):
        rows = "".join(f"<tr><th>{esc(d)}</th><td>{esc(h)}</td></tr>" for d, h in b["hours"])
        sections.append(f"<section><h2>Hours</h2><table>{rows}</table></section>")
    if address:
        sections.append(f"<section><h2>Find us</h2><p>{esc(address)}</p></section>")

    tagline = f"<p>{esc(b['tagline'])}</p>" if b.get("tagline") else ""
    notice = f"Unofficial mock-up. This sample was not made or approved by {name}. Details may be wrong."
    return f"""<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>{esc(name)} (unofficial mock-up)</title>
<style>
*{{box-sizing:border-box}}
body{{margin:0;font:17px/1.55 system-ui,sans-serif;color:#1c1c1c;background:#faf9f7;overflow-wrap:anywhere}}
.notice{{position:sticky;top:0;background:#ffe27a;padding:8px 16px;text-align:center;font-size:14px;font-weight:600}}
header{{background:{accent};color:#fff;padding:48px 20px;text-align:center}}
h1{{margin:0;font-size:clamp(28px,8vw,48px);line-height:1.15}}
.buttons{{display:flex;flex-wrap:wrap;gap:10px;justify-content:center;margin-top:24px}}
.btn{{background:#fff;color:#111;padding:14px 22px;border-radius:8px;text-decoration:none;font-weight:700}}
main{{max-width:760px;margin:0 auto;padding:8px 20px 40px}}
h2{{border-bottom:3px solid {accent};padding-bottom:4px}}
.cards{{list-style:none;padding:0;display:grid;gap:12px;grid-template-columns:repeat(auto-fit,minmax(min(100%,220px),1fr))}}
.cards li{{background:#fff;border:1px solid #ddd;border-radius:10px;padding:0 16px}}
table{{width:100%;border-collapse:collapse}}
th,td{{text-align:left;padding:8px 0;border-bottom:1px solid #ddd}}
footer{{text-align:center;padding:20px;font-size:14px;color:#555}}
</style>
</head>
<body>
<div class="notice">{esc(notice)}</div>
<header><h1>{esc(name)}</h1>{tagline}<div class="buttons">{button_html}</div></header>
<main>{''.join(sections)}</main>
<footer>{esc(notice)}</footer>
</body>
</html>
"""


if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    out = Path(sys.argv[2])
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(build(json.loads(Path(sys.argv[1]).read_text(encoding="utf-8"))), encoding="utf-8")
    print(f"Wrote {out}")
