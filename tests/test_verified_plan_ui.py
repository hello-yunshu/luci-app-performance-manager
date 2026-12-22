"""Source contracts for the user-facing Verified Plan review lifecycle."""
from pathlib import Path
import unittest

ROOT = Path(__file__).resolve().parents[1]
UI = ROOT / "package/luci-app-performance-manager/htdocs/luci-static/resources"
CORE = (ROOT / "package/performance-manager/files/usr/sbin/performance-manager.uc").read_text()


class VerifiedPlanUiTests(unittest.TestCase):
    def test_overview_loads_and_renders_actionable_plan_cards(self):
        overview = (UI / "view/performance-manager/overview.js").read_text()
        self.assertIn("pm.verifiedPlanStatus()", overview)
        self.assertIn("const planResult = data[4]", overview)
        self.assertIn("pu.verifiedPlanCard(plan", overview)
        self.assertIn("'awaiting_approval', 'approved', 'applied', 'restoring', 'failed', 'expired', 'invalidated'", overview)
        self.assertLess(overview.index("overview.push(pu.verifiedPlanCard"),
                        overview.index("overview.push(taskHost)"))
        self.assertIn("const taskHost = E('div', { 'class': 'pm-task-host' })", overview)
        self.assertIn("taskHost.replaceChildren(replacement)", overview)
        self.assertIn("taskHost.appendChild(taskCard)", overview)
        self.assertNotIn("overview.push(taskCard)", overview)

    def test_shared_card_reviews_change_and_supports_approved_retry(self):
        shared = (UI / "performance-manager/ui.js").read_text()
        start = shared.index("function verifiedPlanCard(")
        end = shared.index("\nreturn baseclass.extend", start)
        card = shared[start:end]
        for token in ("provider.before", "provider.candidate", "plan.evaluationPath",
                      "evidence.controlLatencyP95Ms", "evidence.candidateLatencyP95Ms",
                      "plan.rollback", "plan.contentDigest", "plan.revision"):
            self.assertIn(token, card)
        self.assertIn("pm.verifiedPlanApprove", card)
        self.assertIn("pm.verifiedPlanApply", card)
        self.assertIn("pm.verifiedPlanRestore", card)
        self.assertIn("status == 'approved'", card)
        self.assertIn("Apply approved plan", card)
        optimize = (UI / "view/performance-manager/optimize.js").read_text()
        self.assertIn("pu.verifiedPlanCard(plan", optimize)
        self.assertNotIn("pm.verifiedPlanApprove", optimize)
        labels = (UI / "performance-manager/labels.js").read_text()
        self.assertIn("kind === 'sysctl'", labels)
        self.assertIn("'net.core.rmem_max': _('Maximum socket receive buffer')", labels)
        self.assertIn("'net.core.busy_poll': _('Socket busy polling')", labels)
        self.assertIn("Restore the exact captured value if PM still owns", shared)
        self.assertIn("const nextCard = verifiedPlanCard(result.plan, options)", card)
        self.assertIn("root.replaceWith(nextCard)", card)
        self.assertIn("result.plan.planId == plan.planId", card)
        self.assertIn("!cardReplaced && typeof options.onChange", card)

    def test_plan_status_projection_contains_review_fields_without_content(self):
        start = CORE.index("function verified_plan_status_projection(")
        end = CORE.index("\nfunction verified_plan_status(", start)
        projection = CORE[start:end]
        for field in ("provider:row.content.provider", "evaluationPath:row.content.evaluationPath",
                      "rollback:row.content.rollback", "risk:row.content.risk",
                      "approval:row.approval", "result:row.result",
                      "leaseExpiresMonotonicMs:row.leaseExpiresMonotonicMs"):
            self.assertIn(field, projection)
        self.assertNotIn("content:row.content", projection)
        status_start = CORE.index("function verified_plan_status(")
        status_end = CORE.index("\nfunction verified_plan_change(", status_start)
        self.assertIn("verified_plan_status_projection(row)", CORE[status_start:status_end])


if __name__ == "__main__":
    unittest.main()
