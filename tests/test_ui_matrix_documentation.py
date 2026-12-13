"""Keep the current PM matrix runbook counts tied to executable expectations."""
import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def js_array(source, name):
    match = re.search(rf"const {name} = \[(.*?)\];", source, re.S)
    if not match:
        raise AssertionError(f"missing JS array {name}")
    return [quoted or number for quoted, number in
            re.findall(r"'([^']+)'|([0-9]+)", match.group(1))]


class UiMatrixDocumentationTests(unittest.TestCase):
    def test_pm_runbook_matches_current_visual_and_fixture_counts(self):
        visual = (ROOT / "tests/real-luci-ui-visual.cjs").read_text()
        benchmark = (ROOT / "tests/real-luci-ui-benchmark-result.cjs").read_text()
        breakpoint_js = (ROOT / "tests/real-luci-ui-overview-breakpoint.cjs").read_text()
        runbook = (ROOT / "docs/UI_MATRIX_RUNBOOK.md").read_text()

        routes = len(re.findall(r"\{ path: '[^']+', id: '[^']+'", visual))
        widths_match = re.search(r"const allWidths = \[\.\.\.new Set\(\[\.\.\.commonWidths, \.\.\.breakpoints\.flatMap", visual)
        self.assertIsNotNone(widths_match)
        common = js_array(visual, "commonWidths")
        breakpoints = [int(x) for x in re.search(r"const breakpoints = \[([0-9, ]+)\];", visual).group(1).split(",")]
        width_set = set(int(x) for x in common)
        for breakpoint in breakpoints:
            width_set.update((breakpoint - 1, breakpoint, breakpoint + 1))
        viewports = len(width_set) + 2
        self.assertEqual((routes, len(width_set)), (8, 39))

        visual_all = 6 * viewports * (routes + 2)
        visual_bootstrap = 4 * viewports * (routes + 2)
        benchmark_all = 6 * 2 * viewports
        benchmark_bootstrap = 4 * 2 * viewports
        breakpoint_all = 6 * 6
        breakpoint_bootstrap = 4 * 6
        self.assertEqual((visual_all, visual_bootstrap), (2460, 1640))
        self.assertEqual((benchmark_all, benchmark_bootstrap), (492, 328))
        self.assertEqual((breakpoint_all, breakpoint_bootstrap), (36, 24))
        self.assertIn("1,640（all: 2,460） | 3,280（all: 4,920）", runbook)
        self.assertIn("= 1,640 行/语言；`all` 的 6 主题为 2,460 行/语言", runbook)
        self.assertIn("概览断点套件的 36 行/语言", runbook)
        self.assertIn("Benchmark result 套件的 492 行/语言", runbook)
        self.assertIn("expectedRows !== (themeSet === 'all' ? 2460 : 1640)", visual)
        self.assertIn("expectedRows !== (themeSet === 'all' ? 492 : 328)", benchmark)
        self.assertIn("expectedRows !== (themeSet === 'all' ? 36 : 24)", breakpoint_js)


if __name__ == "__main__":
    unittest.main()
