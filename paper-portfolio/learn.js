// Lessons, goals and achievements. Original text; general education, not advice.
(function (root) {
  const LESSONS = [
    { id: 'index', title: 'What VOO is', text: 'VOO is a fund that follows the S&P 500, about 500 large US companies. Buying it spreads your money across all of them at once, which is why it makes a fair yardstick for your own picks.',
      q: 'Why compare your picks with VOO?', options: ['It never goes down', 'It shows what a simple, spread-out choice would have done', 'It is the cheapest stock'], answer: 1 },
    { id: 'diversify', title: 'Spreading risk', text: 'If one stock is most of your account, one bad report can undo months of gains. Holding different businesses softens that. It does not remove the risk of the whole market falling.',
      q: 'What does spreading your money NOT protect against?', options: ['One company having bad news', 'The whole market falling', 'One industry struggling'], answer: 1 },
    { id: 'size', title: 'How much to buy', text: 'Before buying, decide how much you could lose on the idea and still be fine. A small position in a risky stock can be safer than a large position in a calm one.',
      q: 'What should you decide before buying?', options: ['How much you could afford to lose', 'What others are buying', 'The highest price it might reach'], answer: 0 },
    { id: 'math', title: 'The math of losses', text: 'A 50% loss needs a 100% gain just to get back to even: $100 falls to $50, and $50 must double. Avoiding very large losses matters more than catching every rise.',
      q: 'After a 20% loss, what gain gets you back to even?', options: ['20%', '25%', '40%'], answer: 1 },
    { id: 'orders', title: 'Market and limit orders', text: 'With real brokers, a market order buys right away at whatever price is available. A limit order buys only at your price or better, and may not happen at all. This practice page just records the price you enter.',
      q: 'Which order sets the most you will pay?', options: ['Market order', 'Limit order', 'Neither'], answer: 1 },
    { id: 'plan', title: 'Write down why', text: 'Note your reason before you buy, and what would prove you wrong. Later you can tell whether you were right or just lucky. The trade journal is for this.',
      q: 'What is the journal most useful for?', options: ['Predicting prices', 'Checking your reasoning against what happened', 'Paying less tax'], answer: 1 },
    { id: 'emotion', title: 'Chasing and panic', text: 'Buying because a price is jumping, or selling because it just fell, lets the last move decide for you. Check whether your reason for owning it has changed.',
      q: 'A stock you own drops sharply. What is a sensible first step?', options: ['Sell at once', 'Buy twice as much', 'Check whether your reason for owning it still holds'], answer: 2 },
    { id: 'time', title: 'Short runs are noisy', text: 'A few days or weeks say little about skill. Luck can easily make a weak idea look good. Judge your results over many trades and a long stretch.',
      q: 'You beat VOO for one week. What does it show?', options: ['You have an edge', 'Very little yet', 'VOO is a bad fund'], answer: 1 },
    { id: 'dividend', title: 'Dividends', text: 'Some companies and funds pay part of their profits to owners. A dividend is not free extra money: the share price usually drops by about that amount on the day it stops counting for new buyers. Over long periods, reinvested dividends add a lot.',
      q: 'What usually happens to the price when a dividend comes off it?', options: ['It drops by about the dividend', 'It doubles', 'Nothing ever changes'], answer: 0 },
    { id: 'compound', title: 'Compounding', text: 'Gains can earn gains. $100 growing 10% is $110; another 10% is $121, not $120. The effect is small at first and large over decades, and fees compound against you the same way.',
      q: '$100 grows 10% two years running. What is it worth?', options: ['$120', '$121', '$200'], answer: 1 },
    { id: 'fees', title: 'Fees', text: 'Funds charge a yearly fee called the expense ratio, taken from the fund itself. Big index funds charge very little. A difference of one percent a year can cost a large share of your money over 30 years.',
      q: 'Where does a fund’s expense ratio come from?', options: ['A bill sent to you', 'It is taken out of the fund’s value', 'Only from profits'], answer: 1 },
    { id: 'horizon', title: 'When you need the money', text: 'Money needed soon should not ride the stock market, because a fall may not recover in time. Money for decades away has time to wait. Many people keep an emergency fund in cash before investing.',
      q: 'Which money is least suited to stocks?', options: ['Retirement 30 years away', 'Rent due in three months', 'Savings you will not touch for 15 years'], answer: 1 },
    { id: 'averaging', title: 'Buying a little at a time', text: 'Investing a fixed amount on a schedule buys more shares when prices are low and fewer when high. It removes the guess about the best day. It does not guarantee a gain, and investing all at once often does better when markets rise.',
      q: 'What does buying on a schedule mainly remove?', options: ['All risk', 'The need to pick the right day', 'Fees'], answer: 1 },
    { id: 'exit', title: 'Know your exit', text: 'Decide in advance what would make you sell: the reason no longer holds, the position grew too big, or you need the money. A rule made calmly beats a decision made while the price is moving.',
      q: 'When is the best time to decide your selling rule?', options: ['Before you buy', 'After a big fall', 'Never'], answer: 0 },
  ];

  // Practice clients are made up. Each has rules to keep while you invest their pretend money.
  const CLIENTS = [
    { id: 'rose', name: 'Rose, retired', cash: 50000, brief: 'Lives partly on this money and hates big swings.', rules: { maxStock: 0.1, minVoo: 0.6, minCash: 0.1 } },
    { id: 'jordan', name: 'Jordan, age 25', cash: 5000, brief: 'Long time ahead and wants to learn by picking stocks.', rules: { maxStock: 0.25, minStocks: 3 } },
    { id: 'rivera', name: 'The Rivera family', cash: 30000, brief: 'Saving for a home within three years, so safety comes first.', rules: { maxStock: 0.05, minCash: 0.5 } },
  ];

  function mandate(client, r) {
    const k = client.rules, pc = (x) => Math.round(x * 100) + '%';
    const stocks = r.holdings.filter((h) => h.ticker !== 'VOO');
    const voo = r.holdings.filter((h) => h.ticker === 'VOO').reduce((s, h) => s + h.value, 0);
    const out = [];
    if (k.maxStock) out.push(['No single stock over ' + pc(k.maxStock), stocks.every((h) => h.value / r.total <= k.maxStock + 1e-9)]);
    if (k.minVoo) out.push(['At least ' + pc(k.minVoo) + ' in VOO', voo / r.total >= k.minVoo - 1e-9]);
    if (k.minCash) out.push(['At least ' + pc(k.minCash) + ' in cash', r.cash / r.total >= k.minCash - 1e-9]);
    if (k.minStocks) out.push(['Hold at least ' + k.minStocks + ' different stocks', stocks.length >= k.minStocks]);
    return out.map(([text, ok]) => ({ text, ok }));
  }

  // S&P 500 index closing levels, price only (checked by web search Dec 27, 2026).
  const CHALLENGES = [
    { id: 'y2008', title: 'The 2008 crisis', from: 'October 2007', low: 'March 2009', to: 'March 2013', peak: 1565.15, bottom: 676.53, end: 1569.19 },
    { id: 'y2020', title: 'The 2020 crash', from: 'February 2020', low: 'March 2020', to: 'December 2020', peak: 3386.15, bottom: 3386.15 * 0.66, end: 3756.07 },
    { id: 'y2022', title: 'The 2022 slide', from: 'January 2022', low: 'October 2022', to: 'January 2024', peak: 4796.56, bottom: 3577.03, end: 4839.81 },
    { id: 'single', title: 'One company (made up)', from: 'the start', low: 'a year later', to: 'three years later', peak: 100, bottom: 40, end: 8, madeUp: true },
  ];

  // $10,000 went in at the peak; at the low you also have $2,000 in cash.
  function outcome(c) {
    const atLow = 10000 * c.bottom / c.peak, held = 10000 * c.end / c.peak;
    return { atLow, sell: atLow + 2000, hold: held + 2000, buy: held + 2000 * c.end / c.bottom };
  }

  // Badges reward habits and learning, not how often someone trades.
  function achievements(state, r) {
    const sells = r.sold, held = r.holdings.filter((h) => h.ticker !== 'VOO');
    const notes = state.trades.filter((t) => t.note).length;
    const done = (state.lessons || []).filter((id) => LESSONS.some((l) => l.id === id)).length;
    return [
      ['First step', 'Record a practice trade', state.trades.length > 0],
      ['Journal keeper', 'Write a note on 5 trades', notes >= 5],
      ['Spread out', 'Hold 3 stocks, none over 25% of the account', held.length >= 3 && held.every((h) => h.value / r.total <= 0.25)],
      ['Lesson in the loss', 'Sell at a loss and note why', sells.some((s) => s.gain < 0 && s.trade.note)],
      ['Locked in', 'Sell at a gain', sells.some((s) => s.gain > 0.005)],
      ['Watcher', 'Put 3 tickers on your watchlist', (state.watch || []).length >= 3],
      ['Ahead of the index', 'Be ahead of VOO', state.trades.length > 0 && r.total - r.bench > 0.005],
      ['Student', 'Pass every lesson', done === LESSONS.length],
    ].map(([name, how, earned]) => ({ name, how, earned: !!earned }));
  }

  // Whole shares such that selling at the exit price loses no more than riskPct of the account.
  function positionSize(account, riskPct, entry, exit, cash) {
    if (!(account > 0 && riskPct > 0 && riskPct <= 100 && entry > 0 && exit >= 0 && exit < entry)) return null;
    const byRisk = Math.floor(account * riskPct / 100 / (entry - exit) + 1e-9);
    const byCash = Math.floor(cash / entry + 1e-9);
    const shares = Math.max(0, Math.min(byRisk, byCash));
    return { shares, cost: shares * entry, loss: shares * (entry - exit), cashLimited: byCash < byRisk };
  }

  const api = { LESSONS, CLIENTS, CHALLENGES, mandate, outcome, achievements, positionSize };
  if (typeof module !== 'undefined') module.exports = api; else root.PPL = api;
})(this);
