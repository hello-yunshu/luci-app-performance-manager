"""Source guards for the Core-owned paired endpoint trust boundary.

These checks do not claim that the target runtime harness ran. They pin the
production code's capability gate, lease bindings, and evidence verification.
"""
from pathlib import Path
import unittest

ROOT = Path(__file__).resolve().parents[1]
CORE = (ROOT / "package/performance-manager/files/usr/sbin/performance-manager.uc").read_text()
HARNESS = (ROOT / "tools/docker-validate/harness/production_core_rill_test.uc.frag").read_text()


class PairedEndpointSourceGateTests(unittest.TestCase):
    def test_forwarding_endpoint_capability_binds_one_active_pair_of_each_role(self):
        start = CORE.index("function benchmark_endpoint_capability(")
        end = CORE.index("\nfunction benchmark_endpoint_pair_dir(", start)
        capability = CORE[start:end]
        self.assertIn("semantics == 'local' && path_id == 'path:local-endpoint'", capability)
        self.assertIn("kind:'loopback'", capability)
        self.assertIn("kind:'paired-forwarding'", capability)
        self.assertIn("length(lan)==1 && length(wan)==1", capability)
        self.assertIn("row.status!='active'", capability)
        self.assertIn("active-lan-client-pair-required", capability)
        self.assertIn("active-wan-server-pair-required", capability)
        self.assertIn("multiple-lan-client-pairs-require-revocation", capability)
        self.assertIn("multiple-wan-server-pairs-require-revocation", capability)

    def test_autonomy_gates_endpoint_before_any_benchmark_start(self):
        start = CORE.index("function autonomy_start_benchmark(")
        end = CORE.index("\nfunction ", start + 1)
        body = CORE[start:end]
        self.assertLess(body.index("benchmark_endpoint_capability(semantics,path_id)"),
                        body.index("benchmark_start({phase:'begin'"))
        self.assertIn("paired_forwarding_endpoint_required", body)

    def test_pair_rpc_handlers_are_defined_and_internal_worker_rpcs_are_not_luci_grants(self):
        for name in (
            "benchmark_endpoint_pair_status", "benchmark_endpoint_pair_begin",
            "benchmark_endpoint_pair_enroll", "benchmark_endpoint_pair_confirm",
            "benchmark_endpoint_pair_revoke", "benchmark_endpoint_pair_challenge",
            "benchmark_endpoint_pair_claim", "benchmark_endpoint_pair_submit",
        ):
            self.assertIn(f"function {name}(", CORE)
            self.assertIn(f"{name}: {{ args:", CORE)
        acl = __import__("json").loads((ROOT / "package/luci-app-performance-manager/root/usr/share/rpcd/acl.d/luci-app-performance-manager.json").read_text())
        writable = acl["luci-app-performance-manager"]["write"]["ubus"]["performance-manager"]
        self.assertNotIn("benchmark_endpoint_pair_challenge", writable)
        self.assertNotIn("benchmark_endpoint_pair_claim", writable)
        self.assertNotIn("benchmark_endpoint_pair_submit", writable)

    def test_all_measurement_classes_validate_path_before_context(self):
        start = CORE.index("function benchmark_start(msg, autonomy_task, endpoint_submission)")
        end = CORE.index("\nfunction benchmark_active(", start)
        body = CORE[start:end]
        self.assertIn("let path_id=msg?.pathId ?? expected_path;", body)
        self.assertIn("if (path_id != null && type(path_id)!='string')", body)
        self.assertIn("if (!selected_path) return {ok:false,error:'evaluation-path-not-found'};", body)
        self.assertIn("measurement-path-semantics-mismatch", body)
        self.assertIn("if (action != 'observe' &&", body)
        validation = body.index("if (!selected_path)")
        context = body.index("let ctx=benchmark_context", validation)
        controlled = body.index("if (measurement == 'controlled_ab')", context)
        self.assertLess(validation, context)
        self.assertLess(context, controlled)
        self.assertEqual(body.count("if (!selected_path)"), 1)

    def test_reward_and_plan_gates_parse_canonical_evidence_numbers(self):
        start = CORE.index("function smart_evidence_num(")
        end = CORE.index("\nfunction smart_abs(", start)
        parser = CORE[start:end]
        self.assertIn("/^[0-9]+(\\.[0-9]+)?$/", parser)
        reward_start = CORE.index("build_reward = function(")
        reward_end = CORE.index("\nfunction recommendations(", reward_start)
        reward = CORE[reward_start:reward_end]
        self.assertIn("smart_evidence_num(control?.bitsPerSecond", reward)
        self.assertIn("smart_evidence_num(candidate?.bitsPerSecond", reward)
        self.assertIn("smart_evidence_num(session.controlEvidence?.latencyP95Ms", CORE)
        self.assertIn("smart_evidence_num(session.candidateEvidence?.latencyP95Ms", CORE)
        runtime = (ROOT / "tests/pairing_core_runtime.uc.frag").read_text()
        self.assertIn("reward consumes canonical decimal-string throughput", runtime)

    def test_wan_poll_skips_stale_jobs_before_selecting(self):
        start = CORE.index("if (op=='wan-poll') {")
        end = CORE.index("if (op=='wan-ready')", start)
        poll = CORE[start:end]
        self.assertLess(poll.index("if (!lease || lease.expiresMonotonicMs<=now)"),
                        poll.index("selected={key:key,job:job,lease:lease}"))
        self.assertIn("delete benchmark_endpoint_pair_server_jobs[key]", poll)
        self.assertNotIn("return {ok:true,wait:'no-active-server-job'}", poll)
        self.assertNotIn("job.status=='ready'", poll)
        self.assertNotIn("job.status=='measuring'", poll)
        self.assertIn("pending.lanSignature && !pending.wanSignature", poll)
        self.assertLess(poll.index("for (let key in keys(benchmark_endpoint_pair_attestations))"),
                        poll.index("for (let key in keys(benchmark_endpoint_pair_server_jobs))"))

    def test_wan_attestation_deadline_starts_at_lan_signature_and_extends_lease(self):
        self.assertIn("PAIRED_WAN_ATTESTATION_TIMEOUT_MS = 120000", CORE)
        self.assertIn("pending.lanSignedMonotonicMs=now", CORE)
        self.assertIn("now-(attestation.lanSignedMonotonicMs ?? attestation.createdMonotonicMs ?? now)>PAIRED_WAN_ATTESTATION_TIMEOUT_MS", CORE)
        self.assertIn("now+PAIRED_WAN_ATTESTATION_TIMEOUT_MS+30000", CORE)
        runtime = (ROOT / "tests/pairing_core_runtime.uc.frag").read_text()
        self.assertIn("WAN poll does not duplicate a live measuring server", runtime)
        self.assertIn("attestation survives beyond the legacy 45s window", runtime)

    def test_pair_lease_requires_both_roles_and_pins_wan_target_before_submit(self):
        claim_start = CORE.index("function benchmark_endpoint_pair_claim(")
        claim_end = CORE.index("\nfunction benchmark_endpoint_pair_evidence_normalize(", claim_start)
        claim = CORE[claim_start:claim_end]
        self.assertIn("active-wan-server-pair-required", claim)
        self.assertIn("wanServerPairId:wan_pair.pairId", claim)
        self.assertIn("targetHost:wan_pair.address", claim)
        self.assertIn("wanServerEndpointId:wan_pair.endpointId", claim)
        self.assertIn("wan_pair_count!=1", claim)
        submit_start = CORE.index("function benchmark_endpoint_pair_submit(")
        submit_end = CORE.index("\nfunction benchmark_endpoint_claim(", submit_start)
        submit = CORE[submit_start:submit_end]
        self.assertIn("evidence.endpoint?.host!=lease.targetHost", submit)
        self.assertIn("evidence.methodology?.port!=lease.targetPort", submit)
        self.assertGreaterEqual(submit.count("benchmark_endpoint_pair_verify_signature"), 2)
        self.assertIn("wanSignature", submit)
        self.assertLess(submit.index("!benchmark_endpoint_pair_verify_signature(pair"),
                        submit.index("benchmark_start_forward({phase:phase"))
        self.assertLess(submit.index("!benchmark_endpoint_pair_verify_signature(wan"),
                        submit.index("benchmark_start_forward({phase:phase"))
        self.assertIn("wan.status!='active'", submit)
        self.assertIn("wan.endpointId!=lease.wanServerEndpointId", submit)
        self.assertIn("wan.address!=lease.targetHost", submit)
        self.assertIn("wan.port!=lease.targetPort", submit)
        self.assertIn("benchmark_endpoint_pair_fail_bound_session(session_id,lease,'paired-endpoint-submit-binding-changed')", submit)
        self.assertIn("benchmark_endpoint_pair_fail_bound_session(session_id,lease,'paired-endpoint-evidence-context-mismatch')", submit)
        self.assertIn("function benchmark_endpoint_pair_fail_bound_session", CORE)
        self.assertIn("targetHost:_pair_lease.targetHost", (ROOT / "tests/pairing_core_runtime.uc.frag").read_text())
        self.assertIn("swapped LAN and WAN signing roles are rejected", (ROOT / "tests/pairing_core_runtime.uc.frag").read_text())

    def test_paired_endpoint_silence_has_bounded_transactional_recovery(self):
        self.assertIn("PAIRED_LAN_SILENCE_TIMEOUT_MS = 20000", CORE)
        self.assertIn("PAIRED_WAN_SILENCE_TIMEOUT_MS = 45000", CORE)
        sweep_start = CORE.index("function benchmark_endpoint_pair_disconnect_sweep()")
        sweep_end = CORE.index("\nbenchmark_endpoint_pair_disconnect_tick =", sweep_start)
        sweep = CORE[sweep_start:sweep_end]
        self.assertIn("lastLanSeenMonotonicMs", sweep)
        self.assertIn("paired-lan-endpoint-disconnected", sweep)
        self.assertIn("paired-wan-endpoint-disconnected", sweep)
        self.assertIn("index([ 'pending', 'ready', 'measuring', 'dispatched' ], server.status) >= 0", sweep)
        self.assertIn("server?.createdMonotonicMs ?? lease.issuedMonotonicMs", sweep)
        self.assertIn("let reason=wan_stale?'paired-wan-endpoint-disconnected':'paired-lan-endpoint-disconnected'", sweep)
        self.assertIn("history('benchmark.paired-endpoint-silence'", sweep)
        self.assertIn("lanSilenceMs:now-lan_last", sweep)
        self.assertIn("wanSilenceMs:now-wan_last", sweep)
        self.assertIn("paired-wan-attestation-timeout", sweep)
        self.assertGreaterEqual(sweep.count("benchmark_endpoint_pair_fail_bound_session"), 2)
        self.assertIn("attestation?.lanSignature", sweep)
        waiting_start = CORE.index("function benchmark_endpoint_pair_sweep_waiting_candidates")
        waiting_end = CORE.index("\nfunction benchmark_endpoint_pair_disconnect_sweep", waiting_start)
        waiting = CORE[waiting_start:waiting_end]
        self.assertIn("session.state!='candidate_applied'", waiting)
        self.assertIn("benchmark_endpoint_pair_leases[`${session.sessionId}|candidate`]", waiting)
        self.assertIn("task.stage!='candidate_measure'", waiting)
        self.assertIn("now-since<=PAIRED_LAN_SILENCE_TIMEOUT_MS", waiting)
        self.assertIn("paired-lan-endpoint-disconnected", waiting)
        forward = CORE[CORE.index("function benchmark_start(msg, autonomy_task, endpoint_submission)"):CORE.index("\nfunction benchmark_active(", CORE.index("function benchmark_start(msg, autonomy_task, endpoint_submission)"))]
        self.assertIn("session.candidateAppliedMonotonicMs=monotonic_ms()", forward)
        self.assertIn("benchmark_endpoint_pair_schedule_disconnect_monitor()", forward)
        tick = CORE[CORE.index("benchmark_endpoint_pair_disconnect_tick = function"):CORE.index("benchmark_endpoint_pair_schedule_disconnect_monitor = function")]
        self.assertIn("result.waitingCandidates>0", tick)
        stop_start = CORE.index("function benchmark_stop(session_id)")
        stop_end = CORE.index("\nfunction rill_state_path", stop_start)
        stop = CORE[stop_start:stop_end]
        self.assertIn("session.endpointStopRequested=true", stop)
        self.assertIn("delete benchmark_endpoint_pair_leases[key]", stop)
        self.assertIn("rollback_transaction(session.transactionId,'benchmark-stopped')", stop)


if __name__ == "__main__":
    unittest.main()
