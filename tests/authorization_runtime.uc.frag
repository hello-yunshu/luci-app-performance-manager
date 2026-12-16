let _auth_failures = 0;
let _auth_now = 10000;
let _auth_boot = 'authorization-runtime-boot';
let _auth_cfg = cfg;
cfg = function(key, fallback) {
	if (key == 'main.persistent_dir') return '/tmp/pm-authorization-runtime';
	if (key == 'main.state_dir') return '/tmp/pm-authorization-runtime-state';
	if (key == 'main.automation') return 'conservative';
	return _auth_cfg(key, fallback);
};
boot_id = function() { return _auth_boot; };
monotonic_ms = function() { return _auth_now; };

function auth_check(condition, label, detail) {
	if (condition) print('PASS ' + label + '\n');
	else { _auth_failures++; print('FAIL ' + label + ' ' + sprintf('%.J', detail) + '\n'); }
}

let _auth_initial = authorization_status();
auth_check(_auth_initial.status == 'not-granted' && _auth_initial.mode == 'smart_approval',
	'fresh install has no inferred grant', _auth_initial);
auth_check(_auth_initial.legacyConfigurationDetected === true,
	'legacy conservative setting is reported without granting authority', _auth_initial);

let _auth_long_approval = authorization_grant({ mode: 'smart_approval', scopes: [ 'temporary_experiments' ],
	actionIds: [], targetRefs: [], durationSeconds: 2592000, expectedRevision: 0, requestId: 'request-long-approval-denied-01' });
auth_check(_auth_long_approval.error == 'invalid-authorization-duration' && authorization_status().revision == 0,
	'Smart Approval rejects a long-lived grant without changing authorization state', _auth_long_approval);

let _auth_smart = authorization_grant({ mode: 'smart_approval', scopes: [ 'temporary_experiments' ],
	actionIds: [], targetRefs: [], durationSeconds: 1800, expectedRevision: 0, requestId: 'request-smart-approval-0001' });
auth_check(_auth_smart.ok === true && _auth_smart.authorization.status == 'active' &&
	match(_auth_smart.authorization.grantId, /^grant-[0-9a-f]{8}-1$/),
	'explicit Smart Approval grant persists with an eight-hex identity', _auth_smart);
let _auth_record = authorization_record();
auth_check(_auth_record.lastChangeMonotonicMs == _auth_record.grantedMonotonicMs &&
	_auth_record.constraints.source == 'luci-explicit-user-grant',
	'persisted grant matches the formal authorization schema', _auth_record);
auth_check(!authorization_allows('policy_auto_apply', 'smart_autopilot'),
	'Smart Approval cannot authorize autonomous policy application', authorization_status());
auth_check(!authorization_allows('active_network_tests', null),
	'active network tests remain blocked unless separately authorized', authorization_status());
_auth_boot = 'authorization-runtime-rebooted';
auth_check(!authorization_allows('temporary_experiments', null) && authorization_status().status == 'expired',
	'reboot invalidates the previous boot-bound grant', authorization_status());
_auth_boot = 'authorization-runtime-boot';
let _auth_forbidden = authorization_grant({ mode: 'smart_approval', scopes: [ 'policy_auto_apply' ],
	actionIds: [], targetRefs: [], durationSeconds: 3600, expectedRevision: 1, requestId: 'request-forbidden-approval-0001' });
auth_check(_auth_forbidden.error == 'smart-approval-cannot-grant-autonomous-policy-apply',
	'Smart Approval rejects policy scope', _auth_forbidden);
let _auth_network = authorization_grant({ mode: 'smart_approval',
	scopes: [ 'temporary_experiments', 'active_network_tests' ], actionIds: [], targetRefs: [],
	durationSeconds: 1800, expectedRevision: 1, requestId: 'request-network-test-scope-0001' });
auth_check(_auth_network.ok === true && authorization_allows('active_network_tests', null),
	'active network tests require and accept a separate explicit scope', _auth_network);

