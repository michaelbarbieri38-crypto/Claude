#!/usr/bin/env python3
"""Build trader/board.html: rule-based Buy / Hold / Sell for large tech stocks.

Run from the repo root. Exits 3 (writes nothing) when the market is closed;
--force builds from the latest prices anyway.
"""
import argparse, html, json, os, sys, time, urllib.request
from datetime import datetime
from zoneinfo import ZoneInfo

NY = ZoneInfo("America/New_York")
HOLIDAYS = set("""2026-12-25 2027-01-01 2027-01-18 2027-02-15 2027-03-26 2027-05-31
2027-06-18 2027-07-05 2027-09-06 2027-11-25 2027-12-24""".split())
EARLY = {"2027-11-26"}
TICKERS = """AAPL MSFT NVDA AVGO GOOGL AMZN META ORCL CRM ADBE AMD INTC QCOM TXN MU
AMAT LRCX KLAC CSCO IBM NOW PANW CRWD PLTR SNOW SHOP NFLX TSLA ARM MRVL""".split()


def market_state(now):
    day = now.strftime("%Y-%m-%d")
    if now.weekday() > 4 or day in HOLIDAYS:
        return "closed"
    mins = now.hour * 60 + now.minute
    close = 13 * 60 if day in EARLY else 16 * 60
    if 9 * 60 + 30 <= mins < close:
        return "open"
    # one last run shortly after the bell shows the closing prices
    return "just closed" if close <= mins < close + 20 else "closed"


def fetch(sym, rng="1y"):
    for host in ("query2", "query1"):
        url = f"https://{host}.finance.yahoo.com/v8/finance/chart/{sym}?range={rng}&interval=1d"
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
            with urllib.request.urlopen(req, timeout=20) as r:
                return json.load(r)["chart"]["result"][0]
        except Exception as e:
            print(f"{sym}: {host}: {e}", file=sys.stderr)
            time.sleep(2)
    return None


def ema(xs, n):
    k, out = 2 / (n + 1), [xs[0]]
    for x in xs[1:]:
        out.append(out[-1] + k * (x - out[-1]))
    return out


def analyze(sym, res):
    q = res["indicators"]["quote"][0]
    bars = [b for b in zip(q["high"], q["low"], q["close"]) if None not in b]
    if len(bars) < 200:
        return None
    hi, lo, c = map(list, zip(*bars))
    price = res["meta"].get("regularMarketPrice") or c[-1]
    c[-1] = price
    sma = lambda n: sum(c[-n:]) / n
    up = down = 0.0
    for i in range(1, len(c)):
        d = c[i] - c[i - 1]
        if i <= 14:
            up += max(d, 0) / 14
            down += max(-d, 0) / 14
        else:
            up = (up * 13 + max(d, 0)) / 14
            down = (down * 13 + max(-d, 0)) / 14
    rsi = 100 - 100 / (1 + up / down) if down else 100.0
    macd = [a - b for a, b in zip(ema(c, 12), ema(c, 26))]
    hist = macd[-1] - ema(macd, 9)[-1]
    tr = [max(hi[i] - lo[i], abs(hi[i] - c[i - 1]), abs(lo[i] - c[i - 1])) for i in range(1, len(c))]
    atr = sum(tr[-14:]) / 14
    score = sum([
        1 if price > sma(20) else -1,
        1 if price > sma(50) else -1,
        1 if sma(50) > sma(200) else -1,
        1 if hist > 0 else -1,
        0 if rsi > 75 else (1 if rsi > 50 else -1),
    ])
    high52 = max(hi + [price])
    upside = (high52 / price - 1) * 100
    risk = 2 * atr / price * 100
    atr_pct = atr / price * 100
    why = [(price > sma(20), f"Price is {'above' if price > sma(20) else 'below'} its 20-day average (${sma(20):,.2f})"),
           (price > sma(50), f"Price is {'above' if price > sma(50) else 'below'} its 50-day average (${sma(50):,.2f})"),
           (sma(50) > sma(200), f"The 50-day average is {'above' if sma(50) > sma(200) else 'below'} the 200-day (long trend {'up' if sma(50) > sma(200) else 'down'})"),
           (hist > 0, f"Momentum (MACD) is {'improving' if hist > 0 else 'fading'}"),
           (None if rsi > 75 else rsi > 50, f"RSI is {rsi:.0f}: " + ("stretched after a fast rise, so no point" if rsi > 75 else "buyers have had the edge" if rsi > 50 else "sellers have had the edge"))]
    return dict(
        why=why, spark=c[-126:],
        sym=sym, price=price, day=(price / c[-2] - 1) * 100, rsi=rsi, score=score,
        rating="Buy" if score >= 3 else "Sell" if score <= -3 else "Hold",
        upside=upside, risk=risk, ratio=upside / risk if risk else 0,
        level="Low" if atr_pct < 2.5 else "Medium" if atr_pct < 4.5 else "High",
    )


