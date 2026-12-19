/* Real Core ingest validation for caliber-v2 loaded latency.
 *
 * Executed against the shipped Core library (no Python mirror).  The gate under
 * test is companion_evidence_valid(), the single validator used by both the
 * local loopback submit path and the paired-endpoint submit path.  A throughput
 * leg that reports <30 post-warm-up samples, a short warm-up, or a non-product
 * request/interval pair must be rejected before any candidate is applied.
 */
let _bir_failures = 0;
function bir_check(condition, label, detail) {
	if (condition) print('PASS ' + label + '\n');
	else { _bir_failures++; print('FAIL ' + label + ' ' + sprintf('%.J', detail) + '\n'); }
}
function bir_session(goal) {
	return {
		sessionId: 'bench-ingest-00000001', actionId: 'network.buffers',
		evaluationPath: 'path:local-endpoint', executionSource: 'autonomy',
		evaluationSemantics: 'local', topologyGeneration: 3,
		routeIdentity: 'route-ingest', capabilityHash: 'cap-ingest', goal: goal,
		companion: { requiredRole: 'router-local-client' }
	};
}
function bir_evidence(session) {
	return {
		contract: 'pm-companion/v2', role: 'router-local-client', ok: true,
		bitsPerSecond: 5000000, sessionId: session.sessionId, phase: 'control',
		actionId: session.actionId, pathId: session.evaluationPath,
		topologyGeneration: session.topologyGeneration,
		routeIdentity: session.routeIdentity, capabilityHash: session.capabilityHash,
		latencyMedianMs: 10.5, latencyP95Ms: 20.25,
		endpoint: { host: '127.0.0.1', port: 5201, reverse: false, parallel: 1, tool: 'iperf3' },
		methodology: {
			host: '127.0.0.1', port: 5201, reverse: false, parallel: 1, duration: 10,
			maxAggregateBitrateBps: 10000000, streamBitrateBps: 10000000,
			protocol: 'iperf3-tcp', tool: 'iperf3', toolVersion: 'iperf3 3.22',
			latencyProbe: 'icmp-echo-during-iperf', latencySamples: 40,
			requestedLatencySamples: 50, latencyIntervalMs: 200,
			latencyWarmupDiscardMs: 2000
		},
		trafficBudget: {
			maxAggregateBitrateBps: 10000000, streamBitrateBps: 10000000,
			maxPayloadBytes: 12500000
		}
	};
}
let _bir_session = bir_session('balanced');
let _bir_ok = bir_evidence(_bir_session);
let _bir_valid = companion_evidence_valid(_bir_ok, _bir_session, 'control');
bir_check(_bir_valid.ok === true, 'caliber-v2 50x200ms evidence passes Core ingest', _bir_valid);

let _bir_few = bir_evidence(_bir_session);
_bir_few.methodology.latencySamples = 29;
let _bir_few_result = companion_evidence_valid(_bir_few, _bir_session, 'control');
bir_check(_bir_few_result.ok === false &&
	_bir_few_result.error == 'insufficient-loaded-latency-samples',
	'Core ingest rejects fewer than thirty post-warm-up samples', _bir_few_result);

let _bir_short = bir_evidence(_bir_session);
_bir_short.methodology.latencyWarmupDiscardMs = 1999;
let _bir_short_result = companion_evidence_valid(_bir_short, _bir_session, 'control');
bir_check(_bir_short_result.ok === false &&
	_bir_short_result.error == 'insufficient-loaded-latency-samples',
	'Core ingest rejects a warm-up shorter than 2000 ms', _bir_short_result);

let _bir_v1 = bir_evidence(_bir_session);
_bir_v1.methodology.latencySamples = 8;
_bir_v1.methodology.requestedLatencySamples = 10;
_bir_v1.methodology.latencyIntervalMs = 1000;
_bir_v1.methodology.latencyWarmupDiscardMs = 0;
let _bir_v1_result = companion_evidence_valid(_bir_v1, _bir_session, 'control');
bir_check(_bir_v1_result.ok === false &&
	_bir_v1_result.error == 'loaded-latency-caliber-mismatch',
	'Core ingest rejects the legacy 10x1000ms caliber instead of sampling it', _bir_v1_result);

let _bir_no_probe = bir_evidence(_bir_session);
delete _bir_no_probe.methodology.latencyProbe;
let _bir_no_probe_result = companion_evidence_valid(_bir_no_probe, _bir_session, 'control');
bir_check(_bir_no_probe_result.ok === false &&
	_bir_no_probe_result.error == 'loaded-latency-caliber-mismatch',
	'Core ingest rejects evidence with a missing latency probe', _bir_no_probe_result);

let _bir_other_probe = bir_evidence(_bir_session);
_bir_other_probe.methodology.latencyProbe = 'icmp-echo';
let _bir_other_probe_result = companion_evidence_valid(_bir_other_probe, _bir_session, 'control');
bir_check(_bir_other_probe_result.ok === false &&
	_bir_other_probe_result.error == 'loaded-latency-caliber-mismatch',
	'Core ingest rejects an unknown latency probe instead of bypassing caliber checks', _bir_other_probe_result);

let _bir_wrong_samples = bir_evidence(_bir_session);
_bir_wrong_samples.methodology.requestedLatencySamples = 40;
let _bir_wrong_samples_result = companion_evidence_valid(_bir_wrong_samples, _bir_session, 'control');
bir_check(_bir_wrong_samples_result.ok === false &&
	_bir_wrong_samples_result.error == 'loaded-latency-caliber-mismatch',
	'Core ingest requires exactly 50 requested latency samples', _bir_wrong_samples_result);

let _bir_wrong_interval = bir_evidence(_bir_session);
_bir_wrong_interval.methodology.latencyIntervalMs = 100;
let _bir_wrong_interval_result = companion_evidence_valid(_bir_wrong_interval, _bir_session, 'control');
bir_check(_bir_wrong_interval_result.ok === false &&
	_bir_wrong_interval_result.error == 'loaded-latency-caliber-mismatch',
	'Core ingest requires exactly a 200 ms latency interval', _bir_wrong_interval_result);

let _bir_missing_requested = bir_evidence(_bir_session);
_bir_missing_requested.methodology.latencySamples = 50;
delete _bir_missing_requested.methodology.requestedLatencySamples;
let _bir_missing_requested_result = companion_evidence_valid(_bir_missing_requested, _bir_session, 'control');
bir_check(_bir_missing_requested_result.ok === false &&
	_bir_missing_requested_result.error == 'loaded-latency-caliber-mismatch',
	'Core ingest rejects missing requestedLatencySamples instead of falling back to observed samples', _bir_missing_requested_result);

let _bir_latency_goal = bir_session('latency');
let _bir_missing = bir_evidence(_bir_latency_goal);
delete _bir_missing.latencyP95Ms;
let _bir_missing_result = companion_evidence_valid(_bir_missing, _bir_latency_goal, 'control');
bir_check(_bir_missing_result.ok === false &&
	_bir_missing_result.error == 'latency-median-p95-evidence-required',
	'a latency goal still requires median and p95 at ingest', _bir_missing_result);

print('BENCHMARK_INGEST_RUNTIME ' + (_bir_failures ? 'FAIL' : 'PASS') +
	' failures=' + _bir_failures + '\n');
if (_bir_failures) exit(1);