let _auth_task_id = 'task-runtime-bridge-0001', _auth_session_id = 'bench-runtime-bridge-0001';
let _auth_bridge_task = {
	schemaVersion: 1, taskId: _auth_task_id, revision: 1, status: 'waiting_endpoint', stage: 'baseline',
	trigger: 'runtime-test', createdBootId: boot_id(), createdMonotonicMs: _auth_now,
	updatedBootId: boot_id(), updatedMonotonicMs: _auth_now, topologyGeneration: 1,
	topologySignature: 'bridge-topology', authorizationRevision: _auth_network.authorization.revision,
	authorizationSignature: 'bridge-grant', authorizationStatus: 'active',
	authorizationGrantId: _auth_network.authorization.grantId, summary: 'Waiting for endpoint evidence.',
	blockers: [], discovery: { targetCount: 0, pathCount: 1, candidateCount: 1, confidence: 'high' },
	requestHistory: [], lastRequestId: null, benchmarkSessionId: _auth_session_id,
	benchmarkTransactionId: null, benchmarkSessionHistory: [], candidateActionId: 'fastpath.software_flow_offload',
	candidatePathId: 'path:lan-to-wan', verifiedPlanId: null, planContentDigest: null
};
let _auth_bridge_session = {
	schemaVersion: 2, sessionId: _auth_session_id, state: 'awaiting_control',
	autonomyTaskId: _auth_task_id, executionSource: 'autonomy', userInitiated: false,
	actionId: 'fastpath.software_flow_offload', evaluationPath: 'path:lan-to-wan',
	authorization: { grantId: _auth_network.authorization.grantId, revision: _auth_network.authorization.revision },
	benchmarkLock: { domain: 'benchmark:global', sessionId: _auth_session_id }, transactionId: null
};
json_write(autonomy_task_path(), _auth_bridge_task);
json_write(benchmark_path(_auth_session_id), _auth_bridge_session);
let _auth_bridge_baseline = autonomy_reconcile_benchmark_task(_auth_session_id);
auth_check(_auth_bridge_baseline.ok === true && _auth_bridge_baseline.task.stage == 'baseline' &&
	_auth_bridge_baseline.task.benchmarkSessionId == _auth_session_id,
	'Core task binds the persisted control-evidence stage', _auth_bridge_baseline);
_auth_bridge_session.state = 'candidate_applied'; _auth_bridge_session.transactionId = 'tx-runtime-bridge-0001';
json_write(benchmark_path(_auth_session_id), _auth_bridge_session);
let _auth_bridge_candidate = autonomy_reconcile_benchmark_task(_auth_session_id);
auth_check(_auth_bridge_candidate.ok === true && _auth_bridge_candidate.task.stage == 'candidate_measure' &&
	_auth_bridge_candidate.task.benchmarkTransactionId == 'tx-runtime-bridge-0001',
	'Core task advances only from persisted candidate transaction state', _auth_bridge_candidate);
_auth_bridge_session.state = 'completed'; _auth_bridge_session.result = { validated: false, reward: -0.04, rolledBack: true };
json_write(benchmark_path(_auth_session_id), _auth_bridge_session);
let _auth_bridge_negative = autonomy_reconcile_benchmark_task(_auth_session_id);
auth_check(_auth_bridge_negative.ok === true && _auth_bridge_negative.task.status == 'blocked' &&
	_auth_bridge_negative.task.blockers[0].code == 'benchmark_evidence_not_positive' &&
	_auth_bridge_negative.task.verifiedPlanId == null,
	'negative benchmark evidence blocks promotion and creates no plan', _auth_bridge_negative);

let _auth_real_topology = topology, _auth_real_plan_status = verified_plan_status, _auth_real_benchmark_start = benchmark_start;
topology = function() { return { interfaces: [], devices: [], paths: [] }; };
let _auth_periodic_plan_calls = 0, _auth_periodic_benchmark_starts = 0;
verified_plan_status = function(msg) {
	_auth_periodic_plan_calls++;
	return { found: true, plan: { planId: msg.planId, revision: 7, status: 'awaiting_approval' } };
};
benchmark_start = function(msg) { _auth_periodic_benchmark_starts++; return { ok: true, session: { sessionId: 'bench-should-not-start' } }; };
let _auth_periodic = authorization_status(), _auth_periodic_topology = topology();
let _auth_plan_digest = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', _auth_plan_id = `plan-${_auth_plan_digest}`;
let _auth_plan_task = {
	schemaVersion: 1, taskId: 'task-runtime-plan-live-0001', revision: 4, status: 'plan_ready', stage: 'plan_ready',
	trigger: 'runtime-test', createdBootId: boot_id(), createdMonotonicMs: _auth_now,
	updatedBootId: boot_id(), updatedMonotonicMs: _auth_now, topologyGeneration: 1,
	topologySignature: topology_signature(_auth_periodic_topology), authorizationRevision: _auth_periodic.revision,
	authorizationSignature: stable_list_hash('authorization-v1', [ _auth_periodic.mode ?? '', _auth_periodic.status ?? '',
		join(',',_auth_periodic.scopes ?? []),join(',',_auth_periodic.actionIds ?? []),join(',',_auth_periodic.targetRefs ?? []),
		_auth_periodic.expiresMonotonicMs ?? '' ]), authorizationStatus: _auth_periodic.status,
	authorizationGrantId: _auth_periodic.grantId, summary: 'A Verified Plan is awaiting explicit user approval; the task will not launch another experiment.',
	blockers: [], discovery: { targetCount: 0, pathCount: 1, candidateCount: 1, confidence: 'high' },
	requestHistory: [], lastRequestId: null, benchmarkSessionId: 'bench-plan-evidence-0001',
	benchmarkTransactionId: 'tx-plan-evidence-0001', benchmarkSessionHistory: [],
	candidateActionId: 'fastpath.software_flow_offload', candidatePathId: 'path:lan-to-wan',
	verifiedPlanId: _auth_plan_id, planContentDigest: _auth_plan_digest, verifiedPlanStatus: 'awaiting_approval',
	verifiedPlanRevision: 7, verifiedPlanHistory: []
};
json_write(autonomy_task_path(),_auth_plan_task);
let _auth_periodic_first = autonomy_inspect('periodic',false);
let _auth_periodic_second = autonomy_inspect('periodic',false);
topology = _auth_real_topology; verified_plan_status = _auth_real_plan_status; benchmark_start = _auth_real_benchmark_start;
auth_check(_auth_periodic_first.verifiedPlanId == _auth_plan_id && _auth_periodic_second.verifiedPlanId == _auth_plan_id &&
	_auth_periodic_first.status == 'plan_ready' && _auth_periodic_benchmark_starts == 0 && _auth_periodic_plan_calls == 2,
	'periodic ticks preserve a live plan link without launching another benchmark',
	{ first: _auth_periodic_first, second: _auth_periodic_second, benchmarkStarts: _auth_periodic_benchmark_starts, planStatusReads: _auth_periodic_plan_calls });

