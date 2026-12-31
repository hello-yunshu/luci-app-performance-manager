'use strict';
'require baseclass';

/*
 * Presentation-layer dictionary for Performance Manager.
 *
 * The ubus/ucode backend owns the contract: it returns stable machine values
 * (enum ids, action ids, UUIDs, hashes, millisecond counters).  Those values
 * must never be shown to the user directly.  Every view renders text through
 * this module, which maps a contract value to a translated label and always
 * falls back to a translated "unknown" label instead of leaking the raw value.
 *
 * Raw values stay available for troubleshooting, but only inside a collapsed
 * "technical details" block that the views build themselves.
 */

const UNKNOWN = _('Unknown');
const UNKNOWN_STATE = _('Unknown state');
const UNKNOWN_REASON = _('Unknown reason');
const UNKNOWN_ACTION = _('Unknown action');
const UNKNOWN_CAPABILITY = _('Unknown capability');
const DASH = '—';

const AUTOMATION = {
	manual: _('Manual'),
	conservative: _('Conservative'),
	assisted: _('Assisted'),
	smart_approval: _('Smart Approval'),
	smart_autopilot: _('Smart Autopilot')
};

const GOAL = {
	balanced: _('Balanced'),
	throughput: _('Throughput first'),
	latency: _('Latency first'),
	cpu_efficiency: _('CPU efficiency first')
};

const RUNTIME_STATUS = {
	'Runtime · Disabled': _('Runtime disabled'),
	'Runtime · Binary invalid': _('Runtime binary invalid'),
	'Runtime · Not provisioned': _('Runtime not provisioned'),
	'Runtime · Unavailable': _('Runtime unavailable'),
	'Runtime · Version mismatch': _('Runtime version mismatch'),
	'Runtime · Error': _('Runtime needs attention'),
	'Runtime · Missing capabilities': _('Runtime missing capabilities'),
	'Runtime · Unhealthy': _('Runtime unhealthy'),
	'Runtime · Learning': _('Runtime learning'),
	'Runtime · Available': _('Runtime available')
};

const RUNTIME_STATUS_OVERVIEW = {
	'Runtime · Not provisioned': _('Not provisioned'),
	'Runtime · Available': _('Available')
};

const GUARD_REASON = {
	'failsafe-required': _('Failsafe is disabled; enable it before new changes'),
	'low-memory': _('Low available memory'),
	'recent-oom': _('Recent out-of-memory kill'),
	'high-cpu-load': _('High CPU load'),
	'high-cpu-steal': _('High CPU steal from virtualisation'),
	'thermal-hot': _('Device temperature too high'),
	'state-storage-unavailable': _('State storage unavailable'),
	'persistent-storage-unavailable': _('Persistent storage unavailable')
};

const SMART_REASON = {
	'deterministic-core-fallback': _('Using the deterministic core policy'),
	'no-legal-action': _('No action is allowed right now'),
	'smart-rill-opt-out': _('Rill decisions are disabled'),
	'confidence-below-policy': _('Confidence is below the policy threshold'),
	'recommended-for-benchmark': _('Recommended for a performance test only'),
	'missing-exact-decision': _('No exact decision is available'),
	'rill-selected-noop': _('The Rill selection requires no change'),
	'runtime-selected-eligible-candidate': _('Rill selected an eligible candidate'),
	'evaluation-route-unresolved': _('The evaluation path could not be resolved'),
	'health-regression': _('Health regressed during the test'),
	'validated-controlled-ab': _('Validated by a controlled A/B test'),
	'same-attempt-already-applied': _('The same attempt was already applied')
};

const RILL_REASON = {
	disabled: _('Runtime disabled'),
	'not-provisioned': _('Runtime not provisioned'),
	'external-runtime-not-provisioned': _('The external Rill runtime is not installed'),
	'binary-invalid': _('Runtime binary invalid'),
	starting: _('The Rill runtime is starting'),
	'unavailable': _('Runtime unavailable'),
	'incompatible': _('The Rill runtime is incompatible'),
	incompatibleRuntime: _('The Rill runtime is incompatible'),
	unhealthy: _('The Rill runtime is unhealthy'),
	'runtime-version-mismatch': _('Runtime version mismatch'),
	'runtime-unavailable': _('The Rill runtime is unavailable'),
	'runtime-state-invalid': _('The saved Rill runtime state is invalid'),
	'runtime-spawn-failed': _('The Rill runtime could not be started'),
	'empty-response': _('The Rill runtime returned an empty response'),
	'bad-response': _('The Rill runtime returned an unreadable response'),
	'oversized-local-context': _('The local context is too large to send to Rill'),
	'unsupported-operation': _('The Rill runtime does not support this operation'),
	'sent-unknown-journal-failed': _('The request was sent but its journal could not be recorded'),
	throttled: _('Rill decisions are throttled; try again shortly'),
	'no-available-actions': _('No action is available for Rill to rank'),
	'invalid-observe-response': _('Observation response was invalid'),
	'binding-registration-failed': _('Decision binding could not be registered'),
	'duplicate-candidate-id': _('Duplicate candidate identifier'),
	'duplicate-ranking-candidate-id': _('The ranking contains a duplicate candidate identifier'),
	'rill-selected-candidate-missing': _('The selected candidate no longer exists'),
	'rill-score-invalid': _('The reported score is invalid'),
	'rill-ranking-candidate-unknown': _('The ranking contains an unknown candidate'),
	'mode-policy-blocked': _('Blocked by the current mode policy'),
	'target-unresolved': _('The target could not be resolved'),
	'compatibility-blocked': _('Compatibility check failed'),
	'action-cooldown': _('The action is cooling down'),
	'negative-reward': _('The last result reduced measured performance'),
	'validated-success': _('The last result was validated successfully'),
	'success-debounce': _('Cooling down after a validated success'),
	'health-regression-rollback': _('Cooling down after a health-driven rollback'),
	'execution-failure': _('Cooling down after an execution failure'),
	'missing-required-capability': _('Required capability is missing'),
	'model-unhealthy': _('Model is unhealthy'),
	'response-not-object': _('The Rill response was not an object'),
	'ok-not-boolean': _('The Rill response did not report a valid status'),
	'status-fields-invalid': _('The Rill status response is malformed'),
	'status-version-missing': _('The Rill status response has no version'),
	'decision-id-invalid': _('The decision identifier is invalid'),
	'recommendation-invalid': _('The recommendation is invalid'),
	'confidence-invalid': _('The reported confidence is invalid'),
	'scores-invalid': _('The reported scores are invalid'),
	'score-row-invalid': _('A score row is invalid'),
	'score-candidate-duplicate': _('A candidate appears twice in the scores'),
	'score-action-unknown': _('The scores contain an unknown action'),
	'recommendation-action-unknown': _('The recommended action is unknown'),
	'outcome-not-accepted': _('The Rill runtime rejected the outcome')
};

