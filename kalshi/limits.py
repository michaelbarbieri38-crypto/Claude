"""Daily limits on buys, remembered in a small file on your computer."""

import json
import os
from contextlib import contextmanager
from datetime import datetime, timezone
from decimal import Decimal, InvalidOperation
from pathlib import Path


class LimitError(Exception):
    pass


def state_dir():
    return Path(os.environ.get("KALSHI_STATE_DIR") or "~/.kalshi").expanduser()


def today():
    return datetime.now(timezone.utc).date().isoformat()


@contextmanager
def _locked(path):
    lock = path.with_suffix(".lock")
    try:
        os.close(os.open(lock, os.O_CREAT | os.O_EXCL | os.O_WRONLY))
    except FileExistsError:
        raise LimitError(
            f"Another order is being recorded. If none is running, delete {lock}."
        ) from None
    try:
        yield
    finally:
        lock.unlink()


def _read(path):
    """Today's buys as {client_order_id: dollars}. A damaged file blocks buying."""
    if not path.exists():
        return {}
    try:
        data = json.loads(path.read_text())
        buys = {key: Decimal(value) for key, value in data["buys"].items()}
        if data["day"] > today() or not all(v.is_finite() and v >= 0 for v in buys.values()):
            raise ValueError("bad date or amount")
    except (OSError, ValueError, KeyError, TypeError, AttributeError, InvalidOperation):
        raise LimitError(
            f"Cannot trust the spending record {path}. Check your orders on Kalshi "
            "before fixing or deleting it."
        ) from None
    return buys if data["day"] == today() else {}


def _write(path, buys):
    temporary = path.with_suffix(".tmp")
    temporary.write_text(
        json.dumps({"day": today(), "buys": {k: str(v) for k, v in buys.items()}})
    )
    os.replace(temporary, path)


class DailyLimit:
    def __init__(self, live, max_dollars, max_orders):
        self.path = state_dir() / f"spend-{'live' if live else 'demo'}.json"
        self.max_dollars = max_dollars
        self.max_orders = max_orders

    def used(self):
        buys = _read(self.path)
        return sum(buys.values(), Decimal(0)), len(buys)

    def check(self, amount):
        spent, orders = self.used()
        if orders >= self.max_orders:
            raise LimitError(f"You have already sent {orders} buys today (limit {self.max_orders}).")
        if spent + amount > self.max_dollars:
            raise LimitError(
                f"This buy could cost ${amount:.2f} and you have used ${spent:.2f} of "
                f"today's ${self.max_dollars:.2f} limit."
            )

    def reserve(self, order_id, amount):
        """Count a buy before it is sent, so a lost reply still counts."""
        self.path.parent.mkdir(parents=True, exist_ok=True)
        with _locked(self.path):
            self.check(amount)
            buys = _read(self.path)
            buys[order_id] = amount
            _write(self.path, buys)

    def release(self, order_id):
        """Give back a buy that Kalshi definitely refused."""
        with _locked(self.path):
            buys = _read(self.path)
            buys.pop(order_id, None)
            _write(self.path, buys)
