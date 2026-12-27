#!/usr/bin/env python3
"""Build a one-page website from a JSON file of checked business facts.

Usage:
    python3 build.py client.json out/index.html             # unofficial mock-up
    python3 build.py client.json out/index.html --approved  # after the owner says yes

An empty or missing field leaves its part off the page. There is deliberately
no field for reviews or ratings.
"""
import argparse
import datetime
import json
import re
import shutil
import sys
import zoneinfo
from html import escape
from pathlib import Path
from urllib.parse import quote

from styles import CSS, THEMES

DAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"]
DAY_NAMES = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]

# industry: default theme, section headings, section order
INDUSTRIES = {
    "general": ("harbor", "What we offer", ["about", "services", "highlights", "menu", "photos", "hours", "faq", "find"]),
    "restaurant": ("salsa", "Good to know", ["menu", "hours", "about", "services", "highlights", "photos", "faq", "find"]),
    "auto": ("garage", "Services", ["services", "highlights", "photos", "about", "hours", "faq", "find", "menu"]),
    "salon": ("plum", "Services", ["services", "menu", "photos", "about", "hours", "faq", "find", "highlights"]),
    "retail": ("forest", "What we carry", ["about", "services", "highlights", "photos", "hours", "faq", "find", "menu"]),
    "contractor": ("slate", "What we do", ["services", "about", "highlights", "photos", "faq", "hours", "find", "menu"]),
}

KNOWN = {
    "name", "industry", "theme", "tagline", "announcement", "about", "phone", "email", "address",
    "order_url", "booking_url", "facebook_url", "instagram_url", "services", "services_heading",
    "highlights", "highlights_heading", "menu", "menu_heading", "photos", "hours", "timezone",
    "faq", "approval", "lang",
}

STRINGS = {
    "en": {},
    "es": {
        "What we offer": "Lo que ofrecemos", "Good to know": "Información útil", "Services": "Servicios",
        "What we carry": "Lo que vendemos", "What we do": "Lo que hacemos", "About": "Acerca de",
        "Highlights": "Destacados", "Menu": "Menú", "Photos": "Fotos", "Hours": "Horario",
        "Questions": "Preguntas", "Find us": "Cómo llegar", "Closed": "Cerrado", "to": "a",
        "Call": "Llamar", "Order": "Pedir", "Order online": "Pedir en línea", "Book": "Reservar",
        "Book a time": "Reservar una cita", "Directions": "Ubicación", "Email": "Correo",
        "Open now": "Abierto ahora", "Closed now": "Cerrado ahora",
        "(by listed hours; holidays may differ)": "(según el horario; puede cambiar en días festivos)",
        "Skip to content": "Ir al contenido", "Preview colours": "Probar colores",
        "Quick actions": "Acciones rápidas", "Call button goes here": "Aquí va el botón para llamar",
        "Monday": "Lunes", "Tuesday": "Martes", "Wednesday": "Miércoles", "Thursday": "Jueves",
        "Friday": "Viernes", "Saturday": "Sábado", "Sunday": "Domingo",
        "Unofficial mock-up. This sample was not made or approved by {name}. Details may be wrong.":
            "Muestra no oficial. {name} no ha hecho ni aprobado esta muestra. Los datos pueden tener errores.",
        "(unofficial mock-up)": "(muestra no oficial)",
    },
}

SCRIPT = """
(function(){
var box=document.getElementById('open-now');
if(box){
  var week=JSON.parse(box.dataset.week), parts={};
  new Intl.DateTimeFormat('en-US',{timeZone:box.dataset.tz,weekday:'short',hour:'2-digit',minute:'2-digit',hourCycle:'h23'})
    .formatToParts(new Date()).forEach(function(p){parts[p.type]=p.value});
  var today=['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].indexOf(parts.weekday);
  var now=+parts.hour*60 + +parts.minute, open=false;
  week[today].forEach(function(r){ if(now>=r[0] && (r[1]>r[0] ? now<r[1] : true)) open=true; });
  week[(today+6)%7].forEach(function(r){ if(r[1]<=r[0] && now<r[1]) open=true; });
  box.textContent=(open?box.dataset.open:box.dataset.closed)+' '+box.dataset.note;
  box.hidden=false;
}
document.querySelectorAll('[data-theme-pick]').forEach(function(b){
  b.addEventListener('click',function(){document.documentElement.dataset.theme=b.dataset.themePick});
});
var t=new URLSearchParams(location.search).get('theme');
if(t && document.querySelector('[data-theme-pick="'+CSS.escape(t)+'"]')) document.documentElement.dataset.theme=t;
})();
"""


class BuildError(ValueError):
    pass


def esc(value):
    return escape(str(value), quote=True)


