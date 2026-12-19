let _vpe_failures = 0;
function vpe_check(condition, label, detail) {
	if (condition) print('PASS ' + label + '\n');
	else { _vpe_failures++; print('FAIL ' + label + ' ' + sprintf('%.J', detail) + '\n'); }
}
let _vpe_sessions = {};
let _vpe_transactions = {};
let _vpe_file_times = {};
let _vpe_anchor = {
	actionId: 'network.busy_poll', evaluationPath: 'path:local-endpoint',
	candidateId: 'network.busy_poll@target=test|path=test', goal: 'latency',
	capabilityHash: 'cap-test', topologyGeneration: 1, routeIdentity: 'route-test',
	integrationFingerprint: 'integ-test', corePayloadSha256: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', workloadClass: [ 'plain_loopback' ],
	companion: { methodology: { host: '127.0.0.1', port: 55461, duration: 3, latencySamples: 40, requestedLatencySamples: 50, latencyIntervalMs: 200, latencyWarmupDiscardMs: 2000 } }
};
benchmark_list = function() { let rows=[]; for (let id in _vpe_sessions) push(rows,_vpe_sessions[id]); return rows; };
benchmark_path = function(id) { return id; };
tx_path = function(id) { return id; };
json_read = function(path, fallback) {
	if (_vpe_transactions[path] != null) return _vpe_transactions[path];
	return _vpe_sessions[path] ?? fallback;
};
function vpe_reset(rewards, throughput_deltas) {
	_vpe_sessions = {}; _vpe_transactions = {};
	for (let i = 0; i < length(rewards); i++) {
		let sid = sprintf('bench-vpe-runtime-%02d', i + 1), txid = 'tx-vpe-' + i;
		_vpe_file_times[sid] = 1000 + i;
		let c0 = 20000000, c1 = c0 * (1 + (throughput_deltas[i] ?? 0.01));
		_vpe_sessions[sid] = {
			sessionId: sid, transactionId: txid, actionId: _vpe_anchor.actionId,
			evaluationPath: _vpe_anchor.evaluationPath, candidateId: _vpe_anchor.candidateId,
			goal: 'latency', capabilityHash: 'cap-test', topologyGeneration: 1,
			routeIdentity: 'route-test', integrationFingerprint: 'integ-test',
			corePayloadSha256: _vpe_anchor.corePayloadSha256,
			workloadClass: [ 'plain_loopback' ], measurementClass: 'controlled_ab',
			createdEpochMs: 1000 + i, updatedEpochMs: 2000 + i, companion: { ..._vpe_anchor.companion, methodology: { ..._vpe_anchor.companion.methodology } },
			state: 'completed', result: { validated: true, health: { pass: true }, rolledBack: true,
				oneVariable: true, reward: rewards[i], controlBitsPerSecond: c0, candidateBitsPerSecond: c1 },
			controlEvidence: { latencyP95Ms: 0.5, methodology: { latencyProbe: 'icmp-echo-during-iperf', latencySamples: 40, requestedLatencySamples: 50, latencyIntervalMs: 200, latencyWarmupDiscardMs: 2000, duration: 10 } },
			candidateEvidence: { latencyP95Ms: 0.48, methodology: { latencyProbe: 'icmp-echo-during-iperf', latencySamples: 40, requestedLatencySamples: 50, latencyIntervalMs: 200, latencyWarmupDiscardMs: 2000, duration: 10 } }
		};
		_vpe_transactions[txid] = { transactionId: txid, state: 'rolled_back',
			verification: { rollbackReadBack: 'pass' }, before: { benchmark: {
				kind: 'sysctl', resource: 'sysctl:net.core.busy_poll', path: '/proc/sys/net/core/busy_poll',
				before: '0', candidate: '50', targetRef: null } } };
	}
}
vpe_reset([0.20, 0.10, 0.11, 0.12], [0.01, 0.01, 0.01, 0.01]);
let _vpe_pass = verified_plan_evidence_group({ ..._vpe_anchor, sessionId: 'bench-vpe-runtime-04' });
vpe_check(_vpe_pass.ok === true && length(_vpe_pass.evidence.sessionIds) == 4 &&
	length(_vpe_pass.evidence.warmupSessionIds) == 1 && _vpe_pass.evidence.rewardMean > 0.10 &&
	_vpe_pass.evidence.gates.rewardStable === true,
	'four consecutive attempts exclude warmup and pass stable repeated evidence', _vpe_pass);
