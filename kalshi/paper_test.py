#!/usr/bin/env python3
"""Paper test of simple rules for the 15-minute BTC market. Places no orders.

Uses Binance BTCUSDT one-minute prices as a stand-in for the index Kalshi
settles on, and has NO history of Kalshi contract prices.
"""

import argparse
import io
import math
import zipfile
from datetime import datetime, timezone
from pathlib import Path
from urllib.request import urlopen

BASE = (
    "https://s3-ap-northeast-1.amazonaws.com/data.binance.vision"
    "/data/spot/monthly/klines/BTCUSDT/1m"
)
WINDOW = 900
# Assumed price for a near coin flip at the open: 1 cent over 50, plus the fee.
ENTRY_PRICE = 0.51
FEE = 0.07 * ENTRY_PRICE * (1 - ENTRY_PRICE)
BREAK_EVEN = ENTRY_PRICE + FEE


def month_range(first, last):
    year, month = map(int, first.split("-"))
    while f"{year:04d}-{month:02d}" <= last:
        yield f"{year:04d}-{month:02d}"
        year, month = (year + 1, 1) if month == 12 else (year, month + 1)


def parse_rows(lines):
    """Map minute start (seconds) to (average price, closing price)."""
    minutes = {}
    for line in lines:
        fields = line.split(",")
        if not fields[0].isdigit():
            continue
        stamp = int(fields[0])
        stamp //= 1_000_000 if stamp > 10**14 else 1_000
        o, h, low, c = map(float, fields[1:5])
        minutes[stamp] = ((o + h + low + c) / 4, c)
    return minutes


def load(folder, months):
    minutes = {}
    folder.mkdir(parents=True, exist_ok=True)
    for month in months:
        path = folder / f"BTCUSDT-1m-{month}.zip"
        if not path.exists():
            print(f"Downloading {month}...")
            with urlopen(f"{BASE}/{path.name}", timeout=60) as response:
                path.write_bytes(response.read())
        with zipfile.ZipFile(path) as archive:
            with archive.open(archive.namelist()[0]) as raw:
                minutes.update(parse_rows(io.TextIOWrapper(raw, "ascii")))
    return minutes


def build_windows(minutes):
    """Reference is the minute before the open; settlement is the last minute."""
    windows = []
    for start in sorted(t for t in minutes if t % WINDOW == 0):
        needed = [start - 3660, start - 60] + [start + 60 * i for i in range(15)]
        if any(t not in minutes for t in needed):
            continue
        reference = minutes[start - 60][0]
        windows.append(
            {
                "start": start,
                "reference": reference,
                "up": minutes[start + 840][0] >= reference,
                "last_close": minutes[start - 60][1],
                "quarter_ago": minutes[start - 960][0],
                "hour_ago": minutes[start - 3660][0],
                "closes": [minutes[start + 60 * i][1] for i in range(15)],
            }
        )
    return windows


# Each rule says True (buy YES, price goes up) or False (buy NO).
RULES = {
    "always up": lambda w: True,
    "follow last 15 min": lambda w: w["reference"] >= w["quarter_ago"],
    "fade last 15 min": lambda w: w["reference"] < w["quarter_ago"],
    "follow last hour": lambda w: w["reference"] >= w["hour_ago"],
    "fade last hour": lambda w: w["reference"] < w["hour_ago"],
}
# Not a strategy: shows what is already visible when the window opens.
CONTROL = lambda w: w["last_close"] >= w["reference"]


def fade_big(threshold):
    """Bet against a large move over the last 15 minutes; otherwise sit out."""

    def rule(w):
        move = w["reference"] / w["quarter_ago"] - 1
        return move < 0 if abs(move) >= threshold else None

    return rule


def fade_both(w):
    """Bet against the move only when the last 15 minutes and hour agree."""
    quarter = w["reference"] >= w["quarter_ago"]
    hour = w["reference"] >= w["hour_ago"]
    return not quarter if quarter == hour else None


# Added after the first results, so their August to November figures are not a
# clean hold-out. Judge them on months after that.
MORE_RULES = {
    "fade move over 0.1%": fade_big(0.001),
    "fade move over 0.2%": fade_big(0.002),
    "fade move over 0.4%": fade_big(0.004),
    "fade when 15m and 1h agree": fade_both,
}


def trade_rate(windows, rule):
    """Win rate over the windows the rule trades, with a rough 95% margin."""
    calls = [(rule(w), w["up"]) for w in windows]
    results = [call == up for call, up in calls if call is not None]
    if not results:
        return math.nan, math.nan, 0
    rate = sum(results) / len(results)
    return rate, 2 * math.sqrt(0.25 / len(results)), len(results)


