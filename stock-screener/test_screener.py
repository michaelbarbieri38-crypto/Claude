import unittest
from datetime import date, datetime

import screener as s


def row(symbol, pct, **kw):
    return {"symbol": symbol, "name": kw.get("name", "Acme Common Stock"), "price": kw.get("price", 50.0),
            "pct": pct, "volume": kw.get("volume", 1e6), "cap": kw.get("cap", 1e9)}


class Tests(unittest.TestCase):
    def test_rank_orders_and_filters(self):
        rows = [row("A", 5), row("B", 9), row("C", -3), row("D", -8), row("PENNY", 90, price=1),
                row("W", 80, name="Acme Warrant"), row("TINY", 70, cap=1e6), row("THIN", 60, volume=10)]
        up, down = s.rank(rows, 5, 3e8, 1e5)
        self.assertEqual([r["symbol"] for r in up], ["B", "A"])
        self.assertEqual([r["symbol"] for r in down], ["D", "C"])

    def test_calendar(self):
        self.assertIsNone(s.session(date(2026, 12, 25)))
        self.assertEqual(s.session(date(2026, 12, 24))[1].hour, 13)
        self.assertEqual(len(s.slots(date(2026, 12, 28))), 7)  # 10:30..3:30, 4:05
        after = datetime(2026, 12, 24, 14, 0, tzinfo=s.NY)
        self.assertEqual(s.next_slot(after), datetime(2026, 12, 28, 10, 30, tzinfo=s.NY))

    def test_parse_nasdaq(self):
        payload = {"data": {"rows": [{"symbol": "X", "name": "X Corp", "lastsale": "$1,234.50",
                                      "pctchange": "-2.5%", "volume": "1000", "marketCap": "5.00"}]}}
        r = s.parse_nasdaq(payload)[0]
        self.assertEqual((r["price"], r["pct"]), (1234.5, -2.5))


if __name__ == "__main__":
    unittest.main()
