from __future__ import annotations

import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))

from audit_rill_sdk_staging import bind_source_tree as bind_staging_source  # noqa: E402
from production_core_rill_integration import bind_source_tree as bind_core_source  # noqa: E402
from source_identity import source_identity  # noqa: E402


class B02EvidenceIdentityTests(unittest.TestCase):
    def test_staging_report_binds_current_source_identity(self):
        report = bind_staging_source({"contract": "B02 pinned Rill SDK staging"})
        current = source_identity(ROOT)
        self.assertEqual(report["sourceTree"]["head"], current["head"])
        self.assertEqual(report["sourceTree"]["worktreeFingerprintSha256"],
                         current["worktreeFingerprintSha256"])

    def test_production_core_report_binds_current_source_identity(self):
        report = bind_core_source({
            "pmCommitSha": "preserve-existing-commit-field",
            "contract": "pm<->rill-core-integration",
        })
        current = source_identity(ROOT)
        self.assertEqual(report["pmCommitSha"], "preserve-existing-commit-field")
        self.assertEqual(report["sourceTree"]["head"], current["head"])
        self.assertEqual(report["sourceTree"]["worktreeFingerprintSha256"],
                         current["worktreeFingerprintSha256"])

    def test_ci_does_not_rebind_core_report_after_integration(self):
        workflow = (ROOT / ".github/workflows/ci.yml").read_text(encoding="utf-8")
        start = workflow.index("      - name: Execute raw production Core against real Runtime")
        end = workflow.index("      - name: Exercise authorization lifecycle", start)
        step = workflow[start:end]
        self.assertIn("scripts/production_core_rill_integration.py", step)
        self.assertNotIn('report["sourceTree"] = source_identity', step)
        self.assertNotIn('jq --arg commit "$GITHUB_SHA"', step)


if __name__ == "__main__":
    unittest.main()