def web_url(value, field):
    if value and not str(value).startswith(("https://", "http://")):
        raise BuildError(f"'{field}' must start with http:// or https://")
    return value


def minutes(text):
    match = re.fullmatch(r"([01]?\d|2[0-3]):([0-5]\d)", str(text))
    if not match:
        raise BuildError(f"Time must be 24-hour like 09:00 or 21:30, not {text!r}")
    return int(match[1]) * 60 + int(match[2])


def clock(total):
    hour, minute = divmod(total, 60)
    return f"{hour % 12 or 12}:{minute:02d} {'AM' if hour < 12 else 'PM'}"


TEXT_FIELDS = ("name", "industry", "theme", "tagline", "announcement", "about", "phone", "email", "address",
               "order_url", "booking_url", "facebook_url", "instagram_url", "services_heading",
               "highlights_heading", "menu_heading", "timezone", "lang")

# field: list of dicts with these required keys (lists of plain text use None)
LISTS = {"services": ("title",), "menu": ("section",), "photos": ("file",), "highlights": None}


def check_shapes(b):
    for field in TEXT_FIELDS:
        if field in b and not isinstance(b[field], str):
            raise BuildError(f"'{field}' must be text")
    if "approval" in b and not isinstance(b["approval"], dict):
        raise BuildError("'approval' must look like {\"by\": \"Name\", \"date\": \"2027-01-15\"}")
    if b.get("timezone"):
        try:
            zoneinfo.ZoneInfo(b["timezone"])
        except (zoneinfo.ZoneInfoNotFoundError, ValueError):
            raise BuildError(f"Unknown timezone: {b['timezone']} (try America/New_York)")
    for field, keys in LISTS.items():
        value = b.get(field)
        if value is None:
            continue
        if not isinstance(value, list):
            raise BuildError(f"'{field}' must be a list")
        for entry in value:
            if keys is None and not isinstance(entry, str):
                raise BuildError(f"Each entry in '{field}' must be text")
            if keys and not (isinstance(entry, dict) and all(k in entry for k in keys)):
                raise BuildError(f"Each entry in '{field}' needs: {', '.join(keys)}")
    for group in b.get("menu") or []:
        if not all(isinstance(i, dict) and "name" in i for i in group.get("items", [])):
            raise BuildError("Each menu item needs a 'name'")
    for field, value in (("faq", b.get("faq")), ("hours", b.get("hours"))):
        if value is None or (field == "hours" and isinstance(value, dict)):
            continue
        if not (isinstance(value, list) and all(isinstance(p, list) and len(p) == 2 for p in value)):
            raise BuildError(f"'{field}' must be a list of pairs")
    if isinstance(b.get("hours"), dict):
        for day, ranges in b["hours"].items():
            if not (isinstance(ranges, list) and all(isinstance(r, list) and len(r) == 2 for r in ranges)):
                raise BuildError(f"'hours.{day}' must look like [[\"09:00\", \"17:00\"]] or []")


def check(b):
    if not isinstance(b, dict):
        raise BuildError("The file must hold one JSON object")
    unknown = sorted(set(b) - KNOWN)
    if unknown:
        raise BuildError(f"Unknown field(s): {', '.join(unknown)}")
    check_shapes(b)
    if not b.get("name", "").strip():
        raise BuildError("'name' is required")
    if b.get("industry", "general") not in INDUSTRIES:
        raise BuildError(f"'industry' must be one of: {', '.join(INDUSTRIES)}")
    if b.get("theme") and b["theme"] not in THEMES:
        raise BuildError(f"'theme' must be one of: {', '.join(THEMES)}")
    if b.get("lang", "en") not in STRINGS:
        raise BuildError(f"'lang' must be one of: {', '.join(STRINGS)}")


def week_of(hours):
    """Seven lists of [open, close] minutes, or None unless every day is known."""
    if not isinstance(hours, dict):
        return None
    bad = sorted(set(hours) - set(DAYS))
    if bad:
        raise BuildError(f"Unknown day(s) in 'hours': {', '.join(bad)}. Use {', '.join(DAYS)}")
    week = [[[minutes(a), minutes(z)] for a, z in hours.get(day, [])] for day in DAYS]
    return week if all(day in hours for day in DAYS) else None


def words(b):
    table = STRINGS[b.get("lang", "en")]
    return lambda text: table.get(text, text)


