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
  ];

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

  const api = { LESSONS, achievements, positionSize };
  if (typeof module !== 'undefined') module.exports = api; else root.PPL = api;
})(this);
