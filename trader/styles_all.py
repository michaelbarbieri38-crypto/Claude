#!/usr/bin/env python3
"""The three board styles over every US-listed stock: styles_all.py BARS.pkl

Same rules as styles.py. A stock can be bought only if, at the signal's close,
it cost $5+ and averaged $10M+ traded over 20 days. Writes styles_all.html.
"""
import json, pickle, sys
import numpy as np
import pandas as pd

bars, failed = pickle.load(open(sys.argv[1], "rb"))
vdays, va = bars.pop("VOO")
cal = list(vdays)
at = {d: i for i, d in enumerate(cal)}
syms = sorted(bars)
T, N = len(cal), len(syms)
O, C, SCORE, GAIN = (np.full((T, N), np.nan) for _ in range(4))
OK = np.zeros((T, N), bool)

for j, s in enumerate(syms):
    days, a = bars[s]
    keep = np.array([d in at for d in days], bool)
    if not keep.any():
        continue
    idx = np.array([at[d] for d in days[keep]])
    o, h, l, c, v = a[keep].T
    c_ = pd.Series(c)
    O[idx, j], C[idx, j] = o, c
    if len(c) < 200:
        continue
    macd = c_.ewm(span=12, adjust=False).mean() - c_.ewm(span=26, adjust=False).mean()
    hist = macd - macd.ewm(span=9, adjust=False).mean()
    chg = c_.diff().fillna(0)
    up = chg.clip(lower=0).ewm(alpha=1 / 14, adjust=False).mean()
    down = (-chg).clip(lower=0).ewm(alpha=1 / 14, adjust=False).mean()
    rsi = (100 - 100 / (1 + up / down.replace(0, np.nan))).fillna(100)
    s20, s50, s200 = (c_.rolling(k).mean() for k in (20, 50, 200))
    pm = lambda cond: np.where(cond, 1, -1)
    score = (pm(c_ > s20) + pm(c_ > s50) + pm(s50 > s200) + pm(hist > 0)
             + np.where(rsi > 75, 0, pm(rsi > 50))).astype(float)
    score[:199] = np.nan
    SCORE[idx, j] = score
    GAIN[idx, j] = c_ / c_.shift(126) - 1
    dollars = pd.Series(c * v).rolling(20).mean()
    OK[idx, j] = (c >= 5) & (dollars >= 1e7).to_numpy() & ~np.isnan(score)

vo, vc = va[:, 0], va[:, 3]


def sleeves(i0, i1, buy, sell, park):
    """Equal money for each stock tradable at the start; idle cash optionally in VOO."""
    live = np.where(OK[i0 - 1] & ~np.isnan(O[i0]))[0]
    o, c, sc, ok = O[:, live], C[:, live], SCORE[:, live], OK[:, live]
    cash, sh, last = np.ones(len(live)), np.zeros(len(live)), o[i0].copy()
    curve, trades = [], 0
    for t in range(i0, i1):
        flat = sh == 0
        if park and t > i0:
            cash[flat] *= vo[t] / vc[t - 1]
        f = sc[t - 1]
        can = ~np.isnan(o[t]) & ~np.isnan(f)
        b = can & flat & (f >= buy) & ok[t - 1]
        s = can & ~flat & (f <= sell)
        sh[b], cash[b] = cash[b] * 0.999 / o[t, b], 0
        cash[s], sh[s] = sh[s] * o[t, s] * 0.999, 0
        trades += int(b.sum() + s.sum())
        if park:
            cash[sh == 0] *= vc[t] / vo[t]
        last = np.where(np.isnan(c[t]), last, c[t])
        curve.append(float(np.mean(cash + sh * last)))
    return curve, trades, len(live)


def hold_all(i0, i1):
    live = np.where(OK[i0 - 1] & ~np.isnan(O[i0]))[0]
    c = pd.DataFrame(C[i0:i1][:, live]).ffill().to_numpy()
    return list((c / O[i0, live]).mean(axis=1) * 0.999), len(live), len(live)


def picks(t, n=10):
    """Indexes of the Buy-rated tradable stocks with the best 6-month gain at close t."""
    who = np.where(OK[t] & (SCORE[t] >= 3) & ~np.isnan(GAIN[t]))[0]
    return who[np.argsort(-GAIN[t, who], kind="stable")][:n]


