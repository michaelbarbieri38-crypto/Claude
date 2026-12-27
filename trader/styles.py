#!/usr/bin/env python3
"""Aggressive, normal and passive versions of the board, against holding VOO.

Signals use one day's close; trades fill at the next open with 0.1% cost.
Writes styles.html.
"""
import json
from datetime import datetime
import tech_board as tb
from variants import SECTORS, load, features

voo = load("VOO")
data = {s: load(s) for v in SECTORS.values() for s in v.split()}
feats = {s: features(b) for s, b in data.items()}
cal = list(voo)


def sleeves(days, buy, sell, park):
    """Equal money per stock. Buy at score >= buy, sell at score <= sell; idle cash optionally in VOO."""
    first = cal.index(days[0])
    live = [s for s in data if days[0] in data[s] and cal[first - 1] in feats[s]]
    st = {s: [1.0, 0.0, data[s][days[0]][0]] for s in live}  # cash, shares, last close
    curve, trades = [], 0
    for i, day in enumerate(days):
        prev = cal[first + i - 1]
        vo, vc = voo[day][0], voo[day][3]
        total = 0.0
        for s in live:
            x = st[s]
            if park and i and not x[1]:
                x[0] *= vo / voo[prev][3]  # overnight
            bar, f = data[s].get(day), feats[s].get(prev)
            if bar and f:
                if not x[1] and f[0] >= buy:
                    x[0], x[1] = 0.0, x[0] * 0.999 / bar[0]
                    trades += 1
                elif x[1] and f[0] <= sell:
                    x[0], x[1] = x[1] * bar[0] * 0.999, 0.0
                    trades += 1
            if park and not x[1]:
                x[0] *= vc / vo  # during the day
            if bar:
                x[2] = bar[3]
            total += x[0] + x[1] * x[2]
        curve.append(total / len(live))
    return curve, trades


def picks(day, n=10):
    """The Buy-rated stocks with the best 6-month gain at that day's close."""
    buys = [s for s in data if day in feats[s] and feats[s][day][0] >= 3]
    return sorted(buys, key=lambda s: -feats[s][day][2])[:n]


def aggressive(days):
    """Every 5 days, put everything into the 10 picks."""
    first = cal.index(days[0])
    cash, held, last, curve, trades = 1.0, {}, {}, [], 0
    for i, day in enumerate(days):
        if i % 5 == 0:
            want = [s for s in picks(cal[first + i - 1]) if day in data[s]]
            now = {s: n * (data[s][day][0] if day in data[s] else last[s]) for s, n in held.items()}
            total = cash + sum(now.values())
            each = total / len(want) if want else 0.0
            turn = sum(abs((each if s in want else 0) - now.get(s, 0)) for s in set(want) | set(now))
            trades += len(set(want) ^ set(now))
            total -= turn * 0.001
            each = total / len(want) if want else 0.0
            held = {s: each / data[s][day][0] for s in want}
            cash = 0.0 if want else total
        for s in held:
            if day in data[s]:
                last[s] = data[s][day][3]
        curve.append(cash + sum(n * last[s] for s, n in held.items()))
    return curve, trades


STYLES = {
    "Aggressive": aggressive,
    "Normal": lambda d: sleeves(d, 3, -3, False),
    "Passive": lambda d: sleeves(d, 3, -5, True),
}


def stats(c):
    peak, dd = 1.0, 0.0
    for v in c:
        peak = max(peak, v)
        dd = min(dd, v / peak - 1)
    return (c[-1] - 1) * 100, dd * 100


hold_voo = lambda days: [voo[d][3] / voo[days[0]][0] * 0.999 for d in days]
recent = cal[-126:]
past = [cal[-126 * (k + 1):-126 * k] for k in range(10, 0, -1)]
curves = {n: f(recent) for n, f in STYLES.items()}
curves["VOO"] = (hold_voo(recent), 1)
base = [stats(hold_voo(p))[0] for p in past]
hist = {}
for n, f in STYLES.items():
    res = [stats(f(p)[0]) for p in past]
    growth = 1.0
    for r, _ in res:
        growth *= 1 + r / 100
    hist[n] = (sum(r > b for (r, _), b in zip(res, base)), (growth ** 0.2 - 1) * 100, min(d for _, d in res))
growth = 1.0
for r in base:
    growth *= 1 + r / 100
hist["VOO"] = (None, (growth ** 0.2 - 1) * 100, min(stats(hold_voo(p))[1] for p in past))

last = cal[-1]
now = {
    "Aggressive": "Own these 10 in equal amounts, re-picked weekly: " + ", ".join(picks(last)),
    "Normal": "Buy rated: " + ", ".join(s for s in data if last in feats[s] and feats[s][last][0] >= 3)
              + ". Sell rated: " + ", ".join(s for s in data if last in feats[s] and feats[s][last][0] <= -3),
    "Passive": "Sell only the weakest score: " + ", ".join(s for s in data if last in feats[s] and feats[s][last][0] <= -5),
}
RULES = {
    "Aggressive": "All money in the 10 Buy-rated stocks with the best 6-month gain. Re-picked every 5 trading days.",
    "Normal": "The board as it is: buy on Buy, sell on Sell, unused money in cash.",
    "Passive": "Buy on Buy, sell only when all five checks are against it. Unused money sits in VOO.",
}
print(recent[0], recent[-1])
for n, (c, t) in curves.items():
    print(f"{n:11} 6mo {stats(c)[0]:+.1f}% drop {stats(c)[1]:.1f}% trades {t} | prior 5y/yr {hist[n][1]:+.1f}% drop {hist[n][2]:.1f}% beat VOO {hist[n][0]}/10")
    if n in now:
        print("   ", now[n][:200])

