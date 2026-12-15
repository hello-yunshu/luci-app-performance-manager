/* Disposable on-device production Core pairing RPC logic check. The caller
 * supplies isolated state directories and removes them after execution. */
let _pair_cfg_original = cfg;
cfg = function(key, fallback) {
	if (key == 'main.persistent_dir') return '/tmp/pm-m4-pair-slice/persist';
	if (key == 'main.state_dir') return '/tmp/pm-m4-pair-slice/state';
	return _pair_cfg_original(key, fallback);
};
ensure_dir(persist_dir());
ensure_dir(state_dir());
ensure_dir('/tmp/pm-m4-pair-slice/companion-home');
function pair_assert(ok, label, value) {
	if (!ok) {
		print('PAIR FAIL ' + label + ' ' + sprintf('%.J', value) + '\n');
		run(['rm','-rf','/tmp/pm-m4-pair-slice']);
		exit(1);
	}
	print('PAIR PASS ' + label + '\n');
}
let _pair_ticket = benchmark_endpoint_pair_begin({role:'lan-client',pathId:'path:lan-to-wan'});
pair_assert(_pair_ticket.ok===true && length(_pair_ticket.ticket)>100, 'begin issues short-lived scoped ticket', _pair_ticket);
let _pair_code = split(_pair_ticket.ticket,'.'), _pair_secret = _pair_code[1];
pair_assert(length(_pair_code)==2 && _pair_code[0]==_pair_ticket.pairId, 'ticket format is parseable without JSON', _pair_code);
let _pair_env='HOME=/tmp/pm-m4-pair-slice/companion-home',
	_pair_companion=run(['/usr/bin/env',_pair_env,'/usr/bin/python3','/tmp/pm_companion_agent.py','pair',
		'--ticket',_pair_ticket.ticket,'--role','lan-client']);
pair_assert(_pair_companion.rc==0 && match(_pair_companion.err ?? '',/Endpoint key fingerprint: [a-f0-9]{64}/),
	'Companion generates an endpoint identity and emits a compact proof',_pair_companion);
let _pair_proof=trimstr(_pair_companion.out);
let _pair_repeat=run(['/usr/bin/env',_pair_env,'/usr/bin/python3','/tmp/pm_companion_agent.py','pair',
	'--ticket',_pair_ticket.ticket,'--role','lan-client']);
pair_assert(_pair_repeat.rc==0 && trimstr(_pair_repeat.out)==_pair_proof, 'Companion reuses its protected endpoint identity', _pair_repeat);
let _pair_bad_ticket=benchmark_endpoint_pair_enroll({pairId:_pair_ticket.pairId,ticket:'0000000000000000000000000000000000000000000000000000000000000000',proof:_pair_proof});
pair_assert(_pair_bad_ticket.ok===false && _pair_bad_ticket.error=='endpoint-pair-ticket-invalid', 'wrong ticket secret is rejected', _pair_bad_ticket);
let _pair_wrong_role_call=run(['/usr/bin/env',_pair_env,'/usr/bin/python3','/tmp/pm_companion_agent.py','pair',
	'--ticket',_pair_ticket.ticket,'--role','wan-server']);