vpe_reset([0.20, 0.10, 0.11], [0.01, 0.01, 0.01]);
let _vpe_short = verified_plan_evidence_group(_vpe_anchor);
vpe_check(_vpe_short.ok === false && _vpe_short.error == 'verified-plan-insufficient-repeated-evidence' &&
	_vpe_short.gates.availableAttempts == 3, 'three attempts cannot qualify', _vpe_short);
vpe_reset([0.20, 0.10, 0.11, 0.12], [0.01, 0.01, 0.01, 0.01]);
let _vpe_ids = _vpe_pass.evidence.sessionIds;
_vpe_sessions[_vpe_ids[2]].result.reward = 0.02;
let _vpe_changed = verified_plan_evidence_group(_vpe_anchor, _vpe_ids);
vpe_check(_vpe_changed.ok === false && _vpe_changed.gates?.eachEvaluatedRewardAtLeastMinimum === false,
	'one low evaluated reward fails the whole group', _vpe_changed);
vpe_reset([0.20, 0.10, 0.11, 0.12], [0.01, 0.01, 0.01, -0.03]);
let _vpe_tp = verified_plan_evidence_group(_vpe_anchor, _vpe_pass.evidence.sessionIds);
vpe_check(_vpe_tp.ok === false && _vpe_tp.gates?.noSevereThroughputRegression === false,
	'one severe throughput regression fails the group', _vpe_tp);
vpe_reset([0.20, 0.10, 0.11, 0.12], [0.01, 0.01, 0.01, 0.01]);
_vpe_sessions['bench-vpe-runtime-02'].controlEvidence.methodology.latencyProbe = 'icmp-echo-after-iperf';
let _vpe_after_only = verified_plan_evidence_group(_vpe_anchor, _vpe_pass.evidence.sessionIds);
vpe_check(_vpe_after_only.ok === false && _vpe_after_only.error == 'verified-plan-evidence-attempt-invalid' &&
	_vpe_after_only.gates?.loadedLatencyMethodology === false,
	'post-iperf ICMP cannot qualify a Verified Plan', _vpe_after_only);
vpe_reset([0.20, 0.10, 0.11, 0.12], [0.01, 0.01, 0.01, 0.01]);
_vpe_sessions['bench-vpe-runtime-02'].candidateEvidence.methodology.latencySamples = 3;
let _vpe_few_samples = verified_plan_evidence_group(_vpe_anchor, _vpe_pass.evidence.sessionIds);
vpe_check(_vpe_few_samples.ok === false && _vpe_few_samples.gates?.loadedLatencyMethodology === false,
	'fewer than thirty post-warm-up latency samples cannot qualify', _vpe_few_samples);
vpe_reset([0.20, 0.10, 0.11, 0.12], [0.01, 0.01, 0.01, 0.01]);
_vpe_sessions['bench-vpe-runtime-02'].controlEvidence.methodology.requestedLatencySamples = 40;
let _vpe_wrong_requested = verified_plan_evidence_group(_vpe_anchor, _vpe_pass.evidence.sessionIds);
vpe_check(_vpe_wrong_requested.ok === false && _vpe_wrong_requested.error == 'verified-plan-evidence-attempt-invalid' &&
	_vpe_wrong_requested.gates?.loadedLatencyMethodology === false,
	'Verified Plan requires exactly 50 requested latency samples on both legs', _vpe_wrong_requested);
