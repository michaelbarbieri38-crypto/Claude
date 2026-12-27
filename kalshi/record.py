#!/usr/bin/env python3
"""Record live 15-minute BTC prices, then compare them with how markets settled.

Reads public market data only: no key, and it cannot place orders.
"""

import argparse
import csv
import json
import sys
import time
from datetime import datetime, timezone
from decimal import Decimal
from pathlib import Path
from urllib.parse import quote

import kalshi_trade as kt

FIELDS = ["time", "ticker", "close_time", "yes_ask", "no_ask"]
# Seconds before the close at which to look at the price.
MARKS = (840, 600, 300, 120)
# A recording counts for a mark if it was taken at most this long after it.
SLACK = 60


def seconds(text):
    return datetime.fromisoformat(text.replace("Z", "+00:00")).timestamp()


def snapshot(client, series, now):
    data = client.request(
        "GET", "/markets", {"series_ticker": series, "status": "open", "limit": 20}, auth=False
    )
    return [
        {
            "time": int(now),
            "ticker": m["ticker"],
            "close_time": m["close_time"],
            "yes_ask": m.get("yes_ask_dollars", ""),
            "no_ask": m.get("no_ask_dollars", ""),
        }
        for m in data.get("markets", [])
    ]


def record(client, args):
    args.file.parent.mkdir(parents=True, exist_ok=True)
    new = not args.file.exists() or args.file.stat().st_size == 0
    with args.file.open("a", newline="") as handle:
        writer = csv.DictWriter(handle, FIELDS)
        if new:
            writer.writeheader()
        print(f"Recording {args.series} to {args.file}. Press Ctrl+C to stop.")
        while True:
            try:
                rows = snapshot(client, args.series, time.time())
                writer.writerows(rows)
                handle.flush()
            except (kt.KalshiError, KeyError) as error:
                stamp = datetime.now(timezone.utc).strftime("%H:%M:%S")
                print(f"{stamp} skipped: {error}", file=sys.stderr)
            time.sleep(args.every)


def pick(rows):
    """One row per market and time mark, so no market is counted twice."""
    chosen = {}
    for row in rows:
        try:
            left = seconds(row["close_time"]) - int(row["time"])
        except (ValueError, TypeError, AttributeError):
            continue
        for mark in MARKS:
            if mark - SLACK < left <= mark:
                key = (row["ticker"], mark)
                if key not in chosen or int(row["time"]) < int(chosen[key]["time"]):
                    chosen[key] = row
    return chosen


def summarize(chosen, results):
    """Buy the side priced higher at each mark; compare wins with the cost."""
    buckets = {}
    for (ticker, mark), row in chosen.items():
        if results.get(ticker) not in ("yes", "no"):
            continue
        try:
            yes, no = float(row["yes_ask"]), float(row["no_ask"])
        except ValueError:
            continue
        side, price = ("yes", yes) if yes >= no else ("no", no)
        if not 0 < price < 1:
            continue
        low = min(int(price * 10), 9) / 10
        cost = price + float(kt.TAKER_FEE_RATE) * price * (1 - price)
        buckets.setdefault((mark, low), []).append((results[ticker] == side, cost))
    return [
        (mark, low, len(v), sum(w for w, _ in v) / len(v), sum(c for _, c in v) / len(v))
        for (mark, low), v in sorted(buckets.items(), key=lambda kv: (-kv[0][0], kv[0][1]))
    ]


def fetch_results(client, args, tickers):
    """Look up how markets settled, remembering answers between reports."""
    cache = args.file.with_suffix(".results.json")
    results = json.loads(cache.read_text()) if cache.exists() else {}
    try:
        for ticker in sorted(tickers - set(results)):
            try:
                path = f"/markets/{quote(ticker, safe='')}"
                result = client.request("GET", path, auth=False)["market"].get("result")
                if result in ("yes", "no"):
                    results[ticker] = result
            except (kt.KalshiError, KeyError) as error:
                print(f"No result for {ticker}: {error}", file=sys.stderr)
            time.sleep(args.pause)
    finally:
        cache.write_text(json.dumps(results))
    return results


def report(client, args):
    with args.file.open(newline="") as handle:
        chosen = pick(csv.DictReader(handle))
    results = fetch_results(client, args, {ticker for ticker, _ in chosen})
    rows = summarize(chosen, results)
    if not rows:
        print("Nothing to report yet: no recorded market has settled.")
        return
    print("Buying the higher-priced side at its ask, with the standard taker fee.")
    print(f"{'minutes left':>12}{'price':>12}{'markets':>9}{'won':>8}{'cost':>8}{'per contract':>14}")
    for mark, low, count, won, cost in rows:
        note = "  (too few to trust)" if count < 200 else ""
        print(
            f"{mark // 60:>12}{f'{low:.1f}-{low + 0.1:.1f}':>12}{count:>9}"
            f"{won:>8.1%}{cost:>8.3f}{won - cost:>+14.3f}{note}"
        )
    print("With this many rows, some will look profitable by luck alone.")


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("command", choices=["record", "report"])
    parser.add_argument("--series", default="KXBTC15M")
    parser.add_argument("--file", type=Path, default=Path.home() / ".kalshi" / "btc-prices.csv")
    parser.add_argument("--every", type=float, default=15, help="seconds between recordings")
    parser.add_argument("--pause", type=float, default=0.2, help="seconds between result lookups")
    args = parser.parse_args(argv)
    if args.every < 5:
        parser.error("--every must be at least 5 seconds")
    client = kt.Client(kt.LIVE_URL)
    try:
        (record if args.command == "record" else report)(client, args)
    except KeyboardInterrupt:
        print("\nStopped.")
    except OSError as error:
        print(f"Error: {error}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
