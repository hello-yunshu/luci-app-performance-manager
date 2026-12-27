import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from core_regions import function_body, function_family, slice_between


SAMPLE = """\
function helper_before() {
	return 1;
}
function demo_inner() {
	return 2;
}
function demo() {
	return demo_inner();
}
function demo_extra() {
	return 3;
}
function demo_unrelated_tail() {
	return 4;
}
function unrelated() {
	return 5;
}
function demo_other() {
	return 6;
}
"""


class CoreRegionsTests(unittest.TestCase):
    def test_function_body_keeps_neighbour_slice_semantics(self):
        body = function_body("demo", SAMPLE)
        self.assertTrue(body.startswith("function demo() {"))
        self.assertNotIn("function demo_extra", body)
        self.assertIn("return demo_inner();", body)

    def test_function_family_includes_adjacent_helpers_only(self):
        family = function_family("demo", SAMPLE)
        self.assertTrue(family.startswith("function demo_inner() {"))
        self.assertIn("function demo() {", family)
        self.assertIn("function demo_extra() {", family)
        self.assertIn("function demo_unrelated_tail() {", family)
        self.assertTrue(family.rstrip().endswith("return 4;\n}"))
        self.assertNotIn("function demo_other", family)
        self.assertNotIn("function helper_before", family)

    def test_function_family_raises_for_missing_function(self):
        with self.assertRaises(KeyError):
            function_family("missing", SAMPLE)

    def test_slice_between_reports_missing_anchor(self):
        self.assertEqual(slice_between("abc---def", "abc", "def"), "abc---")
        with self.assertRaisesRegex(ValueError, "start anchor not found"):
            slice_between("abc---def", "zzz", "def")
        with self.assertRaisesRegex(ValueError, "end anchor .* not found"):
            slice_between("abc---def", "abc", "zzz")


if __name__ == "__main__":
    unittest.main()