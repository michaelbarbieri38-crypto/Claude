"""Replay the breakout rule on recent 5-minute bars (no news filter)."""

import numpy as np
import pandas as pd
import requests

from .config import Config
from .daytrader import NY, signal


def day_trades(bars: pd.DataFrame, cfg: Config):
    """R multiple of each trade the breakout rule takes on 5-minute bars (New York time).

    Fills at the next bar's open plus slippage; if a bar touches stop and target, the stop counts.
    """
    results = []
    for _, day in bars.groupby(bars.index.date):
        cutoff = day.index[0].replace(hour=cfg.last_entry_hour, minute=cfg.last_entry_minute)
        flat = day.index[0].replace(hour=15, minute=60 - cfg.flat_before_close)
        for i in range(len(day) - 1):
            if day.index[i + 1] >= cutoff:
                break
            found = signal(day.iloc[:i + 1], cfg)
            if not found:
                continue
            side, price, stop, target = found
            d = 1 if side == "buy" else -1
            entry = float(day["open"].iloc[i + 1]) * (1 + d * cfg.slippage)
            if d * (entry - price * (1 + d * cfg.slippage)) > 0:
                break  # gapped past the limit price: no fill
            risk = abs(price * (1 + d * cfg.slippage) - stop)
            out = None
            for when, bar in day.iloc[i + 1:].iterrows():
                if when >= flat:
                    out = bar["open"]
                elif d * (bar["low" if d > 0 else "high"] - stop) <= 0:
                    out = stop
                elif d * (bar["high" if d > 0 else "low"] - target) >= 0:
                    out = target
                if out is not None:
                    break
            out = float(day["close"].iloc[-1] if out is None else out)
            results.append((d * (out * (1 - d * cfg.slippage) - entry)) / risk)
            break  # one trade per symbol per day
    return results


def yahoo_5m(symbol):
    r = requests.get(f"https://query1.finance.yahoo.com/v8/finance/chart/{symbol}",
                     params={"range": "60d", "interval": "5m"},
                     headers={"User-Agent": "Mozilla/5.0"}, timeout=30)
    r.raise_for_status()
    result = r.json()["chart"]["result"][0]
    index = pd.to_datetime(result["timestamp"], unit="s", utc=True).tz_convert(NY)
    return pd.DataFrame(result["indicators"]["quote"][0], index=index).dropna()


DAY_SAMPLE = ("SPY QQQ IWM AAPL MSFT NVDA AMZN GOOGL META TSLA AMD NFLX AVGO CRM COIN PLTR "
              "SOFI F BAC XOM JPM UBER SHOP MU INTC SMCI MARA RIVN HOOD SNAP").split()


def print_day(cfg: Config, symbols=DAY_SAMPLE):
    trades = []
    for symbol in symbols:
        try:
            trades += day_trades(yahoo_5m(symbol), cfg)
        except (requests.RequestException, KeyError, ValueError) as e:
            print(f"skipping {symbol}: {e}")
    if not trades:
        print("no trades")
        return
    r = np.array(trades)
    print(f"{len(r)} trades on {len(symbols)} symbols, last 60 days, no news filter")
    print(f"win rate {np.mean(r > 0):.0%}  average {r.mean():+.3f}R  total {r.sum():+.1f}R")
    print(f"standard error of the average {r.std(ddof=1) / np.sqrt(len(r)):.3f}R")