PAGE = """<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Tech Stock Board</title>
<meta name="claude:search" content="A board of large tech stocks rated Buy, Hold or Sell by fixed chart rules, with risk and distance-to-high bars. Tap a stock for the reasons and a price chart, star a watchlist, and open a sector heat map.">
<style>
:root{--bg:#fcfcfb;--ink:#0b0b0b;--ink2:#52514e;--line:#e4e3df;--risk:#e34948;--up:#2a78d6}
@media (prefers-color-scheme:dark){:root{--bg:#1a1a19;--ink:#fff;--ink2:#c3c2b7;--line:#383835;--risk:#e66767;--up:#3987e5}}
:root[data-theme="light"]{--bg:#fcfcfb;--ink:#0b0b0b;--ink2:#52514e;--line:#e4e3df;--risk:#e34948;--up:#2a78d6}
:root[data-theme="dark"]{--bg:#1a1a19;--ink:#fff;--ink2:#c3c2b7;--line:#383835;--risk:#e66767;--up:#3987e5}
body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.4 system-ui,sans-serif}
main{max-width:720px;margin:auto;padding:20px 14px}
h1{font-size:22px;margin:0 0 4px}h2{font-size:17px;margin:26px 0 4px}
p,small{color:var(--ink2)}p{margin:6px 0}td,th{padding:5px 3px;border-bottom:1px solid var(--line);font-size:13px}
.row{display:grid;grid-template-columns:104px 1fr 1fr;column-gap:2px;align-items:center;border-top:1px solid var(--line);padding:7px 0}
.row small{display:block;font-size:12px;font-variant-numeric:tabular-nums}
.side{display:flex;align-items:center;gap:6px;font-size:12px;color:var(--ink2);font-variant-numeric:tabular-nums;white-space:nowrap}
.l{justify-content:flex-end;border-right:1px solid var(--ink2);padding-right:0}
.bar{height:12px;flex:none}
.l .bar{background:var(--risk);border-radius:4px 0 0 4px}
.r .bar{background:var(--up);border-radius:0 4px 4px 0}
.key{display:grid;grid-template-columns:104px 1fr 1fr;column-gap:2px;font-size:12px;color:var(--ink2)}
summary{cursor:pointer;list-style:none}summary::-webkit-details-marker{display:none}
summary.h{font-size:17px;font-weight:600;margin:22px 0 4px}summary.h::after{content:" ▾"}
.more{padding:0 0 12px}.more ul{list-style:none;padding:0;margin:6px 0;font-size:13px;color:var(--ink2)}.more li{padding:2px 0}
.more svg{width:100%;height:auto;display:block}
.more button{font:inherit;font-size:13px;margin-top:8px;padding:8px 12px;border:1px solid var(--line);border-radius:6px;background:var(--bg);color:var(--ink)}
.heat{display:grid;grid-template-columns:repeat(auto-fill,minmax(62px,1fr));gap:2px}
.tile{border-radius:4px;padding:5px 2px;text-align:center;font-size:11px}.tile b{display:block;font-size:12px}
.key span:nth-child(2){text-align:right;padding-right:6px}.key span:nth-child(3){padding-left:6px}
</style></head><body><main>
<h1>Tech Stock Board</h1>
<p><b>__WHEN__</b> &middot; __STATE__ &middot; __COUNT__</p>
<p>Ratings come from fixed chart rules. They are not forecasts or financial advice.</p>
__TOP__
<div id="watch"></div>
__BODY__
__EXTRA__
<h2>How to read this</h2>
<p><b>Rating:</b> one point for or against on each of five checks: price vs its 20-day average, price vs 50-day, 50-day vs 200-day, MACD momentum, and RSI (no point when above 75). Total of +3 or more is Buy, -3 or less is Sell, otherwise Hold.</p>
<p><b>Room to 1-year high (blue):</b> how far the price would have to rise to get back to its highest point of the past year. It is not a prediction that it will. A stock at its high shows 0%. Bars stop at 40%; &raquo; marks a larger value.</p>
<p><b>Risk (red):</b> a drop of twice the average daily range, a common stop-loss distance. Losses can be larger, especially overnight. The Low, Medium or High label reflects the size of the daily range.</p>
<p>Prices are free Yahoo data and may be delayed. Ratings can flip during the day. The stock list is hand-picked and includes some companies formally classed outside the tech sector.</p>
<p>Tap any stock to see why it has its rating. Stars are saved only in this browser.</p>
</main><script>
(()=>{const K="watch",box=document.getElementById("watch");let w=[];try{w=JSON.parse(localStorage.getItem(K))||[]}catch(e){}
const rows=[...document.querySelectorAll("details.stock")];
function draw(){box.innerHTML="<h2>Your watchlist</h2>"+(w.length?"":"<p><small>Open a stock below and tap the star to pin it here.</small></p>");
for(const d of rows){const on=w.includes(d.dataset.sym);d.querySelector("button").textContent=on?"\u2605 Remove from watchlist":"\u2606 Add to watchlist";
if(on){const p=document.createElement("p"),r=d.querySelector(".row").cloneNode(true);p.style.margin="0";p.append(r);box.append(p)}}}
for(const d of rows){const b=document.createElement("button");b.type="button";b.onclick=()=>{const s=d.dataset.sym;w=w.includes(s)?w.filter(x=>x!==s):[...w,s];try{localStorage.setItem(K,JSON.stringify(w))}catch(e){}draw()};d.querySelector(".more").append(b)}
draw()})()
</script></body></html>
"""