vpe_reset([0.20, 0.10, 0.11, 0.12], [0.01, 0.01, 0.01, 0.01]);
_vpe_sessions['bench-vpe-runtime-02'].candidateEvidence.methodology.latencyIntervalMs = 100;
let _vpe_wrong_interval = verified_plan_evidence_group(_vpe_anchor, _vpe_pass.evidence.sessionIds);
vpe_check(_vpe_wrong_interval.ok === false && _vpe_wrong_interval.error == 'verified-plan-evidence-attempt-invalid' &&
	_vpe_wrong_interval.gates?.loadedLatencyMethodology === false,
	'Verified Plan requires exactly a 200 ms latency interval on both legs', _vpe_wrong_interval);
vpe_reset([0.20, 0.10, 0.11, 0.12], [0.01, 0.01, 0.01, 0.01]);
_vpe_sessions['bench-vpe-runtime-02'].controlEvidence.methodology.latencySamples = 50;
delete _vpe_sessions['bench-vpe-runtime-02'].controlEvidence.methodology.requestedLatencySamples;
let _vpe_missing_requested = verified_plan_evidence_group(_vpe_anchor, _vpe_pass.evidence.sessionIds);
vpe_check(_vpe_missing_requested.ok === false && _vpe_missing_requested.error == 'verified-plan-evidence-attempt-invalid' &&
	_vpe_missing_requested.gates?.loadedLatencyMethodology === false,
	'Verified Plan rejects missing requestedLatencySamples instead of falling back to observed samples', _vpe_missing_requested);
vpe_reset([0.20, 0.10, 0.11, 0.12], [0.01, 0.01, 0.01, 0.01]);
delete _vpe_sessions['bench-vpe-runtime-02'].controlEvidence.methodology.latencyProbe;
let _vpe_missing_probe = verified_plan_evidence_group(_vpe_anchor, _vpe_pass.evidence.sessionIds);
vpe_check(_vpe_missing_probe.ok === false && _vpe_missing_probe.error == 'verified-plan-evidence-attempt-invalid' &&
	_vpe_missing_probe.gates?.loadedLatencyMethodology === false,
	'Verified Plan rejects a missing latency probe', _vpe_missing_probe);
vpe_reset([0.20, 0.10, 0.11, 0.12], [0.01, 0.01, 0.01, 0.01]);
_vpe_sessions['bench-vpe-runtime-03'].companion.methodology.latencyWarmupDiscardMs = 0;
let _vpe_fingerprint = verified_plan_evidence_group(_vpe_anchor, _vpe_pass.evidence.sessionIds);
vpe_check(_vpe_fingerprint.ok === false && _vpe_fingerprint.error == 'verified-plan-evidence-context-mismatch',
	'a v1/v2 methodology fingerprint boundary invalidates the repeated evidence group', _vpe_fingerprint);
vpe_reset([0.20, 0.10, 0.11, 0.12], [0.01, 0.01, 0.01, 0.01]);
_vpe_transactions['tx-vpe-2'].verification.rollbackReadBack = 'fail';
let _vpe_rb = verified_plan_evidence_group(_vpe_anchor, _vpe_pass.evidence.sessionIds);
vpe_check(_vpe_rb.ok === false && _vpe_rb.error == 'verified-plan-evidence-attempt-invalid',
	'missing one verified rollback fails the group', _vpe_rb);
vpe_reset([0.20, 0.10, 0.11, 0.12, 0.13], [0.01, 0.01, 0.01, 0.01, 0.01]);
_vpe_sessions['bench-vpe-runtime-04'].actionId = 'network.backlog';
_vpe_sessions['bench-vpe-runtime-04'].candidateId = 'network.backlog@other';
let _vpe_other = verified_plan_evidence_group({ ..._vpe_anchor, sessionId: 'bench-vpe-runtime-05' });
vpe_check(_vpe_other.ok === true && _vpe_other.evidence.sessionIds[3] == 'bench-vpe-runtime-05' &&
	index(_vpe_other.evidence.sessionIds, 'bench-vpe-runtime-04') < 0,
	'other candidate history remains isolated while all recent same-candidate runs are retained', _vpe_other);
