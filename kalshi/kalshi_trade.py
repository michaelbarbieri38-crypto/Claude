#!/usr/bin/env python3
"""Place Kalshi orders from the command line, one confirmed order at a time.

Uses the demo (play money) exchange unless --live is given.
"""

import argparse
import base64
import json
import os
import sys
import time
import uuid
from decimal import ROUND_CEILING, Decimal, InvalidOperation
from http.client import HTTPException
from urllib.error import HTTPError, URLError
from urllib.parse import quote, urlencode, urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener

from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import padding
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey

from limits import DailyLimit, LimitError

DEMO_URL = "https://external-api.demo.kalshi.co/trade-api/v2"
LIVE_URL = "https://external-api.kalshi.com/trade-api/v2"
DEFAULT_MAX_ORDER_DOLLARS = Decimal("25")
DEFAULT_MAX_DAILY_DOLLARS = Decimal("50")
DEFAULT_MAX_DAILY_ORDERS = 10
# Standard taker rate. Some markets charge a different multiple of it.
TAKER_FEE_RATE = Decimal("0.07")


class KalshiError(Exception):
    pass


class OutcomeUnknown(KalshiError):
    """The request may or may not have reached the exchange."""


class _NoRedirect(HTTPRedirectHandler):
    # A redirect would carry the signed headers to another address.
    def redirect_request(self, *args, **kwargs):
        return None


class Client:
    def __init__(self, base_url, key_id=None, private_key=None):
        self.base_url = base_url
        self.key_id = key_id
        self.private_key = private_key
        self.opener = build_opener(_NoRedirect)

    def auth_headers(self, method, url, timestamp_ms=None):
        if not (self.key_id and self.private_key):
            raise KalshiError(
                "Set KALSHI_API_KEY_ID and KALSHI_PRIVATE_KEY_PATH first (see README.md)."
            )
        timestamp = str(timestamp_ms or int(time.time() * 1000))
        # The signature covers the path without the query string.
        message = (timestamp + method + urlsplit(url).path).encode()
        if isinstance(self.private_key, Ed25519PrivateKey):
            signature = self.private_key.sign(message)
        else:
            signature = self.private_key.sign(
                message,
                padding.PSS(
                    mgf=padding.MGF1(hashes.SHA256()),
                    salt_length=padding.PSS.DIGEST_LENGTH,
                ),
                hashes.SHA256(),
            )
        return {
            "KALSHI-ACCESS-KEY": self.key_id,
            "KALSHI-ACCESS-SIGNATURE": base64.b64encode(signature).decode(),
            "KALSHI-ACCESS-TIMESTAMP": timestamp,
        }

    def request(self, method, path, params=None, body=None, auth=True):
        url = self.base_url + path
        if params:
            url += "?" + urlencode(params)
        headers = {"Accept": "application/json", "User-Agent": "kalshi-cli"}
        if auth:
            headers.update(self.auth_headers(method, url))
        data = None
        if body is not None:
            data = json.dumps(body).encode()
            headers["Content-Type"] = "application/json"
        request = Request(url, data=data, headers=headers, method=method)
        try:
            with self.opener.open(request, timeout=20) as response:
                return json.loads(response.read() or b"{}")
        except HTTPError as error:
            try:
                detail = error.read().decode(errors="replace")[:500]
            except (OSError, HTTPException):
                detail = "(no details)"
            # A timeout or conflict does not prove the order was refused.
            unclear = error.code >= 500 or error.code in (408, 409)
            kind = OutcomeUnknown if unclear else KalshiError
            raise kind(f"Kalshi returned HTTP {error.code}: {detail}") from None
        except (OSError, HTTPException, ValueError) as error:
            raise OutcomeUnknown(f"No usable reply from Kalshi: {error}") from None


def parse_decimal(text, name, places):
    try:
        value = Decimal(text)
    except InvalidOperation:
        raise KalshiError(f"{name} must be a number, not {text!r}.") from None
    if not value.is_finite() or value <= 0:
        raise KalshiError(f"{name} must be greater than zero.")
    if value != value.quantize(Decimal(1).scaleb(-places)):
        raise KalshiError(f"{name} allows at most {places} decimal places.")
    return value


def build_order(action, ticker, outcome, count, price, immediate=False):
    """Turn "buy/sell yes/no at price" into a V2 order.

    V2 quotes everything from the YES side: bid buys YES, ask sells YES.
    Buying NO at p is selling YES at 1-p, and selling NO at p is buying
    YES at 1-p.
    """
    count = parse_decimal(count, "Count", 2)
    price = parse_decimal(price, "Price", 4)
    if price >= 1:
        raise KalshiError("Price is in dollars and must be below 1.00 (56 cents is 0.56).")
    side = "bid" if (action == "buy") == (outcome == "yes") else "ask"
    yes_price = price if outcome == "yes" else 1 - price
    order = {
        "ticker": ticker,
        "client_order_id": str(uuid.uuid4()),
        "side": side,
        "count": f"{count:.2f}",
        "price": f"{yes_price:.4f}",
        "time_in_force": "good_till_canceled",
        "self_trade_prevention_type": "taker_at_cross",
    }
    if immediate or action == "sell":
        order["time_in_force"] = "immediate_or_cancel"
    if action == "sell":
        # Never let a sell open a new position; Kalshi requires IOC for this.
        order["reduce_only"] = True
    return order