def spark(xs):
    lo, hi = min(xs), max(xs)
    pts = " ".join(f"{i * 300 / (len(xs) - 1):.1f},{52 - (x - lo) / ((hi - lo) or 1) * 48:.1f}" for i, x in enumerate(xs))
    return (f'<svg viewBox="0 0 300 56" role="img" aria-label="Six months of closing prices, ${lo:,.2f} to ${hi:,.2f}">'
            f'<polyline fill="none" stroke="var(--up)" stroke-width="2" points="{pts}"/></svg>'
            f'<small>Last 6 months: low ${lo:,.2f}, high ${hi:,.2f}</small>')


def detail(r):
    items = "".join(f'<li>{"+1" if ok else "0" if ok is None else "-1"} &nbsp;{t}</li>' for ok, t in r["why"])
    return (f'<div class="more"><p><b>Why {r["rating"]}:</b> score {r["score"]:+d} out of 5 (Buy at +3, Sell at -3).</p>'
            f'<ul>{items}</ul>{spark(r["spark"])}</div>')


def heat(groups):
    """groups: {sector: rows}. A tile per stock, shaded by today's move."""
    out = ["<details><summary class='h'>Sector heat map</summary><p><small>Latest day's change. Blue is up, red is down; stronger colour means a bigger move (full at 3%).</small></p>"]
    for name, rows in groups.items():
        if not rows:
            continue
        avg = sum(r["day"] for r in rows) / len(rows)
        buys = sum(r["rating"] == "Buy" for r in rows)
        tiles = "".join(
            f'<div class="tile" style="background:color-mix(in srgb,var({"--up" if r["day"] >= 0 else "--risk"}) {min(abs(r["day"]) / 3, 1) * 55:.0f}%,var(--bg))">'
            f'<b>{r["sym"]}</b>{r["day"]:+.1f}%</div>' for r in sorted(rows, key=lambda r: -r["day"]))
        out.append(f'<p><b>{name}</b> <small>{avg:+.1f}% average &middot; {buys} of {len(rows)} Buy</small></p><div class="heat">{tiles}</div>')
    return "".join(out) + "</details>"


def held(r):
    if "since" not in r:
        return ""
    return f'<small>since {r["since"]}</small>' if r["since"] else "<small>for 60+ days</small>"