let _auth_autopilot = authorization_grant({ mode: 'smart_autopilot',
	scopes: [ 'policy_auto_apply', 'temporary_experiments' ], actionIds: [ 'nic.ring.floor' ],
	targetRefs: [ 'nic:device:eth0' ], durationSeconds: 3600, expectedRevision: 2, requestId: 'request-autopilot-grant-0001' });
auth_check(_auth_autopilot.ok === true, 'explicit Autopilot grant persists', _auth_autopilot);
let _auth_stale_revision = authorization_grant({ mode: 'smart_approval', scopes: [], actionIds: [], targetRefs: [],
	durationSeconds: 1800, expectedRevision: 2, requestId: 'request-stale-revision-check-0001' });
auth_check(_auth_stale_revision.error == 'stale-authorization-revision' && authorization_status().revision == 3,
	'compare-and-swap rejects an outdated authorization revision', _auth_stale_revision);
auth_check(authorization_allows('policy_auto_apply', 'smart_autopilot', 'nic.ring.floor', 'nic:device:eth0'),
	'grant authorizes only the bound action and target', authorization_status());
auth_check(!authorization_allows('policy_auto_apply', 'smart_autopilot', 'nic.ring.floor', 'nic:device:eth1'),
	'grant rejects an unbound target', authorization_status());

let _auth_duplicate = authorization_grant({ mode: 'smart_autopilot',
	scopes: [ 'policy_auto_apply', 'temporary_experiments' ], actionIds: [ 'nic.ring.floor' ],
	targetRefs: [ 'nic:device:eth0' ], durationSeconds: 3600, expectedRevision: 3, requestId: 'request-autopilot-grant-0001' });
auth_check(_auth_duplicate.ok === true && _auth_duplicate.idempotent === true,
	'repeated request is idempotent', _auth_duplicate);
ensure_dir(`${state_dir()}/benchmarks`);
let _auth_replaced_session = {
	schemaVersion: 2, sessionId: 'bench-authorization-pause', state: 'awaiting_control',
	authorization: { grantId: _auth_autopilot.authorization.grantId, revision: 3 },
	benchmarkLock: { domain: 'benchmark:global', sessionId: 'bench-authorization-pause' }
};
json_write(benchmark_path(_auth_replaced_session.sessionId), _auth_replaced_session);
let _auth_rollback_calls = 0, _auth_real_rollback = rollback_transaction;
rollback_transaction = function(transaction_id, reason) {
	_auth_rollback_calls++;
	return { ok: true, state: 'restored', transactionId: transaction_id, reason: reason };
};
let _auth_applied_session = {
	schemaVersion: 2, sessionId: 'bench-authorization-applied', state: 'candidate_applied',
	authorization: { grantId: _auth_autopilot.authorization.grantId, revision: 3 },
	transactionId: 'tx-authorization-applied',
	benchmarkLock: { domain: 'benchmark:global', sessionId: 'bench-authorization-applied' }
};
json_write(benchmark_path(_auth_applied_session.sessionId), _auth_applied_session);
let _auth_replacement = authorization_grant({ mode: 'smart_autopilot',
	scopes: [ 'policy_auto_apply', 'temporary_experiments' ], actionIds: [ 'nic.ring.floor' ],
	targetRefs: [ 'nic:device:eth0' ], durationSeconds: 3600, expectedRevision: 3, requestId: 'request-autopilot-replacement-0001' });
let _auth_replaced_result = json_read(benchmark_path(_auth_replaced_session.sessionId), null);
let _auth_applied_result = json_read(benchmark_path(_auth_applied_session.sessionId), null);
rollback_transaction = _auth_real_rollback;
auth_check(_auth_replacement.ok === true && _auth_replaced_result.state == 'cancelled' &&
	_auth_applied_result.state == 'cancelled' && _auth_rollback_calls == 1 &&
	_auth_applied_result.result.rollback == 'restored',
	'replacing a grant cancels tasks bound to the prior grant', _auth_replacement);