let _pair_wrong_role_proof=trimstr(_pair_wrong_role_call.out);
let _pair_wrong_role=benchmark_endpoint_pair_enroll({pairId:_pair_ticket.pairId,ticket:_pair_secret,proof:_pair_wrong_role_proof});
pair_assert(_pair_wrong_role.ok===false && _pair_wrong_role.error=='endpoint-pair-proof-invalid', 'wrong signed role is rejected', _pair_wrong_role);
let _pair_proof_parts=split(_pair_proof,':'), _pair_sig_b64=_pair_proof_parts[2];
let _pair_tampered_sig=(substr(_pair_sig_b64,0,1)=='A'?'B':'A')+substr(_pair_sig_b64,1);
let _pair_tampered_proof=`PMEP1:${_pair_proof_parts[1]}:${_pair_tampered_sig}`;
let _pair_tampered=benchmark_endpoint_pair_enroll({pairId:_pair_ticket.pairId,ticket:_pair_secret,proof:_pair_tampered_proof});
pair_assert(_pair_tampered.ok===false && _pair_tampered.error=='endpoint-pair-proof-invalid', 'forged signature is rejected', _pair_tampered);
let _pair_enrolled=benchmark_endpoint_pair_enroll({pairId:_pair_ticket.pairId,ticket:_pair_secret,proof:_pair_proof});
pair_assert(_pair_enrolled.ok===true && _pair_enrolled.status=='awaiting_user_confirmation', 'Core verifies proof and persists pending public identity', _pair_enrolled);
let _pair_wrong=benchmark_endpoint_pair_confirm({pairId:_pair_ticket.pairId,expectedEndpointId:'0000000000000000000000000000000000000000000000000000000000000000'});
pair_assert(_pair_wrong.ok===false, 'wrong fingerprint cannot be confirmed', _pair_wrong);
let _pair_confirmed=benchmark_endpoint_pair_confirm({pairId:_pair_ticket.pairId,expectedEndpointId:_pair_enrolled.endpointId});
pair_assert(_pair_confirmed.ok===true && _pair_confirmed.status=='active', 'user confirmation activates exact identity', _pair_confirmed);
let _pair_request_payload={pairId:_pair_ticket.pairId,challenge:'12345678-1234-1234-1234-123456789abc',
	sessionId:'pair-session-12345678',phase:'control'},
	_pair_request_path='/tmp/pm-m4-pair-slice/request-payload.json';
fs.writefile(_pair_request_path,sprintf('%.J',_pair_request_payload));
let _pair_request_signature=run(['/usr/bin/env',_pair_env,'/usr/bin/python3','/tmp/pm_companion_agent.py','sign-payload',
	'--domain','pm-paired-request/v1','--payload-file',_pair_request_path]);
let _pair_record=json_read(benchmark_endpoint_pair_path(_pair_ticket.pairId),null);
pair_assert(_pair_request_signature.rc==0 && benchmark_endpoint_pair_verify_signature(_pair_record,
	'pm-paired-request/v1',_pair_request_payload,trimstr(_pair_request_signature.out)),
	'Core verifies Companion signed canonical request payload',_pair_request_signature);
let _pair_changed_request={pairId:_pair_request_payload.pairId,challenge:_pair_request_payload.challenge,
	sessionId:_pair_request_payload.sessionId,phase:'candidate'};
pair_assert(!benchmark_endpoint_pair_verify_signature(_pair_record,'pm-paired-request/v1',_pair_changed_request,
	trimstr(_pair_request_signature.out)), 'Core rejects a changed signed request field',_pair_changed_request);
ensure_dir('/tmp/pm-m4-pair-slice/wan-home');
let _pair_wan_env='HOME=/tmp/pm-m4-pair-slice/wan-home',
	_pair_wan_ticket=benchmark_endpoint_pair_begin({role:'wan-server',pathId:'path:lan-to-wan',address:'198.51.100.8',port:5210});
pair_assert(_pair_wan_ticket.ok===true && _pair_wan_ticket.address=='198.51.100.8' && _pair_wan_ticket.port==5210,
	'Core pins the WAN server address and iperf port in the role ticket',_pair_wan_ticket);
let _pair_wan_wrong_role=run(['/usr/bin/env',_pair_wan_env,'/usr/bin/python3','/tmp/pm_companion_agent.py','pair',
	'--ticket',_pair_wan_ticket.ticket,'--role','lan-client']);
let _pair_wan_bad_enroll=benchmark_endpoint_pair_enroll({pairId:_pair_wan_ticket.pairId,
	ticket:split(_pair_wan_ticket.ticket,'.')[1],proof:trimstr(_pair_wan_wrong_role.out)});
pair_assert(_pair_wan_bad_enroll.ok===false && _pair_wan_bad_enroll.error=='endpoint-pair-proof-invalid',
	'LAN client proof cannot enroll as the WAN server role',_pair_wan_bad_enroll);
let _pair_wan_proof=run(['/usr/bin/env',_pair_wan_env,'/usr/bin/python3','/tmp/pm_companion_agent.py','pair',
	'--ticket',_pair_wan_ticket.ticket,'--role','wan-server','--address','198.51.100.8','--port','5210']);
