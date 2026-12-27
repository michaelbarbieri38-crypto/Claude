# autotrader

Trades on its own through [Alpaca](https://alpaca.markets): picks from every US stock,
ETF and crypto pair the broker lists as tradable, goes long or short, and buys calls or
puts on its strongest views. It uses paper (simulated) money unless you switch it.

**Not covered**, because Alpaca does not offer them here: futures, forex, foreign
exchanges and (in this code) bonds other than through ETFs.

## Backtest results (run 27 Dec 2026)

| Period | Strategy per year | SPY per year | Strategy worst drop | SPY worst drop |
|---|---|---|---|---|
| Jun 2017 – Dec 2026 | 5.1% | 13.6% | 15.5% | 33.7% |
| Jun 2022 – Dec 2026 | -1.1% | 16.8% | 16.2% | 18.8% |

**This strategy did worse than simply holding an index fund.** The test uses 32
hand-picked, still-existing symbols (which flatters it), and simulates neither options,
borrow fees nor the full universe. Treat it as working plumbing with a baseline
strategy, not as a proven money maker.

## Start (paper)

1. Make a free Alpaca account and create **paper** API keys.
2. ```bash
   cd autotrader
   pip install -r requirements.txt
   export ALPACA_API_KEY=...  ALPACA_SECRET_KEY=...
   python -m autotrader once --dry-run   # shows orders, sends nothing
   python -m autotrader run              # trades every hour until stopped
   ```

Other commands: `status`, `flatten` (close everything), `backtest`.

Use an account only the bot trades: it manages, and may sell, every position in it.

## Run it unattended (GitHub Actions)

1. Merge the workflow into the default branch (schedules only run there).
2. In repository settings, add secrets `ALPACA_API_KEY` and `ALPACA_SECRET_KEY`.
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
