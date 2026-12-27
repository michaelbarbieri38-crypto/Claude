# Kalshi order script

New to these markets? Read [how to read a market](TUTORIAL.md) first.

Sends one order at a time, shows it to you first, and waits for your answer.
It uses Kalshi's **demo** exchange (play money) unless you add `--live`.
It does not decide what to trade and does not run on its own.

## Setup (on your own computer)

New to this? Follow the step-by-step [setup guide](SETUP.md) instead.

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

**None of these first rules cleared break-even in the later months.** The control is not a
strategy: it picks the side already ahead of the reference price at the open,
which the real market price would reflect, so the $0.51 assumption does not
hold for it.

The script also shows how often the side ahead goes on to win (for example,
97% when ahead by 0.2% or more after 10 minutes). That is not a profit: the
contract will usually be priced that high too. It could only pay if Kalshi
offered that side for less than its win rate minus fees.

Month-by-month check of the same data:

- Betting against the last 15 minutes or last hour won about 52% overall, above
  50% in nearly every month, but beat 52.7% in only 2 of 12 months.
- Using each minute's closing price instead of its average gives similar numbers
  for the rules (52.2% and 52.1% for the two "fade" rules).
- With closing prices the control drops to 49.6%, so its earlier 53% came from
  how the reference price was averaged, not from a usable signal.

Four extra rules were added afterwards (the script prints them too). December
1 to 26, 2026 had not been looked at before:

| Rule | Earlier | Aug to Nov | Dec 1-26 |
|---|---|---|---|
| Fade a 15-minute move over 0.1% | 53.6% | 52.2% | 50.7% |
| Fade a move over 0.2% | 55.1% | 52.5% | 51.4% |
| Fade a move over 0.4% | 58.1% | 52.8% | 49.9% |
| Fade when 15m and 1h agree | 53.3% | 52.1% | 50.7% |

The strong earlier numbers shrank in each later period. None reached 52.7% in
December (each December figure is uncertain by 2.5 to 4.4 points either way).

**Picking the best past rule each month** (March to November) chose "fade a
move over 0.4%" every time and won 55.1% on 1,646 trades, above 52.7%. Do not
rely on it:

| Period | Win rate (95% margin) |
|---|---|
| Mar to Jul | 56.6% (3.2) |
| Aug to Nov | 52.8% (3.9) |
| Dec 1-26 | 49.9% (4.4) |

The gain is mostly from the earlier months, and the rule was thought up after
seeing that recent moves tended to reverse. Using closing prices gives similar
figures (57.7%, 53.8%, 51.0%). It also assumes you could still buy at $0.51
right after a large move. The price recorder and simulator can check that.

What this cannot tell you:

- There is no history of Kalshi contract prices here, so real entry prices,
  spreads and fills are untested.
- Kalshi settles on a different Bitcoin index (CF Benchmarks), and the
  one-minute averages only approximate it. Close windows may settle differently.

## Recording real prices

    python3 record.py record     # leave running; Ctrl+C to stop
    python3 record.py report     # after some markets have settled

This reads Kalshi's live public prices, so it needs no key and cannot place
orders. Your computer must stay awake and online. It saves to
`~/.kalshi/btc-prices.csv`. The report shows whether buying the favoured side
won often enough to pay its price and fee. Expect to need a few weeks: there
are about 96 markets a day, split across price ranges. It has only been tested
with made-up data, so check the first few lines of the file after starting it.

## Paper trading simulator

    python3 simulate.py buy TICKER yes 5    # at the current ask, plus fee
    python3 simulate.py sell TICKER yes 5   # at the current bid, less fee
    python3 simulate.py status              # settle finished markets
    python3 simulate.py report              # profit and loss, by day
    python3 simulate.py export trades.csv   # every trade, for a spreadsheet
    python3 simulate.py reset               # back to $100
    python3 results_page.py                 # writes ~/.kalshi/results.html

It reads live public prices, uses no key and sends no orders. Get a ticker from
`python3 kalshi_trade.py --live find`, which needs no key for this command. Fills
assume the quoted price and size are still there. Tested only with made-up data.

## Tests

    pip install pytest
    python3 -m pytest
