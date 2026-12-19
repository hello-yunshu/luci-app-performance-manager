import importlib.machinery
import importlib.util
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import time
import unittest
from unittest import mock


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
        self.assertIn("spawn_tracked(argv, stdout=stdout_file, stderr=stderr_file", source)
        self.assertNotIn("spawn_tracked(argv, capture_output=True", source)

    def test_measurement_budget_is_fixed_and_loopback_only(self):
        self.assertEqual(worker.HOST, "127.0.0.1")
        self.assertEqual(worker.PORT, 55231)
        self.assertEqual(worker.MAX_SECONDS, 10)
        self.assertEqual(worker.MAX_BANDWIDTH_MBPS, 10)
        self.assertEqual(worker.PARALLEL, 1)
        # Caliber v2 must match the Companion/Core product defaults exactly.
        # The former 10×1000 ms values left only ~8 post-warm-up samples, so a
        # balanced goal never had a p95 and Core rejected throughput evidence.
        self.assertEqual(worker.LATENCY_SAMPLES, 50)
        self.assertEqual(worker.LATENCY_INTERVAL_MS, 200)
        self.assertEqual(worker.LATENCY_WARMUP_DISCARD_MS, 2000)
        self.assertEqual(worker.MIN_LOADED_LATENCY_SAMPLES, 30)
        # Insufficient or non-caliber evidence must fail the worker instead of
        # being submitted after a zero exit.
        sufficient = {"requestedLatencySamples": 50, "latencyIntervalMs": 200,
                      "latencyWarmupDiscardMs": 2000, "latencySamples": 40}
        worker.assert_latency_evidence_sufficient(sufficient, {})
        cases = [
            ({**sufficient, "latencySamples": 29}, {}, "companion-latency-samples-insufficient"),
            ({**sufficient, "latencyWarmupDiscardMs": 1999}, {}, "companion-latency-samples-insufficient"),
            (sufficient, {"latencyEvidenceError": "insufficient-latency-samples-in-traffic-window"},
             "companion-latency-samples-insufficient"),
            ({**sufficient, "requestedLatencySamples": 10, "latencyIntervalMs": 1000}, {},
             "companion-latency-caliber-out-of-policy"),
        ]
        for methodology, evidence, reason in cases:
            with self.assertRaises(RuntimeError) as raised:
                worker.assert_latency_evidence_sufficient(methodology, evidence)
            self.assertEqual(str(raised.exception), reason)
        source = WORKER_PATH.read_text()
        self.assertIn("assert_latency_evidence_sufficient(methodology, evidence)", source)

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
        self.assertEqual(argv[argv.index("--seconds") + 1], "10")
        self.assertEqual(argv[argv.index("--parallel") + 1], "1")
        self.assertEqual(argv[argv.index("--max-bandwidth-mbps") + 1], "10")
        self.assertEqual(argv[argv.index("--latency-samples") + 1], "50")
        self.assertEqual(argv[argv.index("--latency-interval-ms") + 1], "200")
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
        self.assertIn("+python3-logging", makefile)
        self.assertIn("+python3-urllib", makefile)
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
        self.assertIn('rpc_guarded("resources")', binding)
        self.assertIn('rpc_guarded("benchmark_status"', binding)
        self.assertNotIn('rpc_guarded("status")', binding)
        # Phase-boundary-only guards must tolerate a slow emulated daemon.
        self.assertIn('rpc_guarded("autonomy_task", timeout=10.0)', binding)
        self.assertIn('rpc_guarded("authorization_status", timeout=10.0)', binding)

    def test_core_defers_worker_spawn_until_after_the_rpc_handler_returns(self):
        # The worker's first guard RPC (status) must not race the single-threaded
        # Core while the autonomy handler is still running.  Starting it inline
        # made a slow host exhaust the guard retries and abort a valid session.
        core = (ROOT / "package/performance-manager/files/usr/sbin/performance-manager.uc").read_text()
        start = core[core.index("function loopback_endpoint_worker_start("):
                   core.index("function benchmark_apply_candidate(")]
        self.assertIn("uloop.timer(50", start)
        self.assertNotIn("uloop.process(", start)
        self.assertIn("pending:true", start)
        spawn = core[core.index("function loopback_endpoint_worker_spawn("):
                     core.index("function loopback_endpoint_worker_start(")]
        self.assertIn("uloop.process(", spawn)

    def test_core_watchdog_detects_worker_death_before_confirm_deadline(self):
        core = (ROOT / "package/performance-manager/files/usr/sbin/performance-manager.uc").read_text()
        exited = core[core.index("function loopback_endpoint_worker_exited("):
                      core.index("let loopback_worker_watchdog_timer")]
        self.assertIn("if (!entry) return;", exited)
        self.assertIn("delete loopback_endpoint_workers[session_id];", exited)
        self.assertIn("benchmark_stop(session_id)", exited)
        # OpenWrt 25.12 uloop reports code 0 for a signalled child.  Gating
        # rollback on (code != 0 || stop_requested) let a SIGKILL exit callback
        # remove the registry entry while the candidate stayed applied until
        # the confirm deadline.
        self.assertNotIn("if ((code != 0 || stop_requested)", exited)
        self.assertIn("index(['awaiting_control','candidate_applied'],current.state)>=0", exited)
        watchdog = core[core.index("function schedule_loopback_worker_watchdog("):
                        core.index("function loopback_endpoint_worker_spawn(")]
        self.assertIn("/proc/${pid}/cmdline", watchdog)
        self.assertIn("index(cmdline,session_id)<0", watchdog)
        self.assertIn("loopback_endpoint_worker_exited(session_id,-999)", watchdog)
        self.assertLess(watchdog.index("uloop.timer(2000"), watchdog.index("still_running"))
        self.assertIn("schedule_loopback_worker_watchdog();", core[core.index("entry.process=process"):
                                                                    core.index("function loopback_endpoint_worker_start(")])
        # ucode uloop.process exposes pid() as a method on OpenWrt 25.12 and as
        # a numeric property on 24.10.  Assigning process.pid directly stored a
        # function, so the watchdog's int() was invalid and every liveness
        # check was skipped; stop also failed to signal the child.
        pid_helper = core[core.index("function loopback_process_pid(process)"):
                          core.index("function loopback_worker_pid(entry)")]
        self.assertIn("type(process.pid)=='function'", pid_helper)
        self.assertIn("int(process.pid())", pid_helper)
        self.assertIn("int(process.pid ?? 0)", pid_helper)
        spawn = core[core.index("function loopback_endpoint_worker_spawn("):
                     core.index("function loopback_endpoint_worker_start(")]
        self.assertIn("entry.pid=loopback_process_pid(process)", spawn)
        self.assertNotIn("entry.pid=process.pid", spawn)
        stop = core[core.index("function loopback_endpoint_worker_stop("):
                    core.index("loopback_endpoint_worker_stop_hook=")]
        self.assertIn("loopback_worker_pid(worker)", stop)

    def test_lightweight_resources_rpc_carries_core_identity(self):
        # `status` runs the full topology/Rill refresh (seconds on an emulated
        # host).  Worker guards only need identity, so the cheap RPC must expose
        # it, and boot_id must not be re-read from /proc on every call.
        core = (ROOT / "package/performance-manager/files/usr/sbin/performance-manager.uc").read_text()
        start = core.index("resources: { args: rpc_args()")
        handler = core[start:start + 260]
        self.assertIn("coreInstanceId", handler)
        self.assertIn("running: true", handler)
        self.assertIn("cached_boot_id", core)

    def test_measurement_waits_for_core_and_polls_a_light_binding(self):
        # A boot-time analysis keeps the single-threaded Core busy; the worker
        # must wait for a cheap identity answer instead of failing on a heavy
        # guard, and the 0.5 s measurement poll must not run full status.
        source = WORKER_PATH.read_text()
        measure_body = source[source.index("def measure("):source.index("def stop_session(")]
        self.assertIn("assert_binding_live(", measure_body)
        self.assertNotIn("current_binding(", measure_body)
        self.assertIn("def await_core(", source)
        self.assertIn("await_core(instance_id, core_pid)", source)
        self.assertIn('rpc("resources", timeout=5.0)', source)
        run_body = source[source.index("def run("):]
        self.assertGreaterEqual(run_body.count("timeout=60)"), 2)
        self.assertGreaterEqual(run_body.count("timeout=75)"), 2)

    def test_large_companion_stdout_cannot_deadlock_while_worker_polls(self):
        """Reproduce the real pipe-capacity deadlock with >64 KiB of output.

        The worker used PIPE but only called communicate() after the client
        exited.  A valid Companion evidence document includes the full iperf
        intervals and can exceed the pipe buffer; the client then blocked in
        emit(), the 40 s phase guard fired, and no candidate was ever applied.
        """
        payload = json.dumps({
            "contract": "pm-companion/v2", "ok": True,
            "sessionId": "bench-test-12345678", "phase": "control",
            "actionId": "network.buffers", "pathId": "path:local-endpoint",
            "topologyGeneration": 2, "routeIdentity": "unresolved",
            "capabilityHash": "hash",
            "endpoint": {"host": "127.0.0.1", "port": 55231, "parallel": 1, "reverse": False},
            "methodology": {"duration": 10, "maxAggregateBitrateBps": 10_000_000,
                            "requestedLatencySamples": 50, "latencyIntervalMs": 200,
                            "latencyWarmupDiscardMs": 2000, "latencySamples": 40},
            "padding": "x" * 300000,
        })
        payload_file = Path(tempfile.mkstemp(prefix="pm-worker-payload-")[1])
        payload_file.write_text(payload, encoding="utf-8")
        self.addCleanup(payload_file.unlink, missing_ok=True)
        script = (
            "import sys,time;"
            f"sys.stdout.write(open({str(payload_file)!r}, encoding='utf-8').read());"
            "sys.stdout.flush();"
            "time.sleep(0.3);"
            "sys.stderr.write('companion-diagnostic\\n')"
        )
        session = {
            "actionId": "network.buffers", "topologyGeneration": 2,
            "routeIdentity": "unresolved", "capabilityHash": "hash",
            "autonomyTaskId": "task-test", "authorization": {"grantId": "g", "revision": 1},
        }
        server = mock.Mock(pid=10001)
        server.poll.return_value = None
        client = None

        def fake_spawn(argv, **kwargs):
            nonlocal client
            if argv[0].endswith("iperf3"):
                return server
            self.assertIn("stdout", kwargs)
            self.assertIn("stderr", kwargs)
            client = subprocess.Popen([sys.executable, "-c", script], **kwargs)
            worker.children.append(client)
            return client

        with mock.patch.object(worker, "spawn_tracked", side_effect=fake_spawn), \
             mock.patch.object(worker, "companion_client_argv", return_value=[sys.executable, "-c", script]), \
             mock.patch.object(worker, "assert_binding_live"), \
             mock.patch.object(worker, "terminate_children"):
            started = time.monotonic()
            evidence = worker.measure(session, "control", "bench-test-12345678",
                                      "instance-test", os.getpid(), time.monotonic() + 10)
            self.assertTrue(evidence["ok"])
            self.assertEqual(len(evidence["padding"]), 300000)
            self.assertLess(time.monotonic() - started, 5,
                            "large client output must not block until the phase timeout")
            self.assertIsNotNone(client)
            self.assertEqual(client.wait(timeout=2), 0)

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