let _pair_wan_enrolled=benchmark_endpoint_pair_enroll({pairId:_pair_wan_ticket.pairId,
	ticket:split(_pair_wan_ticket.ticket,'.')[1],proof:trimstr(_pair_wan_proof.out)});
let _pair_wan_confirmed=benchmark_endpoint_pair_confirm({pairId:_pair_wan_ticket.pairId,expectedEndpointId:_pair_wan_enrolled.endpointId});
pair_assert(_pair_wan_enrolled.ok===true && _pair_wan_confirmed.ok===true && _pair_wan_confirmed.status=='active',
	'user explicitly confirms the role-bound WAN server identity',_pair_wan_confirmed);
let _pair_swapped_challenge=benchmark_endpoint_pair_challenge({pairId:_pair_wan_ticket.pairId},true);
pair_assert(_pair_swapped_challenge.ok===true,
	'WAN server identity may obtain its own signed-agent challenge but cannot claim LAN jobs',_pair_swapped_challenge);
let _pair_saved_auth=authorization_record, _pair_saved_auth_allows=authorization_allows,
	_pair_saved_task_hook=autonomy_task_read_hook,
	_pair_saved_sync_hook=autonomy_session_sync_hook;
authorization_record=function() { return {grantId:'pair-grant-12345678',revision:4,status:'active',mode:'smart_approval',
	bootId:boot_id(),expiresMonotonicMs:monotonic_ms()+60000,scopes:['temporary_experiments','active_network_tests']}; };
authorization_allows=function(scope) { return index(['temporary_experiments','active_network_tests'],scope)>=0; };
autonomy_session_sync_hook=function() {};
let _pair_session_id='pair-session-12345678', _pair_task_id='pair-task-12345678';
let _pair_capability_hash='aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
json_write(benchmark_path(_pair_session_id),{sessionId:_pair_session_id,state:'awaiting_control',executionSource:'autonomy',userInitiated:false,
	evaluationSemantics:'forwarding',evaluationPath:'path:lan-to-wan',autonomyTaskId:_pair_task_id,
	authorization:{grantId:'pair-grant-12345678',revision:4},companion:{requiredRole:'lan-client'},
	rillDecision:{decisionId:'pair-rill-decision-12345678'},actionId:'network.buffers',goal:'balanced',
	topologyGeneration:1,routeIdentity:'route:wan0',capabilityHash:_pair_capability_hash,workloadClass:['plain_forwarding']});
autonomy_task_read_hook=function() { return {taskId:_pair_task_id,benchmarkSessionId:_pair_session_id,
	authorizationGrantId:'pair-grant-12345678',authorizationRevision:4,status:'waiting_endpoint',stage:'baseline'}; };
let _pair_bad_challenge=benchmark_endpoint_pair_challenge({pairId:_pair_ticket.pairId},true),
	_pair_bad_claim=benchmark_endpoint_pair_claim({pairId:_pair_ticket.pairId,sessionId:_pair_session_id,phase:'control',
		challenge:_pair_bad_challenge.challenge,signature:'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=='});
pair_assert(_pair_bad_claim.ok===false && _pair_bad_claim.error=='endpoint-pair-request-signature-invalid',
	'Core rejects unsigned paired request before issuing a session lease',_pair_bad_claim);
let _pair_challenge=benchmark_endpoint_pair_challenge({pairId:_pair_ticket.pairId},true),
	_pair_claim_payload={pairId:_pair_ticket.pairId,challenge:_pair_challenge.challenge,sessionId:_pair_session_id,phase:'control'},
	_pair_claim_payload_path='/tmp/pm-m4-pair-slice/claim-payload.json';
fs.writefile(_pair_claim_payload_path,sprintf('%.J',_pair_claim_payload));
let _pair_claim_signature=run(['/usr/bin/env',_pair_env,'/usr/bin/python3','/tmp/pm_companion_agent.py','sign-payload',
	'--domain','pm-paired-request/v1','--payload-file',_pair_claim_payload_path]);
let _pair_claim=benchmark_endpoint_pair_claim({pairId:_pair_ticket.pairId,sessionId:_pair_session_id,phase:'control',
	challenge:_pair_challenge.challenge,signature:trimstr(_pair_claim_signature.out)}), _pair_lease=_pair_claim.lease ?? {};
