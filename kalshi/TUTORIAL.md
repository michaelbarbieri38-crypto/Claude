# Reading a Kalshi market

## A price is a chance, roughly

A contract pays **$1** if it wins and nothing if it loses. A YES price of $0.70
means buyers are treating the event as about a 70% chance. You pay $0.70 to
make $0.30, or lose the $0.70.

NO is the other side of the same question. YES and NO always pay $1 between them.

## Bid, ask and spread

- **Ask:** what you pay to buy now.
- **Bid:** what you get if you sell now.
- **Spread:** the gap between them. It is a cost.

Example: YES bid $0.48, ask $0.50. Buy and sell straight away and you lose 2
cents a contract, plus both fees.

Also check the **size**: how many contracts are offered at that price.

## Fees change the odds you need

The standard taker fee is about `0.07 x contracts x price x (1 - price)`,
rounded up to the next cent. Some markets differ.

| You buy 10 at | Cost | Fee | You must win more than |
|---|---|---|---|
| $0.10 | $1.00 | $0.07 | 10.7% |
| $0.50 | $5.00 | $0.18 | 51.8% |
| $0.90 | $9.00 | $0.07 | 90.7% |

The last column is your break-even. Being right "more often than not" is not
enough, and a side that usually wins can still lose you money.

## One question before any trade

*What do I think the real chance is, and why would I know better than the
price?* If the answer is "I don't", there is no edge, only fees.

## The 15-minute Bitcoin market

1. Read the rules first: `python kalshi_trade.py --live market TICKER`. They say
   which price index decides it, at what moment, and what happens on a tie.
2. The result depends on an index, not the price on your favourite app.
3. When Bitcoin has already moved, the price has usually moved too.
4. Prices can change between reading and ordering. A limit price protects you
   from paying more than you chose.
5. There are many windows a day. Trading each one pays a fee each time.

## Judging your own results

- A few wins prove little. After 20 coin flips, 14 heads is not unusual.
- With 100 trades at even odds, luck alone swings the win rate by about 10
  points either way.
- Use `python simulate.py report` and keep practising with pretend money until
  you have a few hundred trades.
