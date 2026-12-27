import json
import tempfile
import unittest
from pathlib import Path

import datetime

from build import BuildError, build, build_file
from check import report
from followups import next_due
from styles import THEMES

HERE = Path(__file__).parent


def contrast(a, b):
    def light(colour):
        parts = [int(colour[i:i + 2], 16) / 255 for i in (1, 3, 5)]
        r, g, b_ = [p / 12.92 if p <= 0.04045 else ((p + 0.055) / 1.055) ** 2.4 for p in parts]
        return 0.2126 * r + 0.7152 * g + 0.0722 * b_
    high, low = sorted((light(a), light(b)), reverse=True)
    return (high + 0.05) / (low + 0.05)


class BuildTests(unittest.TestCase):
    def test_mockup_is_labelled_and_hidden_from_search(self):
        page = build({"name": "Acme"})
        self.assertIn("Unofficial mock-up", page)
        self.assertIn('content="noindex, nofollow"', page)
        self.assertNotIn("application/ld+json", page)

    def test_approved_needs_who_and_when(self):
        for data in ({"name": "A"}, {"name": "A", "approval": {"by": "Owner"}},
                     {"name": "A", "approval": {"by": "Owner", "date": "soon"}}):
            with self.assertRaises(BuildError):
                build(data, approved=True)

    def test_approved_page_drops_label(self):
        page = build({"name": "A", "approval": {"by": "Owner", "date": "2027-01-15"}}, approved=True)
        self.assertNotIn("Unofficial mock-up", page)
        self.assertNotIn("noindex", page)
        self.assertNotIn("Call button goes here", page)

    def test_text_is_escaped(self):
        page = build({"name": "<img src=x>", "about": "<script>bad()</script>"})
        self.assertNotIn("<img src=x>", page)
        self.assertNotIn("<script>bad", page)

    def test_script_cannot_break_out_of_structured_data(self):
        page = build({"name": "</script><b>", "approval": {"by": "O", "date": "2027-01-01"}}, approved=True)
        self.assertNotIn("</script><b>", page)

    def test_bad_input_is_refused(self):
        for data in ({}, {"name": "A", "order_url": "javascript:x"}, {"name": "A", "reviews": []},
                     {"name": "A", "theme": "neon"}, {"name": "A", "industry": "zoo"},
                     {"name": "A", "hours": {"mon": [["9am", "17:00"]]}},
                     {"name": "A", "hours": {"monday": []}},
                     {"name": "A", "photos": [{"file": "a.jpg"}]}):
            with self.subTest(data=data), self.assertRaises(BuildError):
                build(data)

    def test_open_now_only_with_a_full_week(self):
        self.assertNotIn('id="open-now"', build({"name": "A", "hours": {"mon": [["09:00", "17:00"]]}}))
        full = {day: [] for day in "mon tue wed thu fri sat sun".split()}
        self.assertIn('id="open-now"', build({"name": "A", "hours": full}))

    def test_empty_fields_leave_no_section(self):
        self.assertNotIn("<section", build({"name": "A"}))

    def test_photos_are_copied(self):
        with tempfile.TemporaryDirectory() as folder:
            Path(folder, "p.JPG").write_bytes(b"x")
            Path(folder, "c.json").write_text(json.dumps({"name": "A", "photos": [{"file": "p.JPG", "alt": "Front"}]}))
            build_file(Path(folder, "c.json"), Path(folder, "out", "index.html"))
            self.assertTrue(Path(folder, "out", "photos", "1.jpg").is_file())

    def test_wrong_shapes_give_a_clear_error(self):
        for data in ({"highlights": "Parking"}, {"services": ["Tires"]}, {"menu": [{"section": "A", "items": ["x"]}]},
                     {"photos": ["a.jpg"]}, {"faq": [["only a question"]]}, {"hours": ["Mon 9-5"]},
                     {"hours": {"mon": "9-5"}}):
            with self.subTest(data=data), self.assertRaises(BuildError):
                build({"name": "A", **data})

    def test_wrong_types_and_timezone(self):
        for data in ({"name": 5}, {"about": ["x"]}, {"address": 7}, {"approval": "yes"}, {"timezone": "Nowhere/X"}):
            with self.subTest(data=data), self.assertRaises(BuildError):
                build({"name": "A", **data})
        real = {"name": "Acme Demolition", "phone": "1", "approval": {"by": "a", "date": "2027-01-01"}}
        self.assertEqual(report(real)[0], [])

    def test_removed_photo_is_not_left_behind(self):
        with tempfile.TemporaryDirectory() as folder:
            source, out = Path(folder, "c.json"), Path(folder, "out", "index.html")
            Path(folder, "p.jpg").write_bytes(b"x")
            source.write_text(json.dumps({"name": "A", "photos": [{"file": "p.jpg", "alt": "Front"}]}))
            build_file(source, out)
            source.write_text(json.dumps({"name": "A"}))
            build_file(source, out)
            self.assertFalse(Path(folder, "out", "photos", "1.jpg").exists())

    def test_readiness_report(self):
        must, _ = report({"name": "A", "tagline": "Lorem"})
        self.assertTrue(any("placeholder" in m for m in must))
        self.assertTrue(any("phone" in m for m in must))
        full = {"name": "Acme", "phone": "(555) 010-0100", "approval": {"by": "O", "date": "2027-01-01"}}
        self.assertEqual(report(full)[0], [])

    def test_follow_up_schedule(self):
        day = datetime.date.fromisoformat
        self.assertEqual(next_due({"first_contact": "2026-01-01"}), (day("2026-01-08"), "follow-up"))
        self.assertEqual(next_due({"first_contact": "2026-01-01", "follow_up_1": "2026-01-09"}),
                         (day("2026-01-16"), "final note"))
        self.assertIsNone(next_due({"first_contact": "2026-01-01", "reply": "no thanks"}))
        self.assertIsNone(next_due({"first_contact": "2026-01-01", "final_note": "2026-01-20"}))

    def test_spanish_page(self):
        page = build({"name": "A", "lang": "es", "phone": "555 010 0100", "hours": {"mon": []}})
        for text in ('lang="es"', "Muestra no oficial", "Llamar 555 010 0100", "Horario", "Lunes", "Cerrado"):
            self.assertIn(text, page)
        with self.assertRaises(BuildError):
            build({"name": "A", "lang": "fr"})

    def test_themes_are_readable(self):
        for name, t in THEMES.items():
            with self.subTest(theme=name):
                self.assertGreaterEqual(contrast(t["accent"], t["on"]), 4.5)
                self.assertGreaterEqual(contrast(t["bg"], t["text"]), 4.5)
                self.assertGreaterEqual(contrast(t["surface"], t["text"]), 4.5)

    def test_committed_samples_are_current_and_labelled(self):
        for source in (HERE / "examples").glob("*.json"):
            with self.subTest(sample=source.stem):
                page = (HERE / "sample" / source.stem / "index.html").read_text(encoding="utf-8")
                self.assertEqual(page, build(json.loads(source.read_text(encoding="utf-8"))))
                self.assertRegex(page, "Unofficial mock-up|Muestra no oficial")


if __name__ == "__main__":
    unittest.main()
