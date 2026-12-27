#!/usr/bin/env python3
"""Hourly screener: top 10 gainers and losers among US-listed stocks. Standard library only."""
import argparse, csv, json, re, sys, time, urllib.request
from datetime import date, datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

NY = ZoneInfo("America/New_York")
UA = "Mozilla/5.0 (compatible; stock-screener/1.0)"
NASDAQ = "https://api.nasdaq.com/api/screener/stocks?tableonly=true&download=true"
YAHOO = "https://query1.finance.yahoo.com/v1/finance/screener/predefined/saved?count=100&scrIds="

# NYSE calendar. Add new years here.
HOLIDAYS = {date.fromisoformat(d) for d in """2026-01-01 2026-01-19 2026-02-16 2026-04-03
2026-05-25 2026-06-19 2026-07-03 2026-09-07 2026-11-26 2026-12-25 2027-01-01 2027-01-18
2027-02-15 2027-03-26 2027-05-31 2027-06-18 2027-07-05 2027-09-06 2027-11-25 2027-12-24""".split()}
EARLY = {date.fromisoformat(d) for d in "2026-11-27 2026-12-24 2027-11-26".split()}

NOT_COMMON = re.compile(r"\b(warrants?|rights?|units?|preferred|notes due|debentures?)\b", re.I)


def session(day):
    """(open, close) in New York time, or None if the market is closed all day."""
    if day.weekday() >= 5 or day in HOLIDAYS:
        return None
    at = lambda h, m: datetime(day.year, day.month, day.day, h, m, tzinfo=NY)
    return at(9, 30), at(13 if day in EARLY else 16, 0)


def slots(day):
    """Report times: every hour from 10:30, plus 5 minutes after the close."""
    s = session(day)
    if not s:
        return []
    opened, closed = s
    out, t = [], opened + timedelta(hours=1)
    while t < closed:
        out.append(t)
        t += timedelta(hours=1)
    return out + [closed + timedelta(minutes=5)]


def next_slot(now):
    day = now.date()
    for _ in range(15):
        for t in slots(day):
            if t > now:
                return t
        day += timedelta(days=1)
    raise RuntimeError("no upcoming session; update HOLIDAYS")


def number(x):
    try:
        return float(str(x).replace("$", "").replace(",", "").replace("%", ""))
    except ValueError:
        return None


def get_json(url):
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "application/json"})
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.load(r)


def parse_nasdaq(payload):
    data = payload["data"]
    rows = data.get("rows") or data["table"]["rows"]
    return [{"symbol": r["symbol"].strip(), "name": r["name"], "price": number(r["lastsale"]),
             "pct": number(r["pctchange"]), "volume": number(r["volume"]),
             "cap": number(r.get("marketCap"))} for r in rows]


def parse_yahoo(payload):
    return [{"symbol": q["symbol"], "name": q.get("shortName", ""),
             "price": q.get("regularMarketPrice"), "pct": q.get("regularMarketChangePercent"),
             "volume": q.get("regularMarketVolume"), "cap": q.get("marketCap")}
            for q in payload["finance"]["result"][0]["quotes"]]


def fetch():
    try:
        rows = parse_nasdaq(get_json(NASDAQ))
        if not rows:
            raise ValueError("empty response")
        return rows, "Nasdaq screener"
    except Exception as e:
        print(f"Nasdaq failed ({e}); trying Yahoo", file=sys.stderr)
        rows = parse_yahoo(get_json(YAHOO + "day_gainers")) + parse_yahoo(get_json(YAHOO + "day_losers"))
        return rows, "Yahoo predefined screeners"


def rank(rows, min_price, min_cap, min_volume, top=10):
    ok = [r for r in rows
          if None not in (r["price"], r["pct"], r["volume"], r["cap"])
          and r["price"] >= min_price and r["cap"] >= min_cap and r["volume"] >= min_volume
          and not NOT_COMMON.search(r["name"]) and "^" not in r["symbol"]]
    gainers = sorted((r for r in ok if r["pct"] > 0), key=lambda r: -r["pct"])[:top]
    losers = sorted((r for r in ok if r["pct"] < 0), key=lambda r: r["pct"])[:top]
    return gainers, losers


def status(now):
    s = session(now.date())
    if not s or now < s[0]:
        return "MARKET CLOSED: figures are from the last session"
    return "INTRADAY" if now < s[1] else "CLOSE"


def table(title, rows):
    lines = [f"### {title}", "", "| # | Symbol | Company | Price | Change | Volume |",
             "|--:|:--|:--|--:|--:|--:|"]
    for i, r in enumerate(rows, 1):
        name = re.sub(r" (Common Stock|Class . .*|Ordinary Shares?|American Depositary.*).*", "", r["name"])
        lines.append(f"| {i} | {r['symbol']} | {name[:32].replace('|', '/')} | ${r['price']:,.2f} "
                     f"| {r['pct']:+.2f}% | {r['volume'] / 1e6:,.2f}M |")
    return "\n".join(lines)


def report(gainers, losers, now, source):
    return "\n\n".join([f"## Stock screener: {now:%a %b %d %Y, %I:%M %p} ET ({status(now)})",
                        f"Source: {source}", table("Top 10 gainers", gainers),
                        table("Top 10 losers", losers)]) + "\n"


def run_once(args):
    rows, source = (parse_nasdaq(json.loads(Path(args.file).read_text())), f"file {args.file}") \
        if args.file else fetch()
    gainers, losers = rank(rows, args.min_price, args.min_cap, args.min_volume)
    if not gainers and not losers:
        raise RuntimeError("no stocks passed the filters")
    now = datetime.now(NY)
    text = report(gainers, losers, now, source)
    print(text)
    if args.out:
        out = Path(args.out)
        out.mkdir(parents=True, exist_ok=True)
        stem = out / f"{now:%Y-%m-%d_%H%M}"
        stem.with_suffix(".md").write_text(text)
        with stem.with_suffix(".csv").open("w", newline="") as f:
            w = csv.writer(f)
            w.writerow(["list", "rank", "symbol", "name", "price", "pct", "volume", "cap"])
            for label, group in (("gainer", gainers), ("loser", losers)):
                for i, r in enumerate(group, 1):
                    w.writerow([label, i, *(r[k] for k in ("symbol", "name", "price", "pct", "volume", "cap"))])


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--watch", action="store_true", help="keep running, report every market hour")
    p.add_argument("--only-if-open", action="store_true", help="exit quietly outside market hours (for cron)")
    p.add_argument("--min-price", type=float, default=5)
    p.add_argument("--min-cap", type=float, default=300e6)
    p.add_argument("--min-volume", type=float, default=100_000)
    p.add_argument("--out", help="folder for .md and .csv snapshots")
    p.add_argument("--file", help="read a saved Nasdaq response instead of the network")
    args = p.parse_args()

    if args.only_if_open:
        now = datetime.now(NY)
        s = session(now.date())
        if not s or not s[0] + timedelta(minutes=30) <= now <= s[1] + timedelta(minutes=55):
            return
    if not args.watch:
        return run_once(args)
    while True:
        t = next_slot(datetime.now(NY))
        print(f"Next report {t:%a %I:%M %p} ET", file=sys.stderr)
        while datetime.now(NY) < t:  # short naps survive laptop sleep
            time.sleep(min(60, max(1, (t - datetime.now(NY)).total_seconds())))
        try:
            run_once(args)
        except Exception as e:
            print(f"Report failed: {e}", file=sys.stderr)


if __name__ == "__main__":
    main()
