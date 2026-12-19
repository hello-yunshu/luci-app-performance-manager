import importlib.util
import contextlib
import io
import pathlib
import subprocess
import sys
import unittest
from unittest import mock
ROOT=pathlib.Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location('pm_companion',ROOT/'companion/pm_companion_agent.py'); pm=importlib.util.module_from_spec(spec); spec.loader.exec_module(pm)
class CompanionTests(unittest.TestCase):
    def test_contract_is_v2(self): self.assertEqual(pm.CONTRACT,'pm-companion/v2')
    def test_reward_envelope(self):
        out=pm.compare_results({'bitsPerSecond':100.0},{'bitsPerSecond':110.0},'network.backlog','path:lan-to-wan',5,'route-v2:x')
        self.assertAlmostEqual(out['reward'],0.1); self.assertEqual(out['validationScope'],'endpoint-measurement-only'); self.assertTrue(out['oneVariable'])
    def test_client_parser_carries_core_context(self):
        parser=pm.build_parser(); a=parser.parse_args(['client','--host','1.2.3.4','--role','lan-client','--session-id','s','--phase','control','--action-id','network.backlog','--path-id','path:lan-to-wan','--topology-generation','5','--route-identity','r','--capability-hash','h'])
        self.assertEqual((a.session_id,a.phase,a.action_id,a.topology_generation,a.capability_hash),('s','control','network.backlog',5,'h'))
        self.assertEqual((a.latency_samples,a.latency_interval_ms),(50,200))
        self.assertEqual(pm.LATENCY_WARMUP_DISCARD_MS,2000)
        self.assertEqual(pm.MIN_LOADED_LATENCY_SAMPLES,30)
        self.assertEqual(a.max_bandwidth_mbps,pm.DEFAULT_CLIENT_BANDWIDTH_CAP_MBPS)

    def test_client_argv_enforces_aggregate_bandwidth_cap_across_streams(self):
        parser=pm.build_parser()
        one=parser.parse_args(['client','--host','192.0.2.10','--seconds','8','--max-bandwidth-mbps','12'])
        many=parser.parse_args(['client','--host','192.0.2.10','--seconds','8','--parallel','4','--max-bandwidth-mbps','12'])
        one_argv,one_stream=pm.build_client_argv(one)
        many_argv,many_stream=pm.build_client_argv(many)
        self.assertEqual(one_stream,12_000_000)
        self.assertEqual(many_stream,3_000_000)
        self.assertIn('-b',one_argv); self.assertEqual(one_argv[one_argv.index('-b')+1],'12000000')
        self.assertEqual(many_stream*4,12_000_000)
        self.assertEqual(many_argv[many_argv.index('-b')+1],'3000000')

    def test_client_argv_rejects_bandwidth_above_product_ceiling(self):
        parser=pm.build_parser()
        with contextlib.redirect_stderr(io.StringIO()), self.assertRaises(SystemExit):
            parser.parse_args(['client','--host','192.0.2.10','--max-bandwidth-mbps','21'])
    def test_latency_probe_parses_busybox_output_and_computes_median_p95(self):
        output='\n'.join(f'64 bytes from 1.2.3.4: seq={i} ttl=64 time={i + 1}.0 ms' for i in range(20))
        samples=pm.parse_ping_latencies(output)
        summary=pm.summarize_latency(samples)
        self.assertEqual(summary,{'latencyMedianMs':10.5,'latencyP95Ms':19.0,'latencySamples':20})
    def test_latency_probe_rejects_short_sample(self):
        with self.assertRaisesRegex(ValueError,'insufficient-latency-samples'):
            pm.summarize_latency([1.0,2.0,3.0])
    def test_p95_uses_nearest_rank_over_forty_samples(self):
        summary=pm.summarize_latency([float(i) for i in range(1,41)])
        self.assertEqual(summary['latencySamples'],40)
        self.assertEqual(summary['latencyP95Ms'],38.0)
        self.assertEqual(summary['latencyMedianMs'],20.5)
    def test_iperf_and_latency_probe_run_concurrently_and_filter_traffic_window(self):
        parser=pm.build_parser()
        args=parser.parse_args(['client','--host','127.0.0.1','--seconds','10',
            '--latency-samples','50','--latency-interval-ms','200'])
        raw='\n'.join(f'[{1700000000+i*0.2:.3f}] 64 bytes from 127.0.0.1: icmp_seq={i} ttl=64 time={i+1}.0 ms'
                      for i in range(50))
        def fake_iperf(argv, timeout):
            # The ping future must start while iperf is still running.
            self.assertTrue(pool_active['value'])
            return {'ok':True,'bitsPerSecond':10_000_000,'iperf3':{}}
        pool_active={'value':True}
        def fake_ping(host,count,interval):
            return {'ok':True,'probe':'icmp-echo','latencyIntervalMs':200,'raw':raw}
        with mock.patch.object(pm,'run_iperf',side_effect=fake_iperf), \
             mock.patch.object(pm,'run_latency_probe',side_effect=fake_ping), \
             mock.patch.object(pm.time,'time',side_effect=[1700000000.0,1700000010.0]):
            result,latency=pm.run_iperf_with_latency(args,['iperf3'])
        self.assertTrue(result['ok'])
        # 2 s warm-up discards samples 0-9; the remaining 40 are valid.
        self.assertEqual(latency['samplesInTrafficWindow'],40)
        self.assertEqual(latency['latencyWarmupDiscardMs'],2000)
        self.assertEqual(latency['latencyP95Ms'],48.0)
        self.assertEqual(latency['probe'],'icmp-echo-during-iperf')
    def test_fewer_than_thirty_post_warmup_samples_is_invalid(self):
        parser=pm.build_parser()
        args=parser.parse_args(['client','--host','127.0.0.1','--seconds','10',
            '--latency-samples','20','--latency-interval-ms','200'])
        raw='\n'.join(f'[{1700000000+i*0.2:.3f}] 64 bytes from 127.0.0.1: icmp_seq={i} ttl=64 time={i+1}.0 ms'
                      for i in range(20))
        def fake_iperf(argv, timeout):
            return {'ok':True,'bitsPerSecond':10_000_000,'iperf3':{}}
        def fake_ping(host,count,interval):
            return {'ok':True,'probe':'icmp-echo','latencyIntervalMs':200,'raw':raw}
        with mock.patch.object(pm,'run_iperf',side_effect=fake_iperf), \
             mock.patch.object(pm,'run_latency_probe',side_effect=fake_ping), \
             mock.patch.object(pm.time,'time',side_effect=[1700000000.0,1700000010.0]):
            result,latency=pm.run_iperf_with_latency(args,['iperf3'])
        self.assertTrue(result['ok'])
        self.assertEqual(latency['samplesInTrafficWindow'],10)
        self.assertEqual(latency['latencyEvidenceError'],'insufficient-latency-samples-in-traffic-window')
        self.assertNotIn('latencyP95Ms',latency)
        # Entering the client loop must surface the failure, not exit 0 with a
        # latencyEvidenceError that Core will reject later.
        self.assertFalse(pm.latency_evidence_valid(latency))
        self.assertTrue(pm.latency_evidence_valid({'ok':True,'latencyP95Ms':1.0}))
    def test_rate_limit_runtime_rejects_windows_shorter_than_ten_seconds(self):
        script=ROOT/'scripts/companion_rate_limit_runtime_test.py'
        spec=importlib.util.spec_from_file_location('pm_rate_limit_runtime',script)
        mod=importlib.util.module_from_spec(spec); spec.loader.exec_module(mod)
        self.assertEqual(mod.MIN_WINDOW_SECONDS,10)
        self.assertEqual(mod.build_parser().parse_args(['--seconds','10']).seconds,10)
        for value in ('1','9'):
            with contextlib.redirect_stderr(io.StringIO()):
                with self.assertRaises(SystemExit) as raised:
                    mod.build_parser().parse_args(['--seconds',value])
            self.assertNotEqual(raised.exception.code,0)
        completed=subprocess.run([sys.executable,str(script),'--seconds','9'],
                                 capture_output=True,text=True)
        self.assertNotEqual(completed.returncode,0)
        self.assertIn('invalid choice',completed.stderr)

    def test_no_shell_execution(self):
        text=(ROOT/'companion/pm_companion_agent.py').read_text(); self.assertIn('shell=False',text); self.assertNotIn('shell=True',text)
if __name__=='__main__': unittest.main()