let _auth_pending_session = {
	schemaVersion: 2, sessionId: 'bench-authorization-pause', state: 'awaiting_control',
	autonomyTaskId: 'task-authorization-pause-0001', executionSource: 'autonomy', userInitiated: false,
	actionId: 'fastpath.software_flow_offload', evaluationPath: 'path:lan-to-wan',
	authorization: { grantId: _auth_replacement.authorization.grantId, revision: 4 },
	benchmarkLock: { domain: 'benchmark:global', sessionId: 'bench-authorization-pause' }
};
json_write(benchmark_path(_auth_pending_session.sessionId), _auth_pending_session);
let _auth_autonomy_task = {
	schemaVersion: 1, taskId: _auth_pending_session.autonomyTaskId, revision: 1, status: 'waiting_endpoint', stage: 'baseline',
	trigger: 'runtime-test', createdBootId: boot_id(), createdMonotonicMs: _auth_now,
	updatedBootId: boot_id(), updatedMonotonicMs: _auth_now, topologyGeneration: 1,
	topologySignature: 'auth-runtime-topology', authorizationRevision: 4,
	authorizationSignature: 'auth-runtime-grant', authorizationStatus: 'active',
	authorizationGrantId: _auth_replacement.authorization.grantId, summary: 'Waiting for control evidence.',
	blockers: [], discovery: { targetCount: 0, pathCount: 1, candidateCount: 1, confidence: 'high' },
	requestHistory: [], lastRequestId: null, benchmarkSessionId: _auth_pending_session.sessionId,
	benchmarkTransactionId: null, benchmarkSessionHistory: [], candidateActionId: _auth_pending_session.actionId,
	candidatePathId: _auth_pending_session.evaluationPath, verifiedPlanId: null, planContentDigest: null
};
json_write(autonomy_task_path(), _auth_autonomy_task);
let _auth_pause = authorization_change({ operation: 'pause', expectedRevision: 4, requestId: 'request-autopilot-pause-0001' });
let _auth_aborted_session = json_read(benchmark_path(_auth_pending_session.sessionId), null);
let _auth_paused_task = autonomy_task_read();
auth_check(_auth_pause.ok === true && !authorization_allows('policy_auto_apply', 'smart_autopilot') &&
	_auth_aborted_session.state == 'cancelled' && _auth_pause.abortedExperiments[0].rollback == 'restored' &&
	_auth_paused_task.status == 'waiting_permission' && _auth_paused_task.benchmarkSessionId == null,
	'pause rolls back and detaches the task-owned experiment', { authorization: _auth_pause, task: _auth_paused_task });
let _auth_resume = authorization_change({ operation: 'resume', expectedRevision: 5, requestId: 'request-autopilot-resume-0001' });
auth_check(_auth_resume.ok === true && authorization_allows('policy_auto_apply', 'smart_autopilot'),
	'resume restores the same unexpired grant', _auth_resume);
let _auth_revoke = authorization_change({ operation: 'revoke', expectedRevision: 6, requestId: 'request-autopilot-revoke-0001' });
auth_check(_auth_revoke.ok === true && !authorization_allows('policy_auto_apply', 'smart_autopilot'),
	'revoke closes autonomous authorization', _auth_revoke);
let _auth_replay = authorization_grant({ mode: 'smart_autopilot',
	scopes: [ 'policy_auto_apply', 'temporary_experiments' ], actionIds: [ 'nic.ring.floor' ],
	targetRefs: [ 'nic:device:eth0' ], durationSeconds: 3600, expectedRevision: 3, requestId: 'request-autopilot-grant-0001' });
auth_check(_auth_replay.error == 'stale-idempotency-key',
	'old grant request cannot be replayed after revoke', _auth_replay);

let _verified_real_tick = verified_plan_monitor_tick;
let _verified_real_timer = verified_plan_timer;
let _verified_timer_callback = null, _verified_timer_delay = null, _verified_tick_calls = 0;
verified_plan_monitor_timer = null;
verified_plan_timer = function(delay, callback) {
	_verified_timer_delay = delay;
	_verified_timer_callback = callback;
	return { delay: delay };
};
verified_plan_monitor_tick = function() { _verified_tick_calls++; return { active: false, results: [] }; };
schedule_verified_plan_monitor();
if (_verified_timer_callback) _verified_timer_callback();
auth_check(_verified_timer_delay == 1000 && _verified_tick_calls == 1 && verified_plan_monitor_timer.delay == 1000,
	'Verified Plan apply monitor timer invokes its callback against the loaded production Core',
	{ delay: _verified_timer_delay, callbackCalls: _verified_tick_calls, timer: verified_plan_monitor_timer });
verified_plan_monitor_tick = _verified_real_tick;
verified_plan_timer = _verified_real_timer;