def aggressive(i0, i1):
    cash, held, curve, trades = 1.0, {}, [], 0
    last = {}
    gains = {}  # profit or loss by stock, to show how concentrated the result is
    for t in range(i0, i1):
        price = lambda j: O[t, j] if not np.isnan(O[t, j]) else last[j]
        for j, n in held.items():
            gains[j] = gains.get(j, 0) + n * (price(j) - last[j])
        if (t - i0) % 5 == 0:
            want = [j for j in picks(t - 1) if not np.isnan(O[t, j])]
            now = {j: n * price(j) for j, n in held.items()}
            total = cash + sum(now.values())
            each = total / len(want) if want else 0
            turn = sum(abs((each if j in want else 0) - now.get(j, 0)) for j in set(want) | set(now))
            trades += len(set(want) ^ set(now))
            total -= turn * 0.001
            held = {j: total / len(want) / O[t, j] for j in want}
            cash = 0.0 if want else total
        for j, n in held.items():
            was = price(j)
            if not np.isnan(C[t, j]):
                last[j] = C[t, j]
            gains[j] = gains.get(j, 0) + n * (last[j] - was)
        curve.append(cash + sum(n * last[j] for j, n in held.items()))
    return curve, trades, gains


def voo_hold(i0, i1):
    return list(vc[i0:i1] / vo[i0] * 0.999), 1, 1


STYLES = {"Aggressive": aggressive,
          "Normal": lambda a, b: sleeves(a, b, 3, -3, False),
          "Passive": lambda a, b: sleeves(a, b, 3, -5, True),
          "Every stock, held": hold_all,
          "VOO": voo_hold}


def stats(c):
    peak = np.maximum.accumulate(np.maximum(c, 1))
    return (c[-1] - 1) * 100, min(0, (np.array(c) / peak - 1).min()) * 100


recent = (T - 126, T)
past = [(T - 126 * (k + 1), T - 126 * k) for k in range(10, 0, -1)]
if past[0][0] < 200:
    sys.exit("not enough history")
res = {n: f(*recent) for n, f in STYLES.items()}
hist = {n: [stats(f(*p)[0]) for p in past] for n, f in STYLES.items()}
summary = {}
for n, h in hist.items():
    growth = np.prod([1 + r / 100 for r, _ in h])
    beat = sum(r > v for (r, _), (v, _) in zip(h, hist["VOO"]))
    summary[n] = ((growth ** 0.2 - 1) * 100, min(d for _, d in h), beat)
    print(f"{n:18} 6mo {stats(res[n][0])[0]:+.1f}% drop {stats(res[n][0])[1]:.1f}% trades {res[n][1]} | 5y/yr {summary[n][0]:+.1f}% drop {summary[n][1]:.1f}% beat VOO {beat}/10")
    print("     by half-year:", " ".join(f"{r:+.0f}" for r, _ in h))
dates = cal[T - 126:]
print("tradable at start:", res["Normal"][2], "| priced:", N, "| failed:", len(failed), "|", dates[0], dates[-1])
top = sorted(res["Aggressive"][2].items(), key=lambda kv: kv[1])
print("aggressive worst:", [(syms[j], round(g * 100, 1)) for j, g in top[:5]])
print("aggressive best:", [(syms[j], round(g * 100, 1)) for j, g in top[-5:]])
now = [syms[j] for j in picks(T - 1)]
print("aggressive picks now:", now)

colors = {"Aggressive": "#eb6834", "Normal": "#2a78d6", "Passive": "#1baf7a", "Every stock, held": "#8a6bd1", "VOO": "var(--ink2)"}
vals = [v for n in res for v in res[n][0]] + [1]
lo, hi = min(vals), max(vals)
pad = (hi - lo) * .05
lo, hi = lo - pad, hi + pad
X = lambda i: 36 + i / 125 * 318
Y = lambda v: 8 + (hi - v) / (hi - lo) * 190
step = 50 if hi - lo > 2 else 20 if hi - lo > .8 else 10 if hi - lo > .3 else 5
grid = "".join(f'<line x1="36" x2="354" y1="{Y(1+p/100):.1f}" y2="{Y(1+p/100):.1f}" stroke="var(--line)"/><text x="32" y="{Y(1+p/100)+4:.1f}" text-anchor="end" font-size="10" fill="var(--ink2)">{p:+d}%</text>'
               for p in range(-100, 1001, step) if lo <= 1 + p / 100 <= hi)
