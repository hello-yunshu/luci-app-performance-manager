"""Regression contracts for installed-history and plan recovery UI."""
from pathlib import Path
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parent))
from core_regions import function_family

ROOT = Path(__file__).resolve().parents[1]
UI = ROOT / "package/luci-app-performance-manager/htdocs/luci-static/resources"
CORE = (ROOT / "package/performance-manager/files/usr/sbin/performance-manager.uc").read_text()


class CurrentUiRecoveryTests(unittest.TestCase):
    def test_benchmark_confirm_is_not_offered_for_auto_rollback_transactions(self):
        history = (UI / "view/performance-manager/history.js").read_text()
        self.assertIn("tx.commitPolicy === 'rollback_after_benchmark'", history)
        self.assertIn("!!tx.before?.benchmark", history)
        self.assertIn("tx.state === 'awaiting_confirm' && !benchmarkTemporary", history)

    def test_slow_and_critical_overview_reads_use_independent_rpc_requests(self):
        api = (UI / "performance-manager/api.js").read_text()
        for method in ("status", "autonomyTask", "transactions", "recommendations", "verifiedPlanStatus"):
            start = api.index(f"this.{method} = rpc.declare(")
            end = api.index(");", start)
            self.assertIn("nobatch: true", api[start:end], method)
        overview = (UI / "view/performance-manager/overview.js").read_text()
        self.assertIn("p.catch(function(err)", overview)
        self.assertIn("_loadError", overview)

    def test_alert_headings_inherit_theme_contrast(self):
        ui_js = (UI / "performance-manager/ui.js").read_text()
        overview = (UI / "view/performance-manager/overview.js").read_text()
        css = (UI / "performance-manager/ui.css").read_text()
        self.assertIn("'alert-message pm-note ' + tone", ui_js)
        self.assertIn("'cbi-section alert-message ' + (s.running ? 'success' : 'warning')", overview)
        self.assertIn("E('strong', {}, s.running ? _('Performance Manager is running')", overview)
        self.assertIn("E('h3', {}, s.running ? _('Performance Manager is running')", overview)
        self.assertIn("E('p', {}, _('Review safeguards and system information below.'))", overview)
        self.assertNotIn("pm-status-banner", overview)
        self.assertNotIn("pm-status-banner", css)
        self.assertIn(".alert-message.pm-note strong", css)
        self.assertIn("color: inherit", css)

    def test_onboarding_dismissal_is_persisted_in_kept_uci_config(self):
        overview = (UI / "view/performance-manager/overview.js").read_text()
        access = (UI / "view/performance-manager/access.js").read_text()
        settings = (UI / "view/performance-manager/settings.js").read_text()
        onboarding = (UI / "performance-manager/onboarding.js").read_text()
        config = (ROOT / "package/performance-manager/files/etc/config/performance-manager").read_text()
        keep = (ROOT / "package/performance-manager/files/lib/upgrade/keep.d/performance-manager").read_text()
        self.assertIn("'require uci';", onboarding)
        self.assertIn("'require rpc';", onboarding)
        self.assertIn("object: 'uci', method: 'apply'", onboarding)
        self.assertIn("object: 'uci', method: 'confirm'", onboarding)
        self.assertIn("var ONBOARDING_SECTION = 'onboarding';", onboarding)
        self.assertIn("var ONBOARDING_OPTION = 'seen';", onboarding)
        self.assertIn("var ONBOARDING_REPLAY_OPTION = 'replay';", onboarding)
        self.assertIn("var BASIC_GUIDE_ID = 'basic';", onboarding)
        self.assertIn("var ACCESS_GUIDE_ID = 'page:access';", onboarding)
        self.assertIn("var SETTINGS_GUIDE_ID = 'page:settings';", onboarding)
        self.assertIn("function hasDismissedGuide(seen) {", onboarding)
        self.assertIn("uci.add(ONBOARDING_CONFIG, 'guide', ONBOARDING_SECTION)", onboarding)
        self.assertIn("uci.set(ONBOARDING_CONFIG, sid, ONBOARDING_OPTION, values.join(','))", onboarding)
        self.assertIn("uci.unset(ONBOARDING_CONFIG, sid, ONBOARDING_OPTION)", onboarding)
        self.assertIn("uci.set(ONBOARDING_CONFIG, sid, ONBOARDING_REPLAY_OPTION, '1')", onboarding)
        self.assertIn("uci.unset(ONBOARDING_CONFIG, sid, ONBOARDING_REPLAY_OPTION)", onboarding)
        self.assertIn("return persistState(ids, false);", onboarding)
        self.assertIn("return persistState(ids, true);", onboarding)
        self.assertIn("uci.save().then(applyAndConfirm)", onboarding)
        self.assertIn("split(/[\\s,]+/)", onboarding)
        self.assertIn("require performance-manager.onboarding as onboarding", overview)
        self.assertIn("require performance-manager.onboarding as onboarding", access)
        self.assertIn("require performance-manager.onboarding as onboarding", settings)
        self.assertIn("onboarding.readState()", overview)
        self.assertIn("onboarding.readState()", access)
        self.assertIn("onboarding.readState()", settings)
        self.assertIn("const guideState = data[4] || {};", access)
        self.assertIn("onboarding.isSeen(seenGuides, onboarding.BASIC_GUIDE_ID)", access)
        self.assertIn("const replayGuide = !!guideState.replay;", access)
        self.assertIn("const canPersistGuide = !(typeof L !== 'undefined' && typeof L.hasViewPermission === 'function' && L.hasViewPermission() === false);", access)
        self.assertIn("if (!opts.canPersist)", onboarding)
        self.assertIn("if (!opts.canPersist || button.disabled)", onboarding)
        self.assertIn("var args = [ opts.guideId, opts.seen ];", onboarding)
        self.assertIn("if (opts.preserveReplay)", onboarding)
        self.assertIn("guideId: onboarding.ACCESS_GUIDE_ID, seen: seenGuides, preserveReplay: true, replay: replayGuide, canPersist: canPersistGuide", access)
        self.assertIn("const accessGuide = !accessGuideSeen && (replayGuide || !basicGuideSeen) ?", access)
        self.assertIn("const settingsGuideVisible = !settingsGuideSeen && (replayGuide || !basicGuideSeen);", settings)
        self.assertIn("const settingsGuide = settingsGuideVisible ?", settings)
        self.assertIn("const guideVisible = replayGuide || (!basicGuideSeen && !(guideComplete && canPersistGuide));", overview)
        self.assertIn("if (!replayGuide && !basicGuideSeen && guideComplete && canPersistGuide) {", overview)
        self.assertIn("'data-pm-guide-dismiss': '1'", onboarding)
        self.assertIn("_('Hide guide')", onboarding)
        self.assertIn("onboarding.dismissGuideButton(", access)
        self.assertIn("E('div', { 'class': 'pm-guide-head' },", access)
        self.assertIn("onboarding.dismissGuideButton(", settings)
        self.assertIn("E('div', { 'class': 'pm-guide-head' },", settings)
        self.assertIn("onboarding.resetSeen(onboarding.BASIC_GUIDE_ID, seenGuides)", settings)
        self.assertIn("'data-pm-guide-reset': '1'", settings)
        self.assertIn("_('Show beginner guide again')", settings)
        self.assertIn("pu.field(_('Beginner guide'), resetGuideButton, _('Show the guide again on Overview, Authorization and endpoints, and Settings.'))", settings)
        self.assertIn("components.render(data && data[0], resetGuideField ? [ resetGuideField ] : [])", settings)
        self.assertNotIn("pm-save-settings", settings)
        self.assertNotIn("_('Save settings')", settings)
        self.assertNotIn("cbi-page-actions", settings)
        self.assertNotIn("uci.apply(", settings)
        self.assertIn("config guide 'onboarding'", config)
        self.assertIn("option seen ''", config)
        self.assertIn("option replay '0'", config)
        self.assertIn("/etc/config/performance-manager", keep)
        self.assertIn("onboarding.dismissGuideButton(", overview)
        self.assertIn("panels.unshift(authCard);\n\t\t\tif (accessGuide)\n\t\t\t\tpanels.unshift(accessGuide);", access)
        self.assertIn("return step3;", overview)
        self.assertIn("blocked: _('Needs your attention')", overview)
        self.assertIn("working: _('Running')", overview)
        self.assertIn("actionNode: reloadButton()", overview)
        self.assertIn("overview.unshift(guideCard)", overview)
        self.assertNotIn("Retry above.", overview)

    def test_redundant_page_subtitles_are_removed(self):
        access = (UI / "view/performance-manager/access.js").read_text()
        history = (UI / "view/performance-manager/history.js").read_text()
        optimize = (UI / "view/performance-manager/optimize.js").read_text()
        settings = (UI / "view/performance-manager/settings.js").read_text()
        self.assertIn("pu.page(_('Authorization and endpoints'), null, panels)", access)
        self.assertIn("pu.page(_('History and rollback'), null,", history)
        self.assertIn("pu.page(_('Smart optimization'), null,", optimize)
        self.assertNotIn("Review pending confirmations, rollbacks and runtime events.", history)
        self.assertNotIn("Review the current task and any verified plan.", optimize)
        self.assertNotIn("Review supported actions.", optimize)
        self.assertIn("pu.page(_('Settings'), null,", settings)
        self.assertNotIn("Choose Smart Approval or Smart Autopilot", settings)

    def test_dependency_action_opens_actual_package_manager_route(self):
        overview = (UI / "view/performance-manager/overview.js").read_text()
        self.assertIn("'/cgi-bin/luci/admin/system/package-manager'", overview)
        self.assertNotIn("'/cgi-bin/luci/admin/system/system'", overview)
        self.assertIn("_('Open package manager')", overview)

    def test_every_pm_settings_flag_has_an_explicit_accessible_name(self):
        import re
        settings = (UI / "view/performance-manager/settings.js").read_text()
        flags = re.findall(r"form\.Flag,\s*'([^']+)',\s*_\('([^']+)'\)", settings)
        self.assertEqual(len(flags), 7)
        expected = {
            'main.enabled': 'Enable Core',
            'main.assisted_auto': 'Legacy assisted automation preference',
            'main.telemetry': 'Telemetry',
            'main.history': 'History',
            'main.failsafe': 'Failsafe',
            'runtime.enabled': 'Enable Runtime',
            'main.smart_rill_auto': 'Use Rill ranking in automatic modes',
        }
        self.assertIn("const flagTitles =", settings)
        self.assertIn("node.querySelectorAll('[data-field]')", settings)
        self.assertIn("input[type=\"checkbox\"]", settings)
        self.assertIn("checkbox.setAttribute('aria-label', title)", settings)
        for field, title in expected.items():
            self.assertIn(f"'{field}': _('{title}')", settings)

    def test_settings_page_avoids_single_tab_section_strips(self):
        import re
        settings = (UI / "view/performance-manager/settings.js").read_text()
        # LuCI tab bars are scoped per NamedSection. Only Core declares tabs;
        # the benchmark and Runtime sections stay as plain titled sections so
        # they do not render isolated one-item tab strips.
        self.assertEqual(len(re.findall(r"\.tab\(", settings)), 3)
        self.assertNotRegex(settings, r"\b[br]\.tab(?:option)?\(")
        self.assertIn("b.option(form.Value, 'autonomy_max_experiments_per_day'", settings)
        self.assertIn("b.option(form.Value, 'autonomy_max_experiments_per_path_day'", settings)
        self.assertIn("b.option(form.Value, 'autonomy_max_traffic_utilization'", settings)
        self.assertIn("r.option(form.Flag, 'enabled'", settings)
        self.assertIn("r.option(form.Value, 'binary'", settings)
        # m.save() re-renders the form; accessible names on flag checkboxes
        # must be applied again after the map refreshes.
        self.assertGreaterEqual(settings.count("annotateFlagLabels(node)"), 2)

    def test_pm_footer_text_uses_accessible_theme_foreground(self):
        css = (UI / "performance-manager/ui.css").read_text()
        mark = css[css.index(".ys-tool-footer-mark {"):css.index(".ys-tool-footer-title {")]
        self.assertIn("color: inherit", mark)
        self.assertIn("body:has(.ys-tool-footer) > footer", css)
        self.assertIn("color: inherit", css[css.index("body:has(.ys-tool-footer) > footer"):])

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

    def test_read_only_luci_view_disables_mutations_and_keeps_refresh_controls(self):
        shared = (UI / "performance-manager/ui.js").read_text()
        self.assertIn("?ui=pm-routes-1.1.7", shared)
        settings = (UI / "view/performance-manager/settings.js").read_text()
        self.assertIn("L.hasViewPermission() === false", shared)
        self.assertIn("root.querySelectorAll('button, input, select, textarea')", shared)
        self.assertIn("control.disabled = true", shared)
        self.assertIn("data-pm-readonly-allow", shared)
        self.assertIn("new MutationObserver", shared)
        self.assertIn("attributes: true", shared)
        self.assertIn("attributeFilter: [ 'disabled' ]", shared)
        self.assertIn("record.type === 'attributes'", shared)
        self.assertIn("target.disabled = true", shared)
        self.assertIn("m.readonly =", settings)
        self.assertIn("L.hasViewPermission() === false", settings)
        for view in ("overview.js", "history.js", "rill.js", "benchmark.js"):
            text = (UI / "view/performance-manager" / view).read_text()
            self.assertIn("data-pm-readonly-allow", text)

    def test_failed_benchmark_rollback_remains_retryable_after_drift_is_cleared(self):
        history = (UI / "view/performance-manager/history.js").read_text()
        self.assertIn("canRetryFailedBenchmarkRollback", history)
        self.assertIn("tx.verification?.rollbackReadBack === 'fail'", history)
        self.assertIn("tx.state !== 'rolled_back'", history)
        helper = CORE[CORE.index("function verified_plan_restore_retryable("):CORE.index("function verified_plan_status_projection(")]
        restore = helper + CORE[CORE.index("function verified_plan_restore("):CORE.index("\nverified_plan_monitor_tick = function()", CORE.index("function verified_plan_restore("))]
        self.assertIn("verified_plan_restore_retryable(row)", restore)
        self.assertIn("tx.state=='failed'", restore)
        self.assertIn("tx.verification?.rollbackReadBack=='fail'", restore)
        self.assertIn("verified-plan-transaction-not-restorable", restore)
        self.assertNotIn("row.status!='applied' && row.status!='failed'", restore)

    def test_history_rollback_projection_reconciles_owned_plan_without_fake_request(self):
        projection = CORE[CORE.index("function verified_plan_status_projection("):CORE.index("function verified_plan_status(msg)")]
        restore = CORE[CORE.index("function verified_plan_restore("):CORE.index("\nverified_plan_monitor_tick = function()", CORE.index("function verified_plan_restore("))]
        self.assertIn("verified_plan_transaction_already_restored(row)", projection)
        self.assertIn("transaction-rollback-verified", projection)
        self.assertIn("verified_plan_transaction_already_restored(row)", restore)
        self.assertIn("alreadyRestored", restore)
        self.assertIn("idempotent:true", restore)
        # Failed request replay remains ahead of the new-request reconciliation.
        self.assertLess(restore.index("verified-plan-restore-previously-failed-or-unverified"),
                        restore.index("verified_plan_transaction_already_restored(row)"))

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

    def test_verified_plan_requires_bound_repeated_evidence_group(self):
        create = CORE[CORE.index("function verified_plan_create("):CORE.index("function verified_plan_status_projection(")]
        apply_start = CORE.index("function verified_plan_apply(")
        apply = CORE[apply_start:CORE.index("function verified_plan_restore(", apply_start)]
        group = CORE[CORE.index("function verified_plan_evidence_group("):CORE.index("function verified_plan_create(")]
        for token in ("VERIFIED_PLAN_EVIDENCE_ATTEMPTS = 4", "VERIFIED_PLAN_EVIDENCE_WARMUP = 1",
                      "VERIFIED_PLAN_MAX_REWARD_CV = 0.50"):
            self.assertIn(token, CORE)
        for token in ("recent-consecutive-same-candidate",
                      "eachEvaluatedRewardAtLeastMinimum", "noSevereThroughputRegression",
                      "rewardStable", "rollbackReadBack", "corePayloadSha256"):
            self.assertIn(token, group)
        self.assertIn("repeated:repeated.evidence", create)
        begin = function_family("benchmark_start", CORE)
        self.assertIn("corePayloadSha256:ctx.corePayloadSha256", begin)
        self.assertIn("verified_plan_evidence_group(session,row.content.evidence.repeated?.sessionIds)", apply)
        self.assertIn("verified-plan-repeated-evidence-changed", apply)

    def test_autonomous_launch_enforces_budget_window_cooldown_and_traffic(self):
        start = CORE[CORE.index("function autonomy_start_benchmark("):CORE.index("function autonomy_inspect(")]
        budget = CORE[CORE.index("function autonomy_experiment_budget_snapshot("):CORE.index("function autonomy_start_benchmark(")]
        self.assertIn("autonomy_experiment_budget_status(path_id)", start)
        self.assertLess(start.index("benchmark_endpoint_capability(semantics,path_id)"),
                        start.index("autonomy_experiment_budget_status(path_id)"))
        self.assertLess(start.index("autonomy_experiment_budget_status(path_id)"), start.index("benchmark_start({phase:'begin'"))
        for token in ("autonomy_max_experiments_per_day", "autonomy-experiment-daily-budget-exhausted",
                      "autonomy-experiment-failure-cooldown", "outside-maintenance-window",
                      "autonomy-experiment-path-busy", "traffic-measurement-unavailable",
                      "path:local-endpoint", "updatedEpochMs"):
            self.assertIn(token, budget)
        inspect = CORE[CORE.index("function autonomy_inspect("):CORE.index("let now=monotonic_ms(), task_id=previous?.taskId;", CORE.index("function autonomy_inspect("))]
        self.assertLess(inspect.index("autonomy_experiment_budget_status(entry.pathId"), inspect.index("rill_observe('assisted')"))
        self.assertIn("budget_history=autonomy_experiment_budget_snapshot()", inspect)
        self.assertIn("autonomy_experiment_budget_status(entry.pathId,budget_snapshot,budget_history)", inspect)
        self.assertIn("waiting_budget", CORE)
        self.assertIn("waiting_low_traffic", CORE)
        self.assertIn("waiting_telemetry", CORE)
        # Manual benchmark RPC remains available under its existing grant and
        # global lock; it must not be routed through the autonomous budget.
        manual_start = CORE.index("function benchmark_start(msg")
        manual = CORE[manual_start:manual_start + 12000]
        self.assertNotIn("autonomy_experiment_budget_status", manual)

    def test_rill_noop_is_a_stable_reevaluable_task_not_an_endpoint_blocker(self):
        inspect = CORE[CORE.index("function autonomy_inspect("):CORE.index("function autonomy_task_response(")]
        self.assertIn("decision == 'pm.noop'", inspect)
        noop = inspect[inspect.index("decision == 'pm.noop'"):inspect.index("for (let entry in endpoint_candidates)", inspect.index("decision == 'pm.noop'"))]
        self.assertIn("status='no_op'", noop)
        self.assertIn("stage='analyze'", noop)
        self.assertIn("blockers=[]", noop)
        self.assertNotIn("rill_selected_noop", noop)


if __name__ == "__main__":
    unittest.main()
