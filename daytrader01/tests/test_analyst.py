import json
from datetime import datetime, timezone
from types import SimpleNamespace

import pandas as pd
import pytest

from daytrader01.analyst import Analyst
from daytrader01.broker import BrokerError, trading_url
from daytrader01.config import LIVE_PHRASE, Config, load

NOW = datetime(2027, 1, 6, 15, tzinfo=timezone.utc)


class Broker:
    def news(self, since):
        return [{"id": 1, "symbols": ["UP"], "headline": "Beats", "summary": "", "created_at": "x"}]


class NoFilings:
    def recent_8k(self, hours):
        return {}


class Claude:
    def __init__(self):
        self.calls = []
        self.beta = SimpleNamespace(messages=SimpleNamespace(create=self.create))

    def create(self, **request):
        self.calls.append(request)
        text = json.dumps({"score": -0.9, "confidence": 0.8, "reason": "r"})
        return SimpleNamespace(stop_reason="end_turn",
                               content=[SimpleNamespace(type="text", text=text)])


def bars(symbols):
    index = pd.date_range(end=NOW, periods=30)
    return {s: pd.DataFrame({"close": range(100, 130), "volume": 1e6}, index=index)
            for s in symbols}


def test_scores_news_names_once(tmp_path):
    claude = Claude()
    analyst = Analyst(Broker(), NoFilings(), Config(state_file=str(tmp_path / "s.json")),
                      client=claude, now=NOW, horizon="today")
    assets = {"UP": {"class": "us_equity"}, "QUIET": {"class": "us_equity"}}
    for _ in range(2):
        scores, _prices = analyst.run(assets, set(), bars)
    assert list(scores) == ["UP"] and scores["UP"][0] < 0
    assert len(claude.calls) == 1 and "today" in claude.calls[0]["system"]


def test_live_needs_acknowledgement():
    assert "paper" in trading_url({})
    with pytest.raises(BrokerError):
        trading_url({"ALPACA_LIVE": "1"})
    assert "paper" not in trading_url(
        {"ALPACA_LIVE": "1", "DAYTRADER_ACCEPT_LIVE_RISK": LIVE_PHRASE})


def test_env_config():
    cfg = load({"DAYTRADER_AI": "false", "DAYTRADER_MAX_TRADES": "2"})
    assert cfg.ai is False and cfg.max_trades == 2
