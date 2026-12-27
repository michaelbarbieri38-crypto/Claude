#!/usr/bin/env python3
"""Write an HTML page of paper-trading and price-recording results."""

import csv
import json
import sys
from decimal import Decimal
from html import escape
from pathlib import Path

import kalshi_trade as kt
import limits
import record
import simulate


def money(value):
    """+$1.50 or -$1.50."""
    return f"{'-' if value < 0 else '+'}${abs(value):.2f}"


def table(headings, rows):
    if not rows:
        return "<p>Nothing yet.</p>"
    head = "".join(f"<th>{escape(h)}</th>" for h in headings)
    # data-label names each value when a phone stacks the columns.
    body = "".join(
        "<tr>"
        + "".join(f'<td data-label="{escape(h)}">{escape(str(c))}</td>' for h, c in zip(headings, row))
        + "</tr>"
        for row in rows
    )
    return f"<table><tr>{head}</tr>{body}</table>"


def chart(values):
    """Running profit as a line, with a dashed line at zero."""
    if len(values) < 2:
        return ""
    low, high = min(values + [0.0]), max(values + [0.0])
    span = (high - low) or 1

    def y(v):
        return 10 + 180 * (high - v) / span

    points = " ".join(f"{10 + 580 * i / (len(values) - 1):.1f},{y(v):.1f}" for i, v in enumerate(values))
    return (
        '<svg viewBox="0 0 600 200" role="img" aria-label="Running profit or loss">'
        f'<line x1="10" x2="590" y1="{y(0):.1f}" y2="{y(0):.1f}" stroke="gray" stroke-dasharray="4"/>'
        f'<polyline points="{points}" fill="none" stroke="#2563eb" stroke-width="2"/></svg>'
        f"<p>From {money(low)} to {money(high)}</p>"
    )


def recorded_rows(path):
    """Uses results already saved by 'record.py report'; goes nowhere online."""
    cache = path.with_suffix(".results.json")
    if not (path.exists() and cache.exists()):
        return []
    with path.open(newline="") as handle:
        chosen = record.pick(csv.DictReader(handle))
    return [
        (mark // 60, f"{low:.1f}-{low + 0.1:.1f}", count, f"{won:.1%}", f"{cost:.3f}", f"{won - cost:+.3f}")
        for mark, low, count, won, cost in record.summarize(chosen, json.loads(cache.read_text()))
    ]


def build(account, prices):
    total, running = Decimal(0), [0.0]
    for row in account["closed"]:
        total += row["proceeds"] - row["cost"]
        running.append(float(total))
    opened = [(p["ticker"], p["side"], p["count"], f"${p['cost']:.2f}") for p in account["positions"]]
    closed = [
        (r["ticker"], r["side"], r["count"], f"${r['cost']:.2f}", f"${r['proceeds']:.2f}", r["how"])
        for r in reversed(account["closed"])
    ]
    days = simulate.summarize(account["closed"])["days"]
    by_day = [(day, money(value)) for day, value in days.items()]
    return f"""<!DOCTYPE html>
<html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Paper trading results</title>
<style>body{{font-family:system-ui,sans-serif;max-width:44rem;margin:2rem auto;padding:0 1rem}}
table{{border-collapse:collapse;width:100%}}td,th{{border-bottom:1px solid #ddd;padding:.3rem;text-align:left}}
div{{overflow-x:auto}}svg{{width:100%}}td{{overflow-wrap:anywhere}}
@media (max-width:34rem){{tr:first-child{{display:none}}table,tbody,tr,td{{display:block}}
tr{{border:1px solid #ddd;border-radius:8px;margin:.5rem 0;padding:.3rem .6rem}}
td{{display:flex;justify-content:space-between;gap:1rem;border:0;text-align:right}}
td::before{{content:attr(data-label);color:gray;text-align:left}}}}
@media (prefers-color-scheme:dark){{body{{background:#111;color:#eee}}td,th,tr{{border-color:#444}}}}</style>
<h1>Paper trading results</h1>
<p>Pretend money. No real orders. Fills assume the quoted price, so real trading would likely do worse.</p>
<p><b>Cash ${account['cash']:.2f}</b> &middot; closed profit or loss {money(total)} on {len(closed)} trades</p>
{chart(running)}
<h2>By day (UTC)</h2><div>{table(["Day", "Profit or loss"], by_day)}</div>
<h2>Open positions</h2><div>{table(["Market", "Side", "Contracts", "Cost"], opened)}</div>
<h2>Closed trades</h2><div>{table(["Market", "Side", "Contracts", "Cost", "Returned", "How"], closed)}</div>
<h2>Recorded prices: buying the favoured side</h2>
<div>{table(["Minutes left", "Price", "Markets", "Won", "Cost", "Per contract"], prices)}</div>
<p>Rows with under 200 markets are too few to trust.</p>
</html>
"""


def main():
    try:
        folder = limits.state_dir()
        page = build(simulate.load(), recorded_rows(folder / "btc-prices.csv"))
        folder.mkdir(parents=True, exist_ok=True)
        output = folder / "results.html"
        output.write_text(page, encoding="utf-8")
    except (kt.KalshiError, OSError, ValueError) as error:
        print(f"Error: {error}", file=sys.stderr)
        return 1
    print(f"Open this file in your browser: {output}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