def estimate_fee(count, price):
    fee = TAKER_FEE_RATE * count * price * (1 - price)
    return fee.quantize(Decimal("0.01"), rounding=ROUND_CEILING)


def dollar_setting(name, default):
    text = os.environ.get(name)
    return parse_decimal(text, name, 2) if text else default


def daily_limit(live):
    orders = os.environ.get("KALSHI_MAX_DAILY_ORDERS")
    return DailyLimit(
        live,
        dollar_setting("KALSHI_MAX_DAILY_DOLLARS", DEFAULT_MAX_DAILY_DOLLARS),
        int(parse_decimal(orders, "KALSHI_MAX_DAILY_ORDERS", 0))
        if orders
        else DEFAULT_MAX_DAILY_ORDERS,
    )


def place_order(client, args, ask=input):
    order = build_order(
        args.command, args.ticker, args.outcome, args.count, args.price, args.ioc
    )
    count = Decimal(order["count"])
    price = Decimal(args.price)
    cost = count * price
    # A buy can fill below its limit, and the fee peaks at 50 cents.
    fee_price = min(price, Decimal("0.5")) if args.command == "buy" else price
    fee = estimate_fee(count, fee_price)
    limit = None
    if args.command == "buy":
        maximum = dollar_setting("KALSHI_MAX_ORDER_DOLLARS", DEFAULT_MAX_ORDER_DOLLARS)
        if cost + fee > maximum:
            raise KalshiError(
                f"This order could cost ${cost + fee:.2f}, over your "
                f"${maximum:.2f} limit (KALSHI_MAX_ORDER_DOLLARS)."
            )
        limit = daily_limit(args.live)
        limit.check(cost + fee)

    ticker = quote(args.ticker, safe="")
    market = client.request("GET", f"/markets/{ticker}", auth=False)["market"]
    if market["status"] != "active":
        raise KalshiError(f"This market is {market['status']}, not open for trading.")
    positions = client.request("GET", "/portfolio/positions", {"ticker": args.ticker})
    held = sum(
        (Decimal(p["position_fp"]) for p in positions.get("market_positions", [])),
        Decimal(0),
    )

    print(f"\n{'LIVE - REAL MONEY' if args.live else 'DEMO - play money'}")
    print(f"Market:   {market.get('title') or args.ticker} [{args.ticker}]")
    if market.get("yes_sub_title"):
        print(f"YES means: {market['yes_sub_title']}")
    print(f"Rules:    {market.get('rules_primary', '')}")
    print(
        f"Quotes:   YES bid {market.get('yes_bid_dollars')} / ask {market.get('yes_ask_dollars')}, "
        f"NO bid {market.get('no_bid_dollars')} / ask {market.get('no_ask_dollars')}"
    )
    print(f"You hold: {describe_position(held)}")
    print(f"Order:    {args.command.upper()} {count} {args.outcome.upper()} at ${price} or better")
    if args.command == "buy":
        print(f"Cost:     up to ${cost:.2f} plus about ${fee:.2f} fee (estimate)")
        print(f"Payout:   ${count:.2f} if {args.outcome.upper()} wins, $0 if it loses")
        spent, orders = limit.used()
        print(
            f"Today:    ${spent:.2f} of ${limit.max_dollars:.2f} used, "
            f"{orders} of {limit.max_orders} buys (before this one)"
        )
    else:
        print(f"Proceeds: at least ${cost:.2f} less about ${fee:.2f} fee, for what fills")
    if order["time_in_force"] == "immediate_or_cancel":
        print("Timing:   fills now; anything unfilled is canceled")
    else:
        print("Timing:   rests on the book until filled or canceled")

    word = "LIVE" if args.live else "yes"
    if ask(f'\nType "{word}" to send, anything else to stop: ').strip() != word:
        print("Not sent.")
        return

    if limit:
        limit.reserve(order["client_order_id"], cost + fee)
    try:
        result = client.request("POST", "/portfolio/events/orders", body=order)
    except OutcomeUnknown as error:
        raise KalshiError(f"{error}\n{may_have_been_placed(order)}") from None
    except KeyboardInterrupt:
        raise KalshiError(f"Interrupted while sending.\n{may_have_been_placed(order)}") from None
    except KalshiError:
        if limit:
            limit.release(order["client_order_id"])
        raise
    print(
        f"Accepted. Order {result.get('order_id', '?')}: filled {result.get('fill_count', '?')}, "
        f"remaining {result.get('remaining_count', '?')}."
    )


def may_have_been_placed(order):
    return (
        "The order MAY have been placed. Do not resend it until you have run "
        f"'orders' and 'positions'. client_order_id: {order['client_order_id']}"
    )


def describe_position(held):
    if held == 0:
        return "nothing in this market"
    return f"{abs(held)} {'YES' if held > 0 else 'NO'}"


