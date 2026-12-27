from types import SimpleNamespace

import record


def row(time, left, ticker="T", yes="0.80", no="0.22"):
    close = int(record.seconds("2027-01-15T08:00:00Z"))
    return {
        "time": str(close - left), "ticker": ticker,
        "close_time": "2027-01-15T08:00:00Z", "yes_ask": yes, "no_ask": no,
    }


def test_one_row_per_market_and_mark():
    rows = [row(0, 590), row(0, 599), row(0, 545), row(0, 200)]
    chosen = record.pick(rows)
    assert list(chosen) == [("T", 600)] and chosen[("T", 600)] == rows[1]


def test_summary_buys_the_favourite_and_charges_the_fee():
    chosen = {("A", 600): row(0, 600, "A"), ("B", 600): row(0, 600, "B", "0.15", "0.87"),
              ("C", 600): row(0, 600, "C"), ("D", 600): row(0, 600, "D", "", "")}
    results = {"A": "yes", "B": "yes", "C": "", "D": "yes"}
    (mark, low, count, won, cost), = record.summarize(chosen, results)
    assert (mark, low, count, won) == (600, 0.8, 2, 0.5)
    assert round(cost, 4) == round((0.80 + 0.07 * 0.8 * 0.2 + 0.87 + 0.07 * 0.87 * 0.13) / 2, 4)


def test_snapshot_reads_public_data_only():
    class Client:
        def request(self, method, path, params=None, body=None, auth=True):
            assert (method, path, auth) == ("GET", "/markets", False)
            return {"markets": [{"ticker": "T", "close_time": "c", "yes_ask_dollars": "0.5"}]}

    (saved,) = record.snapshot(Client(), "S", 12.7)
    assert saved == {"time": 12, "ticker": "T", "close_time": "c", "yes_ask": "0.5", "no_ask": ""}


def test_settled_results_are_remembered(tmp_path):
    asked = []

    class Client:
        def request(self, method, path, params=None, body=None, auth=True):
            asked.append(path)
            return {"market": {"result": "yes" if path.endswith("A") else ""}}

    args = SimpleNamespace(file=tmp_path / "p.csv", pause=0)
    assert record.fetch_results(Client(), args, {"A", "B"}) == {"A": "yes"}
    asked.clear()
    record.fetch_results(Client(), args, {"A", "B"})
    assert asked == ["/markets/B"]
