"""CLI: python -m autotrader {once,run,status,flatten,backtest}"""

import argparse
import dataclasses
import logging
import sys
import time

import anthropic

from . import backtest
from .analyst import Analyst
from .broker import Alpaca, BrokerError
from .config import load
from .daytrader import DayTrader
from .engine import Engine
from .sec import Edgar

SAMPLE = ("SPY QQQ IWM EFA EEM TLT IEF HYG GLD SLV USO DBC VNQ XLE XLF XLK XLV XLU XLI XLP "
          "AAPL MSFT NVDA AMZN GOOGL META TSLA JPM XOM UNH BTC-USD ETH-USD").split()


def trader(broker, cfg, **kw):
    analyst = Analyst(broker, Edgar(), cfg) if cfg.strategy == "ai" else None
    return Engine(broker, cfg, analyst=analyst, **kw)


def main():
    parser = argparse.ArgumentParser(prog="autotrader")
    sub = parser.add_subparsers(dest="command", required=True)
    once = sub.add_parser("once", help="run one trading cycle")
    once.add_argument("--dry-run", action="store_true", help="show orders without sending")
    loop = sub.add_parser("run", help="trade forever")
    loop.add_argument("--every", type=int, default=60, help="minutes between cycles")
    day = sub.add_parser("daytrade", help="day trade stocks and ETFs; flat every night")
    day.add_argument("--dry-run", action="store_true", help="show trades without sending")
    sub.add_parser("daybacktest", help="replay the breakout rule on recent 5-minute bars")
    sub.add_parser("status", help="account and positions")
    sub.add_parser("flatten", help="close everything")
    bt = sub.add_parser("backtest", help="momentum strategy only")
    bt.add_argument("--symbols", nargs="+", default=SAMPLE)
    bt.add_argument("--years", type=int, default=10)
    args = parser.parse_args()

    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    cfg = load()

    if args.command == "backtest":
        closes = backtest.yahoo_closes(args.symbols, args.years)
        curve = backtest.run(closes, cfg)
        start = curve.index[0]
        rows = [("strategy", curve)]
        if "SPY" in closes:
            rows.append(("SPY buy&hold", closes["SPY"][start:].dropna()))
        print(f"{start:%Y-%m-%d} to {curve.index[-1]:%Y-%m-%d}, {closes.shape[1]} symbols")
        for name, series in rows:
            s = backtest.stats(series)
            print(f"{name:14} total {s['total_return']:8.1%}  per year {s['annual_return']:6.1%}"
                  f"  sharpe {s['sharpe']:.2f}  worst drop {s['max_drawdown']:.1%}")
        return

    if args.command == "daybacktest":
        backtest.print_day(cfg)
        return

    broker = Alpaca()
    logging.info("%s account", "LIVE (real money)" if broker.live else "paper")
    if args.command == "status":
        a = broker.account()
        print(f"equity ${float(a['equity']):,.2f}  cash ${float(a['cash']):,.2f}")
        for p in broker.positions():
            print(f"  {p['symbol']:22} {p['qty']:>14}  P/L ${float(p['unrealized_pl']):,.2f}")
    elif args.command == "flatten":
        engine = Engine(broker, cfg)
        broker.cancel_open_orders("at-")
        market_open = broker.market_open()
        for p in broker.positions():
            engine.close(p, market_open)
        if not market_open:
            print("Market closed: only crypto was closed. Run again during market hours.")
    elif args.command == "daytrade":
        day_cfg = dataclasses.replace(cfg, state_file="day_state.json", verdict_days=1)
        analyst = Analyst(broker, Edgar(), day_cfg, horizon="the rest of today's session") \
            if cfg.day_ai else None
        DayTrader(broker, day_cfg, analyst=analyst, dry_run=args.dry_run).run()
    elif args.command == "once":
        trader(broker, cfg, dry_run=args.dry_run).run()
    else:
        while True:
            try:
                trader(broker, cfg).run()
            except Exception:  # keep running; the next cycle re-reads everything
                logging.exception("cycle failed")
            time.sleep(args.every * 60)


if __name__ == "__main__":
    try:
        main()
    except (BrokerError, anthropic.AnthropicError) as e:
        sys.exit(f"error: {e}")
    except KeyboardInterrupt:
        sys.exit(130)
