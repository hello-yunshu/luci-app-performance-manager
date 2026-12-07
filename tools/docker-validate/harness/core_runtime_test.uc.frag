/* ============================================================================
 * REAL Core runtime harness test driver.
 * Appended by build-harness.py to the forward-reference-free, main-stripped
 * Core library so it
 * executes the ACTUAL performance-manager.uc logic. The data-provider seam
 * (conn/run/read/command_exists/interface_dump/device_dump/netdevs/stable_target/
 * integration_state) is re-seated to runtime-shaped fixtures; every function
 * under test below is the real Core implementation, not a Python mirror and not
 * a substring check.
 * ========================================================================== */

let _failures = 0;
let _NFT_RULESET = '';

/* ucode has no global JSON; %.J is the canonical serializer. */
function jstr(v) { return sprintf('%.J', v); }

function check(cond, label, detail) {
	if (cond) {
		print('PASS  ' + label + '\n');
	} else {
		_failures++;
		print('FAIL  ' + label + '  ' + (detail == null ? '' : jstr(detail)) + '\n');
	}
}

function json_eq(a, b, label) {
	check(jstr(a) == jstr(b), label, { got: a, want: b });
}

/* ---- fixtures ------------------------------------------------------------ */

/* read(): /proc providers used by boot_id()/monotonic_ms(). */
let _core_read = read;
read = function(path, limit) {
	if (path == '/proc/sys/kernel/random/boot_id') return '11111111-2222-3333-4444-555555555555';
	if (path == '/proc/uptime') return '12345.6 99999.0';
	return _core_read(path, limit);
};

/* command_exists(): advertise ip + nft so route/nft paths are exercised. */
command_exists = function(name) {
	if (index(['ip', 'nft'], name) >= 0) return true;
	return false;
};

/* Exercise the production netifd snapshot refreshes with real Core logic and a
 * deferred-call seam. A synchronous provider call is an explicit test failure:
 * it would reintroduce event-loop starvation when netifd is slow. */
let _harness_conn = conn;
let _deferred_provider_calls = [];
let _sync_provider_calls = 0;
conn = {
	call: function() { _sync_provider_calls++; return null; },
	defer: function(object, method, args, callback) {
		push(_deferred_provider_calls, { object: object, method: method, args: args, callback: callback });
		return {};
	}
};
interface_dump_cache = null;
interface_dump_cache_ms = 0;
interface_dump_pending = false;
interface_dump_retry_after_ms = 0;
interface_dump_generation = 0;
device_dump_cache = null;
device_dump_cache_ms = 0;
device_dump_pending = false;
device_dump_retry_after_ms = 0;
device_dump_generation = 0;
let _provider_empty = interface_dump();
check(length(_provider_empty.interface) == 0 && interface_dump_pending && _deferred_provider_calls[0]?.object == 'network.interface',
	'interface dump starts an async request and returns without waiting');
interface_dump();
check(length(_deferred_provider_calls) == 1,
	'interface dump coalesces a pending provider request');
let _interface_result = { interface: [{ interface: 'wan', up: true }] };
_deferred_provider_calls[0].callback(0, _interface_result);
check(interface_dump_cache == _interface_result && interface_dump_pending == false,
	'interface dump callback publishes the returned snapshot');
interface_dump_cache_ms = monotonic_ms() - TOPOLOGY_PROVIDER_CACHE_MS;
let _stale_interface = interface_dump();
check(_stale_interface == _interface_result && _deferred_provider_calls[1]?.object == 'network.interface',
	'expired interface snapshot stays available while a refresh runs');
invalidate_topology_provider_cache();
_deferred_provider_calls[1].callback(0, { interface: [{ interface: 'stale', up: true }] });
check(interface_dump_cache == null,
	'interface callback from before invalidation cannot repopulate stale state');
let _device_empty = device_dump();
check(length(_device_empty.device) == 0 && device_dump_pending && _deferred_provider_calls[2]?.object == 'network.device',
	'device dump starts an async request and returns without waiting');
