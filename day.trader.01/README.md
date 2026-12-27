# day.trader.01

An autonomous day trader for US stocks and ETFs. It stands alone: nothing here depends on
`autotrader/`.

## Keys

- Alpaca **paper** keys: `export ALPACA_API_KEY=...  ALPACA_SECRET_KEY=...`
- Claude API: `ant auth login   # or set ANTHROPIC_API_KEY, ant CLI: https://platform.claude.com/docs/en/cli-sdks-libraries/cli/quickstart`
  Calls are billed separately from a claude.ai plan.

`cd day.trader.01` first. `status` shows the account and `flatten` closes every position.

## How to run it

```bash
pip install -r requirements.txt
python -m daytrader01 backtest          # no keys needed
python -m daytrader01 trade --dry-run   # sends no orders (still calls Claude)
python -m daytrader01 trade             # runs until stopped
```

US stocks and ETFs only. Each session it watches names with fresh news or filings, and
Claude picks which direction is allowed. It enters on the first 5-minute close outside the
9:30-9:45 range (long above, short below), until 11:30 New York time.

| Rule | Default |
|---|---|
| Stop / target | middle of the range / 2x the risk, both held by the broker |
| Risk per trade | 0.5% of equity, position at most 10% |
| Trades per day | 5, one per symbol |
| Daily loss that closes everything | 2% |
| Flat | 15 minutes before the close |

**Replay result (run 27 Dec 2026): the breakout rule lost money.** 841 trades on 30
popular symbols over 60 days: 38% winners, average -0.16R per trade (R is the amount
risked), -138R in total. This had no news filter; whether Claude's filter fixes it is
untested, and there is no reason to assume it does.

Before running it:

- Use a **separate Alpaca account** (its own keys) from any other bot. Each would sell
  the other's positions.
- It needs a computer that stays on through the session. GitHub Actions is not suited.
- If it stops mid-session, the stops and targets expire at the close and positions stay
  open overnight until it runs again.
- The free real-time feed (IEX) sees only part of the market, so ranges are approximate.
  `DAYTRADER_FEED=sip` uses the paid full feed.
- A stop can fill well past its price in a fast market.
- Brokers may restrict day trading in small accounts; check Alpaca's current rules.
- `DAYTRADER_AI=false` skips Claude. With it on, calls are capped at 100 a day.

Create a file named `STOP` in this folder to block new trades; open ones are still managed.

## Real money

Set both, with live keys: `ALPACA_LIVE=1` and
`DAYTRADER_ACCEPT_LIVE_RISK="I can lose this money"`.