const LEARNING_STAGE = {
	cold: _('Not enough samples'),
	warming: _('Learning'),
	ready: _('Ready for decisions'),
	drifted: _('Performance changed too much')
};

const RISK = {
	safe: _('Safe'),
	caution: _('Use with caution'),
	benchmark: _('Test only'),
	dangerous: _('High risk'),
	none: _('None')
};

const SCOPE = {
	system: _('System'),
	device: _('Device'),
	interface: _('Network interface'),
	service: _('Service'),
	radio: _('Wireless'),
	storage: _('Storage')
};

const AVAILABILITY = {
	available: _('Available'),
	unavailable: _('Unavailable'),
	degraded: _('Limited'),
	unknown: _('Unknown')
};

const MEASUREMENT_QUALITY = {
	controlled_ab: _('Controlled A/B comparison'),
	passive_before_after: _('Passive before and after'),
	health_only: _('Health observation only'),
	invalid: _('Invalid (not adopted)')
};

const STATE = {
	planned: _('Planned'),
	locked: _('Locked'),
	snapshotted: _('Snapshot taken'),
	pending: _('Pending'),
	applied: _('Applied'),
	verified: _('Verified'),
	awaiting_confirm: _('Waiting for confirmation'),
	committed: _('Committed'),
	rolled_back: _('Rolled back'),
	failed: _('Failed'),
	awaiting_control: _('Waiting for baseline evidence'),
	candidate_applied: _('Candidate applied'),
	completed: _('Completed'),
	stopped: _('Stopped')
};

const ROUTE_PROVIDER = {
	'ip-full+rtnl-events': _('Full routing tools (ip-full with route events)'),
	'netifd-fallback': _('netifd fallback'),
	unresolved: _('Not resolved')
};

const WORKLOAD_CLASS = {
	plain_forwarding: _('Plain forwarding'),
	local_endpoint: _('Local endpoint'),
	transparent_proxy: _('Transparent proxy'),
	vpn_tunnel: _('VPN tunnel'),
	pppoe: _('PPPoE'),
	wireless: _('Wireless'),
	storage_service: _('Storage service')
};

const PROVIDER = {
	'openwrt-netifd': _('OpenWrt netifd'),
	'linux-kernel': _('Linux kernel'),
	'linux-sysctl': _('Linux sysctl'),
	'driver-ethtool': _('Network driver (ethtool)'),
	'netifd-fallback': _('netifd fallback'),
	'nl80211/iw': _('Wireless stack (nl80211/iw)'),
	'firewall4/external': _('Firewall (firewall4 or third party)')
};

const OWNERSHIP = {
	user: _('User configuration'),
	external: _('Managed externally'),
	preexisting: _('Pre-existing configuration'),
	performance_manager: _('Performance Manager'),
	unknown: _('Unknown')
};

const POLICY = {
	'observe-respect': _('Observe only (respect existing configuration)'),
	'observe-protect-preexisting': _('Observe only (protect pre-existing configuration)'),
	'benchmark-only': _('Test only'),
	'discover-only-until-explicit-controlled-ab': _('Discover only (requires an explicit controlled A/B test)'),
	'conditional-capacity-benchmark-only': _('Capacity test only when conditions are met'),
	'observe-analyze; channel/width/txpower require explicit benchmark': _('Observe and analyse only (channel, width and transmit power require an explicit test)'),
	'observe; benchmark-only; functional-correctness-hard-fail': _('Observe only; test only; functional correctness is a hard requirement')
};

const AUTHORITY = {
	'advisory-only': _('Advisory only (never applied automatically)')
};

const TRANSPORT = {
	unavailable: _('Not connected'),
	connected: _('Connected'),
	subprocess: _('Local subprocess')
};

const PROFILE = {
	minimal: _('Minimal'),
	recommended: _('Recommended'),
	wireless: _('Wireless'),
	diagnostics: _('Diagnostics'),
	'performance-x86': _('High performance (x86)')
};

const CONFIDENCE_LEVEL = {
	high: _('High'),
	medium: _('Medium'),
	low: _('Low')
};

const EVALUATION_SEMANTICS = {
	local: _('Local path'),
	forwarding: _('Forwarding path')
};