_deferred_provider_calls[2].callback(0, { device: [{ name: 'eth0', type: 'ethernet' }] });
check(device_dump_cache?.device?.[0]?.name == 'eth0' && device_dump_pending == false,
	'device dump callback publishes the returned snapshot');
check(_sync_provider_calls == 0,
	'topology provider snapshots never use synchronous ubus calls');
device_dump_cache_ms = monotonic_ms() - TOPOLOGY_PROVIDER_CACHE_MS;
device_dump();
_deferred_provider_calls[3].callback(7, null);
let _failed_provider_call_count = length(_deferred_provider_calls);
device_dump();
check(!device_dump_pending && device_dump_request == null && length(_deferred_provider_calls) == _failed_provider_call_count,
	'device provider timeout clears the pending request and enters retry backoff');
device_dump_retry_after_ms = 0;
device_dump();
check(device_dump_pending && length(_deferred_provider_calls) == _failed_provider_call_count + 1,
	'device provider refresh retries after backoff');
conn = _harness_conn;

/* interface_dump(): netifd-shape runtime interfaces.  Custom WANs (isp-b,
 * fiber) are present and reached via route/rule evidence, not wan[0-9]+ names. */
interface_dump = function() {
	return {
		interface: [
			{ interface: 'lan', device: 'br-lan', proto: 'static', up: true },
			{ interface: 'wan', device: 'eth1', proto: 'dhcp', up: true },
			{ interface: 'isp-b', device: 'ppp0', l3_device: 'ppp0', proto: 'pppoe', up: true },
			{ interface: 'fiber', device: 'eth2', proto: 'dhcp', up: true }
		]
	};
};

/* run(): fake command provider.  ip route/rule evidence points at eth1 (wan),
 * eth2 (fiber) and ppp0 (isp-b) so ALL THREE custom WANs are discovered without
 * any name-based guess.  nft returns a scripted ruleset for fingerprint tests. */
let _KNOWN_CMDS = [
	'ip -j -4 route show table all default',
	'ip -j -6 route show table all default',
	'ip -j -4 rule show',
	'ip -j -6 rule show',
	'nft -j list ruleset'
];
let _UCI_FIREWALL = "firewall.@defaults[0]=defaults\nfirewall.@defaults[0].forward='REJECT'\n";

let _core_run = run;
let _log_service_present = false;
let _logread_invocations = 0;
run = function(argv) {
	let cmd = join(' ', map(argv ?? [], shell_quote));
	if ((argv ?? [])[0] == 'mkdir' || (argv ?? [])[0] == 'mv') return _core_run(argv);
	if ((argv ?? [])[0] == 'sha256sum') return _core_run(argv);
	if (cmd == 'ubus -S list log') return _log_service_present ? { rc: 0, out: 'log\n' } : { rc: 4, out: '' };
	if ((argv ?? [])[0] == 'logread') {
		_logread_invocations++;
		return { rc: 0, out: 'Out of memory: Killed process 123 (example)\n' };
	}
	if (cmd == 'uci -q show firewall' || cmd == 'uci show firewall') return { rc: 0, out: _UCI_FIREWALL };
	if (cmd == 'ip -j -4 route show table all default') {
		return { rc: 0, out: jstr([
			{ dst: 'default', dev: 'eth1', table: 254 },
			{ dst: 'default', dev: 'eth2', table: 100 },
			{ dst: 'default', dev: 'ppp0', table: 200 }
		]) };
	}
	/* ip_json_support() probes `ip -j -4 route show` (without a table
	 * selector) to detect a JSON-capable iproute2 before trusting route
	 * evidence.  A device that advertises `ip` must answer that probe, or
	 * every path degrades to netifd-fallback/unresolved and the multi-WAN/PBR
	 * compatibility rule legitimately blocks all candidates. */
	if (cmd == 'ip -j -4 route show') {
		return { rc: 0, out: jstr([
			{ dst: 'default', dev: 'eth1', table: 254 },
			{ dst: 'default', dev: 'eth2', table: 100 },
			{ dst: 'default', dev: 'ppp0', table: 200 }
		]) };
	}
	if (cmd == 'ip -j -6 route show table all default')
		return { rc: 0, out: '[]' };
	if (cmd == 'ip -j -4 rule show') {
		return { rc: 0, out: jstr([
			{ priority: 3000, oif: 'eth1', table: 254 },
			{ priority: 3001, oif: 'eth2', table: 100 },
			{ priority: 3002, lookup: 200 }
		]) };
	}
	if (cmd == 'ip -j -6 rule show') return { rc: 0, out: '[]' };
	if (cmd == 'nft -j list ruleset') return { rc: 0, out: _NFT_RULESET };
	if (cmd == 'uci -q get performance-manager.main.persistent_dir') return { rc: 0, out: '/tmp/pm-harness\n' };
	if (cmd == 'uname -m') return { rc: 0, out: 'x86_64\n' };
	return { rc: 1, out: '' };
};

