"""Regression contracts for installed-history and plan recovery UI."""
from pathlib import Path
import unittest

ROOT = Path(__file__).resolve().parents[1]
UI = ROOT / "package/luci-app-performance-manager/htdocs/luci-static/resources"
CORE = (ROOT / "package/performance-manager/files/usr/sbin/performance-manager.uc").read_text()


class CurrentUiRecoveryTests(unittest.TestCase):
    def test_benchmark_confirm_is_not_offered_for_auto_rollback_transactions(self):
        history = (UI / "view/performance-manager/history.js").read_text()
        self.assertIn("tx.commitPolicy === 'rollback_after_benchmark'", history)
        self.assertIn("!!tx.before?.benchmark", history)
        self.assertIn("tx.state === 'awaiting_confirm' && !benchmarkTemporary", history)

    def test_dependency_action_opens_actual_package_manager_route(self):
        overview = (UI / "view/performance-manager/overview.js").read_text()
        self.assertIn("'/cgi-bin/luci/admin/system/package-manager'", overview)
        self.assertNotIn("'/cgi-bin/luci/admin/system/system'", overview)
        self.assertIn("_('Open package manager')", overview)

    def test_legacy_automation_controls_are_visible_but_not_an_authorization_grant(self):
        settings = (UI / "view/performance-manager/settings.js").read_text()
        for token in ("form.ListValue, 'automation'", "form.Flag, 'assisted_auto'",
                      "['manual', _('Manual')]", "['conservative', _('Conservative')]",
                      "['assisted', _('Assisted')]", "neither grants nor extends permissions"):
            if token.islower():
                self.assertIn(token, settings.lower())
            else:
                self.assertIn(token, settings)
        # The server remains the sole authority; no new scope is synthesized
        # from these legacy UCI fields.
        auth = CORE[CORE.index("function authorization_allows("):CORE.index("function authorization_allows_benchmark(")]
        self.assertNotIn("main.automation", auth)
        self.assertNotIn("assisted_auto", auth)

    def test_plan_replacement_moves_focus_and_announces_status(self):
        shared = (UI / "performance-manager/ui.js").read_text()
        self.assertIn("'require ui';", shared)
        self.assertLess(shared.index("'require ui';"), shared.index("function verifiedPlanCard("))
        self.assertIn("ui.addNotification", shared)
        self.assertIn("pm-plan-status-announcement", shared)
        self.assertIn("setAttribute('aria-live', 'polite')", shared)
        self.assertIn("_('Plan status updated: %s')", shared)
        self.assertIn("heading.tabIndex = -1", shared)
        self.assertIn("heading.focus({ preventScroll: true })", shared)
        self.assertIn("?ui=pm-plan-review-v10", shared)

    def test_failed_restore_request_cannot_replay_as_success(self):
        start = CORE.index("function verified_plan_restore(")
        end = CORE.index("\nverified_plan_monitor_tick = function()", start)
        restore = CORE[start:end]
        self.assertIn("verified-plan-restore-previously-failed-or-unverified", restore)
        self.assertIn("row.status!='restored'", restore)
        self.assertIn("row.result?.rollback!='verified'", restore)
        self.assertIn("row.lastRequestOk=restored.ok===true", restore)
        self.assertLess(restore.index("index(row.requestHistory??[],request)"),
                        restore.index("let expected=int(msg?.expectedRevision"))

    def test_rill_noop_is_a_stable_reevaluable_task_not_an_endpoint_blocker(self):
        inspect = CORE[CORE.index("function autonomy_inspect("):CORE.index("function autonomy_task_response(")]
        self.assertIn("decision == 'pm.noop'", inspect)
        noop = inspect[inspect.index("decision == 'pm.noop'"):inspect.index("for (let entry in endpoint_candidates)")]
        self.assertIn("status='no_op'", noop)
        self.assertIn("stage='analyze'", noop)
        self.assertIn("blockers=[]", noop)
        self.assertNotIn("rill_selected_noop", noop)


if __name__ == "__main__":
    unittest.main()