const BENCHMARK_STATUS = {
	'endpoint-required': _('Needs endpoint test'),
	blocked: _('Unavailable')
};

const CLIENT_ROLE = {
	'lan-client': _('LAN client'),
	'router-local-client': _('Router local client')
};

const DISPOSITION = {
	respect: _('Respect existing configuration'),
	analyze: _('Analyse only')
};

const INTEGRATION = {
	openclash: _('OpenClash proxy'),
	passwall: _('PassWall proxy'),
	homeproxy: _('HomeProxy proxy'),
	sqm: _('SQM shaping'),
	qosify: _('qosify classification'),
	mwan3: _('mwan3 multi-WAN'),
	pbr: _('PBR policy routing'),
	wireguard: _('WireGuard'),
	openvpn: _('OpenVPN'),
	docker: _('Docker'),
	transparentProxy: _('Transparent proxy')
};

/* Name and one-line description for every action capability id the backend
 * can return.  Used for both action cards and capability cards. */
const ENTITIES = {
	'nic.ring.floor': {
		name: _('NIC ring buffer (conservative floor)'),
		desc: _('Raise the network card ring buffer to the conservative floor of 1024 to reduce packet drops under load.')
	},
	'nic.ring': {
		name: _('NIC ring buffer'),
		desc: _('Observe the receive and transmit ring buffer sizes of the network card.')
	},
	'nic.coalescing': {
		name: _('NIC interrupt coalescing'),
		desc: _('Adjust interrupt coalescing to trade latency against CPU usage.')
	},
	'nic.offload': {
		name: _('NIC offload features'),
		desc: _('Observe hardware offload features of the network card without changing existing settings.')
	},
	'network.backlog': {
		name: _('Kernel receive backlog'),
		desc: _('Adjust the maximum length of the kernel receive backlog queue.')
	},
	'network.budget': {
		name: _('Kernel polling budget'),
		desc: _('Adjust how many packets the kernel processes per soft-interrupt poll.')
	},
	'network.buffers': {
		name: _('Socket buffer limits'),
		desc: _('Adjust the kernel socket receive buffer limit.')
	},
	'network.busy_poll': {
		name: _('Socket busy polling'),
		desc: _('Adjust busy polling to reduce latency at the cost of CPU time.')
	},
	'netdev.tx_queue_len': {
		name: _('NIC transmit queue length'),
		desc: _('Adjust the transmit queue length to absorb traffic bursts.')
	},
	'service.irqbalance': {
		name: _('Interrupt balancing service'),
		desc: _('Enable or stop irqbalance, which spreads interrupts across CPU cores.')
	},
	'tcp.cc': {
		name: _('TCP congestion control'),
		desc: _('Switch the TCP congestion control algorithm.')
	},
	'qdisc.replace': {
		name: _('Traffic scheduler replacement'),
		desc: _('Replace the network card queueing discipline; no reversible provider is available.')
	},
	'fastpath.firewall': {
		name: _('Firewall fast path'),
		desc: _('Observe software and hardware flow offloading and third-party fast path support.')
	},
	'fastpath.software_flow_offload': {
		name: _('Software flow offloading'),
		desc: _('Enable or disable firewall software flow offloading.')
	},
	'fastpath.hardware_flow_offload': {
		name: _('Hardware flow offloading'),
		desc: _('Enable or disable firewall hardware flow offloading.')
	},
	'fastpath.third_party_sfe': {
		name: _('Third-party fast path'),
		desc: _('Observe third-party Shortcut-FE style fast path support.')
	},
	'cpu.governor': {
		name: _('CPU frequency governor'),
		desc: _('Adjust the CPU frequency governor (performance or schedutil).')
	},
	'network.packet_steering.native': {
		name: _('Native packet steering'),
		desc: _('Built-in OpenWrt packet steering. It is observed only; existing ownership is never seized.')
	},
	'network.local_port_capacity': {
		name: _('Local port capacity'),
		desc: _('Local port range, reserved ports and connection tracking capacity. Relevant under proxy or high connection pressure.')
	},
	'benchmark.kernel-network': {
		name: _('Kernel network baseline'),
		desc: _('Collect kernel network parameters and available benchmark candidates for explicit controlled tests.')
	},
	'wireless.observe': {
		name: _('Wireless observation'),
		desc: _('Observe radios and driver details without changing channel or transmit power.')
	},
	'pm.noop': {
		name: _('Keep the current configuration'),
		desc: _('No change is recommended right now.')
	}
};

/* Static sentences produced by the backend.  The backend is the contract
 * owner, so these are matched by exact text and translated here. */
const SENTENCES = {
	'Native OpenWrt provider detected; no ownership seizure.':
		_('The native OpenWrt provider was detected; existing ownership is preserved.'),
	'Local port capacity is relevant under proxy/high-connection pressure; reserved ports and ownership must be preserved. Any change remains benchmark-only.':
		_('Local port capacity matters under proxy or high-connection pressure. Reserved ports and existing ownership are preserved, and any change is limited to a performance test.'),
	'Hyper-V hv_netvsc ring is below the conservative 1024 floor while hardware maximum supports it.':
		_('The Hyper-V hv_netvsc ring buffer is below the conservative floor of 1024 even though the hardware maximum allows raising it.')
};