/* A missing logging ubus object makes the real logread client retry for
 * several seconds on minimal/container images.  Verify the production Core
 * short-circuits only that exact absent-object result, while the normal path
 * still queries and records OOM evidence when logging is available. */
let _oom_absent_log = recent_oom_state();
check(_oom_absent_log === false && _logread_invocations == 0,
	'recent_oom_state skips logread when ubus reports absent log service',
	{ recentOom: _oom_absent_log, logreadInvocations: _logread_invocations });
_log_service_present = true;
let _oom_present_log = recent_oom_state();
check(_oom_present_log === true && _logread_invocations == 1,
	'recent_oom_state preserves logread OOM detection when log service exists',
	{ recentOom: _oom_present_log, logreadInvocations: _logread_invocations });

/* device_dump(): netifd device topology with parent relations + types.  A PPPoE
 * (ppp0) rides over a VLAN (eth1.100) which rides over a physical NIC (eth1);
 * wlan-radio0 is a non-`wlan0`-named wireless device. */
device_dump = function() {
	return {
		device: [
			{ name: 'br-lan', type: 'bridge', parent: null },
			{ name: 'eth1', type: 'ethernet', parent: null },
			{ name: 'eth1.100', type: 'vlan', parent: 'eth1' },
			{ name: 'ppp0', type: 'pppoe', parent: 'eth1.100' },
			{ name: 'eth2', type: 'ethernet', parent: null },
			{ name: 'wg0', type: 'wireguard', parent: null },
			{ name: 'wlan-radio0', type: 'wireless', parent: null }
		]
	};
};

/* stable_target(): only physical NICs resolve to a stable tunable; logical/
 * tunnel/VLAN devs do not, so underlay_chain walks to the real NIC. */
stable_target = function(runtime) {
	let map2 = {
		'eth1': { stableId: 'nic:pci:0000:00:01.0', driver: 'hv_netvsc', runtimeName: 'eth1' },
		'eth2': { stableId: 'nic:pci:0000:00:02.0', driver: 'e1000e', runtimeName: 'eth2' }
	};
	let r = map2[runtime];
	if (!r) return { stableId: null, driver: null, runtimeName: runtime };
	let o = {}; for (let k in keys(r)) o[k] = r[k];
	return o;
};

