# Hourly stock screener

Top 10 gainers and top 10 losers among US-listed stocks. Needs Python 3.9+, no packages.

    python3 screener.py                       # one report now
    python3 screener.py --watch --out reports # hourly while the market is open
    python3 -m unittest                       # tests

Reports run at 10:30, 11:30 ... 3:30 and 4:05 p.m. New York time, and follow NYSE
holidays and early closes for 2026 and 2027.

Default filters: price at least $5, market cap at least $300M, volume at least 100,000.
Change them with `--min-price`, `--min-cap`, `--min-volume`.

`.github/workflows/stock-screener.yml` runs it hourly on GitHub and shows each report on
the run's summary page. GitHub runs scheduled workflows only from the default branch, so
it starts after this is merged. GitHub can start runs late.

Data comes from free, unofficial endpoints and may be delayed. Not investment advice.