def show_balance(client, args):
    balance = client.request("GET", "/portfolio/balance")
    print(f"Available: ${balance['balance_dollars']}")


def show_positions(client, args):
    data = client.request("GET", "/portfolio/positions", {"limit": 200})
    open_positions = [
        p for p in data.get("market_positions", []) if Decimal(p["position_fp"]) != 0
    ]
    for p in open_positions:
        print(
            f"{p['ticker']}: {describe_position(Decimal(p['position_fp']))}, "
            f"exposure ${p['market_exposure_dollars']}"
        )
    if not open_positions:
        print("No open positions.")
    if data.get("cursor"):
        print("(More results exist; only the first page is shown.)")


def show_orders(client, args):
    data = client.request("GET", "/portfolio/orders", {"status": "resting", "limit": 200})
    for o in data.get("orders", []):
        print(
            f"{o['order_id']}  {o['ticker']}  {o['book_side']} {o['remaining_count_fp']} "
            f"at YES price {o['yes_price_dollars']}"
        )
    if not data.get("orders"):
        print("No resting orders.")
    if data.get("cursor"):
        print("(More results exist; only the first page is shown.)")


def show_market(client, args):
    ticker = quote(args.ticker, safe="")
    market = client.request("GET", f"/markets/{ticker}", auth=False)["market"]
    for field in (
        "title", "yes_sub_title", "status", "close_time", "yes_bid_dollars",
        "yes_ask_dollars", "no_bid_dollars", "no_ask_dollars", "last_price_dollars",
        "rules_primary", "rules_secondary",
    ):
        if market.get(field):
            print(f"{field}: {market[field]}")


def find_markets(client, args):
    data = client.request(
        "GET", "/markets",
        {"series_ticker": args.series.upper(), "status": "open", "limit": 20},
        auth=False,
    )
    markets = sorted(data.get("markets", []), key=lambda m: m["close_time"])
    for m in markets:
        print(
            f"{m['ticker']}  closes {m['close_time']}  "
            f"YES {m.get('yes_bid_dollars')}/{m.get('yes_ask_dollars')}  "
            f"NO {m.get('no_bid_dollars')}/{m.get('no_ask_dollars')}  "
            f"{m.get('yes_sub_title', '')}"
        )
    if not markets:
        print("No open markets in that series right now.")


def show_limits(client, args):
    limit = daily_limit(args.live)
    spent, orders = limit.used()
    print(
        f"Today (UTC), {'live' if args.live else 'demo'}: ${spent:.2f} of "
        f"${limit.max_dollars:.2f} used, {orders} of {limit.max_orders} buys."
    )


def cancel_order(client, args):
    order_id = quote(args.order_id, safe="")
    result = client.request("DELETE", f"/portfolio/events/orders/{order_id}")
    print(f"Canceled. {result['reduced_by']} contracts removed from the book.")


def load_client(live):
    key_id = os.environ.get("KALSHI_API_KEY_ID")
    path = os.environ.get("KALSHI_PRIVATE_KEY_PATH")
    key = None
    if path:
        try:
            with open(os.path.expanduser(path), "rb") as handle:
                key = serialization.load_pem_private_key(handle.read(), password=None)
        except (OSError, ValueError, TypeError) as error:
            raise KalshiError(f"Could not load the private key: {error}") from None
    return Client(LIVE_URL if live else DEMO_URL, key_id, key)


def build_parser():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--live", action="store_true", help="use real money (default: demo)")
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("balance").set_defaults(run=show_balance)
    commands.add_parser("limits", help="today's buying limits").set_defaults(run=show_limits)
    commands.add_parser("positions").set_defaults(run=show_positions)
    commands.add_parser("orders", help="resting orders").set_defaults(run=show_orders)
    market = commands.add_parser("market", help="quotes and rules")
    market.add_argument("ticker")
    market.set_defaults(run=show_market)
    find = commands.add_parser("find", help="open markets in a series (bid/ask shown)")
    find.add_argument("series", nargs="?", default="KXBTC15M", help="default: 15-minute BTC")
    find.set_defaults(run=find_markets)
    for name in ("buy", "sell"):
        order = commands.add_parser(name, help=f"{name} contracts")
        order.add_argument("ticker")
        order.add_argument("outcome", choices=["yes", "no"])
        order.add_argument("count")
        order.add_argument("price", help="dollars per contract of that outcome, e.g. 0.56")
        order.add_argument("--ioc", action="store_true", help="fill now or cancel")
        order.set_defaults(run=place_order)
    cancel = commands.add_parser("cancel")
    cancel.add_argument("order_id")
    cancel.set_defaults(run=cancel_order)
    return parser


def main(argv=None):
    args = build_parser().parse_args(argv)
    try:
        args.run(load_client(args.live), args)
    except (KalshiError, LimitError, OSError) as error:
        print(f"Error: {error}", file=sys.stderr)
        return 1
    except KeyError as error:
        print(f"Error: Kalshi's reply was missing {error}.", file=sys.stderr)
        return 1
    except (KeyboardInterrupt, EOFError):
        print("\nStopped.", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
