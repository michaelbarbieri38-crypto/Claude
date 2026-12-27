#!/usr/bin/env python3
"""Replay the board's Buy/Hold/Sell rules over the last 63 sessions, by sector.

Writes trader/backtest.html and trader/sectors.html. Signals use data up to a
day's close; trades fill at the next open, with 0.1% cost per side.
"""
import json, time
from datetime import datetime
import tech_board as tb

SECTORS = {
    "Technology": tb.TICKERS,
    "Health care": "LLY UNH JNJ ABBV MRK TMO ABT PFE AMGN DHR ISRG GILD VRTX BMY MDT CVS".split(),
    "Financials": "JPM BAC WFC GS MS C SCHW BLK AXP V MA PGR CB SPGI USB PNC".split(),
    "Energy": "XOM CVX COP EOG SLB MPC PSX VLO OXY WMB KMI OKE HAL DVN BKR FANG".split(),
    "Consumer": "WMT COST PG KO PEP HD LOW MCD SBUX NKE TGT TJX BKNG CMG MDLZ CL".split(),
    "Industrials": "GE CAT RTX HON UNP BA DE LMT UPS ETN EMR MMM FDX CSX GD WM".split(),
}
DAYS, COST = 63, 0.001


def load(sym):
    res = tb.fetch(sym, "2y")
    if not res:
        return None
    q = res["indicators"]["quote"][0]
    rows = [(datetime.fromtimestamp(t, tb.NY).date().isoformat(), o, h, l, c)
            for t, o, h, l, c in zip(res["timestamp"], q["open"], q["high"], q["low"], q["close"])
            if None not in (o, h, l, c)]
    time.sleep(0.2)
    return rows


def rating(rows, i):
    w = rows[max(0, i - 250):i + 1]
    res = {"meta": {}, "indicators": {"quote": [dict(high=[r[2] for r in w], low=[r[3] for r in w], close=[r[4] for r in w])]}}
    return tb.analyze("", res)["rating"]


def simulate(rows, dates, exit_on):
    """One $1 sleeve in one stock. Returns daily values and each trade's return."""
    at = {r[0]: i for i, r in enumerate(rows)}
    cash, shares, entry, values, trades = 1.0, 0.0, 0.0, [], []
    for d in dates:
        i = at.get(d)
        if i is None:
            values.append(values[-1] if values else 1.0)
            continue
        sig, op = rating(rows, i - 1), rows[i][1]
        if not shares and sig == "Buy":
            entry, shares, cash = cash, cash * (1 - COST) / op, 0.0
        elif shares and sig in exit_on:
            cash, shares = shares * op * (1 - COST), 0.0
            trades.append(cash / entry - 1)
        values.append(cash + shares * rows[i][4])
    if shares:  # still open: marked at the last close
        trades.append(values[-1] / entry - 1)
    return values, trades


def held(rows, dates):
    at = {r[0]: r for r in rows}
    shares, out = None, []
    for d in dates:
        r = at.get(d)
        if r and shares is None:
            shares = (1 - COST) / r[1]
        out.append(shares * r[4] if r else (out[-1] if out else 1.0))
    return out


def stats(curve):
    peak, dd = 1.0, 0.0
    for v in curve:
        peak = max(peak, v)
        dd = min(dd, v / peak - 1)
    return (curve[-1] - 1) * 100, dd * 100