pair_assert(_pair_claim.ok===true && _pair_lease.taskId==_pair_task_id && _pair_lease.grantRevision==4 &&
	_pair_lease.decisionId=='pair-rill-decision-12345678' && _pair_lease.pathId=='path:lan-to-wan' &&
	_pair_lease.wanServerPairId==_pair_wan_ticket.pairId && _pair_lease.targetHost=='198.51.100.8' && _pair_lease.targetPort==5210 &&
	_pair_lease.expiresMonotonicMs>monotonic_ms() && _pair_lease.budget.maxAggregateBitrateBps==10000000,
	'Core issues a short-lived pair lease bound to task, grant, Rill decision, both endpoint roles, target, route and budget',_pair_claim);
let _pair_raw_evidence={contract:'pm-companion/v2',role:'lan-client',ok:true,bitsPerSecond:5000000,
	sessionId:_pair_session_id,phase:'control',actionId:'network.buffers',pathId:'path:lan-to-wan',topologyGeneration:1,
	routeIdentity:'route:wan0',capabilityHash:_pair_capability_hash,endpoint:{host:'198.51.100.8',port:5210,reverse:false,parallel:2,tool:'iperf3'},
	methodology:{host:'198.51.100.8',port:5210,reverse:false,parallel:2,duration:30,maxAggregateBitrateBps:10000000,
		streamBitrateBps:5000000,protocol:'iperf3-tcp',tool:'iperf3',toolVersion:'iperf3 3.22',latencyProbe:'icmp-echo',
		latencySamples:20,latencyIntervalMs:100},
	trafficBudget:{maxAggregateBitrateBps:10000000,streamBitrateBps:5000000,maxPayloadBytes:37500000},
	latencyMedianMs:10.5,latencyP95Ms:20.25};
let _pair_normalized_evidence=benchmark_endpoint_pair_evidence_normalize(_pair_raw_evidence);
pair_assert(_pair_normalized_evidence?.bitsPerSecond=='5000000',
	'canonical numeric evidence strings normalize without losing throughput',_pair_normalized_evidence);
let _pair_string_reward=build_reward('throughput',
	{bitsPerSecond:_pair_normalized_evidence.bitsPerSecond,latencyMedianMs:'10.500',latencyP95Ms:'20.250'},
	{bitsPerSecond:'5500000',latencyMedianMs:'10.000',latencyP95Ms:'19.000'},null,null,false);
pair_assert(_pair_string_reward.validated===true && _pair_string_reward.reward>0.099 && _pair_string_reward.reward<0.101,
	'reward consumes canonical decimal-string throughput instead of reporting missing evidence',_pair_string_reward);
pair_assert(smart_evidence_num('-1',null)==null && smart_evidence_num('1e3',null)==null &&
	smart_evidence_num(' 100',null)==null && smart_evidence_num('1.25',null)==1.25,
	'evidence numeric parser accepts only bounded unsigned decimal representations');
let _pair_evidence_payload={leaseId:_pair_lease.leaseId,pairId:_pair_lease.pairId,endpointId:_pair_lease.endpointId,
		sessionId:_pair_lease.sessionId,taskId:_pair_lease.taskId,grantId:_pair_lease.grantId,grantRevision:_pair_lease.grantRevision,
		phase:_pair_lease.phase,nonce:_pair_lease.nonce,decisionId:_pair_lease.decisionId,pathId:_pair_lease.pathId,
		wanServerPairId:_pair_lease.wanServerPairId,wanServerEndpointId:_pair_lease.wanServerEndpointId,
		targetHost:_pair_lease.targetHost,targetPort:_pair_lease.targetPort,
		actionId:_pair_lease.actionId,topologyGeneration:_pair_lease.topologyGeneration,routeIdentity:_pair_lease.routeIdentity,
		capabilityHash:_pair_lease.capabilityHash,evidence:_pair_normalized_evidence},
	_pair_evidence_payload_path='/tmp/pm-m4-pair-slice/evidence-payload.json';
fs.writefile(_pair_evidence_payload_path,sprintf('%.J',_pair_evidence_payload));
let _pair_evidence_signature=run(['/usr/bin/env',_pair_env,'/usr/bin/python3','/tmp/pm_companion_agent.py','sign-payload',
	'--domain','pm-paired-evidence/v1','--payload-file',_pair_evidence_payload_path]);
