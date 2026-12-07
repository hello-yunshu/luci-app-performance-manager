/* Production Core -> real Runtime -> production selector/transaction gate.
 * This fragment is appended to the raw production Core library by
 * build-harness.py. It only replaces ambient providers (filesystem, topology,
 * target and mutation seams); selector, binding and transaction construction
 * remain the shipped Core implementation. The Runtime executable is real and
 * supplied by the CI job at /usr/bin/rill-runtime. */

let _production_failures = 0;
let _production_context_prefix = 'ctx-production-candidate-isolation';
let _production_goal = 'balanced';
let _production_context = `${_production_context_prefix}:goal=${_production_goal}:topology=${topology_generation}`;
let _production_a = { id: 'nic.ring.floor', applyTarget: 'NIC-A', evaluationPaths: [ 'WAN-A' ], affectedPaths: [ 'WAN-A' ], risk: 'safe', executionAuthority: 'safe-direct', available: true, params: { rxFloor: 1024 }, requiredLocks: [ 'netdev:NIC-A' ], applyScope: 'device', requiresCommitConfirm: false };
let _production_b = { id: 'nic.ring.floor', applyTarget: 'NIC-B', evaluationPaths: [ 'WAN-B' ], affectedPaths: [ 'WAN-B' ], risk: 'safe', executionAuthority: 'safe-direct', available: true, params: { rxFloor: 1024 }, requiredLocks: [ 'netdev:NIC-B' ], applyScope: 'device', requiresCommitConfirm: false };

function production_check(condition, label, detail) {
	if (condition) print('PASS  ' + label + '\n');
	else { _production_failures++; print('FAIL  ' + label + '  ' + (detail == null ? '' : sprintf('%.J', detail)) + '\n'); }
}

let _path_wanted = 'path:local-endpoint';
production_check(autonomy_evaluation_path({ evaluationPaths: [ _path_wanted ] }, _path_wanted) == _path_wanted,
	'autonomy accepts string evaluation path IDs');
production_check(autonomy_evaluation_path({ evaluationPaths: [ { id: _path_wanted } ] }, _path_wanted) == _path_wanted,
	'autonomy accepts evaluation path object id');
production_check(autonomy_evaluation_path({ evaluationPaths: [ { pathId: _path_wanted } ] }, _path_wanted) == _path_wanted,
	'autonomy accepts evaluation path object pathId');
production_check(autonomy_evaluation_path({ evaluationPaths: [ null, {}, 7, { id: 7 }, { id: 'other', pathId: _path_wanted } ] }, _path_wanted) == _path_wanted,
	'autonomy skips null malformed and missing path entries safely');
production_check(autonomy_evaluation_path({ evaluationPaths: null }, _path_wanted) == null &&
	autonomy_evaluation_path({}, _path_wanted) == null &&
	autonomy_evaluation_path({ evaluationPaths: _path_wanted }, _path_wanted) == null &&
	autonomy_evaluation_path({ evaluationPaths: { id: _path_wanted } }, _path_wanted) == null,
	'autonomy rejects absent null and non-array evaluation paths safely');
let _malformed_autonomy_task = { taskId: 'test-task' };
let _malformed_autonomy_result = autonomy_start_benchmark(_malformed_autonomy_task,
	{ id: 'network.buffers', evaluationPaths: [ null, {}, 7 ] });
let _nonarray_autonomy_result = autonomy_start_benchmark({ taskId: 'test-task-2' },
	{ id: 'network.buffers', evaluationPaths: _path_wanted });
production_check(_malformed_autonomy_result.status == 'waiting_endpoint' &&
	_malformed_autonomy_result.blockers?.[0]?.code == 'compatible_benchmark_path_unavailable' &&
	_malformed_autonomy_result.benchmarkSessionId == null &&
	_nonarray_autonomy_result.status == 'waiting_endpoint' && _nonarray_autonomy_result.benchmarkSessionId == null,
	'autonomy safely waits on malformed and non-array paths without creating a session');

