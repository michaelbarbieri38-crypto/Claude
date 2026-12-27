from datetime import datetime, timedelta

import pandas as pd

from daytrader01 import backtest
from daytrader01.config import Config
from daytrader01.daytrader import NY, DayTrader, signal

OPEN = datetime(2027, 1, 6, 9, 30, tzinfo=NY)


def bars(closes):
    """Three range bars between 99 and 101, then the given closes."""
    rows = [(100, 101, 99, 100)] * 3 + [(c, c + .1, c - .1, c) for c in closes]
    index = pd.DatetimeIndex([OPEN + timedelta(minutes=5 * i) for i in range(len(rows))])
    return pd.DataFrame(rows, columns=["open", "high", "low", "close"], index=index)


def test_signal_long_short_and_no_chasing():
    cfg = Config()
    assert signal(bars([102]), cfg) == ("buy", 102.0, 100.0, 106.0)
    assert signal(bars([98]), cfg) == ("sell", 98.0, 100.0, 94.0)
    assert signal(bars([100.5]), cfg) is None
    assert signal(bars([102, 103]), cfg) is None


def asset(symbol):
    return {"symbol": symbol, "class": "us_equity", "tradable": True, "shortable": True,
            "easy_to_borrow": True}


class Fake:
    def __init__(self, equity=100_000, last=100_000, positions=()):
        self.equity, self.last, self._positions = equity, last, list(positions)

    def account(self):
        return {"equity": str(self.equity), "last_equity": str(self.last)}

    def positions(self):
        return self._positions


class Day(Fake):
    def __init__(self, orders=(), held=(), **kw):
        super().__init__(positions=[{"symbol": s} for s in held], **kw)
        self._orders, self.brackets, self.closed, self.cancelled = list(orders), [], [], []

    def clock(self):
        return {"is_open": True, "next_close": OPEN.replace(hour=16, minute=0).isoformat(),
                "next_open": ""}

    def assets(self, cls):
        return [asset("UP")]

    def news(self, since):
        return [{"symbols": ["UP"]}]

    def bars(self, symbols, days, timeframe="1Day", **kw):
        if timeframe == "1Day":
            index = pd.date_range(end=OPEN, periods=30)
            return {"UP": pd.DataFrame({"close": 100.0, "volume": 1e6}, index=index)}
        return {"UP": bars([102])}

    def orders(self, after):
        return self._orders

    def submit_bracket(self, *order):
        self.brackets.append(order)

    def cancel_symbol(self, symbol):
        self.cancelled.append(symbol)

    def close_position(self, symbol):
        self.closed.append(symbol)


def at(hour, minute):
    return OPEN.replace(hour=hour, minute=minute)


def trader(broker):
    return DayTrader(broker, Config(stop_file="/nonexistent", ai=False))


def entry(status="filled", leg="new", when=None, day="20270106"):
    when = when or at(9, 50)
    return {"symbol": "UP", "client_order_id": f"dt-{day}-UP", "status": status,
            "submitted_at": when.isoformat(), "legs": [{"status": leg}]}


def test_enters_once_with_sized_bracket():
    broker = Day()
    bot = trader(broker)
    bot.tick(at(9, 50))
    bot.tick(at(9, 50))
    (symbol, qty, side, limit, stop, target, oid), = broker.brackets
    assert (symbol, side, stop, target, oid) == ("UP", "buy", 100.0, 106.0, "dt-20270106-UP")
    assert qty * (limit - stop) <= 500 and qty * limit <= 10_000


def test_no_entries_late_or_after_daily_loss():
    late = Day()
    trader(late).tick(at(13, 0))
    losing = Day(equity=97_000)
    trader(losing).tick(at(9, 50))
    assert late.brackets == losing.brackets == []


def test_flattens_before_close():
    broker = Day(orders=[entry()], held=["UP"])
    trader(broker).tick(at(15, 46))
    assert broker.closed == ["UP"]


def test_keeps_protected_position_and_closes_unprotected_ones():
    for order, closed in [(entry(), []), (entry(leg="canceled"), ["UP"]),
                          (entry(status="canceled"), ["UP"]), (entry(day="20270105"), ["UP"])]:
        broker = Day(orders=[order], held=["UP"])
        trader(broker).tick(at(10, 30))
        assert broker.closed == closed, order


def test_leaves_other_positions_alone():
    broker = Day(held=["OTHER"])
    trader(broker).tick(at(15, 46))
    assert broker.closed == []


def test_cancels_stale_entry():
    broker = Day(orders=[entry(status="new")])
    trader(broker).tick(at(10, 30))
    assert broker.cancelled == ["UP"]


def test_replay_scores_target_and_stop():
    assert round(backtest.day_trades(bars([102, 102, 107]), Config())[0], 1) == 1.8
    assert round(backtest.day_trades(bars([102, 102, 99]), Config())[0], 1) == -1.0
