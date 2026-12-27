"""One autonomous trading cycle: look at the account, decide, send orders."""

import hashlib
import logging
import math
import os
from datetime import date, datetime, timedelta, timezone

from .broker import BrokerError
from .config import Config
from .strategy import score, target_weights

log = logging.getLogger("autotrader")
PREFIX = "at-"
MIN_UNIVERSE_DATA = 0.5  # abort if fewer symbols than this come back with data


def norm(symbol: str) -> str:
    """Alpaca reports crypto positions as BTCUSD but orders as BTC/USD."""
    return symbol.replace("/", "")


def order_id(symbol, side, now):
    """Stable within a minute, so two overlapping runs cannot double an order."""
    digest = hashlib.sha1(f"{symbol}|{side}".encode()).hexdigest()[:12]
    return f"{PREFIX}{now:%Y%m%d%H%M}-{digest}"


def round_price(price):
    return round(price, 2 if price >= 1 else 6)


class Engine:
    def __init__(self, broker, cfg: Config, dry_run=False, today=None, analyst=None):
        self.analyst = analyst
        self.broker, self.cfg, self.dry_run = broker, cfg, dry_run
        self.today = today or date.today()
        self.orders = []

    def send(self, symbol, qty, side, price, tif):
        if qty <= 0 or price <= 0:
            return
        up = side == "buy"
        limit = round_price(price * (1 + self.cfg.slippage if up else 1 - self.cfg.slippage))
        order = {"symbol": symbol, "qty": qty, "side": side, "limit_price": limit, "tif": tif}
        log.info("%s%s", "DRY RUN " if self.dry_run else "", order)
        self.orders.append(order)
        if self.dry_run:
            return
        try:
            self.broker.submit(symbol, qty, side, limit, tif, order_id(symbol, side, datetime.now(timezone.utc)))
        except BrokerError as e:  # one rejected order must not stop the rest
            log.warning("order rejected: %s", e)

    def close(self, position, market_open):
        """Exit a position entirely."""
        kind = position["asset_class"]
        if kind != "crypto" and not market_open:
            return
        symbol, qty = position["symbol"], float(position["qty"])
        side = "sell" if qty > 0 else "buy"
        size = position["qty"].lstrip("-")
        price = float(position["current_price"])
        if kind == "us_option":
            bid, ask = self.broker.option_quote(symbol)
            price = (bid if side == "sell" else ask) or price
        self.send(symbol, float(size) if kind == "crypto" else int(abs(qty)), side, price,
                  "gtc" if kind == "crypto" else "day")

    def run(self):
        cfg, broker = self.cfg, self.broker
        if os.path.exists(cfg.stop_file):
            log.warning("%s exists: not trading", cfg.stop_file)
            return []
        account = broker.account()
        if account.get("trading_blocked") or account.get("account_blocked"):
            raise BrokerError("account is blocked from trading")
        equity = float(account["equity"])
        if equity <= 0:
            return []
        if not self.dry_run:
            broker.cancel_open_orders(PREFIX)
        market_open = broker.market_open()
        positions = broker.positions()

        peak = max(broker.peak_equity(cfg.peak_since), equity)
        drawdown = 1 - equity / peak
        if drawdown >= cfg.max_drawdown:
            log.error("drawdown %.1f%%: liquidating", drawdown * 100)
            for p in positions:
                self.close(p, market_open)
            return self.orders
        last = float(account.get("last_equity") or equity)
        halted = last > 0 and 1 - equity / last >= cfg.max_daily_loss
        if halted:
            log.warning("daily loss limit hit: exits only")

        assets = self.universe()
        held = {norm(p["symbol"]): p for p in positions if p["asset_class"] != "us_option"}
        if cfg.strategy == "ai":
            # Underlyings of held options need a view too.
            roots = {p["symbol"][:-15] for p in positions if p["asset_class"] == "us_option"}
            scores, prices = self.analyst.run(
                assets, set(held) | roots, lambda symbols: self.fetch(assets, symbols))
        else:
            scores, prices = self.scan(assets, held)

        shortable = {s for s, a in assets.items() if a.get("shortable") and a.get("easy_to_borrow")}
        crypto = {s for s, a in assets.items() if a["class"] == "crypto"}
        names = {norm(s): s for s in assets}
        weights = target_weights(
            scores, cfg, held={names[k] for k in held if k in names},
            shortable=shortable, crypto=crypto)

        for key, position in held.items():
            symbol = names.get(key)
            # No data means no opinion: never liquidate on a data gap.
            if symbol in scores and symbol not in weights:
                self.close(position, market_open)

        for symbol, weight in sorted(weights.items()):
            self.rebalance(symbol, weight, equity, prices[symbol], held.get(norm(symbol)),
                           assets[symbol], halted, market_open)

        if market_open:
            self.run_options(positions, scores, prices, assets, equity, halted)
        return self.orders

    def universe(self):
        """Ranked in full even when the stock market is closed, so crypto competes consistently."""
        assets = {}
        if self.cfg.stocks:
            assets.update({a["symbol"]: a for a in self.broker.assets("us_equity")})
        if self.cfg.crypto:
            assets.update({a["symbol"]: a for a in self.broker.assets("crypto")
                           if a["symbol"].endswith("/USD")})
        return assets

    def fetch(self, assets, symbols):
        """Daily bars for any mix of stocks and crypto."""
        cfg = self.cfg
        days = int(max(cfg.lookback + cfg.skip, cfg.trend_window) * 1.6) + 20
        bars = {}
        for is_crypto in (False, True):
            group = [s for s in symbols if (assets[s]["class"] == "crypto") == is_crypto]
            if group:
                bars.update(self.broker.bars(group, days, crypto=is_crypto))
        return bars

    def scan(self, assets, held):
        """Momentum strategy: score every tradable symbol."""
        cfg = self.cfg
        scores, prices = {}, {}
        for is_crypto in (False, True):
            symbols = [s for s, a in assets.items() if (a["class"] == "crypto") == is_crypto]
            if not symbols:
                continue
            bars = self.fetch(assets, symbols)
            if len(bars) < MIN_UNIVERSE_DATA * len(symbols):
                log.warning("data for only %d of %d symbols: skipping them", len(bars), len(symbols))
                continue
            for symbol, frame in bars.items():
                price = float(frame["close"].iloc[-1])
                if (self.today - frame.index[-1].date()).days > 5:
                    continue
                if norm(symbol) not in held:
                    liquidity = (frame["close"] * frame["volume"]).tail(20).median()
                    if not is_crypto and (price < cfg.min_price
                                          or liquidity < cfg.min_dollar_volume):
                        continue
                result = score(frame["close"].to_numpy(), cfg)
                if result:
                    scores[symbol], prices[symbol] = result, price
        log.info("scored %d of %d tradable symbols", len(scores), len(assets))
        return scores, prices

    def rebalance(self, symbol, weight, equity, price, position, asset, halted, market_open):
        is_crypto = asset["class"] == "crypto"
        if not is_crypto and not market_open:
            return
        have = float(position["qty"]) if position else 0.0
        want = weight * equity / price
        if have * want < 0:  # flip: close now, open the other side next cycle
            self.close(position, market_open=True)
            return
        delta = want - have
        opening = abs(want) > abs(have)
        if opening and halted:
            return
        if position and abs(delta) * price < self.cfg.rebalance_band * equity:
            return
        if is_crypto:
            qty = math.floor(abs(delta) * 1e6) / 1e6
            if not opening:
                qty = min(qty, abs(have))
            if qty * price < 10:
                return
        else:
            qty = math.floor(abs(delta))
        self.send(symbol, qty, "buy" if delta > 0 else "sell", price, "gtc" if is_crypto else "day")

    def run_options(self, positions, scores, prices, assets, equity, halted):
        """Express the strongest views with long calls/puts; loss is capped at premium."""
        cfg = self.cfg
        owned, spent = set(), 0.0
        for p in (p for p in positions if p["asset_class"] == "us_option"):
            # OCC symbol: ROOT + yymmdd + C/P + 8-digit strike
            symbol = p["symbol"]
            root, stamp, kind = symbol[:-15], symbol[-15:-9], symbol[-9]
            expiry = date(2000 + int(stamp[:2]), int(stamp[2:4]), int(stamp[4:]))
            view = scores.get(root, (None,))[0]
            against = view is not None and (view <= 0 if kind == "C" else view >= 0)
            if (expiry - self.today).days <= 7 or against:
                self.close(p, market_open=True)
            else:
                owned.add(root)
                spent += abs(float(p["market_value"]))
        if not cfg.options or halted:
            return

        budget = cfg.options_budget * equity
        per_trade = budget / max(cfg.option_positions, 1)
        candidates = sorted(
            (s for s, (sc, _) in scores.items()
             if sc != 0 and assets[s]["class"] == "us_equity"
             and "has_options" in (assets[s].get("attributes") or [])),
            key=lambda s: -abs(scores[s][0]))
        for symbol in candidates[:cfg.option_positions * 5]:
            if len(owned) >= cfg.option_positions or spent + per_trade > budget + 1e-9:
                break
            if symbol in owned:
                continue
            kind = "call" if scores[symbol][0] > 0 else "put"
            chain = self.broker.option_contracts(
                symbol, kind, str(self.today + timedelta(days=30)),
                str(self.today + timedelta(days=60)))
            if not chain:
                continue
            best = min(chain, key=lambda c: (abs(float(c["strike_price"]) - prices[symbol]),
                                             c["expiration_date"]))
            bid, ask = self.broker.option_quote(best["symbol"])
            if bid <= 0 or ask <= 0 or (ask - bid) / ask > 0.15:  # too wide to trade
                continue
            qty = int(per_trade // (ask * 100 * (1 + cfg.slippage)))
            if qty < 1:
                continue
            self.send(best["symbol"], qty, "buy", ask, "day")
            owned.add(symbol)
            spent += qty * ask * 100
