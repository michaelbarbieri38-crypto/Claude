#!/usr/bin/env python3
"""List who is due a follow-up, from your private prospects.csv. Sends nothing.

Usage: python3 followups.py prospects.csv [--today YYYY-MM-DD]

Dates are YYYY-MM-DD. Anything in the 'reply' column takes a row off the list.
Rule: one follow-up 7 days after first contact, one final note 7 days after
that, then stop.
"""
import argparse
import csv
import datetime
import sys

GAP = datetime.timedelta(days=7)


def next_due(row):
    """Return (date, what) or None when there is nothing left to do."""
    def when(field):
        value = (row.get(field) or "").strip()
        return datetime.date.fromisoformat(value) if value else None

    if (row.get("reply") or "").strip() or when("final_note"):
        return None
    if when("follow_up_1"):
        return when("follow_up_1") + GAP, "final note"
    if when("first_contact"):
        return when("first_contact") + GAP, "follow-up"
    return None


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("csv_file")
    parser.add_argument("--today", type=datetime.date.fromisoformat, default=datetime.date.today())
    args = parser.parse_args(argv)
    due, later = [], []
    try:
        with open(args.csv_file, newline="", encoding="utf-8-sig") as handle:
            for line, row in enumerate(csv.DictReader(handle), 2):
                try:
                    step = next_due(row)
                except ValueError:
                    sys.exit(f"Error: line {line} has a date that is not YYYY-MM-DD")
                if step:
                    (due if step[0] <= args.today else later).append((step[0], step[1], row.get("business", "?")))
    except OSError as error:
        sys.exit(f"Error: {error}")
    for title, items in (("Due now", due), ("Coming up", later)):
        print(f"{title}:")
        for date, what, business in sorted(items):
            print(f"  {date}  {what:<10}  {business}")
        if not items:
            print("  nobody")


if __name__ == "__main__":
    main()
