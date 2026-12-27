# kalshi: status

Updated: 2026-12-27
Session: Kalshi

- **State:** Order script (demo exchange by default), daily limits, price recorder, paper-trade simulator, results page, strategy tests and guides are built. All 71 offline tests passed. No strategy tested on past prices is reliable enough to trade with real money.
- **Next step:** On your own computer, follow SETUP.md, then run `python kalshi_trade.py --live find` and `python record.py record` (public prices only).
- **Blockers:** Nothing has connected to Kalshi yet, because the cloud session's network does not allow it.
