#!/usr/bin/env python3
"""Say what is missing from a client file before you show or launch the page.

Usage: python3 check.py client.json
"""
import json
import re
import sys
from pathlib import Path

from build import BuildError, build

PLACEHOLDERS = ("sample", "demo", "lorem", "goes here", "add hours", "$0.00", "example.com")


def report(business, folder="."):
    """Return (must_fix, worth_adding)."""
    must, nice = [], []
    try:
        build(business)
    except BuildError as error:
        return [str(error)], []
    text = json.dumps(business).lower()
    # whole words only, so "Demolition" is not mistaken for "demo"
    found = [word for word in PLACEHOLDERS if re.search(rf"(?<![a-z]){re.escape(word)}(?![a-z])", text)]
    if found:
        must.append(f"Looks like placeholder text is left in: {', '.join(found)}")
    if not business.get("phone"):
        must.append("No phone number, so there is no call button")
    if not business.get("approval"):
        must.append("No written approval recorded (needed before launch)")
    for photo in business.get("photos") or []:
        path = Path(folder, photo["file"])
        if not path.is_file():
            must.append(f"Photo not found: {photo['file']}")
        elif path.stat().st_size > 600_000:
            nice.append(f"{photo['file']} is over 600 KB; shrink it so phones load faster")
    for field, why in (("hours", "visitors look for hours first"), ("address", "adds a Directions button"),
                       ("tagline", "says what the business does at a glance")):
        if not business.get(field):
            nice.append(f"No {field}: {why}")
    hours = business.get("hours")
    if isinstance(hours, dict) and len(hours) < 7:
        nice.append("Not all seven days confirmed, so 'Open now' is hidden")
    return must, nice


def main():
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    source = Path(sys.argv[1])
    try:
        business = json.loads(source.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as error:
        sys.exit(f"Error: {error}")
    must, nice = report(business, source.parent)
    for title, items in (("Fix before launch", must), ("Worth adding", nice)):
        if items:
            print(f"{title}:")
            print("\n".join(f"  - {item}" for item in items))
    if not must and not nice:
        print("Nothing missing that this check looks for. Still try every button on a phone.")
    sys.exit(1 if must else 0)


if __name__ == "__main__":
    main()
