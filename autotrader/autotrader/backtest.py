"""Replay the stock/ETF/crypto strategy on daily closes (options are not simulated)."""

import io

import numpy as np
import pandas as pd
import requests

from .config import Config
from .daytrader import NY, signal
from .strategy import score, target_weights


def yahoo_closes(symbols, years):
    frames = {}
    for symbol in symbols:
        r = requests.get(
            f"https://query1.finance.yahoo.com/v8/finance/chart/{symbol}",
            params={"range": f"{years}y", "interval": "1d"},
            headers={"User-Agent": "Mozilla/5.0"}, timeout=30)
        if r.status_code != 200:
            print(f"skipping {symbol}: HTTP {r.status_code}")
            continue
        result = r.json()["chart"]["result"][0]
        index = pd.to_datetime(result["timestamp"], unit="s").normalize()
        closes = result["indicators"].get("adjclose", [{}])[0].get("adjclose") \
            or result["indicators"]["quote"][0]["close"]
        series = pd.Series(closes, index=index, dtype=float)
        frames[symbol] = series[~series.index.duplicated(keep="last")]
    table = pd.DataFrame(frames)
    # Keep exchange days only, so crypto weekends do not distort equity windows.
    return table[table.index.dayofweek < 5].ffill(limit=5)


def run(closes: pd.DataFrame, cfg: Config, rebalance_days=5, cost=0.001):
    """Weights decided on day t earn returns from t+1. Returns the equity curve."""
    returns = closes.pct_change(fill_method=None).fillna(0.0)
    warmup = max(cfg.lookback + cfg.skip, cfg.trend_window, cfg.vol_window) + 1
    if len(closes) <= warmup:
        raise ValueError(f"need more than {warmup} days of history")
    crypto = {s for s in closes if s.endswith("-USD")}
    values = closes.to_numpy()
    weights, equity, curve = {}, 1.0, []
    for t in range(warmup - 1, len(closes)):
        if weights:
            day = returns.iloc[t]
            gain = sum(w * day[s] for s, w in weights.items())
            # positions drift with price between rebalances
            weights = {s: w * (1 + day[s]) / (1 + gain) for s, w in weights.items()}
            equity *= 1 + gain
        curve.append(equity)
        if (t - warmup + 1) % rebalance_days == 0:
            scores = {}
            for i, symbol in enumerate(closes.columns):
                result = score(values[t - warmup + 1:t + 1, i], cfg)
                if result:
                    scores[symbol] = result
            new = target_weights(scores, cfg, held=set(weights), shortable=set(closes) - crypto,
                                 crypto=crypto)
            turnover = sum(abs(new.get(s, 0) - weights.get(s, 0)) for s in set(new) | set(weights))
            equity *= 1 - cost * turnover
            weights = new
    return pd.Series(curve, index=closes.index[warmup - 1:])


def stats(curve: pd.Series):
    years = len(curve) / 252
    daily = curve.pct_change().dropna()
    std = daily.std()
    return {
        "total_return": curve.iloc[-1] / curve.iloc[0] - 1,
        "annual_return": (curve.iloc[-1] / curve.iloc[0]) ** (1 / years) - 1,
        "sharpe": float(daily.mean() / std * np.sqrt(252)) if std > 0 else 0.0,
        "max_drawdown": float((1 - curve / curve.cummax()).max()),
    }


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
            entry = float(day["open"].iloc[i + 1]) * (1 + d * cfg.day_slippage)
            if d * (entry - price * (1 + d * cfg.day_slippage)) > 0:
                break  # gapped past the limit price: no fill
            risk = abs(price * (1 + d * cfg.day_slippage) - stop)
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
            results.append((d * (out * (1 - d * cfg.day_slippage) - entry)) / risk)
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