/* netdevs(): runtime netdev inventory.  Only physical NICs carry a targetRef. */
netdevs = function() {
	return [
		{ name: 'eth1', operstate: 'up', type: 1, mtu: 1500, address: '02:00:00:00:00:01', driver: 'hv_netvsc', targetRef: 'nic:pci:0000:00:01.0', tunable: true },
		{ name: 'eth1.100', operstate: 'up', type: 1, mtu: 1500, address: '02:00:00:00:00:01', driver: null, targetRef: null, tunable: false },
		{ name: 'ppp0', operstate: 'up', type: 512, mtu: 1492, address: '', driver: null, targetRef: null, tunable: false },
		{ name: 'eth2', operstate: 'up', type: 1, mtu: 1500, address: '02:00:00:00:00:02', driver: 'e1000e', targetRef: 'nic:pci:0000:00:02.0', tunable: true },
		{ name: 'wg0', operstate: 'down', type: 65534, mtu: 1420, address: '', driver: null, targetRef: null, tunable: false },
		{ name: 'wlan-radio0', operstate: 'up', type: 1, mtu: 1500, address: '02:00:00:00:00:03', driver: 'mt7915', targetRef: null, tunable: false }
	];
};

/* integration_state(): a WireGuard interface is globally present, but that must
 * NOT label a plain WAN path as vpn_tunnel (path-specific classification). */
integration_state = function() {
	return {
		openclash: false, passwall: false, homeproxy: false, sqm: false,
		qosify: false, mwan3: true, pbr: true, wireguard: true, openvpn: false,
		docker: false, transparentProxy: false
	};
};

/* ---- real Core behavior assertions -------------------------------------- */

print('== [1] Multi-WAN / PBR: real route/rule evidence -> custom WANs ==\n');
let ev = wan_candidates_evidence();
let evNames = map(ev, function(w) { return w.interface; });
sort(evNames);
check(index(evNames, 'isp-b') >= 0, 'wan_candidates_evidence includes isp-b', evNames);
check(index(evNames, 'fiber') >= 0, 'wan_candidates_evidence includes fiber', evNames);
check(index(evNames, 'wan') >= 0, 'wan_candidates_evidence includes wan', evNames);

let topo = topology();
let wc = map(topo.wanCandidates ?? [], function(x) { return x; });
sort(wc);
check(index(wc, 'isp-b') >= 0, 'topology().wanCandidates includes isp-b', wc);
check(index(wc, 'fiber') >= 0, 'topology().wanCandidates includes fiber', wc);
let pathIds = map(topo.paths ?? [], function(p) { return p.id; });
check(index(pathIds, 'path:lan-to-isp-b') >= 0, 'topology().paths includes path:lan-to-isp-b', pathIds);
check(index(pathIds, 'path:lan-to-fiber') >= 0, 'topology().paths includes path:lan-to-fiber', pathIds);

print('== [2] underlay resolver: PPPoE -> VLAN -> physical NIC ==\n');
let ul = underlay_chain({ interface: 'isp-b', device: 'ppp0', l3_device: 'ppp0', proto: 'pppoe' });
check(ul.target?.stableId == 'nic:pci:0000:00:01.0', 'pppoe chain resolves to physical eth1 NIC', ul);
check(index(ul.chain ?? [], 'ppp0') >= 0 && index(ul.chain ?? [], 'eth1.100') >= 0 && index(ul.chain ?? [], 'eth1') >= 0,
	'underlay_chain([ppp0,eth1.100,eth1]) walks full path', ul.chain);

print('== [3] Workload Class is path-specific (global WireGuard must not leak) ==\n');
let wl_wan = derive_workload({ id: 'path:lan-to-wan', proto: 'dhcp', underlayChain: ['eth1'] });
check(index(wl_wan, 'vpn_tunnel') < 0, 'plain WAN path is NOT vpn_tunnel despite global WireGuard', wl_wan);
check(index(wl_wan, 'plain_forwarding') >= 0, 'plain WAN path is plain_forwarding', wl_wan);
let wl_p1 = derive_workload({ id: 'path:lan-to-isp-b', proto: 'pppoe', underlayChain: ['ppp0', 'eth1.100', 'eth1'] });
check(index(wl_p1, 'pppoe') >= 0, 'pppoe WAN path is pppoe', wl_p1);
check(index(wl_p1, 'vpn_tunnel') < 0, 'pppoe-over-vlan path is NOT vpn_tunnel', wl_p1);
let wl_vpn = derive_workload({ id: 'path:lan-to-wg', proto: null, underlayChain: ['wg0'] });
check(index(wl_vpn, 'vpn_tunnel') >= 0, 'path traversing wg0 IS vpn_tunnel', wl_vpn);
let wl_wifi = derive_workload({ id: 'path:lan-to-wifi', proto: null, underlayChain: ['wlan-radio0'] });
check(index(wl_wifi, 'wireless') >= 0, 'non-wlan0-named wireless device -> wireless class', wl_wifi);

