"""Offline tests: nothing here contacts Kalshi."""

import base64
import io
from decimal import Decimal
from http.client import IncompleteRead
from urllib.error import HTTPError

import pytest
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric import padding, rsa

import kalshi_trade as kt
import limits


@pytest.fixture(autouse=True)
def clean_limits(tmp_path, monkeypatch):
    monkeypatch.setenv("KALSHI_STATE_DIR", str(tmp_path))
    for name in ("MAX_ORDER_DOLLARS", "MAX_DAILY_DOLLARS", "MAX_DAILY_ORDERS"):
        monkeypatch.delenv("KALSHI_" + name, raising=False)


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


def used(live=False):
    return kt.daily_limit(live).used()


BUY = ["buy", "T", "yes", "2", "0.5"]  # $1.00 plus $0.04 fee


def test_accepted_buys_add_up_until_the_daily_limit(monkeypatch):
    monkeypatch.setenv("KALSHI_MAX_DAILY_DOLLARS", "2.10")
    run(BUY, "yes")
    run(BUY, "yes")
    client = FakeClient()
    with pytest.raises(limits.LimitError, match="limit"):
        run(BUY, "yes", client)
    assert client.posts == [] and used() == (Decimal("2.08"), 2)


def test_daily_order_count(monkeypatch):
    monkeypatch.setenv("KALSHI_MAX_DAILY_ORDERS", "1")
    run(BUY, "yes")
    with pytest.raises(limits.LimitError, match="already sent"):
        run(BUY, "yes")


def test_demo_and_live_are_counted_separately():
    run(BUY, "yes")
    assert used(live=True) == (0, 0)


def test_unsent_and_rejected_buys_do_not_count():
    run(BUY, "no")
    with pytest.raises(kt.KalshiError):
        run(BUY, "yes", FakeClient(post_error=kt.KalshiError("HTTP 400")))
    assert used() == (0, 0)


def test_lost_reply_still_counts():
    with pytest.raises(kt.KalshiError):
        run(BUY, "yes", FakeClient(post_error=kt.OutcomeUnknown("timeout")))
    assert used() == (Decimal("1.04"), 1)


def test_fee_reserve_covers_a_better_fill():
    run(["buy", "T", "yes", "10", "0.9"], "yes")
    assert used()[0] == Decimal("9.18")


def test_limit_resets_next_day(monkeypatch):
    run(BUY, "yes")
    monkeypatch.setattr(limits, "today", lambda: "2999-01-01")
    assert used() == (0, 0)


@pytest.mark.parametrize("text", ["", "junk", "{}", '{"day": "2000-01-01", "buys": {"a": "-5"}}'])
def test_damaged_record_blocks_buying(tmp_path, text):
    (tmp_path / "spend-demo.json").write_text(text)
    client = FakeClient()
    with pytest.raises(limits.LimitError):
        run(BUY, "yes", client)
    assert client.posts == []


def test_sells_are_never_blocked_by_limits(monkeypatch):
    monkeypatch.setenv("KALSHI_MAX_DAILY_ORDERS", "1")
    run(BUY, "yes")
    assert len(run(["sell", "T", "yes", "2", "0.5"], "yes").posts) == 1


def test_interrupt_while_sending_warns_and_counts():
    with pytest.raises(kt.KalshiError, match="MAY have been placed"):
        run(BUY, "yes", FakeClient(post_error=KeyboardInterrupt()))
    assert used()[1] == 1


@pytest.mark.parametrize(
    "failure,unknown",
    [(400, False), (429, False), (408, True), (409, True), (503, True),
     (IncompleteRead(b""), True), (ConnectionResetError(), True)],
)
def test_which_failures_leave_the_order_in_doubt(failure, unknown):
    class Opener:
        def open(self, request, timeout):
            if isinstance(failure, int):
                raise HTTPError(request.full_url, failure, "x", {}, io.BytesIO(b"no"))
            raise failure

    client = kt.Client(kt.DEMO_URL)
    client.opener = Opener()
    with pytest.raises(kt.KalshiError) as caught:
        client.request("GET", "/markets", auth=False)
    assert isinstance(caught.value, kt.OutcomeUnknown) is unknown


class Reply:
    def __init__(self, data):
        self.data = data
        self.calls = []

    def request(self, method, path, params=None, body=None, auth=True):
        self.calls.append((method, path))
        return self.data


def command(argv, data):
    client = Reply(data)
    args = kt.build_parser().parse_args(argv)
    args.run(client, args)
    return client


def test_balance(capsys):
    command(["balance"], {"balance_dollars": "12.3400"})
    assert "$12.3400" in capsys.readouterr().out


def test_positions_show_side_and_hide_closed(capsys):
    rows = [
        {"ticker": "A", "position_fp": "-3.00", "market_exposure_dollars": "1.20"},
        {"ticker": "B", "position_fp": "0.00", "market_exposure_dollars": "0"},
    ]
    command(["positions"], {"market_positions": rows})
    out = capsys.readouterr().out
    assert "A: 3.00 NO" in out and "B:" not in out


def test_empty_orders(capsys):
    command(["orders"], {"orders": []})
    assert "No resting orders." in capsys.readouterr().out


def test_cancel_uses_v2_and_escapes_the_id():
    client = command(["cancel", "a/b"], {"reduced_by": "1.00"})
    assert client.calls == [("DELETE", "/portfolio/events/orders/a%2Fb")]


def test_missing_key_is_a_plain_message(monkeypatch, capsys):
    monkeypatch.delenv("KALSHI_API_KEY_ID", raising=False)
    monkeypatch.delenv("KALSHI_PRIVATE_KEY_PATH", raising=False)
    assert kt.main(["balance"]) == 1
    assert "KALSHI_API_KEY_ID" in capsys.readouterr().err


def test_bad_key_file_is_a_plain_message(monkeypatch, tmp_path, capsys):
    (tmp_path / "bad.key").write_text("not a key")
    monkeypatch.setenv("KALSHI_PRIVATE_KEY_PATH", str(tmp_path / "bad.key"))
    assert kt.main(["balance"]) == 1
    assert "Could not load the private key" in capsys.readouterr().err
