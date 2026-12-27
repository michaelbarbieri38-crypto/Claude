# Setup guide

For running these tools on your own Windows PC or Mac.

## 1. Install Python

Get Python 3 from https://www.python.org/downloads/. On Windows, tick
**Add python.exe to PATH** in the installer.

## 2. Download the files

On GitHub, open the repository, switch to the branch
`claude/stock-trading-pay1hc`, then choose **Code > Download ZIP** and unzip it.

## 3. Open a terminal in the `kalshi` folder

- **Windows:** open the `kalshi` folder, click the address bar, type
  `powershell` and press Enter.
- **Mac:** open Terminal, type `cd ` (with a space), drag the `kalshi` folder
  onto the window and press Return.

In the commands below, Windows users type `python` and Mac users type `python3`.

## 4. Install the one add-on

    python -m pip install -r requirements.txt

## 5. Record prices (no account or key needed)

    python record.py record

Leave the window open. Your computer must stay awake and online. Press Ctrl+C
to stop. Starting it again adds to the same file. After some markets have
settled, open a second terminal in the same folder and run:

    python record.py report

The file is `.kalshi/btc-prices.csv` in your home folder.

## Practise without an account

    python kalshi_trade.py --live find
    python simulate.py buy TICKER yes 5
    python simulate.py status
    python simulate.py report
    python results_page.py

`--live find` only reads public prices. The simulator uses pretend money and
sends nothing to Kalshi. The last command prints a file to open in your browser.

## 6. Practise with play money (needs a demo key)

Sign up for a Kalshi **demo** account and create an API key in its account
settings. You get a key ID and a private key file. Put the file in the
`.kalshi` folder in your home folder and name it `demo.key`.

Then tell the terminal where the key is. You need to do this again each time
you open a new terminal.

Windows:

    $env:KALSHI_API_KEY_ID = "paste-your-key-id"
    $env:KALSHI_PRIVATE_KEY_PATH = "$HOME\.kalshi\demo.key"

Mac:

    export KALSHI_API_KEY_ID="paste-your-key-id"
    export KALSHI_PRIVATE_KEY_PATH="$HOME/.kalshi/demo.key"

Check it works, find the open market, and try one contract:

    python kalshi_trade.py balance
    python kalshi_trade.py find
    python kalshi_trade.py buy TICKER yes 1 0.50 --ioc

Replace `TICKER` with what `find` shows. Type `yes` to send the order.

## If something goes wrong

| You see | What to do |
|---|---|
| `python` is not recognised | Reinstall Python with the PATH box ticked |
| `No module named cryptography` | Repeat step 4 |
| `Set KALSHI_API_KEY_ID ...` | Repeat the two key lines in step 6 |
| `Could not load the private key` | Check the file name and location |
| `HTTP 401` | Demo keys work only without `--live`, real keys only with it |
| `No open markets` | Wait a few minutes; the demo site may not list this market |

Send the error message if you're stuck, but never your key or key file.

## Before real money

In testing on past prices, no simple rule reliably won often enough to cover
fees (see README.md). Real money needs `--live` and a real key. Only risk what
you can afford to lose.
