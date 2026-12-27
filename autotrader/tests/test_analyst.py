import json
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

from test_autotrader import TODAY, Fake, position

from autotrader.analyst import Analyst
from autotrader.config import Config
from autotrader.engine import Engine
from autotrader.sec import html_to_text

NOW = datetime(TODAY.year, TODAY.month, TODAY.day, 15, tzinfo=timezone.utc)


class NewsBroker(Fake):
    articles = [{"id": 1, "symbols": ["UP"], "headline": "Beats", "summary": "",
                 "created_at": "x"}]

    def news(self, since):
        return self.articles


class NoFilings:
    def recent_8k(self, hours):
        return {}


class Claude:
    def __init__(self, score=0.9, stop="end_turn"):
        self.calls, self.score, self.stop = [], score, stop
        self.beta = SimpleNamespace(messages=SimpleNamespace(create=self.create))

    def create(self, **request):
        self.calls.append(request)
        text = json.dumps({"score": self.score, "confidence": 0.8, "reason": "r"})
        return SimpleNamespace(stop_reason=self.stop,
                               content=[SimpleNamespace(type="text", text=text)])


def trade(tmp_path, broker, claude, now=NOW, **cfg):
    cfg = Config(stop_file="/nonexistent", state_file=str(tmp_path / "state.json"), **cfg)
    analyst = Analyst(broker, NoFilings(), cfg, client=claude, now=now)
    return Engine(broker, cfg, today=TODAY, analyst=analyst).run()


def test_trades_only_what_has_news(tmp_path):
    claude = Claude()
    orders = trade(tmp_path, NewsBroker(), claude)
    assert [(o["symbol"], o["side"]) for o in orders] == [("UP", "buy")]
    assert len(claude.calls) == 1


def test_bad_news_shorts(tmp_path):
    assert trade(tmp_path, NewsBroker(), Claude(score=-0.9))[0]["side"] == "sell"


def test_unchanged_evidence_is_not_paid_for_twice(tmp_path):
    broker, claude = NewsBroker(), Claude()
    trade(tmp_path, broker, claude)
    trade(tmp_path, broker, claude)
    assert len(claude.calls) == 1
    broker.articles = broker.articles + [dict(broker.articles[0], id=2)]
    trade(tmp_path, broker, claude)
    assert len(claude.calls) == 2


def test_weak_view_closes_holding_but_failed_call_does_not(tmp_path):
    broker = NewsBroker(positions=[position("UP", 10)])
    assert trade(tmp_path, broker, Claude(stop="refusal")) == []
    assert trade(tmp_path, broker, Claude(score=0.1))[0]["side"] == "sell"


def test_daily_call_ceiling(tmp_path):
    claude = Claude()
    assert trade(tmp_path, NewsBroker(), claude, ai_daily_calls=0) == []
    assert claude.calls == []


def test_verdict_lapses(tmp_path):
    broker, claude = NewsBroker(), Claude()
    trade(tmp_path, broker, claude)
    broker.articles = []
    assert trade(tmp_path, broker, claude, now=NOW + timedelta(days=4)) == []


def test_html_to_text():
    assert html_to_text("<style>a{}</style><p>Revenue&nbsp;up <b>9%</b></p>") == "Revenue up 9%"