vpe_reset([0.20, 0.10, 0.11, 0.12], [0.01, 0.01, 0.01, 0.01]);
_vpe_sessions[_vpe_pass.evidence.sessionIds[1]].corePayloadSha256 = 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';
let _vpe_upgrade = verified_plan_evidence_group({ ..._vpe_anchor, sessionId: 'bench-vpe-runtime-04' });
vpe_check(_vpe_upgrade.ok === false && _vpe_upgrade.error == 'verified-plan-evidence-context-mismatch',
	'a Core payload upgrade between attempts invalidates the repeated evidence group', _vpe_upgrade);
/* Plan review projections are read-only, but must not keep offering an Apply
 * action after the underlying grant expired or was paused/revoked without a
 * revision change.  Execution has always rechecked authorization separately. */
verified_plan_transaction_already_restored = function(row) { return false; };
verified_plan_environment_ok = function(content) { return { ok:true }; };
monotonic_ms = function() { return 1000000; };
boot_id = function() { return 'vpe-status-boot'; };
let _vpe_auth = { status:'active', grantId:'grant-vpe', revision:7 };
authorization_status = function() { return {..._vpe_auth}; };
function vpe_status_row(status) {
	let content = { schemaVersion:1, actionId:'network.buffers', targetRef:'sysctl:net.core.rmem_max',
		generatedBootId:'vpe-status-boot', expiresMonotonicMs:2000000,
		authorization:{grantId:'grant-vpe',revision:7} };
	let digest = sha256_json(content);
	return { schemaVersion:1, planId:'plan-' + digest, contentDigest:digest, revision:2,
		status:status, content:content, approval:{grantId:'grant-vpe',authorizationRevision:7},
		appliedBootId:null, leaseExpiresMonotonicMs:null };
}
let _vpe_projection = verified_plan_status_projection(vpe_status_row('approved'));
vpe_check(_vpe_projection.status == 'approved', 'active matching authorization preserves approved plan review', _vpe_projection);
_vpe_auth.status = 'expired';
_vpe_projection = verified_plan_status_projection(vpe_status_row('approved'));
vpe_check(_vpe_projection.status == 'expired' && _vpe_projection.reason == 'authorization-expired',
	'expired authorization is visible on an approved plan without revision change', _vpe_projection);
_vpe_projection = verified_plan_status_projection(vpe_status_row('awaiting_approval'));
vpe_check(_vpe_projection.status == 'expired' && _vpe_projection.reason == 'authorization-expired',
	'expired authorization is visible on an awaiting-approval plan', _vpe_projection);
_vpe_auth.status = 'paused';
_vpe_projection = verified_plan_status_projection(vpe_status_row('approved'));
vpe_check(_vpe_projection.status == 'invalidated' && _vpe_projection.reason == 'authorization-changed-after-approval',
	'paused authorization invalidates approved plan review', _vpe_projection);
_vpe_auth.status = 'revoked';
_vpe_projection = verified_plan_status_projection(vpe_status_row('awaiting_approval'));
vpe_check(_vpe_projection.status == 'invalidated' && _vpe_projection.reason == 'authorization-changed-since-evidence',
	'revoked authorization invalidates awaiting plan review', _vpe_projection);
_vpe_auth = { status:'active', grantId:'grant-replacement', revision:7 };
_vpe_projection = verified_plan_status_projection(vpe_status_row('approved'));
vpe_check(_vpe_projection.status == 'invalidated' && _vpe_projection.reason == 'authorization-changed-after-approval',
	'replacement grant identity invalidates approved plan review at the same revision', _vpe_projection);

print('VERIFIED_PLAN_EVIDENCE_RUNTIME ' + (_vpe_failures ? 'FAIL' : 'PASS') + ' failures=' + _vpe_failures + '\n');
if (_vpe_failures) exit(1);
