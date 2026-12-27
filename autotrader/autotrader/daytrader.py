"""Autonomous day trader: opening-range breakouts, filtered by Claude's read of the news.

Every entry is a bracket order, so the stop and target live at the broker.
Everything is closed before the bell.
"""

import logging
import math
import os
import time
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

from .broker import BrokerError
from .config import Config

log = logging.getLogger("autotrader")
NY = ZoneInfo("America/New_York")
PREFIX = "dt-"
BAR = timedelta(minutes=5)
LIVE = {"new", "accepted", "held", "pending_new", "partially_filled"}


def signal(day, cfg: Config):
    """(side, price, stop, target) if the LAST bar is the first close outside the range.

    `day` holds one session's completed 5-minute bars (high, low, close), New York time.
    """
    if day.empty:
        return None
    opening = day.index[-1].normalize() + timedelta(hours=9, minutes=30)
    range_end = opening + timedelta(minutes=cfg.range_minutes)
    first = day[(day.index >= opening) & (day.index < range_end)]
    after = day[day.index >= range_end]
    if len(first) < cfg.range_minutes // 5 or after.empty:
        return None
    high, low = float(first["high"].max()), float(first["low"].min())
    outside = after[(after["close"] > high) | (after["close"] < low)]
    if outside.empty or outside.index[0] != after.index[-1]:
        return None  # nothing yet, or it already broke out and we would be chasing
    price = float(after["close"].iloc[-1])
    side = "buy" if price > high else "sell"
    stop = round((high + low) / 2, 2)
    risk = abs(price - stop)
    if risk < cfg.min_stop * price:  # would be stopped out by noise and spread
        return None
    target = round(price + cfg.reward_risk * risk * (1 if side == "buy" else -1), 2)
    return (side, price, stop, target) if target > 0 else None


