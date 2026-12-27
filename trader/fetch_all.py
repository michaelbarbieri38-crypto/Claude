#!/usr/bin/env python3
"""Download daily bars since mid-2020 for every symbol in universe.txt: fetch_all.py OUT.pkl"""
import json, pickle, sys, time, urllib.error, urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo
import numpy as np

NY = ZoneInfo("America/New_York")
START = int(datetime(2020, 6, 1, tzinfo=NY).timestamp())


def fetch(sym):
    """(sym, (dates, open/high/low/close/volume array)), or (sym, reason it failed)."""
    ysym = sym.replace(".", "-")
    reason = ""
    for attempt in range(5):
        host = "query2" if attempt % 2 == 0 else "query1"
        url = f"https://{host}.finance.yahoo.com/v8/finance/chart/{ysym}?period1={START}&period2={int(time.time())}&interval=1d"
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
            with urllib.request.urlopen(req, timeout=30) as r:
                res = json.load(r)["chart"]["result"][0]
            q = res["indicators"]["quote"][0]
            a = np.array([q[k] for k in ("open", "high", "low", "close", "volume")], dtype=float).T
            days = np.array([datetime.fromtimestamp(t, NY).date().isoformat() for t in res["timestamp"]])
            ok = ~np.isnan(a).any(axis=1) & (a[:, :4] > 0).all(axis=1)
            return sym, (days[ok], a[ok])
        except urllib.error.HTTPError as e:
            reason = f"HTTP {e.code}"
            if e.code == 404:
                break
            time.sleep(5 * (attempt + 1) if e.code == 429 else 2)
        except Exception as e:
            reason = type(e).__name__
            time.sleep(2)
    return sym, reason


syms = [l.split("|")[0] for l in Path(__file__).with_name("universe.txt").read_text().split("\n") if l]
out, failed = {}, {}
with ThreadPoolExecutor(6) as pool:
    for n, (s, got) in enumerate(pool.map(fetch, ["VOO"] + syms), 1):
        (failed if isinstance(got, str) else out)[s] = got
        if n % 500 == 0:
            print(n, "done,", len(failed), "failed", flush=True)
pickle.dump((out, failed), open(sys.argv[1], "wb"))
from collections import Counter
print(len(out), "fetched;", len(failed), "failed", Counter(failed.values()))