/* Exercise production evidence/stop gates against actual Core journal files.
 * This is a Core logic regression harness, not endpoint/runtime acceptance. */
let _loopback_stop_sid='loopback-stop-regression-12345678';
ensure_dir(`${state_dir()}/benchmarks`);
ensure_dir(`${persist_dir()}/autonomy`);
json_write(benchmark_path(_loopback_stop_sid),{
	sessionId:_loopback_stop_sid,state:'awaiting_control',executionSource:'autonomy',userInitiated:false,
	autonomyTaskId:'task-loopback-stop-regression',evaluationSemantics:'local',evaluationPath:'path:local-endpoint',
	authorization:{grantId:'grant-loopback-test',revision:4},benchmarkLock:{domain:'endpoint-regression-domain'}
});
let _ordinary_auto_phase=benchmark_start({phase:'control',sessionId:_loopback_stop_sid,evidence:{sessionId:_loopback_stop_sid,phase:'control'}});
production_check(_ordinary_auto_phase.error=='autonomous-endpoint-lease-required',
	'ordinary benchmark_start cannot submit autonomous phase evidence',_ordinary_auto_phase);
json_write(autonomy_task_path(),{
	schemaVersion:AUTONOMY_TASK_SCHEMA_VERSION,taskId:'task-loopback-stop-regression',revision:1,
	status:'waiting_endpoint',stage:'baseline',summary:'test',topologySignature:'test',authorizationRevision:4,
	authorizationGrantId:'grant-loopback-test',createdBootId:boot_id(),createdMonotonicMs:1,
	updatedMonotonicMs:1,blockers:[],requestHistory:[],benchmarkSessionId:_loopback_stop_sid,
	benchmarkTransactionId:null
});
loopback_endpoint_workers[_loopback_stop_sid]={pid:1,stopping:false};
let _pending_stop=autonomy_task_control({operation:'pause',taskId:'task-loopback-stop-regression',
	expectedRevision:1,requestId:'loopback-stop-request-123456'});
production_check(_pending_stop.ok===true && _pending_stop.pending===true && _pending_stop.task.status=='stopping' &&
	_pending_stop.task.benchmarkSessionId==_loopback_stop_sid &&
	json_read(benchmark_path(_loopback_stop_sid),null)?.endpointStopRequested===true,
	'Core keeps task/session linked and pending until worker exit is acknowledged',_pending_stop);
let _stop_session=json_read(benchmark_path(_loopback_stop_sid),null);
_stop_session.state='stopped'; _stop_session.result={validated:false,error:'stopped-by-user',rollback:'not-needed'};
json_write(benchmark_path(_loopback_stop_sid),_stop_session);
delete loopback_endpoint_workers[_loopback_stop_sid];
let _stop_finalized=autonomy_task_finalize_pending_endpoint_stop(_loopback_stop_sid);
production_check(_stop_finalized.ok===true && _stop_finalized.task.status=='paused' &&
	_stop_finalized.task.benchmarkSessionId==null,
	'Core only finalizes pause after verified session stop callback state',_stop_finalized);
fs.unlink(benchmark_path(_loopback_stop_sid)); fs.unlink(autonomy_task_path());

let _production_cfg = cfg;
cfg = function(key, fallback) {
	if (key == 'runtime.enabled') return '1';
	if (key == 'runtime.binary') return '/usr/bin/rill-runtime';
	if (key == 'runtime.state_file') return '/tmp/pm-production-runtime/runtime-state.json';
	if (key == 'main.persistent_dir') return '/tmp/pm-production';
	if (key == 'main.state_dir') return '/tmp/pm-production-state';
	if (key == 'main.profile') return 'recommended';
	if (key == 'main.goal') return _production_goal;
	return _production_cfg(key, fallback);
};