let _auth_expiring = authorization_grant({ mode: 'smart_approval', scopes: [], actionIds: [], targetRefs: [],
	durationSeconds: 300, expectedRevision: 7, requestId: 'request-short-grant-expiration-0001' });
_auth_now += 301000;
auth_check(_auth_expiring.ok === true && authorization_status().status == 'expired',
	'expired grant is reported and fails closed', authorization_status());

let _autopilot_content={actionId:'network.buffers',targetRef:'sysctl:net.core.rmem_max',authorization:{grantId:null,revision:0}};
auth_check(!verified_plan_autopilot_authorized(_autopilot_content,authorization_status()),
	'no active grant cannot approve or apply a Verified Plan',authorization_status());
let _autopilot_bad_target=authorization_grant({mode:'smart_autopilot',scopes:['policy_auto_apply','temporary_experiments'],
	actionIds:['network.buffers'],targetRefs:['sysctl:net.ipv4.tcp_congestion_control'],durationSeconds:3600,
	expectedRevision:8,requestId:'request-autopilot-bad-target-0001'});
auth_check(_autopilot_bad_target.error=='invalid-authorization-target' && authorization_status().revision==8,
	'Autopilot rejects a provider target outside the selected action scope',_autopilot_bad_target);
let _autopilot_grant=authorization_grant({mode:'smart_autopilot',scopes:['policy_auto_apply','temporary_experiments'],
	actionIds:['network.buffers'],targetRefs:['sysctl:net.core.rmem_max'],durationSeconds:3600,
	expectedRevision:8,requestId:'request-autopilot-buffers-grant-0001'});
_autopilot_content.authorization={grantId:_autopilot_grant.authorization.grantId,revision:_autopilot_grant.authorization.revision};
auth_check(_autopilot_grant.ok===true && verified_plan_autopilot_authorized(_autopilot_content,authorization_status()),
	'a matching long-term grant authorizes only its bound Verified Plan action and provider target',_autopilot_grant);
auth_check(!authorization_allows('policy_auto_apply','smart_autopilot','network.buffers','sysctl:net.core.netdev_max_backlog'),
	'action and target membership cannot be cross-paired to widen an Autopilot grant',authorization_status());
auth_check(!verified_plan_autopilot_authorized({..._autopilot_content,targetRef:'sysctl:net.ipv4.tcp_congestion_control'},authorization_status()),
	'a matching action with a different provider target is denied',_autopilot_content);

let _autopilot_real_change=verified_plan_change,_autopilot_real_apply=verified_plan_apply;
let _autopilot_calls=[], _autopilot_plan=null;
verified_plan_change=function(args,operation) {
	push(_autopilot_calls,{operation:operation,requestId:args.requestId,expectedRevision:args.expectedRevision});
	return {ok:true,plan:{..._autopilot_plan,status:'approved',revision:args.expectedRevision+1}};
};
verified_plan_apply=function(args) {
	push(_autopilot_calls,{operation:'apply',requestId:args.requestId,expectedRevision:args.expectedRevision});
	return verified_plan_autopilot_authorized(_autopilot_plan.content,authorization_status())
		? {ok:true,plan:{..._autopilot_plan,status:'applied',revision:args.expectedRevision+1}}
		: {ok:false,error:'authorization-changed-after-approval'};
};
	_autopilot_plan={planId:'plan-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
	contentDigest:'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',revision:1,status:'awaiting_approval',content:_autopilot_content};
let _autopilot_applied=autonomy_execute_autopilot_plan(_autopilot_plan);
let _autopilot_apply_request=_autopilot_calls[1]?.requestId;
auth_check(_autopilot_applied.ok===true && _autopilot_calls[0]?.operation=='approve' && _autopilot_calls[1]?.operation=='apply',
	'matching Autopilot grant runs the normal CAS approval before apply',_autopilot_calls);
_autopilot_calls=[];
let _autopilot_replay=autonomy_execute_autopilot_plan({..._autopilot_plan,status:'approved',revision:2});
auth_check(_autopilot_replay.ok===true && length(_autopilot_calls)==1 && _autopilot_calls[0]?.operation=='apply' &&
	_autopilot_calls[0]?.requestId==_autopilot_apply_request,
	'Autopilot apply replay reuses its deterministic idempotency key',_autopilot_calls);

_autopilot_calls=[];
verified_plan_change=function(args,operation) {
	push(_autopilot_calls,{operation:operation,requestId:args.requestId});
	let revoked=authorization_change({operation:'revoke',expectedRevision:_autopilot_grant.authorization.revision,
		requestId:'request-autopilot-revoke-during-approval-0001'});
	return revoked.ok?{ok:true,plan:{..._autopilot_plan,status:'approved',revision:args.expectedRevision+1}}:revoked;
};
let _autopilot_race=autonomy_execute_autopilot_plan(_autopilot_plan);
auth_check(_autopilot_race.error=='authorization-changed-after-approval' && length(_autopilot_calls)==1,
	'revoke between plan approval and application prevents the apply request',_autopilot_race);
