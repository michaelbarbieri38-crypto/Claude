# Kalshi order script

Sends one order at a time, shows it to you first, and waits for your answer.
It uses Kalshi's **demo** exchange (play money) unless you add `--live`.
It does not decide what to trade and does not run on its own.

## Setup (on your own computer)

1. Install Python 3.9 or newer, then run `pip install -r requirements.txt`.
2. Create a demo account and an API key on Kalshi's demo site. Save the private
   key file somewhere outside this repository.
3. Set two environment variables (macOS or Linux shown):

       export KALSHI_API_KEY_ID="your-key-id"
       export KALSHI_PRIVATE_KEY_PATH="$HOME/.kalshi/demo.key"

Never commit the key or paste it into a chat.

## Use

    python3 kalshi_trade.py balance
    python3 kalshi_trade.py find                   # open 15-minute BTC market
    python3 kalshi_trade.py market TICKER          # quotes and settlement rules
    python3 kalshi_trade.py buy TICKER yes 2 0.40  # 2 YES at $0.40 or better
    python3 kalshi_trade.py buy TICKER no 2 0.55
    python3 kalshi_trade.py orders                 # resting orders
    python3 kalshi_trade.py cancel ORDER_ID
    python3 kalshi_trade.py positions
    python3 kalshi_trade.py sell TICKER yes 2 0.45

The price is always for the side you name, in dollars.

## Safety behaviour

- A demo order needs you to type `yes`; a live order needs `LIVE`.
- A buy whose cost plus estimated fee exceeds $25 is refused. Change the limit
  with `KALSHI_MAX_ORDER_DOLLARS`. That limit is per order.
- Buys are also limited to $50 and 10 orders per day (the day changes at
  midnight UTC). Change these with `KALSHI_MAX_DAILY_DOLLARS` and
  `KALSHI_MAX_DAILY_ORDERS`; see usage with `python3 kalshi_trade.py limits`.
  Every accepted buy counts in full, even if it is later canceled or unfilled.
  This is a spending cap, not a loss cap: sales and winnings do not add back.
  It only covers orders sent by this script, on this computer (`~/.kalshi`).
- Sells can only reduce a position. They fill immediately or are canceled.
- A failed order is never resent automatically. If the reply is lost, check
  `orders` and `positions` before trying again.

## Going live

Make a key on your real account, point the variables at it, and put `--live`
before the command: `python3 kalshi_trade.py --live balance`.

The fee shown is an estimate using the standard taker rate. Check Kalshi's fee
schedule for the market you trade. You can lose everything you pay for a
contract.

## Paper test (15-minute BTC)

    python3 paper_test.py

Places no orders. It downloads public Binance BTCUSDT one-minute prices (about
25 MB) and checks simple rules on each 15-minute window.

Result for Dec 2025 to Nov 2026, assuming a YES or NO bought at the open costs
$0.51 plus fee (52.7% needed to break even). "Later" is Aug to Nov, held back:

| Rule | Earlier | Later |
|---|---|---|
| Always up | 50.0% | 49.1% |
| Follow last 15 minutes | 47.8% | 49.0% |
| Fade last 15 minutes | 52.2% | 51.0% |
| Follow last hour | 47.9% | 48.3% |
| Fade last hour | 52.1% | 51.7% |
| Control | 53.3% | 52.8% |

**No rule cleared break-even in the later months.** The control is not a
strategy: it picks the side already ahead of the reference price at the open,
which the real market price would reflect, so the $0.51 assumption does not
hold for it.

The script also shows how often the side ahead goes on to win (for example,
97% when ahead by 0.2% or more after 10 minutes). That is not a profit: the
contract will usually be priced that high too. It could only pay if Kalshi
offered that side for less than its win rate minus fees.

What this cannot tell you:

- There is no history of Kalshi contract prices here, so real entry prices,
  spreads and fills are untested.
- Kalshi settles on a different Bitcoin index (CF Benchmarks), and the
  one-minute averages only approximate it. Close windows may settle differently.

## Tests

    pip install pytest
    python3 -m pytest
