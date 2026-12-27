import paper_test as pt


def minutes(prices, start=0):
    return {start + 60 * i: (p, p) for i, p in enumerate(prices)}


def test_parse_handles_both_time_units():
    rows = ["1700000040000,1,3,1,3,0", "1700000100000000,2,2,2,2,0", "open_time,o,h,l,c"]
    assert pt.parse_rows(rows) == {1700000040: (2.0, 3.0), 1700000100: (2.0, 2.0)}


def test_window_uses_minute_before_open_and_last_minute():
    data = minutes([100.0] * 120)
    start = 5400
    data[start + 840] = (101.0, 101.0)
    window = next(w for w in pt.build_windows(data) if w["start"] == start)
    assert window["reference"] == 100.0 and window["up"] is True


def test_rules_cannot_see_inside_the_window():
    data = minutes([100.0] * 120)
    before = next(w for w in pt.build_windows(data) if w["start"] == 5400)
    for i in range(15):
        data[5400 + 60 * i] = (50.0, 50.0)
    after = next(w for w in pt.build_windows(data) if w["start"] == 5400)
    for rule in list(pt.RULES.values()) + [pt.CONTROL]:
        assert rule(before) == rule(after)


def test_window_with_a_missing_minute_is_skipped():
    data = minutes([100.0] * 120)
    del data[5400 + 300]
    assert all(w["start"] != 5400 for w in pt.build_windows(data))


def test_month_range_crosses_years():
    assert list(pt.month_range("2025-11", "2026-02")) == ["2025-11", "2025-12", "2026-01", "2026-02"]


def test_big_move_rules_sit_out_small_moves():
    quiet = {"reference": 100.0, "quarter_ago": 100.0, "hour_ago": 101.0}
    jumped = {"reference": 101.0, "quarter_ago": 100.0, "hour_ago": 100.0}
    assert pt.fade_big(0.002)(quiet) is None
    assert pt.fade_big(0.002)(jumped) is False
    assert pt.fade_both(quiet) is None
    assert pt.fade_both(jumped) is False


def test_trade_rate_ignores_skipped_windows():
    windows = [{"up": True}, {"up": False}, {"up": True}]
    calls = iter([True, None, False])
    rate, _, count = pt.trade_rate(windows, lambda w: next(calls))
    assert (rate, count) == (0.5, 2)


def test_walk_forward_only_uses_earlier_months():
    def window(start, up):
        return {"start": start, "up": up, "reference": 100.0, "quarter_ago": 100.0, "hour_ago": 100.0}

    # "always up" wins January, then loses February.
    january, february = 1_767_225_600, 1_769_904_000
    data = [window(january + i, True) for i in range(10)]
    data += [window(february + i, False) for i in range(10)]
    (row,), = [pt.walk_forward(data, warm_up=1, least=5)]
    month, _, before, after, count = row
    assert (month, before, after, count) == ("2026-02", 1.0, 0.0, 10)