let _autopilot_real_read=verified_plan_read;
verified_plan_read=function(id) { return {..._autopilot_plan,status:'approved',revision:2,
	approval:{grantId:_autopilot_grant.authorization.grantId,authorizationRevision:_autopilot_grant.authorization.revision},
	requestHistory:[],content:{..._autopilot_content,generatedBootId:boot_id(),expiresMonotonicMs:_auth_now+60000}}; };
let _autopilot_race_apply=verified_plan_apply({planId:_autopilot_plan.planId,contentDigest:_autopilot_plan.contentDigest,
	expectedRevision:2,requestId:'request-autopilot-race-apply-0001'});
auth_check(_autopilot_race_apply.error=='authorization-changed-after-approval',
	'Core apply rechecks revoked authorization before provider mutation',_autopilot_race_apply);
verified_plan_read=_autopilot_real_read;
verified_plan_change=_autopilot_real_change; verified_plan_apply=_autopilot_real_apply;

/* A newly launched paired session must be visible to the endpoint lease gate
 * immediately.  The task binding is saved before reconcile reads it back;
 * otherwise reconcile sees the pre-launch row and the task stays stuck at
 * plan_exploration with an active session that agents cannot claim. */
ensure_dir(`${state_dir()}/benchmarks`);
let _launch_task_id='task-launch-paired-0001', _launch_session_id='bench-launch-paired-0001';
let _launch_task={
	schemaVersion:1,taskId:_launch_task_id,revision:2,status:'waiting_endpoint',stage:'plan_exploration',
	trigger:'runtime-test',createdBootId:boot_id(),createdMonotonicMs:_auth_now,
	updatedBootId:boot_id(),updatedMonotonicMs:_auth_now,topologyGeneration:1,
	topologySignature:'launch-paired-topology',authorizationRevision:42,
	authorizationSignature:'launch-paired-signature',authorizationStatus:'active',
	authorizationGrantId:'grant-launched-paired',summary:'Pre-launch task.',blockers:[],
	discovery:{targetCount:1,pathCount:1,candidateCount:1,confidence:'high'},
	requestHistory:[],lastRequestId:null,benchmarkSessionId:null,benchmarkTransactionId:null,
	benchmarkSessionHistory:[],candidateActionId:'nic.coalescing',candidatePathId:'path:lan-to-wan',
	verifiedPlanId:null,planContentDigest:null
};
json_write(autonomy_task_path(),_launch_task);
benchmark_endpoint_capability=function(semantics,path_id) {
	return semantics=='forwarding'?{ok:true,kind:'paired-forwarding'}:{ok:false};
};
autonomy_experiment_budget_status=function() { return {ok:true}; };
benchmark_start=function(msg,linked_task) {
	let row={schemaVersion:2,sessionId:_launch_session_id,state:'awaiting_control',
		autonomyTaskId:_launch_task_id,executionSource:'autonomy',userInitiated:false,
		actionId:msg.actionId,evaluationPath:msg.pathId,evaluationSemantics:'forwarding',
		authorization:{grantId:'grant-launched-paired',revision:42},transactionId:null,
		benchmarkLock:{domain:'benchmark:global',sessionId:_launch_session_id}};
	json_write(benchmark_path(_launch_session_id),row);
	return {ok:true,session:row};
};
let _launch_result=autonomy_start_benchmark(_launch_task,
	{id:'nic.coalescing',evaluationPaths:['path:lan-to-wan']},'obs-launch-paired');
let _launch_persisted=autonomy_task_read();
let _launch_job=benchmark_endpoint_pair_agent_session(_launch_session_id);
auth_check(_launch_result.ok!==false && _launch_persisted.status=='waiting_endpoint' &&
	_launch_persisted.stage=='baseline' && _launch_persisted.benchmarkSessionId==_launch_session_id &&
	_launch_persisted.blockers[0]?.code=='trusted_test_endpoint_required' && _launch_job?.phase=='control',
	'paired launch persists baseline binding before endpoint reconcile and permits the control lease',
	{result:_launch_result,task:_launch_persisted,job:_launch_job});

let _terminal_session_id='bench-terminal-mtime-0001';
let _terminal_session={schemaVersion:2,sessionId:_terminal_session_id,state:'failed',
	executionSource:'autonomy',createdEpochMs:1000,result:{validated:false,error:'runtime-terminal-mtime'}};
json_write(benchmark_path(_terminal_session_id),_terminal_session);
let _terminal_stat=fs.stat(benchmark_path(_terminal_session_id));
let _terminal_projection=benchmark_session_response(_terminal_session);
auth_check(_terminal_projection.updatedEpochMs==int(_terminal_stat.mtime)*1000,
	'terminal session projection supplies an mtime fallback for cooldown accounting',
	{updatedEpochMs:_terminal_projection.updatedEpochMs,mtime:_terminal_stat.mtime});

