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
  with `KALSHI_MAX_ORDER_DOLLARS`. The limit is per order, not per day.
- Sells can only reduce a position. They fill immediately or are canceled.
- A failed order is never resent automatically. If the reply is lost, check
  `orders` and `positions` before trying again.

## Going live

Make a key on your real account, point the variables at it, and put `--live`
before the command: `python3 kalshi_trade.py --live balance`.

The fee shown is an estimate using the standard taker rate. Check Kalshi's fee
schedule for the market you trade. You can lose everything you pay for a
contract.

## Tests

    pip install pytest
    python3 -m pytest
