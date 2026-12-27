# autotrader

Trades on its own through [Alpaca](https://alpaca.markets): picks from every US stock,
ETF and crypto pair the broker lists as tradable, goes long or short, and buys calls or
puts on its strongest views. It uses paper (simulated) money unless you switch it.

**Not covered**, because Alpaca does not offer them here: futures, forex, foreign
exchanges and (in this code) bonds other than through ETFs.

## How it decides

By default (`AUTOTRADER_STRATEGY=ai`), each cycle:

1. Collects the last 24 hours of Alpaca news and SEC 8-K filings.
2. Picks candidates: your holdings, then names with a new filing, then the most
   written-about, up to 60 liquid ones besides holdings.
3. Asks Claude to score each from -1 to 1 with a confidence and a reason (logged).
4. Buys or shorts where score x confidence is at least 0.25, within the limits below.

A quiet security with no news is never a candidate. A verdict is reused until new
evidence appears or 3 days pass.

**Cost.** Each review is a paid Claude API call, separate from any claude.ai plan. The
default is capped at 100 calls a day. As a rough, unmeasured estimate that is a few US
dollars a day; check the Console's usage page after the first runs. `AUTOTRADER_AI_DAILY_CALLS`,
`AUTOTRADER_AI_MODEL` and `AUTOTRADER_AI_EFFORT` lower it.

**There is no backtest for the AI strategy.** Claude already knows how past events turned
out, so replaying history would look better than it is. Paper trading is the only test.

News can be wrong, promotional or written to manipulate an AI. The position limits bound
the damage from any one story but do not prevent it.

## The older price-only strategy

`AUTOTRADER_STRATEGY=momentum` needs no Claude key. Its backtest (32 hand-picked
symbols, no options or borrow fees, run 27 Dec 2026) **lost to an index fund**:
5.1% a year against 13.6% for SPY from 2017, and -1.1% against 16.8% from 2022.

## Start (paper)

1. Make a free Alpaca account and create **paper** API keys.
   For the AI strategy, also sign in to the Claude API: `ant auth login`
   (or set `ANTHROPIC_API_KEY`; ant CLI:
   https://platform.claude.com/docs/en/cli-sdks-libraries/cli/quickstart).
2. ```bash
   cd autotrader
   pip install -r requirements.txt
   export ALPACA_API_KEY=...  ALPACA_SECRET_KEY=...
   python -m autotrader once --dry-run   # sends no orders (still calls Claude)
   python -m autotrader run              # trades every hour until stopped
   ```

Other commands: `status`, `flatten` (close everything), `backtest`.

Use an account only the bot trades: it manages, and may sell, every position in it.

## Run it unattended (GitHub Actions)

1. Merge the workflow into the default branch (schedules only run there).
2. In repository settings, add secrets `ALPACA_API_KEY`, `ALPACA_SECRET_KEY` and `ANTHROPIC_API_KEY`.
   If the SEC refuses requests, add `SEC_USER_AGENT` (your name and email, as SEC asks).
3. Add the repository variable `AUTOTRADER_ENABLED` = `1`.

It runs hourly during US weekday sessions, so crypto is not watched nights or weekends.
Use `run` on an always-on machine for that. GitHub may delay or skip scheduled runs.

## Safety

| Guard | Default |
|---|---|
| Stop buying after a daily loss of | 5% |
| Sell everything and stay out after a drop from peak of | 20% |
| Largest single position | 10% |
| Borrowed money | none |
| Total short | 30% |
| Total crypto | 20% |
| Total option premium (can all be lost) | 5% |

Create a file named `STOP` in the working directory to halt a local bot (it keeps
existing positions). For GitHub Actions set `AUTOTRADER_ENABLED` to `0`.

These limits are checked once per cycle and use limit orders, so losses can exceed them,
for example on overnight price gaps. Short positions can lose more than was put in.
Deposits and withdrawals distort the drawdown figure; set `AUTOTRADER_PEAK_SINCE` to a
date to reset it.

Every setting in `autotrader/config.py` can be changed with `AUTOTRADER_<NAME>`
(locally; add it to the workflow's `env` for Actions).

## Real money

Set both, with live API keys:

```bash
export ALPACA_LIVE=1
export AUTOTRADER_ACCEPT_LIVE_RISK="I can lose this money"
```