/* ucode's fs.writefile can return the requested byte count on ENOSPC while
 * leaving a zero-byte file.  Simulate that exact result deterministically:
 * the old implementation treated any non-null return as success and renamed
 * the empty temporary file over the last valid JSON state. */
let _write_failure_path='/tmp/pm-authorization-runtime-write-failure.json';
fs.writefile(_write_failure_path, '{"sentinel":"before","revision":7}\n');
let _write_failure_real=persistence_write_file;
persistence_write_file=function(path, contents) {
	if (path == _write_failure_path + '.tmp') {
		fs.writefile(path, '');
		return length(contents);
	}
	return _write_failure_real(path, contents);
};
let _write_failure_ok=json_write(_write_failure_path, {sentinel:'after',revision:8});
persistence_write_file=_write_failure_real;
let _write_failure_after=json_read(_write_failure_path, null);
auth_check(_write_failure_ok === false && _write_failure_after?.sentinel == 'before' &&
	_write_failure_after?.revision == 7,
	'JSON persistence verifies actual bytes and preserves the previous record on ENOSPC',
	{ok:_write_failure_ok,after:_write_failure_after});

/* A failed persistent revoke/pause must not leave the previous grant live.
 * Fail the canonical authorization JSON write while allowing the tmpfs
 * emergency row; the complete higher-revision row must survive a fresh read
 * and preserve idempotency/CAS semantics. */
let _emergency_grant = authorization_grant({mode:'smart_approval',scopes:['temporary_experiments'],
	durationSeconds:1800,expectedRevision:10,requestId:'request-emergency-revoke-grant-0001'});
auth_check(_emergency_grant.ok === true && authorization_status().revision == 11,
	'emergency test starts from a persisted active grant',_emergency_grant);
let _emergency_real_json_write=json_write;
json_write=function(path,obj) {
	if (path == authorization_path()) return false;
	return _emergency_real_json_write(path,obj);
};
let _emergency_revoke=authorization_change({operation:'revoke',expectedRevision:11,
	requestId:'request-emergency-revoke-change-0001'});
json_write=_emergency_real_json_write;
let _emergency_status=authorization_status();
auth_check(_emergency_revoke.ok === true && _emergency_revoke.emergency === true &&
	_emergency_status.status == 'revoked' && _emergency_status.revision == 12 &&
	!authorization_allows('temporary_experiments'),
	'ENOSPC revoke fails closed through the boot-bound emergency record',
	{result:_emergency_revoke,status:_emergency_status});
let _emergency_duplicate=authorization_change({operation:'revoke',expectedRevision:11,
	requestId:'request-emergency-revoke-change-0001'});
let _emergency_stale=authorization_change({operation:'revoke',expectedRevision:11,
	requestId:'request-emergency-revoke-stale-0001'});
auth_check(_emergency_duplicate.ok === true && _emergency_duplicate.idempotent === true &&
	_emergency_stale.error == 'stale-authorization-revision' && authorization_status().revision == 12,
	'emergency revoke row preserves idempotency and CAS after fresh reads',
	{duplicate:_emergency_duplicate,stale:_emergency_stale});
fs.unlink(authorization_emergency_path());

/* If the persistent write fails, revoking moves the old active record out of
 * the trusted path even when the tmpfs row succeeds; a later loss of /tmp
 * therefore cannot resurrect the old grant. */
let _quarantine_grant=authorization_grant({mode:'smart_approval',scopes:['temporary_experiments'],
	durationSeconds:1800,expectedRevision:12,requestId:'request-quarantine-revoke-grant-0001'});
let _quarantine_abort_calls=[];
let _quarantine_old_abort=authorization_abort_hook;
authorization_abort_hook=function(grant_id,reason) {
	push(_quarantine_abort_calls,{grantId:grant_id,reason:reason});
	return [];
};
json_write=function(path,obj) {
	if (path == authorization_path()) return false;
	return _emergency_real_json_write(path,obj);
};
let _quarantine_revoke=authorization_change({operation:'revoke',expectedRevision:13,
	requestId:'request-quarantine-revoke-change-0001'});
json_write=_emergency_real_json_write;
authorization_abort_hook=_quarantine_old_abort;
auth_check(_quarantine_grant.ok === true && _quarantine_revoke.ok === true &&
	_quarantine_revoke.emergency === true && _quarantine_revoke.quarantined === true &&
	!file_exists(authorization_path()) && authorization_status().status == 'revoked' &&
	authorization_status().revision == 14 && !authorization_allows('temporary_experiments') &&
	length(_quarantine_abort_calls) == 1 &&
	_quarantine_abort_calls[0].grantId == _quarantine_grant.authorization.grantId,
	'failed persistent revoke quarantines old authority, preserves CAS row and invokes cleanup',
	{grant:_quarantine_grant,result:_quarantine_revoke,status:authorization_status(),aborts:_quarantine_abort_calls});

