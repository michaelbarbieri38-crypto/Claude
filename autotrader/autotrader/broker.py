"""Minimal Alpaca REST client."""

import os
import time
from datetime import datetime, timedelta, timezone

import pandas as pd
import requests

from .config import LIVE_PHRASE

DATA = "https://data.alpaca.markets"


class BrokerError(RuntimeError):
    pass


def trading_url(env=os.environ) -> str:
    """Paper unless live is explicitly switched on AND acknowledged."""
    if env.get("ALPACA_LIVE") != "1":
        return "https://paper-api.alpaca.markets"
    if env.get("AUTOTRADER_ACCEPT_LIVE_RISK") != LIVE_PHRASE:
        raise BrokerError(f'Live trading needs AUTOTRADER_ACCEPT_LIVE_RISK="{LIVE_PHRASE}"')
    return "https://api.alpaca.markets"


class Alpaca:
    def __init__(self, env=os.environ):
        key, secret = env.get("ALPACA_API_KEY"), env.get("ALPACA_SECRET_KEY")
        if not key or not secret:
            raise BrokerError("Set ALPACA_API_KEY and ALPACA_SECRET_KEY")
        self.base = trading_url(env)
        self.live = "paper" not in self.base
        self.http = requests.Session()
        self.http.headers.update({"APCA-API-KEY-ID": key, "APCA-API-SECRET-KEY": secret})

    def _call(self, method, url, **kw):
        for attempt in range(8):
            try:
                r = self.http.request(method, url, timeout=30, **kw)
            except requests.RequestException as e:
                # A POST may have reached the broker; never resend it blindly.
                if method == "POST" or attempt == 7:
                    raise BrokerError(f"{method} {url}: {e}") from e
                time.sleep(min(2 ** attempt, 30))
                continue
            if r.status_code == 429 or (r.status_code >= 500 and method != "POST"):
                time.sleep(min(2 ** attempt, 30))  # rate limit is per minute
                continue
            if r.status_code >= 400:
                raise BrokerError(f"{method} {url} -> {r.status_code}: {r.text[:300]}")
            return r.json() if r.content else None
        raise BrokerError(f"{method} {url}: gave up after retries")

    def _get(self, path, base=None, **params):
        return self._call("GET", (base or self.base) + path, params=params)

    # account
    def account(self):
        return self._get("/v2/account")

    def positions(self):
        return self._get("/v2/positions")

    def market_open(self) -> bool:
        return self._get("/v2/clock")["is_open"]

    def peak_equity(self, since: str = "") -> float:
        params = {"timeframe": "1D"}
        if since:
            params["start"] = since + "T00:00:00Z"
        else:
            params["period"] = "1A"
        history = self._get("/v2/account/portfolio/history", **params)
        return max((e for e in history.get("equity") or [] if e), default=0.0)

    # universe
    def assets(self, asset_class):
        return [a for a in self._get("/v2/assets", status="active", asset_class=asset_class)
                if a["tradable"]]

    # prices
    def bars(self, symbols, days, crypto=False, timeframe="1Day", start=None, feed=None):
        """{symbol: DataFrame[open, high, low, close, volume]}; daily unless told otherwise."""
        now = datetime.now(timezone.utc)
        url = "/v1beta3/crypto/us/bars" if crypto else "/v2/stocks/bars"
        rows = {}
        batches = [symbols[i:i + 200] for i in range(0, len(symbols), 200)]
        while batches:
            batch = batches.pop()
            params = {
                "symbols": ",".join(batch),
                "timeframe": timeframe,
                "start": (start or now - timedelta(days=days)).astimezone(
                    timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
                "limit": 10000,
            }
            if not crypto and feed:
                params.update(feed=feed, adjustment="all")
            elif not crypto:
                # Full-market (SIP) history is free when it is at least 15 minutes old.
                params.update(feed="sip", adjustment="all",
                              end=(now - timedelta(minutes=16)).strftime("%Y-%m-%dT%H:%M:%SZ"))
            while True:
                try:
                    page = self._get(url, base=DATA, **params)
                except BrokerError as e:
                    if "invalid symbol" not in str(e):
                        raise
                    # Split until the offending symbol is alone, then drop it.
                    if len(batch) > 1:
                        half = len(batch) // 2
                        batches += [batch[:half], batch[half:]]
                    break
                for symbol, bars in (page.get("bars") or {}).items():
                    rows.setdefault(symbol, []).extend(bars)
                if not page.get("next_page_token"):
                    break
                params["page_token"] = page["next_page_token"]
        out = {}
        for symbol, bars in rows.items():
            frame = pd.DataFrame(bars)
            frame.index = pd.to_datetime(frame["t"])
            frame = frame.rename(columns={"o": "open", "h": "high", "l": "low",
                                          "c": "close", "v": "volume"})
            out[symbol] = frame[[c for c in ("open", "high", "low", "close", "volume")
                                 if c in frame]]
        return out

    def news(self, since, pages=20):
        """Newest-first articles since a datetime."""
        params = {"start": since.strftime("%Y-%m-%dT%H:%M:%SZ"), "limit": 50, "sort": "desc"}
        out = []
        for _ in range(pages):
            page = self._get("/v1beta1/news", base=DATA, **params)
            out += page.get("news") or []
            if not page.get("next_page_token"):
                break
            params["page_token"] = page["next_page_token"]
        return out

    # options
    def option_contracts(self, underlying, kind, min_exp, max_exp):
        params = {"underlying_symbols": underlying, "type": kind, "status": "active",
                  "expiration_date_gte": min_exp, "expiration_date_lte": max_exp, "limit": 1000}
        out = []
        while True:
            page = self._get("/v2/options/contracts", **params)
            out += page.get("option_contracts") or []
            if not page.get("next_page_token"):
                return [c for c in out if c.get("tradable")]
            params["page_token"] = page["next_page_token"]

    def option_quote(self, symbol):
        """(bid, ask); zeros if there is no quote."""
        page = self._get("/v1beta1/options/quotes/latest", base=DATA,
                         symbols=symbol, feed="indicative")
        q = (page.get("quotes") or {}).get(symbol) or {}
        return float(q.get("bp") or 0), float(q.get("ap") or 0)

    # orders
    def cancel_open_orders(self, prefix):
        for order in self._get("/v2/orders", status="open", limit=500):
            if order["client_order_id"].startswith(prefix):
                self._call("DELETE", f"{self.base}/v2/orders/{order['id']}")

    def submit(self, symbol, qty, side, limit_price, tif, client_order_id):
        return self._call("POST", self.base + "/v2/orders", json={
            "symbol": symbol, "qty": str(qty), "side": side, "type": "limit",
            "limit_price": str(limit_price), "time_in_force": tif,
            "client_order_id": client_order_id,
        })

    # day trading
    def clock(self):
        return self._get("/v2/clock")

    def orders(self, after):
        return self._get("/v2/orders", status="all", nested="true", limit=500,
                         after=after.strftime("%Y-%m-%dT%H:%M:%SZ"))

    def submit_bracket(self, symbol, qty, side, limit_price, stop, target, client_order_id):
        return self._call("POST", self.base + "/v2/orders", json={
            "symbol": symbol, "qty": str(qty), "side": side, "type": "limit",
            "limit_price": str(limit_price), "time_in_force": "day", "order_class": "bracket",
            "take_profit": {"limit_price": str(target)}, "stop_loss": {"stop_price": str(stop)},
            "client_order_id": client_order_id,
        })

    def cancel_symbol(self, symbol):
        for order in self._get("/v2/orders", status="open", symbols=symbol, limit=500):
            self._call("DELETE", f"{self.base}/v2/orders/{order['id']}")

    def close_position(self, symbol):
        return self._call("DELETE", f"{self.base}/v2/positions/{symbol}")