print('== [4] fastpath nft fingerprint: real expected-delta attribution ==\n');
/* Control: fastpath offload disabled -> NO PM flowtable/flow-rule present. */
_NFT_RULESET = '{"nftables":[{"metainfo":{}},{"chain":{"family":"inet","table":"fw4","name":"forward"}}]}';
/* The Core reuses one nft snapshot for a short window and drops it on the ubus
 * interface/network/firewall events that a real ruleset change fires.  This
 * mock swaps the ruleset without an event, so replay the invalidation the
 * event would have caused before reading the new live state. */
nft_snapshot_invalidate();
let snap_ctl = nft_snapshot();
let fp_ctl = nft_ruleset_fingerprint([ 'fastpath-mask-nft' ]);
check(nft_unchanged(snap_ctl, snap_ctl).comparable, 'nft_unchanged(control,control) == true');
/* Candidate: fastpath offload enabled -> PM flowtable `ft` + `flow add @ft`. */
_NFT_RULESET = '{"nftables":[{"metainfo":{}},{"chain":{"family":"inet","table":"fw4","name":"forward"}},' +
	'{"flowtable":{"family":"inet","table":"fw4","name":"ft"}},' +
	'{"rule":{"family":"inet","table":"fw4","chain":"forward","expr":[' +
	'{"match":{"left":{"meta":{"key":"l4proto"}},"op":"==","right":{"set":["tcp","udp"]}}},' +
	'{"flow":{"flowtable":"@ft","op":"add"}}]}}]}';
nft_snapshot_invalidate();
let snap_cand = nft_snapshot();
let fp_cand = nft_ruleset_fingerprint([ 'fastpath-mask-nft' ]);
/* The unmasked fingerprint reflects the candidate's own flowtable/rule toggle ... */
check(fp_ctl != fp_cand, 'candidate-only PM flow offload changes the unmasked fingerprint', { fp_ctl, fp_cand });
/* ... and expected-delta accepts EXACTLY the PM flowtable + flow-rule toggle. */
check(nft_comparable(snap_ctl, snap_cand).comparable, 'nft_comparable(control,candidate-only-flowoffload) == true');
check(!nft_unchanged(snap_ctl, snap_cand).comparable, 'nft_unchanged(control,candidate-only-flowoffload) == false');

let _cap_unknown = { capabilities: [
	{ id: 'fastpath.firewall', targetRef: null, provider: 'firewall4/external', availability: 'unknown', adjustable: false, dynamic: true },
	{ id: 'network.test', targetRef: null, provider: 'linux', availability: 'available', adjustable: false, dynamic: false }
] };
let _cap_candidate = { capabilities: [
	{ id: 'fastpath.firewall', targetRef: null, provider: 'firewall4/external', availability: 'available', adjustable: false, dynamic: true, active: true },
	{ id: 'network.test', targetRef: null, provider: 'linux', availability: 'available', adjustable: false, dynamic: false }
] };
let _cap_external_drift = { capabilities: [
	{ id: 'fastpath.firewall', targetRef: null, provider: 'firewall4/external', availability: 'available', adjustable: false, dynamic: true },
	{ id: 'network.test', targetRef: null, provider: 'linux', availability: 'unavailable', adjustable: false, dynamic: false }
] };
check(capability_hash(_cap_unknown) == capability_hash(_cap_candidate), 'dynamic fastpath availability does not drift on its authorized candidate');
check(capability_hash(_cap_unknown) != capability_hash(_cap_external_drift), 'unrelated capability availability drift remains visible');
let _masked_fastpath_keys = [ 'firewall.@defaults[0].flow_offloading', 'firewall.@defaults[0].flow_offloading_hw', 'fastpath-expected-delta' ];
_UCI_FIREWALL = "firewall.@defaults[0]=defaults\nfirewall.@defaults[0].forward='REJECT'\n";
let _uci_without_fastpath = masked_uci_digest('firewall', _masked_fastpath_keys);
_UCI_FIREWALL += "firewall.@defaults[0].flow_offloading='1'\n";
let _uci_with_fastpath = masked_uci_digest('firewall', _masked_fastpath_keys);
check(_uci_without_fastpath == _uci_with_fastpath, 'absent-to-present action-masked UCI value preserves integration identity');
_UCI_FIREWALL += "firewall.@defaults[0].input='DROP'\n";
check(_uci_without_fastpath != masked_uci_digest('firewall', _masked_fastpath_keys), 'unmasked UCI drift remains visible');