let _last_resort_grant=authorization_grant({mode:'smart_approval',scopes:['temporary_experiments'],
	durationSeconds:1800,expectedRevision:14,requestId:'request-last-resort-revoke-grant-0001'});
let _last_resort_aborts=[];
authorization_abort_hook=function(grant_id,reason) {
	push(_last_resort_aborts,{grantId:grant_id,reason:reason});
	return [];
};
json_write=function(path,obj) {
	if (path == authorization_path() || path == authorization_emergency_path()) return false;
	return _emergency_real_json_write(path,obj);
};
let _last_resort_revoke=authorization_change({operation:'revoke',expectedRevision:15,
	requestId:'request-last-resort-revoke-change-0001'});
json_write=_emergency_real_json_write;
authorization_abort_hook=_quarantine_old_abort;
auth_check(_last_resort_grant.ok === true && _last_resort_revoke.ok === true &&
	_last_resort_revoke.quarantined === true && _last_resort_revoke.emergency === false &&
	!file_exists(authorization_path()) && authorization_status().status == 'revoked' &&
	!authorization_allows('temporary_experiments') && length(_last_resort_aborts) == 1,
	'last-resort quarantine revokes authority even when both JSON writes fail',
	{grant:_last_resort_grant,result:_last_resort_revoke,status:authorization_status(),aborts:_last_resort_aborts});

/* Dependency preflight classification and opkg installed-status regression. */
auth_check(dependency_preflight_plan_safe("(1/4) Installing ethtool (6.15-r1)\nOK\n", 0).ok === true,
	'dependency solver allows an install-only APK plan');
auth_check(dependency_preflight_plan_safe("Installing ethtool to root...\n", 0).ok === true,
	'dependency solver allows an install-only opkg plan');
let _dep_missing=dependency_preflight_plan_safe("ERROR: unable to select packages:\n  missing (no such package):\n", 1);
auth_check(!_dep_missing.ok && _dep_missing.error == 'dependency-preflight-failed',
	'dependency solver rejects missing packages',_dep_missing);
let _dep_remove=dependency_preflight_plan_safe("(1/2) Purging old-package (1.0-r0)\n", 0);
auth_check(!_dep_remove.ok && _dep_remove.error == 'dependency-unsafe-package-plan',
	'dependency solver rejects package removal even when preview rc=0',_dep_remove);
let _dep_upgrade=dependency_preflight_plan_safe("(1/2) Upgrading libfoo (1.0-r0 -> 1.1-r0)\n", 0);
auth_check(!_dep_upgrade.ok && _dep_upgrade.reason == 'Upgrading',
	'dependency solver rejects upgrades/replacements',_dep_upgrade);
let _dep_lock=dependency_preflight_plan_safe("ERROR: unable to lock database", 0);
auth_check(!_dep_lock.ok && _dep_lock.reason == 'unable to lock database',
	'dependency solver rejects lock errors even when preview rc=0',_dep_lock);
let _dep_real_run=run, _dep_real_command_exists=command_exists;
run=function(argv) {
	if (argv[0] == 'df')
		return {rc:0,out:"Filesystem 1024-blocks Used Available Capacity Mounted on\n/dev/root 100000 90000 20000 90% /\n",err:''};
	return _dep_real_run(argv);
};
let _dep_disk_ok=dependency_disk_check();
auth_check(_dep_disk_ok.ok && _dep_disk_ok.availableKiB == 20000,
	'dependency preflight parses real df available KiB',_dep_disk_ok);
run=function(argv) {
	if (argv[0] == 'df')
		return {rc:0,out:"Filesystem 1024-blocks Used Available Capacity Mounted on\n/dev/root 100000 90000 1024 99% /\n",err:''};
	return _dep_real_run(argv);
};
let _dep_disk_low=dependency_disk_check();
auth_check(!_dep_disk_low.ok && _dep_disk_low.error == 'dependency-insufficient-disk-space',
	'dependency preflight rejects less than 16 MiB free',_dep_disk_low);
run=function(argv) {
	if (argv[0] == 'opkg' && argv[1] == 'status') {
		if (argv[2] == 'ethtool') return {rc:0,out:"Package: ethtool\nStatus: install user installed\n"};
		return {rc:0,out:''};
	}
	return _dep_real_run(argv);
};
command_exists=function(name) { return name == 'opkg'; };
auth_check(package_installed('ethtool') === true && package_installed('definitely-missing') === false,
	'opkg empty status rc0 is not treated as installed');
run=_dep_real_run;
command_exists=_dep_real_command_exists;

print('AUTHORIZATION_RUNTIME_EVIDENCE ' + sprintf('%.J', { schemaVersion: AUTHORIZATION_SCHEMA_VERSION,
	revision: authorization_status().revision, verdict: _auth_failures == 0 ? 'PASS' : 'FAIL' }) + '\n');
if (_auth_failures > 0) exit(1);
exit(0);