def hours_section(b):
    t = words(b)
    hours = b.get("hours")
    if not hours:
        return ""
    status = ""
    if isinstance(hours, dict):
        week = week_of(hours)
        rows = []
        for day, label in zip(DAYS, DAY_NAMES):
            if day not in hours:
                continue
            text = ", ".join(f"{clock(minutes(a))} {t('to')} {clock(minutes(z))}" for a, z in hours[day]) or t("Closed")
            rows.append((t(label), text))
        if week:
            status = (f'<p id="open-now" class="status" hidden data-tz="{esc(b.get("timezone", "America/New_York"))}" '
                      f'data-week="{esc(json.dumps(week))}" data-open="{esc(t("Open now"))}" '
                      f'data-closed="{esc(t("Closed now"))}" data-note="{esc(t("(by listed hours; holidays may differ)"))}"></p>')
    else:
        rows = hours
    body = "".join(f"<tr><th>{esc(d)}</th><td>{esc(text)}</td></tr>" for d, text in rows)
    return f'<section id="hours"><h2>{esc(t("Hours"))}</h2>{status}<table>{body}</table></section>'


def section(anchor, title, inner):
    return f'<section id="{anchor}"><h2>{esc(title)}</h2>{inner}</section>'


def menu_section(b):
    groups = []
    for group in b.get("menu") or []:
        items = "".join(
            '<li><div class="row"><span>{}</span><span class="price">{}</span></div>{}</li>'.format(
                esc(item["name"]), esc(item.get("price", "")),
                f'<p class="note">{esc(item["note"])}</p>' if item.get("note") else "")
            for item in group.get("items", []))
        groups.append(f'<h3>{esc(group["section"])}</h3><ul class="menu">{items}</ul>')
    return section("menu", b.get("menu_heading", words(b)("Menu")), "".join(groups)) if groups else ""


def photo_section(b):
    figures = []
    for number, photo in enumerate(b.get("photos") or [], 1):
        if not str(photo.get("alt", "")).strip():
            raise BuildError("Every photo needs 'alt' text describing it")
        figures.append(f'<img src="photos/{number}{Path(photo["file"]).suffix.lower()}" alt="{esc(photo["alt"])}" loading="lazy">')
    return section("photos", words(b)("Photos"), f'<div class="gallery">{"".join(figures)}</div>') if figures else ""


def copy_photos(b, source_dir, out_dir):
    folder = Path(out_dir, "photos")
    if any(Path(source_dir, p["file"]).resolve().parent == folder.resolve() for p in b.get("photos") or []):
        raise BuildError("Keep source photos outside the output 'photos' folder")
    # Drop copies from an earlier build so a removed photo is not published.
    for old in folder.glob("*"):
        if re.fullmatch(r"\d+\.(jpg|jpeg|png|webp)", old.name):
            old.unlink()
    for number, photo in enumerate(b.get("photos") or [], 1):
        source = Path(source_dir, photo["file"])
        suffix = source.suffix.lower()
        if suffix not in {".jpg", ".jpeg", ".png", ".webp"}:
            raise BuildError(f"Photo must be jpg, png or webp: {photo['file']}")
        if not source.is_file():
            raise BuildError(f"Photo not found: {photo['file']}")
        Path(out_dir, "photos").mkdir(parents=True, exist_ok=True)
        shutil.copyfile(source, Path(out_dir, "photos", f"{number}{suffix}"))


def actions(b):
    """(url, label, short label) for each way to reach the business."""
    t = words(b)
    found = []
    phone = str(b.get("phone", "")).strip()
    digits = re.sub(r"[^\d+]", "", phone)
    if digits:
        found.append((f"tel:{digits}", f"{t('Call')} {phone}", "Call"))
    if web_url(b.get("order_url"), "order_url"):
        found.append((b["order_url"], t("Order online"), "Order"))
    if web_url(b.get("booking_url"), "booking_url"):
        found.append((b["booking_url"], t("Book a time"), "Book"))
    if b.get("address"):
        found.append(("https://www.google.com/maps/search/?api=1&query=" + quote(b["address"]), t("Directions"), "Directions"))
    if b.get("email"):
        found.append(("mailto:" + quote(b["email"], safe="@"), t("Email"), "Email"))
    for field, label in (("facebook_url", "Facebook"), ("instagram_url", "Instagram")):
        if web_url(b.get(field), field):
            found.append((b[field], label, label))
    return found


def structured_data(b):
    data = {"@context": "https://schema.org", "@type": "LocalBusiness", "name": b["name"]}
    for source, target in (("phone", "telephone"), ("address", "address"), ("email", "email")):
        if b.get(source):
            data[target] = b[source]
    body = json.dumps(data).replace("<", "\\u003c")
    return f'<script type="application/ld+json">{body}</script>'