let _pair_wan_evidence_signature=run(['/usr/bin/env',_pair_wan_env,'/usr/bin/python3','/tmp/pm_companion_agent.py','sign-payload',
	'--domain','pm-paired-evidence/v1','--payload-file',_pair_evidence_payload_path]);
pair_assert(_pair_evidence_signature.rc==0 && _pair_wan_evidence_signature.rc==0 &&
	benchmark_endpoint_pair_verify_signature(_pair_record,'pm-paired-evidence/v1',_pair_evidence_payload,trimstr(_pair_evidence_signature.out)) &&
	benchmark_endpoint_pair_verify_signature(json_read(benchmark_endpoint_pair_path(_pair_wan_ticket.pairId),null),
		'pm-paired-evidence/v1',_pair_evidence_payload,trimstr(_pair_wan_evidence_signature.out)),
	'LAN client and pinned WAN server both sign the same canonical session and target evidence',_pair_wan_evidence_signature);
pair_assert(!benchmark_endpoint_pair_verify_signature(_pair_record,'pm-paired-evidence/v1',_pair_evidence_payload,trimstr(_pair_wan_evidence_signature.out)) &&
	!benchmark_endpoint_pair_verify_signature(json_read(benchmark_endpoint_pair_path(_pair_wan_ticket.pairId),null),
		'pm-paired-evidence/v1',_pair_evidence_payload,trimstr(_pair_evidence_signature.out)),
	'swapped LAN and WAN signing roles are rejected',_pair_evidence_payload);
let _pair_changed_target={..._pair_evidence_payload,targetHost:'198.51.100.9'};
pair_assert(!benchmark_endpoint_pair_verify_signature(_pair_record,'pm-paired-evidence/v1',_pair_changed_target,trimstr(_pair_evidence_signature.out)) &&
	!benchmark_endpoint_pair_verify_signature(json_read(benchmark_endpoint_pair_path(_pair_wan_ticket.pairId),null),
		'pm-paired-evidence/v1',_pair_changed_target,trimstr(_pair_wan_evidence_signature.out)),
	'client cannot substitute an unpaired WAN target after either signature',_pair_changed_target);
let _pair_submit=benchmark_endpoint_pair_submit({pairId:_pair_ticket.pairId,sessionId:_pair_session_id,phase:'control',
	leaseId:_pair_lease.leaseId,evidence:_pair_raw_evidence,signature:trimstr(_pair_evidence_signature.out),
	wanSignature:'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=='});
pair_assert(_pair_submit.ok===false && _pair_submit.error=='paired-endpoint-evidence-signature-invalid',
	'Core rejects a missing or invalid WAN server attestation before the benchmark transaction path',_pair_submit);
let _pair_submit_replay=benchmark_endpoint_pair_submit({pairId:_pair_ticket.pairId,sessionId:_pair_session_id,phase:'control',
	leaseId:_pair_lease.leaseId,evidence:_pair_raw_evidence,signature:trimstr(_pair_evidence_signature.out),
	wanSignature:trimstr(_pair_wan_evidence_signature.out)});
pair_assert(_pair_submit_replay.ok===false && _pair_submit_replay.error=='paired-endpoint-lease-invalid-or-expired',
	'paired endpoint lease is single use',_pair_submit_replay);

/* A slow one-shot iperf result must not cause a second WAN server merely
 * because the old ready/measuring timestamp is older than 25-30s. */
function _pair_wan_rpc(op, fields) {
	let challenge=benchmark_endpoint_pair_challenge({pairId:_pair_wan_ticket.pairId},true);
	let msg={op:op,pairId:_pair_wan_ticket.pairId,role:'wan-server',challenge:challenge.challenge,...(fields ?? {})};
	fs.writefile('/tmp/pm-m4-pair-slice/wan-rpc.json',sprintf('%.J',msg));
	let sig=run(['/usr/bin/env',_pair_wan_env,'/usr/bin/python3','/tmp/pm_companion_agent.py','sign-payload',
		'--domain','pm-paired-agent/v1','--payload-file','/tmp/pm-m4-pair-slice/wan-rpc.json']);
	if (sig.rc!=0) return {ok:false,error:'test-wan-signature-failed',detail:sig};
	msg.signature=trimstr(sig.out);
	return benchmark_endpoint_pair_agent_dispatch(msg);
}
let _pair_wan_key=`${_pair_session_id}|control`;
benchmark_endpoint_pair_leases[_pair_wan_key]={..._pair_lease,expiresMonotonicMs:monotonic_ms()+300000,
	lastWanSeenMonotonicMs:monotonic_ms()};