/* Unrelated external drift (a different chain rule) must invalidate. */
let _NFT_EXTERNAL = '{"nftables":[{"metainfo":{}},{"chain":{"family":"inet","table":"fw4","name":"forward"}},' +
	'{"flowtable":{"family":"inet","table":"fw4","name":"ft"}},' +
	'{"rule":{"family":"inet","table":"fw4","chain":"forward","expr":[' +
	'{"match":{"left":{"meta":{"key":"l4proto"}},"op":"==","right":{"set":["tcp","udp"]}}},' +
	'{"flow":{"flowtable":"@ft","op":"add"}}] }},' +
	'{"rule":{"family":"inet","table":"fw4","chain":"forward","dnat":{"to":["1.2.3.4"]}}}]}';
_NFT_RULESET = _NFT_EXTERNAL;
nft_snapshot_invalidate();
let snap_ext = nft_snapshot();
let fp_ext = nft_ruleset_fingerprint([ 'fastpath-mask-nft' ]);
check(fp_cand != fp_ext, 'unrelated external nft rule changes fingerprint', { fp_cand, fp_ext });
check(!nft_comparable(snap_cand, snap_ext).comparable, 'nft_comparable(candidate, external-drift) == false');

print('== [5] measurement methodology mismatch (real Core) ==\n');
let ctl_raw = { methodology: { host: 'server-A', port: 5201, reverse: false, parallel: 1, duration: 10 }, endpoint: { host: 'server-A', tool: 'iperf3' } };
let cand_raw = { methodology: { host: 'server-B', port: 5201, reverse: true, parallel: 16, duration: 60 }, endpoint: { host: 'server-B', tool: 'iperf3' } };
let ctl = measurement_methodology(ctl_raw);
let cand = measurement_methodology(cand_raw);
check(!methodology_matches(ctl_raw, cand_raw), 'methodology mismatch detected (host/reverse/parallel/duration)', { ctl, cand });
let twin_raw = { methodology: { host: 'server-A', port: 5201, reverse: false, parallel: 1, duration: 10 }, endpoint: { host: 'server-A', tool: 'iperf3' } };
check(methodology_matches(ctl_raw, twin_raw), 'identical methodology matches');
let latency_changed = { methodology: { host: 'server-A', port: 5201, reverse: false, parallel: 1, duration: 10,
	latencyProbe: 'icmp-echo', latencySamples: 40, latencyIntervalMs: 100 }, endpoint: { host: 'server-A', tool: 'iperf3' } };
check(!methodology_matches(ctl_raw, latency_changed), 'latency sampling methodology drift is detected');

print('== [6] Conservative semantics: real conservative_auto_tick gating ==\n');
/* Authorization is now explicit in production. Seed a bounded, valid grant
 * through the real Core API before exercising the safe-direct path. */