mean = lambda series: [sum(x) / len(x) for x in zip(*series)]
spy_rows = load("SPY")
dates = [r[0] for r in spy_rows[-DAYS:]]
spy = held(spy_rows, dates)
out, latest = [], {}
for name, syms in SECTORS.items():
    data = {s: load(s) for s in syms}
    ok = {s: r for s, r in data.items() if r and len(r) >= 200 + DAYS and r[-1][0] == dates[-1]}
    a = [simulate(r, dates, {"Sell"}) for r in ok.values()]
    b = [simulate(r, dates, {"Sell", "Hold"}) for r in ok.values()]
    ta = [t for _, ts in a for t in ts]
    tbuy = [t for _, ts in b for t in ts]
    d = dict(name=name, n=len(ok), skipped=[s for s in syms if s not in ok],
             a=mean([v for v, _ in a]), b=mean([v for v, _ in b]), hold=mean([held(r, dates) for r in ok.values()]),
             trades=len(ta), wins=sum(t > 0 for t in ta), btrades=len(tbuy), bwins=sum(t > 0 for t in tbuy))
    out.append(d)
    latest[name] = [tb.analyze(s, {"meta": {}, "indicators": {"quote": [dict(
        high=[x[2] for x in r[-251:]], low=[x[3] for x in r[-251:]], close=[x[4] for x in r[-251:]])]}}) for s, r in ok.items()]
    print(f"{name:12} n={d['n']} skipped={d['skipped']}")
    for k in ("a", "b", "hold"):
        print("    %-4s return %+.1f%%  worst drop %.1f%%" % ((k,) + stats(d[k])))
    print(f"    trades {d['trades']} win {d['wins']} | strict {d['btrades']} win {d['bwins']}")
    print("    Buy:", " ".join(r["sym"] for r in latest[name] if r["rating"] == "Buy"))
print("SPY return %+.1f%% worst %.1f%%" % stats(spy), dates[0], dates[-1])

CSS = tb.PAGE.split("<style>")[1].split("</style>")[0]


def head(title, about):
    return (f'<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
            f'<title>{title}</title><meta name="claude:search" content="{about}"><style>{CSS}'
            'svg{width:100%;height:auto;display:block;touch-action:pan-y}table{border-collapse:collapse;width:100%;font-size:13px;font-variant-numeric:tabular-nums}'
            'td,th{padding:5px 3px;text-align:right;border-bottom:1px solid var(--line)}td:first-child,th:first-child{text-align:left}'
            'summary{font-size:17px;font-weight:600;padding:12px 0;cursor:pointer}'
            '.k{display:inline-block;width:14px;height:3px;vertical-align:middle;margin:0 5px 0 12px}</style></head><body><main>')


ret = lambda c: f"{stats(c)[0]:+.1f}%"
drop = lambda c: f"{stats(c)[1]:.1f}%"
page = [head("Board Strategy Backtest", "A three month replay of fixed Buy, Hold and Sell chart rules on large stocks in six sectors, compared with simply holding them and with the S&amp;P 500 fund SPY. Line charts and tables."),
        f"<h1>Board Strategy Backtest</h1><p><b>{dates[0]} to {dates[-1]}</b> &middot; 63 trading days &middot; simulated, not real trades</p>",
        "<h2>Return by sector</h2><table><tr><th>Sector</th><th>Rules</th><th>Strict</th><th>Just hold</th></tr>",
        *[f"<tr><td>{d['name']}</td><td>{ret(d['a'])}</td><td>{ret(d['b'])}</td><td>{ret(d['hold'])}</td></tr>" for d in out],
        f"<tr><td>S&amp;P 500 (SPY)</td><td></td><td></td><td>{ret(spy)}</td></tr></table>",
        "<p><b>Rules:</b> buy when a stock turns Buy, sell when it turns Sell. <b>Strict:</b> sell as soon as it is no longer Buy. <b>Just hold:</b> buy everything on day one. Each stock gets an equal share of the money; unused money sits in cash.</p>",
        "<h2>Worst drop from a peak</h2><table><tr><th>Sector</th><th>Rules</th><th>Strict</th><th>Just hold</th></tr>",
        *[f"<tr><td>{d['name']}</td><td>{drop(d['a'])}</td><td>{drop(d['b'])}</td><td>{drop(d['hold'])}</td></tr>" for d in out],
        "</table>"]
