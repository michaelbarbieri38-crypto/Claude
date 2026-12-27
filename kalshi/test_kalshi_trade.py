"""Offline tests: nothing here contacts Kalshi."""

import base64
from decimal import Decimal

import pytest
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric import padding, rsa

import kalshi_trade as kt


@pytest.mark.parametrize(
    "action,outcome,side,price",
    [
        ("buy", "yes", "bid", "0.3000"),
        ("sell", "yes", "ask", "0.3000"),
        ("buy", "no", "ask", "0.7000"),
        ("sell", "no", "bid", "0.7000"),
    ],
)
def test_order_direction(action, outcome, side, price):
    order = kt.build_order(action, "T", outcome, "5", "0.30")
    assert (order["side"], order["price"], order["count"]) == (side, price, "5.00")


def test_sells_only_reduce():
    sell = kt.build_order("sell", "T", "yes", "1", "0.5")
    assert sell["reduce_only"] and sell["time_in_force"] == "immediate_or_cancel"
    assert "reduce_only" not in kt.build_order("buy", "T", "yes", "1", "0.5")


@pytest.mark.parametrize(
    "count,price",
    [("0", "0.5"), ("-1", "0.5"), ("1.001", "0.5"), ("nan", "0.5"),
     ("1", "56"), ("1", "1"), ("1", "0"), ("1", "0.12345"), ("x", "0.5")],
)
def test_bad_input(count, price):
    with pytest.raises(kt.KalshiError):
        kt.build_order("buy", "T", "yes", count, price)


def test_fee_rounds_up():
    assert kt.estimate_fee(Decimal(1), Decimal("0.5")) == Decimal("0.02")


def test_signature_verifies_and_skips_query():
    key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    client = kt.Client(kt.DEMO_URL, "id", key)
    headers = client.auth_headers("GET", kt.DEMO_URL + "/portfolio/positions?limit=1", 123)
    key.public_key().verify(
        base64.b64decode(headers["KALSHI-ACCESS-SIGNATURE"]),
        b"123GET/trade-api/v2/portfolio/positions",
        padding.PSS(mgf=padding.MGF1(hashes.SHA256()), salt_length=32),
        hashes.SHA256(),
    )


class FakeClient:
    def __init__(self, post_error=None):
        self.posts = []
        self.post_error = post_error

    def request(self, method, path, params=None, body=None, auth=True):
        if method == "POST":
            self.posts.append(body)
            if self.post_error:
                raise self.post_error
            return {"order_id": "o1", "fill_count": "0.00", "remaining_count": "2.00"}
        if path.startswith("/markets/"):
            return {"market": {"status": "active", "title": "Test"}}
        return {"market_positions": []}


def run(argv, answer, client=None):
    client = client or FakeClient()
    args = kt.build_parser().parse_args(argv)
    kt.place_order(client, args, ask=lambda _: answer)
    return client


def test_nothing_sent_without_confirmation():
    assert run(["buy", "T", "yes", "2", "0.5"], "y").posts == []
    assert run(["--live", "buy", "T", "yes", "2", "0.5"], "yes").posts == []


def test_sent_after_confirmation():
    assert len(run(["buy", "T", "yes", "2", "0.5"], "yes").posts) == 1
    assert len(run(["--live", "buy", "T", "yes", "2", "0.5"], "LIVE").posts) == 1


def test_order_cap(monkeypatch):
    monkeypatch.delenv("KALSHI_MAX_ORDER_DOLLARS", raising=False)
    client = FakeClient()
    with pytest.raises(kt.KalshiError, match="limit"):
        run(["buy", "T", "yes", "100", "0.5"], "yes", client)
    assert client.posts == []


def test_unknown_outcome_warns_against_resending():
    client = FakeClient(post_error=kt.OutcomeUnknown("timeout"))
    with pytest.raises(kt.KalshiError, match="MAY have been placed"):
        run(["buy", "T", "yes", "2", "0.5"], "yes", client)
    assert len(client.posts) == 1


def test_find_lists_open_btc_markets(capsys):
    class Markets:
        def request(self, method, path, params=None, body=None, auth=True):
            assert (method, path, auth) == ("GET", "/markets", False)
            assert params["series_ticker"] == "KXBTC15M" and params["status"] == "open"
            return {"markets": [{"ticker": "KXBTC15M-X", "close_time": "2030-01-01T00:15:00Z"}]}

    args = kt.build_parser().parse_args(["find"])
    args.run(Markets(), args)
    assert "KXBTC15M-X" in capsys.readouterr().out
