"""Settings. Every field can be overridden by an AUTOTRADER_<NAME> env var."""

import os
from dataclasses import dataclass, fields

LIVE_PHRASE = "I can lose this money"


@dataclass
class Config:
    # What it may trade. Nothing is excluded by name or sector.
    stocks: bool = True          # every tradable US equity and ETF, leveraged/inverse included
    crypto: bool = True
    options: bool = True         # long calls/puts on the strongest signals
    shorting: bool = True

    # Tradability floors: below these, orders rarely fill at a sane price. 0 disables.
    min_price: float = 1.0
    min_dollar_volume: float = 2_000_000

    # Who decides: "ai" (Claude reads news and filings) or "momentum" (price only)
    strategy: str = "ai"
    ai_model: str = "claude-opus-5-6"
    ai_effort: str = "medium"
    ai_daily_calls: int = 100     # hard ceiling on spend
    ai_threshold: float = 0.25    # |score x confidence| needed to act
    max_candidates: int = 60      # most non-held symbols reviewed per cycle
    news_hours: int = 24
    verdict_days: int = 3         # a view lapses after this without fresh review
    state_file: str = "ai_state.json"

    # Day trading (the `daytrade` command)
    day_ai: bool = True            # Claude picks the direction; off = either way on news names
    range_minutes: int = 15
    reward_risk: float = 2.0
    risk_per_trade: float = 0.005  # equity lost if the stop fills at its price
    max_trades: int = 5
    day_loss_limit: float = 0.02
    last_entry_hour: int = 11      # New York time
    last_entry_minute: int = 30
    flat_before_close: int = 15    # minutes
    min_stop: float = 0.003        # skip stops tighter than this fraction of price
    day_min_price: float = 5.0
    day_slippage: float = 0.001
    feed: str = "iex"              # real-time on the free plan; "sip" needs a paid one

    # Momentum signal
    lookback: int = 126
    skip: int = 5
    trend_window: int = 100
    vol_window: int = 20

    # Sizing, as fractions of account equity
    positions: int = 15
    max_position: float = 0.10
    max_gross: float = 1.00      # 1.0 = no leverage
    max_short: float = 0.30
    max_crypto: float = 0.20
    options_budget: float = 0.05  # total option premium, all of which can go to zero
    option_positions: int = 3
    rebalance_band: float = 0.01  # ignore resizes smaller than this
    slippage: float = 0.005       # limit price offset from last price

    # Circuit breakers
    max_daily_loss: float = 0.05  # stop opening positions for the day
    max_drawdown: float = 0.20    # liquidate and stay out
    peak_since: str = ""          # YYYY-MM-DD; move forward to reset the drawdown breaker
    stop_file: str = "STOP"       # if this file exists, do nothing


def load(env=os.environ) -> Config:
    values = {}
    for f in fields(Config):
        raw = env.get("AUTOTRADER_" + f.name.upper())
        if raw is None or raw == "":
            continue
        if f.type is bool:
            values[f.name] = raw.lower() in ("1", "true", "yes", "on")
        else:
            values[f.name] = f.type(raw)
    return Config(**values)
