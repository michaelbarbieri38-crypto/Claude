#!/usr/bin/env python3
"""Test rule changes on the last 63 sessions and on the five years before them.

Signals use one day's close; trades fill at the next open with 0.1% cost.
"""
import time
from datetime import datetime
import tech_board as tb

SECTORS = dict(l.split(":") for l in """tech:AAPL MSFT NVDA AVGO GOOGL AMZN META ORCL CRM ADBE AMD INTC QCOM TXN MU AMAT LRCX KLAC CSCO IBM NOW PANW CRWD PLTR SNOW SHOP NFLX TSLA ARM MRVL
health:LLY UNH JNJ ABBV MRK TMO ABT PFE AMGN DHR ISRG GILD VRTX BMY MDT CVS
fin:JPM BAC WFC GS MS C SCHW BLK AXP V MA PGR CB SPGI USB PNC
energy:XOM CVX COP EOG SLB MPC PSX VLO OXY WMB KMI OKE HAL DVN BKR FANG
consumer:WMT COST PG KO PEP HD LOW MCD SBUX NKE TGT TJX BKNG CMG MDLZ CL
indust:GE CAT RTX HON UNP BA DE LMT UPS ETN EMR MMM FDX CSX GD WM""".split("\n"))


def load(sym):
    res = tb.fetch(sym, "10y")
    if not res:
        return {}
    q = res["indicators"]["quote"][0]
    time.sleep(0.2)
    return {datetime.fromtimestamp(t, tb.NY).date().isoformat(): (o, h, l, c)
            for t, o, h, l, c in zip(res["timestamp"], q["open"], q["high"], q["low"], q["close"])
            if None not in (o, h, l, c)}


def features(bars):
    """Per date: (score, close above 200-day average, 6-month return). Same checks as the board."""
    out, c = {}, []
    e12 = e26 = sig = up = down = None
    for day, (_, _, _, x) in bars.items():
        c.append(x)
        n = len(c)
        if n == 1:
            e12 = e26 = x
            sig, up, down = 0.0, 0.0, 0.0
            continue
        e12 += 2 / 13 * (x - e12)
        e26 += 2 / 27 * (x - e26)
        sig += 0.2 * (e12 - e26 - sig)
        chg = x - c[-2]
        if n <= 15:
            up += max(chg, 0) / 14
            down += max(-chg, 0) / 14
        else:
            up = (up * 13 + max(chg, 0)) / 14
            down = (down * 13 + max(-chg, 0)) / 14
        if n < 200:
            continue
        rsi = 100 - 100 / (1 + up / down) if down else 100.0
        s20, s50, s200 = (sum(c[-k:]) / k for k in (20, 50, 200))
        score = sum([1 if x > s20 else -1, 1 if x > s50 else -1, 1 if s50 > s200 else -1,
                     1 if e12 - e26 > sig else -1, 0 if rsi > 75 else 1 if rsi > 50 else -1])
        out[day] = (score, x > s200, x / c[-127] - 1)
    return out


# name: (want to be in?, what idle money earns). want(today, yesterday's features, holding, rank flag)
board = lambda f, h, top, mk: True if f[0] >= 3 else False if f[0] <= -3 else h
VARIANTS = {
    "0 board as it is": (board, False),
    "1 idle cash in SPY": (board, True),
    "2 sell only on score -5": (lambda f, h, top, mk: True if f[0] >= 3 else False if f[0] <= -5 else h, False),
    "3 hold if above 200-day": (lambda f, h, top, mk: f[1], False),
    "4 buy only if SPY above 200-day": (lambda f, h, top, mk: board(f, h, top, mk) and (h or mk), False),
    "5 half with best 6-month gain": (lambda f, h, top, mk: top, False),
    "6 buy weakness, sell strength": (lambda f, h, top, mk: True if f[0] <= -3 else False if f[0] >= 3 else h, False),
}


def setup():
    global spy, data, feats, spyf, cal
    spy = load("SPY")
    data = {k: {s: load(s) for s in v.split()} for k, v in SECTORS.items()}
    feats = {s: features(b) for g in data.values() for s, b in g.items()}
    spyf = features(spy)
    cal = list(spy)


def run(days, want, park):
    """Average over sectors of the average over stocks. Returns total return and worst drop."""
    first = cal.index(days[0])
    sectors = []
    for group in data.values():
        live = {s: b for s, b in group.items() if days[0] in b and cal[first - 1] in feats[s]}
        state = {s: [1.0, 0.0, b[days[0]][3]] for s, b in live.items()}  # cash, shares, last close
        top, curve = set(), []
        for i, day in enumerate(days):
            prev = cal[first + i - 1]
            if i % 21 == 0:  # re-rank monthly
                ranked = sorted((s for s in live if prev in feats[s]), key=lambda s: -feats[s][prev][2])
                top = set(ranked[:len(ranked) // 2])
            total = 0.0
            for s, b in live.items():
                st = state[s]
                if day in b:
                    o, c = b[day][0], b[day][3]
                    if park and i and not st[1]:
                        st[0] *= spy[day][0] / spy[prev][3]  # overnight, before any trade
                    f = feats[s].get(prev)
                    if f:
                        w = want(f, st[1] > 0, s in top, spyf[prev][1])
                        if w and not st[1]:
                            st[0], st[1] = 0.0, st[0] * 0.999 / o
                        elif not w and st[1]:
                            st[0], st[1] = st[1] * o * 0.999, 0.0
                    if park and not st[1]:
                        st[0] *= spy[day][3] / spy[day][0]  # during the day, after any trade
                    st[2] = c
                total += st[0] + st[1] * st[2]
            curve.append(total / len(live))
        sectors.append(curve)
    curve = [sum(x) / len(x) for x in zip(*sectors)]
    peak, dd = 1.0, 0.0
    for v in curve:
        peak = max(peak, v)
        dd = min(dd, v / peak - 1)
    return curve[-1] - 1, dd


def main():
    setup()
    recent, older = cal[-63:], cal[-63 - 1260:-63]
    VARIANTS_ALL = dict(VARIANTS, **{"- just hold": (lambda f, h, top, mk: True, False)})
    print(f"recent {recent[0]}..{recent[-1]}  older {older[0]}..{older[-1]}")
    print(f"{'':34}{'3mo':>7}{'drop':>7} | {'5y/yr':>7}{'drop':>7}  years beating hold")
    years = [older[i:i + 252] for i in range(0, 1260, 252)]
    base = [run(y, *VARIANTS_ALL["- just hold"])[0] for y in years]
    for name, v in VARIANTS_ALL.items():
        r, rd = run(recent, *v)
        o, od = run(older, *v)
        wins = sum(run(y, *v)[0] > b for y, b in zip(years, base))
        print(f"{name:34}{r*100:+6.1f}%{rd*100:6.1f}% | {((1+o)**0.2-1)*100:+6.1f}%{od*100:6.1f}%  {wins if name[0] != '-' else '-'} of 5")


if __name__ == "__main__":
    main()