const ERROR_CODE = {
	UBUS_STATUS_OK: _('Succeeded'),
	UBUS_STATUS_INVALID_COMMAND: _('The backend command is not valid'),
	UBUS_STATUS_INVALID_ARGUMENT: _('The request parameters are not valid'),
	UBUS_STATUS_METHOD_NOT_FOUND: _('The backend method does not exist'),
	UBUS_STATUS_NOT_FOUND: _('The target was not found'),
	UBUS_STATUS_NO_DATA: _('No data is available'),
	UBUS_STATUS_PERMISSION_DENIED: _('Permission denied'),
	UBUS_STATUS_TIMEOUT: _('The operation timed out'),
	UBUS_STATUS_NOT_SUPPORTED: _('The operation is not supported'),
	UBUS_STATUS_UNKNOWN_ERROR: _('The backend reported an unknown error'),
	UBUS_STATUS_CONNECTION_FAILED: _('Could not connect to the backend'),
	'runtime-version-mismatch': _('The runtime version does not match'),
	'runtime-unavailable': _('The runtime is unavailable'),
	'runtime-bin-invalid': _('The runtime binary is invalid'),
	'temporary-experiment-authorization-required': _('Grant temporary experiment permission before starting a controlled test'),
	'active-network-test-authorization-required': _('Grant separate active network test permission before starting this test'),
	'provider-unavailable': _('The provider is unavailable on this device'),
	'compatibility-blocked': _('The compatibility check failed'),
	'route-unresolved': _('The route could not be resolved'),
	'goal-unsupported-for-controlled-ab': _('This goal cannot be validated with a controlled A/B test'),
	'invalid-config-explicit-start-disabled': _('Explicit test start is disabled in the configuration'),
	'one-variable-contract-disabled': _('The single-variable test contract is disabled'),
	'lock-conflict': _('Another operation holds the required lock'),
	'rollback-lock-conflict': _('Another operation holds the lock needed for the rollback'),
	'benchmark-domain-lock-conflict': _('A performance test already holds the required lock'),
	'transaction-not-found': _('The transaction no longer exists'),
	'transaction-already-rolled-back': _('The transaction has already been rolled back'),
	'not-awaiting-confirm': _('The transaction is not waiting for confirmation'),
	'rollback-snapshot-from-different-boot': _('The rollback snapshot belongs to a previous boot'),
	'rollback-target-unresolved': _('The rollback target could not be resolved'),
	'rollback-apply-or-readback-failed': _('The rollback could not be applied or verified'),
	'live-state-drift-refuses-stale-rollback': _('Live state changed, so the stale rollback was refused'),
	'stale-transaction-policy-owner-changed': _('The configuration is now owned by another operation'),
	'target-unresolved': _('The target could not be resolved'),
	'target-mismatch': _('The target changed since the transaction was planned'),
	'health-guard-blocked': _('The health guard blocked this action'),
	'no-legal-candidate': _('No safe action is available right now'),
	'apply-failed': _('The action could not be applied'),
	'verification-failed': _('Verification after applying the action failed'),
	'snapshot-failed': _('The pre-change snapshot could not be taken'),
	'persistence-failed': _('The change could not be written to storage'),
	'action-not-allowlisted-for-direct-apply': _('This action cannot be applied directly'),
	'invalid-limit': _('The requested limit is not valid'),
	'benchmark-action-required': _('A performance test action is required'),
	'invalid-benchmark-phase': _('The performance test phase is not valid'),
	'invalid-measurement-class': _('The measurement class is not valid'),
	'controlled-ab-requires-action': _('A controlled A/B test requires a performance test action'),
	'benchmark-not-awaiting-control': _('The performance test is not waiting for baseline evidence'),
	'benchmark-not-awaiting-candidate': _('The performance test is not waiting for candidate evidence'),
	'benchmark-session-not-found': _('The performance test session no longer exists'),
	'benchmark-session-not-running': _('The performance test session is not running'),
	'benchmark-session-idle-expired': _('The performance test session expired through inactivity'),
	'benchmark-candidate-transaction-not-live': _('The candidate change is no longer active'),
	'benchmark-transactions-cannot-be-manually-committed':
		_('A performance test transaction cannot be confirmed manually'),
	'benchmark-context-drift': _('The device context changed during the performance test'),
	'benchmark-evidence-does-not-meet-promotion-gates': _('The test did not meet the requirements for a verified plan. Review the promotion checks below.'),
	'invalid-companion-evidence': _('The evidence from the companion test tool is not valid'),
	'companion-context-mismatch': _('The evidence was produced for a different test context'),
	'companion-context-drift': _('The device context changed while the evidence was collected'),
	'candidate-rollback-failed': _('The candidate change could not be rolled back'),
	'evaluation-path-not-found': _('The evaluation path was not found'),
	'evaluation-route-capability-missing': _('The ip command needed for route evidence is missing or cannot emit JSON; install either ip-tiny or ip-full'),
	'evaluation-route-unresolved': _('The evaluation route could not be resolved'),
	'unknown-benchmark-action': _('The performance test action is unknown'),
	'outcome-not-accepted': _('The Rill runtime rejected the outcome'),
	'rill-decision-already-reserved': _('This Rill decision is already reserved by another operation'),
	'rill-outcome-arm-failed': _('The Rill outcome could not be armed'),
	'rill-outcome-intent-write-failed': _('The Rill outcome journal could not be written'),
	'rill-mutation-journal-write-failed': _('The Rill mutation journal could not be written'),
	'stopped-by-user': _('The performance test was stopped by the user'),
	/* rill-runtime-manager error codes: the shared Runtime package manager
	 * reports these verbatim, and without a mapping the page can only say
	 * "unknown error" while the real reason sits in the message field. */
	'feed-not-configured': _('The signed Runtime package feed is not configured'),
	'feed-refresh-failed': _('The package feed could not be refreshed'),
	'legacy-feed-configured': _('A legacy Rill package feed is still configured'),
	'legacy-runtime-migration-required': _('The legacy Preview Runtime needs a manual migration'),
	'legacy-preview': _('A legacy Preview Runtime is installed'),
	'package-manager-busy': _('Another package operation is already running'),
	'package-manager-failed': _('The system package manager failed'),
	'package-manager-unavailable': _('The system package manager is unavailable'),
	'package-action-not-supported': _('This package operation is not supported here'),
	'package-not-allowed': _('This package may not be changed by Performance Manager'),
	'trust-key-missing': _('The package feed signing key is not installed'),
	'runtime-not-installed': _('The Rill Runtime is not installed'),
	'runtime-binary-missing': _('The Rill Runtime executable is missing'),
	'runtime-package-unavailable': _('No Runtime package is available from the feed'),
	'runtime-repair-required': _('The Rill Runtime needs a repair'),
	'runtime-unsupported-architecture': _('The Rill Runtime does not support this architecture'),
	'unknown-runtime-owner': _('The package owning the Runtime cannot be identified'),
	'consumer-runtime-incompatible': _('An installed consumer package is incompatible with this Runtime'),
	'consumer-compatibility-unknown': _('The compatibility of an installed consumer package is unknown'),
	'unsupported-release': _('This OpenWrt release is not supported')
};