candidate_actions = function() { return [ _production_a, _production_b ]; };
target_refs = function() { return [
	{ stableId: 'NIC-A', runtimeName: 'eth-a', driver: 'fixture', targetRef: 'NIC-A' },
	{ stableId: 'NIC-B', runtimeName: 'eth-b', driver: 'fixture', targetRef: 'NIC-B' }
]; };
resolve_target = function(stable_id) { for (let ref in target_refs()) if (ref.stableId == stable_id) return ref; return null; };
primary_path = function(path_id) { return { id: path_id ?? 'path:lan-to-wan', routeIdentity: 'route-fixture', routeResolved: true, routeProvider: 'ip-full+rtnl-events', workloadClass: [ 'plain_forwarding' ], wanInterface: path_id == 'WAN-B' ? 'wan-b' : 'wan-a', targetRefs: [ path_id == 'WAN-B' ? 'NIC-B' : 'NIC-A' ], underlayChain: [ path_id == 'WAN-B' ? 'eth-b' : 'eth-a' ] }; };
rill_context_scope = function(paths) { return { pathId: 'path-scope-fixture', routeIdentity: 'route-fixture', rows: [ 'WAN-A|route-fixture', 'WAN-B|route-fixture' ] }; };
rill_context_key_build = function(profile, capability_hash, topology_gen, path_id, route_identity, workload_class, integration_fingerprint, goal_id) {
	return `${_production_context_prefix}:goal=${goal_id}:topology=${topology_gen}`;
};
capabilities = function() { return { schemaVersion: 2, capabilities: [] }; };
topology = function() { return { schemaVersion: 1, topologyGeneration: 1, paths: [ primary_path('WAN-A'), primary_path('WAN-B') ] }; };
integration_state = function() { return { openclash: false, passwall: false, homeproxy: false, sqm: false, qosify: false, mwan3: false, pbr: false, transparentProxy: false }; };
integration_fingerprint = function() { return 'integration-fixture'; };
telemetry_snapshot = function() { return { monotonicMs: monotonic_ms(), bootId: boot_id(), topologyGeneration: 1, trafficUtilization: 0, ppsPressure: 0, dropErrorPressure: 0, cpuBusyInterval: 0.25, softirqPressure: 0, queuePressure: 0, memoryPressure: 0, pathFeatures: { 'WAN-A': { available: true, trafficUtilization: 1.0, ppsPressure: 1.0, dropErrorPressure: 1.0 }, 'WAN-B': { available: true, trafficUtilization: 0.0, ppsPressure: 0.0, dropErrorPressure: 0.0 } } }; };
goal = function() { return _production_goal; };
system_guard = function() { return { pass: true, reasons: [], health: {} }; };
compatibility = function() { return { allowed: true, blockers: [], warnings: [] }; };
let _production_ring = { rxCurrent: 512, txCurrent: 512, rxMax: 4096, txMax: 4096 };
ring_snapshot = function() { return { rxCurrent: _production_ring.rxCurrent, txCurrent: _production_ring.txCurrent, rxMax: _production_ring.rxMax, txMax: _production_ring.txMax }; };
ring_apply = function(ref, params) {
	if (params.rxFloor != null) _production_ring.rxCurrent = params.rxFloor;
	if (params.txFloor != null) _production_ring.txCurrent = params.txFloor;
	return { rc: 0, out: '' };
};
ring_restore = function(ref, snap) {
	if (snap.rxCurrent != null) _production_ring.rxCurrent = snap.rxCurrent;
	if (snap.txCurrent != null) _production_ring.txCurrent = snap.txCurrent;
	return { rc: 0, out: '' };
};
ring_matches = function() { return true; };
link_ok = function() { return true; };
persist_ring_policy = function() { return true; };

/* Exercise the production interval gate directly.  These are counter
 * windows, not a Python reimplementation: zero deltas and counter resets
 * must never become measured zero CPU or a usable reward. */
