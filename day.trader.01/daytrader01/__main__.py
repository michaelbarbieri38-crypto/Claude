"""CLI: python -m daytrader01 {trade,backtest,status,flatten}"""

import argparse
import logging
import sys

import anthropic

from . import backtest
from .analyst import Analyst
from .broker import Alpaca, BrokerError
from .config import load
from .daytrader import DayTrader
from .sec import Edgar


def main():
    parser = argparse.ArgumentParser(prog="day.trader.01")
    sub = parser.add_subparsers(dest="command", required=True)
    trade = sub.add_parser("trade", help="trade every session until stopped")
    trade.add_argument("--dry-run", action="store_true", help="show trades without sending")
    sub.add_parser("backtest", help="replay the breakout rule on recent data")
    sub.add_parser("status", help="account and positions")
    sub.add_parser("flatten", help="close every position in the account")
    args = parser.parse_args()

    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    cfg = load()

    if args.command == "backtest":
        backtest.print_day(cfg)
        return

    broker = Alpaca()
    logging.info("%s account", "LIVE (real money)" if broker.live else "paper")
    if args.command == "status":
        a = broker.account()
        print(f"equity ${float(a['equity']):,.2f}  cash ${float(a['cash']):,.2f}")
        for p in broker.positions():
            print(f"  {p['symbol']:8} {p['qty']:>10}  P/L ${float(p['unrealized_pl']):,.2f}")
    elif args.command == "flatten":
        bot = DayTrader(broker, cfg)
        for p in broker.positions():
            bot.close(p["symbol"], "flatten requested")
    else:
        analyst = Analyst(broker, Edgar(), cfg, horizon="the rest of today's session") \
            if cfg.ai else None
        DayTrader(broker, cfg, analyst=analyst, dry_run=args.dry_run).run()


if __name__ == "__main__":
    try:
        main()
    except (BrokerError, anthropic.AnthropicError) as e:
        sys.exit(f"error: {e}")
    except KeyboardInterrupt:
        sys.exit(130)
