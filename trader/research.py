#!/usr/bin/env python3
"""(1) Pick a rule on 2018-2022, judge it on 2023-2026. (2) Stress-test the aggressive futures result.

Needs numpy and pandas. Ten years of daily Yahoo data.
"""
import random
from datetime import date
import numpy as np
import pandas as pd
import tech_board as tb
from variants import SECTORS, load, features

STOCKS = [s for v in SECTORS.values() for s in v.split()]
FUTURES = "GC=F SI=F HG=F PL=F CL=F BZ=F NG=F ZC=F ZW=F ZS=F KC=F SB=F ES=F NQ=F".split()
data = {s: load(s) for s in STOCKS + FUTURES + ["VOO"]}
data = {s: {d: b for d, b in v.items() if min(b) > 0} for s, v in data.items()}
feats = {s: features(b) for s, b in data.items()}
cal = list(data["VOO"])
frame = lambda k, syms: pd.DataFrame({s: {d: b[k] for d, b in data[s].items()} for s in syms}).reindex(cal)
O, C = frame(0, STOCKS), frame(3, STOCKS)
vo, vc = frame(0, ["VOO"])["VOO"], frame(3, ["VOO"])["VOO"]
SCORE = pd.DataFrame({s: {d: f[0] for d, f in feats[s].items()} for s in STOCKS}).reindex(cal)
ret1 = C.pct_change(fill_method=None)
vol60 = ret1.rolling(60).std()
trend = vc > vc.rolling(200).mean()
months = [i for i in range(1, len(cal)) if cal[i][:7] != cal[i - 1][:7]]  # first day of each month

# ---------- part 1: rules ----------
def chooser(kind, lookback=None, n=None, filt=False):
    def pick(i):  # weights from data up to day i
        if filt and not trend.iloc[i]:
            return {}
        if kind == "mom":
            score = (C.iloc[i - 21] / C.iloc[i - lookback] - 1).dropna().nlargest(n).index
        elif kind == "lowvol":
            score = vol60.iloc[i].dropna().nsmallest(n).index
        elif kind == "board":
            score = SCORE.iloc[i][SCORE.iloc[i] >= 3].index
        elif kind == "all":
            score = C.iloc[i].dropna().index
        return {s: 1 / len(score) for s in score}
    return pick


def simulate(pick, start, end):
    """Monthly rebalance at the open after the signal; 0.1% on every dollar traded."""
    rebal = [i for i in months if start <= cal[i] <= end]
    cash, held, curve = 1.0, {}, []
    last = {}
    for i in range(rebal[0], len(cal)):
        if cal[i] > end:
            break
        o = {s: (O[s].iat[i] if O[s].iat[i] == O[s].iat[i] else last.get(s)) for s in held}
        if i in rebal:
            weights = {s: w for s, w in pick(i - 1).items() if O[s].iat[i] == O[s].iat[i]}
            now = {s: n * o[s] for s, n in held.items()}
            total = cash + sum(now.values())
            turn = sum(abs(weights.get(s, 0) * total - now.get(s, 0)) for s in set(weights) | set(now))
            total -= 0.001 * turn
            held = {s: w * total / O[s].iat[i] for s, w in weights.items()}
            cash = total * (1 - sum(weights.values()))
        for s in held:
            if C[s].iat[i] == C[s].iat[i]:
                last[s] = C[s].iat[i]
        curve.append(cash + sum(n * last[s] for s, n in held.items()))
    return pd.Series(curve, index=cal[rebal[0]:rebal[0] + len(curve)])


def voo_curve(start, end, filt=False):
    idx = [i for i, d in enumerate(cal) if start <= d <= end]
    v, out, inside = 1.0, [], False
    for i in idx:
        want = bool(trend.iloc[i - 1]) if filt else True
        if want and not inside:
            v *= 0.999 * vc.iat[i] / vo.iat[i]
        elif want:
            v *= vc.iat[i] / vc.iat[i - 1]
        elif inside:
            v *= 0.999 * vo.iat[i] / vc.iat[i - 1]
        inside = want
        out.append(v)
    return pd.Series(out, index=[cal[i] for i in idx])


def stats(c):
    years = len(c) / 252
    r = c.pct_change().dropna()
    return (c.iloc[-1] ** (1 / years) - 1) * 100, (c / c.cummax().clip(lower=1) - 1).min() * 100, r.mean() / r.std() * 252 ** 0.5


RULES = {}
for lb in (126, 252):
    for n in (10, 20, 30):
        for f in (False, True):
            RULES[f"momentum {lb // 21}m top {n}{' +trend' if f else ''}"] = chooser("mom", lb, n, f)
RULES["board Buy list"] = chooser("board")
RULES["board Buy list +trend"] = chooser("board", filt=True)
RULES["calmest 20"] = chooser("lowvol", n=20)
RULES["calmest 30"] = chooser("lowvol", n=30)
TRAIN, TEST = ("2018-01-01", "2022-12-31"), ("2023-01-01", "2099-01-01")
res = {n: (stats(simulate(p, *TRAIN)), stats(simulate(p, *TEST))) for n, p in RULES.items()}
res["VOO above 200-day, else cash"] = (stats(voo_curve(*TRAIN, True)), stats(voo_curve(*TEST, True)))
bench = {"Hold VOO": (stats(voo_curve(*TRAIN)), stats(voo_curve(*TEST))),
         "All 130, equal": (stats(simulate(chooser("all"), *TRAIN)), stats(simulate(chooser("all"), *TEST)))}
