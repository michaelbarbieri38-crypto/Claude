# Paper Portfolio

A phone-friendly practice portfolio. Fake money only: no broker connection, keys or real orders.

- `index.html` – the page. `core.js` – the portfolio math. `learn.js` – lessons and achievements. `core.test.js` – run with `node --test core.test.js`.
- Prices are not live. The page starts with VOO's Dec 24, 2026 close ($680.68, from web search); newer prices are
  typed in, or looked up with Claude web search when the page runs on claude.ai, and shown with their date.
- VOO comparison: all starting cash into VOO at the first trade. Per holding: the same dollars at the same times.
- Trade journal (a note per trade, result of each sell) and performance bars (allocation, gain by holding, worst drop).
- AI stock scan: Claude web search gives Buy/Hold/Sell, risk and potential for up to 5 tickers. An opinion, not advice.
- Four tabs: Portfolio, Trade, Ideas (watchlist and scan), Learn (goal, achievements, position-size calculator, lessons in `learn.js`).
- Stock splits are recorded by hand. Backup and restore are copy and paste.
- Dividends are recorded by hand (VOO's too, so the benchmark gets them).
- Practice clients (made up) with separate accounts and rules; history challenges use S&P 500 index levels.
- Price only otherwise: fees and taxes are ignored.
- Published as a private artifact with capabilities `db`, `user` and `sample` (web search).
