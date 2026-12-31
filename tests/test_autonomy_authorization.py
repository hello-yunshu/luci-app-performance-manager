import json
import re
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from core_regions import function_family as _core_function_family


ROOT = Path(__file__).resolve().parents[1]
CORE = (ROOT / "package/performance-manager/files/usr/sbin/performance-manager.uc").read_text()
ACL = json.loads((ROOT / "package/luci-app-performance-manager/root/usr/share/rpcd/acl.d/luci-app-performance-manager.json").read_text())
OVERVIEW = (ROOT / "package/luci-app-performance-manager/htdocs/luci-static/resources/view/performance-manager/overview.js").read_text()
ACCESS = (ROOT / "package/luci-app-performance-manager/htdocs/luci-static/resources/view/performance-manager/access.js").read_text()


def function_body(name, source=CORE):
    start = source.index(f"function {name}(")
    next_function = source.find("\nfunction ", start + 1)
    return source[start:] if next_function < 0 else source[start:next_function]


def function_family(name, source=CORE):
    return _core_function_family(name, source)


class AutonomyAuthorizationTests(unittest.TestCase):
    def test_request_id_validation_is_linear_and_contract_equivalent(self):
        # The bounded regex below took ~75 ms per id on the target and was run
        # for up to 64 history rows on every status read.  Keep the same
        # alphabet/length contract but require the linear scanner.
        helper = function_body("request_id_valid")
        self.assertIn("length(value) < 16", helper)
        self.assertIn("length(value) > 128", helper)
        self.assertNotIn("match(", helper)
        record = function_body("authorization_record")
        self.assertIn("request_id_valid(request_id)", record)
        for name in ("authorization_grant", "authorization_change", "autonomy_task_control"):
            self.assertIn("request_id_valid(", function_body(name))

    def test_grant_and_task_ids_use_hash_string_without_integer_reformatting(self):
        grant = function_body("authorization_grant")
        self.assertIn("grant-${fnv1a32(`${boot_id()}|${granted}|${request_id}`)}-${revision}", grant)
        self.assertNotIn("sprintf('grant-%08x-%d', fnv1a32", grant)
        inspect = function_family("autonomy_inspect")
        self.assertIn("task-${fnv1a32(`${boot_id()}|${signature}|${now}`)}-${now}", inspect)
        self.assertNotIn("sprintf('task-%08x-%d',fnv1a32", inspect)
        # fnv1a32 already returns exactly eight lowercase hexadecimal chars.
        # ucode %x coerces that string to 0, and %08x previously produced the
        # constant 7fffffffffffffff instead of the intended stable identity.
        helper = function_body("fnv1a32")
        self.assertIn("return sprintf('%08x', h)", helper)

    def test_legacy_automation_flags_are_not_authorization(self):
        allows = function_body("authorization_allows")
        self.assertNotIn("conservative_auto", allows)
        self.assertNotIn("assisted_auto", allows)
        self.assertIn("row.status != 'active'", allows)
        self.assertIn("row.bootId != boot_id()", allows)
        self.assertIn("row.expiresMonotonicMs", allows)

    def test_smart_approval_cannot_grant_autonomous_policy_application(self):
        grant = function_body("authorization_grant")
        self.assertIn("smart-approval-cannot-grant-autonomous-policy-apply", grant)
        self.assertIn("autopilot-requires-explicit-scopes-actions-and-targets", grant)
        self.assertIn("unsupported-authorization-scope", grant)
        self.assertIn("invalid-authorization-duration", grant)
        self.assertIn("unsupported-authorization-action", grant)
        self.assertIn("invalid-authorization-target", grant)
        self.assertIn("authorization_request_seen(previous, request_id)", grant)
        self.assertIn("requestHistory: previous?.requestHistory ?? []", grant)

    def test_smart_approval_has_explicit_short_expiry_and_core_enforces_it(self):
        grant = function_body("authorization_grant")
        self.assertIn("mode == 'smart_approval' && duration > 1800", grant)
        self.assertIn("maxSeconds: 1800", grant)
        self.assertIn("scopes, [], [], 1800, expectedRevision", ACCESS)
        self.assertIn("Smart Approval starts controlled tests immediately and expires after 30 minutes.", ACCESS)
        self.assertIn("request = pm.authorizationGrant('smart_autopilot', selectedScopes, actionIds, selected, 2592000", ACCESS)

    def test_overview_autopilot_candidates_are_exact_core_allowlist_pairs_and_fail_closed(self):
        target_helper = function_body("authorization_target_allowed")
        for action, target in [
            ("network.backlog", "sysctl:net.core.netdev_max_backlog"),
            ("network.budget", "sysctl:net.core.netdev_budget"),
            ("network.buffers", "sysctl:net.core.rmem_max"),
            ("network.busy_poll", "sysctl:net.core.busy_poll"),
            ("tcp.cc", "sysctl:net.ipv4.tcp_congestion_control"),
            ("service.irqbalance", "service:irqbalance"),
            ("cpu.governor", "cpu:governor"),
            ("fastpath.software_flow_offload", "uci:firewall.@defaults[0].flow_offloading"),
            ("fastpath.hardware_flow_offload", "uci:firewall.@defaults[0].flow_offloading_hw"),
        ]:
            self.assertIn(f"'{action}'", ACCESS)
            self.assertIn(f"'{target}'", ACCESS)
            self.assertIn(f"if (action_id=='{action}') return target_ref=='{target}'", target_helper)
        self.assertIn("actionId == 'netdev.tx_queue_len' || actionId == 'nic.coalescing'", ACCESS)
        self.assertIn("return /^nic:(pci|vmbus|device):", ACCESS)
        self.assertIn("if (!selected.length || !actionIds.length)", ACCESS)
        self.assertIn("input.getAttribute('data-semantics') == 'forwarding'", ACCESS)
        self.assertIn("selectedScopes.push('active_network_tests')", ACCESS)
        self.assertIn("data[3]", ACCESS)

    def test_failsafe_cannot_be_disabled_for_new_mutations_but_recovery_stays_open(self):
        guard = function_body("system_guard")
        self.assertIn("if (!bool_cfg('main.failsafe', true)) push(reasons, 'failsafe-required')", guard)
        self.assertIn("let guard = system_guard();", function_body("apply_ring"))
        self.assertIn("let guard=system_guard();", function_body("benchmark_start"))
        self.assertIn("let guard=system_guard();", function_body("verified_plan_apply"))
        dependency = function_body("dependency_prepare")
        self.assertIn("if (!bool_cfg('main.failsafe', true))", dependency)
        self.assertIn("'failsafe-required'", dependency)
        self.assertNotIn("system_guard()", function_body("rollback_transaction"))
        self.assertNotIn("system_guard()", function_body("verified_plan_restore"))
        settings = (ROOT / "package/luci-app-performance-manager/htdocs/luci-static/resources/view/performance-manager/settings.js").read_text()
        self.assertIn("Required for new changes", settings)

    def test_legacy_auto_ticks_require_explicit_autopilot_grant(self):
        assisted = function_body("assisted_auto_tick")
        self.assertIn("authorization_allows('policy_auto_apply', 'smart_autopilot')", assisted)
        self.assertIn("superseded-by-autonomy-controller", assisted)
        self.assertNotIn("candidate_actions()", assisted)
        conservative = function_body("conservative_auto_tick")
        self.assertIn("authorization_allows('policy_auto_apply', 'smart_autopilot')", conservative)
        self.assertLess(conservative.index("authorization_allows("), conservative.index("candidate_actions()"))
        self.assertIn("action.id, action.applyTarget", conservative)

    def test_authorization_rpc_methods_are_acl_bound(self):
        methods = ACL["luci-app-performance-manager"]
        self.assertIn("authorization_status", methods["read"]["ubus"]["performance-manager"])
        for method in ("authorization_grant", "authorization_change"):
            self.assertIn(method, methods["write"]["ubus"]["performance-manager"])
            self.assertIn(f"\t{method}:", CORE)
        self.assertIn("scopes: [], actionIds: [], targetRefs: []", CORE)

    def test_dependency_preparation_is_bounded_authorized_and_read_back_verified(self):
        prepare = function_body("dependency_prepare")
        poll = CORE[CORE.index("function dependency_poll_operations()"):CORE.index("let dependency_recovery_done_boot")]
        inspect = function_family("autonomy_inspect")
        self.assertIn("DEPENDENCY_PREPARATION_ALLOWLIST", prepare)
        self.assertIn("dependency-package-not-preauthorized-or-not-automatic", prepare)
        self.assertIn("authorization_allows('dependency_install')", prepare)
        self.assertIn("dependency-install-authorization-required", prepare)
        self.assertIn("request_id_valid(request_id)", prepare)
        self.assertIn("prior.status=='running'", prepare)
        self.assertIn("prior.status!='deferred'", prepare)
        self.assertIn("fs.unlink(dependency_operation_path(request_id))", prepare)
        self.assertIn("idempotent:true", prepare)
        self.assertIn("'--no-interactive'", prepare)
        self.assertNotIn("--allow-untrusted", prepare)
        self.assertNotIn("--force-overwrite", prepare)
        self.assertNotIn("--force-depends", prepare)
        self.assertNotIn("--no-scripts", prepare)
        self.assertIn("'timeout','-k','5','240'", prepare + function_body("dependency_begin_install"))
        self.assertIn("let lock_domain='benchmark:global'", prepare)
        self.assertIn("acquire_benchmark_lock(lock_domain", prepare)
        self.assertIn("release_benchmark_lock('benchmark:global'", CORE)
        self.assertIn("dependency-worker-spawn-failed", CORE[CORE.index("function dependency_spawn_phase"):CORE.index("function dependency_finish_operation")])
        self.assertIn("let ok=rc==0 && !length(row.missing)", poll)
        self.assertIn("package_ok=package_installed(name), command_ok=command_exists(command)", poll)
        self.assertIn("if (!package_ok || !command_ok) push(row.missing,name)", poll)
        self.assertIn("package-manager-exit-nonzero", poll)
        self.assertIn("dependency-read-back-incomplete", poll)
        self.assertIn("package-operation-interrupted-by-boot", CORE)
        self.assertIn("package-worker-exit-without-completion", CORE)
        self.assertIn("kill -0", CORE)
        self.assertIn("preparing_environment", inspect)
        self.assertIn("dependency_preparation_running", inspect)
        self.assertIn("autonomy_authorization_hook('dependencies-changed')", CORE)
        acl = ACL["luci-app-performance-manager"]
        self.assertIn("dependency_status", acl["read"]["ubus"]["performance-manager"])
        self.assertIn("dependency_prepare", acl["write"]["ubus"]["performance-manager"])

    def test_dependency_preflight_is_async_trusted_safe_and_phase_gated(self):
        def body(name):
            try:
                import re
                return re.sub(r"\s+", " ", function_body(name))
            except ValueError:
                return ""

        prepare = body("dependency_prepare")
        poll = body("dependency_poll_operations")
        checks = body("dependency_preflight_checks")
        disk = body("dependency_disk_check")
        trust = body("dependency_trust_check")
        plan = body("dependency_preflight_plan_safe")
        begin_install = body("dependency_begin_install")
        finish = body("dependency_finish_operation")

        self.assertIn("DEPENDENCY_MIN_FREE_KIB=16384", CORE)
        self.assertIn("[ 'df', '-Pk', '/' ]", disk)
        self.assertNotIn("df -i", disk)
        self.assertIn("availableKiB", disk)
        self.assertIn("available < DEPENDENCY_MIN_FREE_KIB", disk)
        self.assertIn("dependency-insufficient-disk-space", disk)

        self.assertIn("check_signature", trust)
        self.assertIn("/^option\\s+check_signature\\b/", trust)
        self.assertIn("/etc/opkg/keys", trust)
        self.assertIn("/etc/apk/repositories", trust)
        self.assertIn("/etc/apk/repositories.d/*.list", trust)
        self.assertIn("/etc/apk/keys", trust)
        self.assertIn("dependency-feed-trust-unavailable", trust)
        self.assertIn("!match(trimstr(line),/^#/)", trust)
        self.assertNotIn("https", trust)

        self.assertIn("[ 'timeout','-k','5','120','apk','add','--simulate','--no-interactive' ]", prepare)
        self.assertIn("[ 'timeout','-k','5','120','opkg','--noaction','install' ]", prepare)
        self.assertIn("dependency-preflight-failed", plan)
        self.assertIn("dependency-unsafe-package-plan", plan)
        for pattern in ("Removing", "Purging", "Upgrading", "Downgrading", "Replacing"):
            self.assertIn(pattern, plan)
        self.assertIn("unable to select packages", plan)
        self.assertIn("no such package", plan)
        self.assertIn("uninstallable", plan)
        self.assertIn("conflict", plan)
        self.assertIn("unable to lock database", plan)
        self.assertIn("could not lock", plan)

        self.assertIn("row.phase='preflight'", prepare)
        self.assertIn("row.preflightExitCode", CORE)
        self.assertIn("row.preflightOutput", CORE)
        self.assertIn("row.preflightChecks", CORE)
        self.assertIn("phase=='preflight'", poll)
        self.assertIn("dependency_begin_install(path,row)", poll)
        self.assertIn("dependency_spawn_phase(path,row,argv,'install')", begin_install)
        self.assertIn("authorization_allows('dependency_install')", begin_install)
        self.assertIn("dependency_disk_check()", begin_install)
        self.assertLess(begin_install.index("authorization_allows('dependency_install')"),
                        begin_install.index("dependency_spawn_phase("))
        self.assertLess(begin_install.index("dependency_disk_check()"),
                        begin_install.index("dependency_spawn_phase("))
        self.assertIn("dependency_operation_save(row)", finish)
        self.assertIn("row.status!='running'", finish)
        self.assertIn("release_benchmark_lock('benchmark:global'", finish)
        self.assertIn("history('dependency.prepare'", finish)
        self.assertEqual(finish.count("history('dependency.prepare'"), 1)
        self.assertGreaterEqual(CORE.count("dependency_finish_operation(path,row"), 4)
        self.assertIn("dependency_finish_operation(path,row,'failed'", poll)
        self.assertIn("dependency_finish_operation(path,row,status,ok,error)", poll)
        self.assertNotIn("--allow-untrusted", prepare + begin_install)
        self.assertNotIn("--force-overwrite", prepare + begin_install)
        self.assertNotIn("--force-depends", prepare + begin_install)
        self.assertNotIn("--no-scripts", prepare + begin_install)
        self.assertNotIn("ip-full", CORE[CORE.index("const DEPENDENCY_PREPARATION_ALLOWLIST"):
                                          CORE.index("const DEPENDENCY_OPERATION_RETENTION")])

    def test_overview_dependency_consent_is_separate_and_off_by_default(self):
        self.assertIn("name': 'pm-auth-dependency-install'", ACCESS)
        self.assertIn("selectedDependencyScopes()", ACCESS)
        self.assertIn("indexOf('dependency_install') >= 0", OVERVIEW)
        self.assertIn("'disabled': !canPrepare", OVERVIEW)
        self.assertIn("pm.dependencyPrepare([], requestId)", OVERVIEW)
        # Background task changes must not require a manual browser reload.
        self.assertIn("pm.autonomyTask()", OVERVIEW)
        self.assertIn("next.revision !== latestTask.revision", OVERVIEW)
        self.assertIn("taskCard.replaceWith(replacement)", OVERVIEW)
        self.assertIn("document.hidden", OVERVIEW)
        self.assertIn("nextAuth.revision !== authorization.revision", OVERVIEW)

    def test_controlled_experiments_recheck_grant_before_candidate_mutation(self):
        benchmark = function_family("benchmark_start")
        self.assertIn("temporary-experiment-authorization-required", benchmark)
        self.assertIn("authorization-changed-before-candidate", benchmark)
        self.assertIn("active_network_tests", function_body("authorization_allows_benchmark"))
        self.assertIn("auth.revision!=session?.authorization?.revision", function_body("authorization_allows_benchmark"))
        self.assertLess(benchmark.index("authorization-changed-before-candidate"),
                        benchmark.index("benchmark_apply_candidate(session.actionId"))

    def test_pause_revoke_or_replacement_cancels_and_restores_pending_experiments(self):
        grant = function_body("authorization_grant")
        change = function_body("authorization_change")
        abort = function_body("authorization_abort_uncommitted")
        self.assertIn("authorization_abort_hook(previous.grantId, 'authorization-replaced')", grant)
        self.assertIn("authorization_abort_hook(row.grantId", change)
        self.assertIn("rollback_transaction(session.transactionId, reason)", abort)
        self.assertIn("session.state = rollback.ok ? 'cancelled' : 'intervention_required'", abort)
        self.assertIn("authorization_abort_hook = authorization_abort_uncommitted", CORE)

    def test_default_install_uses_smart_approval_without_auto_grant(self):
        config = (ROOT / "package/performance-manager/files/etc/config/performance-manager").read_text()
        self.assertIn("option automation 'smart_approval'", config)
        self.assertIn("option conservative_auto '0'", config)
        self.assertIn("option assisted_auto '0'", config)
        self.assertIn("explicit-grant-required", function_body("authorization_status"))

    def test_direct_safe_candidate_does_not_wait_for_a_benchmark_endpoint(self):
        inspect = function_family("autonomy_inspect")
        self.assertIn("candidate.requiresBenchmark === true", inspect)
        self.assertIn("verified_policy_plan_not_ready", inspect)
        self.assertIn("needs_active_network && !authorization_allows('active_network_tests')", inspect)
        self.assertIn("trusted_test_endpoint_required", inspect)

    def test_active_network_permission_requires_a_runnable_forwarding_endpoint(self):
        # A single-NIC host enumerates forwarding candidates even though only
        # its local loopback endpoint can run. Demanding active_network_tests
        # for those candidates left the task in a permission wait it could
        # never satisfy and hid the ready local experiment.
        inspect = function_family("autonomy_inspect")
        gate = inspect[inspect.index("let needs_active_network = false"):
                       inspect.index("if (!length(experimental))")]
        self.assertIn("benchmark_semantics(candidate.id) != 'forwarding'", gate)
        self.assertIn("autonomy_evaluation_path(candidate,'path:lan-to-wan')", gate)
        self.assertIn("benchmark_endpoint_capability('forwarding',forwarding_path)?.ok === true", gate)
        self.assertLess(inspect.index("benchmark_endpoint_capability('forwarding',forwarding_path)"),
                        inspect.index("needs_active_network && !authorization_allows('active_network_tests')"))
        # Gating must not weaken side-effect safety: Core still refuses every
        # forwarding session without the explicit scope.
        self.assertIn("session?.evaluationSemantics!='forwarding' || authorization_allows('active_network_tests'",
                      function_body("authorization_allows_benchmark"))

    def test_rill_advisory_set_is_scoped_to_the_active_autopilot_grant(self):
        # An Autopilot grant names one exact action/target pair. Ranking
        # anything outside it produced a decision the controller rejects as
        # `rill_recommendation_not_compatible`, so no session ever started.
        available = function_body("rill_available_actions")
        self.assertIn("authorization_record()", available)
        self.assertIn("row?.status == 'active'", available)
        self.assertIn("row.mode == 'smart_autopilot'", available)
        self.assertIn("index(autopilot_grant.actionIds ?? [], candidate.id) < 0", available)
        self.assertIn("plan.targetRef?.stableId ?? plan.resource", available)
        self.assertIn("index(autopilot_grant.targetRefs ?? [], grant_target) < 0", available)
        self.assertLess(available.index("autopilot_grant = row"),
                        available.index("benchmark_action_contract(b.id, path_id, plan)"))
        self.assertIn("benchmark_endpoint_capability(b.evaluationSemantics, path_id)", available)

    def test_autonomy_plans_service_scope_benchmarks_without_a_physical_nic_target(self):
        inspect = function_family("autonomy_inspect")
        self.assertIn("analysis.recommendations?.benchmarkActions", inspect)
        self.assertIn("candidate.requiresExplicitEndpoints === true", inspect)
        self.assertIn("length(candidate.providers ?? []) > 0", inspect)
        self.assertIn("!length(targets) && !length(benchmark_candidates)", inspect)
        self.assertIn("candidateCount:length(candidates)+length(benchmark_candidates)", inspect)
        self.assertIn("analysis_report(false)", inspect)
        self.assertIn("rill_observe('assisted')", inspect)
        noop = inspect[inspect.index("decision == 'pm.noop'"):inspect.index("for (let entry in endpoint_candidates)", inspect.index("decision == 'pm.noop'"))]
        self.assertIn("status='no_op'", noop)
        self.assertIn("blockers=[]", noop)
        self.assertNotIn("rill_selected_noop", noop)
        self.assertIn("rill_recommendation_not_compatible", inspect)
        self.assertIn("launch_decision_id=observed.decisionId", inspect)
        self.assertLess(inspect.index("if (!length(endpoint_candidates))"), inspect.index("rill_observe('assisted')"))
        self.assertIn("function benchmark_endpoint_capability(semantics, path_id)", CORE)

    def test_autonomy_evaluation_paths_are_type_checked_before_path_selection(self):
        helper = function_body("autonomy_evaluation_path")
        start = function_body("autonomy_start_benchmark")
        self.assertIn("type(paths) != 'array'", helper)
        self.assertIn("type(item) == 'string'", helper)
        self.assertIn("type(item) == 'object'", helper)
        self.assertIn("type(item.id) == 'string'", helper)
        self.assertIn("type(item.pathId) == 'string'", helper)
        self.assertIn("autonomy_evaluation_path(candidate, wanted)", start)
        self.assertNotIn("item.id ?? item.pathId", start)

    def test_launch_and_recovery_persist_binding_before_active_session_reconcile(self):
        start = function_body("autonomy_start_benchmark")
        launch = start[start.index("task.benchmarkSessionId=started.session.sessionId"):
                       start.index("if (semantics=='local')", start.index("task.benchmarkSessionId=started.session.sessionId"))]
        self.assertLess(launch.index("autonomy_task_save(task)"),
                        launch.index("autonomy_reconcile_benchmark_task(started.session.sessionId)"))
        self.assertIn("if (!autonomy_task_save(task)) return {ok:false,error:'autonomy-task-persist-failed'}", launch)
        self.assertIn("if (!reconciliation?.ok) return reconciliation", launch)
        recovery = start[start.index("Recover the session if the process stopped"):
                         start.index("let started=benchmark_start", start.index("Recover the session if the process stopped"))]
        self.assertLess(recovery.index("autonomy_task_save(task)"),
                        recovery.index("autonomy_reconcile_benchmark_task(prior.sessionId)"))
        self.assertIn("if (!recovered?.ok) return recovered", recovery)

    def test_retry_recovery_scan_never_rebinds_terminal_sessions(self):
        # An orphaned benchmark that already ended (for example with
        # `core-restart-orphaned-benchmark`) must not be re-adopted by the
        # recovery scan. Doing so made every user retry return the old failed
        # session and blocked a new run until the file was manually archived.
        self.assertIn("const BENCHMARK_TERMINAL_STATES = [ 'completed', 'cancelled', 'stopped', 'failed' ];", CORE)
        start = function_body("autonomy_start_benchmark")
        scan_start = start.index("Recover the session if the process stopped")
        scan_end = start.index("let started=benchmark_start", scan_start)
        scan = start[scan_start:scan_end]
        self.assertIn("prior?.autonomyTaskId == task.taskId", scan)
        self.assertIn("prior.executionSource == 'autonomy'", scan)
        self.assertIn("index(BENCHMARK_TERMINAL_STATES, prior.state) < 0", scan)
        # The forced user-retry branch uses the same terminal-state definition.
        inspect = function_family("autonomy_inspect")
        self.assertIn("index(BENCHMARK_TERMINAL_STATES,linked.state)>=0", inspect)
        self.assertNotIn("index(['completed','cancelled','stopped','failed'],linked.state)", inspect)

    def test_autonomy_worker_rechecks_waiting_tasks_without_rewriting_unchanged_state(self):
        inspect = function_family("autonomy_inspect")
        self.assertNotIn("previous.status != 'queued' && previous.status != 'analyzing'", inspect)
        self.assertIn("newly available tools, targets, routes, or endpoints", inspect)
        self.assertIn("sha256_json(previous.blockers ?? []) == sha256_json(row.blockers)", inspect)
        self.assertIn("sha256_json(previous.discovery ?? {}) == sha256_json(row.discovery)", inspect)
        self.assertIn("previous.status == row.status && previous.stage == row.stage", inspect)
        self.assertIn("previous.status == 'intervention_required'", inspect)

    def test_core_task_owns_controlled_benchmark_and_reconciles_persisted_stage(self):
        start = function_family("benchmark_start")
        begin = start[start.index("let execution_source="):start.index("let lock=acquire_benchmark_lock")]
        self.assertIn("execution_source == 'autonomy'", begin)
        self.assertIn("invalid-autonomy-benchmark-owner", begin)
        self.assertIn("rill_binding_context_check(msg.decisionId, candidate_id, current_context, cur_goal)", begin)
        self.assertIn("rill_binding_reserve(msg.decisionId,candidate_id,'benchmark','benchmark',id)", begin)
        self.assertIn("trusted-benchmark-endpoint-required", begin)
        self.assertIn("autonomyTaskId:execution_source == 'autonomy' ? autonomy_task.taskId : null", start)
        self.assertIn("userInitiated:execution_source != 'autonomy'", start)
        reconcile = function_family("autonomy_reconcile_benchmark_task")
        self.assertIn("session.state == 'awaiting_control'", reconcile)
        self.assertIn("session.state == 'candidate_applied'", reconcile)
        self.assertIn("session.state == 'completed'", reconcile)
        self.assertIn("session.authorization?.revision != task.authorizationRevision", reconcile)
        rpc = CORE[CORE.index("benchmark_start: { args:"):CORE.index("benchmark_status:", CORE.index("benchmark_start: { args:"))]
        self.assertIn("benchmark_start(args)", rpc)
        self.assertNotIn("benchmark_start(args,", rpc)  # RPC callers cannot forge Core ownership.
        self.assertIn("autonomy_reconcile_benchmark_task(args.sessionId)", rpc)

    def test_positive_evidence_creates_a_plan_and_autopilot_applies_only_with_a_matching_grant(self):
        reconcile = function_family("autonomy_reconcile_benchmark_task")
        self.assertIn("session.result?.validated === true", reconcile)
        self.assertIn("verified_plan_create({sessionId:session.sessionId})", reconcile)
        self.assertIn("task.status='plan_ready'", reconcile)
        self.assertIn("autonomy_execute_autopilot_plan(created.plan)", reconcile)
        self.assertIn("verified_plan_autopilot_authorized(plan.content,authorization_status())", function_body("autonomy_execute_autopilot_plan"))
        self.assertIn("verified_plan_change({planId:plan.planId,contentDigest:plan.contentDigest", function_body("autonomy_execute_autopilot_plan"))
        self.assertIn("verified_plan_apply({planId:plan.planId,contentDigest:plan.contentDigest", function_body("autonomy_execute_autopilot_plan"))
        self.assertIn("authorization-changed-after-approval", function_body("autonomy_execute_autopilot_plan"))
        self.assertIn("authorization-changed-after-approval", function_body("verified_plan_apply"))
        self.assertIn(".autopilot-approve", function_body("autonomy_execute_autopilot_plan"))
        self.assertIn(".autopilot-apply", function_body("autonomy_execute_autopilot_plan"))
        self.assertIn("policy_auto_apply","".join(function_body("verified_plan_autopilot_authorized")))
        self.assertIn("benchmark_evidence_not_positive", reconcile)
        self.assertNotIn("apply_action(", reconcile)
        self.assertIn("verified_plan_create({sessionId:session.sessionId})", function_family("autonomy_reconcile_benchmark_task"))

    def test_autopilot_experiment_authorization_is_bound_at_start_and_every_endpoint_callback(self):
        helper = function_body("authorization_allows_benchmark")
        self.assertIn("temporary_experiments","".join(helper))
        self.assertIn("policy_auto_apply","".join(function_body("verified_plan_autopilot_authorized")))
        self.assertIn("active_network_tests", helper)
        for name in ("benchmark_endpoint_pair_claim", "benchmark_endpoint_pair_submit", "benchmark_endpoint_claim", "benchmark_endpoint_submit"):
            self.assertIn("authorization_allows_benchmark(auth,session)", function_body(name))
        start = function_family("benchmark_start")
        self.assertIn("authorization_allows_benchmark(grant,authorization_probe)", start)
        self.assertIn("authorizationTargetRef:authorization_target", start)

    def test_autopilot_grant_schema_uses_canonical_benchmark_actions_and_targets(self):
        runtime_schema = json.loads((ROOT / "package/performance-manager/files/usr/share/performance-manager/schemas/authorization.schema.json").read_text())
        source_schema = json.loads((ROOT / "contracts/authorization.schema.json").read_text())
        for schema in (runtime_schema, source_schema):
            actions = schema["properties"]["actionIds"]["items"]["enum"]
            self.assertIn("network.buffers", actions)
            self.assertIn("nic.ring.floor", actions)
            self.assertNotIn("arbitrary.provider.action", actions)
        grant = function_body("authorization_grant")
        self.assertIn("authorization_action_allowed(action_id)", grant)
        self.assertIn("authorization_target_allowed(action_id,target_ref)", grant)
        self.assertIn("authorization_target_allowed(action_id,target_ref)", function_body("authorization_allows"))

    def test_live_verified_plan_link_survives_periodic_discovery(self):
        inspect = function_family("autonomy_inspect")
        plan_link = function_body("autonomy_reconcile_plan_link")
        self.assertIn("autonomy_reconcile_plan_link(previous,force && reason=='user-retry')", inspect)
        self.assertIn("if (plan_link.linked) return plan_link.task", inspect)
        for status in ("awaiting_approval", "approved", "applied", "restoring"):
            self.assertIn(status, plan_link)
        self.assertIn("plan_status=='approved'?'apply':'monitor'", plan_link)
        self.assertIn("stage=plan_status=='awaiting_approval'?'plan_ready'", plan_link)
        self.assertIn("autonomy_task_plan_history(task,task.verifiedPlanId)", plan_link)
        self.assertIn("force_retry", plan_link)

    def test_task_pause_cancel_stop_linked_benchmark_and_revoke_reconciles(self):
        control = function_body("autonomy_task_control")
        abort = function_body("authorization_abort_uncommitted")
        self.assertIn("benchmark_stop(linked.sessionId)", control)
        self.assertIn("autonomy_benchmark_stop_failed", control)
        self.assertIn("task.status='intervention_required'", control)
        self.assertIn("autonomy_session_sync_hook(session.sessionId)", abort)
        self.assertIn("autonomy_session_sync_hook=autonomy_reconcile_benchmark_task", CORE)
        self.assertIn("rollback_transaction(session.transactionId, reason)", abort)

    def test_active_autonomous_experiment_guard_keeps_window_and_temporary_grant_semantics(self):
        guard = function_body("autonomy_active_experiment_guard_tick")
        self.assertIn("task?.benchmarkSessionId", guard)
        self.assertIn("if (maintenance_window_allows_autonomous_experiment()) return", guard)
        self.assertIn("session.executionSource != 'autonomy'", guard)
        self.assertIn("benchmark_stop(session.sessionId)", guard)
        self.assertIn("pendingStopOperation='defer'", guard)
        self.assertIn("task.status='intervention_required'", guard)
        self.assertIn("autonomy-experiment-outside-maintenance-window", guard)
        finalize = function_body("autonomy_task_finalize_pending_endpoint_stop")
        self.assertIn("['pause','cancel','defer']", finalize)
        self.assertIn("operation=='defer'?'waiting_low_traffic'", finalize)
        reconcile = function_family("autonomy_reconcile_benchmark_task")
        self.assertIn("task.benchmarkSessionId != session.sessionId", reconcile)
        self.assertIn("index(BENCHMARK_TERMINAL_STATES,session.state)>=0", reconcile)
        self.assertIn("detached:true", reconcile)
        self.assertIn("schedule_autonomy_experiment_guard();", CORE)

    def test_explicit_smart_approval_starts_outside_maintenance_window_only_for_temporary_experiments(self):
        helper = function_body("explicit_temporary_experiment_active")
        self.assertIn("authorization_allows('temporary_experiments', 'smart_approval')", helper)
        window = function_body("maintenance_window_allows_autonomous_experiment")
        self.assertIn("in_maintenance_window() || explicit_temporary_experiment_active()", window)
        budget = function_body("autonomy_experiment_budget_status")
        self.assertIn("if (!maintenance_window_allows_autonomous_experiment())", budget)
        self.assertLess(budget.index("maintenance_window_allows_autonomous_experiment()"),
                        budget.index("autonomy-experiment-path-busy"))
        autopilot = function_body("conservative_auto_tick")
        self.assertIn("in_maintenance_window()", autopilot)
        positive = function_body("autonomy_reconcile_benchmark_task_positive_evidence")
        self.assertIn("explicit_temporary_experiment_active()", positive)
        self.assertIn("autonomy_deferred_schedule_hook(30000)", positive)

    def test_task_contract_persists_session_and_plan_bindings(self):
        schema = json.loads((ROOT / "contracts/autonomy-task.schema.json").read_text())
        self.assertIn("plan_ready", schema["properties"]["status"]["enum"])
        for field in ("benchmarkSessionId", "benchmarkTransactionId", "benchmarkSessionHistory",
                      "candidateActionId", "candidatePathId", "verifiedPlanId", "planContentDigest",
                      "pendingStopOperation", "pendingStopRequestId", "pendingStopReason"):
            self.assertIn(field, schema["properties"])
        self.assertIn("detail", schema["properties"]["blockers"]["items"]["properties"])
        session_schema = json.loads((ROOT / "contracts/benchmark-session.schema.json").read_text())
        self.assertIn("autonomy", session_schema["properties"]["executionSource"]["enum"])
        self.assertIn("autonomyTaskId", session_schema["properties"])
        for field in ("verifiedPlanStatus", "verifiedPlanRevision", "verifiedPlanHistory"):
            self.assertIn(field, schema["properties"])

    def test_no_op_tasks_are_rechecked_and_keep_identity_when_conditions_change(self):
        inspect = function_family("autonomy_inspect")
        terminal = CORE[CORE.index("const AUTONOMY_TERMINAL_STATES"):CORE.index("function autonomy_task_path")]
        self.assertIn("const AUTONOMY_TERMINAL_STATES = [ 'completed', 'cancelled' ]", terminal)
        self.assertNotIn("'no_op'", terminal)
        self.assertIn("index(AUTONOMY_TERMINAL_STATES, previous.status) >= 0", inspect)
        self.assertIn("previous.status == row.status && previous.stage == row.stage", inspect)

    def test_startup_rechecks_stale_required_component_blocker_with_bounded_retry(self):
        recheck = function_body("autonomy_startup_readiness_recheck")
        retry = function_body("schedule_autonomy_startup_readiness_retry")
        schedule = function_body("schedule_autonomy_worker")
        self.assertIn("if (!task) return {ok:true,skipped:true,pending:true}", recheck)
        self.assertIn("task.status!='blocked'", recheck)
        self.assertIn("blocker?.code=='required_components_missing'", recheck)
        self.assertIn("installed_fields_invalidate()", recheck)
        self.assertIn("autonomy_inspect('startup-readiness-recheck',false)", recheck)
        self.assertIn("inspected.pending=!!updated && updated.status=='blocked' && still_blocked", recheck)
        self.assertRegex(CORE, r"AUTONOMY_STARTUP_READINESS_MAX_ATTEMPTS\s*=\s*10")
        self.assertRegex(CORE, r"AUTONOMY_STARTUP_READINESS_INTERVAL_MS\s*=\s*12000")
        self.assertIn("autonomy_startup_readiness_attempts>=AUTONOMY_STARTUP_READINESS_MAX_ATTEMPTS", retry)
        self.assertIn("autonomy_startup_readiness_attempts++", retry)
        self.assertIn("result?.pending || result?.ok==false", retry)
        self.assertIn("schedule_autonomy_startup_readiness_retry(AUTONOMY_STARTUP_READINESS_INTERVAL_MS)", retry)
        self.assertIn("schedule_autonomy_startup_readiness_retry(AUTONOMY_STARTUP_READINESS_INTERVAL_MS)", schedule)
        self.assertNotIn("this.set", retry)

    def test_transient_rill_observe_failure_schedules_bounded_deferred_retry(self):
        inspect = function_family("autonomy_inspect")
        retry = function_body("schedule_autonomy_deferred_retry")
        self.assertIn("let deferred_retry_ms=null", inspect)
        self.assertIn("observed?.state=='throttled'", inspect)
        self.assertIn("max(30000,int(observed.retryAfterMs ?? 30000))", inspect)
        self.assertIn("autonomy_deferred_schedule_hook(deferred_retry_ms)", inspect)
        self.assertIn("autonomy_deferred_attempts=0", inspect)
        self.assertRegex(CORE, r"AUTONOMY_DEFERRED_MAX_ATTEMPTS\s*=\s*10")
        self.assertIn("autonomy_deferred_attempts>=AUTONOMY_DEFERRED_MAX_ATTEMPTS", retry)
        self.assertIn("autonomy_deferred_attempts++", retry)
        self.assertIn("autonomy_worker_tick('deferred-rill-retry')", retry)
        self.assertIn("autonomy_deferred_schedule_hook=schedule_autonomy_deferred_retry", CORE)
        self.assertNotIn("this.set", retry)

    def test_optional_tools_do_not_globally_block_unrelated_autonomy_work(self):
        inspect = function_family("autonomy_inspect")
        self.assertNotIn("!analysis.profile?.healthy", inspect)
        self.assertIn("missingRequiredPackages", inspect)
        self.assertIn("missingCapabilities", inspect)
        self.assertIn("missingCommands", inspect)
        self.assertIn("conditional_components_missing", inspect)
        self.assertIn("recommended_tools_missing", inspect)
        schema = json.loads((ROOT / "contracts/autonomy-task.schema.json").read_text())
        blocker = schema["properties"]["blockers"]["items"]["properties"]
        for field in ("packages", "commands", "capabilities"):
            self.assertIn(field, blocker)

    def test_verified_plan_is_content_bound_and_only_promotes_restored_positive_evidence(self):
        create = function_body("verified_plan_create")
        change = function_body("verified_plan_change")
        env = function_body("verified_plan_environment_ok")
        self.assertIn("session.result?.validated !== true", create)
        group = function_family("verified_plan_evidence_group")
        self.assertIn("VERIFIED_PLAN_MIN_REWARD", group)
        self.assertIn("throughputImprovement", group)
        self.assertIn("l1>l0*1.10", group)
        self.assertIn("verified_plan_evidence_group(session)", create)
        self.assertIn("tx.state != 'rolled_back'", create)
        self.assertIn("rollbackReadBack != 'pass'", create)
        self.assertIn("provider:provider", create)
        # Reconcile re-entry after an Autopilot apply must return the existing
        # plan before comparing the (now candidate) live provider value.
        self.assertIn("idempotent:true", create)
        self.assertLess(create.index("benchmarkSessionId == sid"),
                        create.index("verified_plan_environment_ok"))
        self.assertIn("'restored'", create)
        reconcile = function_family("autonomy_reconcile_benchmark_task")
        self.assertIn("created.plan?.status == 'restored'", reconcile)
        self.assertIn("task.status='completed'", reconcile)
        self.assertIn("sha256_json(value)", CORE)
        self.assertIn("verified_plan_read(id)", change)
        self.assertIn("verified-plan-content-digest-mismatch", change)
        self.assertIn("authorization-changed-since-evidence", change)
        self.assertIn("plan-provider-state-drift", env)
        self.assertIn("plan-environment-drift", env)

    def test_loaded_latency_caliber_gates_are_fail_closed_and_exact(self):
        ingest = function_body("companion_evidence_valid")
        self.assertIn("if (method.latencyProbe != 'icmp-echo-during-iperf')", ingest)
        self.assertIn("method.requestedLatencySamples != 50 || method.latencyIntervalMs != 200", ingest)
        group = function_family("verified_plan_evidence_group")
        self.assertIn("cm.latencyProbe=='icmp-echo-during-iperf' && nm.latencyProbe=='icmp-echo-during-iperf'", group)
        self.assertIn("cm.requestedLatencySamples==50 && nm.requestedLatencySamples==50", group)
        self.assertIn("cm.latencyIntervalMs==200 && nm.latencyIntervalMs==200", group)
        self.assertNotIn("(m.requestedLatencySamples) ?? (m.latencySamples)", CORE)
        self.assertNotIn("method.requestedLatencySamples ?? method.latencySamples", CORE)
        ingest_fragment = (ROOT / "tests/benchmark_ingest_runtime.uc.frag").read_text()
        for label in (
            "missing latency probe",
            "unknown latency probe",
            "exactly 50 requested latency samples",
            "exactly a 200 ms latency interval",
            "missing requestedLatencySamples instead of falling back",
        ):
            self.assertIn(label, ingest_fragment)
        plan_fragment = (ROOT / "tests/verified_plan_evidence_runtime.uc.frag").read_text()
        for label in (
            "exactly 50 requested latency samples on both legs",
            "exactly a 200 ms latency interval on both legs",
            "rejects a missing latency probe",
            "rejects missing requestedLatencySamples instead of falling back",
        ):
            self.assertIn(label, plan_fragment)

    def test_verified_plan_rpc_acl_separates_read_from_mutation(self):
        methods = ACL["luci-app-performance-manager"]
        self.assertIn("verified_plan_status", methods["read"]["ubus"]["performance-manager"])
        for method in ("verified_plan_create", "verified_plan_approve", "verified_plan_reject", "verified_plan_apply", "verified_plan_restore"):
            self.assertIn(method, methods["write"]["ubus"]["performance-manager"])
            self.assertIn(f"\t{method}:", CORE)

    def test_verified_plan_apply_uses_the_approved_evidence_and_transaction_owner(self):
        apply = function_body("verified_plan_apply")
        restore = function_body("verified_plan_restore")
        restore += function_body("verified_plan_restore_retryable")
        monitor_start = CORE.index("verified_plan_monitor_tick = function()")
        monitor_end = CORE.index("\n};", monitor_start) + 3
        monitor = CORE[monitor_start:monitor_end]
        self.assertIn("row.status!='approved'", apply)
        self.assertIn("authorization-changed-after-approval", apply)
        self.assertIn("verified_plan_context_matches(row.content)", apply)
        self.assertIn("verified_plan_topology_warmup()", monitor)
        self.assertIn("deferred:warmup.reason", monitor)
        self.assertIn("topology-provider-warmup", CORE)
        self.assertIn("VERIFIED_PLAN_TOPOLOGY_GRACE_MS = 30000", CORE)
        self.assertIn("verified_plan_context_mismatches(content)", CORE)
        self.assertIn("benchmark_provider_apply(live,apply_value)", apply)
        self.assertIn("confirm_transaction(tx.transactionId)", apply)
        self.assertIn("schedule_verified_plan_monitor()", apply)
        self.assertLess(CORE.index("let verified_plan_monitor_tick = null;"), CORE.index("function schedule_verified_plan_monitor()"))
        self.assertLess(CORE.index("function schedule_verified_plan_monitor()"), CORE.index("function verified_plan_apply("))
        self.assertIn("verified_plan_timer(1000,function(){verified_plan_monitor_tick();})", function_body("schedule_verified_plan_monitor"))
        self.assertIn("push(results,{planId:row.planId,status:row.status})", monitor)
        self.assertIn("push(results,{planId:row.planId,status:row.status,reason:reason})", monitor)
        self.assertNotIn("results.push(", monitor)
        self.assertIn("rollback_transaction(tx.transactionId,'verified-plan-user-restore')", restore)
        self.assertIn("row.status!='applied'&&row.status!='failed'", restore)
        self.assertIn("row.result?.rollback!='verified'", restore)
        self.assertIn("tx.result?.verifiedPlanId==row.planId", restore)
        self.assertIn("tx.verification?.rollbackReadBack=='fail'", restore)
        self.assertIn("external-provider-change-preserved", monitor)
        self.assertIn("health-regression", monitor)

    def test_profile_blocker_distinguishes_missing_diagnostics_from_required_packages(self):
        inspect = function_family("autonomy_inspect")
        self.assertIn("recommended_tools_missing", inspect)
        self.assertIn("profile_capabilities_missing", inspect)
        self.assertIn("packages:missing_packages", inspect)
        labels = (ROOT / "package/luci-app-performance-manager/htdocs/luci-static/resources/performance-manager/labels.js").read_text()
        self.assertIn("recommended_tools_missing: _('Some recommended testing and diagnostic tools are missing.')", labels)

    def test_ci_runs_production_authorization_runtime_harness(self):
        workflow = (ROOT / ".github/workflows/ci.yml").read_text()
        self.assertIn("authorization_runtime_test.py --docker-image pm-production-ucode:ci", workflow)
        runner = (ROOT / "scripts/authorization_runtime_test.py").read_text()
        self.assertIn("build-harness.py", runner)
        self.assertIn("tests/authorization_runtime.uc.frag", runner)
        self.assertIn("sourceCommitSha", runner)
        self.assertIn("sourceWorktreeSha256", runner)

    def test_rill_outcome_time_is_unix_epoch_and_runtime_tested(self):
        start = CORE.index("if (op == 'outcome')")
        end = CORE.index("return { ok: false, state: 'unsupported-operation'", start)
        outcome = CORE[start:end]
        self.assertIn("outcomeTimeMs: epoch_ms()", outcome)
        self.assertNotIn("outcomeTimeMs: monotonic_ms()", outcome)
        workflow = (ROOT / ".github/workflows/ci.yml").read_text()
        self.assertIn("tests/rill_outcome_time_runtime.uc.frag", workflow)
        self.assertIn("rill-outcome-time-runtime.log", workflow)

    def test_telemetry_sampling_is_decoupled_from_autonomy_worker(self):
        workflow = (ROOT / ".github/workflows/ci.yml").read_text()
        self.assertIn("tests/telemetry_snapshot_runtime.uc.frag", workflow)
        self.assertIn("telemetry-snapshot-runtime.log", workflow)
        telemetry = function_body("schedule_telemetry")
        self.assertIn("telemetry_snapshot()", telemetry)
        self.assertNotIn("autonomy_inspect(", telemetry)
        self.assertNotIn("conservative_auto_tick(", telemetry)
        self.assertNotIn("assisted_auto_tick(", telemetry)
        worker = function_body("autonomy_worker_tick")
        self.assertIn("autonomy_inspect(reason ?? 'periodic', false)", worker)
        self.assertIn("conservative_auto_tick(telemetry_snapshot())", worker)
        schedule = function_body("schedule_autonomy_worker")
        self.assertIn("autonomy_interval", schedule)
        self.assertIn("uloop.timer", schedule)
        self.assertIn("schedule_autonomy_worker();", CORE)

    def test_package_removal_restarts_core_before_giving_up_cleanup(self):
        for path in ("package/luci-app-performance-manager-all/Makefile",):
            script = (ROOT / path).read_text()
            self.assertIn("cleanup && { stop_daemon; exit 0; }", script)
            self.assertIn("grep -Eq '\"ok\"[[:space:]]*:[[:space:]]*true'", script)
            self.assertIn("/etc/init.d/performance-manager start", script)
            self.assertIn("stop_daemon", script)
            self.assertIn("/etc/init.d/performance-manager stop", script)
            self.assertIn("/etc/init.d/performance-manager disable", script)
            self.assertIn('while [ "$$attempt" -lt 10 ]', script)
            self.assertIn("cleanup && { stop_daemon; exit 0; }", script[script.index("attempt=0"):])


if __name__ == "__main__":
    unittest.main()
