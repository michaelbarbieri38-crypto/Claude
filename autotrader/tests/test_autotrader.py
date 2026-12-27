from datetime import date

import numpy as np
import pandas as pd
import pytest

from autotrader import backtest
from autotrader.broker import Alpaca, BrokerError, trading_url
from autotrader.config import LIVE_PHRASE, Config, load
from autotrader.engine import Engine
from autotrader.strategy import score, target_weights

TODAY = date(2027, 1, 6)


def series(drift, n=200, seed=1):
    noise = np.random.default_rng(seed).normal(0, 0.01, n)
    return 100 * np.exp(np.cumsum(drift + noise))


def frame(closes):
    index = pd.date_range(end=TODAY, periods=len(closes), tz="UTC")
    return pd.DataFrame({"close": closes, "volume": 1e6}, index=index)


def asset(symbol, cls="us_equity", **extra):
    return {"symbol": symbol, "class": cls, "tradable": True, "shortable": True,
            "easy_to_borrow": True, "attributes": [], **extra}


class Fake:
    def __init__(self, equity=100_000, last=100_000, peak=100_000, positions=(),
                 data=True, attributes=()):
        self.equity, self.last, self.peak = equity, last, peak
        self._positions, self.data, self.sent = list(positions), data, []
        self.attributes = list(attributes)

    def account(self):
        return {"equity": str(self.equity), "last_equity": str(self.last)}

    def positions(self):
        return self._positions

    def market_open(self):
        return True

    def peak_equity(self, since=""):
        return self.peak

    def cancel_open_orders(self, prefix):
        pass

    def assets(self, cls):
        if cls == "crypto":
            return [asset("BTC/USD", "crypto", shortable=False)]
        return [asset(s, attributes=self.attributes) for s in ("UP", "DOWN")]

    def bars(self, symbols, days, crypto=False):
        if not self.data:
            return {}
        drift = {"UP": 0.004, "DOWN": -0.004, "BTC/USD": 0.003}
        return {s: frame(series(drift[s])) for s in symbols}

    def option_contracts(self, underlying, kind, lo, hi):
        return [{"symbol": f"{underlying}270219{kind[0].upper()}00100000",
                 "strike_price": "100", "expiration_date": "2027-02-19"}]

    def option_quote(self, symbol):
        return 2.0, 2.1

    def submit(self, *order):
        self.sent.append(order)


def position(symbol, qty, price=100, cls="us_equity"):
    return {"symbol": symbol, "qty": str(qty), "current_price": str(price),
            "asset_class": cls, "market_value": str(float(qty) * price)}


def run(broker, **cfg):
    cfg.setdefault("strategy", "momentum")
    return Engine(broker, Config(stop_file="/nonexistent", **cfg), today=TODAY).run()


def test_score_sign_and_short_history():
    cfg = Config()
    assert score(series(0.004), cfg)[0] > 0
    assert score(series(-0.004), cfg)[0] < 0
    assert score(series(0.004, n=50), cfg) is None


def test_weight_caps():
    cfg = Config(positions=4, max_position=0.5, max_short=0.1, max_crypto=0.1)
    scores = {"A": (3, .2), "B": (2, .2), "C": (-5, .2), "X": (4, .2)}
    w = target_weights(scores, cfg, shortable={"C"}, crypto={"X"})
    assert w["C"] == pytest.approx(-0.1) and w["X"] == pytest.approx(0.1)
    assert sum(map(abs, w.values())) <= cfg.max_gross + 1e-9
    assert "C" not in target_weights(scores, cfg)  # not shortable


def test_live_needs_acknowledgement():
    assert "paper" in trading_url({})
    with pytest.raises(BrokerError):
        trading_url({"ALPACA_LIVE": "1"})
    live = trading_url({"ALPACA_LIVE": "1", "AUTOTRADER_ACCEPT_LIVE_RISK": LIVE_PHRASE})
    assert "paper" not in live


def test_env_config():
    cfg = load({"AUTOTRADER_OPTIONS": "false", "AUTOTRADER_POSITIONS": "5"})
    assert cfg.options is False and cfg.positions == 5


def test_opens_long_short_and_crypto_within_limits():
    orders = {o["symbol"]: o for o in run(Fake())}
    assert orders["UP"]["side"] == "buy"
    assert orders["DOWN"]["side"] == "sell"
    assert orders["BTC/USD"]["tif"] == "gtc"
    assert all(o["qty"] * o["limit_price"] <= 100_000 * 0.11 for o in orders.values())


def test_buys_options_within_budget():
    orders = run(Fake(attributes=["has_options"]))
    options = [o for o in orders if len(o["symbol"]) > 15]
    assert {o["symbol"][-9] for o in options} == {"C", "P"}
    assert sum(o["qty"] * 2.1 * 100 for o in options) <= 5_000


def test_drawdown_liquidates_only():
    broker = Fake(equity=70_000, positions=[position("UP", 10)])
    assert [(o["symbol"], o["side"]) for o in run(broker)] == [("UP", "sell")]


def test_daily_loss_blocks_new_positions():
    assert run(Fake(equity=90_000, last=100_000)) == []


def test_data_outage_never_liquidates():
    assert run(Fake(data=False, positions=[position("UP", 10)])) == []


def test_closed_market_orders_crypto_only():
    broker = Fake()
    broker.market_open = lambda: False
    assert [o["symbol"] for o in run(broker)] == ["BTC/USD"]


def test_bad_symbol_does_not_sink_the_batch():
    broker = Alpaca({"ALPACA_API_KEY": "k", "ALPACA_SECRET_KEY": "s"})

    def get(url, base=None, **params):
        symbols = params["symbols"].split(",")
        if "BAD" in symbols:
            raise BrokerError("400: invalid symbol: BAD")
        return {"bars": {s: [{"t": "2027-01-05T05:00:00Z", "c": 1, "v": 1}] for s in symbols}}

    broker._get = get
    assert sorted(broker.bars(["A", "BAD", "C"], 10)) == ["A", "C"]


def test_stop_file(tmp_path):
    stop = tmp_path / "STOP"
    stop.touch()
    assert Engine(Fake(), Config(stop_file=str(stop)), today=TODAY).run() == []


def test_backtest_has_no_lookahead():
    index = pd.bdate_range("2020-01-01", periods=300)
    closes = pd.DataFrame({"A": series(0.002, 300), "B": series(-0.002, 300, 2)}, index=index)
    full = backtest.run(closes, Config())
    part = backtest.run(closes.iloc[:250], Config())
    pd.testing.assert_series_equal(full.iloc[:len(part)], part, check_freq=False)