let _cpu_valid = cpu_interval({ total: 100, idle: 60 }, { total: 120, idle: 70 });
let _cpu_zero_delta = cpu_interval({ total: 100, idle: 60 }, { total: 100, idle: 60 });
let _cpu_reset = cpu_interval({ total: 100, idle: 60 }, { total: 90, idle: 50 });
production_check(_cpu_valid.valid === true && _cpu_valid.busyInterval == 0.5, 'CPU interval accepts positive counter window', _cpu_valid);
production_check(_cpu_zero_delta.valid === false, 'CPU interval rejects zero counter delta', _cpu_zero_delta);
production_check(_cpu_reset.valid === false, 'CPU interval rejects counter reset', _cpu_reset);
let _invalid_cpu_reward = build_reward('balanced',
	{ bitsPerSecond: 100, latencyMedianMs: 10, latencyP95Ms: 20 },
	{ bitsPerSecond: 110, latencyMedianMs: 9, latencyP95Ms: 18 },
	{ cpuBusyInterval: 0, cpuWindowValid: false, health: { cpu: { busyPct: 0.1 } } },
	{ cpuBusyInterval: 0.8, cpuWindowValid: true }, false);
production_check(_invalid_cpu_reward.validated === false && _invalid_cpu_reward.components.cpuEfficiency == null && _invalid_cpu_reward.components.cpuBusyInterval.control == null,
	'CPU invalid window fails closed without cumulative fallback', _invalid_cpu_reward);

let _production_stats_a = { candidateId: smart_candidate_identity(_production_a), businessActionId: 'nic.ring.floor', attemptCount: 0, successCount: 0, failureCount: 0, rollbackCount: 0, validatedOutcomeCount: 0, recentRewards: [], recentRewardMean: 0, negativeStreak: 0, lastExecution: null, cooldownUntil: 0, cooldownReason: null };
let _production_stats_b = { candidateId: smart_candidate_identity(_production_b), businessActionId: 'nic.ring.floor', attemptCount: 0, successCount: 0, failureCount: 0, rollbackCount: 0, validatedOutcomeCount: 0, recentRewards: [], recentRewardMean: 0, negativeStreak: 0, lastExecution: null, cooldownUntil: 0, cooldownReason: null };
let _production_actions = {};
_production_actions[_production_stats_a.candidateId] = _production_stats_a;
_production_actions[_production_stats_b.candidateId] = _production_stats_b;
let _production_contexts = {};
_production_contexts[_production_context] = { goal: 'balanced', validatedSamples: 8, ewmaReward: 0.4, rewardMean: 0.4, rewardM2: 0, recentRewards: [ 0.4 ], drifted: false, driftRecoverySamples: 0, actions: _production_actions };
smart_state_save({ schemaVersion: 3, contexts: _production_contexts });

let _production_observed = rill_observe('conservative');
production_check(_production_observed.ok === true, 'production Core observe reaches real Runtime', _production_observed);
/* A selector-mode change is independent of goal/topology/contextKey. The
 * read-only LuCI recommendations projection must invalidate the old mode's
 * advisory before returning learnedAdvisory (without doing another Observe). */
if (_production_observed.ok === true) {
	let _saved_active_mode = active_selector_mode;
	let _saved_packet_capability = packet_steering_capability;
	let _saved_port_capacity = port_capacity_capability;
	let _saved_benchmark_catalog = benchmark_catalog;
	let _saved_advisory_projection_fixture = rill_advisory;
	let _projection_mode = 'assisted';
	active_selector_mode = function() { return _projection_mode; };
	packet_steering_capability = function() { return { availability: 'unavailable', evidence: [] }; };
	port_capacity_capability = function() { return { evidence: [] }; };
	benchmark_catalog = function() { return []; };
	let _mode_projection = recommendations(false);
	production_check(length(_mode_projection.learnedAdvisory ?? []) == 0 &&
		_mode_projection.rillObservation == null,
		'read-only recommendations hide advisory after selector mode changes', _mode_projection);
	/* The mode change above is a temporary harness seam, not persistent config;
	 * restore the still-valid conservative fixture for the normal Core path. */
	rill_advisory = _saved_advisory_projection_fixture;
	active_selector_mode = _saved_active_mode;
	packet_steering_capability = _saved_packet_capability;
	port_capacity_capability = _saved_port_capacity;
	benchmark_catalog = _saved_benchmark_catalog;
}
else production_check(false, 'selector-mode projection regression requires a real Runtime advisory', _production_observed);
let _production_selection = select_smart_action('conservative', candidate_actions(), smart_selector_context());

