/* Real Core rill_send(outcome) envelope timestamp regression. */
let _rot_failures = 0;
function rot_check(condition, label, detail) {
	if (condition) print('PASS ' + label + '\n');
	else { _rot_failures++; print('FAIL ' + label + ' ' + sprintf('%.J', detail) + '\n'); }
}

epoch_ms = function() { return 1797456000123; };
monotonic_ms = function() { return 449140930; };
rill_binary_path = function() {
	return { ok: true, binary: '/usr/bin/rill-runtime', effective: '/usr/bin/rill-runtime', source: 'test' };
};
rill_state_generation = function() { return { ok: true, generation: 7 }; };
bool_cfg = function(key, fallback) { return true; };
str_cfg = function(key, fallback) { return fallback ?? ''; };
let _rot_requests = [];
rill_runtime_call = function(request, binary) {
	push(_rot_requests, request);
	return { ok: true, response: { apiVersion: 3, stateGeneration: 7,
		response: { kind: 'result', output: { accepted: true } } } };
};

let _rot_result = rill_send({ op: 'outcome', requestId: 'outcome-time-test',
	decisionId: 'obs-time-test', actionId: 'fastpath.software_flow_offload',
	reward: 0.125, decisionGeneration: 4 });
let _rot_feedback = _rot_requests[0]?.request;
rot_check(_rot_result.ok == true && _rot_result.response.accepted == true,
	'outcome request accepted through real rill_send', _rot_result);
rot_check(_rot_feedback?.method == 'feedback' && _rot_feedback?.decisionId == 'obs-time-test',
	'correct decision binding', _rot_feedback);
rot_check(_rot_feedback?.outcomeTimeMs == 1797456000123,
	'feedback outcomeTimeMs is Unix epoch milliseconds, not monotonic clock',
	{ actual: _rot_feedback?.outcomeTimeMs, expectedEpoch: 1797456000123,
	  deliberatelyDifferentMonotonic: 449140930 });
rot_check(length(_rot_requests) == 1, 'exactly one runtime request', { count: length(_rot_requests) });
print('RILL_OUTCOME_TIME_RUNTIME ' + (_rot_failures ? 'FAIL' : 'PASS') + ' failures=' + _rot_failures + '\n');
if (_rot_failures) exit(1);