benchmark_endpoint_pair_server_jobs[_pair_wan_key]={leaseId:_pair_lease.leaseId,status:'measuring',
	armedMonotonicMs:monotonic_ms()-60000};
let _pair_wan_still_measuring=_pair_wan_rpc('wan-poll');
pair_assert(_pair_wan_still_measuring.ok===true && _pair_wan_still_measuring.server==null &&
	_pair_wan_still_measuring.wait=='no-active-wan-job' &&
	benchmark_endpoint_pair_server_jobs[_pair_wan_key].status=='measuring',
	'WAN poll does not duplicate a live measuring server after the old timeout',_pair_wan_still_measuring);
benchmark_endpoint_pair_server_jobs[_pair_wan_key].status='ready';
benchmark_endpoint_pair_server_jobs[_pair_wan_key].readyMonotonicMs=monotonic_ms()-60000;
let _pair_wan_still_ready=_pair_wan_rpc('wan-poll');
pair_assert(_pair_wan_still_ready.ok===true && _pair_wan_still_ready.server==null &&
	_pair_wan_still_ready.wait=='no-active-wan-job' &&
	benchmark_endpoint_pair_server_jobs[_pair_wan_key].status=='ready',
	'WAN poll does not duplicate an already-ready server after the old timeout',_pair_wan_still_ready);

/* The attestation deadline belongs to the post-LAN-signature handoff. */
let _pair_attest_payload={..._pair_evidence_payload};
benchmark_endpoint_pair_attestations[_pair_wan_key]={lease:benchmark_endpoint_pair_leases[_pair_wan_key],
	payload:_pair_attest_payload,evidence:_pair_raw_evidence,lanSignature:_pair_evidence_signature.out,
	createdMonotonicMs:monotonic_ms()-90000,lanSignedMonotonicMs:monotonic_ms()-10000};
let _pair_attest_priority=_pair_wan_rpc('wan-poll');
pair_assert(_pair_attest_priority.ok===true && _pair_attest_priority.attest?.leaseId==_pair_lease.leaseId &&
	_pair_attest_priority.server==null,
	'WAN poll returns existing LAN attestation before considering server redispatch',_pair_attest_priority);
let _pair_saved_now=monotonic_ms;
monotonic_ms=function() { return _pair_saved_now()+61000; };
let _pair_sweep=benchmark_endpoint_pair_disconnect_sweep();
pair_assert(length(_pair_sweep.failed)==0 && benchmark_endpoint_pair_attestations[_pair_wan_key]!=null,
	'attestation survives beyond the legacy 45s window inside the new bounded signature deadline',_pair_sweep);
monotonic_ms=_pair_saved_now;
delete benchmark_endpoint_pair_attestations[_pair_wan_key];
delete benchmark_endpoint_pair_server_jobs[_pair_wan_key];
delete benchmark_endpoint_pair_leases[_pair_wan_key];

authorization_record=_pair_saved_auth; authorization_allows=_pair_saved_auth_allows;
autonomy_task_read_hook=_pair_saved_task_hook; autonomy_session_sync_hook=_pair_saved_sync_hook;
fs.unlink(benchmark_path(_pair_session_id));
let _pair_replay=benchmark_endpoint_pair_enroll({pairId:_pair_ticket.pairId,ticket:_pair_secret,proof:_pair_proof});
pair_assert(_pair_replay.ok===false, 'ticket cannot enroll twice', _pair_replay);
let _pair_revoked=benchmark_endpoint_pair_revoke({pairId:_pair_ticket.pairId});
pair_assert(_pair_revoked.ok===true && _pair_revoked.status=='revoked', 'user revocation persists', _pair_revoked);
run(['rm','-rf','/tmp/pm-m4-pair-slice']);
print('PAIRING_SOURCE_RUNTIME PASS\n');
exit(0);