/* Reproduce the runtime-discovered stale-advisory case against the actual
 * production benchmark_start entrypoint. The decision is real and bound to
 * the current goal/context. Change only the disposable harness UCI goal, then
 * verify rejection happens before a session or lock can be created. */
if (_production_observed.ok === true && _production_observed.decisionId) {
	let _saved_goal = _production_goal;
	let _saved_provider_plan = benchmark_provider_plan;
	let _saved_authorization_record = authorization_record;
	let _saved_authorization_allows = authorization_allows;
	_production_goal = 'latency';
	benchmark_provider_plan = function() { return { ok: true, kind: 'sysctl', resource: 'sysctl:test', path: '/proc/sys/net/core/test', before: '1', candidate: '2' }; };
	authorization_record = function() { return { grantId: 'fixture-grant', revision: 1, mode: 'smart_approval', status: 'active', bootId: boot_id(), expiresMonotonicMs: monotonic_ms() + 60000, scopes: [ 'temporary_experiments' ] }; };
	authorization_allows = function() { return true; };
	let _stale_sessions_before = benchmark_list();
	let _stale_locks_before = lock_list();
	let _stale_begin = benchmark_start({ phase: 'begin', actionId: 'tcp.cc', pathId: 'path:local-endpoint',
		measurementClass: 'controlled_ab', executionSource: 'benchmark-rill', decisionId: _production_observed.decisionId });
	/* If the guard regresses and a session is accepted, stop it immediately
	 * without sending endpoint evidence, so the harness never applies a provider. */
	if (_stale_begin.ok === true && _stale_begin.session?.sessionId)
		benchmark_stop(_stale_begin.session.sessionId);
	let _stale_mismatches = _stale_begin.contextMismatches ?? {};
	production_check(_stale_begin.ok === false && _stale_begin.error == 'rill-decision-context-mismatch' &&
		_stale_mismatches.candidateId === true && _stale_mismatches.goal === true && _stale_mismatches.contextKey === true &&
		_stale_begin.session == null && benchmark_list().length == _stale_sessions_before.length && lock_list().length == _stale_locks_before.length,
		'production benchmark_start rejects real Rill decision after goal/context shift before session or lock', _stale_begin);
	_production_goal = _saved_goal;
	benchmark_provider_plan = _saved_provider_plan;
	authorization_record = _saved_authorization_record;
	authorization_allows = _saved_authorization_allows;
}
else production_check(false, 'stale-context regression requires a real accepted Core Runtime decision', _production_observed);

let _production_action = null, _production_result = { ok: false, reason: 'candidate-not-approved' }, _production_tx = {};
if (_production_selection.source == 'rill') {
	production_check(_production_selection.selectedCandidateId == smart_candidate_identity(_production_b), 'confident Runtime decision selects candidate B', _production_selection);
	production_check(_production_selection.selectedActionId == 'nic.ring.floor', 'production selector preserves businessActionId', _production_selection);
	_production_action = smart_selector_action(_production_selection, candidate_actions());
	production_check(_production_action?.applyTarget == 'NIC-B' && (_production_action?.evaluationPaths ?? [])[0] == 'WAN-B', 'selected production action binds target and path B', _production_action);
	_production_result = apply_action({ actionId: 'nic.ring.floor', target: 'NIC-B', executionSource: 'rill-advisory', decisionId: _production_selection.decisionId });
	_production_tx = _production_result.transaction ?? {};
	production_check(_production_result.ok === true, 'production transaction completes through Core safety path', _production_result);
	production_check(_production_tx.candidateId == smart_candidate_identity(_production_b), 'transaction carries exact candidateId B', _production_tx);
	production_check(_production_tx.businessActionId == 'nic.ring.floor' && _production_tx.actionId == 'nic.ring.floor', 'transaction preserves business action separately', _production_tx);
	production_check(_production_tx.applyTarget == 'NIC-B', 'transaction carries applyTarget B', _production_tx);
	production_check((_production_tx.evaluationPaths ?? [])[0] == 'WAN-B', 'transaction carries evaluation path B', _production_tx);
}
else {
	production_check(_production_selection.selectedActionId == 'pm.noop' && _production_selection.source == 'core-fallback', 'Core fails closed to NOOP for an unvalidated low-confidence Runtime observation', _production_selection);
	production_check(index([ 'rill-warming', 'confidence-below-policy' ], _production_selection.reason) >= 0, 'low-confidence Runtime observation remains unapproved', _production_selection);
	production_check(_production_action == null && _production_result.ok === false, 'no transaction is created without a validated Runtime decision', { action: _production_action, result: _production_result });
}
let _production_after = smart_context_stats(_production_context, smart_candidate_identity(_production_b), false).stats;
let _production_other = smart_context_stats(_production_context, smart_candidate_identity(_production_a), false).stats;
production_check((_production_after?.successCount ?? 0) == (_production_selection.source == 'rill' ? 1 : 0) && (_production_other?.successCount ?? 0) == 0, 'candidate success history remains isolated', { selected: _production_after, other: _production_other });

