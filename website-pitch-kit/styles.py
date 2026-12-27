"""Colour themes and the page stylesheet. Text on --accent is --on."""

THEMES = {
    "harbor": {"label": "Harbor", "accent": "#1f5f8b", "on": "#ffffff", "bg": "#f8f9fa", "surface": "#ffffff", "text": "#1c1c1c", "line": "#d9dde1", "mark": "#1f5f8b"},
    "salsa": {"label": "Salsa", "accent": "#9e2b1f", "on": "#ffffff", "bg": "#fff8ef", "surface": "#ffffff", "text": "#2a1a12", "line": "#ead9c6", "mark": "#c26a1b"},
    "garage": {"label": "Garage", "accent": "#b3261e", "on": "#ffffff", "bg": "#141517", "surface": "#1f2125", "text": "#f1f1f1", "line": "#3a3d43", "mark": "#ff5a4f"},
    "forest": {"label": "Forest", "accent": "#24563b", "on": "#ffffff", "bg": "#f6f8f4", "surface": "#ffffff", "text": "#17221b", "line": "#d5ded3", "mark": "#3d7d58"},
    "plum": {"label": "Plum", "accent": "#5b2a5e", "on": "#ffffff", "bg": "#fbf7fb", "surface": "#ffffff", "text": "#231524", "line": "#e6d8e7", "mark": "#8a4a8e"},
    "slate": {"label": "Slate", "accent": "#2f3d4c", "on": "#ffffff", "bg": "#f5f6f7", "surface": "#ffffff", "text": "#1b1f24", "line": "#d7dbe0", "mark": "#d08a00"},
}

_VARS = "".join(
    f':root[data-theme="{key}"]{{' + "".join(f"--{k}:{v};" for k, v in value.items() if k != "label") + "}"
    for key, value in THEMES.items())

CSS = _VARS + """
*{box-sizing:border-box}
html{scroll-behavior:smooth}
body{margin:0;font:17px/1.55 system-ui,sans-serif;color:var(--text);background:var(--bg);overflow-wrap:anywhere}
.skip{position:absolute;left:-999px}.skip:focus{left:8px;top:8px;z-index:9;background:#fff;color:#000;padding:8px}
.notice{position:sticky;top:0;z-index:5;background:#ffe27a;color:#111;padding:8px 16px;text-align:center;font-size:14px;font-weight:600}
header{background:var(--accent);color:var(--on);padding:48px 20px;text-align:center}
h1{margin:0;font-size:clamp(28px,8vw,48px);line-height:1.15}
.buttons{display:flex;flex-wrap:wrap;gap:10px;justify-content:center;margin-top:24px}
.btn{background:#fff;color:#111;padding:14px 22px;border-radius:8px;text-decoration:none;font-weight:700}
main{max-width:760px;margin:0 auto;padding:8px 20px 40px}
section{scroll-margin-top:80px}
h2{border-bottom:3px solid var(--mark);padding-bottom:4px}
.announce{background:var(--surface);border-left:6px solid var(--mark);padding:12px 16px;font-weight:600}
.cards,.menu,.chips{list-style:none;padding:0}
.cards{display:grid;gap:12px;grid-template-columns:repeat(auto-fit,minmax(min(100%,220px),1fr))}
.cards li{background:var(--surface);border:1px solid var(--line);border-radius:10px;padding:0 16px}
.chips{display:flex;flex-wrap:wrap;gap:8px}
.chips li{border:2px solid var(--mark);border-radius:99px;padding:6px 14px;font-weight:600}
.menu li{border-bottom:1px solid var(--line);padding:8px 0}
.row{display:flex;justify-content:space-between;gap:16px}
.price{font-weight:700;white-space:nowrap}
.note{margin:2px 0 0;font-size:15px;opacity:.8}
.gallery{display:grid;gap:10px;grid-template-columns:repeat(auto-fit,minmax(min(100%,220px),1fr))}
.gallery img{width:100%;aspect-ratio:4/3;object-fit:cover;border-radius:10px}
table{width:100%;border-collapse:collapse}
th,td{text-align:left;padding:8px 0;border-bottom:1px solid var(--line);vertical-align:top}
.status{font-weight:700}
details{border-bottom:1px solid var(--line);padding:10px 0}summary{cursor:pointer;font-weight:600}
footer{text-align:center;padding:20px 20px 96px;font-size:14px}
.picker button{font:inherit;margin:4px;padding:8px 12px;border-radius:6px;border:1px solid var(--line);background:var(--surface);color:var(--text);cursor:pointer}
.bar{position:fixed;bottom:0;left:0;right:0;display:flex;gap:1px;background:var(--on);border-top:1px solid var(--line)}
.bar a{flex:1;background:var(--accent);color:var(--on);text-align:center;padding:15px 4px;font-weight:700;text-decoration:none}
@media (min-width:700px){.bar{display:none}footer{padding-bottom:20px}}
@media print{.bar,.picker,.skip{display:none}.notice{position:static}}
@media (prefers-reduced-motion:reduce){html{scroll-behavior:auto}}
"""