allv = [v for d in out for k in ("a", "hold") for v in d[k]] + spy
lo, hi = min(allv + [1]), max(allv + [1])
pad = (hi - lo) * 0.05
lo, hi = lo - pad, hi + pad
X = lambda i: 36 + i / (DAYS - 1) * 318
Y = lambda v: 8 + (hi - v) / (hi - lo) * 150
KEY = '<p><span class="k" style="background:var(--up);margin-left:0"></span>Rules<span class="k" style="background:var(--risk)"></span>Just hold<span class="k" style="background:var(--ink2)"></span>SPY</p>'
step = 10 if (hi - lo) * 100 > 25 else 5
for d in out:
    grid = "".join(f'<line x1="36" x2="354" y1="{Y(1+p/100):.1f}" y2="{Y(1+p/100):.1f}" stroke="var(--line)"/><text x="32" y="{Y(1+p/100)+4:.1f}" text-anchor="end" font-size="10" fill="var(--ink2)">{p:+d}%</text>'
                   for p in range(-60, 101, step) if lo <= 1 + p / 100 <= hi)
    lines = "".join(f'<polyline fill="none" stroke="var({col})" stroke-width="2" points="' + " ".join(f"{X(i):.1f},{Y(v):.1f}" for i, v in enumerate(c)) + '"/>'
                    for c, col in ((spy, "--ink2"), (d["hold"], "--risk"), (d["a"], "--up")))
    data = json.dumps([[round((v - 1) * 100, 1) for v in c] for c in (d["a"], d["hold"], spy)])
    page.append(f"<h2>{d['name']}</h2>{KEY}<svg viewBox='0 0 360 176' data-v='{data}'>{grid}{lines}"
                f'<line class="x" y1="8" y2="158" stroke="var(--ink2)" visibility="hidden"/>'
                f'<text x="36" y="172" font-size="10" fill="var(--ink2)">{dates[0]}</text><text x="354" y="172" text-anchor="end" font-size="10" fill="var(--ink2)">{dates[-1]}</text></svg>'
                f"<small class='o'>Touch the chart to see a day.</small><br><small>Rules: {d['wins']} of {d['trades']} trades up. Strict: {d['bwins']} of {d['btrades']}. {d['n']} stocks.</small>")
page.append("<h2>Read this before trusting it</h2><p>Three months is a very short test and one kind of market. The stock lists were picked today, so they favor companies that are still large, which flatters every column. "
            "Fills assume the next day's open and a 0.1% cost per trade. Dividends and taxes are left out. Open positions are counted at the last close. Past results do not predict future ones.</p></main>"
            f"<script>const D={json.dumps(dates)};document.querySelectorAll('svg[data-v]').forEach(s=>{{const v=JSON.parse(s.dataset.v),x=s.querySelector('.x'),o=s.nextElementSibling;"
            "const f=e=>{const r=s.getBoundingClientRect(),i=Math.max(0,Math.min(D.length-1,Math.round(((e.clientX-r.left)/r.width*360-36)/318*(D.length-1))));"
            "const p=36+i/(D.length-1)*318;x.setAttribute('x1',p);x.setAttribute('x2',p);x.setAttribute('visibility','visible');"
            "o.textContent=D[i]+': Rules '+v[0][i]+'%, Just hold '+v[1][i]+'%, SPY '+v[2][i]+'%'};s.addEventListener('pointermove',f);s.addEventListener('pointerdown',f)})</script></body></html>")
open("trader/backtest.html", "w").write("".join(page))

# Sector boards: reuse the tech board's rows, one collapsible section per sector
boards = [head("Sector Stock Boards", "Buy, Hold or Sell ratings from fixed chart rules for large stocks in six sectors, with bars for downside risk and distance to the one-year high."),
          f"<h1>Sector Stock Boards</h1><p>Closing prices for {dates[-1]} &middot; not forecasts or financial advice</p><p>Tap a sector. Red is risk (twice the average daily range); blue is the distance back to the 1-year high, with bars stopping at 40%.</p>"]
now = datetime.fromisoformat(dates[-1])
for name, rows in latest.items():
    body = tb.render(rows, now, "closed").split("not forecasts or financial advice.</p>")[1].split("<h2>How to read this</h2>")[0]
    n = {k: sum(r["rating"] == k for r in rows) for k in ("Buy", "Hold", "Sell")}
    boards.append(f"<details><summary>{name}: {n['Buy']} Buy, {n['Hold']} Hold, {n['Sell']} Sell</summary>{body}</details>")
open("trader/sectors.html", "w").write("".join(boards) + "</main></body></html>")