class DayTrader:
    def __init__(self, broker, cfg: Config, analyst=None, dry_run=False):
        self.broker, self.cfg, self.analyst, self.dry_run = broker, cfg, analyst, dry_run
        self.day = self.built = None
        self.watch = {}       # symbol -> allowed sides
        self.planned = set()  # entered (or, in a dry run, would have)

    # --- choosing what to watch -------------------------------------------------
    def build_watchlist(self):
        cfg = self.cfg
        assets = {a["symbol"]: a for a in self.broker.assets("us_equity")}
        shortable = {s for s, a in assets.items()
                     if cfg.shorting and a.get("shortable") and a.get("easy_to_borrow")}
        if self.analyst:
            scores, prices = self.analyst.run(assets, set(), self.daily_bars)
            watch = {s: {"buy"} if v > 0 else {"sell"} for s, (v, _) in scores.items() if v}
        else:  # news only, either direction
            news = self.broker.news(datetime.now(timezone.utc) - timedelta(hours=cfg.news_hours))
            names = [s for a in news if len(a.get("symbols") or []) <= 5 for s in a["symbols"]]
            names = sorted({s for s in names if s in assets}, key=lambda s: -names.count(s))
            bars = self.daily_bars(names[:cfg.max_candidates * 4])
            prices = {s: float(f["close"].iloc[-1]) for s, f in bars.items()
                      if (f["close"] * f["volume"]).tail(20).median() >= cfg.min_dollar_volume}
            watch = {s: {"buy", "sell"} for s in names if s in prices}
            watch = dict(list(watch.items())[:cfg.max_candidates])
        self.watch = {}
        for symbol, sides in watch.items():
            if symbol not in shortable:
                sides = sides - {"sell"}
            if sides and prices[symbol] >= cfg.day_min_price:
                self.watch[symbol] = sides
        log.info("watching %d symbols: %s", len(self.watch), " ".join(sorted(self.watch)))

    def daily_bars(self, symbols):
        return self.broker.bars(symbols, 250)

    # --- trading ----------------------------------------------------------------
    def our_orders(self, now):
        """Entry orders this bot placed in the last week."""
        return [o for o in self.broker.orders(now - timedelta(days=7))
                if o["client_order_id"].startswith(PREFIX)]

    def close(self, symbol, why):
        log.info("%sclosing %s: %s", "DRY RUN " if self.dry_run else "", symbol, why)
        if self.dry_run:
            return
        try:
            self.broker.cancel_symbol(symbol)
            self.broker.close_position(symbol)
        except BrokerError as e:  # cancels take a moment; the next tick retries
            log.warning("%s not closed yet: %s", symbol, e)

    def manage(self, orders, positions, now, closing_time):
        """Flatten, drop stale entries, and never hold a position without a stop."""
        today = f"{PREFIX}{now.astimezone(NY):%Y%m%d}-"
        ours = {}
        for order in sorted(orders, key=lambda o: o["submitted_at"]):
            ours[order["symbol"]] = order  # latest entry wins
        for symbol, order in ours.items():
            age = now - datetime.fromisoformat(order["submitted_at"])
            if symbol in positions:
                protected = any(leg["status"] in LIVE for leg in order.get("legs") or [])
                if closing_time:
                    self.close(symbol, "end of session")
                elif not order["client_order_id"].startswith(today):
                    self.close(symbol, "left over from an earlier day")
                elif order["status"] == "filled" and not protected:
                    self.close(symbol, "no live stop")
                elif order["status"] != "filled" and age > BAR:
                    self.close(symbol, "partly filled, so the stop is not active")
            elif order["status"] in LIVE and (closing_time or age > BAR) and not self.dry_run:
                log.info("cancelling unfilled %s entry", symbol)
                self.broker.cancel_symbol(symbol)

    def enter(self, now, equity, taken):
        cfg = self.cfg
        symbols = [s for s in self.watch if s not in taken]
        if not symbols or len(taken) >= cfg.max_trades:
            return
        ny = now.astimezone(NY)
        opening = ny.replace(hour=9, minute=30, second=0, microsecond=0)
        bars = self.broker.bars(symbols, 1, timeframe="5Min", start=opening, feed=cfg.feed)
        for symbol, frame in sorted(bars.items()):
            if len(taken) >= cfg.max_trades:
                break
            frame = frame.tz_convert(NY)
            done = frame[frame.index + BAR <= ny]
            if done.empty or ny - (done.index[-1] + BAR) > BAR:  # stale
                continue
            found = signal(done, cfg)
            if not found or found[0] not in self.watch[symbol]:
                continue
            side, price, stop, target = found
            limit = round(price * (1 + cfg.day_slippage * (1 if side == "buy" else -1)), 2)
            qty = math.floor(min(cfg.risk_per_trade * equity / abs(limit - stop),
                                 cfg.max_position * equity / limit))
            if qty < 1:
                continue
            log.info("%s%s %d %s limit %.2f stop %.2f target %.2f",
                     "DRY RUN " if self.dry_run else "", side, qty, symbol, limit, stop, target)
            taken.add(symbol)
            self.planned.add(symbol)
            if self.dry_run:
                continue
            try:  # the id makes the broker itself refuse a second entry today
                self.broker.submit_bracket(symbol, qty, side, limit, stop, target,
                                           f"{PREFIX}{ny:%Y%m%d}-{symbol}")
            except BrokerError as e:
                log.warning("%s rejected: %s", symbol, e)

    def tick(self, now=None):
        """One look at the market. Returns seconds to sleep."""
        cfg = self.cfg
        now = now or datetime.now(timezone.utc)
        clock = self.broker.clock()
        if not clock["is_open"]:
            wait = (datetime.fromisoformat(clock["next_open"]) - now).total_seconds()
            return max(30, min(wait, 900))
        ny = now.astimezone(NY)
        close = datetime.fromisoformat(clock["next_close"])  # handles early closes
        closing_time = now >= close - timedelta(minutes=cfg.flat_before_close)

        account = self.broker.account()
        equity, last = float(account["equity"]), float(account.get("last_equity") or 0)
        positions = {p["symbol"] for p in self.broker.positions()}
        orders = self.our_orders(now)
        halted = last > 0 and 1 - equity / last >= cfg.day_loss_limit
        if halted:
            log.warning("daily loss limit hit: flat until tomorrow")
        self.manage(orders, positions, now, closing_time or halted)

        opening = ny.replace(hour=9, minute=30, second=0, microsecond=0)
        cutoff = ny.replace(hour=cfg.last_entry_hour, minute=cfg.last_entry_minute,
                            second=0, microsecond=0)
        in_window = opening + timedelta(minutes=cfg.range_minutes + 5) <= ny < cutoff
        if halted or closing_time or not in_window or os.path.exists(cfg.stop_file):
            return 30
        if self.day != ny.date():
            self.planned, self.built, self.day = set(), None, ny.date()
        if self.built is None or now - self.built >= timedelta(minutes=30):
            self.build_watchlist()
            self.built = now
        today = f"{PREFIX}{ny:%Y%m%d}-"
        taken = self.planned | {o["symbol"] for o in orders
                                if o["client_order_id"].startswith(today)}
        self.enter(now, equity, taken)
        return 30

    def run(self):
        while True:
            try:
                wait = self.tick()
            except Exception:  # never die with positions open
                logging.exception("tick failed")
                wait = 30
            time.sleep(wait)