function has(table, key) {
	return Object.prototype.hasOwnProperty.call(table, key);
}

function pick(table, value, fallback) {
	/* An absent field means "nothing recorded yet", which is different from a
	 * value we failed to recognize.  Only the latter is an unknown state. */
	if (value == null || value === '') return DASH;
	const key = String(value);
	if (has(table, key)) return table[key];
	return fallback || UNKNOWN;
}

function fmt(value) {
	return value == null || value === '' ? DASH : String(value);
}

/* Raw contract identifiers (transaction, boot, decision) are only useful for
 * log correlation.  The pages show that the value exists, and keep the raw
 * UUID in the collapsed technical details block. */
function reference(value) {
	return value == null || value === '' ? DASH : _('Recorded, see technical details');
}

function percent(value) {
	const n = typeof value === 'number' ? value : Number(value);
	if (value == null || value === '' || !isFinite(n)) return DASH;
	/* Rewards are ratios and may exceed 1 (for example a 120% throughput
	 * gain), so every value is rendered as a percentage. */
	const pct = n * 100;
	const rounded = Math.abs(pct) >= 10 ? Math.round(pct) : Math.round(pct * 10) / 10;
	return rounded + '%';
}

function duration(ms) {
	const n = typeof ms === 'number' ? ms : Number(ms);
	if (ms == null || ms === '' || !isFinite(n) || n < 0) return DASH;
	const total = Math.ceil(n / 1000);
	if (total < 60) return total === 1 ? _('About 1 second') : _('About %s seconds').format(total);
	const minutes = Math.floor(total / 60), seconds = total % 60;
	if (seconds === 0) return minutes === 1 ? _('About 1 minute') : _('About %s minutes').format(minutes);
	return _('About %s min %s sec').format(minutes, seconds);
}

function errorRaw(err) {
	if (err == null) return DASH;
	if (typeof err === 'string') return err;
	if (typeof err === 'number' || typeof err === 'boolean') return String(err);
	const candidates = [err.error, err.reason, err.state, err.message];
	for (const candidate of candidates) {
		if (typeof candidate === 'string' && candidate !== '') return candidate;
		if (candidate && typeof candidate === 'object') return errorRaw(candidate);
	}
	const text = String(err);
	return text === '[object Object]' ? JSON.stringify(err) : text;
}

function errorCodeText(raw) {
	const text = String(raw).trim();
	if (has(ERROR_CODE, text)) return ERROR_CODE[text];
	const ubus = text.match(/UBUS_STATUS_[A-Z_]+/);
	if (ubus && has(ERROR_CODE, ubus[0])) return ERROR_CODE[ubus[0]];
	const head = text.split(':')[0].trim();
	if (has(ERROR_CODE, head)) return ERROR_CODE[head];
	return null;
}

function errorSummary(err) {
	const raw = errorRaw(err);
	if (raw === DASH) return _('Unknown error, see technical details');
	const direct = errorCodeText(raw);
	if (direct) return direct;
	const head = raw.split(':')[0].trim();
	const nested = head !== raw ? errorCodeText(head) : null;
	if (nested) return _('%s, see technical details').format(nested);
	/* Rill failures report a state or reason instead of an error code. */
	const friendly = smartReason(raw);
	if (friendly !== UNKNOWN_REASON && friendly !== DASH) return friendly;
	if (head !== raw) {
		const headFriendly = smartReason(head);
		if (headFriendly !== UNKNOWN_REASON && headFriendly !== DASH) return headFriendly;
	}
	return _('Unknown error, see technical details');
}

/* A successful package action used to end in a bare `window.location.reload()`,
 * so "Check for updates" looked like it had done nothing whenever the indexes
 * were already current: the page came back byte-identical with no message left
 * behind. The verdict is now kept across the reload and rendered as a status
 * label, so the answer to "did it check anything?" stays on screen. */
const MANAGER_UPDATE_FLAGS = [ 'updateAvailable', 'runtimeUpdateAvailable', 'pmUpdateAvailable', 'cfiUpdateAvailable', 'clientUpdateAvailable' ];