/* Reproduce package post-install timing: boot may persist a missing-required-
 * components task before the package manager commits the all-in-one package.
 * The bounded startup recheck must leave an unchanged blocker write-free, then
 * recover to an explicit wait state once the profile sees the package. */
let _saved_readiness_analysis=analysis_report, _saved_readiness_topology=topology;
let _saved_readiness_targets=target_refs, _saved_readiness_candidates=candidate_actions;
let _saved_readiness_auth=authorization_record, _saved_readiness_auth_allows=authorization_allows;
let _readiness_missing=['performance-manager','luci-app-performance-manager'];
topology=function(){return {schemaVersion:1,topologyGeneration:topology_generation,interfaces:[],devices:[],paths:[]};};
target_refs=function(){return [];}; candidate_actions=function(){return [];};
authorization_record=function(){return null;}; authorization_allows=function(){return false;};
analysis_report=function(){return {confidence:'high',guard:{pass:true,reasons:[],health:{}},
	profile:{targetMatched:true,missingRequiredPackages:_readiness_missing,missingCapabilities:[],
		missingCommands:[],missingRecommendedPackages:[],missingConditionalPackages:[]},
	recommendations:{benchmarkActions:[]}};};
let _readiness_auth=authorization_status(), _readiness_topology=topology();
let _readiness_auth_signature=stable_list_hash('authorization-v1',[
	_readiness_auth.mode ?? '',_readiness_auth.status ?? '',join(',',_readiness_auth.scopes ?? []),
	join(',',_readiness_auth.actionIds ?? []),join(',',_readiness_auth.targetRefs ?? []),_readiness_auth.expiresMonotonicMs ?? ''
]);
let _readiness_missing_task={schemaVersion:AUTONOMY_TASK_SCHEMA_VERSION,taskId:'startup-readiness-regression',revision:1,
	status:'blocked',stage:'prepare_environment',trigger:'boot',createdBootId:boot_id(),createdMonotonicMs:monotonic_ms(),
	updatedBootId:boot_id(),updatedMonotonicMs:monotonic_ms(),topologyGeneration:topology_generation,
	topologySignature:topology_signature(_readiness_topology),authorizationRevision:0,
	authorizationSignature:_readiness_auth_signature,authorizationStatus:'not-granted',authorizationGrantId:null,
	summary:'Required Performance Manager components are missing.',blockers:[{code:'required_components_missing',packages:_readiness_missing}],
	discovery:{targetCount:0,pathCount:0,candidateCount:0,confidence:'high'},requestHistory:[],lastRequestId:null};
