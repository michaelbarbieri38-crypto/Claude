#!/usr/bin/env python3
"""Pretend trading against Kalshi's live public prices.

No key is used and no order is ever sent. Fills are assumed at the quoted
price, so real results would usually be somewhat worse.
"""

import argparse
import json
import os
import sys
import time
from decimal import Decimal, InvalidOperation
from urllib.parse import quote

import kalshi_trade as kt
import limits

START_CASH = Decimal("100")
CENT = Decimal("0.01")


def account_path():
    return limits.state_dir() / "paper-account.json"


def load():
    path = account_path()
    if not path.exists():
        return {"cash": START_CASH, "positions": [], "closed": []}
    try:
        data = json.loads(path.read_text())
        data["cash"] = Decimal(data["cash"])
        for row in data["positions"] + data["closed"]:
            for field in ("count", "cost", "proceeds"):
                if field in row:
                    row[field] = Decimal(row[field])
    except (ValueError, KeyError, TypeError, InvalidOperation):
        raise kt.KalshiError(f"The paper account {path} is damaged. Delete it to start over.")
    return data


def save(account):
    path = account_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_suffix(".tmp")
    temporary.write_text(json.dumps(account, default=str, indent=1))
    os.replace(temporary, path)


def get_market(client, ticker):
    path = f"/markets/{quote(ticker, safe='')}"
    return client.request("GET", path, auth=False)["market"]


def quoted(market, action, side):
    """Price and size on offer for this side right now."""
    price_field = f"{side}_{'ask' if action == 'buy' else 'bid'}_dollars"
    # Buying NO takes the YES bid, and selling NO takes the YES ask.
    takes_yes_ask = (side == "yes") == (action == "buy")
    size_field = "yes_ask_size_fp" if takes_yes_ask else "yes_bid_size_fp"
    try:
        price = Decimal(market[price_field])
        size = Decimal(market[size_field])
    except (KeyError, InvalidOperation, TypeError):
        raise kt.KalshiError("The market has no usable quote right now.") from None
    if not 0 < price < 1 or size <= 0:
        raise kt.KalshiError(f"Nobody is offering to trade {side.upper()} right now.")
    return price, size


def trade(client, account, action, ticker, side, count_text):
    count = kt.parse_decimal(count_text, "Count", 2)
    market = get_market(client, ticker)
    if market["status"] != "active":
        raise kt.KalshiError(f"This market is {market['status']}, not open for trading.")
    price, size = quoted(market, action, side)
    if count > size:
        raise kt.KalshiError(f"Only {size} contracts are offered at ${price}.")
    fee = kt.estimate_fee(count, price)
    held = next(
        (p for p in account["positions"] if p["ticker"] == ticker and p["side"] == side), None
    )
    if action == "buy":
        cost = count * price + fee
        if cost > account["cash"]:
            raise kt.KalshiError(f"That costs ${cost:.2f}; you have ${account['cash']:.2f}.")
        account["cash"] -= cost
        if held:
            held["count"] += count
            held["cost"] += cost
        else:
            account["positions"].append(
                {"ticker": ticker, "side": side, "count": count, "cost": cost}
            )
        return f"Bought {count} {side.upper()} at ${price}, ${cost:.2f} with fee."
    if not held or count > held["count"]:
        raise kt.KalshiError(f"You hold {held['count'] if held else 0} {side.upper()} here.")
    proceeds = count * price - fee
    account["cash"] += proceeds
    close(account, held, count, proceeds, "sold")
    return f"Sold {count} {side.upper()} at ${price}, ${proceeds:.2f} after fee."


def close(account, position, count, proceeds, how):
    cost = position["cost"] * count / position["count"]
    position["count"] -= count
    position["cost"] -= cost
    if position["count"] == 0:
        account["positions"].remove(position)
    account["closed"].append(
        {
            "time": int(time.time()), "ticker": position["ticker"], "side": position["side"],
            "count": count, "cost": cost.quantize(CENT), "proceeds": proceeds.quantize(CENT),
            "how": how,
        }
    )


def settle(client, account):
    messages = []
    for position in list(account["positions"]):
        result = get_market(client, position["ticker"]).get("result")
        if result not in ("yes", "no"):
            continue
        payout = position["count"] if result == position["side"] else Decimal(0)
        account["cash"] += payout
        messages.append(
            f"{position['ticker']} settled {result.upper()}: paid ${payout:.2f} "
            f"for ${position['cost']:.2f} spent."
        )
        close(account, position, position["count"], payout, "settled")
    return messages


def show(account):
    print(f"Paper cash: ${account['cash']:.2f}")
    for p in account["positions"]:
        print(f"  open: {p['ticker']} {p['count']} {p['side'].upper()}, cost ${p['cost']:.2f}")
    profit = sum((r["proceeds"] - r["cost"] for r in account["closed"]), Decimal(0))
    print(f"Closed trades: {len(account['closed'])}, profit or loss ${profit:+.2f}")


def build_parser():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    for name in ("buy", "sell"):
        order = commands.add_parser(name)
        order.add_argument("ticker")
        order.add_argument("side", choices=["yes", "no"])
        order.add_argument("count")
    commands.add_parser("status", help="settle finished markets and show the account")
    commands.add_parser("reset", help=f"start again with ${START_CASH}")
    return parser


def run(client, args):
    if args.command == "reset":
        account_path().unlink(missing_ok=True)
        show(load())
        return
    account = load()
    # Settling first frees up cash from finished markets.
    for message in settle(client, account):
        print(message)
    save(account)
    if args.command in ("buy", "sell"):
        print(trade(client, account, args.command, args.ticker, args.side, args.count))
        save(account)
    show(account)


def main(argv=None):
    args = build_parser().parse_args(argv)
    try:
        run(kt.Client(kt.LIVE_URL), args)
    except (kt.KalshiError, OSError, KeyError) as error:
        print(f"Error: {error}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