function managerUpdatePending(result) {
	for (const flag of MANAGER_UPDATE_FLAGS)
		if (result && result[flag] === true)
			return true;
	return false;
}

function twodigit(value) {
	return value < 10 ? `0${value}` : `${value}`;
}

function managerRefreshNote(record) {
	if (!record || typeof record.at !== 'number' || isNaN(record.at))
		return null;
	let when;
	try {
		when = new Date(record.at);
	} catch (e) {
		return null;
	}
	const clock = `${twodigit(when.getHours())}:${twodigit(when.getMinutes())}`;
	return { hasUpdate: record.hasUpdate === true, clock: clock };
}

function managerActionOutcome(action) {
	if (action === 'install')
		return _('Rill Runtime installed');
	if (action === 'repair')
		return _('Rill Runtime repaired');
	/* "Check for updates" refreshes the feed index; it does not update packages. */
	if (action === 'refresh')
		return _('Package index refreshed');
	return _('Package updated');
}

function smartReason(value) {
	if (value == null || value === '') return DASH;
	const key = String(value);
	if (has(SMART_REASON, key)) return SMART_REASON[key];
	if (has(RILL_REASON, key)) return RILL_REASON[key];
	const exit = key.match(/^(?:rill-)?runtime-exit-(-?\d+)$/);
	if (exit) return _('The Rill runtime exited with code %s').format(exit[1]);
	if (key.indexOf('rill-') === 0) {
		const rest = key.slice(5);
		if (has(RILL_REASON, rest)) return RILL_REASON[rest];
		if (has(LEARNING_STAGE, rest)) return LEARNING_STAGE[rest];
	}
	if (key.indexOf('missing-evidence:') === 0)
		return _('Missing evidence: %s').format(key.slice(16).split(',').join('、'));
	if (key.indexOf('provider-unavailable:') === 0) return ERROR_CODE['provider-unavailable'];
	return UNKNOWN_REASON;
}

function path(value) {
	if (value == null || value === '') return DASH;
	const id = String(value).replace(/^path:/, '');
	if (id === 'lan-to-wan') return _('LAN to WAN');
	if (id === 'local-endpoint') return _('Local endpoint');
	const m = id.match(/^path:lan-to-(.+)$/) || id.match(/^lan-to-(.+)$/);
	if (m) return _('LAN to %s').format(m[1]);
	return UNKNOWN;
}

function target(value) {
	if (value == null || value === '') return DASH;
	const ref = String(value);
	if (ref.indexOf('path:') === 0) return path(ref);
	const idx = ref.indexOf(':');
	if (idx < 0) return UNKNOWN;
	const kind = ref.slice(0, idx), name = ref.slice(idx + 1);
	if (kind === 'nic') return _('Network adapter');
	if (kind === 'netdev') return _('Network interface %s').format(name);
	if (kind === 'sysctl') {
		const sysctlNames = {
			'net.core.netdev_max_backlog': _('Network backlog'),
			'net.core.netdev_budget': _('Network packet budget'),
			'net.core.rmem_max': _('Maximum socket receive buffer'),
			'net.core.wmem_max': _('Maximum socket send buffer'),
			'net.core.busy_poll': _('Socket busy polling'),
			'net.core.busy_read': _('Socket busy reading'),
			'net.ipv4.tcp_congestion_control': _('TCP congestion control')
		};
		return sysctlNames[name] || _('Kernel setting %s').format(name);
	}
	if (kind === 'uci') return _('OpenWrt configuration %s').format(name);
	if (kind === 'cpu') return _('CPU settings');
	if (kind === 'service') return _('Service %s').format(name);
	if (kind === 'system' && name === 'kernel') return _('System kernel');
	if (kind === 'system' && name === 'cpu') return _('CPU');
	if (kind === 'system') return _('System %s').format(name);
	if (kind === 'device') return _('Device %s').format(name);
	if (kind === 'radio') return _('Wireless radio %s').format(name);
	return UNKNOWN;
}

function candidate(value) {
	if (value == null || value === '') return DASH;
	const id = String(value);
	const m = id.match(/^([^@]+)@target=/);
	return actionName(m ? m[1] : id);
}

function transaction(value) {
	return value == null || value === '' ? DASH : _('Change transaction');
}

function routeIdentity(value) {
	if (value == null || value === '') return DASH;
	if (String(value) === 'unresolved') return _('Not resolved');
	return _('Resolved');
}

function entity(id) {
	return id != null && has(ENTITIES, String(id)) ? ENTITIES[String(id)] : null;
}

function actionName(id) {
	if (id == null || id === '') return DASH;
	const e = entity(id);
	return e ? e.name : UNKNOWN_ACTION;
}

function actionDesc(id) {
	if (id == null || id === '') return DASH;
	const e = entity(id);
	return e ? e.desc : UNKNOWN_ACTION;
}

function action(id) {
	return actionName(id);
}

function capabilityName(id) {
	if (id == null || id === '') return DASH;
	const e = entity(id);
	return e ? e.name : UNKNOWN_CAPABILITY;
}

function capabilityDesc(id) {
	if (id == null || id === '') return DASH;
	const e = entity(id);
	return e ? e.desc : UNKNOWN_CAPABILITY;
}

/* Native packet steering is fixed to "observe-respect" by the backend
 * contract; the status payload does not repeat the policy field. */
function nativeSteeringPolicy() {
	return pick(POLICY, 'observe-respect', UNKNOWN_STATE);
}

function observationDetail(detail) {
	if (detail == null || detail === '') return _('This capability was detected on the device.');
	if (has(SENTENCES, String(detail))) return SENTENCES[String(detail)];
	return _('This capability was detected on the device. Open technical details for the raw output.');
}