colors = {"Aggressive": "#eb6834", "Normal": "#2a78d6", "Passive": "#1baf7a", "VOO": "var(--ink2)"}
vals = [v for c, _ in curves.values() for v in c] + [1]
lo, hi = min(vals), max(vals)
pad = (hi - lo) * .05
lo, hi = lo - pad, hi + pad
X = lambda i: 36 + i / (len(recent) - 1) * 318
Y = lambda v: 8 + (hi - v) / (hi - lo) * 190
step = 20 if hi - lo > .8 else 10 if hi - lo > .3 else 5
grid = "".join(f'<line x1="36" x2="354" y1="{Y(1+p/100):.1f}" y2="{Y(1+p/100):.1f}" stroke="var(--line)"/><text x="32" y="{Y(1+p/100)+4:.1f}" text-anchor="end" font-size="10" fill="var(--ink2)">{p:+d}%</text>'
               for p in range(-80, 201, step) if lo <= 1 + p / 100 <= hi)
lines = "".join(f'<polyline fill="none" stroke="{colors[n]}" stroke-width="2" points="' + " ".join(f"{X(i):.1f},{Y(v):.1f}" for i, v in enumerate(c)) + '"/>' for n, (c, _) in curves.items())
key = "".join(f'<span class="k" style="background:{c}"></span>{n}' for n, c in colors.items())
css = tb.PAGE.split("<style>")[1].split("</style>")[0]
rows = "".join(f"<tr><td>{n}</td><td>{stats(c)[0]:+.1f}%</td><td>{stats(c)[1]:.1f}%</td><td>{t if n != 'VOO' else 1}</td></tr>" for n, (c, t) in curves.items())
old = "".join(f"<tr><td>{n}</td><td>{h[1]:+.1f}%</td><td>{h[2]:.1f}%</td><td>{'-' if h[0] is None else f'{h[0]} of 10'}</td></tr>" for n, h in hist.items())
detail = "".join(f"<h2>{n}</h2><p>{RULES[n]}</p><p><small>{now[n]}</small></p>" for n in STYLES)
series = json.dumps([[round((v - 1) * 100, 1) for v in c] for c, _ in curves.values()])
open("styles.html", "w").write(
    '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Three Board Styles</title>'
    '<meta name="claude:search" content="Aggressive, normal and passive versions of a rule-based stock board, replayed over six months and compared with holding the VOO index fund. A line chart, tables and current picks.">'
    f"<style>{css}svg{{width:100%;height:auto;display:block;touch-action:pan-y}}table{{border-collapse:collapse;width:100%;font-size:13px;font-variant-numeric:tabular-nums}}"
    "td,th{padding:5px 3px;text-align:right;border-bottom:1px solid var(--line)}td:first-child,th:first-child{text-align:left}.k{display:inline-block;width:14px;height:3px;vertical-align:middle;margin:0 5px 0 10px}</style></head><body><main>"
    f"<h1>Three Board Styles</h1><p><b>{recent[0]} to {recent[-1]}</b> &middot; simulated, not real trades</p>"
    f"<p>{key}</p><svg viewBox='0 0 360 214'>{grid}{lines}<line id='x' y1='8' y2='198' stroke='var(--ink2)' visibility='hidden'/>"
    f"<text x='36' y='210' font-size='10' fill='var(--ink2)'>{recent[0]}</text><text x='354' y='210' text-anchor='end' font-size='10' fill='var(--ink2)'>{recent[-1]}</text></svg><small id='o'>Touch the chart to see a day.</small>"
    f"<h2>Last six months</h2><table><tr><th>Version</th><th>Return</th><th>Worst drop</th><th>Buys + sells</th></tr>{rows}</table>"
    f"<h2>The five years before</h2><table><tr><th>Version</th><th>Per year</th><th>Worst drop*</th><th>Half-years beating VOO</th></tr>{old}</table><p><small>*Worst drop inside any one half-year.</small></p>"
    f"<h2>Current picks, {last} close</h2>{detail}"
    "<h2>Read this before trusting it</h2><p>The stock list was picked today, so it holds companies that have already done well. That flatters all three versions against VOO, especially the aggressive one. Costs of 0.1% per trade are included. Dividends and taxes are not; frequent trading usually means more tax. Past results do not predict future ones. Not financial advice.</p></main>"
    f"<script>const D={json.dumps(recent)},V={series},N={json.dumps(list(curves))},s=document.querySelector('svg'),x=document.getElementById('x'),o=document.getElementById('o');"
    "const f=e=>{const r=s.getBoundingClientRect(),i=Math.max(0,Math.min(D.length-1,Math.round(((e.clientX-r.left)/r.width*360-36)/318*(D.length-1)))),p=36+i/(D.length-1)*318;"
    "x.setAttribute('x1',p);x.setAttribute('x2',p);x.setAttribute('visibility','visible');o.textContent=D[i]+': '+N.map((n,k)=>n+' '+V[k][i]+'%').join(', ')};s.addEventListener('pointermove',f);s.addEventListener('pointerdown',f)</script></body></html>")
