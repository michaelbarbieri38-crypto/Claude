#!/usr/bin/env python3
"""Rebuild the demo pages in sample/ from examples/ and write the gallery page."""
import json
from html import escape
from pathlib import Path

from build import build_file

HERE = Path(__file__).parent

PAGE = """<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>Sample page gallery</title>
<style>
body{margin:0;font:17px/1.5 system-ui,sans-serif;background:#f3f4f5;color:#1c1c1c;padding:20px}
h1{margin-top:0}
ul{list-style:none;padding:0;display:grid;gap:24px;grid-template-columns:repeat(auto-fill,minmax(min(100%,300px),1fr))}
iframe{width:100%;height:560px;border:8px solid #222;border-radius:28px;background:#fff;box-sizing:border-box}
a{font-weight:700}
</style>
</head>
<body>
<h1>Sample page gallery</h1>
<p>Every business here is invented. Tap a name to open the full page.</p>
<ul>
ITEMS
</ul>
</body>
</html>
"""


def main():
    items = []
    for source in sorted((HERE / "examples").glob("*.json")):
        key = source.stem
        build_file(source, HERE / "sample" / key / "index.html")
        name = escape(json.loads(source.read_text(encoding="utf-8"))["name"])
        items.append(f'<li><a href="{key}/index.html">{name}</a> ({escape(key.replace("-", " "))})'
                     f'<iframe src="{key}/index.html" title="{name} preview" loading="lazy"></iframe></li>')
    (HERE / "sample" / "index.html").write_text(PAGE.replace("ITEMS", "\n".join(items)), encoding="utf-8")
    print(f"Built {len(items)} samples and sample/index.html")


if __name__ == "__main__":
    main()
