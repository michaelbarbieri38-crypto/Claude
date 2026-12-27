#!/usr/bin/env python3
"""Paper-only forward test from START, with rules frozen on 2026-12-27. No orders are placed.

Nothing is saved between runs: results are replayed from real prices since START,
so do not change the rules below (that would rewrite the record).
"""
import time
from datetime import date, datetime
import tech_board as tb
from variants import SECTORS, features

START = "2026-12-28"
STOCKS = [s for v in SECTORS.values() for s in v.split()]
FUTURES = "GC=F SI=F HG=F PL=F CL=F BZ=F NG=F ZC=F ZW=F ZS=F KC=F SB=F ES=F NQ=F".split()


def load(sym):
    res = tb.fetch(sym, "2y")
    if not res:
        return {}
    q = res["indicators"]["quote"][0]
    time.sleep(0.1)
    return {datetime.fromtimestamp(t, tb.NY).date().isoformat(): (o, h, l, c)
            for t, o, h, l, c in zip(res["timestamp"], q["open"], q["high"], q["low"], q["close"])
            if None not in (o, h, l, c) and min(o, h, l, c) > 0}


def replay(data, feats, cal):
    """{name: account value from $10,000} using the sessions from START to the latest."""
    days = [d for d in cal if d >= START]
    prev_of = lambda d: cal[cal.index(d) - 1]
    weeks = {}
    for d in days:
        weeks.setdefault(date.fromisoformat(d).isocalendar()[:2], []).append(d)

    def picks(syms, prev, sign, top=None):
        got = [s for s in syms if prev in feats[s] and sign * feats[s][prev][0] >= 3]
        return sorted(got, key=lambda s: -sign * feats[s][prev][2])[:top]

    fut = board = 10000.0
    for w in weeks.values():
        prev = prev_of(w[0])
        move = lambda s: [d for d in w if d in data[s]]
        f = [5 * (side * (data[s][move(s)[-1]][3] / data[s][move(s)[0]][0] - 1) - 0.001)
             for side in (1, -1) for s in picks(FUTURES, prev, side, 10) if move(s)]
        b = [data[s][move(s)[-1]][3] / data[s][move(s)[0]][0] * 0.999 ** 2 - 1
             for s in picks(STOCKS, prev, 1) if move(s)]
        fut *= max(0.0, 1 + (sum(f) / len(f) if f else 0))
        board *= 1 + (sum(b) / len(b) if b else 0)

    cash, held, last = 10000.0, {}, {}
    month = None
    for d in days:
        if d[:7] != month:  # first session tracked, then the first of each month
            month = d[:7]
            i = cal.index(d) - 1
            gain = {s: data[s][cal[i - 21]][3] / data[s][cal[i - 252]][3] - 1
                    for s in STOCKS if cal[i - 21] in data[s] and cal[i - 252] in data[s]}
            want = [s for s in sorted(gain, key=gain.get, reverse=True) if d in data[s]][:10]
            now = {s: n * (data[s][d][0] if d in data[s] else last[s]) for s, n in held.items()}
            total = cash + sum(now.values())
            each = total / len(want) if want else 0
            total -= 0.001 * sum(abs((each if s in want else 0) - now.get(s, 0)) for s in set(want) | set(now))
            held = {s: total / len(want) / data[s][d][0] for s in want}
            cash = 0.0 if want else total
        for s in held:
            if d in data[s]:
                last[s] = data[s][d][3]
    mom = cash + sum(n * last[s] for s, n in held.items())
    voo = 10000 * 0.999 * data["VOO"][days[-1]][3] / data["VOO"][days[0]][0]
    return {"Strongest 10 (12-month), monthly": mom, "Board Buy list, weekly": board,
            "Futures at 5x, weekly": fut, "Hold VOO": voo}


def section(today):
    """HTML for the board. today is an ISO date."""
    head = "<h2>Paper test (no real money)</h2>"
    about = (f"<p><small>$10,000 each from {START}, rules fixed in advance, trading costs included, open positions at the latest price. "
             "Futures at 5x can lose more than shown between updates; margin calls are not modelled.</small></p>")
    if today < START:
        return head + f"<p>Starts Monday, {START}.</p>" + about
    try:
        data = {s: load(s) for s in STOCKS + FUTURES + ["VOO"]}
        missing = [s for s, v in data.items() if not v]
        if len(missing) > 7 or "VOO" in missing:
            raise RuntimeError(f"{len(missing)} symbols had no data")
        cal = list(data["VOO"])
        if cal[-1] < START:
            return head + f"<p>Waiting for the first prices of {START}.</p>" + about
        values = replay(data, {s: features(v) for s, v in data.items()}, cal)
    except Exception as e:
        print(f"paper test not updated: {e!r}")
        return head + "<p>Could not be updated on this run.</p>" + about
    rows = "".join(f'<tr><td>{n}</td><td>${v:,.0f}</td><td>{v / 100 - 100:+.1f}%</td></tr>' for n, v in values.items())
    note = f"<p><small>{len(missing)} symbols had no data.</small></p>" if missing else ""
    print("paper:", {n: round(v) for n, v in values.items()})
    return (head + f'<table style="width:100%;text-align:left"><tr><th>Rule</th><th>Value</th><th>Change</th></tr>{rows}</table>'
            f"<p><small>Through {cal[-1]}.</small></p>" + note + about)