print("RULES  (per year %, worst drop %, sharpe): train 2018-22 | test 2023-26")
for n, (a, b) in sorted(res.items(), key=lambda kv: -kv[1][0][2]) + list(bench.items()):
    print(f"{n:30} {a[0]:+6.1f} {a[1]:6.1f} {a[2]:.2f} | {b[0]:+6.1f} {b[1]:6.1f} {b[2]:.2f}")
best = max(res, key=lambda n: res[n][0][2])
print("CHOSEN on train:", best)
for k, name in ((0, "train"), (1, "test")):
    print(f"{name}: {sum(v[k][0] > bench['Hold VOO'][k][0] for v in res.values())} of {len(res)} beat VOO; "
          f"{sum(v[k][0] > bench['All 130, equal'][k][0] for v in res.values())} beat holding all 130")

# ---------- part 2: futures stress ----------
weeks = []
for d in cal:
    k = date.fromisoformat(d).isocalendar()[:2]
    if not weeks or weeks[-1][0] != k:
        weeks.append((k, []))
    weeks[-1][1].append(d)
weeks = [w for _, w in weeks][60:]  # ratings need about a year of history
legs = []  # per week: [(symbol, side, move open->close, worst move during week)]
for w in weeks:
    prev = cal[cal.index(w[0]) - 1]
    row = []
    have = [s for s in FUTURES if prev in feats[s]]
    # as in weekly.py: at most 10 longs and 10 shorts, strongest 6-month move first
    longs = sorted((s for s in have if feats[s][prev][0] >= 3), key=lambda s: -feats[s][prev][2])[:10]
    shorts = sorted((s for s in have if feats[s][prev][0] <= -3), key=lambda s: feats[s][prev][2])[:10]
    for s in longs + shorts:
        f = feats[s].get(prev)
        days = [d for d in w if d in data[s]]
        if not days:
            continue
        side = 1 if f[0] > 0 else -1
        entry = data[s][days[0]][0]
        worst = min(side * (data[s][d][2 if side > 0 else 1] / entry - 1) for d in days)
        row.append((s, side, data[s][days[-1]][3] / entry - 1, worst))
    legs.append(row)


def weekly(row, lev=5, cost=0.001, drop=(), sides=(1, -1)):
    r = [lev * (side * move - cost) for s, side, move, _ in row if s not in drop and side in sides]
    return max(-1.0, sum(r) / len(r)) if r else 0.0


def money(rs):
    v = peak = 1.0
    dd = 0.0
    for r in rs:
        v *= 1 + r
        peak = max(peak, v)
        dd = min(dd, v / peak - 1)
    return f"${10000 * v:>9,.0f} drop {dd * 100:5.0f}%"


start = next(i for i, w in enumerate(weeks) if w[0] >= cal[-126])
six = legs[start:]
print(f"\nFUTURES aggressive, {weeks[start][0]}..{cal[-1]}: {money([weekly(r) for r in six])}")
for lev in (1, 2, 3, 5):
    print(f"  leverage {lev}: 6mo {money([weekly(r, lev) for r in six])} | all {len(legs)} weeks {money([weekly(r, lev) for r in legs])}")
for c in (0.002, 0.005):
    print(f"  cost {c * 100:.1f}% per round trip: {money([weekly(r, cost=c) for r in six])}")
rs = sorted((weekly(r) for r in six), reverse=True)
for k in (1, 3, 5):
    print(f"  without the best {k} weeks: {money(rs[k:])}")
print(f"  longs only {money([weekly(r, sides=(1,)) for r in six])} | shorts only {money([weekly(r, sides=(-1,)) for r in six])}")
without = sorted(FUTURES, key=lambda s: np.prod([1 + weekly(r, drop=(s,)) for r in six]))
for s in without[:3]:
    print(f"  without {s}: {money([weekly(r, drop=(s,)) for r in six])}")
intraweek = [sum(5 * w for *_, w in r) / len(r) for r in six if r]
print(f"  worst point inside a week (position value): {min(intraweek) * 100:.0f}% ; weeks dipping past -15%: {sum(x < -.15 for x in intraweek)} of {len(six)}")
all_r = [weekly(r) for r in legs]
roll = [np.prod([1 + x for x in all_r[i:i + 26]]) - 1 for i in range(len(all_r) - 25)]
gain = np.prod([1 + weekly(r) for r in six]) - 1
print(f"  26-week windows since {weeks[0][0][:4]}: median {np.median(roll) * 100:+.0f}%, as good as this one {np.mean([x >= gain for x in roll]) * 100:.0f}%, lost over half {np.mean([x < -.5 for x in roll]) * 100:.0f}%, lost money {np.mean([x < 0 for x in roll]) * 100:.0f}%")
random.seed(1)
sims = []
for _ in range(5000):  # same number of positions each week, random market and direction
    v = 1.0
    for w, r in zip(weeks[start:], six):
        pool = []
        for s in FUTURES:
            days = [d for d in w if d in data[s]]
            if days:
                pool.append(data[s][days[-1]][3] / data[s][days[0]][0] - 1)
        fake = [("", random.choice((1, -1)), m, 0) for m in random.sample(pool, min(len(r), len(pool)))]
        v *= 1 + weekly(fake)
    sims.append(v - 1)
print(f"  random picks with the same bet sizes did as well {np.mean([x >= gain for x in sims]) * 100:.1f}% of the time")
jumps = sorted(((abs(data[s][d][0] / data[s][p][3] - 1), s, d) for s in FUTURES for p, d in zip(list(data[s]), list(data[s])[1:]) if d >= weeks[start][0]), reverse=True)[:5]
print("  biggest overnight jumps in the 6 months (possible contract rolls):", [(s, d, f"{j * 100:.0f}%") for j, s, d in jumps])