lines = "".join(f'<polyline fill="none" stroke="{colors[n]}" stroke-width="2" points="' + " ".join(f"{X(i):.1f},{Y(v):.1f}" for i, v in enumerate(res[n][0])) + '"/>' for n in res)
key = "".join(f'<span class="k" style="background:{c}"></span>{n} ' for n, c in colors.items())
import tech_board as tb
css = tb.PAGE.split("<style>")[1].split("</style>")[0]
r1 = "".join(f"<tr><td>{n}</td><td>{stats(res[n][0])[0]:+.1f}%</td><td>{stats(res[n][0])[1]:.1f}%</td></tr>" for n in res)
r2 = "".join(f"<tr><td>{n}</td><td>{s[0]:+.1f}%</td><td>{s[1]:.1f}%</td><td>{'-' if n == 'VOO' else f'{s[2]} of 10'}</td></tr>" for n, s in summary.items())
series = json.dumps([[round((v - 1) * 100, 1) for v in res[n][0]] for n in res])
open(__file__.replace(".py", ".html"), "w").write(
    '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>All-Stock Board Test</title>'
    '<meta name="claude:search" content="Aggressive, normal and passive rule-based stock strategies replayed over US-listed stocks for six months, compared with holding the VOO index fund. A line chart and tables.">'
    f"<style>{css}svg{{width:100%;height:auto;display:block;touch-action:pan-y}}table{{border-collapse:collapse;width:100%;font-size:13px;font-variant-numeric:tabular-nums}}"
    "td,th{padding:5px 3px;text-align:right;border-bottom:1px solid var(--line)}td:first-child,th:first-child{text-align:left}.k{display:inline-block;width:14px;height:3px;vertical-align:middle;margin:0 5px 0 4px}</style></head><body><main>"
    f"<h1>All-Stock Board Test</h1><p><b>{dates[0]} to {dates[-1]}</b> &middot; {N:,} US-listed stocks and ADRs priced, {res['Normal'][2]:,} tradable at the start &middot; simulated, not real trades</p>"
    f"<p>{key}</p><svg viewBox='0 0 360 214'>{grid}{lines}<line id='x' y1='8' y2='198' stroke='var(--ink2)' visibility='hidden'/>"
    f"<text x='36' y='210' font-size='10' fill='var(--ink2)'>{dates[0]}</text><text x='354' y='210' text-anchor='end' font-size='10' fill='var(--ink2)'>{dates[-1]}</text></svg><small id='o'>Touch the chart to see a day.</small>"
    f"<h2>Last six months</h2><table><tr><th>Version</th><th>Return</th><th>Worst drop</th></tr>{r1}</table>"
    f"<h2>The five years before</h2><table><tr><th>Version</th><th>Per year</th><th>Worst drop*</th><th>Half-years beating VOO</th></tr>{r2}</table><p><small>*Worst drop inside any one half-year.</small></p>"
    f"<h2>Aggressive picks, {dates[-1]} close</h2><p>{', '.join(now)}</p>"
    "<h2>Read this before trusting it</h2><p>Only companies still listed today are included. Those that went bankrupt or were delisted are missing, which flatters every version except VOO, especially further back. "
    "A stock is bought only if it cost $5 or more and averaged $10 million traded a day. Trades cost 0.1% each; small stocks often cost more. Dividends and taxes are left out. OTC and foreign-listed shares are not included. Not financial advice.</p></main>"
    f"<script>const D={json.dumps(dates)},V={series},L={json.dumps(list(res))},s=document.querySelector('svg'),x=document.getElementById('x'),o=document.getElementById('o');"
    "const f=e=>{const r=s.getBoundingClientRect(),i=Math.max(0,Math.min(D.length-1,Math.round(((e.clientX-r.left)/r.width*360-36)/318*(D.length-1)))),p=36+i/(D.length-1)*318;"
    "x.setAttribute('x1',p);x.setAttribute('x2',p);x.setAttribute('visibility','visible');o.textContent=D[i]+': '+L.map((n,k)=>n+' '+V[k][i]+'%').join(', ')};s.addEventListener('pointermove',f);s.addEventListener('pointerdown',f)</script></body></html>")