def report_more(windows, split):
    print("\nExtra rules (they skip windows that do not qualify)")
    for name, rule in MORE_RULES.items():
        for label, part in (
            ("earlier", [w for w in windows if w["start"] < split]),
            ("later", [w for w in windows if w["start"] >= split]),
        ):
            rate, margin, count = trade_rate(part, rule)
            print(f"  {name:28}{label:8}{rate:6.1%} +/- {margin:.1%}  ({count} trades)")


def month_of(w):
    return datetime.fromtimestamp(w["start"], timezone.utc).strftime("%Y-%m")


def walk_forward(windows, warm_up=3, least=500):
    """Each month, trade whichever rule did best on all earlier months."""
    rules = {**RULES, **MORE_RULES}
    months = sorted({month_of(w) for w in windows})
    rows = []
    for month in months[warm_up:]:
        past = [w for w in windows if month_of(w) < month]
        scores = {name: trade_rate(past, rule) for name, rule in rules.items()}
        eligible = [name for name, score in scores.items() if score[2] >= least]
        if not eligible:
            continue
        best = max(eligible, key=lambda name: scores[name][0])
        rate, _, count = trade_rate([w for w in windows if month_of(w) == month], rules[best])
        rows.append((month, best, scores[best][0], rate, count))
    return rows


def report_walk_forward(windows):
    print("\nPicking the best past rule each month")
    rows = walk_forward(windows)
    for month, name, before, after, count in rows:
        print(f"  {month}  {name:28}past {before:.1%}  that month {after:.1%}  ({count} trades)")
    trades = sum(r[4] for r in rows if r[4])
    if trades:
        overall = sum(r[3] * r[4] for r in rows if r[4]) / trades
        print(f"  Overall {overall:.1%} on {trades} trades; break-even {BREAK_EVEN:.1%}")


def win_rate(windows, rule):
    wins = sum(rule(w) == w["up"] for w in windows)
    return wins / len(windows), wins, len(windows)


def leader_table(windows, elapsed):
    """How often the side ahead after `elapsed` minutes goes on to win."""
    rows = []
    for low, high in ((0, 0.0005), (0.0005, 0.001), (0.001, 0.002), (0.002, math.inf)):
        wins = count = 0
        for w in windows:
            move = w["closes"][elapsed - 1] / w["reference"] - 1
            if low <= abs(move) < high:
                count += 1
                wins += (move >= 0) == w["up"]
        rows.append((low, high, wins / count if count else math.nan, count))
    return rows


def report(windows, split):
    early = [w for w in windows if w["start"] < split]
    late = [w for w in windows if w["start"] >= split]
    print(f"\n{len(early)} earlier windows, {len(late)} later windows (held back)")
    print(f"Break-even win rate at ${ENTRY_PRICE:.2f} plus fee: {BREAK_EVEN:.1%}\n")
    print(f"{'Rule, bought at the open':28}{'earlier':>9}{'later':>9}{'later P/L per contract':>25}")
    for name, rule in list(RULES.items()) + [("(control: see README)", CONTROL)]:
        first, second = win_rate(early, rule)[0], win_rate(late, rule)[0]
        print(f"{name:28}{first:9.1%}{second:9.1%}{second - BREAK_EVEN:+25.3f}")
    print("\nHow often the side ahead wins (later windows):")
    for elapsed in (5, 10, 13):
        print(f"  after {elapsed} minutes")
        for low, high, rate, count in leader_table(late, elapsed):
            size = f"{low:.2%} to {high:.2%}" if high < math.inf else f"{low:.2%} or more"
            print(f"    ahead by {size:16} {rate:6.1%}  ({count} windows)")


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--first", default="2025-12", help="first month, YYYY-MM")
    parser.add_argument("--last", default="2026-11", help="last month, YYYY-MM")
    parser.add_argument("--split", default="2026-08", help="first held-back month")
    parser.add_argument("--data", type=Path, default=Path.home() / ".kalshi" / "btc-data")
    args = parser.parse_args(argv)
    windows = build_windows(load(args.data, month_range(args.first, args.last)))
    split = datetime.strptime(args.split, "%Y-%m").replace(tzinfo=timezone.utc)
    report(windows, split.timestamp())
    report_more(windows, split.timestamp())
    report_walk_forward(windows)


if __name__ == "__main__":
    main()