def render(rows, now, state, extra="", top=""):
    scale = 40  # bars stop here so one outlier does not flatten the rest
    body = []
    for name, icon in (("Buy", "&#9650;"), ("Hold", "&#9632;"), ("Sell", "&#9660;")):
        group = sorted((r for r in rows if r["rating"] == name), key=lambda r: (-r["score"], -r["ratio"]))
        body.append(f"<h2>{icon} {name} ({len(group)})</h2>")
        if not group:
            body.append("<p>None right now.</p>")
            continue
        body.append('<div class="key"><span></span><span>Risk</span><span>Room to 1-year high</span></div>')
        for r in group:
            # 64% of each half is for the bar, the rest for its number
            wl, wr = min(r["risk"], scale) / scale * 64, min(r["upside"], scale) / scale * 64
            more = " &raquo;" if r["upside"] > scale else ""
            tip = html.escape(f'{r["sym"]}: score {r["score"]:+d} of 5, RSI {r["rsi"]:.0f}, reward to risk {r["ratio"]:.1f}')
            body.append(
                f'<details class="stock" data-sym="{r["sym"]}"><summary><div class="row" title="{tip}"><div><b>{r["sym"]}</b>'
                f'<small>${r["price"]:,.2f} {r["day"]:+.1f}%</small><small>{r["level"]} risk</small>{held(r)}</div>'
                f'<div class="side l"><span>-{r["risk"]:.0f}%</span><div class="bar" style="width:{wl:.1f}%"></div></div>'
                f'<div class="side r"><div class="bar" style="width:{wr:.1f}%"></div><span>+{r["upside"]:.0f}%{more}</span></div></div></summary>{detail(r)}</details>')
    return (PAGE.replace("__WHEN__", now.strftime("%a %b %-d, %-I:%M %p ET"))
            .replace("__STATE__", {"open": "Market open", "just closed": "At the close", "closed": "Market closed, latest prices"}[state])
            .replace("__COUNT__", f"{len(rows)} of {len(TICKERS)} stocks")
            .replace("__BODY__", "\n".join(body))
            .replace("__EXTRA__", extra).replace("__TOP__", top))


def history(sym, res, rating):
    """(rating at the previous close, date the current rating began, or None if 60+ sessions ago)."""
    q = res["indicators"]["quote"][0]
    bars = [b for b in zip(res["timestamp"], q["high"], q["low"], q["close"]) if None not in b]
    was = None
    for k in range(1, 61):
        cut = bars[:-k]
        _, hi, lo, c = map(list, zip(*cut)) if cut else ([], [], [], [])
        row = analyze(sym, {"meta": {}, "indicators": {"quote": [dict(high=hi, low=lo, close=c)]}}) if cut else None
        if not row:
            break
        was = was or row["rating"]
        if row["rating"] != rating:
            return was, datetime.fromtimestamp(bars[-k][0], NY).strftime("%b %-d")
    return was, None


def market():
    res = fetch("SPY")
    if not res:
        return ""
    c = [x for x in res["indicators"]["quote"][0]["close"] if x is not None]
    if len(c) < 200:
        return ""
    gap = ((res["meta"].get("regularMarketPrice") or c[-1]) / (sum(c[-200:]) / 200) - 1) * 100
    return f"<p><b>Market:</b> the S&amp;P 500 fund SPY is {abs(gap):.1f}% {'above' if gap >= 0 else 'below'} its 200-day average.</p>"


def summary(rows):
    moved = [f'<b>{r["sym"]}</b> {r["was"]} &rarr; {r["rating"]}' for r in rows if r.get("was") not in (None, r["rating"])]
    return ("<p><b>Track record:</b> in testing, these ratings have not reliably beaten simply holding an index fund.</p>"
            "<h2>Changed since the previous close</h2><p>" + (" &middot; ".join(moved) or "No rating changes.") + "</p>")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--force", action="store_true")
    args = ap.parse_args()
    now = datetime.now(NY)
    state = market_state(now)
    if state == "closed" and not args.force:
        print("Market closed; nothing written.")
        return 3
    rows = []
    for s in TICKERS:
        res = fetch(s)
        row = analyze(s, res) if res else None
        if row:
            row["was"], row["since"] = history(s, res, row["rating"])
            rows.append(row)
        time.sleep(0.2)
    if len(rows) < len(TICKERS) // 2:
        print(f"Only {len(rows)} of {len(TICKERS)} stocks had data; nothing written.")
        return 1
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    sys.modules.setdefault("tech_board", sys.modules[__name__])
    import paper
    from variants import SECTORS
    groups = {"Technology": rows}
    for key, name in (("health", "Health care"), ("fin", "Financials"), ("energy", "Energy"), ("consumer", "Consumer"), ("indust", "Industrials")):
        got = []
        for s in SECTORS[key].split():
            res = fetch(s)
            row = analyze(s, res) if res else None
            if row:
                got.append(row)
            time.sleep(0.1)
        groups[name] = got
    extra = paper.section(now.strftime("%Y-%m-%d"))
    with open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "board.html"), "w") as f:
        f.write(render(rows, now, state, extra, market() + summary(rows) + heat(groups)))
    for name in ("Buy", "Hold", "Sell"):
        print(name, ", ".join(r["sym"] for r in rows if r["rating"] == name) or "-")
    print(f"{len(rows)} of {len(TICKERS)} written to trader/board.html")
    return 0


if __name__ == "__main__":
    sys.exit(main())