let _autonomy_grant = authorization_grant({
	mode: 'smart_autopilot',
	scopes: [ 'policy_auto_apply', 'temporary_experiments' ],
	actionIds: [ 'nic.ring.floor' ],
	targetRefs: [ 'nic:pci:0000:00:01.0' ],
	durationSeconds: 600,
	expectedRevision: 0,
	requestId: 'harness-autonomy-grant-001'
});
check(_autonomy_grant.ok === true, 'explicit smart-autopilot grant authorizes only its scoped candidate', _autonomy_grant);
/* health guard blocks first. */
system_guard = function() { return { pass: false, faults: ['thermal'] }; };
in_maintenance_window = function() { return true; };
let _auto_sample = {
	bootId: boot_id(), topologyGeneration: topology_generation, monotonicMs: monotonic_ms() + 1000,
	interfaces: { eth1: { rxBytes: 1000, txBytes: 1000 } }
};
let c1 = conservative_auto_tick(_auto_sample);
check(c1.state == 'health-guard', 'conservative_auto_tick blocked by health guard', c1);
/* healthy + safe candidate -> applies via apply_ring. */
system_guard = function() { return { pass: true }; };
let _applied = null;
apply_ring = function(action, opts) { _applied = action; return { ok: true, actionId: action.id }; };
candidate_actions = function() { return [{ id: 'nic.ring.floor', applyTarget: 'nic:pci:0000:00:01.0', risk: 'safe', requiresBenchmark: false, persistenceClass: 'pm_policy_replay', commitPolicy: 'policy_replay_on_accept', reason: 'Hyper-V hv_netvsc ring is below the conservative 1024 floor while hardware maximum supports it.', params: { rxFloor: 1024 } }]; };
let _hist = null;
history = function(ev, data) { if (ev == 'conservative.action') _hist = data; };
_auto_sample.monotonicMs += 1000;
json_write(`${state_dir()}/telemetry/assisted-previous-eth1.json`, {
	bootId: _auto_sample.bootId, topologyGeneration: _auto_sample.topologyGeneration,
	monotonicMs: _auto_sample.monotonicMs - 1000,
	interfaces: { eth1: { rxBytes: 1000, txBytes: 1000 } }
});
let c2 = conservative_auto_tick(_auto_sample);
check(c2.state == 'applied', 'conservative_auto_tick applies a safe candidate', c2);
check(_applied != null && _applied.id == 'nic.ring.floor', 'apply_ring called with the SAFE_ACTIONS candidate', _applied);
check(_hist != null && _hist.ok == true, 'conservative applied event recorded to history', _hist);
fs.unlink(`${state_dir()}/conservative-last-attempt.json`);
/* General safe candidates are NOT auto-applied without a validated Rill choice. */
candidate_actions = function() { return [{ id: 'nic.ring.floor', applyTarget: 'nic:pci:0000:00:01.0', risk: 'safe', params: { rxFloor: 1024 } }]; };
_auto_sample.monotonicMs += 1000;
let c_generic = conservative_auto_tick(_auto_sample);
check(c_generic.state == 'noop' && c_generic.selection?.selectedActionId == 'pm.noop', 'generic safe candidate falls back to NOOP without a validated Rill choice', c_generic);
check(_applied?.id == 'nic.ring.floor', 'apply_ring not called for generic safe candidate', _applied);
/* benchmark/unsafe/unknown candidates are NEVER auto-applied. */
candidate_actions = function() { return [{ id: 'network.backlog', risk: 'benchmark' }]; };
_auto_sample.monotonicMs += 1000;
let c3 = conservative_auto_tick(_auto_sample);
check(c3.state == 'noop' && c3.selection?.selectedActionId == 'pm.noop', 'benchmark-flagged candidate falls back to NOOP', c3);
check(_applied?.id == 'nic.ring.floor', 'apply_ring not called for non-safe candidate', _applied);
/* never races an active benchmark experiment. */
benchmark_active = function() { return true; };
candidate_actions = function() { return [{ id: 'nic.ring.floor', risk: 'safe' }]; };
_auto_sample.monotonicMs += 1000;
let c4 = conservative_auto_tick(_auto_sample);
check(c4.state == 'benchmark-active', 'conservative_auto_tick defers while benchmark active', c4);
benchmark_active = function() { return false; };

