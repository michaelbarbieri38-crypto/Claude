"""Settings. Every field can be overridden by a DAYTRADER_<NAME> env var."""

import os
from dataclasses import dataclass, fields

LIVE_PHRASE = "I can lose this money"


@dataclass
class Config:
    # Which names to watch
    ai: bool = True                # Claude picks the direction; off = either way on news names
    shorting: bool = True
    min_price: float = 5.0
    min_dollar_volume: float = 2_000_000
    max_candidates: int = 60
    news_hours: int = 24

    # The trade
    range_minutes: int = 15
    reward_risk: float = 2.0
    min_stop: float = 0.003        # skip stops tighter than this fraction of price
    slippage: float = 0.001
    last_entry_hour: int = 11      # New York time
    last_entry_minute: int = 30
    flat_before_close: int = 15    # minutes
    feed: str = "iex"              # real-time on the free plan; "sip" needs a paid one

    # Limits
    risk_per_trade: float = 0.005  # equity lost if the stop fills at its price
    max_position: float = 0.10
    max_trades: int = 5
    day_loss_limit: float = 0.02
    stop_file: str = "STOP"        # if this file exists, open nothing new

    # Claude
    ai_model: str = "claude-opus-5-6"
    ai_effort: str = "medium"
    ai_daily_calls: int = 100
    ai_threshold: float = 0.25     # |score x confidence| needed to act
    verdict_days: int = 1
    vol_window: int = 20
    state_file: str = "day_state.json"


def load(env=os.environ) -> Config:
    values = {}
    for f in fields(Config):
        raw = env.get("DAYTRADER_" + f.name.upper())
        if raw is None or raw == "":
            continue
        if f.type is bool:
            values[f.name] = raw.lower() in ("1", "true", "yes", "on")
        else:
            values[f.name] = f.type(raw)
    return Config(**values)
