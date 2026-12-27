#!/usr/bin/env python3
"""Monthly rotation between broad funds: choose a rule on 2008-2016, judge it on 2017-2026.

Funds that existed throughout, so no hand-picked winners. Prices include
dividends. Signals use a month's last close; trades fill at the next open, 0.1%.
Needs numpy and pandas.
"""
import json, time, urllib.request
from datetime import datetime
import numpy as np
import pandas as pd
import tech_board as tb

SECTORS = "XLK XLF XLE XLV XLI XLY XLP XLU XLB".split()
OTHER = "SPY QQQ IWM EFA EEM TLT IEF GLD VNQ SHY".split()


def load(sym):
    url = f"https://query2.finance.yahoo.com/v8/finance/chart/{sym}?period1=1136073600&period2={int(time.time())}&interval=1d"
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
    with urllib.request.urlopen(req, timeout=30) as r:
        res = json.load(r)["chart"]["result"][0]
    q = res["indicators"]["quote"][0]
    df = pd.DataFrame({"o": q["open"], "c": q["close"], "a": res["indicators"]["adjclose"][0]["adjclose"]},
                      index=[datetime.fromtimestamp(t, tb.NY).date().isoformat() for t in res["timestamp"]]).dropna()
    time.sleep(0.3)
    return pd.DataFrame({"o": df.o * df.a / df.c, "c": df.a})


data = {s: load(s) for s in SECTORS + OTHER}
cal = data["SPY"].index
O = pd.DataFrame({s: d.o for s, d in data.items()}).reindex(cal).ffill()
C = pd.DataFrame({s: d.c for s, d in data.items()}).reindex(cal).ffill()
firsts = [i for i in range(253, len(cal)) if cal[i][:7] != cal[i - 1][:7]]
sma200 = C.rolling(200).mean()


def momentum(universe, months, n, trend=None, safe="IEF"):
    """Top n funds by past return. trend: 'own' or 'spy' 200-day filter; failures go to `safe`."""
    def pick(i):
        gain = (C[universe].iloc[i] / C[universe].iloc[i - 21 * months] - 1).nlargest(n)
        w = {}
        for s in gain.index:
            ok = trend is None or (C.SPY.iat[i] > sma200.SPY.iat[i] if trend == "spy" else C[s].iat[i] > sma200[s].iat[i])
            t = s if ok else safe
            w[t] = w.get(t, 0) + 1 / n
        return w
    return pick


fixed = lambda w: lambda i: w
RULES = {}
for months in (3, 6, 12):
    for n in (2, 3):
        for trend in (None, "own", "spy"):
            tag = {None: "", "own": " +own trend", "spy": " +SPY trend"}[trend]
            RULES[f"sectors {months}m top {n}{tag}"] = momentum(SECTORS, months, n, trend)
            RULES[f"assets {months}m top {n}{tag}"] = momentum("SPY QQQ IWM EFA EEM TLT GLD VNQ".split(), months, n, trend, "SHY")
for s in ("SPY", "QQQ"):
    RULES[f"{s} above 200-day, else bonds"] = lambda i, s=s: {s if C[s].iat[i] > sma200[s].iat[i] else "IEF": 1.0}
BENCH = {"Hold SPY (S&P 500)": fixed({"SPY": 1.0}), "60% SPY / 40% bonds": fixed({"SPY": .6, "IEF": .4}),
         "All 9 sectors, equal": fixed({s: 1 / 9 for s in SECTORS})}


def simulate(pick, start, end):
    rebal = {i for i in firsts if start <= cal[i] <= end}
    cash, held, curve = 1.0, {}, []
    for i in range(min(rebal), len(cal)):
        if cal[i] > end:
            break
        if i in rebal:
            w = pick(i - 1)
            now = {s: n * O[s].iat[i] for s, n in held.items()}
            total = cash + sum(now.values())
            total -= 0.001 * sum(abs(w.get(s, 0) * total - now.get(s, 0)) for s in set(w) | set(now))
            held, cash = {s: x * total / O[s].iat[i] for s, x in w.items()}, 0.0
        curve.append(cash + sum(n * C[s].iat[i] for s, n in held.items()))
    return pd.Series(curve)


def stats(c):
    r = c.pct_change().dropna()
    return ((c.iloc[-1] ** (252 / len(c)) - 1) * 100, (c / c.cummax().clip(lower=1) - 1).min() * 100, r.mean() / r.std() * 252 ** .5)


TRAIN, TEST = ("2008-01-01", "2016-12-31"), ("2017-01-01", "2099-01-01")
res = {n: (stats(simulate(p, *TRAIN)), stats(simulate(p, *TEST))) for n, p in {**RULES, **BENCH}.items()}
line = lambda n: "{:32}{:+6.1f}{:7.1f}{:6.2f} |{:+6.1f}{:7.1f}{:6.2f}".format(n, *res[n][0], *res[n][1])
print("per year %, worst drop %, sharpe: chosen on 2008-16 | judged on 2017-26   ends", cal[-1])
ranked = sorted(RULES, key=lambda n: -res[n][0][2])
for n in ranked[:5] + list(BENCH):
    print(line(n))
spy = res["Hold SPY (S&P 500)"]
for k, name in ((0, "2008-16"), (1, "2017-26")):
    print(f"{name}: of {len(RULES)} rules, {sum(res[n][k][0] > spy[k][0] for n in RULES)} beat SPY on return, "
          f"{sum(res[n][k][2] > spy[k][2] for n in RULES)} on return per unit of risk")
