import importlib.util
import contextlib
import io
import pathlib
import unittest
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
        self.assertEqual((a.latency_samples,a.latency_interval_ms),(20,100))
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
    def test_no_shell_execution(self):
        text=(ROOT/'companion/pm_companion_agent.py').read_text(); self.assertIn('shell=False',text); self.assertNotIn('shell=True',text)
if __name__=='__main__': unittest.main()