def build(b, approved=False):
    check(b)
    name = b["name"].strip()
    default_theme, services_title, order = INDUSTRIES[b.get("industry", "general")]
    theme = b.get("theme") or default_theme
    if approved:
        approval = b.get("approval") or {}
        if not (approval.get("by") and approval.get("date")):
            raise BuildError('--approved needs "approval": {"by": "...", "date": "YYYY-MM-DD"} in the file')
        try:
            datetime.date.fromisoformat(approval["date"])
        except ValueError:
            raise BuildError("'approval.date' must look like 2027-01-15")

    t = words(b)
    reach = actions(b)
    buttons = "".join(f'<a class="btn" href="{esc(u)}">{esc(label)}</a>' for u, label, _ in reach)
    if not reach and not approved:
        buttons = f'<span class="btn">{esc(t("Call button goes here"))}</span>'
    quick = [r for r in reach if r[2] in ("Call", "Order", "Book", "Directions")][:3]
    bar = (f'<nav class="bar" aria-label="{esc(t("Quick actions"))}">' +
           "".join(f'<a href="{esc(u)}">{esc(t(short))}</a>' for u, _, short in quick) + "</nav>") if quick else ""

    built = {
        "about": section("about", t("About"), f"<p>{esc(b['about'])}</p>") if b.get("about") else "",
        "services": section("services", b.get("services_heading", t(services_title)), '<ul class="cards">' + "".join(
            f"<li><h3>{esc(s['title'])}</h3><p>{esc(s.get('detail', ''))}</p></li>" for s in b["services"]) + "</ul>")
        if b.get("services") else "",
        "highlights": section("highlights", b.get("highlights_heading", t("Highlights")), '<ul class="chips">' + "".join(
            f"<li>{esc(h)}</li>" for h in b["highlights"]) + "</ul>") if b.get("highlights") else "",
        "menu": menu_section(b),
        "photos": photo_section(b),
        "hours": hours_section(b),
        "faq": section("faq", t("Questions"), "".join(
            f"<details><summary>{esc(q)}</summary><p>{esc(a)}</p></details>" for q, a in b["faq"])) if b.get("faq") else "",
        "find": section("find", t("Find us"), f"<p>{esc(b['address'])}</p>") if b.get("address") else "",
    }

    notice = t("Unofficial mock-up. This sample was not made or approved by {name}. Details may be wrong.").replace("{name}", name)
    description = b.get("tagline") or name
    if approved:
        head = (f'<title>{esc(name)}</title><meta name="description" content="{esc(description)}">'
                f'<meta property="og:title" content="{esc(name)}"><meta property="og:description" content="{esc(description)}">'
                + structured_data(b))
        banner = foot = picker = ""
    else:
        head = f'<meta name="robots" content="noindex, nofollow"><title>{esc(name)} {esc(t("(unofficial mock-up)"))}</title>'
        banner = f'<div class="notice">{esc(notice)}</div>'
        foot = f"<p>{esc(notice)}</p>"
        picker = f'<p class="picker">{esc(t("Preview colours"))}: ' + "".join(
            f'<button type="button" data-theme-pick="{key}">{esc(value["label"])}</button>' for key, value in THEMES.items()) + "</p>"

    announcement = f'<p class="announce">{esc(b["announcement"])}</p>' if b.get("announcement") else ""
    tagline = f"<p>{esc(b['tagline'])}</p>" if b.get("tagline") else ""
    body = "".join(built[key] for key in order)
    return f"""<!DOCTYPE html>
<html lang="{b.get("lang", "en")}" data-theme="{theme}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
{head}
<style>{CSS}</style>
</head>
<body>
<a class="skip" href="#main">{esc(t("Skip to content"))}</a>
{banner}
<header><h1>{esc(name)}</h1>{tagline}<div class="buttons">{buttons}</div></header>
<main id="main">{announcement}{body}</main>
<footer>{foot}{picker}</footer>
{bar}
<script>{SCRIPT}</script>
</body>
</html>
"""


def build_file(source, target, approved=False):
    source, target = Path(source), Path(target)
    try:
        business = json.loads(source.read_text(encoding="utf-8"))
        page = build(business, approved)
        target.parent.mkdir(parents=True, exist_ok=True)
        copy_photos(business, source.parent, target.parent)
    except (json.JSONDecodeError, FileNotFoundError) as error:
        raise BuildError(f"{source}: {error}")
    except (KeyError, TypeError) as error:
        raise BuildError(f"{source}: a list entry is missing or misshapen near {error}")
    target.write_text(page, encoding="utf-8")


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("source")
    parser.add_argument("target")
    parser.add_argument("--approved", action="store_true", help="drop the mock-up label (needs 'approval' in the file)")
    args = parser.parse_args(argv)
    try:
        build_file(args.source, args.target, args.approved)
    except BuildError as error:
        sys.exit(f"Error: {error}")
    print(f"Wrote {args.target}")


if __name__ == "__main__":
    main()