json_write(autonomy_task_path(),_readiness_missing_task);
let _readiness_locks_before=lock_list(), _readiness_sessions_before=benchmark_list();
let _readiness_still_missing=autonomy_startup_readiness_recheck();
production_check(_readiness_still_missing.revision==1 && _readiness_still_missing.status=='blocked' &&
	sha256_json(_readiness_still_missing.blockers)==sha256_json(_readiness_missing_task.blockers),
	'startup readiness recheck keeps unchanged missing components blocked without revision churn',_readiness_still_missing);
_readiness_missing=[];
let _readiness_recovered=autonomy_startup_readiness_recheck();
production_check(_readiness_recovered.revision==2 && _readiness_recovered.status=='waiting_endpoint' &&
	_readiness_recovered.authorizationStatus=='not-granted' && _readiness_recovered.benchmarkSessionId==null &&
	benchmark_list().length==_readiness_sessions_before.length && lock_list().length==_readiness_locks_before.length,
	'startup readiness recovery notices installed all-in-one package without grant or benchmark side effects',_readiness_recovered);
fs.unlink(autonomy_task_path());
analysis_report=_saved_readiness_analysis; topology=_saved_readiness_topology;
target_refs=_saved_readiness_targets; candidate_actions=_saved_readiness_candidates;
authorization_record=_saved_readiness_auth; authorization_allows=_saved_readiness_auth_allows;

/* Exercise the autonomous entrypoint with a precisely registered benchmark
 * decision. The provider remains disposable, and no endpoint evidence is
 * submitted, so this verifies reservation/session construction only. */
let _saved_autonomy_goal = _production_goal;
let _saved_autonomy_plan = benchmark_provider_plan;
let _saved_autonomy_endpoint = benchmark_endpoint_capability;
let _saved_autonomy_auth_record = authorization_record;
let _saved_autonomy_auth_allows = authorization_allows;
_production_goal = 'balanced';
authorization_record = function() { return { grantId:'fixture-autonomy-grant', revision:4, mode:'smart_approval', status:'active',
	bootId:boot_id(), expiresMonotonicMs:monotonic_ms()+60000, scopes:['temporary_experiments'] }; };
authorization_allows = function(scope) { return scope=='temporary_experiments'; };
benchmark_endpoint_capability = function() { return {ok:false,reason:'loopback-endpoint-package-or-tools-missing'}; };
let _unavailable_benchmarks_before=benchmark_list(), _unavailable_locks_before=lock_list();
let _unavailable_domain_lock_before=json_read(benchmark_lock_path('benchmark:global'),null);
let _unavailable_endpoint_task = autonomy_start_benchmark({ taskId:'fixture-no-endpoint-task',
	authorizationGrantId:'fixture-autonomy-grant',authorizationRevision:4 },
	{ id:'network.buffers', evaluationPaths:[ 'path:local-endpoint' ] }, null);
production_check(_unavailable_endpoint_task.status == 'waiting_endpoint' &&
	_unavailable_endpoint_task.blockers?.[0]?.code == 'loopback_endpoint_unavailable' &&
	_unavailable_endpoint_task.blockers?.[0]?.reason == 'loopback-endpoint-package-or-tools-missing' &&
	benchmark_list().length == _unavailable_benchmarks_before.length && lock_list().length == _unavailable_locks_before.length &&
	sha256_json(json_read(benchmark_lock_path('benchmark:global'),null)) == sha256_json(_unavailable_domain_lock_before),
	'autonomy stays waiting before Observe/session/lock when no endpoint runner is installed', _unavailable_endpoint_task);