function actionReason(reason) {
	if (reason == null || reason === '') return DASH;
	if (has(SENTENCES, String(reason))) return SENTENCES[String(reason)];
	return smartReason(reason);
}

function confidence(value) {
	if (value == null || value === '') return DASH;
	if (typeof value === 'string' && has(CONFIDENCE_LEVEL, value)) return CONFIDENCE_LEVEL[value];
	if (typeof value === 'number' || /^-?[0-9.]+$/.test(String(value))) return percent(value);
	return UNKNOWN;
}

function integrationSummary(state) {
	if (!state || typeof state !== 'object') return DASH;
	const on = [];
	/* Each proxy integration already implies transparent proxying, so the
	 * generic flag would repeat the same fact in the same sentence. */
	const proxyOn = ['openclash', 'passwall', 'homeproxy'].some(function(key) { return state[key] === true; });
	Object.keys(state).forEach(function(key) {
		if (key === 'transparentProxy' && proxyOn) return;
		if (state[key] === true) on.push(has(INTEGRATION, key) ? INTEGRATION[key] : UNKNOWN);
	});
	return on.length ? on.join('、') : _('None');
}

/* Authorization page state shown on the overview, access and task cards. */
const AUTH_STATUS = {
	active: { text: _('Authorization is active'), tone: 'success' },
	paused: { text: _('Authorization is paused'), tone: 'warning' },
	revoked: { text: _('Authorization is revoked'), tone: 'info' },
	expired: { text: _('Authorization has expired'), tone: 'info' }
};

/* Background task status labels shared by the overview task card and the
 * optimization page. */
const TASK_STATUS = {
	queued: _('Queued'),
	analyzing: _('Analyzing'),
	waiting_permission: _('Waiting for permission'),
	preparing_environment: _('Preparing recommended tools'),
	waiting_endpoint: _('Waiting for a test endpoint'),
	waiting_budget: _('Waiting for experiment budget or failure cooldown'),
	waiting_low_traffic: _('Waiting for low traffic or an allowed run time'),
	waiting_telemetry: _('Waiting for path traffic measurements'),
	stopping: _('Stopping and restoring'),
	blocked: _('Blocked'),
	paused: _('Paused'),
	cancelled: _('Cancelled'),
	completed: _('Completed'),
	no_op: _('No change needed'),
	intervention_required: _('Intervention required')
};

/* Blocker codes returned by task/autonomy status.  Keep one copy here so the
 * overview guide, overview task card and optimization page cannot drift. */
const TASK_BLOCKER = {
	health_guard_blocked: _('Health checks block further optimization work.'),
	required_components_missing: _('Required Performance Manager components are missing.'),
	recommended_tools_missing: _('Some recommended testing and diagnostic tools are missing.'),
	profile_capabilities_missing: _('Some profile capabilities are unavailable.'),
	conditional_components_missing: _('Conditional components for available capabilities are missing.'),
	supported_target_unavailable: _('No supported network target is available for a safe optimization test.'),
	temporary_experiment_permission_required: _('An explicit temporary experiment grant is required before any candidate test.'),
	dependency_preparation_running: _('Authorized package installation and read-back verification are still running.'),
	'dependency-install-authorization-required': _('A separate dependency-install permission is required before PM can install recommended tools.'),
	'package-manager-exit-nonzero': _('The package manager failed. Review its output and the configured software feeds before retrying.'),
	'dependency-read-back-incomplete': _('The package command finished, but the expected package or command could not be verified. Check status before retrying.'),
	active_network_test_permission_required: _('Active network testing needs its separate explicit permission.'),
	trusted_test_endpoint_required: _('A test endpoint is required before experiments can start.'),
	loopback_endpoint_unavailable: _('Local tests need the optional loopback measurement package and iperf3 tools. Install the package in System > Software.'),
	paired_forwarding_endpoint_required: _('Forwarding tests need an explicitly paired LAN measurement endpoint in Settings.'),
	benchmark_restore_pending: _('Stopping the local test and verifying restoration before completing this request.'),
	benchmark_rollback_intervention_required: _('The test stopped, but restoration needs attention. The tuning lock remains held.'),
	'autonomy-experiment-daily-budget-exhausted': _('The device-wide daily autonomous experiment budget is used. No new test starts today.'),
	'autonomy-experiment-path-daily-budget-exhausted': _('This path reached its separate daily autonomous experiment limit; another path may still be eligible.'),
	'autonomy-experiment-failure-cooldown': _('Recent failed experiments entered a bounded cooldown before another attempt.'),
	verified_plan_more_evidence_required: _('PM finished one valid comparison test; more consecutive runs are needed before a plan can be reviewed.'),
	'autonomy-experiment-cooldown-time-unavailable': _('The failure cooldown cannot be timed safely because persistent completion time is unavailable.'),
	'autonomy-experiment-outside-maintenance-window': _('Unattended autonomous experiments wait for the configured maintenance window; an explicit temporary authorization runs immediately.'),
	'autonomy-experiment-path-busy': _('The measured path is above the configured traffic, packet or drop limit.'),
	'autonomy-experiment-traffic-unavailable': _('A first real traffic sample is needed before an autonomous experiment can start.'),
	'autonomy-experiment-traffic-measurement-unavailable': _('Current traffic utilization, packet pressure or drop measurements are unavailable.'),
	'multiple-lan-client-pairs-require-revocation': _('More than one LAN client pairing is active. Revoke obsolete pairings below so exactly one current LAN client and one WAN server remain.'),
	'multiple-wan-server-pairs-require-revocation': _('More than one WAN server pairing is active. Revoke obsolete pairings below so exactly one current LAN client and one WAN server remain.')
};

