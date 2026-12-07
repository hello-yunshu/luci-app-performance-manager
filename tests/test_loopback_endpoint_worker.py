import importlib.machinery
import importlib.util
import json
from pathlib import Path
import subprocess
import unittest


ROOT = Path(__file__).resolve().parents[1]
WORKER_PATH = ROOT / "package/performance-manager-loopback-endpoint/files/usr/sbin/performance-manager-loopback-endpoint"
loader = importlib.machinery.SourceFileLoader("pm_loopback_worker", str(WORKER_PATH))
spec = importlib.util.spec_from_loader(loader.name, loader)
worker = importlib.util.module_from_spec(spec)
loader.exec_module(worker)


class LoopbackEndpointWorkerTests(unittest.TestCase):
    def test_endpoint_companion_payload_tracks_canonical_companion(self):
        canonical = ROOT / "companion/pm_companion_agent.py"
        packaged = ROOT / "package/performance-manager-loopback-endpoint/files/usr/libexec/performance-manager-loopback/pm_companion_agent.py"
        self.assertEqual(packaged.read_bytes(), canonical.read_bytes())

    def test_tracked_rpc_uses_popen_supported_capture_pipes(self):
        source = WORKER_PATH.read_text()
        self.assertIn("spawn_tracked(argv, stdout=subprocess.PIPE, stderr=subprocess.PIPE", source)
        self.assertNotIn("spawn_tracked(argv, capture_output=True", source)

    def test_measurement_budget_is_fixed_and_loopback_only(self):
        self.assertEqual(worker.HOST, "127.0.0.1")
        self.assertEqual(worker.PORT, 55231)
        self.assertEqual(worker.MAX_SECONDS, 3)
        self.assertEqual(worker.MAX_BANDWIDTH_MBPS, 10)
        self.assertEqual(worker.PARALLEL, 1)
        self.assertEqual(worker.LATENCY_SAMPLES, 8)

    def test_server_binds_only_localhost_with_one_shot_mode(self):
        argv = worker.iperf_server_argv()
        self.assertIn("-1", argv)
        self.assertEqual(argv[argv.index("-B") + 1], "127.0.0.1")
        self.assertEqual(argv[argv.index("-p") + 1], "55231")

    def test_client_has_no_user_supplied_endpoint_and_fixed_budget(self):
        session = {
            "actionId": "tcp.low_latency",
            "topologyGeneration": 3,
            "routeIdentity": "unresolved",
            "capabilityHash": "a" * 64,
        }
        argv = worker.companion_client_argv(session, "control", "bench-test-12345678")
        self.assertEqual(argv[argv.index("--host") + 1], "127.0.0.1")
        self.assertEqual(argv[argv.index("--port") + 1], "55231")
        self.assertEqual(argv[argv.index("--seconds") + 1], "3")
        self.assertEqual(argv[argv.index("--parallel") + 1], "1")
        self.assertEqual(argv[argv.index("--max-bandwidth-mbps") + 1], "10")
        self.assertEqual(argv[argv.index("--latency-samples") + 1], "8")
        self.assertNotIn("--reverse", argv)
        self.assertEqual(argv[argv.index("--phase") + 1], "control")

    def test_cli_rejects_extra_target_or_shell_arguments(self):
        self.assertEqual(worker.main.__name__, "main")
        self.assertIn("session_id", worker.run.__code__.co_varnames)
        self.assertNotIn("host", worker.run.__code__.co_varnames)

    def test_core_requires_private_endpoint_submission_and_acl_omits_worker_rpcs(self):
        core = (ROOT / "package/performance-manager/files/usr/sbin/performance-manager.uc").read_text()
        acl = json.loads((ROOT / "package/luci-app-performance-manager/root/usr/share/rpcd/acl.d/luci-app-performance-manager.json").read_text())
        self.assertIn("autonomous-endpoint-lease-required", core)
        self.assertIn("benchmark_endpoint_claim", core)
        self.assertIn("benchmark_endpoint_submit", core)
        allowed = set(acl["luci-app-performance-manager"]["read"]["ubus"]["performance-manager"])
        allowed.update(acl["luci-app-performance-manager"]["write"]["ubus"]["performance-manager"])
        self.assertNotIn("benchmark_endpoint_claim", allowed)
        self.assertNotIn("benchmark_endpoint_submit", allowed)

    def test_package_declares_runtime_tools_and_exit_cleanup(self):
        makefile = (ROOT / "package/performance-manager-loopback-endpoint/Makefile").read_text()
        self.assertIn("+iputils-ping", makefile)
        self.assertIn("define Package/performance-manager-loopback-endpoint/prerm", makefile)
        self.assertIn("benchmark_endpoint_workers", makefile)
        self.assertIn("tr -d ' \\011\\012\\015' | grep -Fq '\"workers\":[]'", makefile)

    def test_pre_remove_detects_pretty_empty_worker_array(self):
        pretty_ubus = '{\n\t"ok": true,\n\t"workers": [\n\t\t\n\t]\n}'
        check = "printf '%s' \"$1\" | tr -d ' \\011\\012\\015' | grep -Fq '\"workers\":[]'"
        result = subprocess.run(["sh", "-c", check, "sh", pretty_ubus], check=False)
        self.assertEqual(result.returncode, 0)

    def test_guard_reads_retry_a_transient_timeout_but_not_a_terminal_error(self):
        # Under a loaded/emulated host the Core can miss a guard read deadline
        # while iperf3, the companion agent and latency pings compete for CPU.
        # One missed status read must not abort an otherwise valid session.
        calls = []
        original = worker.rpc
        try:
            def flaky(method, payload=None, timeout=3.0):
                calls.append(method)
                if len(calls) == 1:
                    raise RuntimeError("ubus-status-timeout")
                return {"ok": True}
            worker.rpc = flaky
            self.assertEqual(worker.rpc_guarded("status"), {"ok": True})
            self.assertEqual(calls, ["status", "status"])

            def terminal(method, payload=None, timeout=3.0):
                raise RuntimeError("ubus-benchmark_status-failed:1:denied")
            worker.rpc = terminal
            with self.assertRaises(RuntimeError):
                worker.rpc_guarded("benchmark_status")
        finally:
            worker.rpc = original
        source = WORKER_PATH.read_text()
        binding = source[source.index("def current_binding("):source.index("def measure(")]
        self.assertIn('rpc_guarded("status")', binding)
        self.assertIn('rpc_guarded("benchmark_status"', binding)
        self.assertNotIn('rpc("status")', binding)

    def test_worker_accepts_smart_autopilot_but_requires_exact_binding(self):
        # The worker used to refuse every mode except smart_approval, so the
        # controller's own Autopilot session was killed as
        # `authorization-inactive-or-elevated` before its control leg finished.
        session = {"actionId": "network.buffers",
                   "authorizationTargetRef": "sysctl:net.core.rmem_max"}
        autopilot = {"status": "active", "mode": "smart_autopilot",
                     "scopes": ["temporary_experiments", "policy_auto_apply"],
                     "actionIds": ["network.buffers"],
                     "targetRefs": ["sysctl:net.core.rmem_max"]}
        worker.authorization_allows_measurement(autopilot, session)
        approval = {"status": "active", "mode": "smart_approval",
                    "scopes": ["temporary_experiments"], "actionIds": [], "targetRefs": []}
        worker.authorization_allows_measurement(approval, session)
        for auth, reason in [
            (dict(autopilot, status="revoked"), "authorization-inactive"),
            (dict(autopilot, mode="conservative"), "authorization-mode-unsupported"),
            (dict(autopilot, scopes=["temporary_experiments"]), "autopilot-policy-scope-missing"),
            (dict(autopilot, actionIds=["tcp.cc"]), "autopilot-action-not-granted"),
            (dict(autopilot, targetRefs=["sysctl:net.core.netdev_max_backlog"]), "autopilot-target-not-granted"),
            (dict(autopilot, scopes=["policy_auto_apply"]), "temporary-experiment-scope-missing"),
        ]:
            with self.assertRaises(RuntimeError) as raised:
                worker.authorization_allows_measurement(auth, session)
            self.assertEqual(str(raised.exception), reason)
        apply_target_only = {"actionId": "network.buffers", "applyTarget": "sysctl:net.core.rmem_max"}
        worker.authorization_allows_measurement(autopilot, apply_target_only)


if __name__ == "__main__":
    unittest.main()