benchmark_provider_plan = function() { return { ok: true, kind: 'sysctl', resource: 'sysctl:autonomy-test', path: '/proc/sys/net/ipv4/tcp_congestion_control', before: 'cubic', candidate: 'bbr' }; };
benchmark_endpoint_capability = function(semantics, path_id) { return semantics == 'local' && path_id == 'path:local-endpoint' ? { ok:true, kind:'loopback' } : { ok:false, state:'unavailable' }; };
authorization_record = function() { return { grantId: 'fixture-autonomy-grant', revision: 4, mode: 'smart_approval', status: 'active', bootId: boot_id(), expiresMonotonicMs: monotonic_ms() + 60000, scopes: [ 'temporary_experiments' ] }; };
authorization_allows = function() { return true; };
let _autonomy_contract = benchmark_action_contract('network.buffers', 'path:local-endpoint', benchmark_provider_plan());
let _autonomy_identity = smart_candidate_identity(_autonomy_contract);
let _autonomy_context = smart_selector_context_for_mode('assisted');
let _autonomy_decision_id = 'autonomy-fixture-decision';
let _autonomy_payload = { contextKey: _autonomy_context.contextKey, goal: _autonomy_context.goal,
	topologyGeneration: _autonomy_context.topologyGeneration, selectorMode: 'assisted',
	availableActions: [ { id: _autonomy_identity, actionId: 'network.buffers', executionAuthority: 'benchmark' } ] };
let _autonomy_binding = rill_binding_register(_autonomy_payload,
	{ decisionId: _autonomy_decision_id, stateGeneration: 1,
		recommendation: { actionId: _autonomy_identity, confidence: 0.9 } });
let _autonomy_started = benchmark_start({ phase: 'begin', actionId: 'network.buffers', pathId: 'path:local-endpoint',
	measurementClass: 'controlled_ab', executionSource: 'autonomy', decisionId: _autonomy_decision_id },
	{ taskId: 'fixture-autonomy-task', authorizationGrantId: 'fixture-autonomy-grant', authorizationRevision: 4 });
let _autonomy_session = _autonomy_started.session ?? {};
let _autonomy_journal = json_read(rill_execution_path(_autonomy_decision_id), null);
let _autonomy_lock = json_read(benchmark_lock_path('benchmark:global'), null);
production_check(_autonomy_binding != null && _autonomy_started.ok === true &&
	_autonomy_session.executionSource == 'autonomy' && _autonomy_session.autonomyTaskId == 'fixture-autonomy-task' &&
	_autonomy_session.authorization?.grantId == 'fixture-autonomy-grant' && _autonomy_session.authorization?.revision == 4 &&
	_autonomy_session.rillDecision?.decisionId == _autonomy_decision_id && _autonomy_session.rillDecision?.ownerId == _autonomy_session.sessionId &&
	_autonomy_journal?.executionState == 'reserved' && _autonomy_journal?.ownerId == _autonomy_session.sessionId &&
	_autonomy_journal?.mutationStarted === false,
	'autonomy reserves the exact benchmark decision before creating its task/grant-bound session',
	{ started: _autonomy_started, journal: _autonomy_journal });
production_check(_autonomy_lock != null && _autonomy_lock.domain == 'benchmark:global',
	'autonomy reservation creates one held endpoint session/lock without applying a provider',
	{ started:_autonomy_started, session:_autonomy_session, lock:_autonomy_lock });
if (_autonomy_session.sessionId) benchmark_stop(_autonomy_session.sessionId);
_production_goal = _saved_autonomy_goal;
benchmark_provider_plan = _saved_autonomy_plan;
benchmark_endpoint_capability = _saved_autonomy_endpoint;
authorization_record = _saved_autonomy_auth_record;
authorization_allows = _saved_autonomy_auth_allows;

print('PRODUCTION_CORE_EVIDENCE ' + sprintf('%.J', { candidateA: smart_candidate_identity(_production_a), candidateB: smart_candidate_identity(_production_b), runtimeSelectedCandidateId: _production_selection.selectedCandidateId, coreSelectedCandidateId: _production_selection.selectedCandidateId, businessActionId: _production_selection.selectedActionId, transactionCandidateId: _production_tx.candidateId, transactionApplyTarget: _production_tx.applyTarget, transactionEvaluationPaths: _production_tx.evaluationPaths, selectionSource: _production_selection.source, selectionReason: _production_selection.reason, confidence: _production_selection.confidence, decisionId: _production_selection.decisionId, observationAccepted: _production_observed.ok === true, verdict: _production_failures == 0 ? 'PASS' : 'FAIL' }) + '\n');
if (_production_failures > 0) exit(1);
exit(0);
