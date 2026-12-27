#!/usr/bin/env python3
"""Weekly version of the three boards: stocks, futures and weekly options.

Ratings from the last close before the week; in at the week's first open, out
at its last close. Option prices are MODELLED (Black-Scholes), not real quotes.
"""
from datetime import date
from math import erf, log, sqrt
import tech_board as tb
from variants import SECTORS, load, features

STOCKS = [s for v in SECTORS.values() for s in v.split()]
FUTURES = "GC=F SI=F HG=F PL=F CL=F BZ=F NG=F ZC=F ZW=F ZS=F KC=F SB=F ES=F NQ=F".split()
# leverage on futures; share of the account in stocks / futures margin / option premium
STYLE = {"Aggressive": dict(need=3, top=10, lev=5, mix=(0.5, 0.3, 0.2)),
         "Normal": dict(need=3, top=None, lev=2, mix=(0.7, 0.25, 0.05)),
         "Passive": dict(need=5, top=None, lev=1, mix=(0.9, 0.08, 0.02))}

voo = load("VOO")
data = {s: load(s) for s in STOCKS + FUTURES}
data = {s: {d: b for d, b in v.items() if min(b) > 0} for s, v in data.items()}
feats = {s: features(b) for s, b in data.items()}
cal = list(voo)
weeks = []
for d in cal:
    k = date.fromisoformat(d).isocalendar()[:2]
    if not weeks or weeks[-1][0] != k:
        weeks.append((k, []))
    weeks[-1][1].append(d)
weeks = [w for _, w in weeks]


def vol(s, day):
    days = list(data[s])
    i = days.index(day)
    r = [log(data[s][days[k]][3] / data[s][days[k - 1]][3]) for k in range(i - 19, i + 1)]
    m = sum(r) / 20
    return sqrt(sum((x - m) ** 2 for x in r) / 19 * 252)


def signals(syms, prev, st, two_sided):
    """[(symbol, +1 long or -1 short)] from the ratings at close prev."""
    have = [s for s in syms if prev in feats[s]]
    longs = sorted((s for s in have if feats[s][prev][0] >= st["need"]), key=lambda s: -feats[s][prev][2])
    shorts = sorted((s for s in have if feats[s][prev][0] <= -st["need"]), key=lambda s: feats[s][prev][2])
    out = [(s, 1) for s in longs[:st["top"]]]
    return out + [(s, -1) for s in shorts[:st["top"]]] if two_sided else out


def week(w, st, markup=1.15, spread=0.03):
    """Returns of the stock, futures and option pockets for one week."""
    prev = cal[cal.index(w[0]) - 1]
    live = lambda s: [d for d in w if d in data[s]]
    stk = []
    for s, _ in signals(STOCKS, prev, st, False):
        d = live(s)
        if d:
            stk.append(data[s][d[-1]][3] / data[s][d[0]][0] * 0.999 ** 2 - 1)
    fut = []
    for s, side in signals(FUTURES, prev, st, True):
        d = live(s)
        if d:
            move = side * (data[s][d[-1]][3] / data[s][d[0]][0] - 1)
            fut.append(st["lev"] * (move - 0.001))
    opt = []
    for s, side in signals(STOCKS, prev, st, True):
        d = live(s)
        if not d:
            continue
        spot, end = data[s][d[0]][0], data[s][d[-1]][3]
        sd = vol(s, prev) * markup * sqrt(len(d) / 252)
        premium = spot * erf(sd / 2 / sqrt(2))  # at-the-money, zero interest rate
        if premium <= 0:
            continue
        payoff = max(side * (end - spot), 0)
        opt.append(payoff * (1 - spread) / (premium * (1 + spread)) - 1)
    mean = lambda x: sum(x) / len(x) if x else 0.0
    return mean(stk), mean(fut), mean(opt)


def run(curve):
    v, peak, dd = 1.0, 1.0, 0.0
    for r in curve:
        v *= max(0.0, 1 + r)
        peak = max(peak, v)
        dd = min(dd, v / peak - 1)
    return f"$10k->{10000 * v:>10,.0f}  drop {dd * 100:6.1f}%"


start = next(i for i, w in enumerate(weeks) if w[0] >= cal[-126])
periods = {"last 6 months": weeks[start:], "5 years before": weeks[start - 260:start]}
for label, ws in periods.items():
    print(f"\n== {label}: {ws[0][0]} to {ws[-1][-1]}, {len(ws)} weeks")
    print(f"   VOO held        {run([voo[w[-1]][3] / voo[cal[cal.index(w[0]) - 1]][3] - 1 for w in ws])}")
    for name, st in STYLE.items():
        rows = [week(w, st) for w in ws]
        print(f"{name}")
        for k, part in enumerate(("stocks only", "futures only", "options only")):
            print(f"   {part:15} {run([r[k] for r in rows])}  worst week {min(r[k] for r in rows) * 100:.0f}%")
        print(f"   {'blended':15} {run([sum(m * x for m, x in zip(st['mix'], r)) for r in rows])}")
        cheap = [week(w, st, 1.0, 0.0) for w in ws]
        print(f"   {'options, no markup or spread':15} {run([r[2] for r in cheap])}")
last = cal[-1]
for name, st in STYLE.items():
    print(name, "futures now:", " ".join(("long " if d > 0 else "short ") + s for s, d in signals(FUTURES, last, st, True)) or "none")