function authStatus(value) {
	const status = value || 'not-granted';
	return has(AUTH_STATUS, status) ? AUTH_STATUS[status] : { text: _('Not authorized'), tone: 'info' };
}

function taskStatus(value, blockers) {
	if (String(value) == 'waiting_endpoint' && Array.isArray(blockers) &&
		blockers.some(function(blocker) { return blocker && blocker.code == 'verified_plan_more_evidence_required'; }))
		return _('Collecting more comparison evidence');
	return has(TASK_STATUS, String(value)) ? TASK_STATUS[String(value)] : UNKNOWN;
}

function taskBlocker(code) {
	return has(TASK_BLOCKER, String(code)) ? TASK_BLOCKER[String(code)] : _('An additional task requirement is not met.');
}

function map(kind, value) {
	const tables = {
		automation: AUTOMATION, goal: GOAL, runtimeStatus: RUNTIME_STATUS,
		guardReason: GUARD_REASON, smartReason: SMART_REASON, learningStage: LEARNING_STAGE,
		risk: RISK, scope: SCOPE, availability: AVAILABILITY, measurementQuality: MEASUREMENT_QUALITY,
		state: STATE, routeProvider: ROUTE_PROVIDER, workloadClass: WORKLOAD_CLASS,
		provider: PROVIDER, ownership: OWNERSHIP, policy: POLICY, authority: AUTHORITY,
		transport: TRANSPORT, profile: PROFILE, confidence: CONFIDENCE_LEVEL,
		evaluationSemantics: EVALUATION_SEMANTICS, benchmarkStatus: BENCHMARK_STATUS,
		clientRole: CLIENT_ROLE, disposition: DISPOSITION, integration: INTEGRATION
	};
	const table = tables[kind];
	if (!table) return UNKNOWN;
	if (kind === 'smartReason') return smartReason(value);
	return pick(table, value, UNKNOWN_STATE);
}

return baseclass.extend({
	fmt: fmt,
	unknown: UNKNOWN,
	reference: reference,
	percent: percent,
	score: percent,
	duration: duration,
	action: action,
	actionName: actionName,
	actionDesc: actionDesc,
	actionReason: actionReason,
	capability: capabilityName,
	capabilityName: capabilityName,
	capabilityDesc: capabilityDesc,
	nativeSteeringPolicy: nativeSteeringPolicy,
	observationDetail: observationDetail,
	target: target,
	path: path,
	routeIdentity: routeIdentity,
	transaction: transaction,
	candidate: candidate,
	automation: function(v) { return pick(AUTOMATION, v, UNKNOWN_STATE); },
	goal: function(v) { return pick(GOAL, v, UNKNOWN_STATE); },
	runtimeStatus: function(v) { return pick(RUNTIME_STATUS, v, UNKNOWN_STATE); },
	runtimeStatusOverview: function(v) {
		return pick(RUNTIME_STATUS_OVERVIEW, v, pick(RUNTIME_STATUS, v, UNKNOWN_STATE));
	},
	guardReason: function(v) { return pick(GUARD_REASON, v, UNKNOWN_STATE); },
	smartReason: smartReason,
	learningStage: function(v) { return pick(LEARNING_STAGE, v, UNKNOWN_STATE); },
	risk: function(v) { return pick(RISK, v, UNKNOWN_STATE); },
	scope: function(v) { return pick(SCOPE, v, UNKNOWN_STATE); },
	availability: function(v) { return pick(AVAILABILITY, v, UNKNOWN_STATE); },
	measurementQuality: function(v) { return pick(MEASUREMENT_QUALITY, v, UNKNOWN_STATE); },
	state: function(v) { return pick(STATE, v, UNKNOWN_STATE); },
	routeProvider: function(v) { return pick(ROUTE_PROVIDER, v, UNKNOWN_STATE); },
	workloadClass: function(v) { return pick(WORKLOAD_CLASS, v, UNKNOWN_STATE); },
	provider: function(v) { return pick(PROVIDER, v, UNKNOWN_STATE); },
	ownership: function(v) { return pick(OWNERSHIP, v, UNKNOWN_STATE); },
	policy: function(v) { return pick(POLICY, v, UNKNOWN_STATE); },
	authority: function(v) { return pick(AUTHORITY, v, UNKNOWN_STATE); },
	transport: function(v) { return pick(TRANSPORT, v, UNKNOWN_STATE); },
	profile: function(v) { return pick(PROFILE, v, UNKNOWN_STATE); },
	confidence: confidence,
	evaluationSemantics: function(v) { return pick(EVALUATION_SEMANTICS, v, UNKNOWN_STATE); },
	benchmarkStatus: function(v) { return pick(BENCHMARK_STATUS, v, UNKNOWN_STATE); },
	clientRole: function(v) { return pick(CLIENT_ROLE, v, UNKNOWN_STATE); },
	disposition: function(v) { return pick(DISPOSITION, v, UNKNOWN_STATE); },
	integrationSummary: integrationSummary,
	authStatus: authStatus,
	taskStatus: taskStatus,
	taskBlocker: taskBlocker,
	errorSummary: errorSummary,
	errorDetail: errorRaw,
	managerActionOutcome: managerActionOutcome,
	managerUpdatePending: managerUpdatePending,
	managerRefreshNote: managerRefreshNote,
	map: map
});