print('== [7] Rill fail-closed: unavailable + malformed (real socket) ==\n');
/* Unavailable: no listener at the configured socket path. */
let r1 = rill_send({ op: 'status' });
check(!r1.ok && r1.state == 'not-provisioned' && r1.connected === false && r1.fullySent === false && r1.responseReceived === false,
	'rill_send classifies missing external Runtime without peer uncertainty', r1);

print('== [8] Exact Rill decision reservation: single production owner ==\n');
read=_core_read;
let _decision='0123456789abcdef0123456789abcdef';
rill_bindings[_decision]={schemaVersion:RILL_BINDINGS_SCHEMA_VERSION,decisionId:_decision,actionId:'nic.ring.floor',candidateId:'nic.ring.floor',businessActionId:'nic.ring.floor',contextKey:'ctx-v1:harness',goal:'balanced',modelGeneration:2,topologyGeneration:topology_generation,selectorMode:'conservative',advisory:true,confidence:0.8,executionAuthority:'safe-direct',bootId:boot_id(),atMs:monotonic_ms()};
let reserved=rill_binding_reserve(_decision,'nic.ring.floor','safe-direct','transaction','tx-harness-a');
check(reserved != null && reserved.ownerId == 'tx-harness-a', 'first exact decision reservation succeeds', reserved);
let duplicate=rill_binding_reserve(_decision,'nic.ring.floor','safe-direct','transaction','tx-harness-b');
check(duplicate == null, 'second exact decision reservation is rejected', duplicate);
check(rill_binding_peek(_decision) == null, 'reserved decision is absent from fresh advisory bindings', rill_bindings);
let journal_row=json(fs.readfile(rill_execution_path(_decision)) ?? '{}');
check(journal_row.ownerId == 'tx-harness-a' && journal_row.executionState == 'reserved' && journal_row.mutationStarted === false,
	'reservation owner is durable before mutation', journal_row);
check(rill_execution_mark_mutation_started(reserved) === true, 'mutation ownership is durably transferred', null);
rill_outcome_schedule_hook=null;
let intent=rill_prepare_outcome(reserved,'health_only',0.0,'tx-harness-a','committed');
check(intent.ok === false && intent.state == 'unvalidated-outcome-rejected', 'health-only evidence cannot create Outcome intent', intent);
let outcome_row=json(fs.readfile(rill_execution_path(_decision)) ?? '{}');
check(outcome_row.executionState == 'executing' && outcome_row.validated == null,
	'health-only rejection leaves no fake validated state', outcome_row);
check(rill_execution_finalize_without_outcome(reserved, 'retired-no-valid-outcome', 'no-controlled-ab-evidence', { measurementClass: 'health_only' }) === true,
	'executed advisory is retired without fake Outcome delivery', null);
outcome_row=json(fs.readfile(rill_execution_path(_decision)) ?? '{}');
check(outcome_row.executionState == 'retired-no-valid-outcome' && outcome_row.mayHaveReachedPeer === false,
	'no-outcome terminal state is durable', outcome_row);
fs.unlink(rill_execution_path(_decision));
fs.unlink(tx_path('tx-harness-a'));

print('== [9] Verified plan digest: SHA-256 content binding ==\n');
let digest_a=sha256_json({actionId:'network.backlog',candidate:'2000'});
let digest_b=sha256_json({actionId:'network.backlog',candidate:'3000'});
check(match(digest_a ?? '', /^[a-f0-9]{64}$/), 'verified plan digest is full SHA-256', digest_a);
check(digest_a != digest_b, 'verified plan digest changes with plan content', {digestA:digest_a,digestB:digest_b});

print('HARNESS-COMPLETE failures=' + _failures + '\n');
if (_failures > 0) exit(1);
exit(0);
