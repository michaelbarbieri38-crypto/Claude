from decimal import Decimal

import pytest

import kalshi_trade as kt
import results_page
import simulate


@pytest.fixture(autouse=True)
def state(tmp_path, monkeypatch):
    monkeypatch.setenv("KALSHI_STATE_DIR", str(tmp_path))
    return tmp_path


class Market:
    def __init__(self, **changes):
        self.market = {
            "status": "active", "result": "",
            "yes_bid_dollars": "0.48", "yes_ask_dollars": "0.50",
            "no_bid_dollars": "0.50", "no_ask_dollars": "0.52",
            "yes_bid_size_fp": "5.00", "yes_ask_size_fp": "20.00",
        }
        self.market.update(changes)

    def request(self, method, path, params=None, body=None, auth=True):
        assert method == "GET" and not auth and path.startswith("/markets/")
        return {"market": self.market}


def go(client, *argv):
    simulate.run(client, simulate.build_parser().parse_args(argv))
    return simulate.load()


def test_buy_pays_the_ask_and_fee():
    account = go(Market(), "buy", "T", "yes", "10")
    assert account["cash"] == Decimal("100") - Decimal("5.18")


@pytest.mark.parametrize("side,size", [("yes", 20), ("no", 5)])
def test_buy_is_limited_to_what_is_offered(side, size):
    go(Market(), "buy", "T", side, str(size))
    with pytest.raises(kt.KalshiError, match="offered"):
        go(Market(), "buy", "T", side, str(size + 1))


@pytest.mark.parametrize("result,cash", [("yes", "104.82"), ("no", "94.82")])
def test_settlement(result, cash):
    go(Market(), "buy", "T", "yes", "10")
    account = go(Market(status="finalized", result=result), "status")
    assert account["cash"] == Decimal(cash) and account["positions"] == []
    assert go(Market(result=result), "status")["cash"] == Decimal(cash)


def test_sell_takes_the_bid_and_cannot_exceed_holding():
    go(Market(), "buy", "T", "yes", "4")
    with pytest.raises(kt.KalshiError, match="hold"):
        go(Market(), "sell", "T", "yes", "5")
    account = go(Market(), "sell", "T", "yes", "4")
    assert account["positions"] == [] and account["cash"] < 100


def test_cannot_overspend():
    with pytest.raises(kt.KalshiError, match="you have"):
        go(Market(yes_ask_size_fp="1000"), "buy", "T", "yes", "500")


def test_page_escapes_text_and_lists_trades(state):
    go(Market(), "buy", "<script>", "yes", "1")
    go(Market(), "sell", "<script>", "yes", "1")
    assert results_page.main() == 0
    page = (state / "results.html").read_text()
    assert "<script>" not in page and "&lt;script&gt;" in page and "<polyline" in page


def test_log_records_each_action():
    go(Market(), "buy", "T", "yes", "4")
    go(Market(), "sell", "T", "yes", "1")
    account = go(Market(status="finalized", result="yes"), "status")
    assert [r["action"] for r in account["log"]] == ["buy", "sell", "settle"]
    assert account["log"][-1]["count"] == "3.00"
    assert account["log"][-1]["cash_after"] == f"{account['cash']:.2f}"


def test_report_adds_up_and_matches_cash():
    go(Market(), "buy", "A", "yes", "4")
    go(Market(result="yes"), "status")
    go(Market(), "buy", "B", "yes", "4")
    account = go(Market(result="no"), "status")
    summary = simulate.summarize(account["closed"])
    assert (summary["wins"], summary["losses"]) == (1, 1)
    assert summary["total"] == account["cash"] - 100
    assert sum(summary["days"].values()) == summary["total"]


def test_report_and_export_stay_offline(tmp_path, capsys):
    go(Market(), "buy", "T", "yes", "1")

    class Offline:
        def request(self, *args, **kwargs):
            raise AssertionError("no network expected")

    out = tmp_path / "log.csv"
    go(Offline(), "report")
    go(Offline(), "export", str(out))
    assert "Too few trades" in capsys.readouterr().out
    assert out.read_text().splitlines()[0] == ",".join(simulate.LOG_FIELDS)


def test_account_saved_before_the_log_existed_still_loads(state):
    (state / "paper-account.json").write_text('{"cash": "90", "positions": [], "closed": []}')
    assert simulate.load()["log"] == []
