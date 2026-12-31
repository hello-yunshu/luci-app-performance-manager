#!/usr/bin/env ucode
'use strict';

import * as fs from 'fs';
import * as ubusmod from 'ubus';
import * as uloop from 'uloop';
import * as rtnl from 'rtnl';
const basename = fs.basename;
import { VERSION, SCHEMA_VERSION, WORKLOAD_CLASSES, SAFE_ACTIONS, BENCHMARK_ACTIONS } from '/usr/share/performance-manager/contracts.uc';

/* ===== Core 分区索引（行号对应本文件，区块起始函数） =====
 * 01. 工具 / 运行时 (196–568) -> proc_euid
 * 02. 授权 (569–860) -> authorization_action_allowed
 * 03. Smart 状态与特征 (861–1190) -> smart_state_path
 * 04. 拓扑 / TargetRef / 集成 / nft / 能力 / 健康 (1191–2227) -> stable_target
 * 05. 事务 / 锁 / 恢复 / pending 清理 (2228–2948) -> lock_path
 * 06. 基准测量会话 (2949–3193) -> goal_measurable
 * 07. Rill 运行时集成 (3194–3997) -> rill_state_path
 * 08. 动作目录 / 兼容性 / 遥测快照 / Provider 计划 (3998–4727) -> push_unique
 * 09. Endpoint 配对与伴生协议 (4728–5567) -> benchmark_endpoint_pair_dir
 * 10. Loopback worker 管理 (5568–5738) -> loopback_process_pid
 * 11. 执行：apply_ring / apply_action / replay / benchmark_start (5739–6500) -> benchmark_apply_candidate
 * 12. Rill observe / 智能选择 / 推荐 (6501–6751) -> authorization_abort_uncommitted
 * 13. 依赖准备（包安装） (6752–7153) -> installed_fields_invalidate
 * 14. 自动 tick / 分析 / 状态 / 诊断 / 刷新 (7154–7413) -> clock_hhmm
 * 15. Verified Plan (7414–7970) -> verified_plans_dir
 * 16. Autonomy (7971–8916) -> autonomy_task_path
 * 17. RPC 入口 + 守护进程启动 (8917–9154) -> rill_refresh_advisory
 * ================================================================ */

let benchmark_start_forward = null;

const UBUS_NAME = 'performance-manager';
const DEFAULT_STATE_DIR = '/tmp/performance-manager';
const DEFAULT_PERSIST_DIR = '/etc/performance-manager';
const BENCHMARK_TERMINAL_STATES = [ 'completed', 'cancelled', 'stopped', 'failed' ];
const PROFILE_DIR = '/usr/share/performance-manager/profiles';
const MAX_HISTORY_LINES = 512;
const MAX_COMPANION_AGGREGATE_BITRATE_BPS = 20000000;
/* History rows are one-record-per-line JSON. A record larger than this is not
 * useful in the UI and is expensive enough to parse that a single oversized
 * legacy row used to crash the daemon; writers are bounded too, so the read
 * bound only ever has to catch data written by an older build. */
const HISTORY_LINE_READ_MAX_BYTES = 65536;
const HISTORY_ROW_MAX_BYTES = 32768;
let oversized_history_rows = 0;
/* Generic Rill Runtime integration. The Core invokes the package-owned
 * /usr/bin/rill-runtime Preview v3 subprocess and never compiles or bundles
 * a consumer-owned Runtime. Any missing, invalid, stale, or incompatible
 * result is fail-closed. */
const RILL_RUNTIME_API_VERSION = 3;
const RILL_RUNTIME_CAPABILITIES = [ 'org.rill.preview.decide', 'org.rill.preview.feedback' ];
const RILL_STATES = { disabled: 'disabled', notProvisioned: 'not-provisioned', binaryInvalid: 'binary-invalid', starting: 'starting', available: 'available', learning: 'learning', incompatible: 'incompatible', unhealthy: 'unhealthy', unavailable: 'unavailable' };
const RILL_BINDINGS_SCHEMA_VERSION = 2;
const RILL_EXECUTION_SCHEMA_VERSION = 2;
const RILL_BINDINGS_MAX = 64;
const RILL_EXECUTION_JOURNAL_MAX_FILES = 128;
const RILL_EXECUTION_JOURNAL_MAX_BYTES = 2097152;
const RETIRED_EXECUTION_RETENTION_MAX = 64;
const RILL_EXECUTION_TERMINAL_STATES = [ 'retired-no-valid-outcome', 'retired-restored-after-failure', 'intervention-required', 'retired-abandoned' ];
const RILL_BINDINGS_TTL_MS = 3600000;
const RILL_ADVISORY_TTL_MS = 3600000;
const RILL_MODEL_GENERATION = 2;
const RILL_OBSERVE_MIN_INTERVAL_MS = 30000;
const RILL_RESOLVED_VERSION = '1.10.0';
const RILL_FEATURE_SCHEMA_HASH = '925778554fc142043e49e3097ed94baa9fa4b2de251493ba62b96ea55c176557';
const GOALS = [ 'balanced', 'throughput', 'latency', 'cpu_efficiency' ];
const SMART_STATE_SCHEMA_VERSION = 3;
const SMART_FEATURE_SCHEMA_VERSION = 2;
const SMART_MIN_VALIDATED_SAMPLES = 8;
const SMART_WARMING_SAMPLES = 3;
const SMART_DRIFT_RECOVERY_SAMPLES = 3;
const SMART_FEATURE_NAMES = [
	'is_noop', 'is_safe_direct', 'is_benchmark', 'risk_level', 'action_available',
	'action_delta_normalized', 'affects_nic', 'affects_network_stack', 'affects_cpu',
	'affects_fastpath', 'traffic_utilization', 'pps_pressure', 'drop_error_pressure',
	'cpu_load', 'softirq_pressure', 'queue_pressure', 'memory_pressure',
	'recent_reward_mean', 'recent_success_rate', 'negative_streak'
];
/* All four goals use the same controlled-A/B lifecycle, but each goal still
 * requires its own evidence components; missing latency/CPU data fails closed
 * rather than silently degrading to throughput. */
const GOAL_MEASURABLE = { balanced: 'controlled_ab', throughput: 'controlled_ab', latency: 'controlled_ab', cpu_efficiency: 'controlled_ab' };

let topology_generation = 1;
let topology_cache = null;
let topology_cache_ms = 0;
const TOPOLOGY_MIN_INTERVAL_MS = 5000;
let tx_counter = 0;
let event_timer = null;
let telemetry_timer = null;
let deep_timer = null;
let autonomy_timer = null;
let autonomy_startup_readiness_timer = null;
let autonomy_startup_readiness_attempts = 0;
const AUTONOMY_STARTUP_READINESS_INTERVAL_MS = 12000;
const AUTONOMY_STARTUP_READINESS_MAX_ATTEMPTS = 10;
let autonomy_debounce_timer = null;
let autonomy_deferred_timer = null;
let autonomy_deferred_attempts = 0;
const AUTONOMY_DEFERRED_MAX_ATTEMPTS = 10;
let autonomy_deferred_schedule_hook = null;
let verified_plan_monitor_timer = null;
let verified_plan_monitor_tick = null;
let verified_plan_timer = function(delay, callback) { return uloop.timer(delay, callback); };
let autonomy_refresh_hook = null;
let autonomy_authorization_hook = null;
let autonomy_session_sync_hook = null;
let rill_outcome_timer = null;
let dependency_poll_timer = null;
let rill_outcome_schedule_hook = null;
let rill_recover_execution_hook = null;
let rill_prepare_outcome = null;
let rill_arm_outcome = null;
let rill_report_outcome = null;
let rill_binding_release_reservation = null;
let listeners = [];
let tx_timers = {};
let last_topology_signature = null;
let persistent_write_count = 0;
let persistent_write_bytes = 0;
let rill_runtime_counters = {
	rillObserveAttempts: 0,
	rillObserveAccepted: 0,
	rillOutcomeAttempts: 0,
	rillOutcomeAccepted: 0,
	rillOutcomeReconciled: 0,
	rillOutcomeRetryableFailures: 0,
	rillOutcomeTerminalFailures: 0,
	rillDecisionReserved: 0,
	rillOutcomeSentUnknown: 0,
	rillOutcomeRecoveredAfterCoreRestart: 0,
	rillOutcomeRecoveredAfterBoot: 0,
	rillBindingHighWater: 0,
	runtimeInvocationCount: 0,
	runtimeSuccessfulInvocationCount: 0,
	runtimeInvocationFailureCount: 0,
	runtimeTimeoutCount: 0,
	runtimeMalformedResponseCount: 0,
	runtimeNonZeroExitCount: 0
};
/* ucode does not hoist declarations.  A function body is bound against the
 * names that already exist when its own `function` statement runs, so a body
 * calling a helper that is declared further down keeps an unresolved
 * reference and raises "access to undeclared variable" the first time that
 * path executes -- even when the helper is defined long before the call
 * happens (verified against the shipped ucode 2026.01.16: a forward reference
 * fails regardless of call order, while an earlier `let` binding works once it
 * is assigned).  Every helper referenced before its definition is therefore
 * declared here and assigned where its own dependencies exist. */
/* path_resolver is bound to primary_path() at its definition further down;
 * rill_context_scope() runs before that statement, so it must go through this
 * binding instead of naming the function directly. */
let path_resolver = null;
let goal = null;
let rill_execution_path = null;
let rill_execution_finalize_without_outcome = null;
let rill_finalize_transaction_failure = null;
let build_reward = null;
let authorization_abort_hook = null;
let loopback_endpoint_workers = {};
let loopback_endpoint_worker_stop_hook = null;
let core_instance_identity = null;
let benchmark_endpoint_leases = {};
let benchmark_endpoint_claimed_phases = {};
let benchmark_endpoint_lease_counter = 0;
let benchmark_endpoint_pair_challenges = {};
let benchmark_endpoint_pair_leases = {};
/* Companion transport state is deliberately in-memory.  A Core restart ends
 * the authoritative session/transaction, so rendezvous and attestation data
 * must never survive as a reusable capability. */
let benchmark_endpoint_pair_agent_requests = {};
let benchmark_endpoint_pair_server_jobs = {};
let benchmark_endpoint_pair_attestations = {};
let benchmark_endpoint_pair_disconnect_timer = null;
let benchmark_endpoint_pair_disconnect_tick = null;
/* Declared before any provider-plan function executes: ucode rejects access
 * to later top-level `let` declarations at runtime even when syntax passes. */
let benchmark_provider_apply_failures = {};
let benchmark_endpoint_pair_schedule_disconnect_monitor = null;
const PAIRED_LAN_SILENCE_TIMEOUT_MS = 20000;
const PAIRED_WAN_SILENCE_TIMEOUT_MS = 45000;
/* The WAN attestation clock starts only after the LAN signature arrives.  A
 * slow LAN measurement/signing RPC must not consume the WAN half of the
 * handshake.  This remains bounded and is shorter than the extended lease. */
const PAIRED_WAN_ATTESTATION_TIMEOUT_MS = 120000;
let autonomy_task_read_hook = null;
let autonomy_task_finalize_endpoint_stop_hook = null;
let autonomy_task_save_hook = null;
let autonomy_transaction_rollback_sync_hook = null;
/* Startup diagnostics: a daemon that cannot expose its ubus object must fail
 * closed, but the reported reason has to name the real cause instead of a
 * generic connect/publish failure. */
const UBUS_SOCKET_CANDIDATES = [ '/var/run/ubus/ubus.sock', '/var/run/ubus.sock' ];

/* ===== 01 工具 / 运行时 (196–568) ===== */
function proc_euid() {
	let status = fs.readfile('/proc/self/status') ?? '';
	for (let line in split(status, '\n')) {
		if (substr(line, 0, 4) == 'Uid:') {
			let fields = split(trim(substr(line, 4)), /\s+/);
			return fields[0] ? int(fields[0]) : null;
		}
	}
	return null;
}

function ubus_socket_info() {
	for (let path in UBUS_SOCKET_CANDIDATES) {
		let st = fs.stat(path);
		if (st)
			return { path: path, exists: true, writable: fs.access(path, 'w') == true, mode: st.mode & 0777, uid: st.uid, gid: st.gid };
	}
	return { path: null, exists: false, writable: false, mode: null, uid: null, gid: null };
}

function ubus_socket_text(info) {
	if (!info.exists)
		return sprintf('no ubus socket found at %s', join(' or ', UBUS_SOCKET_CANDIDATES));
	return sprintf('socket %s exists (mode %04o uid %s gid %s writable %s)', info.path, info.mode, info.uid, info.gid, info.writable ? 'yes' : 'no');
}

/* A dead or wedged optional system provider must not hold every LuCI RPC in
 * the Core's single uloop thread for ubus' 30-second default.  Keep the
 * synchronous reads bounded; callers already treat unavailable topology as
 * unknown and fail closed for writes. */
const UBUS_CALL_TIMEOUT_SECONDS = 2;
let conn = ubusmod.connect(null, UBUS_CALL_TIMEOUT_SECONDS);
if (!conn) {
	let sock = ubus_socket_info();
	let code = !sock.exists ? 'ubus-socket-unavailable' : (!sock.writable ? 'ubus-permission-denied' : 'ubus-connect-failed');
	warn(sprintf('performance-manager: %s: %s; euid %s\n', code, ubus_socket_text(sock), proc_euid() ?? 'unknown'));
	exit(1);
}

function shell_quote(arg) {
	let s = `${arg}`;
	/* Plain safe characters need no quoting; everything else is single-quoted
	 * with the POSIX \' escape so argv elements survive the shell round-trip. */
	if (match(s, /^[A-Za-z0-9_@%+=:,./\-]+$/))
		return s;
	return sprintf("'%s'", replace(s, /'/g, "'\\''"));
}

/* procd mirrors everything this process writes on stdout/stderr into syslog
 * (`procd_set_param stdout 1 / stderr 1` in /etc/init.d/performance-manager),
 * and the telemetry timer re-runs these probes every interval. A command that
 * keeps failing - ethtool on a NIC without ring parameters, iw without wireless
 * extensions - therefore dumped its raw, unbounded stderr into the log on every
 * tick, once per interval, and the payload could not even be attributed to the
 * command that produced it. Capture it per call instead and report at most one
 * bounded, deduplicated line per failure streak. */
const RUN_STDERR_MAX = 4096;
const RUN_STATE_PATH = '/tmp/performance-manager-run-state';
let run_seq = 0;
let run_pid_cache = null;

function run_pid() {
	if (run_pid_cache == null) {
		run_pid_cache = 0;
		for (let line in split(fs.readfile('/proc/self/status') ?? '', '\n')) {
			if (substr(line, 0, 4) == 'Pid:') {
				run_pid_cache = int(trim(substr(line, 4))) ?? 0;
				break;
			}
		}
	}
	return run_pid_cache;
}

function run_stderr_summary(text) {
	/* One line, byte-bounded. OpenWrt has no UTF-8 locale: `...` is three bytes
	 * everywhere, `…` is one character but three bytes. */
	let line = trim(join(' ', split(trim(text ?? ''), /\s+/)));
	if (length(line) > 300)
		line = substr(line, 0, 297) + '...';
	return line;
}

function run_state_load() {
	let state = {};
	for (let line in split(fs.readfile(RUN_STATE_PATH) ?? '', '\n')) {
		let idx = index(line, '\t');
		if (idx > 0)
			state[substr(line, 0, idx)] = substr(line, idx + 1);
	}
	return state;
}

function run_state_store(state) {
	let rows = [];
	for (let key in keys(state))
		push(rows, sprintf('%s\t%s', key, state[key]));
	fs.writefile(RUN_STATE_PATH, length(rows) ? join('\n', rows) + '\n' : '');
}

function run_report(key, rc, err) {
	let state = run_state_load();

	if (rc == 0) {
		/* A recovered command re-arms its key, so the next streak is reported. */
		if (key in state) {
			delete state[key];
			run_state_store(state);
		}
		return;
	}

	let detail = run_stderr_summary(err);
	/* Exit-code probes (`test -d`, `uci -q get`) fail while writing nothing to
	 * stderr; only commands that actually explain themselves deserve a line. */
	if (!length(detail) || state[key] == detail)
		return;

	state[key] = detail;
	run_state_store(state);
	warn(sprintf('performance-manager: %s failed (rc=%d): %s\n', key, rc, detail));
}

/* Run one shell command with its stderr captured into a bounded buffer instead
 * of being inherited by this process (which procd would mirror into syslog). */
function run_shell(command) {
	/* The redirect target lives directly in /tmp: the state dirs are created
	 * later in startup, and a redirect into a missing directory would make the
	 * command itself fail. */
	let errfile = sprintf('/tmp/.performance-manager-run-%d-%d.err', run_pid(), ++run_seq);
	let p = fs.popen(sprintf('%s 2>%s', command, shell_quote(errfile)), 'r');
	if (!p) {
		fs.unlink(errfile);
		return { rc: 127, out: '', err: 'spawn-failed', spawned: false };
	}
	let out = p.read('all') ?? '';
	let rc = p.close() ?? 127;
	let err = fs.readfile(errfile, RUN_STDERR_MAX) ?? '';
	fs.unlink(errfile);
	return { rc: rc, out: out, err: err, spawned: true };
}

/* The dedupe key must be the exact command, not just argv[0]: `ethtool -g`
 * failing on a NIC without ring parameters and `ethtool -k` succeeding on the
 * same NIC used to share the key "ethtool", so every success cleared the
 * failure streak and the next failing call logged the same line again — the
 * report came back on every telemetry tick.
 *
 * Declared before run(): ucode has no function hoisting, and a body that names
 * a function declared later in the file binds a global that is never created,
 * which fails as "access to undeclared variable run_key" at first call. */
function run_key(argv) {
	if (!length(argv ?? []))
		return 'run';
	let key = join(' ', map(argv, function(arg) { return `${arg}`; }));
	return length(key) > 96 ? substr(key, 0, 93) + '...' : key;
}

function run(argv) {
	/* ucode's fs.popen rejects an argv ARRAY on the supported OpenWrt runtime
	 * (returns null, so every command would silently fail). A shell-joined
	 * string is the portable form that works on real OpenWrt 25.12.6. Each
	 * element is POSIX-quoted so arguments survive the /bin/sh round-trip. */
	let result = run_shell(join(' ', map(argv ?? [], shell_quote)));
	run_report(run_key(argv), result.rc, result.err);
	return result;
}

function trimstr(s) {
	return trim(s ?? '');
}

function read(path, limit) {
	return fs.readfile(path, limit) ?? null;
}

function file_exists(path) {
	return fs.stat(path) != null;
}

function file_executable(path) {
	/* Regular (non-directory) existing file with the executable bit set,
	 * matching resolve_binary() in the performance-manager-rill init guard.
	 * A directory is never a usable adapter binary. */
	if (!file_exists(path)) return false;
	if (run([ 'test', '-d', path ]).rc == 0) return false;
	return run([ 'test', '-x', path ]).rc == 0;
}

function ensure_dir(path) {
	run([ 'mkdir', '-p', path ]);
}

function cfg(key, fallback) {
	let r = run([ 'uci', '-q', 'get', `performance-manager.${key}` ]);
	if (r.rc == 0 && length(trimstr(r.out)))
		return trimstr(r.out);
	return fallback;
}

function bool_cfg(key, fallback) {
	let v = cfg(key, fallback ? '1' : '0');
	return v == '1' || v == 'true' || v == 'yes' || v == 'on';
}

function int_cfg(key, fallback) {
	let v = +cfg(key, `${fallback}`);
	return v >= 0 ? v : fallback;
}

function str_cfg(key, fallback) {
	return cfg(key, fallback) ?? fallback;
}

function state_dir() {
	return cfg('main.state_dir', DEFAULT_STATE_DIR);
}

function persist_dir() {
	return cfg('main.persistent_dir', DEFAULT_PERSIST_DIR);
}

function runtime_dir_diagnosis() {
	/* After ensure_dir() the only remaining startup blocker is a directory the
	 * running euid cannot write; name every such directory, not just the first
	 * mkdir failure. */
	let unwritable = [];
	for (let path in [ state_dir(), persist_dir() ]) {
		if (fs.access(path, 'w') != true) push(unwritable, path);
	}
	if (!length(unwritable)) return null;
	return { euid: proc_euid(), paths: unwritable, socket: ubus_socket_info() };
}

let cached_boot_id = null;
function boot_id() {
	/* The boot id cannot change while this process lives, and every RPC that
	 * reports authorization or task state needs it.  Caching it removes a
	 * per-call /proc read from the hottest read-only paths. */
	if (cached_boot_id == null)
		cached_boot_id = trimstr(read('/proc/sys/kernel/random/boot_id')) || 'unknown-boot';
	return cached_boot_id;
}

function monotonic_ms() {
	let u = split(trimstr(read('/proc/uptime') ?? '0 0'), ' ')[0] ?? '0';
	return int(+u * 1000);
}

function epoch_ms() {
	let current = clock();
	if (type(current) == 'array' && length(current) > 1)
		return int(current[0]) * 1000 + int(current[1] / 1000000);
	return int(time()) * 1000;
}

function safe_name(s) {
	return replace(`${s}`, /[^A-Za-z0-9_.-]/g, '_');
}

function fnv1a32(value) {
	let text = `${value ?? ''}`;
	let h = 2166136261;
	for (let i = 0; i < length(text); i++)
		h = ((h ^ ord(text, i)) * 16777619) & 0xffffffff;
	return sprintf('%08x', h);
}

function stable_list_hash(prefix, values) {
	let rows = map(values ?? [], function(v) { return `${v}`; });
	sort(rows);
	return `${prefix}:${fnv1a32(join('\n', rows))}`;
}

function json_read(path, fallback) {
	let data = read(path);
	if (data == null || !length(trimstr(data)))
		return fallback;
	try {
		return json(data);
	}
	catch (e) {
		return fallback;
	}
}

function json_canonical(value) {
	/* JCS-style object key ordering for endpoint signatures.  Arrays retain
	 * their order; object member order never depends on decode/insertion. */
	if (type(value)=='array') {
		let out=[];
		for (let item in value) push(out,json_canonical(item));
		return out;
	}
	if (type(value)=='object') {
		let out={};
		for (let key in sort(keys(value))) out[key]=json_canonical(value[key]);
		return out;
	}
	return value;
}

function json_compact(value) {
	/* Rust serde_json (used by the generic Runtime) emits compact JSON.  The
	 * OpenWrt ucode %J formatter inserts insignificant whitespace, so remove
	 * it only outside quoted strings before hashing; spaces in IDs or state
	 * payloads remain part of the checksum input. */
	let raw = sprintf('%J', value), out = '', quoted = false, escaped = false;
	for (let i = 0; i < length(raw); i++) {
		let ch = substr(raw, i, 1);
		if (quoted) {
			out += ch;
			if (escaped) escaped = false;
			else if (ch == '\\') escaped = true;
			else if (ch == '"') quoted = false;
		} else if (ch == '"') {
			quoted = true;
			out += ch;
		} else if (ch != ' ' && ch != '\n' && ch != '\r' && ch != '\t') {
			out += ch;
		}
	}
	return out;
}

function persistence_write_file(path, contents) {
	return fs.writefile(path, contents);
}

/* Plan approvals need a content digest stronger than the short context hashes
 * used for cache keys.  Keep the digest input in a bounded tmpfs file and let
 * the platform sha256sum applet hash the canonical JSON bytes. */
function sha256_json(value) {
	let path = `/tmp/performance-manager-plan-digest-${monotonic_ms()}`;
	let wire = json_compact(value);
	if (persistence_write_file(path, wire) == null || fs.stat(path)?.size != length(wire) ||
		read(path, length(wire)) != wire) {
		fs.unlink(path);
		return null;
	}
	let result = run([ 'sha256sum', path ]);
	fs.unlink(path);
	if (result.rc != 0) return null;
	let m = match(result.out ?? '', /^([a-fA-F0-9]{64})\s/);
	return m ? lc(m[1]) : null;
}

function note_persistent_write(path, bytes) {
	let root=persist_dir();
	if (path == root || substr(path,0,length(root)+1) == `${root}/`) {
		persistent_write_count++;
		persistent_write_bytes += max(0, bytes ?? 0);
	}
}

function json_write(path, obj) {
	let dir = join('/', slice(split(path, '/'), 0, -1));
	if (!length(dir))
		dir = '/';
	ensure_dir(dir);
	let tmp = `${path}.tmp`, wire=sprintf('%.J\n', obj);
	if (persistence_write_file(tmp, wire) == null || fs.stat(tmp)?.size != length(wire) ||
		read(tmp, length(wire)) != wire) {
		fs.unlink(tmp);
		return false;
	}
	let mv = run([ 'mv', '-f', tmp, path ]);
	if (mv.rc != 0) { fs.unlink(tmp); return false; }
	note_persistent_write(path,length(wire));
	return true;
}

/* ===== 02 授权 (569–860) ===== */
const AUTHORIZATION_SCHEMA_VERSION = 1;
const AUTHORIZATION_MAX_SCOPES = [ 'dependency_install', 'temporary_experiments', 'active_network_tests', 'policy_auto_apply' ];

function authorization_action_allowed(action_id) {
	return index(SAFE_ACTIONS,action_id)>=0 ||
		(index(BENCHMARK_ACTIONS,action_id)>=0 && index(['qdisc.replace','fastpath.third_party_sfe'],action_id)<0);
}

function authorization_target_allowed(action_id,target_ref) {
	if (type(target_ref)!='string') return false;
	if (action_id=='nic.ring.floor') return match(target_ref,/^nic:(pci|vmbus|device):[A-Za-z0-9_.:-]{1,128}$/);
	if (action_id=='network.backlog') return target_ref=='sysctl:net.core.netdev_max_backlog';
	if (action_id=='network.budget') return target_ref=='sysctl:net.core.netdev_budget';
	if (action_id=='network.buffers') return target_ref=='sysctl:net.core.rmem_max';
	if (action_id=='network.busy_poll') return target_ref=='sysctl:net.core.busy_poll';
	if (action_id=='tcp.cc') return target_ref=='sysctl:net.ipv4.tcp_congestion_control';
	if (action_id=='service.irqbalance') return target_ref=='service:irqbalance';
	if (action_id=='cpu.governor') return target_ref=='cpu:governor';
	if (action_id=='fastpath.software_flow_offload') return target_ref=='uci:firewall.@defaults[0].flow_offloading';
	if (action_id=='fastpath.hardware_flow_offload') return target_ref=='uci:firewall.@defaults[0].flow_offloading_hw';
	if (action_id=='netdev.tx_queue_len' || action_id=='nic.coalescing')
		return match(target_ref,/^nic:(pci|vmbus|device):[A-Za-z0-9_.:-]{1,128}$/);
	return false;
}

function authorization_path() {
	return `${persist_dir()}/authorization.json`;
}

/* ucode's regex engine takes multiple seconds for a bounded 16..128 character
 * class repeat against ordinary idempotency keys on the OpenWrt 6.12/Musl
 * target.  authorization_record() validates up to 64 historical request ids on
 * every status/task read, which made LuCI wait ~5 s per RPC and stalled the
 * single-threaded event loop.  Validate the same alphabet and length with a
 * linear byte scan instead; this is not a relaxation of the contract. */
const REQUEST_ID_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_.:-';
function request_id_valid(value) {
	if (type(value) != 'string' || length(value) < 16 || length(value) > 128) return false;
	for (let ch in split(value, ''))
		if (index(REQUEST_ID_ALPHABET, ch) < 0) return false;
	return true;
}

let authorization_memory_override = null;

function authorization_emergency_path() {
	return '/run/performance-manager/authorization-emergency.json';
}

function authorization_emergency_ensure_dir() {
	run([ 'mkdir', '-p', '/run/performance-manager' ]);
	run([ 'chmod', '0700', '/run/performance-manager' ]);
}

function authorization_emergency_override(row) {
	/* A full persistent filesystem must not leave a revoked/paused grant live
	 * merely because the replacement JSON could not be written.  The tmpfs row
	 * carries the complete higher-revision state so CAS and idempotency history
	 * survive a daemon restart.  The old persistent row is separately moved out
	 * of the active path, so losing /tmp cannot resurrect it.  After reboot the
	 * original boot-bound grant is already expired. */
	let candidates = [ json_read(authorization_emergency_path(), null), authorization_memory_override ];
	for (let emergency in candidates) {
		if (type(emergency) == 'object' && emergency.schemaVersion == AUTHORIZATION_SCHEMA_VERSION &&
			type(emergency.requestHistory) == 'array' && emergency.bootId == boot_id() &&
			type(emergency.revision) == 'int' && emergency.revision > (row?.revision ?? 0) &&
			index([ 'paused', 'revoked' ], emergency.status) >= 0 &&
			(!row || emergency.grantId == row.grantId)) return emergency;
	}
	return row;
}

function authorization_record() {
	let row = json_read(authorization_path(), null);
	row = authorization_emergency_override(row);
	if (type(row) != 'object' || row.schemaVersion != AUTHORIZATION_SCHEMA_VERSION ||
		type(row.revision) != 'int' || type(row.scopes) != 'array' ||
		type(row.actionIds) != 'array' || type(row.targetRefs) != 'array' ||
		type(row.requestHistory) != 'array' ||
		type(row.grantId) != 'string' || type(row.bootId) != 'string' ||
		type(row.grantedMonotonicMs) != 'int' || type(row.expiresMonotonicMs) != 'int' ||
		length(row.scopes) > length(AUTHORIZATION_MAX_SCOPES) || length(row.actionIds) > 8 ||
		length(row.targetRefs) > 64 || !length(row.requestHistory) || length(row.requestHistory) > 64 ||
		index([ 'smart_approval', 'smart_autopilot' ], row.mode) < 0 ||
		index([ 'active', 'paused', 'revoked' ], row.status) < 0 ||
		type(row.lastChangeMonotonicMs) != 'int' || row.lastChangeMonotonicMs < 0)
		return null;
	for (let scope in row.scopes)
		if (type(scope) != 'string' || index(AUTHORIZATION_MAX_SCOPES, scope) < 0) return null;
	for (let action_id in row.actionIds)
		if (!authorization_action_allowed(action_id)) return null;
	for (let target_ref in row.targetRefs) {
		let target_allowed=false;
		for (let action_id in row.actionIds) if (authorization_target_allowed(action_id,target_ref)) target_allowed=true;
		if (!target_allowed) return null;
	}
	for (let request_id in row.requestHistory)
		if (!request_id_valid(request_id)) return null;
	if (index(row.requestHistory, row.lastRequestId) < 0) return null;
	if (type(row.constraints) != 'object' || type(row.constraints.durationSeconds) != 'int' ||
		row.constraints.durationSeconds < 300 || row.constraints.durationSeconds > 2592000 ||
		row.constraints.source != 'luci-explicit-user-grant') return null;
	if (row.mode == 'smart_approval' && (index(row.scopes, 'policy_auto_apply') >= 0 ||
		length(row.actionIds) || length(row.targetRefs))) return null;
	if (row.mode == 'smart_autopilot' && (index(row.scopes, 'policy_auto_apply') < 0 ||
		index(row.scopes, 'temporary_experiments') < 0 || !length(row.actionIds) || !length(row.targetRefs))) return null;
	if (row.mode=='smart_autopilot' && index(row.actionIds,'nic.ring.floor')<0 &&
	(length(row.actionIds)!=1 || length(row.targetRefs)!=1)) return null;
	return row;
}

function authorization_status() {
	let row = authorization_record(), legacy = cfg('main.automation', 'conservative');
	if (!row) return {
		schemaVersion: AUTHORIZATION_SCHEMA_VERSION, revision: 0, mode: 'smart_approval',
		status: 'not-granted', scopes: [], expiresMonotonicMs: null,
		legacyConfigurationDetected: index([ 'conservative', 'assisted', 'manual' ], legacy) >= 0,
		legacyConfiguration: legacy, reason: file_exists(authorization_path()) ? 'authorization-record-invalid' : 'explicit-grant-required'
	};
	let expired = row.bootId != boot_id() || (row.expiresMonotonicMs ?? 0) <= monotonic_ms();
	return {
		schemaVersion: AUTHORIZATION_SCHEMA_VERSION, grantId: row.grantId, revision: row.revision,
		mode: row.mode, status: expired && row.status == 'active' ? 'expired' : row.status,
		scopes: row.scopes, grantedMonotonicMs: row.grantedMonotonicMs,
		expiresMonotonicMs: row.expiresMonotonicMs, actionIds: row.actionIds ?? [],
		targetRefs: row.targetRefs ?? [], constraints: row.constraints ?? {},
		legacyConfigurationDetected: index([ 'conservative', 'assisted', 'manual' ], legacy) >= 0,
		legacyConfiguration: legacy, reason: expired ? 'grant-expired-or-rebooted' : null
	};
}

function authorization_allows(scope, required_mode, action_id, target_ref) {
	let row = authorization_record();
	if (!row || row.status != 'active' || row.bootId != boot_id() ||
		(row.expiresMonotonicMs ?? 0) <= monotonic_ms()) return false;
	if (required_mode && row.mode != required_mode) return false;
	if (index(row.scopes, scope) < 0) return false;
	if (action_id && index(row.actionIds ?? [], action_id) < 0) return false;
	if (target_ref && index(row.targetRefs ?? [], target_ref) < 0) return false;
	if (action_id && target_ref && !authorization_target_allowed(action_id,target_ref)) return false;
	return true;
}

function authorization_allows_benchmark(auth, session) {
	if (!auth || auth.status!='active' || auth.grantId!=session?.authorization?.grantId ||
		auth.revision!=session?.authorization?.revision || auth.bootId!=boot_id() || auth.expiresMonotonicMs<=monotonic_ms()) return false;
	let action=session?.actionId, target=session?.authorizationTargetRef ?? session?.applyTarget ?? null;
	if (auth.mode=='smart_approval') {
		if (!authorization_allows('temporary_experiments',null)) return false;
		return session?.evaluationSemantics!='forwarding' || authorization_allows('active_network_tests',null);
	}
	if (auth.mode!='smart_autopilot' || !authorization_allows('temporary_experiments','smart_autopilot',action,target)) return false;
	return session?.evaluationSemantics!='forwarding' || authorization_allows('active_network_tests','smart_autopilot',action,target);
}

function authorization_request_seen(row, request_id) {
	return index(row?.requestHistory ?? [], request_id) >= 0 || row?.lastRequestId == request_id;
}

function authorization_remember_request(row, request_id) {
	let history = row.requestHistory ?? [];
	if (index(history, request_id) < 0) push(history, request_id);
	while (length(history) > 64) shift(history);
	row.requestHistory = history;
	row.lastRequestId = request_id;
}

function authorization_abort_pending(rows) {
	let pending=false;
	for (let row in rows ?? []) if (row.state=='stop-pending') pending=true;
	return pending;
}

function authorization_grant(msg) {
	let mode = msg?.mode, request_id = msg?.requestId, scopes = msg?.scopes;
	if (index([ 'smart_approval', 'smart_autopilot' ], mode) < 0)
		return { ok: false, error: 'invalid-authorization-mode' };
	if (!request_id_valid(request_id))
		return { ok: false, error: 'invalid-idempotency-key' };
	if (type(scopes) != 'array' || length(scopes) > length(AUTHORIZATION_MAX_SCOPES))
		return { ok: false, error: 'invalid-authorization-scopes' };
	let normalized = [];
	for (let scope in scopes) {
		if (type(scope) != 'string' || index(AUTHORIZATION_MAX_SCOPES, scope) < 0)
			return { ok: false, error: 'unsupported-authorization-scope', scope: scope };
		if (index(normalized, scope) < 0) push(normalized, scope);
	}
	if (mode == 'smart_approval' && index(normalized, 'policy_auto_apply') >= 0)
		return { ok: false, error: 'smart-approval-cannot-grant-autonomous-policy-apply' };
	let actions = msg?.actionIds ?? [], targets = msg?.targetRefs ?? [];
	if (type(actions) != 'array' || type(targets) != 'array' || length(actions) > 8 || length(targets) > 64)
		return { ok: false, error: 'invalid-authorization-target-scope' };
	let normalized_actions = [], normalized_targets = [];
	for (let action_id in actions) {
		if (!authorization_action_allowed(action_id)) return { ok: false, error: 'unsupported-authorization-action', actionId: action_id };
		if (index(normalized_actions, action_id) < 0) push(normalized_actions, action_id);
	}
	for (let target_ref in targets) {
		let target_allowed=false;
		for (let action_id in normalized_actions) if (authorization_target_allowed(action_id,target_ref)) target_allowed=true;
		if (!target_allowed)
			return { ok: false, error: 'invalid-authorization-target', targetRef: target_ref };
		if (index(normalized_targets, target_ref) < 0) push(normalized_targets, target_ref);
	}
	if (mode == 'smart_approval' && (length(normalized_actions) || length(normalized_targets)))
		return { ok: false, error: 'smart-approval-does-not-authorize-persistent-actions' };
	if (mode == 'smart_autopilot' && (index(normalized, 'policy_auto_apply') < 0 ||
		index(normalized, 'temporary_experiments') < 0 || !length(normalized_actions) || !length(normalized_targets)))
		return { ok: false, error: 'autopilot-requires-explicit-scopes-actions-and-targets' };
	if (mode=='smart_autopilot' && index(normalized_actions,'nic.ring.floor')>=0 &&
		length(normalized_actions)>1)
		return {ok:false,error:'autopilot-mixed-action-scopes-unsupported'};
	if (mode=='smart_autopilot' && index(normalized_actions,'nic.ring.floor')<0 &&
		(length(normalized_actions)!=1 || length(normalized_targets)!=1))
		return {ok:false,error:'autopilot-benchmark-grant-requires-one-action-and-one-target'};
	let duration = int(msg?.durationSeconds ?? 0);
	if (duration < 300 || duration > 2592000)
		return { ok: false, error: 'invalid-authorization-duration', minSeconds: 300, maxSeconds: 2592000 };
	if (mode == 'smart_approval' && duration > 1800)
		return { ok: false, error: 'invalid-authorization-duration', minSeconds: 300, maxSeconds: 1800 };
	let previous = authorization_record();
	if (authorization_request_seen(previous, request_id))
		return previous.lastRequestId == request_id ? { ok: true, idempotent: true, authorization: authorization_status() } : { ok: false, error: 'stale-idempotency-key' };
	let expected_revision = int(msg?.expectedRevision ?? -1), current_revision = previous?.revision ?? 0;
	if (expected_revision != current_revision)
		return { ok: false, error: 'stale-authorization-revision', expectedRevision: expected_revision, currentRevision: current_revision };
	let revision = (previous?.revision ?? 0) + 1, granted = monotonic_ms();
	let row = {
		schemaVersion: AUTHORIZATION_SCHEMA_VERSION, revision: revision,
		grantId: `grant-${fnv1a32(`${boot_id()}|${granted}|${request_id}`)}-${revision}`,
		mode: mode, scopes: normalized, actionIds: normalized_actions, targetRefs: normalized_targets, status: 'active',
		requestHistory: previous?.requestHistory ?? [],
		bootId: boot_id(), grantedMonotonicMs: granted,
		expiresMonotonicMs: granted + duration * 1000,
		lastChangeMonotonicMs: granted,
		constraints: { durationSeconds: duration, source: 'luci-explicit-user-grant' }
	};
	authorization_remember_request(row, request_id);
	if (!json_write(authorization_path(), row)) return { ok: false, error: 'authorization-persist-failed' };
	authorization_memory_override = null;
	fs.unlink(authorization_emergency_path());
	let aborted = previous?.grantId && previous.grantId != row.grantId && authorization_abort_hook
		? authorization_abort_hook(previous.grantId, 'authorization-replaced') : [];
	if (autonomy_authorization_hook) autonomy_authorization_hook('authorization-changed');
	return { ok: true, idempotent: false, cleanupPending:authorization_abort_pending(aborted), authorization: authorization_status(), abortedExperiments: aborted };
}

function authorization_change(msg) {
	let op = msg?.operation, request_id = msg?.requestId, row = authorization_record();
	if (!request_id_valid(request_id))
		return { ok: false, error: 'invalid-idempotency-key' };
	if (!row) return { ok: false, error: 'authorization-not-found' };
	if (authorization_request_seen(row, request_id))
		return row.lastRequestId == request_id ? { ok: true, idempotent: true, authorization: authorization_status() } : { ok: false, error: 'stale-idempotency-key' };
	let expected_revision = int(msg?.expectedRevision ?? -1);
	if (expected_revision != row.revision)
		return { ok: false, error: 'stale-authorization-revision', expectedRevision: expected_revision, currentRevision: row.revision };
	if (op == 'revoke') row.status = 'revoked';
	else if (op == 'pause' && row.status == 'active') row.status = 'paused';
	else if (op == 'resume' && row.status == 'paused' && row.bootId == boot_id() && row.expiresMonotonicMs > monotonic_ms()) row.status = 'active';
	else return { ok: false, error: 'invalid-authorization-transition' };
	row.revision++;
	authorization_remember_request(row, request_id);
	row.lastChangeMonotonicMs = monotonic_ms();
	let persisted = json_write(authorization_path(), row), emergency = false, quarantined = false;
	if (!persisted && row.status != 'active') {
		/* De-escalation must fail closed even when the persistent volume is
		 * full or read-only.  Move the old active record out of the trusted
		 * path, then preserve the complete higher-revision row in a root-only
		 * tmpfs directory for CAS/idempotency across a service restart. */
		let quarantine = `${authorization_path()}.de-escalate-${run_pid()}-${row.revision}`;
		quarantined = run([ 'mv', '-f', authorization_path(), quarantine ]).rc == 0;
		authorization_emergency_ensure_dir();
		emergency = json_write(authorization_emergency_path(), row);
		if (emergency) run([ 'chmod', '0600', authorization_emergency_path() ]);
		authorization_memory_override = row;
	}
	if (!persisted && row.status == 'active')
		return { ok: false, error: 'authorization-persist-failed' };
	if (persisted) {
		authorization_memory_override = null;
		fs.unlink(authorization_emergency_path());
	}
	let aborted = row.status == 'active' ? [] : (authorization_abort_hook ? authorization_abort_hook(row.grantId, `authorization-${row.status}`) : []);
	if (autonomy_authorization_hook) autonomy_authorization_hook(`authorization-${row.status}`);
	return { ok: !persisted && !emergency && !quarantined ? false : true,
		error: !persisted && !emergency && !quarantined ? 'authorization-persist-failed' : null,
		persisted: persisted, emergency: emergency, quarantined: quarantined,
		cleanupPending:authorization_abort_pending(aborted), authorization: authorization_status(), abortedExperiments: aborted };
}

/* ===== 03 Smart 状态与特征 (861–1190) ===== */
/* Smart Decision v2 is intentionally a small Core-owned policy layer.  The
 * generic Runtime only ranks opaque action vectors; legality, learning stage,
 * confidence, cooldown and drift remain here so the learner never gains an
 * actuator or policy authority.  State is bounded JSON, updated only by
 * terminal/validated events rather than by telemetry ticks. */
function smart_state_path() {
	return `${persist_dir()}/rill/smart-state-v2.json`;
}

function smart_state_load() {
	let state = json_read(smart_state_path(), null);
	if (type(state) != 'object' || type(state.contexts) != 'object')
		return { schemaVersion: SMART_STATE_SCHEMA_VERSION, contexts: {} };
	/* v2 keyed action history by business action.  There is no safe way to
	 * assign that history to one of several targets/paths, so retain only the
	 * context-level distribution and intentionally reset candidate history. */
	if (state.schemaVersion == 2) {
		let migrated = { schemaVersion: SMART_STATE_SCHEMA_VERSION, contexts: {} };
		for (let context_key in keys(state.contexts)) {
			let old = state.contexts[context_key] ?? {};
			migrated.contexts[context_key] = {
				goal: old.goal ?? 'balanced', validatedSamples: old.validatedSamples ?? 0,
				ewmaReward: old.ewmaReward ?? 0, rewardMean: old.rewardMean ?? 0,
				rewardM2: old.rewardM2 ?? 0, recentRewards: old.recentRewards ?? [],
				drifted: old.drifted === true, driftRecoverySamples: old.driftRecoverySamples ?? 0,
				actions: {}
			};
		}
		return migrated;
	}
	if (state.schemaVersion != SMART_STATE_SCHEMA_VERSION)
		return { schemaVersion: SMART_STATE_SCHEMA_VERSION, contexts: {} };
	return state;
}

function smart_state_save(state) {
	return json_write(smart_state_path(), state);
}

function smart_num(v, fallback) {
	let t = type(v);
	/* ucode has no portable isfinite() across the supported OpenWrt builds.
	 * Reject NaN and IEEE infinity explicitly; all product-level numbers are
	 * bounded well below this finite sentinel. */
	return (t == 'int' || t == 'double') && v == v && v <= 1e308 && v >= -1e308 ? +v : fallback;
}

function smart_evidence_num(v, fallback) {
	/* Paired evidence is canonicalized for cross-language signatures: integer
	 * and latency values arrive as bounded decimal strings.  Parse only that
	 * exact representation here; do not widen general RPC numeric handling. */
	if (type(v) == 'string') {
		if (!match(v, /^[0-9]+(\.[0-9]+)?$/)) return fallback;
		let parsed=+v;
		return parsed == parsed && parsed <= 1e308 ? parsed : fallback;
	}
	return smart_num(v, fallback);
}

function smart_abs(v) {
	return v < 0 ? -v : v;
}

function smart_float_cfg(key, fallback) {
	let v = +cfg(key, `${fallback}`);
	return (v == v && v >= 0) ? v : fallback;
}

function smart_clamp(v, low, high) {
	return min(high, max(low, smart_num(v, low)));
}

function smart_action_family(action_id) {
	let prefix = split(`${action_id ?? ''}`, '.')[0];
	if (prefix == 'pm') return 'noop';
	if (prefix == 'nic') return 'nic';
	if (prefix == 'network' || prefix == 'tcp') return 'network-stack';
	if (prefix == 'netdev' || prefix == 'qdisc') return 'queue';
	if (prefix == 'cpu') return 'cpu';
	if (prefix == 'fastpath') return 'fastpath';
	return 'service';
}

function smart_business_action_id(candidate_id) {
	let text = `${candidate_id ?? ''}`, at = index(text, '@');
	return at >= 0 ? substr(text, 0, at) : text;
}

function smart_candidate_identity(action) {
	if (!action || action.id == 'pm.noop') return 'pm.noop';
	let paths = map(action.evaluationPaths ?? action.affectedPaths ?? [], function(path) { return `${path}`; });
	sort(paths);
	/* Runtime IDs are opaque and bounded. Stable target/path digests keep two
	 * instances of the same business Action distinct without leaking a
	 * runtime-only interface name or a shell command into the protocol. */
	return `${action.id}@target=${fnv1a32(action.applyTarget ?? '')}|path=${fnv1a32(join(',', paths))}`;
}

function rill_context_scope(paths) {
	/* primary_path() is declared far below because it needs topology(); it is
	 * forward-declared at the top of this file.  If that binding is ever
	 * missing, raising an uncaught expression error here would kill the daemon
	 * from inside a uloop callback and procd would turn it into a crash loop.
	 * Fail soft with an explicit status instead so the caller can skip this
	 * pass. */
	if (type(path_resolver) != 'function')
		return { ok: false, error: 'path-resolver-unavailable', pathId: null, routeIdentity: null, rows: [] };
	let rows = [];
	for (let path_id in paths ?? []) {
		let path = type(path_id) == 'object' ? path_id : path_resolver(path_id);
		if (path && path.id != 'path:local-endpoint') push(rows, `${path.id}|${path.routeIdentity ?? 'unresolved'}`);
	}
	sort(rows);
	/* Success keeps the exact original field set: this object is embedded in the
	 * Runtime Observe payload and must not change the wire contract. */
	return { pathId: stable_list_hash('paths', rows), routeIdentity: stable_list_hash('routes', rows), rows: rows };
}

function active_selector_mode() {
	let authorization = authorization_record();
	if (authorization?.mode == 'smart_autopilot') return 'assisted';
	return cfg('main.automation', 'smart_approval') == 'assisted' ? 'assisted' : 'conservative';
}

function smart_risk_level(risk) {
	if (risk == 'safe') return 0.2;
	if (risk == 'benchmark') return 0.7;
	if (risk == 'unsafe') return 1.0;
	return 0.0;
}

function smart_context_stats(context_key, candidate_id, create) {
	let state = smart_state_load(), ctx = state.contexts[context_key];
	if (!ctx && create) {
		ctx = { goal: goal(), validatedSamples: 0, ewmaReward: 0, rewardMean: 0, rewardM2: 0,
			recentRewards: [], drifted: false, driftRecoverySamples: 0, actions: {} };
		state.contexts[context_key] = ctx;
	}
	let stats = ctx?.actions?.[candidate_id];
	if (!stats && create && ctx) {
		stats = { attemptCount: 0, successCount: 0, failureCount: 0, rollbackCount: 0, validatedOutcomeCount: 0,
			candidateId: candidate_id, businessActionId: smart_business_action_id(candidate_id), recentRewards: [],
			recentRewardMean: 0, negativeStreak: 0, lastExecution: null, cooldownUntil: 0, cooldownReason: null };
		ctx.actions[candidate_id] = stats;
	}
	return { state: state, context: ctx, stats: stats };
}

function smart_learning_stage(context_key, confidence) {
	let row = smart_context_stats(context_key, '', false), ctx = row.context;
	if (!ctx) return { stage: 'cold', validatedSamples: 0, drifted: false, confidence: confidence };
	let min_samples = max(3, int_cfg('main.min_validated_samples', SMART_MIN_VALIDATED_SAMPLES));
	let c = smart_num(confidence, 0);
	let stage = ctx.drifted === true ? 'drifted' : ((ctx.validatedSamples ?? 0) < SMART_WARMING_SAMPLES ? 'cold' : ((ctx.validatedSamples ?? 0) < min_samples || c < 0.65 ? 'warming' : 'ready'));
	return { stage: stage, validatedSamples: ctx.validatedSamples ?? 0, drifted: ctx.drifted === true, confidence: c,
		minimumSamples: min_samples, driftRecoverySamples: ctx.driftRecoverySamples ?? 0 };
}

function smart_cooldown_state(context_key, candidate_id) {
	let row = smart_context_stats(context_key, candidate_id, false), s = row.stats;
	if (!s) return { active: false, until: 0, reason: null };
	let until = smart_num(s.cooldownUntil, 0);
	return { active: until > monotonic_ms(), until: until, reason: until > monotonic_ms() ? (s.cooldownReason ?? 'action-cooldown') : null };
}

function smart_record_validated_outcome(context_key, goal_id, candidate_id, reward, components, measurement_quality, health_regressed) {
	/* Only controlled A/B with complete, health-clean evidence changes learning.
	 * Passive and health-only observations are intentionally not labels. */
	if (measurement_quality != 'controlled_ab' || health_regressed === true || smart_num(reward, null) == null) return false;
	let row = smart_context_stats(context_key, candidate_id, true), state = row.state, ctx = row.context, stats = row.stats, value = smart_num(reward, null);
	if (!ctx || !stats || value == null) return false;
	stats.validatedOutcomeCount = (stats.validatedOutcomeCount ?? 0) + 1;
	ctx.validatedSamples = (ctx.validatedSamples ?? 0) + 1;
	let n = ctx.validatedSamples, old_mean = smart_num(ctx.rewardMean, 0), delta = value - old_mean;
	ctx.rewardMean = old_mean + delta / n;
	ctx.rewardM2 = smart_num(ctx.rewardM2, 0) + delta * (value - ctx.rewardMean);
	ctx.goal = goal_id; ctx.lastReward = value; ctx.lastRewardComponents = components ?? {};
	ctx.lastOutcome = { candidateId: candidate_id, businessActionId: smart_business_action_id(candidate_id), reward: value, components: components ?? {}, measurementQuality: measurement_quality, validated: true };
	ctx.ewmaReward = n == 1 ? value : 0.25 * value + 0.75 * smart_num(ctx.ewmaReward, 0);
	push(ctx.recentRewards, value);
	while (length(ctx.recentRewards) > 8) shift(ctx.recentRewards);
	let recent_mean = 0;
	for (let r in ctx.recentRewards) recent_mean += r;
	recent_mean = length(ctx.recentRewards) ? recent_mean / length(ctx.recentRewards) : 0;
	let variance = n > 1 ? smart_num(ctx.rewardM2, 0) / (n - 1) : 0;
	let threshold = max(0.05, smart_float_cfg('main.performance_drift_threshold', 0.20));
	let deviation = smart_abs(recent_mean - smart_num(ctx.ewmaReward, 0));
	if (n >= max(3, int_cfg('main.min_validated_samples', SMART_MIN_VALIDATED_SAMPLES)) && deviation > max(threshold, 2 * (max(0, variance) ** 0.5))) {
		ctx.drifted = true; ctx.driftRecoverySamples = 0;
	}
	if (ctx.drifted === true) {
		ctx.driftRecoverySamples = (ctx.driftRecoverySamples ?? 0) + 1;
		if (ctx.driftRecoverySamples >= max(1, int_cfg('main.drift_recovery_samples', SMART_DRIFT_RECOVERY_SAMPLES)) && deviation <= max(threshold, 2 * (max(0, variance) ** 0.5))) {
			ctx.drifted = false; ctx.driftRecoverySamples = 0;
		}
	}
	push(stats.recentRewards, value);
	while (length(stats.recentRewards) > 8) shift(stats.recentRewards);
	let candidate_mean = 0;
	for (let r in stats.recentRewards) candidate_mean += r;
	stats.recentRewardMean = length(stats.recentRewards) ? candidate_mean / length(stats.recentRewards) : 0;
	stats.negativeStreak = value < 0 ? (stats.negativeStreak ?? 0) + 1 : 0;
	stats.lastExecution = monotonic_ms();
	let base = max(60, int_cfg('main.action_cooldown_base_seconds', 600));
	stats.cooldownUntil = monotonic_ms() + (value < 0 ? 1800 : base) * 1000;
	stats.cooldownReason = value < 0 ? 'negative-reward' : 'validated-success';
	while (length(keys(ctx.actions)) > 32) delete ctx.actions[keys(ctx.actions)[0]];
	while (length(keys(state.contexts)) > 32) delete state.contexts[keys(state.contexts)[0]];
	return smart_state_save(state);
}

function smart_record_action_event(context_key, candidate_id, event) {
	if (!length(context_key ?? '') || candidate_id == 'pm.noop') return false;
	let row = smart_context_stats(context_key, candidate_id, true), stats = row.stats;
	if (!stats) return false;
	stats.attemptCount = (stats.attemptCount ?? 0) + 1;
	let now = monotonic_ms(), base = max(60, int_cfg('main.action_cooldown_base_seconds', 600));
	if (event == 'success') { stats.successCount = (stats.successCount ?? 0) + 1; stats.negativeStreak = 0; stats.cooldownUntil = now + base * 1000; stats.cooldownReason = 'success-debounce'; }
	else if (event == 'rollback') { stats.rollbackCount = (stats.rollbackCount ?? 0) + 1; stats.failureCount = (stats.failureCount ?? 0) + 1; stats.negativeStreak = (stats.negativeStreak ?? 0) + 1; stats.cooldownUntil = now + max(3600, base) * 1000; stats.cooldownReason = 'health-regression-rollback'; }
	else { stats.failureCount = (stats.failureCount ?? 0) + 1; stats.negativeStreak = (stats.negativeStreak ?? 0) + 1; stats.cooldownUntil = now + min(21600, base * max(2, 2 ** min(5, stats.negativeStreak))) * 1000; stats.cooldownReason = 'execution-failure'; }
	stats.lastExecution = now;
	return smart_state_save(row.state);
}

function smart_feature_vector(action, index, total, telemetry, context_key) {
	let candidate_id = smart_candidate_identity(action), family = smart_action_family(action.id), stats = smart_context_stats(context_key, candidate_id, false).stats;
	let scoped = null;
	for (let path_id in action.evaluationPaths ?? []) if (telemetry?.pathFeatures?.[path_id]?.available === true) { scoped = telemetry.pathFeatures[path_id]; break; }
	let observed = scoped ?? telemetry;
	let risk = smart_risk_level(action.risk);
	return [
		action.id == 'pm.noop' ? 1 : 0, action.executionAuthority == 'safe-direct' ? 1 : 0,
		action.executionAuthority == 'benchmark' ? 1 : 0, risk, action.available === false ? 0 : 1,
		action.id == 'pm.noop' ? 0 : (action.executionAuthority == 'benchmark' ? 0.25 : 0.5),
		family == 'nic' ? 1 : 0, (family == 'network-stack' || family == 'queue') ? 1 : 0,
		family == 'cpu' ? 1 : 0, family == 'fastpath' ? 1 : 0,
		smart_clamp(smart_num(observed?.trafficUtilization, 0), 0, 1), smart_clamp(smart_num(observed?.ppsPressure, 0), 0, 1),
		smart_clamp(smart_num(observed?.dropErrorPressure, 0), 0, 1), smart_clamp(smart_num(telemetry?.cpuBusyInterval, 0), 0, 1),
		smart_clamp(smart_num(telemetry?.softirqPressure, 0), 0, 1), smart_clamp(smart_num(telemetry?.queuePressure, 0), 0, 1),
		smart_clamp(smart_num(telemetry?.memoryPressure, 0), 0, 1),
		smart_clamp(stats?.recentRewardMean ?? 0, -1, 1), smart_clamp((stats?.successCount ?? 0) / max(1, stats?.attemptCount ?? 1), 0, 1),
		smart_clamp((stats?.negativeStreak ?? 0) / 3, 0, 1)
	];
}

function append_line(path, obj) {
	let dir = join('/', slice(split(path, '/'), 0, -1));
	if (!length(dir))
		dir = '/';
	ensure_dir(dir);
	let f = fs.open(path, 'a');
	if (!f)
		return false;
	/* %J is compact single-line JSON. %.J is pretty-printed multi-line JSON
	 * and would corrupt the JSONL reader's one-record-per-line contract. */
	let wire=sprintf('%J\n', obj), before=fs.stat(path)?.size ?? 0, n=f.write(wire);
	f.close();
	if (n == null || (fs.stat(path)?.size ?? 0) != before + length(wire)) return false;
	note_persistent_write(path,length(wire));
	return true;
}

function read_lines(path, max_lines) {
	let text = read(path) ?? '';
	let lines = filter(split(text, '\n'), function(x) { return length(trimstr(x)); });
	if (length(lines) > max_lines)
		lines = slice(lines, length(lines) - max_lines);
	let out = [];
	for (let line in lines) {
		/* A single oversized record must never be handed to the JSON parser:
		 * one legacy 833 KiB benchmark row was enough to kill the daemon during
		 * the startup compaction pass, which procd then turned into a crash
		 * loop. Skipping it keeps the rest of the ledger readable. */
		if (length(line) > HISTORY_LINE_READ_MAX_BYTES) {
			oversized_history_rows++;
			continue;
		}
		try { push(out, json(line)); } catch (e) {}
	}
	return out;
}

function rill_feedback_list(limit) {
	let rows = read_lines(`${state_dir()}/history.jsonl`, MAX_HISTORY_LINES);
	rows = filter(rows, function(row) {
		return match(row?.event ?? '', /^rill\.outcome\.(accepted|reconciled)$/);
	});
	if (length(rows) > limit)
		rows = slice(rows, length(rows) - limit);
	let feedback = [];
	for (let row in rows) {
		let data = row.data ?? {};
		push(feedback, {
			event: row.event,
			data: {
				actionId: data.actionId ?? null,
				goal: data.goal ?? null,
				reward: data.reward ?? null,
				measurementQuality: data.measurementQuality ?? null,
				accepted: data.accepted === true || row.event == 'rill.outcome.accepted'
			}
		});
	}
	return feedback;
}

function history_summary_row(row) {
	let data = row.data ?? {};
	return {
		bootId: row.bootId ?? null,
		monotonicMs: row.monotonicMs ?? null,
		event: row.event ?? null,
		data: {
			transactionId: data.transactionId ?? data.id ?? null,
			actionId: data.actionId ?? null,
			state: data.state ?? null,
			target: data.applyTarget ?? data.target ?? null,
			phase: data.phase ?? null,
			measurementClass: data.measurementClass ?? null,
			ok: data.ok ?? null,
			reason: type(data.reason ?? data.error) == 'string' ? substr(data.reason ?? data.error, 0, 160) : null
		}
	};
}

function history_summary(path, limit) {
	return map(read_lines(path, limit), history_summary_row);
}

/* ===== 04 拓扑 / TargetRef / 集成 / nft / 能力 / 健康 (1191–2227) ===== */
function stable_target(runtime) {
	let base = `/sys/class/net/${runtime}`;
	let devlink = fs.realpath(`${base}/device`);
	let driverlink = fs.realpath(`${base}/device/driver`);
	let driver = driverlink ? basename(driverlink) : null;
	let stable = null;
	let evidence = [];

	if (devlink) {
		let parts = split(devlink, '/');
		let bdf = null;
		let vmbus = null;
		for (let p in parts) {
			if (match(p, /^[0-9a-fA-F]{4}:[0-9a-fA-F]{2}:[0-9a-fA-F]{2}\.[0-7]$/))
				bdf = p;
			if (match(p, /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/))
				vmbus = p;
		}
		if (bdf)
			stable = `nic:pci:${bdf}`;
		else if (vmbus)
			stable = `nic:vmbus:${vmbus}`;
		else
			stable = `nic:device:${basename(devlink)}`;
		push(evidence, { source: 'sysfs-device', value: devlink });
	}

	return {
		schemaVersion: 1,
		stableId: stable,
		kind: 'netdev',
		logicalRole: null,
		selector: {},
		runtimeName: runtime,
		topologyGeneration: topology_generation,
		driver: driver,
		evidence: evidence
	};
}

function netdevs() {
	let out = [];
	for (let p in fs.glob('/sys/class/net/*') ?? []) {
		let name = basename(p);
		let target = stable_target(name);
		let oper = trimstr(read(`${p}/operstate`));
		let type = +trimstr(read(`${p}/type`) ?? '0');
		push(out, {
			name: name,
			operstate: oper || 'unknown',
			type: type,
			mtu: +trimstr(read(`${p}/mtu`) ?? '0'),
			address: trimstr(read(`${p}/address`)),
			driver: target.driver,
			targetRef: target.stableId,
			tunable: target.stableId != null && name != 'lo'
		});
	}
	return out;
}

function stable_ref_for_runtime(runtime) {
	if (!runtime) return null;
	let ref = stable_target(runtime);
	return ref?.stableId ? ref : null;
}

const TOPOLOGY_PROVIDER_CACHE_MS = 10000;
const TOPOLOGY_PROVIDER_RETRY_MS = 5000;
const PM_CORE_STARTED_MONOTONIC_MS = monotonic_ms();
const VERIFIED_PLAN_TOPOLOGY_GRACE_MS = 30000;
let interface_dump_cache = null;
let interface_dump_cache_ms = 0;
let interface_dump_pending = false;
let interface_dump_request = null;
let interface_dump_retry_after_ms = 0;
let interface_dump_generation = 0;
let device_dump_cache = null;
let device_dump_cache_ms = 0;
let device_dump_pending = false;
let device_dump_request = null;
let device_dump_retry_after_ms = 0;
let device_dump_generation = 0;

function invalidate_topology_provider_cache() {
	interface_dump_cache = null;
	device_dump_cache = null;
	interface_dump_cache_ms = 0;
	device_dump_cache_ms = 0;
	interface_dump_generation++;
	device_dump_generation++;
	interface_dump_retry_after_ms = 0;
	device_dump_retry_after_ms = 0;
	topology_cache = null;
	topology_cache_ms = 0;
}

/* netifd is an optional topology provider from the Core's point of view. A
 * synchronous ubus call to an unresponsive network.interface/device object
 * blocks this single ucode event loop, delaying every unrelated Core RPC.
 * Refresh snapshots asynchronously and keep using the last good snapshot
 * while it is refreshed. After an event invalidation there is no trusted
 * snapshot, so callers get an empty one until the provider responds. The
 * connection's two-second ubus timeout bounds the asynchronous request too. */
function request_interface_dump() {
	let now = monotonic_ms();
	if (interface_dump_pending || now < interface_dump_retry_after_ms) return false;
	interface_dump_pending = true;
	let generation = interface_dump_generation;
	try {
		interface_dump_request = conn.defer('network.interface', 'dump', {}, function(rc, data) {
			interface_dump_pending = false;
			interface_dump_request = null;
			if (generation != interface_dump_generation) return;
			if (rc == 0 && data && type(data.interface) == 'array') {
				interface_dump_cache = data;
				interface_dump_cache_ms = monotonic_ms();
				interface_dump_retry_after_ms = 0;
				topology_cache = null;
				topology_cache_ms = 0;
			}
			else {
				interface_dump_retry_after_ms = monotonic_ms() + TOPOLOGY_PROVIDER_RETRY_MS;
			}
		});
	}
	catch (e) {
		interface_dump_pending = false;
		interface_dump_retry_after_ms = now + TOPOLOGY_PROVIDER_RETRY_MS;
		return false;
	}
	return true;
}

function request_device_dump() {
	let now = monotonic_ms();
	if (device_dump_pending || now < device_dump_retry_after_ms) return false;
	device_dump_pending = true;
	let generation = device_dump_generation;
	try {
		device_dump_request = conn.defer('network.device', 'dump', {}, function(rc, data) {
			device_dump_pending = false;
			device_dump_request = null;
			if (generation != device_dump_generation) return;
			if (rc == 0 && data && type(data.device) == 'array') {
				device_dump_cache = data;
				device_dump_cache_ms = monotonic_ms();
				device_dump_retry_after_ms = 0;
				topology_cache = null;
				topology_cache_ms = 0;
			}
			else {
				device_dump_retry_after_ms = monotonic_ms() + TOPOLOGY_PROVIDER_RETRY_MS;
			}
		});
	}
	catch (e) {
		device_dump_pending = false;
		device_dump_retry_after_ms = now + TOPOLOGY_PROVIDER_RETRY_MS;
		return false;
	}
	return true;
}

function device_dump() {
	/* netifd device dump carries parent relations (VLAN -> bridge -> L3 ->
	 * physical) that the interface dump omits.  Used to walk a real underlay
	 * chain so a PPPoE/VLAN/tunnel logical interface resolves to the NIC that
	 * actually owns the tunable. A slow provider is refreshed asynchronously,
	 * so this read never blocks other Core RPCs on the event loop. */
	let now = monotonic_ms();
	if (device_dump_cache == null || now - device_dump_cache_ms >= TOPOLOGY_PROVIDER_CACHE_MS)
		request_device_dump();
	return device_dump_cache ?? { device: [] };
}

function underlay_chain(iface) {
	/* Resolve a logical interface to its real underlay NIC chain.  Walks
	 * logical -> L3 -> VLAN -> bridge -> PPPoE -> tunnel -> physical/virtual
	 * NIC so the affected path points at the device that owns the underlying
	 * tunable, not a synthetic L3 name. */
	let start = iface?.device ?? iface?.l3_device ?? null;
	let devs = device_dump(), parent = {};
	for (let d in devs.device ?? []) {
		let n = d?.name;
		if (!n) continue;
		parent[n] = d?.parent ?? null;
	}
	let chain = [], seen = {}, cur = start;
	while (cur && !seen[cur]) {
		seen[cur] = true;
		push(chain, cur);
		let ref = stable_ref_for_runtime(cur);
		if (ref) return { chain: chain, target: ref };
		cur = parent[cur] ?? null;
	}
	/* No device-parent relation resolved to a stable NIC; accept the direct
	 * device/l3_device only if it maps to a stable device. */
	let direct = stable_ref_for_runtime(start);
	if (direct) return { chain: start ? [ start ] : [], target: direct };
	return { chain: chain, target: null };
}

function push_unique_wl(dst, value) {
	if (index(dst, value) < 0) push(dst, value);
}

function device_type_map() {
	/* netifd device dump carries the device TYPE (bridge/vlan/tunnel/wireless/
	 * ppp/...), which is the runtime-shaped evidence used to classify a path
	 * instead of guessing from interface names. */
	let devs = device_dump(), m = {};
	for (let d in devs.device ?? []) if (d?.name) m[d.name] = d?.type ?? null;
	return m;
}

function interface_dump() {
	let now = monotonic_ms();
	if (interface_dump_cache == null || now - interface_dump_cache_ms >= TOPOLOGY_PROVIDER_CACHE_MS)
		request_interface_dump();
	return interface_dump_cache ?? { interface: [] };
}

function route_row_matches_devices(row, devices) {
	if (!row) return false;
	if (index(devices, row.dev ?? '') >= 0) return true;
	for (let nh in row.nexthops ?? []) if (index(devices, nh.dev ?? '') >= 0) return true;
	return false;
}

function json_rows(text) {
	try {
		let rows=json(text ?? '[]');
		return rows ?? [];
	} catch (e) { return []; }
}

function canonical_rows(rows) {
	let encoded=map(rows,function(r){return sprintf('%.J',r);}); sort(encoded); return encoded;
}

function wan_candidates_evidence() {
	/* Derive real WAN candidates from runtime route/rule evidence, not from
	 * interface NAME patterns.  A custom interface (isp-b, fiber, backup,
	 * lte_uplink, wwan, ...) is a WAN because a default/policy route or a
	 * policy-routing rule references its device, not because it matches
	 * `wan[0-9]+`.  Minimal images without ip route evidence fall back to an
	 * explicit `wan`/`wan-N` name only as a last resort. */
	let dump = interface_dump(), by_dev = {};
	for (let i in dump.interface ?? []) {
		for (let d in [ i.device, i.l3_device ]) {
			if (!d) continue;
			by_dev[d] = by_dev[d] ?? [];
			if (index(by_dev[d], i.interface) < 0) push(by_dev[d], i.interface);
		}
	}
	let route_devs = {};
	for (let rows in [ json_rows(run([ 'ip', '-j', '-4', 'route', 'show', 'table', 'all', 'default' ]).out),
	                   json_rows(run([ 'ip', '-j', '-6', 'route', 'show', 'table', 'all', 'default' ]).out) ]) {
		for (let r in rows) {
			let devs = r.dev ? [ r.dev ] : [];
			for (let nh in r.nexthops ?? []) if (nh.dev) push(devs, nh.dev);
			for (let d in devs) if (d) route_devs[d] = true;
		}
	}
	for (let rows in [ json_rows(run([ 'ip', '-j', '-4', 'rule', 'show' ]).out),
	                   json_rows(run([ 'ip', '-j', '-6', 'rule', 'show' ]).out) ]) {
		for (let r in rows) {
			for (let k in [ 'oif', 'iif', 'dev' ]) if (r[k]) route_devs[r[k]] = true;
		}
	}
	let out = [], seen = {};
	for (let d in keys(route_devs)) {
		for (let name in by_dev[d] ?? []) {
			if (seen[name]) continue;
			seen[name] = true;
			for (let i in dump.interface ?? []) if (i.interface == name) { push(out, i); break; }
		}
	}
	return out;
}

function wan_underlay_devices() {
	/* Devices that underlay a real WAN candidate, derived from route/rule
	 * evidence so a custom-named WAN (isp-b, fiber, ...) is classified as
	 * wan-underlay rather than falling through to physical-underlay. */
	let devs = {};
	for (let w in wan_candidates_evidence())
		for (let d in [ w.device, w.l3_device ]) if (d) devs[d] = true;
	return devs;
}

function target_refs() {
	let refs = [];
	let topo = interface_dump();
	let roles = {};
	let runtime_interfaces = {};
	for (let iface in topo.interface ?? []) {
		/* A logical L3 device (e.g. pppoe-wan) is not necessarily the NIC
		 * that owns a device-scoped knob.  Record both identities and later
		 * only attach the role to netdevs that resolve to a stable device. */
		for (let runtime in [ iface.device, iface.l3_device ]) {
			if (!runtime) continue;
			let role = iface.interface;
			/* Prefer WAN/LAN role over a weaker role if aliases overlap. */
			if (!roles[runtime] || role == 'wan' || role == 'lan' || match(role ?? '', /^wan[0-9]*$/))
				roles[runtime] = role;
			/* Keep the owning interface name so a WAN/LAN underlay ref can be
			 * matched back to its logical interface without guessing names. */
			if (!runtime_interfaces[runtime])
				runtime_interfaces[runtime] = [];
			if (index(runtime_interfaces[runtime], role) < 0)
				push(runtime_interfaces[runtime], role);
		}
	}
	let wan_devs = wan_underlay_devices();
	for (let d in netdevs()) {
		if (!d.targetRef)
			continue;
		let r = stable_target(d.name);
		let ifrole = roles[d.name];
		if (wan_devs[d.name] || ifrole == 'wan' || match(ifrole ?? '', /^wan[0-9]*$/))
			r.logicalRole = 'wan-underlay';
		else if (ifrole == 'lan')
			r.logicalRole = 'lan-underlay';
		else
			r.logicalRole = 'physical-underlay';
		/* Selector must be consistent with the WAN fallback join: the same
		 * key (interface) used by topology() to match a target back to its
		 * logical WAN, so a non-default WAN is never picked by name guess. */
		r.selector = { deviceRole: r.logicalRole, interface: runtime_interfaces[d.name]?.[0] ?? null, device: d.name };
		push(refs, r);
	}
	return refs;
}

function resolve_target(stable_id) {
	for (let r in target_refs())
		if (r.stableId == stable_id)
			return r;
	return null;
}

function integration_present(name) {
	return file_exists(`/etc/config/${name}`) || file_exists(`/etc/init.d/${name}`);
}

function integration_state() {
	let state = {
		openclash: integration_present('openclash'),
		passwall: integration_present('passwall') || integration_present('passwall2'),
		homeproxy: integration_present('homeproxy'),
		sqm: integration_present('sqm'),
		qosify: integration_present('qosify'),
		mwan3: integration_present('mwan3'),
		pbr: integration_present('pbr'),
		wireguard: length(fs.glob('/sys/module/wireguard') ?? []) > 0 || integration_present('wireguard'),
		openvpn: integration_present('openvpn'),
		docker: integration_present('dockerd') || file_exists('/var/run/docker.sock')
	};
	state.transparentProxy = state.openclash || state.passwall || state.homeproxy;
	return state;
}

function derive_workload(entry) {
	/* Workload Class is derived from the CURRENT path's own evidence, never
	 * from global system state.  A globally-installed VPN must NOT label an
	 * unrelated plain WAN path as vpn_tunnel: a path is vpn_tunnel only when
	 * it actually traverses a tunnel device/proto.  wireless is decided by the
	 * netifd device type (or sysfs), not by a `wlan` name.  storage_service is
	 * not guessed from device NAMES (ethN-swp / storage): there is no reliable
	 * storage-bound workload evidence here, so it is deliberately not emitted
	 * rather than guessed. */
	let wl = [];
	let proto = entry?.proto ?? null;
	let chain = entry?.underlayChain ?? [];
	let types = device_type_map();
	let is_tunnel = index([ 'wireguard', 'openvpn', 'gre', 'gretap', 'vti', 'sit', 'ip6tnl', 'tun', 'pptp' ], proto ?? '') >= 0;
	for (let name in chain) {
		let t = types[name] ?? '';
		if (index([ 'wireguard', 'tun', 'tunnel', 'gre', 'gretap', 'vti', 'sit', 'ip6tnl' ], t) >= 0) is_tunnel = true;
		if (t == 'wireless') push_unique_wl(wl, 'wireless');
	}
	if (proto == 'pppoe') push_unique_wl(wl, 'pppoe');
	if (is_tunnel) push_unique_wl(wl, 'vpn_tunnel');
	if (entry?.id == 'path:local-endpoint') push_unique_wl(wl, 'local_endpoint');
	/* transparent_proxy is a system-wide policy signal: every forwarding path
	 * traverses the proxy, so it is deliberately not path-specific. */
	if (integration_state().transparentProxy) push_unique_wl(wl, 'transparent_proxy');
	if (!length(wl)) push_unique_wl(wl, 'plain_forwarding');
	return wl;
}

function masked_uci_digest(name, masked_keys) {
	let r = run([ 'uci', 'show', name ]);
	if (r.rc != 0) return null;
	let rows = [], masked_seen = {};
	for (let line in split(r.out, '\n')) {
		let t = trimstr(line);
		if (!length(t)) continue;
		let masked = false;
		for (let key in masked_keys ?? []) {
			let assignment = `${key}=`;
			if (substr(t, 0, length(assignment)) == assignment) {
				masked = true;
				masked_seen[key] = true;
				break;
			}
		}
		push(rows, masked ? `${split(t, '=')[0] ?? t}=<benchmark-controlled>` : t);
	}
	if (!length(rows)) return null;
	/* A benchmark may create a previously absent option. Represent every
	 * action-masked key with the same placeholder whether UCI reported it or
	 * not, so absence -> candidate value is not mistaken for unrelated drift. */
	for (let key in masked_keys ?? []) {
		let package_prefix = `${name}.`;
		if (substr(key, 0, length(package_prefix)) != package_prefix || masked_seen[key]) continue;
		push(rows, `${key}=<benchmark-controlled>`);
	}
	/* Inserting a formerly absent option can change its output position in
	 * `uci show`; context identity is a set of key/value facts, not print order. */
	sort(rows);
	return `${name}:${fnv1a32(join('\n', rows))}`;
}

function benchmark_masked_keys(action_id) {
	/* A fastpath A/B candidate itself mutates these UCI keys; they must not
	 * create a false integration-drift between control and candidate.  Every
	 * other observed UCI value stays part of the fingerprint.
	 * The live nft ruleset is NOT masked (Blocker B): the extra
	 * 'fastpath-expected-delta' marker tells the benchmark context that the
	 * nft component must be verified by EXACT expected delta (nft_comparable)
	 * instead of being folded into the fingerprint, so only the candidate's
	 * own flowtable/flow-rule toggle is allowed to differ. */
	if (action_id == 'fastpath.software_flow_offload' || action_id == 'fastpath.hardware_flow_offload')
		return [ 'firewall.@defaults[0].flow_offloading', 'firewall.@defaults[0].flow_offloading_hw', 'fastpath-expected-delta' ];
	return [];
}

/* -- Expected Delta (Blocker B) -------------------------------------------
 * fastpath A/B attribution no longer uses a global "ignore all flowtable/flow
 * rule" mask, which also hid unrelated external changes.  Instead the control
 * and candidate nft rulesets are structurally compared and the delta must be
 * EXACTLY the PM candidate's own flowtable/flow-rule toggle.  Anything else
 * (an unrelated rule, a second flowtable, an in-place mutation of the PM
 * flowtable/rule) invalidates the experiment (fail-closed). */

/* Exact identity of the ONLY nft structures a firewall4 fastpath candidate is
 * allowed to toggle.  Everything else must stay byte-identical across the
 * control/candidate snapshots. */
const FASTPATH_FLOWTABLE = { family: 'inet', table: 'fw4', name: 'ft' };
const FASTPATH_FLOW_RULE  = { family: 'inet', table: 'fw4', chain: 'forward', ref: '@ft' };

function nft_item_matches_spec(item, spec) {
	/* Does one parsed nft element match the exact PM fastpath structure?
	 * `spec` is 'flowtable' (exact family/table/name) or 'flowrule' (exact
	 * family/table/chain + `flow add @ft`).  Structural content beyond the
	 * identity is intentionally NOT matched, so an in-place mutation of the PM
	 * flowtable/rule surfaces as a delta instead of being silently accepted. */
	let t = type(item);
	let kind = (t == 'object' && length(keys(item))) ? keys(item)[0] : null;
	if (spec == 'flowtable') {
		if (kind != 'flowtable') return false;
		let ft = item.flowtable ?? {};
		return ft.family == FASTPATH_FLOWTABLE.family && ft.table == FASTPATH_FLOWTABLE.table && ft.name == FASTPATH_FLOWTABLE.name;
	}
	if (spec == 'flowrule') {
		if (kind != 'rule') return false;
		let r = item.rule ?? {};
		if (r.family != FASTPATH_FLOW_RULE.family || r.table != FASTPATH_FLOW_RULE.table || r.chain != FASTPATH_FLOW_RULE.chain) return false;
		/* firewall4 emits the PM flow insertion as the first expression and
		 * constrains it to TCP/UDP in the second. Match that complete known
		 * structure: accepting any rule that merely mentions @ft could hide an
		 * unrelated expression change inside the candidate delta. */
		for (let key in keys(r))
			if (index([ 'family', 'table', 'chain', 'expr', 'handle' ], key) < 0) return false;
		let expr = r.expr ?? [];
		if (type(expr) != 'array' || length(expr) != 2) return false;
		/* nftables preserves fw4's expression order as protocol match first,
		 * flow add second. Compare the two exact expression forms independent
		 * of order because the snapshot canonicalizer sorts array elements. */
		let flow = null, match_expr = null;
		for (let part in expr) {
			if (type(part) != 'object' || length(keys(part)) != 1) return false;
			if (part.flow != null) {
				if (flow != null) return false;
				flow = part.flow;
			} else if (part.match != null) {
				if (match_expr != null) return false;
				match_expr = part.match;
			} else return false;
		}
		flow = flow ?? {};
		match_expr = match_expr ?? {};
		if (type(flow) != 'object' || length(keys(flow)) != 2 ||
			flow.flowtable != FASTPATH_FLOW_RULE.ref || flow.op != 'add') return false;
		if (type(match_expr) != 'object' || length(keys(match_expr)) != 3 || match_expr.op != '==') return false;
		let left = match_expr.left ?? {}, right = match_expr.right ?? {}, meta = left.meta ?? {}, protocols = right.set ?? [];
		if (type(left) != 'object' || length(keys(left)) != 1 || type(meta) != 'object' ||
			length(keys(meta)) != 1 || meta.key != 'l4proto' || type(right) != 'object' ||
			length(keys(right)) != 1 || type(protocols) != 'array' || length(protocols) != 2 ||
			index(protocols, 'tcp') < 0 || index(protocols, 'udp') < 0) return false;
		return true;
	}
	return false;
}

function nft_canon(value) {
	/* Canonical structural serialization of one nft item.  Volatile identity
	 * (handle) and live counters (packets/bytes) are dropped so the snapshot
	 * reflects topology, not transient traffic or allocation order. */
	let t = type(value);
	if (t == 'object') {
		let parts = [], ks = keys(value);
		sort(ks);
		for (let k in ks) {
			if (k == 'handle' || k == 'packets' || k == 'bytes') continue;
			push(parts, sprintf('%s=%s', k, nft_canon(value[k])));
		}
		return sprintf('{%s}', join(',', parts));
	}
	if (t == 'array') {
		let parts = [];
		for (let v in value) push(parts, nft_canon(v));
		sort(parts);
		return sprintf('[%s]', join(',', parts));
	}
	if (t == 'number') return sprintf('%d', value);
	if (t == 'bool') return value ? 'true' : 'false';
	if (t == 'null' || t == 'undefined') return 'null';
	return sprintf('"%s"', value);
}

function nft_item_in(list, item) {
	let canon = nft_canon(item);
	for (let it in list) if (nft_canon(it) == canon) return true;
	return false;
}

function nft_delta_is_expected(control, candidate) {
	/* Structural delta between two parsed nft element arrays (metainfo
	 * dropped).  ok == true ONLY when the delta is exactly the PM flowtable
	 * `ft` + `flow add @ft` rule toggled on one side (add or remove), with no
	 * unrelated change and no in-place mutation of those structures. */
	let added = [], removed = [];
	for (let c in candidate) if (!nft_item_in(control, c)) push(added, c);
	for (let c in control) if (!nft_item_in(candidate, c)) push(removed, c);
	let ft_added = 0, rule_added = 0, ft_removed = 0, rule_removed = 0, unrelated = [];
	for (let it in added) {
		if (nft_item_matches_spec(it, 'flowtable')) ft_added++;
		else if (nft_item_matches_spec(it, 'flowrule')) rule_added++;
		else push(unrelated, sprintf('added:%s', nft_canon(it)));
	}
	for (let it in removed) {
		if (nft_item_matches_spec(it, 'flowtable')) ft_removed++;
		else if (nft_item_matches_spec(it, 'flowrule')) rule_removed++;
		else push(unrelated, sprintf('removed:%s', nft_canon(it)));
	}
	let add_side = ft_added + rule_added, rm_side = ft_removed + rule_removed;
	let ok = length(unrelated) == 0 &&
		((add_side == 2 && rm_side == 0 && ft_added == 1 && rule_added == 1) ||
		 (rm_side == 2 && add_side == 0 && ft_removed == 1 && rule_removed == 1));
	return { ok: ok, added: map(added, nft_canon), removed: map(removed, nft_canon), unrelated: unrelated };
}

function nft_comparable(control_snapshot, candidate_snapshot) {
	/* Expected-delta comparability for controlled fastpath A/B.  The control
	 * and candidate snapshots must differ by EXACTLY the PM flowtable/flow-rule
	 * toggle.  If either snapshot is unavailable, the experiment FAILS CLOSED
	 * (not comparable) rather than guessing. */
	let a = control_snapshot ?? null, b = candidate_snapshot ?? null;
	if (a == null || b == null) return { comparable: false, reason: 'nft-snapshot-unavailable', control: a, candidate: b };
	let d = nft_delta_is_expected(a.parsed ?? [], b.parsed ?? []);
	return { comparable: d.ok, reason: d.ok ? 'expected-delta' : 'unexpected-nft-delta', delta: d };
}

function nft_unchanged(control_snapshot, current_snapshot) {
	/* Before the candidate is applied, the control phase must see the exact
	 * frozen ruleset.  The expected flowtable delta is meaningful only after
	 * the transaction applies the candidate; accepting it during control would
	 * let unrelated pre-existing state masquerade as an A/B treatment. */
	let a = control_snapshot ?? null, b = current_snapshot ?? null;
	if (a == null || b == null || type(a.canonical) != 'string' || type(b.canonical) != 'string')
		return { comparable: false, reason: 'nft-snapshot-unavailable' };
	return { comparable: a.canonical == b.canonical, reason: a.canonical == b.canonical ? 'unchanged' : 'unexpected-control-drift' };
}

function packet_steering_capability() {
	let service = file_exists('/etc/init.d/packet_steering');
	let generic = file_exists('/usr/libexec/network/packet-steering.uc');
	let platform = file_exists('/usr/libexec/platform/packet-steering.sh');
	let mode_r = run([ 'uci', '-q', 'get', 'network.@globals[0].packet_steering' ]);
	let flows_r = run([ 'uci', '-q', 'get', 'network.@globals[0].steering_flows' ]);
	let mode = mode_r.rc == 0 ? trimstr(mode_r.out) : null;
	let flows = flows_r.rc == 0 ? +trimstr(flows_r.out) : 0;
	return {
		schemaVersion: 2,
		id: 'network.packet_steering.native',
		domain: 'network',
		provider: 'openwrt-netifd',
		availability: service && (generic || platform) ? 'available' : 'unavailable',
		scope: 'service',
		targetRef: null,
		confidence: service ? 'high' : 'medium',
		adjustable: false,
		dynamic: true,
		active: mode != null && mode != '0',
		evidence: [{
			source: 'openwrt-native-packet-steering',
			observed: {
				nativeServiceAvailable: service,
				genericProviderAvailable: generic,
				platformOverrideAvailable: platform,
				currentMode: mode,
				steeringFlows: flows
			}
		}],
		ownership: mode != null ? 'preexisting' : 'unknown',
		policy: 'observe-respect'
	};
}

function virtio_feature_bit(features, bit) {
	let hex = lc(trimstr(features));
	if (!match(hex, /^[0-9a-f]{1,128}$/)) return null;
	let offset = length(hex) - 1 - int(bit / 4);
	if (offset < 0) return false;
	let digit = index('0123456789abcdef', substr(hex, offset, 1));
	if (digit < 0) return null;
	return (digit & (1 << (bit % 4))) != 0;
}

function ethtool_coalescing_probe(ref) {
	if (!ref?.runtimeName) return { ok:false, error:'provider-unavailable:coalescing-target' };
	let r = run([ 'ethtool', '-c', ref.runtimeName ]);
	if (r.rc != 0) return { ok:false, error:'provider-unavailable:coalescing' };
	let m = match(r.out, /rx-usecs:\s*([0-9]+)/);
	if (!m) return { ok:false, error:'provider-unavailable:rx-usecs' };
	/* `ethtool -c` is a GET and succeeds even when the driver rejects every
	 * usecs SET.  virtio-net without device-wide notification coalescing is
	 * the concrete case observed on OpenWrt/QEMU: Linux returns
	 * -EOPNOTSUPP for rx-usecs despite exposing the zero value.  Detect the
	 * negotiated feature before creating an experiment; other drivers keep
	 * the existing bounded apply-failure guard. */
	if (ref.driver == 'virtio_net') {
		let raw = read(`/sys/class/net/${ref.runtimeName}/device/features`);
		let notf = virtio_feature_bit(raw, 53); /* VIRTIO_NET_F_NOTF_COAL */
		if (notf == null)
			return { ok:false, error:'provider-unavailable:virtio-coalescing-features', reason:'feature-bitmap-missing-or-invalid' };
		if (!notf)
			return { ok:false, error:'provider-unavailable:coalescing-usecs-unsupported',
				reason:'virtio-net-notification-coalescing-not-negotiated', requiredFeature:'VIRTIO_NET_F_NOTF_COAL' };
	}
	return { ok:true, before:m[1] };
}

function ethtool_ring(runtime) {
	if (!file_exists('/usr/sbin/ethtool') && !file_exists('/usr/bin/ethtool'))
		return null;
	let r = run([ 'ethtool', '-g', runtime ]);
	if (r.rc != 0)
		return null;
	let lines = split(r.out, '\n');
	let section = '';
	let max_rx = null, max_tx = null, cur_rx = null, cur_tx = null;
	for (let line in lines) {
		if (match(line, /^Pre-set maximums:/)) { section = 'max'; continue; }
		if (match(line, /^Current hardware settings:/)) { section = 'cur'; continue; }
		let m = match(line, /^RX:\s*([0-9]+)/);
		if (m) { if (section == 'max') max_rx = +m[1]; else if (section == 'cur') cur_rx = +m[1]; continue; }
		m = match(line, /^TX:\s*([0-9]+)/);
		if (m) { if (section == 'max') max_tx = +m[1]; else if (section == 'cur') cur_tx = +m[1]; continue; }
	}
	if (max_rx == null && max_tx == null)
		return null;
	return { rxCurrent: cur_rx, rxMax: max_rx, txCurrent: cur_tx, txMax: max_tx };
}

function read_pair(path) {
	let p = filter(split(trimstr(read(path) ?? ''), /\s+/), function(x) { return length(x); });
	if (length(p) < 2) return null;
	return [ +p[0], +p[1] ];
}

function port_capacity_capability() {
	let range = read_pair('/proc/sys/net/ipv4/ip_local_port_range');
	let reserved = trimstr(read('/proc/sys/net/ipv4/ip_local_reserved_ports'));
	let count = +trimstr(read('/proc/sys/net/netfilter/nf_conntrack_count') ?? '0');
	let maxct = +trimstr(read('/proc/sys/net/netfilter/nf_conntrack_max') ?? '0');
	return {
		schemaVersion: 2, id: 'network.local_port_capacity', domain: 'network', provider: 'linux-sysctl',
		availability: range ? 'available' : 'unavailable', scope: 'system', targetRef: null,
		confidence: range ? 'high' : 'medium', adjustable: range != null, dynamic: true, active: range != null,
		evidence: [{ source: 'procfs', observed: {
			localPortRange: range, reservedPorts: reserved || null, conntrackCount: count,
			conntrackMax: maxct, conntrackPressure: maxct > 0 ? count / maxct : null
		} }], ownership: 'preexisting', policy: 'conditional-capacity-benchmark-only'
	};
}

function wireless_capability() {
	let radios = fs.glob('/sys/class/ieee80211/*') ?? [];
	let iw = file_exists('/usr/sbin/iw') || file_exists('/usr/bin/iw');
	let detail = null;
	if (iw) {
		let r = run([ 'iw', 'dev' ]);
		if (r.rc == 0) detail = r.out;
	}
	return {
		schemaVersion: 2, id: 'wireless.observe', domain: 'wireless', provider: 'nl80211/iw',
		availability: length(radios) > 0 ? 'available' : 'unavailable', scope: 'radio', targetRef: null,
		confidence: length(radios) > 0 ? 'high' : 'medium', adjustable: false, dynamic: true,
		active: length(radios) > 0, evidence: [{ source: 'sysfs+iw', observed: { radioCount: length(radios), iwAvailable: iw, iwDev: detail } }],
		policy: 'observe-analyze; channel/width/txpower require explicit benchmark'
	};
}

function fastpath_capability() {
	let sw = run([ 'uci', '-q', 'get', 'firewall.@defaults[0].flow_offloading' ]);
	let hw = run([ 'uci', '-q', 'get', 'firewall.@defaults[0].flow_offloading_hw' ]);
	let swv = sw.rc == 0 ? trimstr(sw.out) : null;
	let hwv = hw.rc == 0 ? trimstr(hw.out) : null;
	let sfe = file_exists('/etc/init.d/turboacc') || file_exists('/etc/config/turboacc') || file_exists('/sys/module/shortcut_fe');
	return {
		schemaVersion: 2, id: 'fastpath.firewall', domain: 'network', provider: 'firewall4/external',
		availability: (swv != null || hwv != null || sfe) ? 'available' : 'unknown', scope: 'service', targetRef: null,
		confidence: (swv != null || hwv != null) ? 'high' : 'medium', adjustable: false, dynamic: true,
		active: swv == '1' || hwv == '1' || sfe, evidence: [{ source: 'uci/module', observed: { softwareFlowOffload: swv, hardwareFlowOffload: hwv, thirdPartySfeDetected: sfe } }],
		ownership: (swv != null || hwv != null || sfe) ? 'preexisting' : 'unknown', policy: 'observe; benchmark-only; functional-correctness-hard-fail'
	};
}

function kernel_benchmark_capability() {
	let observed = {
		netdevMaxBacklog: trimstr(read('/proc/sys/net/core/netdev_max_backlog')) || null,
		netdevBudget: trimstr(read('/proc/sys/net/core/netdev_budget')) || null,
		netdevBudgetUsecs: trimstr(read('/proc/sys/net/core/netdev_budget_usecs')) || null,
		rmemMax: trimstr(read('/proc/sys/net/core/rmem_max')) || null,
		wmemMax: trimstr(read('/proc/sys/net/core/wmem_max')) || null,
		busyPoll: trimstr(read('/proc/sys/net/core/busy_poll')) || null,
		busyRead: trimstr(read('/proc/sys/net/core/busy_read')) || null,
		tcpCongestionControl: trimstr(read('/proc/sys/net/ipv4/tcp_congestion_control')) || null,
		tcpAvailableCongestionControl: trimstr(read('/proc/sys/net/ipv4/tcp_available_congestion_control')) || null,
		irqbalanceInstalled: file_exists('/etc/init.d/irqbalance') || file_exists('/usr/sbin/irqbalance')
	};
	return {
		schemaVersion: 2, id: 'benchmark.kernel-network', domain: 'network', provider: 'linux-kernel',
		availability: 'available', scope: 'system', targetRef: null, confidence: 'high', adjustable: false,
		dynamic: true, active: true, evidence: [{ source: 'procfs+service', observed: observed }],
		policy: 'discover-only-until-explicit-controlled-ab'
	};
}

function capabilities() {
	let caps = [ packet_steering_capability(), port_capacity_capability(), fastpath_capability(), kernel_benchmark_capability(), wireless_capability() ];
	for (let ref in target_refs()) {
		let ring = ethtool_ring(ref.runtimeName);
		if (ring) {
			push(caps, {
				schemaVersion: 2,
				id: 'nic.ring', domain: 'nic', provider: 'driver-ethtool', availability: 'available',
				scope: 'device', targetRef: ref.stableId, confidence: 'high', adjustable: true,
				dynamic: true, active: true,
				evidence: [{ source: `ethtool -g ${ref.runtimeName}`, observed: ring }]
			});
		}
		let off = run([ 'ethtool', '-k', ref.runtimeName ]);
		if (off.rc == 0)
			push(caps, {
				schemaVersion: 2,
				id: 'nic.offload', domain: 'nic', provider: 'driver-ethtool', availability: 'available',
				scope: 'device', targetRef: ref.stableId, confidence: 'high', adjustable: false,
				dynamic: true, active: true,
				evidence: [{ source: `ethtool -k ${ref.runtimeName}`, observed: { protected: true } }],
				policy: 'observe-protect-preexisting'
			});
		let coal = ethtool_coalescing_probe(ref);
		let coal_unsupported = coal.error == 'provider-unavailable:coalescing-usecs-unsupported' ||
			coal.error == 'provider-unavailable:rx-usecs';
		let coal_unknown = coal.error == 'provider-unavailable:virtio-coalescing-features';
		if (coal.ok || coal_unsupported || coal_unknown)
			push(caps, {
				schemaVersion: 2, id: 'nic.coalescing', domain: 'nic', provider: 'driver-ethtool',
				availability: coal.ok ? 'available' : (coal_unknown ? 'unknown' : 'unavailable'),
				scope: 'device', targetRef: ref.stableId, confidence: coal_unknown ? 'low' : 'high',
				adjustable: false, experimentAllowed: coal.ok === true, dynamic: true, active: true,
				unavailableReason: coal.ok ? null : (coal.reason ?? coal.error),
				evidence: [{ source: `ethtool -c ${ref.runtimeName}`, observed: {
					discovered: true, rxUsecs: coal.before ?? null,
					writeEligibility: coal.ok ? (ref.driver == 'virtio_net' ? 'notification-coalescing-negotiated' : 'apply-guarded') : (coal.reason ?? coal.error)
				} }], policy: coal.ok ? 'benchmark-only' : 'read-only-usecs-unverified-or-unsupported'
			});
	}
	return { schemaVersion: SCHEMA_VERSION, topologyGeneration: topology_generation, capabilities: caps };
}

function capability_hash(snapshot) {
	let rows=[];
	/* Hash capability identity and availability, not mutable active state. A
	 * benchmark is allowed to change active configuration without creating a
	 * false capability-drift event. */
	for (let c in snapshot?.capabilities ?? [])
		/* The firewall fastpath candidate creates its own UCI value when the
		 * option was previously absent. That changes the reported availability
		 * from unknown to available even though the provider did not change.
		 * Its live ruleset delta is checked separately and exactly by nft_comparable;
		 * normalize only this dynamic capability's availability in the context
		 * hash so the authorized candidate cannot invalidate its own A/B run. */
		push(rows,sprintf('%s|%s|%s|%s|%s',c.id ?? '',c.targetRef ?? '',c.provider ?? '',
			c.id == 'fastpath.firewall' && c.dynamic === true ? 'candidate-managed' : (c.availability ?? ''),
			c.adjustable ? '1':'0'));
	return stable_list_hash('fnv1a32',rows);
}

function meminfo() {
	let map = {};
	for (let line in split(read('/proc/meminfo') ?? '', '\n')) {
		let m = match(line, /^([A-Za-z_()]+):\s+([0-9]+)/);
		if (m) map[m[1]] = +m[2];
	}
	return map;
}

function cpu_stat() {
	let lines = split(read('/proc/stat') ?? '', '\n');
	let line = lines[0] ?? '';
	let p = filter(split(line, /\s+/), function(x) { return length(x); });
	let count = 0;
	for (let row in lines)
		if (match(row, /^cpu[0-9]+\s/)) count++;
	if (length(p) < 9)
		return { stealPct: 0, busyPct: 0, total: 0, idle: 0, count: max(1, count) };
	let nums = map(slice(p, 1), function(x) { return +x; });
	let total = 0, idle = (nums[3] ?? 0) + (nums[4] ?? 0);
	for (let n in nums) total += n;
	let steal = nums[7] ?? 0;
	return { stealPct: total > 0 ? steal / total : 0, busyPct: total > 0 ? max(0, total - idle) / total : 0, total: total, idle: idle, count: max(1, count) };
}

function cpu_interval(start, finish) {
	if (!start || !finish) return { valid: false, reason: 'cpu-window-missing' };
	let total_delta = smart_num(finish.total, -1) - smart_num(start.total, -1);
	let busy_delta = (smart_num(finish.total, -1) - smart_num(finish.idle, -1)) -
		(smart_num(start.total, -1) - smart_num(start.idle, -1));
	if (total_delta <= 0 || busy_delta < 0) return { valid: false, reason: 'cpu-window-nonpositive-delta' };
	let busy = 1.0 * busy_delta / total_delta;
	if (busy != busy || busy < 0 || busy > 1) return { valid: false, reason: 'cpu-window-invalid' };
	return { valid: true, busyInterval: busy, totalDelta: total_delta, busyDelta: busy_delta };
}

function service_running(name) {
	let script = `/etc/init.d/${name}`;
	if (!file_exists(script)) return null;
	return run([ script, 'running' ]).rc == 0;
}

/* Same reasoning as the nft snapshot cache: the fingerprint folds the live
 * ruleset identity, per-service running state and UCI digests, and one request
 * asks for it several times (observe, advisory drift check, selector context).
 * The key carries everything that varies between callers - the masked UCI keys
 * and the frozen ruleset hash - so two different questions never share a
 * cached answer. */
let integration_fp_cache = {};
const INTEGRATION_FP_TTL_MS = 10000;

function integration_fingerprint_invalidate() {
	integration_fp_cache = {};
}

function integration_fingerprint(masked_keys, nft) {
	/* Canonical context fingerprint: installed-boolean detection (the old
	 * integration_state) is NOT evidence of unchanged runtime behavior, so the
	 * fingerprint adds per-service running state, UCI config digests and the
	 * live ip rule policy set (PBR/mwan3/policy routing surfaces). */
	let nft_hash = nft != null ? (nft.hash ?? fnv1a32(nft.canonical)) : 'none';
	let cache_key = sprintf('%s|nft:%s', join(',', masked_keys ?? []), nft_hash);
	let now = monotonic_ms();
	let cached = integration_fp_cache[cache_key];
	if (cached != null && (now - cached.at) < INTEGRATION_FP_TTL_MS)
		return cached.value;
	let rows = [];
	for (let name in [ 'openclash', 'passwall', 'passwall2', 'homeproxy', 'sqm', 'qosify', 'mwan3', 'pbr', 'openvpn' ]) {
		if (!integration_present(name)) continue;
		let running = service_running(name);
		push(rows, `svc:${name}:${running == null ? 'na' : running ? '1' : '0'}`);
	}
	for (let name in [ 'openclash', 'passwall', 'passwall2', 'homeproxy', 'sqm', 'qosify', 'mwan3', 'pbr', 'firewall' ]) {
		if (!file_exists(`/etc/config/${name}`)) continue;
		let d = masked_uci_digest(name, masked_keys);
		if (d != null) push(rows, `cfg:${d}`);
	}
	let rules = run([ 'ip', '-j', 'rule', 'show' ]);
	if (rules.rc == 0 && length(trimstr(rules.out)))
		push(rows, `rules:${fnv1a32(join('|', canonical_rows(json_rows(rules.out))))}`);
	/* Live firewall/route fingerprint (9.6): a file hash of /etc/config/firewall
	 * is not evidence of an unchanged running ruleset.  Add the FULL canonical
	 * structural identity of the live nft ruleset (no flow mask, Blocker B) so
	 * control/candidate drift in the running firewall is detected.  Fastpath
	 * sessions pass an explicit snapshot and verify it by expected delta in
	 * nft_comparable; they pass `null` here so the nft row is not folded into
	 * the raw fingerprint (the candidate legitimately toggles the flowtable).
	 * ucode has no distinct `undefined` value and no arity introspection in
	 * strict mode, so the caller ALWAYS supplies the snapshot explicitly: a
	 * real snapshot (or `null` when nft is unavailable) to fold the nft row in,
	 * or `null` to suppress it (fastpath Blocker B sessions). */
	if (nft != null && length(nft.items)) push(rows, `nft:${nft_hash}`);
	let value = `integ-v1:${fnv1a32(join('\n', rows))}`;
	integration_fp_cache[cache_key] = { at: now, value: value };
	return value;
}

function proxy_health() {
	let integ = integration_state();
	if (!integ.transparentProxy) return null;
	let seen = false;
	for (let name in [ 'openclash', 'passwall', 'passwall2', 'homeproxy' ]) {
		if (!integration_present(name)) continue;
		let running = service_running(name);
		if (running == null) continue;
		seen = true;
		if (running) return true;
	}
	return seen ? false : null;
}

function vpn_health() {
	let integ = integration_state();
	if (!integ.wireguard && !integ.openvpn) return null;
	if (integ.openvpn) {
		let running = service_running('openvpn');
		if (running != null) return running;
	}
	/* WireGuard is commonly interface-managed rather than a procd service.
	 * Presence of an up WireGuard interface is therefore the relevant signal. */
	for (let i in interface_dump().interface ?? [])
		if ((i.proto ?? '') == 'wireguard') return i.up ?? false;
	return null;
}

function thermal_health() {
	let max_temp = null;
	for (let p in fs.glob('/sys/class/thermal/thermal_zone*/temp') ?? []) {
		let v = +trimstr(read(p) ?? '0');
		if (v > 0 && (max_temp == null || v > max_temp)) max_temp = v;
	}
	let throttle = 0;
	for (let p in fs.glob('/sys/devices/system/cpu/cpu*/thermal_throttle/*_throttle_count') ?? [])
		throttle += +trimstr(read(p) ?? '0');
	return { available: max_temp != null, maxMilliCelsius: max_temp, throttleCount: throttle };
}

function storage_writable(path) {
	ensure_dir(path);
	return fs.access(path, 'w') ? true : false;
}

function recent_oom_state() {
	/* logread retries the ubus lookup while the logging service is missing on
	 * some minimal/container images.  That can block this synchronous health
	 * query for several seconds.  Ubus reports an absent named object as rc=4;
	 * return the same fail-soft "no recent OOM detected" value as a failed
	 * logread, without invoking the retrying client.  Other probe errors keep
	 * the legacy path so a transient ubus CLI failure does not suppress logs. */
	let log_service = run([ 'ubus', '-S', 'list', 'log' ]);
	if (log_service.rc == 4) return false;
	let r = run([ 'logread', '-e', 'Out of memory' ]);
	if (r.rc != 0) return false;
	let text = trimstr(r.out);
	let signature = fnv1a32(text);
	let path = `${state_dir()}/health/oom-state.json`;
	let prev = json_read(path, null);
	let now = monotonic_ms();
	let window = max(60, int_cfg('main.oom_window_seconds', 600)) * 1000;
	if (!length(text)) {
		json_write(path, { signature: signature, lastNewMonotonicMs: null });
		return false;
	}
	let last = prev?.lastNewMonotonicMs ?? null;
	if (!prev || prev.signature != signature) last = now;
	json_write(path, { signature: signature, lastNewMonotonicMs: last });
	return last != null && now - last <= window;
}

function compare_health(before, after) {
	let failures = [];
	for (let key in [ 'lan', 'wan', 'dns', 'ipv4', 'ipv6', 'proxy', 'vpn', 'route' ]) {
		if (before[key] === true && after[key] !== true)
			push(failures, `${key}:healthy-to-unhealthy`);
	}
	if ((before.memAvailableKiB ?? 0) > 0 && (after.memAvailableKiB ?? 0) < 8192)
		push(failures, 'memory:critical');
	if (!before.recentOom && after.recentOom)
		push(failures, 'oom:new');
	if (before.thermal?.throttleCount != null && after.thermal?.throttleCount > before.thermal.throttleCount)
		push(failures, 'thermal:new-throttle');
	return { pass: length(failures) == 0, failures: failures };
}

function softnet() {
	let processed = 0, dropped = 0, squeezed = 0;
	for (let line in split(read('/proc/net/softnet_stat') ?? '', '\n')) {
		let p = filter(split(trimstr(line), /\s+/), function(x) { return length(x); });
		if (length(p) >= 3) {
			processed += +`0x${p[0]}`;
			dropped += +`0x${p[1]}`;
			squeezed += +`0x${p[2]}`;
		}
	}
	return { processed: processed, dropped: dropped, timeSqueezed: squeezed };
}

function platform_info() {
	let hv = false, kvm = false;
	for (let r in target_refs()) if (r.driver == 'hv_netvsc') hv = true;
	let product = trimstr(read('/sys/class/dmi/id/product_name'));
	let vendor = trimstr(read('/sys/class/dmi/id/sys_vendor'));
	if (match(lc(vendor), /microsoft/) || match(lc(product), /virtual machine/)) hv = true;
	if (match(lc(vendor), /qemu|red hat/) || match(lc(product), /kvm|qemu/)) kvm = true;
	let arch_r = run([ 'uname', '-m' ]);
	let arch = arch_r.rc == 0 ? trimstr(arch_r.out) : null;
	let virt = hv ? 'hyperv' : (kvm ? 'kvm' : 'generic');
	return {
		architecture: arch, virtualization: virt, hyperv: hv, kvm: kvm,
		kvmProxmoxCompatible: kvm,
		dmi: { sysVendor: vendor || null, productName: product || null },
		hostRecommendations: hv ? [ 'Enable sufficient vCPU count and Hyper-V vRSS/VMMQ on the host when available.' ] :
			(kvm ? [ 'For KVM/Proxmox VE guests, align virtio-net multiqueue with guest vCPU topology when the host supports it.' ] : [])
	};
}

function benchmark_semantics(action_id) {
	if (index([ 'network.buffers', 'network.busy_poll', 'tcp.cc', 'qdisc.replace' ], action_id) >= 0) return 'local';
	return 'forwarding';
}

/* ===== 05 事务 / 锁 / 恢复 / pending 清理 (2228–2948) ===== */
function lock_path(resource) {
	return `${state_dir()}/locks/${safe_name(resource)}.json`;
}

function acquire_locks(resources, txid) {
	ensure_dir(`${state_dir()}/locks`);
	let acquired = [];
	for (let r in resources) {
		let p = lock_path(r);
		let existing = json_read(p, null);
		if (existing && existing.bootId == boot_id() && existing.transactionId != txid) {
			for (let a in acquired) fs.unlink(lock_path(a));
			return { ok: false, conflict: r, holder: existing };
		}
		let lock = { schemaVersion: 1, resource: r, transactionId: txid, bootId: boot_id(), acquiredMonotonicMs: monotonic_ms() };
		if (!json_write(p, lock)) {
			for (let a in acquired) fs.unlink(lock_path(a));
			return { ok: false, conflict: r, holder: null };
		}
		push(acquired, r);
	}
	return { ok: true, resources: acquired };
}

function release_locks(resources, txid) {
	for (let r in resources ?? []) {
		let p = lock_path(r);
		let cur = json_read(p, null);
		if (!cur || cur.transactionId == txid)
			fs.unlink(p);
	}
}

function tx_path(txid) {
	return `${state_dir()}/transactions/${safe_name(txid)}.json`;
}

function pending_marker_path(txid) {
	return `${persist_dir()}/pending/${safe_name(txid)}.json`;
}

function tx_is_active(tx) {
	return index([ 'pending', 'applied', 'verified', 'awaiting_confirm' ], tx?.state) >= 0;
}

function tx_save(tx) {
	/* Active transactions are safety-critical. Persist the durable marker
	 * before the tmpfs journal so a crash or tmpfs write failure can never
	 * erase the only recovery evidence after state mutation. Terminal states
	 * do the inverse: journal the terminal decision before removing the marker. */
	ensure_dir(`${persist_dir()}/pending`);
	tx.updatedMonotonicMs = monotonic_ms();
	let marker = pending_marker_path(tx.transactionId), active = tx_is_active(tx);
	tx.pendingMarker = active ? marker : null;
	if (active) {
		if (!json_write(marker, tx)) return false;
		if (!json_write(tx_path(tx.transactionId), tx)) return false;
	} else {
		if (!json_write(tx_path(tx.transactionId), tx)) return false;
		fs.unlink(marker);
	}
	return true;
}

function cancel_tx_timer(txid) {
	let t = tx_timers[txid];
	if (t) t.cancel();
	delete tx_timers[txid];
}

function compact_jsonl(path, limit) {
	let rows = read_lines(path, limit + 32);
	if (length(rows) <= limit) return;
	rows = slice(rows, length(rows) - limit);
	let text = '';
	for (let row in rows) text += sprintf('%J\n', row);
	let tmp = `${path}.compact-${run_pid()}`;
	if (persistence_write_file(tmp, text) == null || fs.stat(tmp)?.size != length(text) ||
		read(tmp, length(text)) != text) {
		fs.unlink(tmp);
		return false;
	}
	let mv = run([ 'mv', '-f', tmp, path ]);
	if (mv.rc != 0) { fs.unlink(tmp); return false; }
	note_persistent_write(path,length(text));
	return true;
}

/* Keep a history row small enough to stay readable and cheap to parse: nested
 * containers (benchmark evidence, topology snapshots) are dropped and scalars
 * clamped, so one 833 KiB benchmark row becomes a few hundred bytes of
 * identity plus an explicit truncation marker instead of a ledger landmine. */
function history_row_summary(data) {
	let out = {};
	if (type(data) != 'object')
		return out;
	let emitted = 0;
	for (let key in keys(data)) {
		let value = data[key], kind = type(value);
		if (kind == 'string')
			out[key] = length(value) > 160 ? substr(value, 0, 157) + '...' : value;
		else if (kind == 'integer' || kind == 'double' || kind == 'boolean' || kind == 'null')
			out[key] = value;
		else
			continue;
		if (++emitted >= 24)
			break;
	}
	return out;
}

function history_row(event, data) {
	let row = { bootId: boot_id(), monotonicMs: monotonic_ms(), event: event, data: data };
	let encoded = sprintf('%J', row);
	if (length(encoded) <= HISTORY_ROW_MAX_BYTES)
		return row;
	return {
		bootId: row.bootId, monotonicMs: row.monotonicMs, event: event,
		data: { truncated: true, encodedBytes: length(encoded), summary: history_row_summary(data) }
	};
}

function history(event, data) {
	if (!bool_cfg('main.history', true))
		return;
	let path = `${persist_dir()}/history.jsonl`;
	append_line(path, history_row(event, data));
	compact_jsonl(path, MAX_HISTORY_LINES);
}

function runtime_history(event, data) {
	let path = `${state_dir()}/history.jsonl`;
	append_line(path, history_row(event, data));
	compact_jsonl(path, MAX_HISTORY_LINES);
}

function tx_new(action, execution_source, rill_decision) {
	tx_counter++;
	let id = sprintf('tx-%s-%d-%d', substr(boot_id(), 0, 8), monotonic_ms(), tx_counter);
	return {
		schemaVersion: 2, transactionId: id, state: 'planned', actionId: action.id,
		candidateId: smart_candidate_identity(action), businessActionId: action.id,
		executionSource: execution_source ?? 'manual', rillDecision: rill_decision ?? null,
		applyScope: action.applyScope, applyTarget: action.applyTarget, evaluationPaths: action.evaluationPaths ?? [],
		owner: 'performance_manager', topologyGeneration: topology_generation, bootId: boot_id(),
		before: null, applied: null, requiredLocks: action.requiredLocks ?? [], deadlineMonotonicMs: null,
		commitPolicy: action.commitPolicy ?? null, requiresCommitConfirm: action.requiresCommitConfirm ? true : false,
		pendingMarker: null,
		verification: { readBack: 'pending', healthRegression: 'unknown', commitConfirm: action.requiresCommitConfirm ? 'pending' : 'not_required' },
		result: null
	};
}

function ring_snapshot(ref) {
	return ethtool_ring(ref.runtimeName);
}

function ring_apply(ref, params) {
	let argv = [ 'ethtool', '-G', ref.runtimeName ];
	if (params.rxFloor != null) { push(argv, 'rx'); push(argv, `${params.rxFloor}`); }
	if (params.txFloor != null) { push(argv, 'tx'); push(argv, `${params.txFloor}`); }
	return run(argv);
}

function ring_restore(ref, snap) {
	if (!snap) return { rc: 1, out: 'missing snapshot' };
	let argv = [ 'ethtool', '-G', ref.runtimeName ];
	if (snap.rxCurrent != null) { push(argv, 'rx'); push(argv, `${snap.rxCurrent}`); }
	if (snap.txCurrent != null) { push(argv, 'tx'); push(argv, `${snap.txCurrent}`); }
	return run(argv);
}

function link_ok(ref) {
	let state = trimstr(read(`/sys/class/net/${ref.runtimeName}/operstate`));
	return state == 'up' || state == 'unknown' || state == 'dormant';
}

function ring_matches(ref, expected) {
	let cur = ring_snapshot(ref);
	if (!cur || !expected) return false;
	return (expected.rxCurrent == null || cur.rxCurrent == expected.rxCurrent) &&
		(expected.txCurrent == null || cur.txCurrent == expected.txCurrent);
}

function ring_policy_path(stable_id) {
	return `${persist_dir()}/policies/${safe_name(stable_id)}.nic.ring.floor.json`;
}

function persist_ring_policy(ref, params, transaction_id, before_ring, owned_ring) {
	let policy = {
		schemaVersion: 2, actionId: 'nic.ring.floor', owner: 'performance_manager', ownerTransactionId: transaction_id, targetRef: ref,
		params: params, persistenceClass: 'pm_policy_replay', reapplyTriggers: [ 'boot', 'device_up', 'topology_change' ],
		runtimeLease: {
			bootId: boot_id(), runtimeName: ref.runtimeName, topologyGeneration: topology_generation,
			beforeRing: before_ring ?? null, ownedRing: owned_ring ?? null
		}
	};
	ensure_dir(`${persist_dir()}/policies`);
	return json_write(ring_policy_path(ref.stableId), policy);
}

function sysctl_value(path) {
	let v = trimstr(read(path));
	return length(v) ? v : null;
}

function sysctl_set(path, value) {
	if (!file_exists(path)) return { rc: 1, out: 'sysctl-path-missing' };
	let f = fs.open(path, 'w');
	if (!f) return { rc: 1, out: 'sysctl-open-failed' };
	let n = f.write(`${value}\n`); f.close();
	return { rc: n == null ? 1 : 0, out: n == null ? 'sysctl-write-failed' : '' };
}

function uci_get(path) {
	let r = run([ 'uci', '-q', 'get', path ]);
	return r.rc == 0 ? trimstr(r.out) : null;
}

function uci_set_runtime(path, value) {
	if (value == null) return run([ 'uci', '-q', 'delete', path ]);
	return run([ 'uci', '-q', 'set', `${path}=${value}` ]);
}

function benchmark_provider_apply(plan, value) {
	if (plan.kind == 'sysctl') return sysctl_set(plan.path, value);
	if (plan.kind == 'txqueuelen') return run([ 'ip', 'link', 'set', 'dev', plan.targetRef.runtimeName, 'txqueuelen', `${value}` ]);
	if (plan.kind == 'coalescing') return run([ 'ethtool', '-C', plan.targetRef.runtimeName, 'rx-usecs', `${value}` ]);
	if (plan.kind == 'service') return run([ `/etc/init.d/${plan.service}`, value == 'running' ? 'start' : 'stop' ]);
	if (plan.kind == 'uci-firewall') {
		let r=uci_set_runtime(plan.key, value); if (r.rc != 0) return r;
		return run([ '/etc/init.d/firewall', 'reload' ]);
	}
	if (plan.kind == 'governor') {
		for (let row in plan.rows) {
			let target = value == 'candidate' ? row.candidate : row.before;
			let r=sysctl_set(row.path, target); if (r.rc != 0) return r;
		}
		return { rc:0, out:'' };
	}
	return { rc:1, out:'unsupported-provider-kind' };
}

function benchmark_provider_matches(plan, value) {
	if (plan.kind == 'sysctl') return sysctl_value(plan.path) == `${value}`;
	if (plan.kind == 'txqueuelen') return sysctl_value(`/sys/class/net/${plan.targetRef.runtimeName}/tx_queue_len`) == `${value}`;
	if (plan.kind == 'coalescing') {
		let r=run([ 'ethtool', '-c', plan.targetRef.runtimeName ]), m=match(r.out, /rx-usecs:\s*([0-9]+)/);
		return r.rc == 0 && m && m[1] == `${value}`;
	}
	if (plan.kind == 'service') return (service_running(plan.service) ? 'running' : 'stopped') == value;
	if (plan.kind == 'uci-firewall') { let cur=uci_get(plan.key); return value == null ? cur == null : cur == `${value}`; }
	if (plan.kind == 'governor') {
		for (let row in plan.rows) if (sysctl_value(row.path) != (value == 'candidate' ? row.candidate : row.before)) return false;
		return true;
	}
	return false;
}

function benchmark_provider_restore_snapshot(plan) {
	/* An unsuccessful apply may not have changed anything.  Writing the
	 * original value again can itself fail (for example ethtool rejects an
	 * unchanged rx-usecs with rc=80), so verify the snapshot first and make
	 * restoration idempotent without weakening final read-back checks. */
	let restore_value=plan.kind == 'governor' ? 'before' : plan.before;
	if (benchmark_provider_matches(plan, restore_value))
		return { rc:0, out:'already-at-snapshot', alreadyAtSnapshot:true };
	let r=benchmark_provider_apply(plan, restore_value);
	let restored=r.rc == 0 && benchmark_provider_matches(plan, restore_value);
	/* A zero write status is not proof of restoration: some providers can
	 * accept a write call without changing the live value.  Preserve a real
	 * nonzero command error, but never let rc=0 plus a failed read-back
	 * propagate as successful rollback. */
	return { rc:restored ? 0 : (r.rc != null && r.rc != 0 ? r.rc : 1), out:r.out ?? '', restored:restored,
		alreadyAtSnapshot:false };
}

function benchmark_restore_transaction(tx, reason) {
	let plan=tx.before?.benchmark;
	if (!plan) return { ok:false, error:'benchmark-snapshot-missing' };
	/* Refuse to overwrite somebody else's same-knob change.  If the failed
	 * apply never reached the candidate, the original snapshot is also a
	 * valid expected state and may be confirmed without another write. */
	let expected = plan.kind == 'governor' ? 'candidate' : plan.candidate;
	let restore_value = plan.kind == 'governor' ? 'before' : plan.before;
	if (!benchmark_provider_matches(plan, expected) && !benchmark_provider_matches(plan, restore_value))
		return { ok:false, error:'live-state-drift-refuses-stale-rollback' };
	let r=benchmark_provider_restore_snapshot(plan);
	if (r.rc != 0) return { ok:false, error:'rollback-apply-or-readback-failed', output:r.out ?? '' };
	return { ok:true, reason:reason ?? 'benchmark-rollback', alreadyAtSnapshot:r.alreadyAtSnapshot===true };
}

function transaction_list() {
	let items = [];
	for (let p in fs.glob(`${state_dir()}/transactions/*.json`) ?? []) {
		let tx = json_read(p, null); if (tx) push(items, tx);
	}
	sort(items, function(a,b) { return (b.updatedMonotonicMs ?? 0) - (a.updatedMonotonicMs ?? 0); });
	return items;
}

function lock_list() {
	let items = [];
	for (let p in fs.glob(`${state_dir()}/locks/*.json`) ?? []) {
		let x = json_read(p, null); if (x) push(items, x);
	}
	return items;
}

function clean_stale_locks() {
	for (let p in fs.glob(`${state_dir()}/locks/*.json`) ?? []) {
		let lock = json_read(p, null);
		if (!lock || lock.bootId != boot_id()) { fs.unlink(p); continue; }
		let tx = json_read(tx_path(lock.transactionId), null);
		if (!tx || !tx_is_active(tx)) fs.unlink(p);
	}
}

function recover_persistent_markers() {
	ensure_dir(`${persist_dir()}/pending`);
	for (let p in fs.glob(`${persist_dir()}/pending/*.json`) ?? []) {
		let marker = json_read(p, null);
		if (!marker) { fs.unlink(p); continue; }
		if (marker.bootId != boot_id()) {
			/* Runtime-only and uncommitted UCI deltas reset across reboot. Never
			 * replay a stale snapshot into a newly resolved target. The marker is
			 * durable evidence that recovery happened. */
			history('transaction.boot_recovered', { transactionId: marker.transactionId, actionId: marker.actionId, previousBootId: marker.bootId, state: marker.state, result: { reason: 'boot-recovery-runtime-reset-no-stale-replay' } });
			fs.unlink(p);
			continue;
		}
		let local = json_read(tx_path(marker.transactionId), null);
		if (!local) json_write(tx_path(marker.transactionId), marker);
	}
}

function benchmark_path(id) {
	return `${state_dir()}/benchmarks/${safe_name(id)}.json`;
}

function benchmark_lock_dir() {
	return `${state_dir()}/benchmark-locks`;
}

function benchmark_lock_path(domain) {
	return `${benchmark_lock_dir()}/${safe_name(domain)}.json`;
}

function benchmark_lock_domain(action_id, plan, path_id) {
	/* Active A/B experiments are globally exclusive.  Any two simultaneous
	 * candidates — backlog+budget, irqbalance+governor, or coalescing on two
	 * different NICs — would attribute one throughput delta to two changed
	 * variables and feed a polluted result into Rill.  System/service and
	 * device/path experiments therefore share one experiment domain lock; the
	 * per-resource transaction lock is applied on top at candidate time. */
	return 'benchmark:global';
}

function benchmark_session_active(s) {
	return index([ 'awaiting_control', 'candidate_applied' ], s?.state) >= 0;
}

function benchmark_session_expired(s, now) {
	if (s?.state == 'awaiting_control' && s.createdMonotonicMs != null)
		return now - s.createdMonotonicMs > max(60, int_cfg('benchmark.session_idle_seconds', 600)) * 1000;
	return false;
}

function acquire_benchmark_lock(domain, session_id) {
	ensure_dir(benchmark_lock_dir());
	let p = benchmark_lock_path(domain);
	let existing = json_read(p, null);
	if (existing && existing.bootId == boot_id() && existing.sessionId != session_id) {
		if (match(existing.sessionId ?? '', /^dependency:/)) {
			/* Package preparation is synchronous. A live holder excludes A/B
			 * transactions; only an obviously abandoned same-boot record may
			 * be reclaimed, never a different live operation. */
			if ((monotonic_ms() - (existing.acquiredMonotonicMs ?? 0)) < 300000)
				return { ok: false, conflict: existing };
		} else {
			/* Only a live experiment may keep the experiment domain. If the
			 * recorded holder is gone, terminal, or idled out, reclaim the lock
			 * instead of blocking every later benchmark until the next boot. */
			let holder = json_read(benchmark_path(existing.sessionId), null);
			if (holder && benchmark_session_active(holder) && !benchmark_session_expired(holder, monotonic_ms()))
				return { ok: false, conflict: existing };
		}
	}
	if (!json_write(p, { schemaVersion: 1, domain: domain, sessionId: session_id, bootId: boot_id(), acquiredMonotonicMs: monotonic_ms() }))
		return { ok: false, conflict: null };
	return { ok: true };
}

function release_benchmark_lock(domain, session_id) {
	if (!domain || !session_id) return;
	let p = benchmark_lock_path(domain);
	let cur = json_read(p, null);
	if (!cur || cur.sessionId == session_id)
		fs.unlink(p);
}

function rollback_transaction(txid, reason) {
	let tx = json_read(tx_path(txid), null);
	if (!tx) return { ok: false, error: 'transaction-not-found' };
	if (tx.state == 'rolled_back') {
		/* Repeated operator rollback is idempotent only for an already verified
		 * restoration.  It still reconciles any journal left intervention-required
		 * by an earlier failed attempt; it never rewrites provider state. */
		if (tx.verification?.rollbackReadBack == 'pass' && tx.rillDecision) {
			rill_finalize_transaction_failure(tx, reason ?? 'repeat-rollback-reconcile');
		}
		return { ok: false, error: 'transaction-already-rolled-back', transaction: tx, alreadyRolledBack: true };
	}
	if (tx.bootId != boot_id()) return { ok: false, error: 'rollback-snapshot-from-different-boot' };
	cancel_tx_timer(tx.transactionId);
	let lock = acquire_locks(tx.requiredLocks ?? [], tx.transactionId);
	if (!lock.ok) return { ok:false, error:'rollback-lock-conflict', detail:lock };
	if (tx.actionId == 'nic.ring.floor' && tx.before?.targetRef && tx.before?.ring) {
		let ref = resolve_target(tx.before.targetRef.stableId);
		if (!ref) { release_locks(tx.requiredLocks,tx.transactionId); return { ok: false, error: 'rollback-target-unresolved' }; }
		if (tx.state == 'committed') {
			let policy = json_read(ring_policy_path(ref.stableId), null);
			if (!policy || policy.owner != 'performance_manager' || policy.ownerTransactionId != tx.transactionId) { release_locks(tx.requiredLocks,tx.transactionId); return { ok: false, error: 'stale-transaction-policy-owner-changed' }; }
			if (tx.result?.ring && !ring_matches(ref, tx.result.ring)) { release_locks(tx.requiredLocks,tx.transactionId); return { ok: false, error: 'live-state-drift-refuses-stale-rollback' }; }
		}
		let r = ring_restore(ref, tx.before.ring);
		let restored = r.rc == 0 && ring_matches(ref, tx.before.ring);
		if (!restored) {
			tx.state = 'failed'; tx.result = {...(tx.result ?? {}), error: 'rollback-apply-or-readback-failed', output: r.out ?? '' };
			tx.verification.rollbackReadBack = 'fail'; tx_save(tx); rill_finalize_transaction_failure(tx, 'transaction-rollback-failed'); release_locks(tx.requiredLocks, tx.transactionId);
			history('transaction.rollback_failed', tx); return { ok: false, transaction: tx };
		}
		let policy = json_read(ring_policy_path(ref.stableId), null);
		if (policy?.ownerTransactionId == tx.transactionId) fs.unlink(ring_policy_path(ref.stableId));
		tx.verification.rollbackReadBack = 'pass';
	} else if (tx.before?.benchmark) {
		let r=benchmark_restore_transaction(tx, reason);
		if (!r.ok) {
			tx.state='failed'; tx.verification.rollbackReadBack='fail'; tx.result={...(tx.result ?? {}),error:r.error,output:r.output ?? '',benchmarkSessionId:tx.result?.benchmarkSessionId ?? tx.applied?.benchmarkSessionId ?? null};
			tx_save(tx); rill_finalize_transaction_failure(tx, 'benchmark-transaction-rollback-failed'); release_locks(tx.requiredLocks,tx.transactionId); history('transaction.rollback_failed',tx); return {ok:false,transaction:tx};
		}
		tx.verification.rollbackReadBack='pass';
	}
	let bench_id=tx.result?.benchmarkSessionId ?? tx.applied?.benchmarkSessionId ?? null;
	tx.state = 'rolled_back'; tx.deadlineMonotonicMs=null; tx.result = {...(tx.result ?? {}), reason: reason ?? 'manual', benchmarkSessionId:bench_id}; tx_save(tx);
	/* A controlled benchmark deliberately rolls back before publishing its
	 * validated Outcome. Keep the executing Rill journal alive for that
	 * success path; every other rollback is a terminal failure/retirement. */
	if (reason != 'benchmark-complete') rill_finalize_transaction_failure(tx, 'transaction-rollback-complete');
	release_locks(tx.requiredLocks, tx.transactionId);
	history('transaction.rollback', tx);
	if (bench_id) {
		let sp=benchmark_path(bench_id), sess=json_read(sp,null);
		if (sess && sess.state == 'candidate_applied' && reason != 'benchmark-complete') {
			sess.state='failed'; sess.result={validated:false,error:reason ?? 'candidate-rolled-back'}; json_write(sp,sess);
		}
		/* A terminal session must release its experiment-domain lock; the next
		 * benchmark may then start.  The benchmark-complete reason is the
		 * success path and releases in benchmark_start itself. */
		if (reason != 'benchmark-complete') {
			release_benchmark_lock(sess?.benchmarkLock?.domain, bench_id);
			if (sess?.autonomyTaskId && autonomy_transaction_rollback_sync_hook) {
				let sync_session_id=bench_id;
				uloop.timer(0,function() { autonomy_transaction_rollback_sync_hook(sync_session_id); });
			}
		}
	}
	return { ok: true, transaction: tx };
}

function arm_tx_timer(tx) {
	cancel_tx_timer(tx.transactionId);
	if (tx.state != 'awaiting_confirm' || tx.deadlineMonotonicMs == null) return false;
	let remaining = max(1, tx.deadlineMonotonicMs - monotonic_ms());
	tx_timers[tx.transactionId] = uloop.timer(remaining, function() {
		rollback_transaction(tx.transactionId, 'confirm-timeout');
		delete tx_timers[tx.transactionId];
	});
	return true;
}

function arm_commit_confirm(tx, timeout_ms) {
	tx.deadlineMonotonicMs = monotonic_ms() + max(1000, timeout_ms);
	tx.verification.commitConfirm = 'pending';
	tx.state = 'awaiting_confirm';
	if (!tx_save(tx)) return { ok: false, error: 'pending-marker-write-failed' };
	arm_tx_timer(tx);
	return { ok: true, transaction: tx };
}

function confirm_transaction(txid) {
	let tx = json_read(tx_path(txid), null);
	if (!tx) return { ok: false, error: 'transaction-not-found' };
	if (tx.state != 'awaiting_confirm') return { ok: false, error: 'not-awaiting-confirm' };
	if (tx.bootId != boot_id()) return rollback_transaction(txid, 'boot-changed-before-confirm');
	if (tx.deadlineMonotonicMs == null) return rollback_transaction(txid, 'missing-confirm-deadline');
	if (monotonic_ms() > tx.deadlineMonotonicMs) return rollback_transaction(txid, 'confirm-timeout');
	if (tx.commitPolicy == 'rollback_after_benchmark')
		return { ok: false, error: 'benchmark-transactions-cannot-be-manually-committed' };
	if (tx.actionId == 'nic.ring.floor' && tx.before?.targetRef) {
		let ref = resolve_target(tx.before.targetRef.stableId);
		if (!ref) return rollback_transaction(txid, 'confirm-target-unresolved');
		if (!persist_ring_policy(ref, tx.applied ?? {}, tx.transactionId, tx.before?.ring, tx.result?.ring))
			return rollback_transaction(txid, 'confirm-persistence-failed');
	}
	tx.verification.commitConfirm = 'confirmed'; tx.state = 'committed'; tx.deadlineMonotonicMs = null;
	if (tx.rillDecision) {
		rill_execution_finalize_without_outcome(tx.rillDecision, 'retired-no-valid-outcome', 'no-controlled-ab-evidence', { measurementClass: 'health_only', ownerState: 'committed' });
	}
	if (!tx_save(tx)) {
		/* The durable marker/journal must agree before a connectivity-critical
		 * change can be considered committed. Fall back to the previous journal
		 * state and restore through the normal stale-safe rollback path. */
		let rr=rollback_transaction(txid,'confirm-journal-write-failed');
		return {ok:false,error:'confirm-journal-write-failed',rollback:rr};
	}
	if (tx.rillDecision) {
		let armed = rill_arm_outcome(tx.rillDecision);
		if (!armed.ok) return {ok:false,error:'rill-outcome-arm-failed',transaction:tx,detail:armed};
	}
	cancel_tx_timer(tx.transactionId); release_locks(tx.requiredLocks, tx.transactionId);
	history('transaction.commit', tx);
	return { ok: true, transaction: tx };
}

function clean_stale_benchmark_locks() {
	for (let p in fs.glob(`${benchmark_lock_dir()}/*.json`) ?? []) {
		let lock = json_read(p, null);
		if (!lock || lock.bootId != boot_id()) { fs.unlink(p); continue; }
		let session = json_read(benchmark_path(lock.sessionId), null);
		if (!session || !benchmark_session_active(session) || benchmark_session_expired(session, monotonic_ms())) {
			if (session && session.state == 'awaiting_control' && benchmark_session_expired(session, monotonic_ms())) {
				session.state = 'failed'; session.result = { validated: false, error: 'benchmark-session-idle-expired' };
				json_write(benchmark_path(lock.sessionId), session);
			}
			fs.unlink(p);
		}
	}
}

function recover_pending() {
	ensure_dir(`${state_dir()}/transactions`);
	recover_persistent_markers();
	clean_stale_locks();
	for (let tx in transaction_list()) {
		if (!tx_is_active(tx)) continue;
		if (tx.bootId != boot_id()) {
			tx.state = 'rolled_back'; tx.deadlineMonotonicMs = null;
			tx.verification.rollbackReadBack = 'not_applicable_new_boot';
			tx.result = { reason: 'boot-recovery-runtime-reset-no-stale-replay' };
			tx_save(tx); release_locks(tx.requiredLocks, tx.transactionId); history('transaction.boot_recovered', tx);
			continue;
		}
		if (tx.state == 'awaiting_confirm') {
			if (tx.deadlineMonotonicMs == null) {
				rollback_transaction(tx.transactionId, 'missing-confirm-deadline-recovery');
				continue;
			}
			/* A benchmark transaction's only driver was the endpoint worker and
			 * its Core-side session.  After a daemon restart both are gone, so
			 * re-arming the confirm timer would leave a real tuning mutation in
			 * place for the rest of the deadline.  Fail closed immediately;
			 * ordinary user-confirmable transactions keep their deadline. */
			if (tx.commitPolicy == 'rollback_after_benchmark' || tx.before?.benchmark) {
				rollback_transaction(tx.transactionId, 'core-restart-orphaned-benchmark');
				continue;
			}
			if (monotonic_ms() >= tx.deadlineMonotonicMs) {
				rollback_transaction(tx.transactionId, 'confirm-timeout-recovery');
				continue;
			}
			arm_tx_timer(tx);
			continue;
		}
		/* A same-boot daemon crash during pending/applied/verified has no trusted
		 * caller left to finish the transaction. Fail closed and restore now. */
		rollback_transaction(tx.transactionId, 'core-crash-recovery');
	}
	clean_stale_locks();
	/* Benchmark experiment locks belong to sessions; any session that died with
	 * the daemon is no longer active and must not block the next experiment. */
	clean_stale_benchmark_locks();
}

function cleanup_owned(reason) {
	let summary={ok:true,reason:reason ?? 'package-remove',activeTransactions:[],policies:[],remainingLocks:[]};
	/* Verified Plans may own a committed runtime lease whose transaction no
	 * longer carries a pending marker. Restore only when both the plan digest
	 * and transaction owner still match; preserve external drift. */
	for (let p in fs.glob(`${persist_dir()}/plans/*.json`) ?? []) {
		let plan=json_read(p,null), digest=type(plan?.content)=='object'?sha256_json(plan.content):null;
		if (!plan||plan.status!='applied'||plan.contentDigest!=digest||plan.planId!=`plan-${digest}`) continue;
		if (plan.appliedBootId!=boot_id()) { plan.status='expired';plan.result={reason:'lease-ended-on-reboot'};plan.revision++;plan.updatedMonotonicMs=monotonic_ms();json_write(p,plan);continue; }
		let tx=json_read(tx_path(plan.transactionId),null);
		if (!tx||tx.state!='committed'||tx.result?.verifiedPlanId!=plan.planId||tx.actionId!=plan.content?.actionId) { summary.ok=false;push(summary.policies,{planId:plan.planId,status:'transaction-owner-unresolved'});continue; }
		let rr=rollback_transaction(tx.transactionId,'package-remove-verified-plan');
		plan.status=rr.ok?'restored':'failed';plan.result={reason:'package-remove',rollback:rr.ok?'verified':(rr.error??'failed')};plan.revision++;plan.updatedMonotonicMs=monotonic_ms();
		if (!json_write(p,plan)) summary.ok=false;
		push(summary.policies,{planId:plan.planId,status:rr.ok?'runtime-lease-restored':'runtime-lease-restore-failed',error:rr.error??null});
		if (!rr.ok) summary.ok=false;
	}
	/* First close every live transaction through the normal stale-safe rollback
	 * engine. Never delete its recovery marker merely to make uninstall look
	 * clean: a failed rollback is evidence that needs operator attention. */
	for (let tx in transaction_list()) {
		if (!tx_is_active(tx)) continue;
		let r=rollback_transaction(tx.transactionId,'package-remove');
		push(summary.activeTransactions,{transactionId:tx.transactionId,ok:r.ok,error:r.error ?? null});
		if (!r.ok) summary.ok=false;
	}

	for (let p in fs.glob(`${persist_dir()}/policies/*.json`) ?? []) {
		let pol=json_read(p,null);
		if (!pol || pol.owner != 'performance_manager') continue;
		if (pol.actionId != 'nic.ring.floor') {
			/* Unknown PM policy is safer to make non-replayable than to guess a
			 * runtime inverse for a provider this build does not own. */
			fs.unlink(p); push(summary.policies,{actionId:pol.actionId,status:'intent-removed-runtime-untouched'}); continue;
		}
		let ref=resolve_target(pol.targetRef?.stableId), lease=pol.runtimeLease;
		if (!ref || !lease || lease.bootId != boot_id() || !lease.beforeRing || !lease.ownedRing) {
			fs.unlink(p); push(summary.policies,{actionId:pol.actionId,target:pol.targetRef?.stableId ?? null,status:'intent-removed-runtime-untouched'}); continue;
		}
		/* If the live knob no longer equals the exact PM-owned value, somebody
		 * else has taken ownership. Preserve that state and only remove replay
		 * intent; never stale-rollback over user/external changes. */
		if (!ring_matches(ref,lease.ownedRing)) {
			fs.unlink(p); push(summary.policies,{actionId:pol.actionId,target:ref.stableId,status:'live-drift-preserved-intent-removed'}); continue;
		}
		let cleanup_id=sprintf('cleanup-%d',monotonic_ms()), resources=[`netdev:${ref.stableId}`], lock=acquire_locks(resources,cleanup_id);
		if (!lock.ok) { summary.ok=false; push(summary.policies,{actionId:pol.actionId,target:ref.stableId,status:'lock-conflict',detail:lock}); continue; }
		let rr=ring_restore(ref,lease.beforeRing), restored=rr.rc==0 && ring_matches(ref,lease.beforeRing);
		release_locks(resources,cleanup_id);
		if (!restored) { summary.ok=false; push(summary.policies,{actionId:pol.actionId,target:ref.stableId,status:'runtime-restore-failed',output:rr.out ?? ''}); continue; }
		fs.unlink(p); push(summary.policies,{actionId:pol.actionId,target:ref.stableId,status:'runtime-restored-and-intent-removed'});
	}
	clean_stale_locks();
	clean_stale_benchmark_locks();
	for (let x in lock_list()) push(summary.remainingLocks,x);
	if (length(summary.remainingLocks)) summary.ok=false;
	history('ownership.cleanup',summary);
	return summary;
}

function benchmark_fail_session(sp, sid, error) {
	let sess = json_read(sp, null);
	if (!sess) return;
	let rollback = null;
	let tx = null;
	let txid = sess.transactionId ?? sess.appliedTransactionId ?? null;
	if (!txid) {
		/* A crash can land between the transaction journal's benchmarkSessionId
		 * write and the session.transactionId update.  Recovery then rolls the
		 * transaction back before this function runs.  Recover that durable
		 * ownership link instead of losing the rollback evidence and turning a
		 * verified retirement into intervention-required. */
		for (let candidate in transaction_list()) {
			let candidate_sid = candidate.result?.benchmarkSessionId ?? candidate.applied?.benchmarkSessionId ?? null;
			if (candidate_sid == sid && (!sess.rillDecision?.decisionId ||
				candidate.rillDecision?.decisionId == sess.rillDecision.decisionId)) {
				tx = candidate; txid = candidate.transactionId;
				sess.transactionId = txid;
				break;
			}
		}
	}
	if (txid) {
		tx ??= json_read(tx_path(txid), null);
		if (tx?.state == 'rolled_back')
			rollback = { ok: tx.verification?.rollbackReadBack == 'pass', restored: tx.verification?.rollbackReadBack == 'pass' };
		else if (tx && index([ 'failed', 'intervention_required' ], tx.state) < 0)
			rollback = rollback_transaction(txid, `benchmark-failed:${error}`);
		else if (tx)
			rollback = { ok: false, restored: false, error: tx.result?.error ?? 'transaction-terminal-without-verified-rollback' };
	}
	/* A Rill-owned session which never reached the mutation boundary may give
	 * the reservation back. After mutation, every path gets one durable
	 * terminal state: exact restore retires without feedback; uncertain live
	 * state becomes intervention-required and blocks further actuation. */
	if (sess.rillDecision) {
		let journal = json_read(rill_execution_path(sess.rillDecision.decisionId), null);
		if (journal?.mutationStarted === true) {
			/* Always reload: rollback_transaction() may have changed this same
			 * txid from pending/applied to rolled_back just above. */
			if (txid) tx = json_read(tx_path(txid), null);
			let restored = tx?.state == 'rolled_back' && tx?.verification?.rollbackReadBack == 'pass';
			rill_execution_finalize_without_outcome(sess.rillDecision, restored ? 'retired-restored-after-failure' : 'intervention-required', `benchmark-failed-after-mutation:${error}`, { rollback: restored ? 'exact' : 'failed' });
		} else {
			rill_binding_release_reservation(sess.rillDecision, `benchmark-failed-before-mutation:${error}`);
		}
	}
	if (benchmark_session_active(sess)) {
		sess.state = rollback && !rollback.ok ? 'intervention_required' : 'failed';
		sess.result = {
			validated: false, error: error,
			rollback: rollback == null ? 'not-needed' : (rollback.ok ? 'restored' : 'failed'),
			rollbackResult: rollback == null ? null : rollback
		};
		json_write(sp, sess);
	}
	release_benchmark_lock(sess.benchmarkLock?.domain, sid);
}

/* A spawned endpoint worker carries the Core pid and installs a parent-death
 * signal, so it cannot outlive the daemon that started it.  When the Core
 * restarts within the same boot, the previous worker is already gone and the
 * new Core owns no worker, yet the persisted session still holds the global
 * experiment lock and pins the autonomy task at waiting_endpoint.  Close every
 * active session left by a previous Core instance so the next cycle can run.
 * The transaction loop above has already rolled back any same-boot candidate
 * mutation, so benchmark_fail_session only records the terminal state and
 * releases the lock. */
function reconcile_orphaned_benchmark_sessions() {
	for (let p in fs.glob(`${state_dir()}/benchmarks/*.json`) ?? []) {
		let session = json_read(p, null);
		if (!benchmark_session_active(session)) continue;
		benchmark_fail_session(p, session.sessionId, 'core-restart-orphaned-benchmark');
	}
}

/* ===== 06 基准测量会话 (2949–3193) ===== */
/* -- Goal semantics (Blocker 2) -------------------------------------------
 * The configured goal must genuinely partition the model, select benchmark
 * measurement, drive reward and appear in the Rill request and UI.  A goal
 * with no measurable methodology fails-closed instead of silently degrading
 * to throughput. */
goal = function() {
	let g = cfg('main.goal', 'balanced');
	return index(GOALS, g) >= 0 ? g : 'balanced';
};

function goal_measurable(g) {
	return GOAL_MEASURABLE[g] ?? null;
}

/* -- Controlled A/B measurement methodology fingerprint (Blocker 3) -------
 * A controlled experiment is one-variable-at-a-time only if the measurement
 * methodology is identical between control and candidate.  The canonical
 * fingerprint covers endpoint identity, port, direction, parallel streams,
 * duration, protocol/mode and tool version.  A mismatch invalidates the
 * experiment: no reward is emitted and no Rill outcome is sent. */
function measurement_methodology(e) {
	let m = e?.methodology ?? {};
	let ep = e?.endpoint ?? {};
	return {
		host: m.host ?? ep.host ?? null,
		port: m.port ?? ep.port ?? null,
		reverse: (m.reverse ?? ep.reverse) ? true : false,
		parallel: max(1, +((m.parallel ?? ep.parallel) ?? 1)),
		duration: +((m.duration ?? e?.resultDuration) ?? 0),
		maxAggregateBitrateBps: max(0, +(m.maxAggregateBitrateBps ?? 0)),
		streamBitrateBps: max(0, +(m.streamBitrateBps ?? 0)),
		protocol: m.protocol ?? 'iperf3-tcp',
		tool: (m.tool ?? ep.tool) ?? 'iperf3',
		toolVersion: m.toolVersion ?? null,
		latencyProbe: m.latencyProbe ?? null,
		latencySamples: max(0, +((m.latencySamples) ?? 0)),
		requestedLatencySamples: max(0, +((m.requestedLatencySamples) ?? 0)),
		latencyIntervalMs: max(0, +((m.latencyIntervalMs) ?? 0)),
		latencyWarmupDiscardMs: max(0, +((m.latencyWarmupDiscardMs) ?? 0))
	};
}

function methodology_key(m) {
	return sprintf('m:%s|%s|%s|%d|%d|%d|%d|%s|%s|%s|%s|%d|%d|%d',
		m.host ?? '', m.port ?? '', m.reverse ? 'R' : 'F', m.parallel, m.duration,
		m.maxAggregateBitrateBps, m.streamBitrateBps, m.protocol ?? '', m.tool ?? '', m.toolVersion ?? '', m.latencyProbe ?? '',
		m.requestedLatencySamples, m.latencyIntervalMs, m.latencyWarmupDiscardMs);
}

function methodology_matches(a, b) {
	/* The control leg is persisted as the already-normalized methodology,
	 * while the candidate arrives as a companion evidence envelope.  Accept
	 * both representations so a frozen control is not normalized a second
	 * time into an all-default fingerprint. */
	let ma = (a?.methodology != null || a?.endpoint != null) ? measurement_methodology(a) : measurement_methodology({ methodology: a });
	let mb = (b?.methodology != null || b?.endpoint != null) ? measurement_methodology(b) : measurement_methodology({ methodology: b });
	return methodology_key(ma) == methodology_key(mb);
}

function companion_evidence_valid(e, session, phase) {
	if (!e || e.contract != 'pm-companion/v2' || e.role != session.companion?.requiredRole || e.ok != true || !(+e.bitsPerSecond > 0)) return {ok:false,error:'invalid-companion-evidence'};
	let method=measurement_methodology(e), budget=e.trafficBudget ?? {};
	let expected_payload_bytes=int(method.maxAggregateBitrateBps*method.duration/8);
	if (method.duration < 1 || method.duration > 60 || method.parallel > 16 || method.maxAggregateBitrateBps < 1000000 ||
		method.maxAggregateBitrateBps > MAX_COMPANION_AGGREGATE_BITRATE_BPS || method.streamBitrateBps <= 0 ||
		method.streamBitrateBps*method.parallel > method.maxAggregateBitrateBps+method.parallel ||
		+e.bitsPerSecond > method.maxAggregateBitrateBps*1.10 ||
		+budget.maxAggregateBitrateBps != method.maxAggregateBitrateBps ||
		+budget.streamBitrateBps != method.streamBitrateBps || +budget.maxPayloadBytes != expected_payload_bytes)
		return {ok:false,error:'invalid-companion-traffic-budget'};
	if (e.sessionId != session.sessionId || e.phase != phase || e.actionId != session.actionId || e.pathId != session.evaluationPath)
		return {ok:false,error:'companion-context-mismatch'};
	if (+e.topologyGeneration != +session.topologyGeneration || e.routeIdentity != session.routeIdentity || e.capabilityHash != session.capabilityHash)
		return {ok:false,error:'companion-context-drift'};
	if ((session.goal == 'latency' || session.goal == 'balanced') && (!(+e.latencyMedianMs > 0) || !(+e.latencyP95Ms > 0)))
		return {ok:false,error:session.goal == 'latency' ? 'latency-median-p95-evidence-required' : 'balanced-latency-median-p95-evidence-required'};
	/* Caliber v2 is a fixed product methodology, not a lower bound: the
	 * during-iperf ICMP probe with 50 requests at 200 ms and a 2000 ms
	 * warm-up discard.  A missing or unknown probe and any other
	 * request/interval pair fail closed instead of bypassing the gate. */
	if (method.latencyProbe != 'icmp-echo-during-iperf')
		return {ok:false,error:'loaded-latency-caliber-mismatch'};
	if (method.requestedLatencySamples != 50 || method.latencyIntervalMs != 200)
		return {ok:false,error:'loaded-latency-caliber-mismatch'};
	if (method.latencySamples < 30 || method.latencyWarmupDiscardMs < 2000)
		return {ok:false,error:'insufficient-loaded-latency-samples'};
	return {ok:true};
}

function benchmark_list() {
	let out=[]; for (let p in fs.glob(`${state_dir()}/benchmarks/*.json`) ?? []) { let x=json_read(p,null); if (x) push(out,x); }
	sort(out,function(a,b){return (b.sessionId??'') > (a.sessionId??'') ? 1 : -1;}); return out;
}

/* The frozen nftables snapshot is needed internally to attribute and verify a
 * fastpath candidate, but the parsed ruleset is not useful in routine UI
 * responses. Keep the authoritative snapshot in the on-disk session and
 * expose only the fields needed to render the session and its result. */
function benchmark_session_response(session) {
	if (type(session) != 'object') return session;
	let response = {};
	for (let key in keys(session))
		if (key != 'nftSnapshot') response[key] = session[key];
	/* Older schema-v2 sessions did not persist creation timestamps. Recover a
	 * comparable display order without rewriting user state: same-boot IDs
	 * encode their monotonic creation time; across boots use the journal mtime. */
	if (!(+response.createdEpochMs > 0)) {
		let parts = split(`${session.sessionId ?? ''}`, '-');
		let encoded_ms = parts[length(parts) - 1] ?? '';
		let created_monotonic = match(encoded_ms, /^\d+$/) ? int(encoded_ms) : null;
		let current_boot = length(parts) > 2 && parts[1] == substr(boot_id(), 0, 8);
		let stat = fs.stat(benchmark_path(session.sessionId));
		if (current_boot && created_monotonic != null)
			response.createdEpochMs = epoch_ms() - monotonic_ms() + created_monotonic;
		else if (stat?.mtime != null)
			response.createdEpochMs = int(stat.mtime) * 1000;
		if (!(+response.createdMonotonicMs > 0) && created_monotonic != null)
			response.createdMonotonicMs = created_monotonic;
	}
	/* Terminal sessions historically lacked updatedEpochMs.  Budget accounting
	 * must not then fall back to creation time and start the failure cooldown
	 * before the experiment actually ended.  The final write's mtime is the
	 * best durable terminal timestamp; active sessions must not inherit it. */
	if (!(+response.updatedEpochMs > 0) &&
		(index(BENCHMARK_TERMINAL_STATES, response.state) >= 0 || response.state == 'intervention_required')) {
		let terminal_stat=fs.stat(benchmark_path(session.sessionId));
		if (terminal_stat?.mtime != null)
			response.updatedEpochMs=int(terminal_stat.mtime)*1000;
	}
	return response;
}

/* The benchmark list is polled by the expert page and can accumulate dozens
 * of sessions with complete iperf JSON and telemetry snapshots.  Returning
 * every raw evidence blob made `benchmark_status {}` exceed the ubus timeout
 * once the state directory reached ~6 MB.  List rows stay bounded; the UI
 * fetches the selected session by id for full evidence.
 * NOTE: ucode does not hoist function declarations; this must stay before
 * benchmark_response(). */
function benchmark_session_list_response(session) {
	let response = benchmark_session_response(session);
	if (type(response) != 'object') return response;
	/* Idempotent projection: benchmark_status_list() strips evidence before
	 * benchmark_response() sees it.  On that second pass the raw fields are
	 * already absent, so preserve the flags computed by the first pass. */
	response.controlEvidenceAvailable = type(session.controlEvidence) == 'object' || session.controlEvidenceAvailable === true;
	response.candidateEvidenceAvailable = type(session.candidateEvidence) == 'object' || session.candidateEvidenceAvailable === true;
	response.beforeAvailable = type(session.before) == 'object' || session.beforeAvailable === true;
	response.afterAvailable = type(session.after) == 'object' || session.afterAvailable === true;
	delete response.controlEvidence;
	delete response.candidateEvidence;
	delete response.before;
	delete response.after;
	return response;
}

function benchmark_response(result) {
	if (type(result) != 'object') return result;
	let response = {};
	for (let key in keys(result)) {
		let value = result[key];
		if (key == 'session') value = benchmark_session_response(value);
		else if (key == 'sessions') {
			let sessions = [];
			for (let session in value ?? []) push(sessions, benchmark_session_list_response(session));
			value = sessions;
		}
		response[key] = value;
	}
	return response;
}

function benchmark_status_list(limit) {
	let all=benchmark_list();
	let requested=int(limit ?? 20);
	if (!(requested > 0)) requested=20;
	requested=min(50,max(1,requested));
	let selected=[], chosen={};
	/* Never hide a running experiment behind newer terminal rows. */
	for (let s in all) {
		if (index(['awaiting_control','candidate_applied'],s.state)<0) continue;
		push(selected,s); chosen[s.sessionId]=true;
	}
	for (let s in all) {
		if (length(selected)>=requested) break;
		if (chosen[s.sessionId]) continue;
		push(selected,s); chosen[s.sessionId]=true;
	}
	/* Strip large evidence inside the shared list builder, not only in the RPC
	 * response wrapper: diagnostics embeds this result directly and must get
	 * the same bounded representation as benchmark_status. */
	let projected=[];
	for (let s in selected) push(projected,benchmark_session_list_response(s));
	return {ok:true,found:length(all)>0,sessions:projected,total:length(all),returned:length(selected),truncated:length(all)>length(selected)};
}

function benchmark_stop(session_id) {
	let session=session_id ? json_read(benchmark_path(session_id),null) : null;
	if (!session) return {ok:false,error:'benchmark-session-not-found'};
	if (loopback_endpoint_workers[session_id]) {
		session.endpointStopRequested=true;
		session.endpointStopRequestedMonotonicMs=monotonic_ms();
		delete benchmark_endpoint_leases[session_id];
		if (!json_write(benchmark_path(session_id),session))
			return {ok:false,error:'endpoint-stop-state-persist-failed',sessionId:session_id,state:session.state};
		if (!loopback_endpoint_worker_stop_hook ||
			!loopback_endpoint_worker_stop_hook(session_id, 'benchmark-stopped'))
			return {ok:false,error:'endpoint-worker-stop-request-failed',sessionId:session_id,state:session.state};
		return {ok:true,pending:true,error:'endpoint-worker-stop-pending',sessionId:session_id,state:session.state};
	}
	if (session.executionSource == 'autonomy' && benchmark_endpoint_pair_leases[`${session_id}|${session.state=='awaiting_control'?'control':'candidate'}`]) {
		/* Paired endpoints are remote processes, not Core-spawned workers.
		 * Revoke their rendezvous immediately and restore any applied
		 * candidate through the same transaction path. */
		session.endpointStopRequested=true;
		session.endpointStopRequestedMonotonicMs=monotonic_ms();
		for (let phase in ['control','candidate']) {
			let key=`${session_id}|${phase}`;
			delete benchmark_endpoint_pair_leases[key];
			delete benchmark_endpoint_pair_attestations[key];
			delete benchmark_endpoint_pair_server_jobs[key];
		}
	}
	if (session.state == 'candidate_applied' && session.transactionId) {
		let r=rollback_transaction(session.transactionId,'benchmark-stopped');
		if (!r.ok) return {ok:false,error:'candidate-rollback-failed',detail:r};
	}
	if (session.state == 'completed' || session.state == 'failed' || session.state == 'stopped') {
		/* A terminal session must never keep the experiment domain. Release
		 * here too so an interrupted or already-stopped session does not block
		 * every later benchmark until the next reboot. */
		release_benchmark_lock(session.benchmarkLock?.domain ?? benchmark_lock_domain(), session_id);
		return {ok:false,error:'benchmark-session-not-running',session:session};
	}
	if (session.rillDecision) rill_binding_release_reservation(session.rillDecision, 'benchmark-stopped-before-mutation');
	session.state='stopped'; session.result={validated:false,error:'stopped-by-user',rollback:session.transactionId?'restored':'not-needed'};
	if (!json_write(benchmark_path(session_id),session)) return {ok:false,error:'benchmark-session-write-failed-after-stop',session:session};
	release_benchmark_lock(session.benchmarkLock?.domain, session_id);
	delete benchmark_endpoint_leases[session_id];
	delete benchmark_endpoint_claimed_phases[`${session_id}|control`];
	delete benchmark_endpoint_claimed_phases[`${session_id}|candidate`];
	history('benchmark.stopped',session); return {ok:true,session:session};
}

/* ===== 07 Rill 运行时集成 (3194–3997) ===== */
function rill_state_path() {
	return cfg('runtime.state_file', '/etc/performance-manager/rill/runtime-state-v2.json');
}

function rill_state_generation() {
	let raw = read(rill_state_path());
	if (raw == null || !length(trimstr(raw))) return { ok: true, generation: 0, reason: 'state-absent' };
	let snapshot = null;
	try { snapshot = json(raw); } catch (e) { return { ok: false, generation: null, reason: 'state-invalid-json' }; }
	if (type(snapshot) != 'object' || snapshot.formatVersion != 1 || type(snapshot.partitions) != 'array' ||
		!match(snapshot.checksumSha256 ?? '', /^[0-9a-f]{64}$/))
		return { ok: false, generation: null, reason: 'state-schema-incompatible' };
	let partition = null;
	for (let item in snapshot.partitions)
		if (item.clientIdentityName == 'performance-manager' && item.partitionKey == 'performance-manager') {
			partition = item;
			break;
		}
	if (!partition || type(partition.handlerSnapshot) != 'object' ||
		type(partition.pendingDecisions) != 'object' || type(partition.completedDecisions) != 'object')
		return { ok: false, generation: null, reason: 'state-namespace-missing' };
	let generation = partition.handlerSnapshot.stateGeneration;
	if (type(generation) != 'int' || generation < 0) return { ok: false, generation: null, reason: 'state-generation-invalid' };
	return { ok: true, generation: generation, reason: 'state-valid' };
}

function rill_runtime_call(request, binary) {
	/* The generic Runtime is a bounded stdin/stdout subprocess.  A fresh
	 * process per request keeps the package-owned state file as the single
	 * durable ledger and avoids a PM-owned socket daemon or protocol shim. */
	rill_runtime_counters.runtimeInvocationCount++;
	let state = rill_state_path(), parent = join('/', slice(split(state, '/'), 0, -1));
	ensure_dir(parent);
	let wire = sprintf('%J\n', request);
	let max_msg = min(262144, max(4096, int_cfg('runtime.max_message', 65536)));
	if (length(wire) > max_msg) {
		rill_runtime_counters.runtimeInvocationFailureCount++;
		return { ok: false, state: 'oversized-local-context', connected: false, fullySent: false, responseReceived: false };
	}
	let timeout = min(5000, max(100, int_cfg('runtime.timeout_ms', 1000)));
	let command = sprintf("printf '%%s\\n' %s | timeout %ds %s preview-serve --state %s --feature-schema-hash %s --model-generation %d",
		shell_quote(trimstr(wire)), max(1, int((timeout + 999) / 1000)), shell_quote(binary), shell_quote(state), shell_quote(RILL_FEATURE_SCHEMA_HASH), RILL_MODEL_GENERATION);
	let p = run_shell(command);
	if (!p.spawned) { rill_runtime_counters.runtimeInvocationFailureCount++; return { ok: false, state: 'runtime-spawn-failed', connected: false, fullySent: false, responseReceived: false }; }
	let output = p.out, rc = p.rc;
	/* The runtime is a separate process with its own stderr; a debug build or a
	 * crash used to dump all of it into syslog under this daemon's tag. Report
	 * one bounded line per distinct failure instead, and nothing while it lasts. */
	run_report('rill-runtime', rc, p.err);
	if (rc != 0) {
		rill_runtime_counters.runtimeInvocationFailureCount++; rill_runtime_counters.runtimeNonZeroExitCount++;
		if (rc == 124) rill_runtime_counters.runtimeTimeoutCount++;
		return { ok: false, state: `runtime-exit-${rc}`, connected: true, fullySent: true, responseReceived: false };
	}
	let line = trimstr(split(output, '\n')[0] ?? '');
	if (!length(line)) { rill_runtime_counters.runtimeInvocationFailureCount++; rill_runtime_counters.runtimeMalformedResponseCount++; return { ok: false, state: 'empty-response', connected: true, fullySent: true, responseReceived: false }; }
	let response = null;
	try { response = json(line); } catch (e) { rill_runtime_counters.runtimeInvocationFailureCount++; rill_runtime_counters.runtimeMalformedResponseCount++; return { ok: false, state: 'bad-response', connected: true, fullySent: true, responseReceived: true }; }
	if (response == null) { rill_runtime_counters.runtimeInvocationFailureCount++; rill_runtime_counters.runtimeMalformedResponseCount++; return { ok: false, state: 'bad-response', connected: true, fullySent: true, responseReceived: true }; }
	rill_runtime_counters.runtimeSuccessfulInvocationCount++;
	return { ok: true, response: response, connected: true, fullySent: true, responseReceived: true };
}

function rill_binary_path() {
	/* Explicit paths are opt-in overrides. The only default identity is the
	 * package-owned generic Runtime path; old adapter and legacy executable
	 * names are intentionally not searched. */
	let configured = str_cfg('runtime.binary', '');
	if (configured != '') {
		if (substr(configured, 0, 1) != '/' || !file_executable(configured))
			return { ok: false, binary: configured, effective: null, source: 'explicit', reason: 'binary-invalid' };
		return { ok: true, binary: configured, effective: configured, source: 'explicit', reason: 'ok' };
	}
	if (file_executable('/usr/bin/rill-runtime'))
		return { ok: true, binary: '/usr/bin/rill-runtime', effective: '/usr/bin/rill-runtime', source: 'default', reason: 'ok' };
	return { ok: false, binary: '/usr/bin/rill-runtime', effective: null, source: 'default', reason: 'not-provisioned' };
}

function rill_send(payload, outcome_attempt, mark_sent_unknown) {
	if (!bool_cfg('runtime.enabled', true)) return { ok: false, state: 'disabled', connected: false, fullySent: false, responseReceived: false };
	let binary = rill_binary_path();
	if (!binary.ok) return { ok: false, state: binary.reason, connected: false, fullySent: false, responseReceived: false };
	let op = payload.op, request_id = payload.requestId, state = rill_state_generation();
	if (!state.ok) return { ok: false, state: 'runtime-state-invalid', reason: state.reason, connected: false, fullySent: false, responseReceived: false };
	let state_generation = state.generation;
	let request = {
		requestId: request_id, apiVersion: RILL_RUNTIME_API_VERSION,
		clientIdentity: { name: 'performance-manager', version: VERSION },
		partitionKey: 'performance-manager',
		featureSchemaHash: RILL_FEATURE_SCHEMA_HASH, modelGeneration: RILL_MODEL_GENERATION,
		stateGeneration: state_generation, payloadLimit: 262144
	};
	if (op == 'status') {
		request.request = { method: 'handshake' };
		let handshake = rill_runtime_call(request, binary.effective);
		if (!handshake.ok) return handshake;
		let body = handshake.response?.response ?? {};
		if (body.kind != 'handshake' || handshake.response.apiVersion != RILL_RUNTIME_API_VERSION)
			return { ok: true, response: { ok: false, error: { code: 'incompatibleRuntime', retryable: false } } };
		request.requestId = `${request_id}-health`; request.stateGeneration = handshake.response.stateGeneration ?? state_generation;
		request.request = { method: 'health' };
		let health = rill_runtime_call(request, binary.effective);
		if (!health.ok) return health;
		let health_body = health.response?.response ?? {};
		return { ok: true, response: { ok: health_body.kind == 'health' && health_body.healthy === true,
			capabilities: body.capabilities ?? [], modelHealth: { overall: health_body.healthy === true ? 'healthy' : 'failed_closed' },
			rillVersion: handshake.response.runtimeIdentity?.version ?? '', protocolVersion: RILL_RUNTIME_API_VERSION,
			requestId: request_id, runtimeIdentity: handshake.response.runtimeIdentity ?? null,
			error: health_body.kind == 'error' ? health_body.error : null } };
	}
	if (op == 'observe') {
		let actions = map(payload.availableActions ?? [], function(action, index) {
			/* Stable v2 product features; Runtime treats IDs and values as opaque. */
			return { id: action.id, features: smart_feature_vector(action, index, length(payload.availableActions), payload.context, payload.contextKey) };
		});
		request.capability = 'org.rill.preview.decide';
		request.request = { method: 'decide', context: { actions: actions, contextKey: payload.contextKey, goal: payload.goal, telemetry: payload.context } };
		let result = rill_runtime_call(request, binary.effective);
		if (!result.ok) return result;
		let body = result.response?.response ?? {}, output = body.output ?? {};
		if (body.kind != 'result' || output.accepted !== true)
			return { ok: true, response: { ok: false, error: body.error ?? { code: 'runtimeRejected', retryable: false } } };
		let selected = output.selectedActionId ?? '', score_rows = output.scores ?? [], ranking = [];
		let confidence = 0.5;
		for (let row in score_rows) {
			let score = smart_num(row.score, null);
			let row_id = row.actionId ?? row.id;
			if (score == null || !length(row_id ?? '')) continue;
			/* Runtime v3 names this opaque field actionId; keep the compact
			 * internal `id` alias for the Core response validator. */
			push(ranking, { id: row_id, actionId: row_id, score: score });
		}
		sort(ranking, function(a,b) { return a.score == b.score ? (`${a.actionId}` > `${b.actionId}` ? 1 : -1) : (a.score < b.score ? 1 : -1); });
		if (length(ranking) > 1) {
			let top = ranking[0].score, second = ranking[1].score;
			confidence = min(1, max(0, 0.5 + smart_abs(top - second) / (1 + smart_abs(top) + smart_abs(second))));
		}
		return { ok: true, response: { ok: true, requestId: request_id, decisionId: result.response.response?.decisionId ?? request_id,
			recommendation: { actionId: selected, confidence: confidence, advisory: true, scores: ranking, ranking: ranking },
			stateGeneration: result.response.stateGeneration ?? state_generation, runtimeVersion: result.response.runtimeIdentity?.version ?? '' } };
	}
	if (op == 'outcome') {
		request.capability = 'org.rill.preview.feedback';
		request.request = { method: 'feedback', decisionId: payload.decisionId, selectedActionId: payload.actionId,
			/* Runtime persists this as outcome_time_unix_ms; monotonic time is
			 * only for local expiry/deadline calculations. */
			reward: payload.reward, outcomeTimeMs: epoch_ms(), generation: payload.decisionGeneration ?? payload.modelGeneration };
		/* Preserve the durable sent-unknown journal before waiting for the reply. */
		if (outcome_attempt && (!mark_sent_unknown || !mark_sent_unknown(outcome_attempt)))
			return { ok: false, state: 'sent-unknown-journal-failed', connected: true, fullySent: true, responseReceived: false };
		let result = rill_runtime_call(request, binary.effective);
		if (!result.ok) return result;
		let body = result.response?.response ?? {};
		if (body.kind == 'result' && body.output?.accepted === true)
			return { ok: true, response: { ok: true, requestId: request_id, accepted: true } };
		return { ok: true, response: { ok: false, requestId: request_id, error: body.error ?? { code: 'runtimeRejected', retryable: false } } };
	}
	return { ok: false, state: 'unsupported-operation', connected: false, fullySent: false, responseReceived: false };
}

function rill_context_key_build(profile, capability_hash, topo_gen, path_id, route_identity, workload_class, integ_fingerprint, goal_id) {
	/* Canonical bounded ContextKey.  The same construction must be used by
	 * observe and by every outcome so Rill can partition its model per
	 * context.  Identity components are hashed to keep the key bounded.
	 * Goal is a first-class partition component (Blocker 2). */
	let route_class = route_identity == 'unresolved' ? 'unresolved' : fnv1a32(route_identity);
	let integ_class = fnv1a32(integ_fingerprint ?? '');
	let workload_class_h = stable_list_hash('w', workload_class ?? [ 'plain_forwarding' ]);
	let goal_class = safe_name(goal_id ?? 'balanced');
	return sprintf('ctx-v1:profile=%s;cap=%s;topo=%d;path=%s;route=%s;workload=%s;integ=%s;goal=%s',
		safe_name(profile ?? 'recommended'), capability_hash ?? 'unknown', topo_gen ?? 0,
		safe_name(path_id ?? 'path:lan-to-wan'), route_class, workload_class_h, integ_class, goal_class);
}

/* ucode resolves function names when the caller is defined, so protocol
 * validators must precede rill_status()/observe/outcome callers in the raw
 * shipped daemon.  The runtime harness intentionally loads this same order
 * without a semantic source transformation. */
function rill_validate_response_envelope(request, response) {
	if (type(response) != 'object') return { ok: false, error: 'response-not-object' };
	if (type(response.ok) != 'bool') return { ok: false, error: 'ok-not-boolean' };
	return { ok: true };
}

function rill_validate_status_response(request, response) {
	let envelope = rill_validate_response_envelope(request, response);
	if (!envelope.ok) return envelope;
	if (response.ok !== true) return { ok: false, error: response.error?.code ?? 'status-rejected' };
	if (type(response.capabilities) != 'array' || type(response.modelHealth) != 'object') return { ok: false, error: 'status-fields-invalid' };
	if (!length(response.rillVersion ?? '')) return { ok: false, error: 'status-version-missing' };
	// Keep the qualified package pin separate from tested IPC versions.
	if (response.rillVersion !== RILL_RESOLVED_VERSION &&
	    response.rillVersion !== '1.5.6' && response.rillVersion !== '1.9.0') return { ok: false, error: 'runtime-version-mismatch' };
	return { ok: true, rillVersion: response.rillVersion, rillVersionPinned: response.rillVersion === RILL_RESOLVED_VERSION };
}

function rill_validate_observe_response(request, response) {
	let envelope = rill_validate_response_envelope(request, response);
	if (!envelope.ok) return envelope;
	if (response.ok !== true) return { ok: false, error: response.error?.code ?? 'observe-rejected' };
	if (!match(response.decisionId ?? '', /^[A-Za-z0-9._:-]{1,128}$/)) return { ok: false, error: 'decision-id-invalid' };
	let rec = response.recommendation;
	if (type(rec) != 'object' || !length(rec.actionId ?? '') || rec.advisory !== true) return { ok: false, error: 'recommendation-invalid' };
	let ct = type(rec.confidence);
	if ((ct != 'int' && ct != 'double') || rec.confidence != rec.confidence || rec.confidence < 0 || rec.confidence > 1)
		return { ok: false, error: 'confidence-invalid' };
	if (rec.scores != null && type(rec.scores) != 'array') return { ok: false, error: 'scores-invalid' };
	let score_ids = {};
	for (let score in rec.scores ?? []) {
		if (type(score) != 'object' || !length(score.id ?? '') || smart_num(score.score, null) == null) return { ok: false, error: 'score-row-invalid' };
		if (score_ids[score.id]) return { ok: false, error: 'score-candidate-duplicate' };
		let known = false; for (let action in request.availableActions ?? []) if (action.id == score.id) { known = true; break; }
		if (!known) return { ok: false, error: 'score-action-unknown' };
		score_ids[score.id] = true;
	}
	let advertised = false;
	for (let action in request.availableActions ?? []) if (action.id == rec.actionId && (action.executionAuthority == 'none' || action.executionAuthority == 'safe-direct' || action.executionAuthority == 'benchmark')) { advertised = true; break; }
	if (!advertised) return { ok: false, error: 'recommendation-action-unknown' };
	return { ok: true };
}

function smart_runtime_selection_valid(advisory, candidates) {
	let candidate_ids = {}, selected = advisory?.actionId ?? '';
	for (let action in candidates ?? []) {
		let candidate_id = smart_candidate_identity(action);
		if (!length(candidate_id) || candidate_ids[candidate_id]) return { ok: false, reason: 'duplicate-candidate-id' };
		candidate_ids[candidate_id] = true;
	}
	if (!candidate_ids[selected]) return { ok: false, reason: 'rill-selected-candidate-missing' };
	let ranking_ids = {};
	for (let row in advisory?.ranking ?? []) {
		let row_id = row.actionId ?? row.id, score = smart_num(row.score, null);
		if (!length(row_id ?? '') || score == null) return { ok: false, reason: 'rill-score-invalid' };
		if (ranking_ids[row_id]) return { ok: false, reason: 'duplicate-ranking-candidate-id' };
		if (!candidate_ids[row_id]) return { ok: false, reason: 'rill-ranking-candidate-unknown' };
		ranking_ids[row_id] = true;
	}
	return { ok: true };
}

function rill_validate_outcome_response(request, response) {
	let envelope = rill_validate_response_envelope(request, response);
	if (!envelope.ok) return envelope;
	if (response.ok !== true) return { ok: false, error: response.error?.code ?? 'outcome-rejected' };
	if (response.accepted !== true) return { ok: false, error: 'outcome-not-accepted' };
	return { ok: true };
}

let rill_status_cache = null, rill_status_cache_ms = 0;
const RILL_STATUS_CACHE_MS = 15000;
function rill_status_uncached() {
	let enabled = bool_cfg('runtime.enabled', true);
	if (!enabled) return { enabled: false, mode: 'advisory', status: 'Runtime · Disabled', state: RILL_STATES.disabled, reason: 'disabled', compatibility: 'not-applicable', transport: 'unavailable', protocolVersion: RILL_RUNTIME_API_VERSION, binary: { configured: str_cfg('runtime.binary', ''), effective: null, source: 'n/a' } };
	/* External dependency check driven by the unique binary-resolution
	 * contract.  Explicit binary wins exclusively and must be absolute and
	 * present; an empty binary resolves the default install path; a missing
	 * runtime is reported not-provisioned, never assumed available. */
	let bin = rill_binary_path();
	let bmeta = { configured: str_cfg('runtime.binary', ''), effective: bin.effective, source: bin.source };
	if (!bin.ok) {
		if (bin.reason == 'binary-invalid')
			return { enabled: true, mode: 'advisory', status: 'Runtime · Binary invalid', state: RILL_STATES.binaryInvalid, reason: 'binary-invalid', compatibility: 'not-provisioned', transport: 'unavailable', protocolVersion: RILL_RUNTIME_API_VERSION, binary: bmeta };
		return { enabled: true, mode: 'advisory', status: 'Runtime · Not provisioned', state: RILL_STATES.notProvisioned, reason: 'external-runtime-not-provisioned', compatibility: 'not-provisioned', transport: 'unavailable', protocolVersion: RILL_RUNTIME_API_VERSION, binary: bmeta };
	}
	let requestId = sprintf('status-%d', monotonic_ms());
	let request = { requestId: requestId, op: 'status' };
	let r = rill_send(request);
	if (!r.ok) return { enabled: true, mode: 'advisory', status: 'Runtime · Unavailable', state: RILL_STATES.unavailable, reason: r.state ?? 'unavailable', compatibility: 'unknown', transport: r.state ?? 'unavailable', protocolVersion: RILL_RUNTIME_API_VERSION, binary: bmeta };
	let resp = r.response ?? {};
	let valid = rill_validate_status_response(request, resp);
	if (!valid.ok && valid.error == 'runtime-version-mismatch')
		return { enabled: true, mode: 'advisory', status: 'Runtime · Version mismatch', state: RILL_STATES.incompatible, reason: 'runtime-version-mismatch', compatibility: 'incompatible', transport: 'connected', requestedRuntimeVersion: RILL_RESOLVED_VERSION, advertisedRuntimeVersion: resp.rillVersion ?? null, protocolVersion: RILL_RUNTIME_API_VERSION, binary: bmeta, detail: r.response };
	if (!valid.ok)
		return { enabled: true, mode: 'advisory', status: 'Runtime · Error', state: RILL_STATES.unhealthy, reason: valid.error, compatibility: 'incompatible', transport: 'connected', protocolVersion: RILL_RUNTIME_API_VERSION, binary: bmeta, detail: r.response };
	/* Required capabilities: the adapter must declare every capability the
	 * integration depends on; a missing one is fail-closed. */
	let caps = resp.capabilities ?? [];
	for (let need in RILL_RUNTIME_CAPABILITIES)
		if (index(caps, need) < 0)
			return { enabled: true, mode: 'advisory', status: 'Runtime · Missing capabilities', state: RILL_STATES.incompatible, reason: 'missing-required-capability', compatibility: 'incompatible', transport: 'connected', missingCapability: need, protocolVersion: RILL_RUNTIME_API_VERSION, binary: bmeta, detail: r.response };
	/* Model health: advisory is only allowed when the adapter reports a
	 * healthy model; a degraded adapter is fail-closed unhealthy. */
	let health = resp.modelHealth ?? {};
	if (health.overall != 'healthy')
			return { enabled: true, mode: 'advisory', status: 'Runtime · Unhealthy', state: RILL_STATES.unhealthy, reason: 'model-unhealthy', compatibility: 'compatible', transport: 'connected', modelHealth: health, protocolVersion: RILL_RUNTIME_API_VERSION, binary: bmeta, detail: r.response };
	let learning = resp.state == 'learning';
	return { enabled: true, mode: 'advisory', authority: 'advisory-only', status: learning ? 'Runtime · Learning' : 'Runtime · Available', state: learning ? RILL_STATES.learning : RILL_STATES.available, reason: null, compatibility: 'compatible', transport: 'subprocess', rillVersion: resp.rillVersion, resolvedRillVersion: resp.rillVersion, protocolVersion: RILL_RUNTIME_API_VERSION, binary: bmeta, detail: r.response };
}

function rill_status(force_refresh) {
	let now=monotonic_ms();
	if (!force_refresh && rill_status_cache && now-rill_status_cache_ms<RILL_STATUS_CACHE_MS)
		return rill_status_cache;
	let result=rill_status_uncached();
	/* Cache failures too: a stalled Runtime must not make every status panel
	 * spawn another competing probe within the same bounded interval.  Start
	 * the TTL when the probe finishes so a slow probe is not immediately stale. */
	rill_status_cache=result; rill_status_cache_ms=monotonic_ms();
	return result;
}

function rill_integrations_payload() {
	/* Stable, bounded array projection of integration_state() for the Rill
	 * wire contract.  The current Rill Stable Observe.integrations is Vec<Value> (an
	 * array), never an object; a deterministic key order keeps the payload
	 * reproducible across observes. */
	let st = integration_state();
	let order = [ 'openclash', 'passwall', 'homeproxy', 'sqm', 'qosify', 'mwan3', 'pbr', 'wireguard', 'openvpn', 'docker' ];
	return map(order, function(k) { return { id: k, present: !!st[k] }; });
}

/* Unexecuted advisories are runtime cache only.  Flash is used only when an
 * exact decision is frozen into an already-durable transaction/session. */
let rill_bindings = {};
let rill_last_observe_ms = null;
let rill_advisory = null;

function rill_binding_valid(binding) {
	if (type(binding) != 'object' || binding.schemaVersion != RILL_BINDINGS_SCHEMA_VERSION) return false;
	if (!match(binding.decisionId ?? '', /^[A-Za-z0-9._:-]{1,128}$/) || !length(binding.actionId ?? '') || !length(binding.candidateId ?? '') || !length(binding.contextKey ?? '')) return false;
	if (!length(binding.goal ?? '') || binding.modelGeneration != RILL_MODEL_GENERATION || binding.bootId != boot_id()) return false;
	if (index([ 'conservative', 'assisted' ], binding.selectorMode ?? '') < 0) return false;
	if (type(binding.topologyGeneration) != 'int' || binding.topologyGeneration < 0) return false;
	if (binding.executionAuthority != 'none' && binding.executionAuthority != 'safe-direct' && binding.executionAuthority != 'benchmark') return false;
	if (binding.atMs == null || binding.atMs > monotonic_ms() || (monotonic_ms() - binding.atMs) > RILL_BINDINGS_TTL_MS) return false;
	return true;
}

function rill_bindings_prune() {
	let rows = [];
	for (let decision_id in keys(rill_bindings)) {
		let binding = rill_bindings[decision_id];
		if (!rill_binding_valid(binding)) delete rill_bindings[decision_id];
		else push(rows, { decisionId: decision_id, atMs: binding.atMs });
	}
	sort(rows, function(a, b) { return (a.atMs ?? 0) - (b.atMs ?? 0); });
	while (length(rows) > RILL_BINDINGS_MAX) {
		let oldest = rows[0];
		rows = slice(rows, 1);
		delete rill_bindings[oldest.decisionId];
	}
}

function rill_binding_register(payload, response) {
	let rec = response.recommendation;
	let advertised = null;
	for (let action in payload.availableActions ?? []) if (action.id == rec.actionId) { advertised = action; break; }
	if (!advertised) return null;
	let binding = {
		schemaVersion: RILL_BINDINGS_SCHEMA_VERSION,
		decisionId: response.decisionId, contextKey: payload.contextKey,
		actionId: rec.actionId, candidateId: rec.actionId, goal: payload.goal, modelGeneration: RILL_MODEL_GENERATION,
		topologyGeneration: payload.topologyGeneration, selectorMode: payload.selectorMode ?? 'conservative',
		businessActionId: advertised.actionId ?? rec.actionId,
		decisionGeneration: response.stateGeneration ?? 0, featureSchemaHash: RILL_FEATURE_SCHEMA_HASH,
		advisory: true, confidence: rec.confidence, executionAuthority: advertised.executionAuthority,
		bootId: boot_id(), atMs: monotonic_ms()
	};
	if (!rill_binding_valid(binding)) return null;
	rill_bindings[binding.decisionId] = binding;
	rill_bindings_prune();
	rill_runtime_counters.rillBindingHighWater = max(rill_runtime_counters.rillBindingHighWater, length(keys(rill_bindings)));
	return binding;
}

function rill_binding_peek(decision_id) {
	rill_bindings_prune();
	let binding = rill_bindings[decision_id];
	return rill_binding_valid(binding) ? binding : null;
}

function rill_binding_context_check(decision_id, candidate_id, current_context, expected_goal) {
	/* A decision is executable only while every identity used to build it is
	 * still current.  Keep this common guard at both Core execution entries:
	 * safe-direct apply and benchmark_start.  In particular, a benchmark must
	 * not create a session/lock for a throughput decision after the goal has
	 * changed to latency. */
	let binding = rill_binding_peek(decision_id);
	let mismatches = {
		binding: !binding,
		candidateId: !binding || binding.actionId != candidate_id,
		goal: !binding || binding.goal != (current_context?.goal ?? expected_goal) || binding.goal != expected_goal,
		contextKey: !binding || binding.contextKey != current_context?.contextKey,
		topologyGeneration: !binding || binding.topologyGeneration != current_context?.topologyGeneration,
		selectorMode: !binding || binding.selectorMode != current_context?.selectorMode
	};
	for (let key in keys(mismatches))
		if (mismatches[key]) return { ok: false, error: 'exact-decision-context-mismatch', decisionId: decision_id ?? null, mismatches: mismatches };
	return { ok: true, binding: binding };
}

rill_execution_path = function(decision_id) {
	return `${persist_dir()}/rill-executions/${safe_name(decision_id)}.json`;
};

function rill_terminal_sequence() {
	/* A durable sequence is comparable across reboots; monotonic_ms() is not. */
	let path = `${persist_dir()}/rill-executions/.terminal-sequence.json`;
	let current = json_read(path, 0);
	current = (type(current) == 'int' && current >= 0) ? current : 0;
	let next = current + 1;
	return json_write(path, next) ? next : null;
}

function rill_execution_active(row) {
	return row?.executionState == 'reserved' || row?.executionState == 'executing' ||
		row?.executionState == 'outcome-prepared' || row?.executionState == 'outcome-pending' ||
		row?.executionState == 'sent-unknown';
}

function rill_execution_enforce_retention() {
	let retired = [], total_retired = 0, protected_count = 0;
	for (let path in fs.glob(`${persist_dir()}/rill-executions/*.json`) ?? []) {
		let row = json_read(path, null), state = row?.executionState ?? '';
		if (!match(state, /^retired-/) || state == 'intervention-required') { protected_count++; continue; }
		let size = fs.stat(path)?.size ?? 0;
		push(retired, { path: path, size: size, at: row?.terminalSequence ?? 0 });
		total_retired++;
	}
	/* intervention-required and active states are never auto-deleted. Retired
	 * terminal rows are retained newest-first, then bounded by both count and
	 * bytes so failed/retried experiments cannot grow persistent storage forever. */
	sort(retired, function(a, b) { return (b.at ?? 0) - (a.at ?? 0); });
	let kept = 0, bytes = 0, retired_file_limit = max(0, RILL_EXECUTION_JOURNAL_MAX_FILES - protected_count);
	for (let row in retired) {
		if (kept < RETIRED_EXECUTION_RETENTION_MAX && kept < retired_file_limit && bytes + row.size <= RILL_EXECUTION_JOURNAL_MAX_BYTES) {
			kept++; bytes += row.size;
			continue;
		}
		fs.unlink(row.path);
	}
	return { retired: total_retired, retained: kept, bytes: bytes };
}

function rill_intervention_required() {
	for (let path in fs.glob(`${persist_dir()}/rill-executions/*.json`) ?? []) {
		let row = json_read(path, null);
		if (row?.executionState == 'intervention-required') return true;
	}
	return false;
}

function rill_binding_reserve(decision_id, action_id, authority, owner_type, owner_id) {
	rill_execution_enforce_retention();
	let binding = rill_binding_peek(decision_id);
	if (!binding || binding.actionId != action_id || binding.executionAuthority != authority) return null;
	if (owner_type != 'transaction' && owner_type != 'benchmark') return null;
	if (!length(owner_id ?? '') || json_read(rill_execution_path(decision_id), null)) return null;
	/* Bound persistent flash state without evicting live or pending evidence.
	 * Terminal no-feedback rows remain auditable but do not consume the active
	 * reservation bound. An unresolved mutation blocks further Rill actuation. */
	if (rill_intervention_required()) return null;
	let journals = fs.glob(`${persist_dir()}/rill-executions/*.json`) ?? [];
	let active_count = 0;
	for (let path in journals) if (rill_execution_active(json_read(path, null))) active_count++;
	if (active_count >= RILL_BINDINGS_MAX) return null;
	let frozen = {
		schemaVersion: binding.schemaVersion, decisionId: binding.decisionId, contextKey: binding.contextKey,
		actionId: binding.actionId, candidateId: binding.candidateId, businessActionId: binding.businessActionId ?? smart_business_action_id(binding.candidateId), goal: binding.goal, modelGeneration: binding.modelGeneration,
		topologyGeneration: binding.topologyGeneration, selectorMode: binding.selectorMode,
		advisory: true, confidence: binding.confidence, bootId: binding.bootId, atMs: binding.atMs,
		executionAuthority: authority, ownerType: owner_type, ownerId: owner_id
	};
	let journal = {
		schemaVersion: RILL_EXECUTION_SCHEMA_VERSION, decisionId: frozen.decisionId,
		actionId: frozen.actionId, candidateId: frozen.candidateId, businessActionId: frozen.businessActionId ?? smart_business_action_id(frozen.candidateId), contextKey: frozen.contextKey, goal: frozen.goal,
		modelGeneration: frozen.modelGeneration, frozenDecision: frozen,
		executionAuthority: authority, ownerType: owner_type, ownerId: owner_id,
		executionState: 'reserved', mutationStarted: false, transportState: 'not-sent',
		mayHaveReachedPeer: false, attemptCount: 0, createdBootId: boot_id(),
		createdMonotonicMs: monotonic_ms(), nextRetryMonotonicMs: null
	};
	if (!json_write(rill_execution_path(decision_id), journal)) return null;
	delete rill_bindings[decision_id];
	if (rill_advisory?.decisionId == decision_id) rill_advisory = null;
	rill_runtime_counters.rillDecisionReserved++;
	runtime_history('rill.binding.reserved', { decisionId: decision_id, actionId: action_id, ownerType: owner_type, ownerId: owner_id, executionAuthority: authority });
	return frozen;
}

rill_binding_release_reservation = function(binding, reason) {
	let path = rill_execution_path(binding?.decisionId), journal = json_read(path, null);
	if (!journal || journal.mutationStarted === true || journal.executionState != 'reserved') return false;
	if (journal.ownerId != binding?.ownerId || journal.ownerType != binding?.ownerType) return false;
	fs.unlink(path);
	let restored = journal.frozenDecision;
	if (rill_binding_valid(restored)) rill_bindings[restored.decisionId] = restored;
	runtime_history('rill.binding.reservation-released', { decisionId: binding.decisionId, ownerId: binding.ownerId, reason: reason ?? 'pre-mutation-owner-journal-failed' });
	return true;
};

function rill_execution_mark_mutation_started(binding) {
	let path = rill_execution_path(binding?.decisionId), journal = json_read(path, null);
	if (!journal || journal.ownerId != binding?.ownerId || journal.executionState != 'reserved') return false;
	journal.mutationStarted = true;
	journal.executionState = 'executing';
	journal.mutationBootId = boot_id();
	journal.mutationStartedMonotonicMs = monotonic_ms();
	return json_write(path, journal);
}

function rill_binding_consume(binding) {
	if (!binding?.decisionId) return;
	delete rill_bindings[binding.decisionId];
	if (rill_advisory?.decisionId == binding.decisionId) rill_advisory = null;
}

rill_execution_finalize_without_outcome = function(binding, terminal_state, reason, detail) {
	if (index(RILL_EXECUTION_TERMINAL_STATES, terminal_state) < 0) return false;
	let path = rill_execution_path(binding?.decisionId), journal = json_read(path, null);
	if (!journal || journal.ownerId != binding?.ownerId || journal.ownerType != binding?.ownerType || journal.mutationStarted !== true)
		return false;
	if (journal.executionState == terminal_state) return true;
	/* Recovery can roll back a transaction and then reach its benchmark session
	 * through a second path.  Never let that later duplicate replace verified
	 * retirement with intervention, or downgrade an uncertain outcome transport
	 * state.  outcome-prepared is still local-only and may fail before send. */
	if (index(RILL_EXECUTION_TERMINAL_STATES, journal.executionState) >= 0 ||
		journal.executionState == 'outcome-pending' || journal.executionState == 'sent-unknown') {
		runtime_history('rill.execution.terminal-transition-ignored', {
			decisionId: binding.decisionId, currentState: journal.executionState,
			requestedState: terminal_state, reason: reason ?? 'duplicate-terminal-finalize'
		});
		return false;
	}
	journal.executionState = terminal_state;
	journal.terminalReason = reason ?? 'post-mutation-failure';
	journal.terminalDetail = detail ?? null;
	journal.terminalMonotonicMs = monotonic_ms();
	journal.terminalSequence = rill_terminal_sequence();
	if (journal.terminalSequence == null) return false;
	journal.transportState = 'not-sent';
	journal.mayHaveReachedPeer = false;
	if (!json_write(path, journal)) return false;
	rill_execution_enforce_retention();
	rill_binding_consume(binding);
	runtime_history('rill.execution.terminal', { decisionId: binding.decisionId, ownerId: binding.ownerId, state: terminal_state, reason: journal.terminalReason });
	return true;
};

rill_finalize_transaction_failure = function(tx, reason) {
	if (!tx?.rillDecision) return false;
	let journal = json_read(rill_execution_path(tx.rillDecision.decisionId), null);
	if (!journal) return false;
	let restored = tx.state == 'rolled_back' && tx.verification?.rollbackReadBack == 'pass';
	if (journal.executionState == 'intervention-required') {
		/* A failed first restoration can later be completed explicitly by the
		 * operator.  Reconcile that intervention only from durable exact
		 * read-back proof and only while no Runtime request may have reached
		 * the peer.  Unknown outcome transport remains intervention-required. */
		if (!restored || journal.transportState != 'not-sent' || journal.mayHaveReachedPeer === true)
			return false;
		journal.executionState='retired-restored-after-failure';
		journal.reconciledFrom='intervention-required';
		journal.reconciledReason=reason ?? 'verified-transaction-rollback';
		journal.reconciledMonotonicMs=monotonic_ms();
		journal.reconciledTransactionId=tx.transactionId ?? null;
		journal.terminalDetail={...(journal.terminalDetail ?? {}),rollback:'exact',reconciled:true};
		journal.terminalSequence=rill_terminal_sequence();
		if (journal.terminalSequence == null || !json_write(rill_execution_path(tx.rillDecision.decisionId),journal)) return false;
		runtime_history('rill.execution.intervention-reconciled',{decisionId:tx.rillDecision.decisionId,
			transactionId:tx.transactionId ?? null,reason:journal.reconciledReason});
		return true;
	}
	if (journal.executionState != 'executing') return false;
	return rill_execution_finalize_without_outcome(tx.rillDecision,
		restored ? 'retired-restored-after-failure' : 'intervention-required', reason,
		{ rollback: restored ? 'exact' : 'failed' });
};

function rill_binding_retire(binding, reason) {
	rill_binding_consume(binding);
	runtime_history('rill.binding.retired', { decisionId: binding?.decisionId ?? null, actionId: binding?.actionId ?? null, reason: reason });
}

function rill_invalidate_runtime_decisions(reason) {
	rill_bindings = {};
	rill_advisory = null;
	runtime_history('rill.runtime-decisions-invalidated', { reason: reason ?? 'context-drift' });
}

function rill_advisory_update(resp, payload) {
	/* Remember the latest recommendation for UI display.  Fed ONLY from a
	 * successful observe — status responses carry no recommendation, so the
	 * advisory can never be confused with "runtime available".  The stored
	 * drift-context (topology generation / route identity / integration
	 * fingerprint / goal) lets rill_advisory_get() invalidate it if the world
	 * changed under it, and expiresMonotonicMs bounds its lifetime. */
	let rec = resp.recommendation;
	let advertised = null;
	for (let action in payload.availableActions ?? []) if (action.id == rec.actionId || (action.id == 'pm.noop' && rec.actionId == 'pm.noop')) { advertised = action; break; }
	if (!advertised) return null;
	let now = monotonic_ms();
	rill_advisory = {
		decisionId: resp.decisionId, actionId: rec.actionId, candidateId: rec.actionId,
		confidence: rec.confidence, advisory: true, authority: 'advisory-only',
		executionAuthority: advertised.executionAuthority, kind: advertised.executionAuthority == 'benchmark' ? 'benchmark' : (advertised.executionAuthority == 'none' ? 'noop' : 'safe-direct'),
		applyTarget: advertised.applyTarget ?? null, evaluationPaths: advertised.evaluationPaths ?? [],
		businessActionId: advertised.actionId ?? rec.actionId, actionFamily: advertised.actionFamily ?? smart_action_family(advertised.actionId ?? rec.actionId),
		ranking: rec.ranking ?? rec.scores ?? [], scores: rec.scores ?? rec.ranking ?? [],
		contextKey: payload.contextKey, goal: payload.goal, selectorMode: payload.selectorMode ?? 'conservative',
		topologyGeneration: payload.topologyGeneration, pathScope: payload.pathScope ?? null,
		routeIdentity: payload.routeIdentity,
		integrationFingerprint: payload.integrationFingerprint,
		createdMonotonicMs: now, expiresMonotonicMs: now + RILL_ADVISORY_TTL_MS
	};
	return rill_advisory;
}

function rill_outcome_attempt_path(binding) {
	return rill_execution_path(binding.decisionId);
}

function rill_outcome_fingerprint(binding, session_id, reward) {
	return sprintf('%.J', { decisionId: binding.decisionId, actionId: binding.actionId, contextKey: binding.contextKey,
		goal: binding.goal, modelGeneration: binding.modelGeneration, sessionId: session_id, reward: reward, validated: true });
}

function rill_outcome_attempt(binding, measurement, session_id, reward) {
	let path = rill_outcome_attempt_path(binding), fingerprint = rill_outcome_fingerprint(binding, session_id, reward);
	let existing = json_read(path, null);
	if (!existing || existing.fingerprint != fingerprint || existing.ownerId != binding?.ownerId)
		return { ok: false, state: 'outcome-attempt-mismatch', path: path };
	let attempt = existing;
	if (attempt.executionState != 'outcome-pending' && attempt.executionState != 'sent-unknown')
		return { ok: false, state: 'outcome-not-pending', path: path };
	return { ok: true, attempt: attempt, path: path, fingerprint: fingerprint };
}

rill_prepare_outcome = function(binding, measurement, reward, session_id, expected_owner_state) {
	if (measurement != 'controlled_ab' || smart_num(reward, null) == null)
		return { ok: false, state: 'unvalidated-outcome-rejected' };
	let path = rill_execution_path(binding?.decisionId), journal = json_read(path, null);
	if (!journal || journal.ownerId != binding?.ownerId || journal.ownerType != binding?.ownerType || journal.mutationStarted !== true)
		return { ok: false, state: 'rill-execution-journal-owner-mismatch' };
	let fingerprint = rill_outcome_fingerprint(binding, session_id, reward);
	if (journal.fingerprint && journal.fingerprint != fingerprint) return { ok: false, state: 'outcome-attempt-mismatch' };
	if (expected_owner_state != 'committed' && expected_owner_state != 'rolled_back' && expected_owner_state != 'completed')
		return { ok: false, state: 'outcome-terminal-state-invalid' };
	journal.executionState = 'outcome-prepared';
	journal.measurementClass = measurement; journal.sessionId = session_id; journal.reward = reward;
	journal.validated = true; journal.fingerprint = fingerprint; journal.binding = binding;
	journal.expectedOwnerState = expected_owner_state;
	journal.transportState = 'not-sent';
	journal.mayHaveReachedPeer = journal.mayHaveReachedPeer === true;
	journal.nextRetryMonotonicMs = null;
	journal.outcomePreparedBootId = boot_id();
	if (!json_write(path, journal)) return { ok: false, state: 'outcome-intent-journal-failed' };
	return { ok: true, attempt: journal, path: path, fingerprint: fingerprint };
};

function rill_terminal_proof_build(journal, owner) {
	if (!owner || owner.state != journal.expectedOwnerState) return null;
	let result = owner.result ?? null, verification = owner.verification ?? null;
	if (journal.ownerType == 'benchmark' && (owner.state != 'completed' || result?.validated !== true || result?.rolledBack !== true)) return null;
	if (journal.ownerType == 'transaction' && owner.state == 'rolled_back' && verification?.rollbackReadBack != 'pass') return null;
	let proof = {
		ownerType: journal.ownerType, ownerId: journal.ownerId, ownerTerminalState: owner.state,
		terminalResultDigest: fnv1a32(sprintf('%J', result)), decisionId: journal.decisionId,
		actionId: journal.actionId, candidateId: journal.candidateId, contextKey: journal.contextKey, goal: journal.goal,
		modelGeneration: journal.modelGeneration, measurementClass: journal.measurementClass,
		reward: journal.reward, validated: journal.validated === true,
		rollbackCommitProof: { verification: verification, result: result },
		bootIdentity: owner.bootId ?? owner.createdBootId ?? journal.createdBootId
	};
	if (!proof.bootIdentity || proof.validated !== true || proof.reward == null) return null;
	return proof;
}

function rill_terminal_proof_valid(journal, proof) {
	if (!proof || type(proof) != 'object') return false;
	if (proof.ownerType != journal.ownerType || proof.ownerId != journal.ownerId ||
		proof.ownerTerminalState != journal.expectedOwnerState || proof.decisionId != journal.decisionId ||
		proof.actionId != journal.actionId || proof.candidateId != journal.candidateId || proof.contextKey != journal.contextKey ||
		proof.goal != journal.goal || proof.modelGeneration != journal.modelGeneration ||
		proof.measurementClass != journal.measurementClass || proof.validated !== true ||
		proof.terminalResultDigest != fnv1a32(sprintf('%J', proof.rollbackCommitProof?.result ?? null))) return false;
	return length(proof.bootIdentity ?? '') && proof.reward == journal.reward;
}

rill_arm_outcome = function(binding) {
	let path=rill_execution_path(binding?.decisionId), journal=json_read(path,null);
	if (!journal || journal.ownerId != binding?.ownerId || journal.ownerType != binding?.ownerType || journal.executionState != 'outcome-prepared')
		return {ok:false,state:'outcome-prepared-owner-mismatch'};
	/* The owner journal is in /tmp and may disappear on router reboot.  The
	 * first arm writes a complete persistent proof while the terminal owner is
	 * still available. Recovery uses that proof exclusively. */
	if (!rill_terminal_proof_valid(journal, journal.terminalProof)) {
		let owner = journal.ownerType == 'transaction' ? json_read(tx_path(journal.ownerId),null) : json_read(benchmark_path(journal.ownerId),null);
		let proof = rill_terminal_proof_build(journal, owner);
		if (!proof) return {ok:false,state:'outcome-terminal-proof-missing',expected:journal.expectedOwnerState,actual:owner?.state ?? null};
		journal.terminalProof = proof;
		if (!json_write(path, journal)) return {ok:false,state:'outcome-terminal-proof-write-failed'};
	}
	journal.executionState='outcome-pending'; journal.transportState='pending';
	journal.nextRetryMonotonicMs=monotonic_ms(); journal.outcomeArmedBootId=boot_id();
	if (!json_write(path,journal)) return {ok:false,state:'outcome-arm-journal-failed'};
	if (rill_outcome_schedule_hook) rill_outcome_schedule_hook();
	return {ok:true,attempt:journal,path:path};
};

function rill_outcome_mark_sent_unknown(attempt) {
	let row = attempt?.attempt ?? attempt, path = attempt?.path ?? rill_execution_path(row?.decisionId);
	if (!row || !row.fingerprint || !path) return false;
	row.executionState = 'sent-unknown'; row.transportState = 'request-fully-sent';
	row.mayHaveReachedPeer = true; row.lastSentBootId = boot_id(); row.lastSentMonotonicMs = monotonic_ms();
	if (!json_write(path, row)) return false;
	rill_runtime_counters.rillOutcomeSentUnknown++;
	return true;
}

function rill_outcome_retry_mark(attempt, state, response_loss) {
	attempt.attempt.attemptCount = (attempt.attempt.attemptCount ?? 0) + 1;
	attempt.attempt.lastTransportState = state;
	if (response_loss) { attempt.attempt.mayHaveReachedPeer = true; attempt.attempt.executionState = 'sent-unknown'; }
	else attempt.attempt.executionState = 'outcome-pending';
	let shift = min(6, attempt.attempt.attemptCount);
	attempt.attempt.nextRetryMonotonicMs = monotonic_ms() + min(300000, 5000 * (1 << shift));
	return json_write(attempt.path, attempt.attempt);
}

function rill_retry_pending_outcomes() {
	let retried = 0, retired = 0;
	for (let path in fs.glob(`${persist_dir()}/rill-executions/*.json`) ?? []) {
		let attempt = json_read(path, null);
		if (!attempt) { fs.unlink(path); retired++; continue; }
		if (attempt.executionState == 'reserved' || attempt.executionState == 'executing') {
			if (attempt.createdBootId != boot_id()) { attempt.executionState = 'retired-abandoned'; attempt.retiredReason = 'boot-recovery-no-auto-actuation'; json_write(path, attempt); retired++; }
			continue;
		}
		if (attempt.executionState != 'outcome-pending' && attempt.executionState != 'sent-unknown') continue;
		if ((attempt.nextRetryMonotonicMs ?? 0) > monotonic_ms()) continue;
		rill_report_outcome(attempt.binding, attempt.measurementClass, attempt.reward, attempt.sessionId, { retry: true });
		retried++;
	}
	return { retried: retried, retired: retired };
}

rill_report_outcome = function(binding, measurement, reward, session_id, ctx) {
	ctx = ctx ?? {};
	if (measurement != 'controlled_ab' || smart_num(reward, null) == null) {
		runtime_history('rill.outcome.skipped', { actionId: binding?.actionId ?? null, reason: 'unvalidated-outcome-skipped', measurementClass: measurement ?? null });
		return { ok: false, state: 'unvalidated-outcome-skipped' };
	}
	if (type(binding) != 'object' || !match(binding.decisionId ?? '', /^[A-Za-z0-9._:-]{1,128}$/)) {
		runtime_history('rill.outcome.skipped', { actionId: binding?.actionId ?? null, reason: 'no-exact-frozen-decision' });
		return { ok: false, state: 'no-exact-frozen-decision' };
	}
	let attempt = rill_outcome_attempt(binding, measurement, session_id, reward);
	if (!attempt.ok) return attempt;
	let payload = {
		protocolVersion: RILL_RUNTIME_API_VERSION,
		requestId: sprintf('outcome-%d', monotonic_ms()), op: 'outcome', validated: true,
		decisionId: binding.decisionId, contextKey: binding.contextKey, actionId: binding.actionId,
		sessionId: session_id, goal: binding.goal, modelGeneration: binding.modelGeneration,
		decisionGeneration: binding.decisionGeneration, reward: reward
	};
	rill_runtime_counters.rillOutcomeAttempts++;
	let r = rill_send(payload, attempt, rill_outcome_mark_sent_unknown);
	if (!r.ok) {
		if (!rill_outcome_retry_mark(attempt, r.state, r.fullySent === true))
			return { ok: false, state: 'outcome-retry-journal-failed' };
		rill_runtime_counters.rillOutcomeRetryableFailures++;
		runtime_history('rill.outcome.retryable', { actionId: binding.actionId, decisionId: binding.decisionId, measurementClass: measurement, state: r.state });
		return r;
	}
	let envelope = rill_validate_response_envelope(payload, r.response);
	if (!envelope.ok) {
		if (!rill_outcome_retry_mark(attempt, envelope.error, true))
			return { ok: false, state: 'outcome-retry-journal-failed' };
		rill_runtime_counters.rillOutcomeRetryableFailures++;
		runtime_history('rill.outcome.retryable', { actionId: binding.actionId, decisionId: binding.decisionId, measurementClass: measurement, state: envelope.error });
		return { ok: false, state: envelope.error, response: r.response };
	}
	let validated = rill_validate_outcome_response(payload, r.response);
	if (validated.ok) {
		fs.unlink(attempt.path);
		rill_binding_consume(binding);
		rill_runtime_counters.rillOutcomeAccepted++;
		runtime_history('rill.outcome.accepted', { actionId: binding.actionId, decisionId: binding.decisionId, goal: binding.goal, reward: reward, accepted: true, measurementQuality: measurement, measurementClass: measurement });
		return { ok: true, accepted: true, decisionId: binding.decisionId, response: r.response };
	}
	let code = r.response?.error?.code ?? validated.error;
	if (code == 'duplicateFeedback' && attempt.attempt.mayHaveReachedPeer === true && attempt.attempt.fingerprint == rill_outcome_fingerprint(binding, session_id, reward) && attempt.attempt.ownerId == binding.ownerId) {
		fs.unlink(attempt.path);
		rill_binding_consume(binding);
		rill_runtime_counters.rillOutcomeReconciled++;
		runtime_history('rill.outcome.reconciled', { actionId: binding.actionId, decisionId: binding.decisionId, goal: binding.goal, reward: reward, measurementQuality: measurement, measurementClass: measurement, reason: 'same-attempt-already-applied' });
		return { ok: true, accepted: true, reconciled: true, decisionId: binding.decisionId, response: r.response };
	}
	if (r.response?.error?.retryable === true) {
		if (!rill_outcome_retry_mark(attempt, code, false))
			return { ok: false, state: 'outcome-retry-journal-failed' };
		rill_runtime_counters.rillOutcomeRetryableFailures++;
		runtime_history('rill.outcome.retryable', { actionId: binding.actionId, decisionId: binding.decisionId, measurementClass: measurement, state: code });
		return { ok: false, state: code, retryable: true, response: r.response };
	}
	fs.unlink(attempt.path);
	rill_binding_retire(binding, code);
	rill_runtime_counters.rillOutcomeTerminalFailures++;
	return { ok: false, state: code, retryable: false, response: r.response };
};

/* ===== 08 动作目录 / 兼容性 / 遥测快照 / Provider 计划 (3998–4727) ===== */
function push_unique(dst, value) {
	if (index(dst, value) < 0) push(dst, value);
}

function merge_profile_alternatives(dst, src) {
	if (type(src) != 'object') return;
	for (let name in keys(src)) {
		if (type(src[name]) != 'array') continue;
		if (type(dst[name]) != 'array') dst[name] = [];
		for (let alt in src[name]) push_unique(dst[name], alt);
	}
}

function merge_profile(id, seen) {
	if (seen[id]) return { ok: false, error: `profile-cycle:${id}` };
	seen[id] = true;
	let p = json_read(`${PROFILE_DIR}/${safe_name(id)}.json`, null);
	if (!p) return { ok: false, error: `profile-not-found:${id}` };
	let out = {
		id: id, chain: [], requiredPackages: [], recommendedPackages: [], conditionalPackages: [],
		packageAlternatives: {}, expectedCommands: [], expectedCapabilities: [], targets: []
	};
	for (let parent in p.extends ?? []) {
		let m = merge_profile(parent, seen);
		if (!m.ok) return m;
		for (let x in m.profile.chain) push_unique(out.chain, x);
		for (let x in m.profile.requiredPackages) push_unique(out.requiredPackages, x);
		for (let x in m.profile.recommendedPackages) push_unique(out.recommendedPackages, x);
		merge_profile_alternatives(out.packageAlternatives, m.profile.packageAlternatives);
		for (let x in m.profile.expectedCommands) push_unique(out.expectedCommands, x);
		for (let x in m.profile.expectedCapabilities) push_unique(out.expectedCapabilities, x);
		for (let x in m.profile.targets) push_unique(out.targets, x);
		for (let x in m.profile.conditionalPackages) push(out.conditionalPackages, x);
	}
	push_unique(out.chain, id);
	for (let x in p.requiredPackages ?? []) push_unique(out.requiredPackages, x);
	for (let x in p.recommendedPackages ?? []) push_unique(out.recommendedPackages, x);
	merge_profile_alternatives(out.packageAlternatives, p.packageAlternatives);
	for (let x in p.expectedCommands ?? []) push_unique(out.expectedCommands, x);
	for (let x in p.expectedCapabilities ?? []) push_unique(out.expectedCapabilities, x);
	for (let x in p.targets ?? []) push_unique(out.targets, x);
	for (let x in p.conditionalPackages ?? []) push(out.conditionalPackages, x);
	seen[id] = false;
	return { ok: true, profile: out };
}

function command_exists(name) {
	if (!match(name, /^[A-Za-z0-9_.+-]+$/)) return false;
	for (let dir in [ '/usr/sbin', '/usr/bin', '/sbin', '/bin' ])
		if (fs.access(`${dir}/${name}`, 'x')) return true;
	return false;
}

function ip_json_support() {
	/* Route evidence needs an ip binary that can emit JSON (`-j`).  The
	 * ip-tiny and ip-full variants both support it on supported releases, but
	 * they conflict on /sbin/ip, so neither may be a hard package dependency;
	 * a busybox `ip` lacks `-j` entirely.  Probe the capability instead of
	 * trusting the binary's existence, and fail closed: a partially parsed
	 * route table is not evidence, so there is no text-parsing fallback. */
	if (!command_exists('ip'))
		return { ok: false, reason: 'iproute2-missing' };
	let probe = run([ 'ip', '-j', '-4', 'route', 'show' ]);
	if (probe.rc != 0)
		return { ok: false, reason: 'ip-json-unsupported' };
	try {
		if (type(json(probe.out)) != 'array')
			return { ok: false, reason: 'ip-json-unsupported' };
	}
	catch (e) {
		return { ok: false, reason: 'ip-json-unsupported' };
	}
	return { ok: true };
}

function route_context(wan) {
	let fallback = wan ? sprintf('%s:%s:%s', wan.interface, wan.proto ?? 'unknown', wan.device ?? wan.l3_device ?? 'unknown') : 'unresolved';
	let identity = fallback == 'unresolved' ? 'unresolved' : `netifd:${fnv1a32(fallback)}`;
	let cap = ip_json_support();
	if (!cap.ok)
		return { identity: identity, provider: 'netifd-fallback', resolved: false, capability: cap.reason, evidence: { fallback: fallback, ipCapability: cap.reason } };
	let v4 = run([ 'ip', '-j', '-4', 'route', 'show', 'table', 'all', 'default' ]);
	let v6 = run([ 'ip', '-j', '-6', 'route', 'show', 'table', 'all', 'default' ]);
	let rules4 = run([ 'ip', '-j', '-4', 'rule', 'show' ]), rules6 = run([ 'ip', '-j', '-6', 'rule', 'show' ]);
	let v4rows=json_rows(v4.out), v6rows=json_rows(v6.out), r4rows=json_rows(rules4.out), r6rows=json_rows(rules6.out);
	let devices=[];
	if (wan) for (let d in [ wan.device, wan.l3_device ]) if (d && index(devices,d)<0) push(devices,d);
	let selected4 = wan ? filter(v4rows,function(r){return route_row_matches_devices(r,devices);}) : v4rows;
	let selected6 = wan ? filter(v6rows,function(r){return route_row_matches_devices(r,devices);}) : v6rows;
	let resolved = length(selected4) > 0 || length(selected6) > 0;
	if (!resolved)
		return { identity: fallback == 'unresolved' ? 'unresolved' : `netifd:${fnv1a32(fallback)}`, provider: 'netifd-fallback', resolved: false, evidence: { fallback:fallback, expectedDevices:devices, ipErrors:[v4.rc,v6.rc,rules4.rc,rules6.rc] } };
	let c4=canonical_rows(selected4), c6=canonical_rows(selected6), cr4=canonical_rows(r4rows), cr6=canonical_rows(r6rows);
	/* Hash only the live forwarding/policy evidence.  The logical WAN name and
	 * expectedDevices are DISCOVERY metadata: during Core restart netifd's
	 * asynchronous interface cache is briefly empty, so the same default route
	 * is first observed as global/unfiltered and then associated with "wan".
	 * Including those labels produced a spurious routeIdentity drift and could
	 * roll back a healthy committed Verified Plan during the first monitor
	 * tick.  Different WANs still have distinct route/nexthop/rule rows. */
	let raw=sprintf('v4=%s\nv6=%s\nrules4=%s\nrules6=%s',join('|',c4),join('|',c6),join('|',cr4),join('|',cr6));
	return {
		identity:`route-v4:${fnv1a32(raw)}`, provider:'ip-full+rtnl-events', resolved:true,
		evidence:{ expectedDevices:devices, ipv4Default:selected4, ipv6Default:selected6, ipv4Rules:r4rows, ipv6Rules:r6rows }
	};
}

function topology() {
	let now = monotonic_ms();
	if (topology_cache != null && (now - topology_cache_ms) < TOPOLOGY_MIN_INTERVAL_MS)
		return topology_cache;
	let dump=interface_dump(), interfaces=[], lan=null;
	for (let i in dump.interface ?? []) {
		let name=i.interface, l3=i.l3_device ?? i.device ?? null;
		push(interfaces,{name:name,l3Device:l3,up:i.up ?? false,proto:i.proto ?? null,device:i.device ?? null});
		if (name == 'lan') lan=i;
	}
	/* WAN candidates come from runtime route/rule evidence first; the old
	 * name-based wan/wan-N discovery is only a fallback on images with no ip
	 * route evidence, so custom-named WANs are never dropped for failing a
	 * name pattern.  An explicit `wan` interface still wins as primary. */
	let wans = wan_candidates_evidence();
	if (!length(wans)) {
		for (let i in dump.interface ?? [])
			if (i.interface == 'wan' || match(i.interface ?? '', /^wan[0-9]+$/)) push(wans, i);
	}
	sort(wans,function(a,b){ if (a.interface == 'wan') return -1; if (b.interface == 'wan') return 1; return `${a.interface}` > `${b.interface}` ? 1 : -1; });
	let devices=netdevs(), paths=[];
	for (let wi=0; wi<length(wans); wi++) {
		let wan=wans[wi], path_targets=[], underlay=underlay_chain(wan);
		let wan_target=underlay?.target?.stableId ?? null;
		if (!wan_target) for (let r in target_refs()) if (r.logicalRole == 'wan-underlay' && (r.selector?.interface == wan.interface || wi == 0)) { wan_target=r.stableId; break; }
		if (wan_target) push(path_targets,wan_target);
		let route=route_context(wan), specific=`path:lan-to-${safe_name(wan.interface ?? `wan${wi}`)}`;
		let entry={id:specific,workloadClass:derive_workload({id:specific,proto:wan?.proto ?? null,underlayChain:underlay?.chain ?? []}),lanInterface:lan?.interface ?? 'lan',wanInterface:wan?.interface ?? `wan${wi}`,routeIdentity:route.identity,routeProvider:route.provider,routeResolved:route.resolved,routeCapability:route.capability ?? null,routeEvidence:route.evidence,targetRefs:path_targets,underlayChain:underlay?.chain ?? []};
		if (wi == 0) {
			let primary={}; for (let k in keys(entry)) primary[k]=entry[k]; primary.id='path:lan-to-wan'; push(paths,primary);
			if (specific != 'path:lan-to-wan') push(paths,entry);
		} else push(paths,entry);
	}
	if (!length(paths)) {
		let route=route_context(null);
		push(paths,{id:'path:lan-to-wan',workloadClass:['plain_forwarding'],lanInterface:lan?.interface ?? 'lan',wanInterface:'wan',routeIdentity:route.identity,routeProvider:route.provider,routeResolved:route.resolved,routeCapability:route.capability ?? null,routeEvidence:route.evidence,targetRefs:[],underlayChain:[]});
	}
	let primary=paths[0], local_targets=primary?.targetRefs ?? [];
	/* The local-endpoint path has no LAN interface.  Emit the empty string so
	 * the runtime output conforms to the formal topology schema which declares
	 * lanInterface as a string (never null). */
	push(paths,{id:'path:local-endpoint',workloadClass:derive_workload({id:'path:local-endpoint'}),lanInterface:'',wanInterface:primary?.wanInterface ?? 'wan',routeIdentity:primary?.routeIdentity ?? 'unresolved',routeProvider:primary?.routeProvider ?? 'unresolved',routeResolved:primary?.routeResolved ?? false,routeCapability:primary?.routeCapability ?? null,routeEvidence:primary?.routeEvidence ?? {},targetRefs:local_targets,underlayChain:[]});
	topology_cache = {schemaVersion:2,topologyGeneration:topology_generation,interfaces:interfaces,devices:devices,wanCandidates:map(wans,function(w){return w.interface;}),paths:paths};
	topology_cache_ms = now;
	return topology_cache;
}

/* A canonicalised ruleset costs ~250 ms (nft -j plus per-item canonical
 * serialisation of ~235 KB) and hashing it in ucode costs another ~400 ms.  One
 * LuCI page load used to pay both three or four times over: rill_observe, the
 * advisory drift check and the selector context each rebuilt the same
 * fingerprint.  Reuse the snapshot inside a short window instead, and let the
 * structural hash ride along so no caller re-hashes the text.  `fresh` bypasses
 * the window for callers that freeze a snapshot as benchmark evidence; ubus
 * interface/network/firewall events and refresh() drop the cache, so drift
 * arrives through the event that caused it rather than through a poll. */
let nft_snapshot_cache = null, nft_snapshot_cache_ms = 0;
const NFT_SNAPSHOT_TTL_MS = 10000;

/* Content-keyed memo for the structural digest.  Hashing the canonical text
 * costs ~390 ms per 235 KB because ucode has no native digest module and the
 * per-byte loop is interpreted.  Invalidation is driven by interface/rtnl
 * events, which fire far more often than nft actually changes, so the same
 * canonical text is re-hashed over and over.  Comparing the text first is a
 * memcmp, so an unchanged ruleset keeps its digest for free; only a real
 * structural change pays the hashing cost.  This memo is deliberately NOT
 * cleared by nft_snapshot_invalidate() — it is keyed by content, not by time. */
let nft_digest_text = null, nft_digest_hash = null;

function nft_digest(canonical) {
	if (nft_digest_text != null && canonical == nft_digest_text) return nft_digest_hash;
	nft_digest_hash = fnv1a32(canonical);
	nft_digest_text = canonical;
	return nft_digest_hash;
}

function nft_snapshot_invalidate() {
	nft_snapshot_cache = null;
	nft_snapshot_cache_ms = 0;
}

function nft_snapshot(fresh) {
	/* Canonical structural snapshot of the live nft ruleset.  Volatile fields
	 * (handle/packets/bytes) are dropped so the snapshot reflects topology,
	 * not transient traffic.  Returns { items, parsed, canonical, hash } or
	 * null. */
	if (!command_exists('nft')) return null;
	let now = monotonic_ms();
	if (fresh !== true && nft_snapshot_cache && (now - nft_snapshot_cache_ms) < NFT_SNAPSHOT_TTL_MS)
		return nft_snapshot_cache;
	let r = run([ 'nft', '-j', 'list', 'ruleset' ]);
	if (r.rc != 0) return null;
	let root = null;
	try { root = json(r.out); } catch (e) { return null; }
	let items = root?.nftables ?? [];
	if (!length(items)) return null;
	let parsed = [], parts = [];
	for (let it in items) {
		let kind = length(keys(it)) ? keys(it)[0] : null;
		if (kind == 'metainfo') continue;
		push(parsed, it);
		push(parts, nft_canon(it));
	}
	if (!length(parts)) return null;
	sort(parts);
	let canonical = join('\n', parts);
	nft_snapshot_cache = { items: parts, parsed: parsed, canonical: canonical, hash: nft_digest(canonical) };
	nft_snapshot_cache_ms = now;
	return nft_snapshot_cache;
}

function nft_ruleset_fingerprint() {
	/* Canonical live nft ruleset identity, no flow masking (Blocker B).
	 * Returns the structural hash of the FULL ruleset or null when nft is
	 * unavailable. */
	let snap = nft_snapshot();
	if (snap == null) return null;
	return sprintf('nft-v2:%s', snap.hash);
}

function dns_health() {
	if (!command_exists('nslookup')) return null;
	let host = cfg('main.health_dns_name', 'openwrt.org');
	if (!match(host, /^[A-Za-z0-9.-]+$/)) return null;
	return run([ 'nslookup', host ]).rc == 0;
}

function primary_path(path_id) {
	/* An explicit path id must resolve exactly.  A caller-provided path that
	 * does not exist is an error, never a silent fallback to the primary path:
	 * recording one evaluationPath while evaluating another would pollute
	 * every A/B attribution.  Only an absent path id may default to primary. */
	if (path_id != null) {
		if (type(path_id)!='string' || !length(path_id)) return null;
		let topo = topology();
		for (let p in topo.paths ?? []) if (p.id == path_id) return p;
		return null;
	}
	return topology().paths?.[0] ?? null;
}
path_resolver = primary_path;

function workload_for_paths(path_ids) {
	/* An action's workload is the union of its affected/evaluation paths'
	 * workload classes, never a hard-coded default. */
	let wl = [];
	for (let path_id in path_ids ?? []) {
		let p = primary_path(path_id);
		for (let w in p?.workloadClass ?? []) push_unique_wl(wl, w);
	}
	if (!length(wl)) push_unique_wl(wl, 'plain_forwarding');
	return wl;
}

function baseline_health(path_id) {
	let mem = meminfo();
	let load = split(trimstr(read('/proc/loadavg') ?? '0 0 0'), ' ');
	let dump = interface_dump();
	let wan_up = null, lan_up = null;
	let ipv4 = null, ipv6 = null;
	let path = path_id != null ? primary_path(path_id) : null;
	for (let i in dump.interface ?? []) {
		if (i.interface == 'lan') lan_up = i.up ?? false;
		let is_wan = i.interface == 'wan' || match(i.interface ?? '', /^wan[0-9]*$/);
		/* Path-specific health must watch the WAN interface of the evaluated
		 * path, not just the primary WAN.  A secondary-wan experiment must be
		 * guarded against regressions on that same interface. */
		if (path && i.interface == path.wanInterface) {
			wan_up = i.up ?? false;
			ipv4 = length(i['ipv4-address'] ?? []) > 0;
			ipv6 = length(i['ipv6-address'] ?? []) > 0 || length(i['ipv6-prefix'] ?? []) > 0;
		} else if (!path && (i.interface == 'wan' || (wan_up == null && is_wan))) {
			wan_up = i.up ?? false;
			ipv4 = length(i['ipv4-address'] ?? []) > 0;
			ipv6 = length(i['ipv6-address'] ?? []) > 0 || length(i['ipv6-prefix'] ?? []) > 0;
		}
	}
	let topo = topology();
	return {
		schemaVersion: 2, capturedMonotonicMs: monotonic_ms(), bootId: boot_id(),
		lan: lan_up, wan: wan_up, dns: dns_health(), ipv4: ipv4, ipv6: ipv6,
		proxy: proxy_health(), vpn: vpn_health(), route: ((path?.routeResolved ?? topo.paths[0]?.routeResolved ?? false) === true) ? true : false,
		evaluationPath: path?.id ?? null,
		memAvailableKiB: mem.MemAvailable ?? 0,
		load1: +(load[0] ?? '0'), cpu: cpu_stat(), recentOom: recent_oom_state(),
		stateStorageWritable: storage_writable(state_dir()), persistentStorageWritable: storage_writable(persist_dir()),
		thermal: thermal_health()
	};
}

function system_guard() {
	let h = baseline_health();
	let reasons = [];
	let max_load_per_cpu = max(1, int_cfg('main.max_load_per_cpu', 2));
	let max_steal_pct = max(1, int_cfg('main.max_cpu_steal_percent', 20)) / 100;
	let max_temp = max(60000, int_cfg('main.max_thermal_millicelsius', 90000));
	/* Failsafe is a mandatory safety invariant, not a cosmetic status flag.
	 * A legacy UCI value of 0 must fail closed for every new mutation that
	 * uses the shared health guard.  Rollback/restore/stop do not take this
	 * path and remain available to recover existing transactions. */
	if (!bool_cfg('main.failsafe', true)) push(reasons, 'failsafe-required');
	if (h.memAvailableKiB > 0 && h.memAvailableKiB < 16384) push(reasons, 'low-memory');
	if (h.recentOom) push(reasons, 'recent-oom');
	if (h.load1 > (h.cpu?.count ?? 1) * max_load_per_cpu) push(reasons, 'high-cpu-load');
	if ((h.cpu?.stealPct ?? 0) > max_steal_pct) push(reasons, 'high-cpu-steal');
	if (h.thermal?.available && (h.thermal.maxMilliCelsius ?? 0) >= max_temp) push(reasons, 'thermal-hot');
	if (!h.stateStorageWritable) push(reasons, 'state-storage-unavailable');
	if (!h.persistentStorageWritable) push(reasons, 'persistent-storage-unavailable');
	return { pass: length(reasons) == 0, reasons: reasons, health: h };
}

function telemetry_snapshot_net() {
	let dev = {};
	for (let line in split(read('/proc/net/dev') ?? '', '\n')) {
		let m = match(line, /^\s*([^:]+):\s*(.*)$/);
		if (m) {
			let fields = filter(split(trimstr(m[2]), /\s+/), function(x) { return length(x); });
			if (length(fields) >= 12) dev[trimstr(m[1])] = {
				rxBytes: +fields[0], rxPackets: +fields[1], rxErrors: +fields[2], rxDrop: +fields[3],
				txBytes: +fields[8], txPackets: +fields[9], txErrors: +fields[10], txDrop: +fields[11]
			};
		}
	}
	return dev;
}

function telemetry_snapshot_interval(dev, previous, now, current) {
	let interval = null, reuse_interval = false;
	if (previous?.bootId == current.bootId && previous?.topologyGeneration == current.topologyGeneration) {
		/* ucode integer division truncates sub-second windows to zero.  Keep
		 * fractional seconds so a fast retry remains a real idle/measurement
		 * interval.  A truly zero-elapsed duplicate sample must not erase the
		 * previous usable baseline before autonomy evaluates it: reuse that
		 * measured interval while retaining current counter values for the
		 * next positive-window delta. */
		let elapsed_ms = now - (previous.monotonicMs ?? 0);
		let seconds = elapsed_ms / 1000.0;
		if (elapsed_ms == 0 && previous.interval?.seconds > 0 && previous.interval?.interfaces) {
			interval = previous.interval;
			reuse_interval = true;
		} else if (seconds > 0) interval = { seconds: seconds, bytes: 0, packets: 0, drops: 0, errors: 0, interfaces: {} };
		for (let name in keys(dev)) {
			let before = previous.interfaces?.[name], after = dev[name];
			if (!interval || reuse_interval || !before) continue;
			let row = {
				bytes: max(0, after.rxBytes - (before.rxBytes ?? 0)) + max(0, after.txBytes - (before.txBytes ?? 0)),
				packets: max(0, after.rxPackets - (before.rxPackets ?? 0)) + max(0, after.txPackets - (before.txPackets ?? 0)),
				drops: max(0, after.rxDrop - (before.rxDrop ?? 0)) + max(0, after.txDrop - (before.txDrop ?? 0)),
				errors: max(0, after.rxErrors - (before.rxErrors ?? 0)) + max(0, after.txErrors - (before.txErrors ?? 0))
			};
			interval.interfaces[name] = row;
			interval.bytes += row.bytes; interval.packets += row.packets;
			interval.drops += row.drops; interval.errors += row.errors;
		}
	}
	return interval;
}

function telemetry_snapshot_capacity(dev) {
	let capacity = 0;
	let capacity_by_interface = {};
	for (let name in keys(dev)) {
		let speed = +trimstr(read(`/sys/class/net/${name}/speed`) ?? '0');
		let link_capacity = speed > 0 && speed < 1000000 ? speed * 125000 : 125000000;
		capacity_by_interface[name] = link_capacity;
		if (speed > 0 && speed < 1000000) capacity += link_capacity;
	}
	/* Link speed is not available on every virtual/USB interface. The bounded
	 * 1Gb/s ceiling is an explicit normalization fallback, never a cumulative
	 * counter masquerading as utilization. */
	capacity = max(125000000, min(125000000000, capacity));
	return { capacity: capacity, byInterface: capacity_by_interface };
}

function telemetry_snapshot_cpu(previous_cpu, current_cpu) {
	let cpu_window = cpu_interval(previous_cpu, current_cpu);
	if (cpu_window.valid)
		return { cpuBusyInterval: cpu_window.busyInterval, cpuWindowValid: true };
	/* Never leave the generic telemetry default at zero: zero is a valid
	 * measured value, while an invalid/missing A/B window is null. */
	return { cpuBusyInterval: null, cpuWindowValid: false };
}

function telemetry_snapshot_memory(current) {
	if (current.memoryKiB > 0 && current.memAvailableKiB >= 0)
		return smart_clamp((current.memoryKiB - min(current.memoryKiB, current.memAvailableKiB)) / current.memoryKiB, 0, 1);
	return 0;
}

function telemetry_snapshot_paths(interval, capacity_by_interface) {
	let path_features = {}, logical = {};
	for (let item in interface_dump().interface ?? []) logical[item.interface] = item;
	for (let path in topology().paths ?? []) {
		let iface = logical[path.wanInterface] ?? {}, names = [];
		for (let name in [ iface.l3_device, iface.device ]) if (name && interval?.interfaces?.[name]) { push_unique(names, name); break; }
		if (!length(names)) for (let name in path.underlayChain ?? []) if (interval?.interfaces?.[name]) { push_unique(names, name); break; }
		if (!length(names) || !interval?.seconds) { path_features[path.id] = { available: false, reason: 'path-interval-unavailable' }; continue; }
		let row = interval.interfaces[names[0]], path_capacity = capacity_by_interface[names[0]] ?? 125000000;
		path_features[path.id] = {
			available: true, source: 'interval-netdev', netdevs: names, intervalSeconds: interval.seconds,
			trafficUtilization: smart_clamp((row.bytes / interval.seconds) / max(1, path_capacity), 0, 1),
			ppsPressure: smart_clamp((row.packets / interval.seconds) / max(1, path_capacity / 64), 0, 1),
			dropErrorPressure: smart_clamp((row.drops + row.errors) / max(1, row.packets), 0, 1)
		};
	}
	return path_features;
}

function telemetry_snapshot() {
	let dev = telemetry_snapshot_net();
	let now = monotonic_ms(), current_cpu = cpu_stat(), memory = meminfo(), current_softnet = softnet();
	let current = { monotonicMs: now, bootId: boot_id(), topologyGeneration: topology_generation,
		softnet: current_softnet, interfaces: dev, cpu: current_cpu, memoryKiB: memory.MemTotal ?? 0,
		memAvailableKiB: memory.MemAvailable ?? 0 };
	let previous_path = `${state_dir()}/telemetry/feature-baseline.json`, previous = json_read(previous_path, null);
	let interval = telemetry_snapshot_interval(dev, previous, now, current);
	let capacity_state = telemetry_snapshot_capacity(dev);
	let capacity = capacity_state.capacity, capacity_by_interface = capacity_state.byInterface;
	/* Link speed is not available on every virtual/USB interface. The bounded
	 * 1Gb/s ceiling is an explicit normalization fallback, never a cumulative
	 * counter masquerading as utilization. */
	let features = { trafficUtilization: 0, ppsPressure: 0, dropErrorPressure: 0, cpuBusyInterval: null,
		cpuWindowValid: false, softirqPressure: 0, queuePressure: 0, memoryPressure: 0, intervalSeconds: interval?.seconds ?? null };
	if (interval) {
		features.trafficUtilization = smart_clamp((interval.bytes / interval.seconds) / capacity, 0, 1);
		features.ppsPressure = smart_clamp((interval.packets / interval.seconds) / max(1, capacity / 64), 0, 1);
		features.dropErrorPressure = smart_clamp((interval.drops + interval.errors) / max(1, interval.packets), 0, 1);
		let cpu_state = telemetry_snapshot_cpu(previous.cpu, current_cpu);
		features.cpuBusyInterval = cpu_state.cpuBusyInterval;
		features.cpuWindowValid = cpu_state.cpuWindowValid;
		let processed = max(0, current_softnet.processed - (previous.softnet?.processed ?? 0));
		let softnet_pressure = max(0, current_softnet.dropped - (previous.softnet?.dropped ?? 0)) + max(0, current_softnet.timeSqueezed - (previous.softnet?.timeSqueezed ?? 0));
		features.softirqPressure = smart_clamp(softnet_pressure / max(1, processed), 0, 1);
	}
	features.memoryPressure = telemetry_snapshot_memory(current);
	let path_features = telemetry_snapshot_paths(interval, capacity_by_interface);
	current.features = features;
	current.pathFeatures = path_features;
	current.interval = interval;
	current.trafficCapacityBytesPerSecond = capacity;
	json_write(previous_path, current);
	return { monotonicMs: now, bootId: current.bootId, topologyGeneration: topology_generation,
		softnet: current_softnet, interfaces: dev, health: baseline_health(), memoryKiB: current.memoryKiB,
		memAvailableKiB: current.memAvailableKiB, trafficCapacityBytesPerSecond: capacity,
		pathFeatures: path_features, interval: interval,
		trafficUtilization: features.trafficUtilization, ppsPressure: features.ppsPressure,
		dropErrorPressure: features.dropErrorPressure, cpuBusyInterval: features.cpuBusyInterval,
		cpuWindowValid: features.cpuWindowValid,
		softirqPressure: features.softirqPressure, queuePressure: features.queuePressure,
		memoryPressure: features.memoryPressure, intervalSeconds: features.intervalSeconds
	};
}


function compatibility(action_id, target, path_id) {
	let integ = integration_state();
	let explicit = path_id != null && length(`${path_id}`);
	let eval_path = explicit ? primary_path(path_id) : (topology().paths?.[0] ?? null);
	let blockers = [], warnings = [];
	if (explicit && !eval_path)
		push(blockers, 'evaluation-path-not-found');
	if (action_id == 'fastpath.hardware_flow_offload' && integ.sqm)
		push(blockers, 'HFO + SQM is blocked');
	if (action_id == 'qdisc.replace' && (integ.sqm || integ.qosify))
		push(blockers, 'qdisc replacement conflicts with SQM/qosify');
	if ((action_id == 'fastpath.software_flow_offload' || action_id == 'fastpath.third_party_sfe') && integ.openclash)
		push(warnings, 'SFE/SFO with OpenClash is benchmark-only');
	if ((integ.mwan3 || integ.pbr) && ((eval_path?.routeResolved ?? false) != true || eval_path?.routeProvider != 'ip-full+rtnl-events'))
		push(blockers, 'multi-WAN/PBR evaluation path has no resolved WAN-specific route identity');
	if (target && match(target.runtimeName ?? '', /^(veth|docker|br-)/))
		push(blockers, 'virtual/container device is not a physical NIC tuning target');
	return { allowed: length(blockers) == 0, blockers: blockers, warnings: warnings };
}

function candidate_actions() {
	let actions = [];
	let plat = platform_info();
	for (let ref in target_refs()) {
		let ring = ethtool_ring(ref.runtimeName);
		if (plat.hyperv && ref.driver == 'hv_netvsc' && ring) {
			let rx_need = ring.rxCurrent != null && ring.rxCurrent < 1024 && ring.rxMax != null && ring.rxMax >= 1024;
			let tx_need = ring.txCurrent != null && ring.txCurrent < 1024 && ring.txMax != null && ring.txMax >= 1024;
			if (rx_need || tx_need) {
				let affected_paths=[];
				for (let p in topology().paths ?? [])
					if (p.id != 'path:local-endpoint' && index(p.targetRefs ?? [], ref.stableId) >= 0) push_unique(affected_paths,p.id);
				if (!length(affected_paths)) continue;
				push(actions, {
					schemaVersion: 2,
					id: 'nic.ring.floor', applyScope: 'device', applyTarget: ref.stableId,
					affectedTargets: [ ref.stableId ], affectedPaths: affected_paths,
					evaluationPaths: affected_paths, workloadClass: workload_for_paths(affected_paths),
					params: { rxFloor: rx_need ? 1024 : ring.rxCurrent, txFloor: tx_need ? 1024 : ring.txCurrent },
					risk: 'safe', requiresBenchmark: false, persistenceClass: 'pm_policy_replay',
					commitPolicy: 'policy_replay_on_accept', reapplyTriggers: [ 'boot', 'device_up', 'topology_change' ],
					requiredLocks: [ `netdev:${ref.stableId}` ], requiresCommitConfirm: false,
					requiresLinkVerification: true,
					reason: 'Hyper-V hv_netvsc ring is below the conservative 1024 floor while hardware maximum supports it.'
				});
			}
		}
	}
	return actions;
}

function find_action(action_id, target) {
	for (let a in candidate_actions())
		if (a.id == action_id && (!target || a.applyTarget == target))
			return a;
	return null;
}

function benchmark_netdev(path_id) {
	let path = primary_path(path_id);
	for (let sid in path?.targetRefs ?? []) {
		let ref = resolve_target(sid);
		if (ref && ref.runtimeName && !match(ref.runtimeName, /^(lo|br-|veth|docker)/)) return ref;
	}
	return null;
}

function benchmark_provider_failure_key(plan) {
	return plan?.resource ?? null;
}

function benchmark_provider_plan(action_id, path_id) {
	let ref = benchmark_netdev(path_id);
	if (action_id == 'network.backlog') {
		let path = '/proc/sys/net/core/netdev_max_backlog', before = sysctl_value(path);
		if (before == null) return { ok:false, error:'provider-unavailable:netdev_max_backlog' };
		let v = min(65536, max(1000, (+before) * 2));
		if (`${v}` == before) v = max(1000, int(+before * 3 / 4));
		return { ok:true, kind:'sysctl', resource:'sysctl:net.core.netdev_max_backlog', path:path, before:before, candidate:`${v}` };
	}
	if (action_id == 'network.budget') {
		let path = '/proc/sys/net/core/netdev_budget', before = sysctl_value(path);
		if (before == null) return { ok:false, error:'provider-unavailable:netdev_budget' };
		let v = min(4096, max(300, (+before) * 2));
		if (`${v}` == before) v = max(300, int(+before * 3 / 4));
		return { ok:true, kind:'sysctl', resource:'sysctl:net.core.netdev_budget', path:path, before:before, candidate:`${v}` };
	}
	if (action_id == 'network.buffers') {
		let path = '/proc/sys/net/core/rmem_max', before = sysctl_value(path);
		if (before == null) return { ok:false, error:'provider-unavailable:rmem_max' };
		let v = min(67108864, max(4194304, (+before) * 2));
		if (`${v}` == before) v = max(4194304, int(+before * 3 / 4));
		return { ok:true, kind:'sysctl', resource:'sysctl:net.core.rmem_max', path:path, before:before, candidate:`${v}` };
	}
	if (action_id == 'network.busy_poll') {
		let path = '/proc/sys/net/core/busy_poll', before = sysctl_value(path);
		if (before == null) return { ok:false, error:'provider-unavailable:busy_poll' };
		let v = (+before) > 0 ? '0' : '50';
		return { ok:true, kind:'sysctl', resource:'sysctl:net.core.busy_poll', path:path, before:before, candidate:v };
	}
	if (action_id == 'netdev.tx_queue_len') {
		if (!ref) return { ok:false, error:'provider-unavailable:path-netdev' };
		let path = `/sys/class/net/${ref.runtimeName}/tx_queue_len`, before = sysctl_value(path);
		if (before == null || !command_exists('ip')) return { ok:false, error:'provider-unavailable:txqueuelen' };
		let v = min(10000, max(1000, (+before) * 2));
		if (`${v}` == before) v = (+before) == 1000 ? 2000 : 1000;
		return { ok:true, kind:'txqueuelen', resource:`netdev:${ref.stableId}:txqueuelen`, targetRef:ref, before:before, candidate:`${v}` };
	}
	if (action_id == 'nic.coalescing') {
		if (!ref || !command_exists('ethtool')) return { ok:false, error:'provider-unavailable:coalescing-target' };
		let probe = ethtool_coalescing_probe(ref);
		if (!probe.ok) return probe;
		let before=probe.before, v=(+before)==0 ? 16 : min(256, (+before)*2);
		if (`${v}` == before) v = (+before) == 16 ? 32 : 16;
		return { ok:true, kind:'coalescing', resource:`netdev:${ref.stableId}:coalescing`, targetRef:ref, before:before, candidate:`${v}` };
	}
	if (action_id == 'tcp.cc') {
		let path='/proc/sys/net/ipv4/tcp_congestion_control', before=sysctl_value(path);
		let avail=split(trimstr(read('/proc/sys/net/ipv4/tcp_available_congestion_control') ?? ''), /\s+/);
		if (before == null || length(avail) < 2) return { ok:false, error:'provider-unavailable:tcp-cc' };
		let candidate=null;
		for (let preferred in [ 'bbr', 'cubic', 'reno' ]) if (preferred != before && index(avail, preferred) >= 0) { candidate=preferred; break; }
		if (!candidate) for (let x in avail) if (x != before) { candidate=x; break; }
		if (!candidate) return { ok:false, error:'provider-unavailable:no-alternate-cc' };
		return { ok:true, kind:'sysctl', resource:'sysctl:net.ipv4.tcp_congestion_control', path:path, before:before, candidate:candidate };
	}
	if (action_id == 'service.irqbalance') {
		if (!file_exists('/etc/init.d/irqbalance')) return { ok:false, error:'provider-unavailable:irqbalance' };
		let before = service_running('irqbalance') ? 'running' : 'stopped';
		return { ok:true, kind:'service', resource:'service:irqbalance', service:'irqbalance', before:before, candidate: before == 'running' ? 'stopped' : 'running' };
	}
	if (action_id == 'fastpath.software_flow_offload' || action_id == 'fastpath.hardware_flow_offload') {
		let option = action_id == 'fastpath.software_flow_offload' ? 'flow_offloading' : 'flow_offloading_hw';
		let key=`firewall.@defaults[0].${option}`, before=uci_get(key);
		if (action_id == 'fastpath.hardware_flow_offload' && (uci_get('firewall.@defaults[0].flow_offloading') ?? '0') != '1')
			return { ok:false, error:'provider-unavailable:hfo-requires-sfo' };
		return { ok:true, kind:'uci-firewall', resource:`uci:${key}`, key:key, before:before, candidate: (before ?? '0') == '1' ? '0' : '1' };
	}
	if (action_id == 'cpu.governor') {
		let rows=[];
		for (let p in fs.glob('/sys/devices/system/cpu/cpu[0-9]*/cpufreq/scaling_governor') ?? []) {
			let before=trimstr(read(p)); if (!length(before)) continue;
			let avail=split(trimstr(read(replace(p, /scaling_governor$/, 'scaling_available_governors')) ?? ''), /\s+/);
			let candidate = before != 'performance' && index(avail,'performance') >= 0 ? 'performance' : (before != 'schedutil' && index(avail,'schedutil') >= 0 ? 'schedutil' : null);
			if (!candidate) return { ok:false, error:'provider-unavailable:no-alternate-governor' };
			push(rows, { path:p, before:before, candidate:candidate });
		}
		if (!length(rows)) return { ok:false, error:'provider-unavailable:cpufreq' };
		return { ok:true, kind:'governor', resource:'cpu:governor', rows:rows, before:'per-cpu', candidate:'per-cpu' };
	}
	/* qdisc options are not safely round-trippable from the generic tc dump and
	 * third-party SFE has no stable provider contract.  A complete provider is
	 * therefore an explicit capability refusal rather than an inexact restore. */
	if (action_id == 'qdisc.replace') return { ok:false, error:'provider-unavailable:exact-qdisc-restore-not-proven' };
	if (action_id == 'fastpath.third_party_sfe') return { ok:false, error:'provider-unavailable:no-generic-third-party-sfe-contract' };
	return { ok:false, error:'provider-unavailable:unknown-action' };
}

function benchmark_provider_plan_with_failure_guard(action_id, path_id) {
	let plan=benchmark_provider_plan(action_id,path_id);
	if (!plan.ok) return plan;
	let key=benchmark_provider_failure_key(plan), failed=key ? benchmark_provider_apply_failures[key] : null;
	if (failed) return { ok:false, error:'provider-unavailable:apply-rejected-for-runtime',
		resource:key, lastFailure:failed.error ?? 'apply-failed', retryAfterCoreRestart:true };
	return plan;
}

let benchmark_catalog_cache = null, benchmark_catalog_cache_ms = 0;
const BENCHMARK_CATALOG_TTL_MS = 10000;

function benchmark_catalog_invalidate() {
	benchmark_catalog_cache = null;
	benchmark_catalog_cache_ms = 0;
}

function benchmark_provider_record_apply_failure(plan, error, output) {
	let key=benchmark_provider_failure_key(plan);
	if (!key) return false;
	benchmark_provider_apply_failures[key]={atMonotonicMs:monotonic_ms(),error:error ?? 'apply-failed',
		output:substr(trimstr(output ?? ''),0,512),actionId:plan.actionId ?? null};
	benchmark_catalog_invalidate();
	return true;
}

/* The catalog probes a provider plan for 13 action ids on every forwarding path
 * (ethtool / tc / sysctl / /proc reads), which costs ~200 ms.  It is a pure
 * observation of topology plus live provider availability, and every caller
 * only reads it, so reuse it inside a short window the same way the nft
 * snapshot and the integration fingerprint are reused.  refresh() drops it on
 * every interface/network/firewall/rtnl event, so a provider that appears or
 * disappears still shows up through the event that caused it. */
function benchmark_catalog() {
	let catalog_now = monotonic_ms();
	if (benchmark_catalog_cache != null && (catalog_now - benchmark_catalog_cache_ms) < BENCHMARK_CATALOG_TTL_MS)
		return benchmark_catalog_cache;
	let topo=topology(), integ=integration_state(), ids=[
		'service.irqbalance','network.backlog','network.budget','network.buffers','network.busy_poll','netdev.tx_queue_len','nic.coalescing','tcp.cc','qdisc.replace','fastpath.software_flow_offload','fastpath.hardware_flow_offload','fastpath.third_party_sfe','cpu.governor'
	], out=[];
	let forwarding=[];
	for (let p in topo.paths ?? []) if (p.id != 'path:local-endpoint' && (p.routeResolved ?? false)) push(forwarding,p.id);
	for (let id in ids) {
		let semantics=benchmark_semantics(id), paths=semantics=='local' ? ['path:local-endpoint'] : forwarding, usable=[], provider_rows=[], blockers=[];
		for (let path_id in paths) {
			let path=primary_path(path_id), c=compatibility(id,null,path_id), plan=c.allowed ? benchmark_provider_plan_with_failure_guard(id,path_id) : {ok:false,error:'compatibility-blocked'};
			if (c.allowed && plan.ok && path) { push(usable,path_id); push(provider_rows,{pathId:path_id,kind:plan.kind,resource:plan.resource}); }
			else push(blockers,{pathId:path_id,error:plan.error ?? 'compatibility-blocked',compatibility:c});
		}
		/* Keep provider-level refusals visible even when no route is currently
		 * usable, so qdisc/SFE absence is a capability decision, not a hidden gap. */
		if (!length(paths)) {
			let path_id=semantics=='local'?'path:local-endpoint':'path:lan-to-wan', c=compatibility(id,null,path_id), plan=c.allowed?benchmark_provider_plan_with_failure_guard(id,path_id):{ok:false,error:'compatibility-blocked'};
			push(blockers,{pathId:path_id,error:plan.error ?? 'route-unresolved',compatibility:c});
		}
		push(out,{id:id,applyScope:length(provider_rows) && match(provider_rows[0].resource ?? '',/^netdev:/)?'device':'system',risk:'benchmark',oneVariableDefault:true,evaluationSemantics:semantics,evaluationPaths:usable,requiresExplicitEndpoints:true,requiredClientRole:semantics=='local'?'router-local-client':'lan-client',status:length(usable)?'endpoint-required':'blocked',providers:provider_rows,blockers:blockers,integrationState:integ});
	}
	benchmark_catalog_cache = out;
	benchmark_catalog_cache_ms = catalog_now;
	return out;
}

function benchmark_action_contract(action_id, path_id, plan) {
	let scope=plan.targetRef ? 'device' : (plan.kind == 'service' || plan.kind == 'uci-firewall' ? 'service' : 'system');
	let target=plan.targetRef?.stableId ?? (plan.kind == 'service' ? `service:${plan.service}` : (plan.kind == 'uci-firewall' ? 'service:firewall' : (plan.kind == 'governor' ? 'system:cpu' : 'system:kernel')));
	return {
		schemaVersion:2,id:action_id,applyScope:scope,applyTarget:target,affectedTargets:[target],affectedPaths:[path_id],evaluationPaths:[path_id],
		workloadClass:primary_path(path_id)?.workloadClass ?? ['plain_forwarding'],risk:'benchmark',requiresBenchmark:true,persistenceClass:'runtime',
		commitPolicy:'rollback_after_benchmark',reapplyTriggers:[],requiredLocks:[plan.resource],requiresCommitConfirm:true
	};
}

function benchmark_endpoint_capability(semantics, path_id) {
	/* The optional endpoint package is the only local autonomous measurement
	 * provider. Its root-owned worker accepts only a session ID; destination,
	 * port, rate and duration are fixed inside the package. */
	if (semantics == 'local' && path_id == 'path:local-endpoint') {
		let worker='/usr/sbin/performance-manager-loopback-endpoint';
		let helper='/usr/libexec/performance-manager-loopback/pm_companion_agent.py';
		let worker_stat=fs.stat(worker), helper_stat=fs.stat(helper);
		let ready=worker_stat?.uid == 0 && helper_stat?.uid == 0 &&
			file_executable(worker) && file_executable('/usr/bin/python3') &&
			file_executable('/usr/bin/iperf3') &&
			(file_executable('/usr/bin/ping') || file_executable('/bin/ping'));
		if (ready) return {ok:true,state:'available',kind:'loopback',semantics:semantics,pathId:path_id,host:'127.0.0.1',port:55231};
		return {ok:false,state:'unavailable',reason:'loopback-endpoint-package-or-tools-missing',semantics:semantics,pathId:path_id};
	}
	if (semantics == 'forwarding' && path_id == 'path:lan-to-wan') {
		let lan=[], wan=[];
		for (let path in fs.glob(`${persist_dir()}/endpoint-pairs/*.json`) ?? []) {
			let row=json_read(path,null);
			if (!row || row.schemaVersion!=1 || row.status!='active' || row.pathId!=path_id ||
				!match(row.endpointId ?? '',/^[a-f0-9]{64}$/)) continue;
			if (row.role=='lan-client') push(lan,row);
			else if (row.role=='wan-server' && type(row.address)=='string' &&
				match(row.address,/^[0-9]{1,3}(\.[0-9]{1,3}){3}$/) &&
				type(row.port)=='int' && row.port>=1 && row.port<=65535) push(wan,row);
		}
		if (length(lan)==1 && length(wan)==1 && file_executable('/usr/bin/openssl'))
			return {ok:true,state:'available',kind:'paired-forwarding',semantics:semantics,pathId:path_id,
				lanPairId:lan[0].pairId,wanPairId:wan[0].pairId,targetHost:wan[0].address,targetPort:wan[0].port};
		return {ok:false,state:'waiting_endpoint',reason:length(lan)==0?'active-lan-client-pair-required':
			(length(lan)>1?'multiple-lan-client-pairs-require-revocation':
			(length(wan)==0?'active-wan-server-pair-required':
			(length(wan)>1?'multiple-wan-server-pairs-require-revocation':'paired-endpoint-crypto-unavailable'))),
			semantics:semantics,pathId:path_id,lanPairCount:length(lan),wanPairCount:length(wan)};
	}
	return { ok:false, state:'unavailable', reason:'trusted-benchmark-endpoint-not-installed-or-paired', semantics:semantics, pathId:path_id };
}

/* ===== 09 Endpoint 配对与伴生协议 (4728–5567) ===== */
function benchmark_endpoint_pair_dir() {
	return `${persist_dir()}/endpoint-pairs`;
}

function benchmark_endpoint_core_key_path() {
	return `${persist_dir()}/endpoint-core-signing.key`;
}

/* ucode binds function declarations against names already initialized when
 * the caller is defined.  Keep these low-level helpers ahead of every crypto
 * caller; syntax-only checks do not catch a later-declared function. */
function benchmark_endpoint_pair_temp(prefix, contents) {
	let nonce=trimstr(read('/proc/sys/kernel/random/uuid') ?? '');
	if (!match(nonce,/^[0-9a-f-]{36}$/)) return null;
	let dir=`/tmp/performance-manager-pair-${prefix}-${nonce}`;
	if (run(['mkdir','-m','700',dir]).rc!=0) return null;
	let path=`${dir}/data`;
	if (fs.writefile(path,contents ?? '')==null) { run(['rm','-rf',dir]); return null; }
	if (run(['chmod','600',path]).rc!=0) { run(['rm','-rf',dir]); return null; }
	return path;
}

function benchmark_endpoint_pair_temp_cleanup(path) {
	if (type(path)!='string') return;
	let m=match(path,/^(\/tmp\/performance-manager-pair-[A-Za-z0-9_.-]+)\/data[.A-Za-z0-9_-]*$/);
	if (m) run(['rm','-rf',m[1]]);
}

function benchmark_endpoint_pair_sha256(path) {
	let result=run(['sha256sum',path]);
	let m=match(result.out ?? '',/^([a-fA-F0-9]{64})\s/);
	return result.rc==0 && m ? lc(m[1]) : null;
}

function benchmark_endpoint_pair_decode(value, prefix) {
	if (type(value)!='string' || !length(value) || length(value)>2048 || !match(value,/^[A-Za-z0-9+/_=-]+$/)) return null;
	let input=benchmark_endpoint_pair_temp(`${prefix}-b64`,value);
	if (!input) return null;
	let output=`${input}.bin`;
	let result=run(['openssl','base64','-d','-A','-in',input,'-out',output]);
	if (result.rc!=0 || !fs.stat(output)) { benchmark_endpoint_pair_temp_cleanup(input); return null; }
	if (run(['chmod','600',output]).rc!=0) { benchmark_endpoint_pair_temp_cleanup(input); return null; }
	return output;
}

function benchmark_endpoint_core_key_ensure() {
	let path=benchmark_endpoint_core_key_path(), stat=fs.stat(path);
	if (stat?.uid==0 && file_read(path)!=null) return true;
	if (stat) return false;
	ensure_dir(persist_dir());
	let tmp=benchmark_endpoint_pair_temp('core-key','');
	if (!tmp) return false;
	let generated=run(['openssl','genpkey','-algorithm','ED25519','-out',tmp]);
	if (generated.rc!=0 || !fs.stat(tmp) || run(['chmod','600',tmp]).rc!=0 || run(['mv',tmp,path]).rc!=0) {
		benchmark_endpoint_pair_temp_cleanup(tmp); return false;
	}
	return fs.stat(path)?.uid==0;
}

function benchmark_endpoint_pair_path(pair_id) {
	if (type(pair_id)!='string' || !match(pair_id,/^[0-9a-f-]{36}$/)) return null;
	return `${benchmark_endpoint_pair_dir()}/${pair_id}.json`;
}

function benchmark_endpoint_pair_ipv4(value) {
	if (type(value)!='string' || !match(value,/^[0-9]{1,3}(\.[0-9]{1,3}){3}$/)) return null;
	let parts=split(value,'.'), normalized=[];
	for (let part in parts) {
		let octet=int(part);
		if (octet<0 || octet>255) return null;
		push(normalized,`${octet}`);
	}
	return join('.',normalized);
}

function benchmark_endpoint_pair_crypto_ready() {
	if (!file_executable('/usr/bin/openssl')) return false;
	let result=run(['openssl','list','-public-key-algorithms']);
	return result.rc==0 && match(result.out ?? '',/ED25519/i) != null;
}

function benchmark_endpoint_pair_hash_text(value, prefix) {
	let path=benchmark_endpoint_pair_temp(prefix,value);
	if (!path) return null;
	let digest=benchmark_endpoint_pair_sha256(path);
	benchmark_endpoint_pair_temp_cleanup(path);
	return digest;
}

function benchmark_endpoint_pair_verify_proof(pair, proof) {
	if (!benchmark_endpoint_pair_crypto_ready() || type(proof)!='string' || length(proof)>4096) return null;
	let fields=split(proof,':');
	if (length(fields)!=3 || fields[0]!='PMEP1') return null;
	let der=benchmark_endpoint_pair_decode(fields[1],'public'), sig=benchmark_endpoint_pair_decode(fields[2],'signature');
	if (!der || !sig) { benchmark_endpoint_pair_temp_cleanup(der); benchmark_endpoint_pair_temp_cleanup(sig); return null; }
	if (fs.stat(der)?.size!=44 || fs.stat(sig)?.size!=64) {
		benchmark_endpoint_pair_temp_cleanup(der); benchmark_endpoint_pair_temp_cleanup(sig); return null;
	}
	let pem=`${der}.pem`, message=`${der}.message`;
	let convert=run(['openssl','pkey','-pubin','-inform','DER','-in',der,'-out',pem]);
	if (convert.rc!=0 || !fs.stat(pem)) { benchmark_endpoint_pair_temp_cleanup(der); benchmark_endpoint_pair_temp_cleanup(sig); benchmark_endpoint_pair_temp_cleanup(pem); return null; }
	run(['chmod','600',pem]);
	let inspect=run(['openssl','pkey','-pubin','-in',pem,'-text_pub']);
	if (inspect.rc!=0 || !match(inspect.out ?? '',/ED25519/)) {
		benchmark_endpoint_pair_temp_cleanup(der); benchmark_endpoint_pair_temp_cleanup(sig); benchmark_endpoint_pair_temp_cleanup(pem); return null;
	}
	let ticket_hash=pair.ticketHash;
	let signed=`PM paired endpoint proof v1\n${pair.pairId}\n${ticket_hash}\n${pair.role}\n${pair.pathId}\n${pair.address ?? ''}\n${pair.port ?? 0}\n`;
	if (fs.writefile(message,signed)==null) { benchmark_endpoint_pair_temp_cleanup(der); benchmark_endpoint_pair_temp_cleanup(sig); benchmark_endpoint_pair_temp_cleanup(pem); benchmark_endpoint_pair_temp_cleanup(message); return null; }
	if (run(['chmod','600',message]).rc!=0) { benchmark_endpoint_pair_temp_cleanup(der); benchmark_endpoint_pair_temp_cleanup(sig); benchmark_endpoint_pair_temp_cleanup(pem); benchmark_endpoint_pair_temp_cleanup(message); return null; }
	let verified=run(['openssl','pkeyutl','-verify','-pubin','-inkey',pem,'-rawin','-in',message,'-sigfile',sig]);
	let fingerprint=benchmark_endpoint_pair_sha256(der);
	benchmark_endpoint_pair_temp_cleanup(der); benchmark_endpoint_pair_temp_cleanup(sig); benchmark_endpoint_pair_temp_cleanup(pem); benchmark_endpoint_pair_temp_cleanup(message);
	return verified.rc==0 && fingerprint ? fingerprint : null;
}

function benchmark_endpoint_pair_begin(args) {
	let role=args?.role, path_id=args?.pathId, address=null, port=0;
	if (index(['lan-client','wan-server'],role)<0 || path_id!='path:lan-to-wan')
		return {ok:false,error:'endpoint-pair-role-or-path-invalid'};
	if (role=='wan-server') {
		address=benchmark_endpoint_pair_ipv4(args?.address);
		port=args?.port;
		if (!address || type(port)!='int' || port<1 || port>65535) return {ok:false,error:'endpoint-pair-wan-target-invalid'};
	} else if (args?.address!=null || (args?.port!=null && args.port!=0)) return {ok:false,error:'endpoint-pair-role-target-mismatch'};
	if (!benchmark_endpoint_pair_crypto_ready()) return {ok:false,error:'endpoint-pair-openssl-unavailable'};
	let active_pending=0, record_count=0, now=int(time());
	let pending_statuses=['awaiting_enrollment','awaiting_user_confirmation'];
	for (let path in fs.glob(`${benchmark_endpoint_pair_dir()}/*.json`) ?? []) {
		let row=json_read(path,null);
		if (index(pending_statuses,row?.status)>=0 && row.expiresEpoch<=now) { fs.unlink(path); continue; }
		record_count++;
		if (index(pending_statuses,row?.status)>=0 && row.expiresEpoch>now) active_pending++;
	}
	if (active_pending>=16) return {ok:false,error:'endpoint-pair-pending-limit'};
	if (record_count>=128) return {ok:false,error:'endpoint-pair-record-limit'};
	let uuid=trimstr(read('/proc/sys/kernel/random/uuid') ?? ''), ticket=trimstr(run(['openssl','rand','-hex','32']).out ?? '');
	if (!match(uuid,/^[0-9a-f-]{36}$/) || !match(ticket,/^[0-9a-f]{64}$/))
		return {ok:false,error:'endpoint-pair-randomness-unavailable'};
	let ticket_hash=benchmark_endpoint_pair_hash_text(ticket,'ticket');
	if (!ticket_hash) return {ok:false,error:'endpoint-pair-ticket-hash-failed'};
	let record={schemaVersion:1,pairId:uuid,role:role,pathId:path_id,address:address,port:port,status:'awaiting_enrollment',revision:1,
		ticketHash:ticket_hash,createdEpoch:int(time()),expiresEpoch:int(time())+300};
	if (!json_write(`${benchmark_endpoint_pair_dir()}/${uuid}.json`,record)) return {ok:false,error:'endpoint-pair-persist-failed'};
	history('benchmark.endpoint-pair-begun',{pairId:uuid,role:role,pathId:path_id,expiresEpoch:record.expiresEpoch});
	return {ok:true,pairId:uuid,ticket:`${uuid}.${ticket}`,role:role,pathId:path_id,address:address,port:port,expiresEpoch:record.expiresEpoch};
}

function benchmark_endpoint_pair_enroll(args) {
	let pair_id=args?.pairId, path=benchmark_endpoint_pair_path(pair_id), record=path ? json_read(path,null) : null;
	let ticket=args?.ticket;
	if (!record || record.status!='awaiting_enrollment' || record.expiresEpoch<=int(time())) return {ok:false,error:'endpoint-pair-ticket-expired-or-unknown'};
	if (type(ticket)!='string' || !match(ticket,/^[0-9a-f]{64}$/) || benchmark_endpoint_pair_hash_text(ticket,'ticket-check')!=record.ticketHash)
		return {ok:false,error:'endpoint-pair-ticket-invalid'};
	let fingerprint=benchmark_endpoint_pair_verify_proof(record,args?.proof);
	if (!fingerprint) return {ok:false,error:'endpoint-pair-proof-invalid'};
	let fields=split(args.proof,':');
	if (length(fields[1])>1024) return {ok:false,error:'endpoint-pair-public-key-invalid'};
	record.status='awaiting_user_confirmation'; record.endpointId=fingerprint; record.publicKeyDerB64=fields[1];
	record.enrolledEpoch=int(time()); record.revision++;
	if (!json_write(path,record)) return {ok:false,error:'endpoint-pair-persist-failed'};
	history('benchmark.endpoint-pair-enrolled',{pairId:pair_id,role:record.role,endpointId:fingerprint});
	return {ok:true,pairId:pair_id,role:record.role,pathId:record.pathId,endpointId:fingerprint,status:record.status};
}

function benchmark_endpoint_pair_status() {
	let pairs=[];
	for (let path in fs.glob(`${benchmark_endpoint_pair_dir()}/*.json`) ?? []) {
		let row=json_read(path,null);
		if (!row || row.schemaVersion!=1 || !match(row.pairId ?? '',/^[0-9a-f-]{36}$/)) continue;
		let expired=index(['awaiting_enrollment','awaiting_user_confirmation'],row.status)>=0 && row.expiresEpoch<=int(time());
		push(pairs,{pairId:row.pairId,role:row.role,pathId:row.pathId,address:row.address ?? null,port:row.port ?? null,
			status:expired?'expired':row.status,revision:row.revision,endpointId:row.endpointId ?? null,expiresEpoch:row.expiresEpoch ?? null});
	}
	sort(pairs,function(a,b) { return (b.createdEpoch ?? 0) - (a.createdEpoch ?? 0); });
	return {ok:true,cryptoAvailable:benchmark_endpoint_pair_crypto_ready(),pairs:pairs};
}

function benchmark_endpoint_pair_confirm(args) {
	let path=benchmark_endpoint_pair_path(args?.pairId), record=path ? json_read(path,null) : null;
	if (!record || record.status!='awaiting_user_confirmation' || record.expiresEpoch<=int(time()) || args?.expectedEndpointId!=record.endpointId)
		return {ok:false,error:'endpoint-pair-confirmation-identity-mismatch'};
	record.status='active'; record.confirmedEpoch=int(time()); record.revision++;
	if (!json_write(path,record)) return {ok:false,error:'endpoint-pair-persist-failed'};
	history('benchmark.endpoint-pair-confirmed',{pairId:record.pairId,role:record.role,endpointId:record.endpointId});
	return {ok:true,pairId:record.pairId,role:record.role,pathId:record.pathId,endpointId:record.endpointId,status:record.status};
}

function benchmark_endpoint_pair_revoke(args) {
	let path=benchmark_endpoint_pair_path(args?.pairId), record=path ? json_read(path,null) : null;
	if (!record || index(['awaiting_enrollment','awaiting_user_confirmation','active'],record.status)<0)
		return {ok:false,error:'endpoint-pair-not-revocable'};
	record.status='revoked'; record.revokedEpoch=int(time()); record.revision++;
	if (!json_write(path,record)) return {ok:false,error:'endpoint-pair-persist-failed'};
	history('benchmark.endpoint-pair-revoked',{pairId:record.pairId,role:record.role,endpointId:record.endpointId ?? null});
	return {ok:true,pairId:record.pairId,status:record.status,revision:record.revision};
}

function benchmark_endpoint_pair_verify_signature(pair, domain, payload, signature_b64) {
	if (!pair || pair.status!='active' || !benchmark_endpoint_pair_crypto_ready() ||
		type(payload)!='object' || type(signature_b64)!='string' || length(signature_b64)>256) return false;
	let der=benchmark_endpoint_pair_decode(pair.publicKeyDerB64,'verify-public'),
		sig=benchmark_endpoint_pair_decode(signature_b64,'verify-signature');
	if (!der || !sig) { benchmark_endpoint_pair_temp_cleanup(der); benchmark_endpoint_pair_temp_cleanup(sig); return false; }
	if (fs.stat(der)?.size!=44 || fs.stat(sig)?.size!=64) {
		benchmark_endpoint_pair_temp_cleanup(der); benchmark_endpoint_pair_temp_cleanup(sig); return false;
	}
	let pem=`${der}.pem`, message=`${der}.message`;
	let convert=run(['openssl','pkey','-pubin','-inform','DER','-in',der,'-out',pem]);
	if (convert.rc!=0 || !fs.stat(pem) || run(['chmod','600',pem]).rc!=0) {
		benchmark_endpoint_pair_temp_cleanup(der); benchmark_endpoint_pair_temp_cleanup(sig); benchmark_endpoint_pair_temp_cleanup(pem); return false;
	}
	let inspect=run(['openssl','pkey','-pubin','-in',pem,'-text_pub']);
	let fingerprint=benchmark_endpoint_pair_sha256(der);
	if (inspect.rc!=0 || !match(inspect.out ?? '',/ED25519/) || fingerprint!=pair.endpointId) {
		benchmark_endpoint_pair_temp_cleanup(der); benchmark_endpoint_pair_temp_cleanup(sig); benchmark_endpoint_pair_temp_cleanup(pem); return false;
	}
	let wire=`${domain}\n${json_compact(json_canonical(payload))}`;
	if (length(wire)>131072 || fs.writefile(message,wire)==null || run(['chmod','600',message]).rc!=0) {
		benchmark_endpoint_pair_temp_cleanup(der); benchmark_endpoint_pair_temp_cleanup(sig); benchmark_endpoint_pair_temp_cleanup(pem); benchmark_endpoint_pair_temp_cleanup(message); return false;
	}
	let verified=run(['openssl','pkeyutl','-verify','-pubin','-inkey',pem,'-rawin','-in',message,'-sigfile',sig]);
	benchmark_endpoint_pair_temp_cleanup(der); benchmark_endpoint_pair_temp_cleanup(sig); benchmark_endpoint_pair_temp_cleanup(pem); benchmark_endpoint_pair_temp_cleanup(message);
	return verified.rc==0;
}

function benchmark_endpoint_pair_challenge(args, authenticated_internal) {
	let pair_id=args?.pairId, path=benchmark_endpoint_pair_path(pair_id), pair=path ? json_read(path,null) : null;
	if (!pair || pair.status!='active' || index(['lan-client','wan-server'],pair.role)<0 || pair.pathId!='path:lan-to-wan')
		return {ok:false,error:'active-paired-endpoint-required'};
	if (authenticated_internal!==true)
		return {ok:false,error:'signed-agent-transport-required'};
	let now=monotonic_ms(), challenge=trimstr(read('/proc/sys/kernel/random/uuid') ?? '');
	if (!match(challenge,/^[0-9a-f-]{36}$/)) return {ok:false,error:'endpoint-pair-randomness-unavailable'};
	for (let key in keys(benchmark_endpoint_pair_challenges))
		if (benchmark_endpoint_pair_challenges[key]?.expiresMonotonicMs<=now) delete benchmark_endpoint_pair_challenges[key];
	if (length(keys(benchmark_endpoint_pair_challenges))>=64) return {ok:false,error:'endpoint-pair-challenge-capacity'};
	benchmark_endpoint_pair_challenges[challenge]={pairId:pair_id,endpointId:pair.endpointId,expiresMonotonicMs:now+30000};
	return {ok:true,challenge:challenge,expiresMonotonicMs:now+30000};
}

function benchmark_endpoint_pair_claim(args, authenticated_internal) {
	let pair_id=args?.pairId, session_id=args?.sessionId, phase=args?.phase, challenge=args?.challenge;
	let pending=benchmark_endpoint_pair_challenges[challenge], now=monotonic_ms();
	if (!pending || pending.pairId!=pair_id || pending.expiresMonotonicMs<=now) return {ok:false,error:'endpoint-pair-challenge-invalid-or-expired'};
	delete benchmark_endpoint_pair_challenges[challenge];
	let pair_path=benchmark_endpoint_pair_path(pair_id), pair=pair_path ? json_read(pair_path,null) : null;
	if (!pair || pair.status!='active' || pair.endpointId!=pending.endpointId || pair.role!='lan-client') return {ok:false,error:'active-lan-client-pair-required'};
	if (type(session_id)!='string' || !match(session_id,/^[A-Za-z0-9_.:-]{8,128}$/) || index(['control','candidate'],phase)<0)
		return {ok:false,error:'invalid-paired-endpoint-claim'};
	/* The relay has already verified a fresh agent signature and the exact
	 * active role/challenge.  Direct ubus callers still need the separate
	 * request signature; LuCI never publishes this method as a grant. */
	if (authenticated_internal!==true) {
		let payload={pairId:pair_id,challenge:challenge,sessionId:session_id,phase:phase};
		if (!benchmark_endpoint_pair_verify_signature(pair,'pm-paired-request/v1',payload,args?.signature))
			return {ok:false,error:'endpoint-pair-request-signature-invalid'};
	}
	let wan_pair=null, wan_pair_count=0;
	for (let path in fs.glob(`${benchmark_endpoint_pair_dir()}/*.json`) ?? []) {
		let peer=json_read(path,null);
		if (peer?.status=='active' && peer.role=='wan-server' && peer.pathId=='path:lan-to-wan' &&
			benchmark_endpoint_pair_ipv4(peer.address)==peer.address && type(peer.port)=='int' && peer.port>=1 && peer.port<=65535) {
			wan_pair=peer; wan_pair_count++;
		}
	}
	if (wan_pair_count!=1) return {ok:false,error:wan_pair_count==0?'active-wan-server-pair-required':'multiple-wan-server-pairs-require-explicit-selection'};
	let session=json_read(benchmark_path(session_id),null), task=autonomy_task_read_hook ? autonomy_task_read_hook() : null, auth=authorization_record();
	let expected_state=phase=='control'?'awaiting_control':'candidate_applied', expected_stage=phase=='control'?'baseline':'candidate_measure';
	if (!session || session.executionSource!='autonomy' || session.userInitiated===true ||
		session.evaluationSemantics!='forwarding' || session.evaluationPath!='path:lan-to-wan' ||
		session.endpointStopRequested===true || session.state!=expected_state || session.autonomyTaskId==null ||
		session.companion?.requiredRole!='lan-client' || session.authorization?.grantId==null || session.authorization?.revision==null ||
		!session.rillDecision?.decisionId)
		return {ok:false,error:'paired-endpoint-session-not-eligible'};
	if (!task || task.taskId!=session.autonomyTaskId || task.benchmarkSessionId!=session_id ||
		task.authorizationGrantId!=session.authorization.grantId || task.authorizationRevision!=session.authorization.revision ||
		task.status!='waiting_endpoint' || task.stage!=expected_stage)
		return {ok:false,error:'paired-endpoint-task-binding-mismatch'};
	if (!authorization_allows_benchmark(auth,session))
		return {ok:false,error:'paired-endpoint-authorization-mismatch'};
	let phase_key=`${session_id}|${phase}`;
	for (let id in keys(benchmark_endpoint_pair_leases))
		if (benchmark_endpoint_pair_leases[id]?.expiresMonotonicMs<=now) delete benchmark_endpoint_pair_leases[id];
	if (length(keys(benchmark_endpoint_pair_leases))>=64 || benchmark_endpoint_pair_leases[phase_key])
		return {ok:false,error:'paired-endpoint-lease-already-active-or-capacity'};
	let lease_id=trimstr(read('/proc/sys/kernel/random/uuid') ?? ''), nonce=trimstr(read('/proc/sys/kernel/random/uuid') ?? '');
	if (!match(lease_id,/^[0-9a-f-]{36}$/) || !match(nonce,/^[0-9a-f-]{36}$/)) return {ok:false,error:'endpoint-pair-randomness-unavailable'};
	let lease={protocol:'pm-paired-session-lease/v1',leaseId:lease_id,pairId:pair_id,endpointId:pair.endpointId,role:pair.role,
		wanServerPairId:wan_pair.pairId,wanServerEndpointId:wan_pair.endpointId,targetHost:wan_pair.address,targetPort:wan_pair.port,
		sessionId:session_id,taskId:session.autonomyTaskId,grantId:auth.grantId,grantRevision:auth.revision,phase:phase,nonce:nonce,
		issuedMonotonicMs:now,expiresMonotonicMs:now+60000,lastLanSeenMonotonicMs:now,lastWanSeenMonotonicMs:null,
		pollCount:1,pathId:session.evaluationPath,actionId:session.actionId,
		decisionId:session.rillDecision.decisionId,topologyGeneration:session.topologyGeneration,routeIdentity:session.routeIdentity,
		capabilityHash:session.capabilityHash,goal:session.goal,workloadClass:session.workloadClass,
		budget:{durationSeconds:30,maxAggregateBitrateBps:10000000,parallel:2}};
	benchmark_endpoint_pair_leases[phase_key]={...lease};
	history('benchmark.paired-endpoint-lease-issued',{sessionId:session_id,taskId:session.autonomyTaskId,pairId:pair_id,phase:phase,expiresMonotonicMs:lease.expiresMonotonicMs});
	return {ok:true,lease:lease};
}

function benchmark_endpoint_pair_evidence_normalize(raw) {
	if (type(raw)!='object' || type(raw.endpoint)!='object' || type(raw.methodology)!='object' || type(raw.trafficBudget)!='object') return null;
	let e=raw, endpoint=e.endpoint, method=e.methodology, budget=e.trafficBudget;
	if (type(e.bitsPerSecond)!='int' && type(e.bitsPerSecond)!='double' && type(e.bitsPerSecond)!='number' &&
		!(type(e.bitsPerSecond)=='string' && match(e.bitsPerSecond,/^[0-9]+(\.[0-9]+)?$/))) return null;
	return {
		contract:e.contract,role:e.role,ok:e.ok===true,bitsPerSecond:sprintf('%.0f',+e.bitsPerSecond),
		sessionId:e.sessionId,phase:e.phase,actionId:e.actionId,pathId:e.pathId,topologyGeneration:int(e.topologyGeneration),
		routeIdentity:e.routeIdentity,capabilityHash:e.capabilityHash,
		endpoint:{host:endpoint.host,port:int(endpoint.port),reverse:endpoint.reverse===true,parallel:int(endpoint.parallel),tool:endpoint.tool},
		methodology:{host:method.host,port:int(method.port),reverse:method.reverse===true,parallel:int(method.parallel),duration:int(method.duration),
			maxAggregateBitrateBps:int(method.maxAggregateBitrateBps),streamBitrateBps:int(method.streamBitrateBps),protocol:method.protocol,
			tool:method.tool,toolVersion:method.toolVersion,latencyProbe:method.latencyProbe,latencySamples:int(method.latencySamples),
			requestedLatencySamples:int(method.requestedLatencySamples ?? 0),
			latencyIntervalMs:int(method.latencyIntervalMs),
			latencyWarmupDiscardMs:int(method.latencyWarmupDiscardMs ?? 0)},
		trafficBudget:{maxAggregateBitrateBps:int(budget.maxAggregateBitrateBps),streamBitrateBps:int(budget.streamBitrateBps),maxPayloadBytes:int(budget.maxPayloadBytes)},
		latencyMedianMs:sprintf('%.3f',+e.latencyMedianMs),latencyP95Ms:sprintf('%.3f',+e.latencyP95Ms)
	};
}

function benchmark_endpoint_pair_fail_bound_session(session_id, lease, reason) {
	let path=benchmark_path(session_id), session=json_read(path,null);
	if (!session || session.sessionId!=session_id || session.executionSource!='autonomy' ||
		session.autonomyTaskId!=lease.taskId || session.rillDecision?.decisionId!=lease.decisionId) return false;
	benchmark_fail_session(path,session_id,reason);
	if (autonomy_session_sync_hook) autonomy_session_sync_hook(session_id);
	return true;
}

function benchmark_endpoint_pair_sweep_waiting_candidates(now, failed) {
	/* The control lease is consumed when evidence is submitted, while the
	 * candidate lease is created by the next authenticated agent poll.  A
	 * killed LAN process in that gap otherwise has no lease row and would
	 * retain the applied tuning until the general confirm timeout.  Track the
	 * durable candidate session itself until a candidate lease appears. */
	let waiting=0;
	for (let path in fs.glob(`${state_dir()}/benchmarks/*.json`) ?? []) {
		let session=json_read(path,null);
		if (!session || session.state!='candidate_applied' || session.executionSource!='autonomy' ||
			session.evaluationSemantics!='forwarding' || !session.transactionId ||
			benchmark_endpoint_pair_leases[`${session.sessionId}|candidate`]) continue;
		let task=autonomy_task_read_hook ? autonomy_task_read_hook() : null;
		if (!task || task.taskId!=session.autonomyTaskId || task.benchmarkSessionId!=session.sessionId ||
			task.status!='waiting_endpoint' || task.stage!='candidate_measure') continue;
		waiting++;
		let since=session.candidateAppliedMonotonicMs;
		if (since == null || now-since<=PAIRED_LAN_SILENCE_TIMEOUT_MS) continue;
		let synthetic={sessionId:session.sessionId,taskId:session.autonomyTaskId,
			decisionId:session.rillDecision?.decisionId ?? null,phase:'candidate-gap'};
		if (benchmark_endpoint_pair_fail_bound_session(session.sessionId,synthetic,'paired-lan-endpoint-disconnected'))
			push(failed,{sessionId:session.sessionId,phase:'candidate-gap',reason:'paired-lan-endpoint-disconnected'});
	}
	return waiting;
}

function benchmark_endpoint_pair_waiting_candidate_count() {
	let count=0;
	for (let path in fs.glob(`${state_dir()}/benchmarks/*.json`) ?? []) {
		let session=json_read(path,null);
		if (!session || session.state!='candidate_applied' || session.executionSource!='autonomy' ||
			session.evaluationSemantics!='forwarding' || !session.transactionId ||
			benchmark_endpoint_pair_leases[`${session.sessionId}|candidate`]) continue;
		/* Keep the timer alive across the tiny control-submit window where
		 * the session is already candidate_applied but task reconciliation
		 * has not yet changed baseline -> candidate_measure.  Failure itself
		 * still requires the exact task binding in the sweep above. */
		count++;
	}
	return count;
}

function benchmark_endpoint_pair_disconnect_sweep() {
	let now=monotonic_ms(), failed=[];
	let waiting=benchmark_endpoint_pair_sweep_waiting_candidates(now,failed);
	for (let key in keys(benchmark_endpoint_pair_leases)) {
		let lease=benchmark_endpoint_pair_leases[key];
		if (!lease) { delete benchmark_endpoint_pair_leases[key]; continue; }
		let attestation=benchmark_endpoint_pair_attestations[key];
		/* Once both evidence signatures are present submission is synchronous.
		 * A LAN signature waiting for WAN attestation must not be killed merely
		 * because the LAN process stops polling during that handoff. */
		if (attestation?.lanSignature) {
			if (!attestation.wanSignature && now-(attestation.lanSignedMonotonicMs ?? attestation.createdMonotonicMs ?? now)>PAIRED_WAN_ATTESTATION_TIMEOUT_MS) {
				if (benchmark_endpoint_pair_fail_bound_session(lease.sessionId,lease,'paired-wan-attestation-timeout')) {
					push(failed,{sessionId:lease.sessionId,phase:lease.phase,reason:'paired-wan-attestation-timeout'});
				}
				delete benchmark_endpoint_pair_leases[key];
				delete benchmark_endpoint_pair_attestations[key];
				delete benchmark_endpoint_pair_server_jobs[key];
			}
			continue;
		}
		let lan_last=lease.lastLanSeenMonotonicMs ?? lease.issuedMonotonicMs ?? 0;
		let server=benchmark_endpoint_pair_server_jobs[key];
		let wan_last=lease.lastWanSeenMonotonicMs ?? server?.readyMonotonicMs ?? server?.dispatchedMonotonicMs ??
			server?.createdMonotonicMs ?? lease.issuedMonotonicMs ?? 0;
		let wan_stale=server && index([ 'pending', 'ready', 'measuring', 'dispatched' ], server.status) >= 0 &&
			now-wan_last>PAIRED_WAN_SILENCE_TIMEOUT_MS;
		let lan_stale=now-lan_last>PAIRED_LAN_SILENCE_TIMEOUT_MS;
		if (wan_stale || lan_stale) {
			/* When both disappear during the same window, report the WAN path
			 * only after its longer threshold has also elapsed; otherwise LAN
			 * remains the first actionable disconnected endpoint. */
			let reason=wan_stale?'paired-wan-endpoint-disconnected':'paired-lan-endpoint-disconnected';
			history('benchmark.paired-endpoint-silence',{sessionId:lease.sessionId,phase:lease.phase,
				reason:reason,lanSilenceMs:now-lan_last,wanSilenceMs:now-wan_last,
				serverStatus:server?.status ?? null,leaseId:lease.leaseId});
			if (benchmark_endpoint_pair_fail_bound_session(lease.sessionId,lease,reason)) {
				push(failed,{sessionId:lease.sessionId,phase:lease.phase,reason:reason,
					lanSilenceMs:now-lan_last,wanSilenceMs:now-wan_last,serverStatus:server?.status ?? null});
			}
			delete benchmark_endpoint_pair_leases[key];
			delete benchmark_endpoint_pair_attestations[key];
			delete benchmark_endpoint_pair_server_jobs[key];
		}
	}
	return {checked:length(keys(benchmark_endpoint_pair_leases)),waitingCandidates:benchmark_endpoint_pair_waiting_candidate_count(),
		discoveredCandidates:waiting,failed:failed};
}

benchmark_endpoint_pair_disconnect_tick = function() {
	benchmark_endpoint_pair_disconnect_timer=null;
	let result=benchmark_endpoint_pair_disconnect_sweep();
	if (length(keys(benchmark_endpoint_pair_leases)) || result.waitingCandidates>0)
		benchmark_endpoint_pair_disconnect_timer=uloop.timer(5000,function(){benchmark_endpoint_pair_disconnect_tick();});
	return result;
};

benchmark_endpoint_pair_schedule_disconnect_monitor = function() {
	if (benchmark_endpoint_pair_disconnect_timer) return;
	benchmark_endpoint_pair_disconnect_timer=uloop.timer(5000,function(){benchmark_endpoint_pair_disconnect_tick();});
};

function benchmark_endpoint_pair_submit(args) {
	let phase=args?.phase, session_id=args?.sessionId, pair_id=args?.pairId, lease_id=args?.leaseId,
		phase_key=`${session_id}|${phase}`, lease=benchmark_endpoint_pair_leases[phase_key], now=monotonic_ms();
	if (!lease || lease.leaseId!=lease_id || lease.pairId!=pair_id || lease.expiresMonotonicMs<=now)
		return {ok:false,error:'paired-endpoint-lease-invalid-or-expired'};
	delete benchmark_endpoint_pair_leases[phase_key];
	let pair_path=benchmark_endpoint_pair_path(pair_id), pair=pair_path ? json_read(pair_path,null) : null,
		session=json_read(benchmark_path(session_id),null), task=autonomy_task_read_hook ? autonomy_task_read_hook() : null, auth=authorization_record();
	let wan_path=benchmark_endpoint_pair_path(lease.wanServerPairId), wan=json_read(wan_path,null);
	if (!pair || pair.status!='active' || pair.endpointId!=lease.endpointId || pair.role!='lan-client' ||
		!wan || wan.status!='active' || wan.role!='wan-server' || wan.pathId!=lease.pathId ||
		wan.endpointId!=lease.wanServerEndpointId || wan.address!=lease.targetHost || wan.port!=lease.targetPort ||
		!session || session.endpointStopRequested===true || session.executionSource!='autonomy' || session.autonomyTaskId!=lease.taskId ||
		session.state!=(phase=='control'?'awaiting_control':'candidate_applied') ||
		session.evaluationSemantics!='forwarding' || session.evaluationPath!=lease.pathId || session.actionId!=lease.actionId ||
		session.topologyGeneration!=lease.topologyGeneration || session.routeIdentity!=lease.routeIdentity ||
		session.capabilityHash!=lease.capabilityHash || session.goal!=lease.goal ||
		stable_list_hash('workload',session.workloadClass)!=stable_list_hash('workload',lease.workloadClass) ||
		session.rillDecision?.decisionId!=lease.decisionId || session.authorization?.grantId!=lease.grantId ||
		session.authorization?.revision!=lease.grantRevision ||
		!task || task.taskId!=lease.taskId || task.benchmarkSessionId!=session_id || task.status!='waiting_endpoint' ||
		task.stage!=(phase=='control'?'baseline':'candidate_measure') ||
		!authorization_allows_benchmark(auth,session))
	{
		benchmark_endpoint_pair_fail_bound_session(session_id,lease,'paired-endpoint-submit-binding-changed');
		return {ok:false,error:'paired-endpoint-submit-binding-changed'};
	}
	let evidence=benchmark_endpoint_pair_evidence_normalize(args?.evidence);
	if (!evidence || evidence.sessionId!=session_id || evidence.phase!=phase || evidence.actionId!=lease.actionId ||
		evidence.pathId!=lease.pathId || evidence.topologyGeneration!=lease.topologyGeneration ||
		evidence.routeIdentity!=lease.routeIdentity || evidence.capabilityHash!=lease.capabilityHash ||
		evidence.endpoint?.host!=lease.targetHost || evidence.endpoint?.port!=lease.targetPort ||
		evidence.methodology?.host!=lease.targetHost || evidence.methodology?.port!=lease.targetPort)
	{
		benchmark_endpoint_pair_fail_bound_session(session_id,lease,'paired-endpoint-evidence-context-mismatch');
		return {ok:false,error:'paired-endpoint-evidence-context-mismatch'};
	}
	let payload={leaseId:lease.leaseId,pairId:lease.pairId,endpointId:lease.endpointId,sessionId:lease.sessionId,taskId:lease.taskId,
		grantId:lease.grantId,grantRevision:lease.grantRevision,phase:lease.phase,nonce:lease.nonce,decisionId:lease.decisionId,pathId:lease.pathId,
		wanServerPairId:lease.wanServerPairId,wanServerEndpointId:lease.wanServerEndpointId,targetHost:lease.targetHost,targetPort:lease.targetPort,
		actionId:lease.actionId,topologyGeneration:lease.topologyGeneration,routeIdentity:lease.routeIdentity,
		capabilityHash:lease.capabilityHash,evidence:evidence};
	if (!benchmark_endpoint_pair_verify_signature(pair,'pm-paired-evidence/v1',payload,args?.signature) ||
		!benchmark_endpoint_pair_verify_signature(wan,'pm-paired-evidence/v1',payload,args?.wanSignature)) {
		benchmark_endpoint_pair_fail_bound_session(session_id,lease,'paired-endpoint-evidence-signature-invalid');
		return {ok:false,error:'paired-endpoint-evidence-signature-invalid'};
	}
	let valid=companion_evidence_valid(evidence,session,phase);
	if (!valid.ok) {
		benchmark_endpoint_pair_fail_bound_session(session_id,lease,valid.error);
		return valid;
	}
	let result=benchmark_start_forward({phase:phase,sessionId:session_id,evidence:evidence},null,true);
	if (autonomy_session_sync_hook) autonomy_session_sync_hook(session_id);
	return result;
}


/* -------------------------------------------------------------------------
 * Companion relay transport
 *
 * Endpoints initiate every request.  The CGI boundary forwards only this
 * operation and Core authenticates each signed message against the pinned
 * Ed25519 identity.  Poll responses never grant router management access and
 * a lease remains bound to the existing session/task/grant checks.
 *
 * Wire message: a JSON object with op/pairId/challenge and operation fields,
 * plus `signature`.  The signature covers pm-paired-agent/v1 + compact JSON of
 * the same object with the final signature member removed.
 * ---------------------------------------------------------------------- */
function benchmark_endpoint_pair_agent_pair(pair_id, role) {
	let path=benchmark_endpoint_pair_path(pair_id), pair=path?json_read(path,null):null;
	if (!pair || pair.status!='active' || pair.role!=role || pair.pathId!='path:lan-to-wan' ||
		!pair.publicKeyDerB64) return null;
	return pair;
}

function benchmark_endpoint_pair_agent_verify(pair, body) {
	if (!pair || type(body)!='object') return false;
	let signature=body.signature;
	if (type(signature)!='string') return false;
	delete body.signature;
	return benchmark_endpoint_pair_verify_signature(pair,'pm-paired-agent/v1',body,signature);
}

function benchmark_endpoint_pair_agent_lease(lease_id, pair) {
	if (type(lease_id)!='string' || length(lease_id)>128 || !pair) return null;
	for (let key in keys(benchmark_endpoint_pair_leases)) {
		let lease=benchmark_endpoint_pair_leases[key];
		let owner=pair.role=='wan-server'?lease?.wanServerPairId:lease?.pairId;
		if (lease?.leaseId==lease_id && owner==pair.pairId && lease.expiresMonotonicMs>monotonic_ms()) return lease;
	}
	return null;
}

function benchmark_endpoint_pair_agent_session(session_id) {
	let session=session_id?json_read(benchmark_path(session_id),null):null;
	if (!session || session.executionSource!='autonomy' || session.userInitiated===true ||
		session.evaluationSemantics!='forwarding' || session.evaluationPath!='path:lan-to-wan' ||
		!session.autonomyTaskId || session.endpointStopRequested===true) return null;
	let task=autonomy_task_read_hook?autonomy_task_read_hook():null;
	if (!task || task.taskId!=session.autonomyTaskId || task.benchmarkSessionId!=session_id ||
		task.status!='waiting_endpoint') return null;
	let phase=session.state=='awaiting_control'?'control':(session.state=='candidate_applied'?'candidate':null);
	if (!phase || task.stage!=(phase=='control'?'baseline':'candidate_measure')) return null;
	return {session:session,task:task,phase:phase};
}

function benchmark_endpoint_pair_agent_find_job() {
	/* Polls happen every few seconds per endpoint.  Read only the task's
	 * current session instead of deserializing the bounded-but-growing
	 * benchmark history on every request. */
	let task=autonomy_task_read_hook?autonomy_task_read_hook():null;
	if (!task?.benchmarkSessionId) return null;
	return benchmark_endpoint_pair_agent_session(task.benchmarkSessionId);
}

function benchmark_endpoint_pair_agent_claim(pair, body) {
	let job=benchmark_endpoint_pair_agent_find_job();
	if (!job) return {ok:true,wait:'no-active-phase'};
	let phase_key=`${job.session.sessionId}|${job.phase}`;
	let existing=benchmark_endpoint_pair_leases[phase_key];
	if (existing && existing.expiresMonotonicMs>monotonic_ms()) {
		/* A repeated poll after a lost response must be able to resume the
		 * same bounded phase.  Only the owning LAN pair may retrieve it. */
		if (existing.pairId!=pair.pairId) return {ok:true,wait:'phase-lease-held'};
		let server=benchmark_endpoint_pair_server_jobs[phase_key];
		return {ok:true,lease:existing,serverStatus:server?.status ?? 'waiting'};
	}
	if (existing) {
		delete benchmark_endpoint_pair_leases[phase_key];
		delete benchmark_endpoint_pair_server_jobs[phase_key];
	}
	let challenge=trimstr(read('/proc/sys/kernel/random/uuid') ?? '');
	benchmark_endpoint_pair_challenges[challenge]={pairId:pair.pairId,endpointId:pair.endpointId,expiresMonotonicMs:monotonic_ms()+30000};
	let claimed=benchmark_endpoint_pair_claim({pairId:pair.pairId,sessionId:job.session.sessionId,
		phase:job.phase,challenge:challenge,signature:null},true);
	if (!claimed.ok) return claimed;
	benchmark_endpoint_pair_server_jobs[phase_key]={status:'pending',leaseId:claimed.lease.leaseId,
		createdMonotonicMs:monotonic_ms(),sessionId:job.session.sessionId,phase:job.phase};
	return {ok:true,lease:claimed.lease,serverStatus:'pending'};
}

function benchmark_endpoint_pair_agent_payload(lease, evidence) {
	let normalized=benchmark_endpoint_pair_evidence_normalize(evidence);
	if (!normalized) return {ok:false,error:'paired-endpoint-evidence-invalid'};
	let payload={leaseId:lease.leaseId,pairId:lease.pairId,endpointId:lease.endpointId,sessionId:lease.sessionId,
		taskId:lease.taskId,grantId:lease.grantId,grantRevision:int(lease.grantRevision),phase:lease.phase,nonce:lease.nonce,
		decisionId:lease.decisionId,pathId:lease.pathId,wanServerPairId:lease.wanServerPairId,
		wanServerEndpointId:lease.wanServerEndpointId,targetHost:lease.targetHost,targetPort:int(lease.targetPort),
		actionId:lease.actionId,topologyGeneration:int(lease.topologyGeneration),routeIdentity:lease.routeIdentity,
		capabilityHash:lease.capabilityHash,evidence:normalized};
	return {ok:true,payload:payload,normalized:normalized};
}

function benchmark_endpoint_pair_agent_dispatch_authorize(body) {
	let op=body?.op, pair_id=body?.pairId;
	/* challenge is common to both roles; subsequent operations are named by
	 * role.  The role itself is part of the signed challenge message. */
	let role=op=='challenge' ? body?.role :
		(index(['wan-poll','wan-ready','wan-signature'],op)>=0?'wan-server':'lan-client');
	if (index(['lan-client','wan-server'],role)<0) return {ok:false,error:'invalid-agent-role'};
	let pair=benchmark_endpoint_pair_agent_pair(pair_id,role);
	if (!pair) return {ok:false,error:'active-role-pair-required'};
	if (op=='challenge') {
		if (!benchmark_endpoint_pair_agent_verify(pair,body))
			return {ok:false,error:'endpoint-agent-signature-invalid'};
		return benchmark_endpoint_pair_challenge({pairId:pair_id},true);
	}
	let challenge=body?.challenge, pending=benchmark_endpoint_pair_challenges[challenge], now=monotonic_ms();
	if (!pending || pending.pairId!=pair_id || pending.expiresMonotonicMs<=now)
		return {ok:false,error:'endpoint-pair-challenge-invalid-or-expired'};
	/* Verify before consuming the one-use challenge. */
	if (!benchmark_endpoint_pair_agent_verify(pair,body))
		return {ok:false,error:'endpoint-agent-signature-invalid'};
	delete benchmark_endpoint_pair_challenges[challenge];
	return {ok:true,pair:pair,pairId:pair_id,now:now,op:op};
}

function benchmark_endpoint_pair_agent_dispatch_lan_poll(pair, body, now) {
	let reply=benchmark_endpoint_pair_agent_claim(pair,body);
	let claimed=reply?.lease;
	if (claimed) {
		let key=`${claimed.sessionId}|${claimed.phase}`, live=benchmark_endpoint_pair_leases[key];
		if (live && live.leaseId==claimed.leaseId) live.lastLanSeenMonotonicMs=now;
		benchmark_endpoint_pair_schedule_disconnect_monitor();
	}
	return reply;
}

function benchmark_endpoint_pair_agent_dispatch_lan_server(pair, body, op, now) {
	let lease=benchmark_endpoint_pair_agent_lease(body.leaseId,pair);
	if (!lease) return {ok:false,error:'paired-endpoint-lease-invalid-or-expired'};
	lease.lastLanSeenMonotonicMs=now;
	let key=`${lease.sessionId}|${lease.phase}`, server=benchmark_endpoint_pair_server_jobs[key];
	if (op=='lan-server-arm') {
		/* Consume a ready listener exactly once.  A failed measurement
		 * must wait for a fresh WAN process instead of reusing a
		 * one-shot iperf server that has already exited. */
		if (server?.status!='ready') return {ok:true,armed:false,serverStatus:server?.status ?? 'waiting'};
		server.status='measuring'; server.armedMonotonicMs=now;
		return {ok:true,armed:true,serverStatus:'measuring'};
	}
	return {ok:true,serverStatus:server?.status ?? 'waiting'};
}

function benchmark_endpoint_pair_agent_dispatch_lan_measurement_failed(pair, body, now) {
	let lease=benchmark_endpoint_pair_agent_lease(body.leaseId,pair);
	if (!lease) return {ok:false,error:'paired-endpoint-lease-invalid-or-expired'};
	lease.lastLanSeenMonotonicMs=now;
	let key=`${lease.sessionId}|${lease.phase}`;
	delete benchmark_endpoint_pair_leases[key];
	delete benchmark_endpoint_pair_attestations[key];
	if (benchmark_endpoint_pair_server_jobs[key]) benchmark_endpoint_pair_server_jobs[key].status='failed';
	return {ok:true,accepted:true};
}

function benchmark_endpoint_pair_agent_dispatch_lan_evidence(pair, body, now) {
	let lease=benchmark_endpoint_pair_agent_lease(body.leaseId,pair);
	if (!lease) return {ok:false,error:'paired-endpoint-lease-invalid-or-expired'};
	lease.lastLanSeenMonotonicMs=now;
	let key=`${lease.sessionId}|${lease.phase}`;
	if (benchmark_endpoint_pair_attestations[key]) return {ok:false,error:'paired-endpoint-evidence-already-submitted'};
	let prepared=benchmark_endpoint_pair_agent_payload(lease,body.evidence);
	if (!prepared.ok) return prepared;
	benchmark_endpoint_pair_attestations[key]={lease:lease,payload:prepared.payload,evidence:body.evidence,
		lanSignature:null,wanSignature:null,createdMonotonicMs:now};
	return {ok:true,payload:prepared.payload};
}

function benchmark_endpoint_pair_agent_dispatch_signature_ops(pair, pair_id, body, op, now) {
	if (op=='lan-signature') {
		let lease=benchmark_endpoint_pair_agent_lease(body.leaseId,pair), key=lease?`${lease.sessionId}|${lease.phase}`:null;
		if (lease) lease.lastLanSeenMonotonicMs=now;
		let pending=key?benchmark_endpoint_pair_attestations[key]:null;
		if (!lease || !pending || type(body.signatureForEvidence)!='string') return {ok:false,error:'evidence-intent-not-found'};
		if (!benchmark_endpoint_pair_verify_signature(pair,'pm-paired-evidence/v1',pending.payload,body.signatureForEvidence))
			return {ok:false,error:'paired-endpoint-evidence-signature-invalid'};
		pending.lanSignature=body.signatureForEvidence;
		pending.lanSignedMonotonicMs=now;
		/* The WAN still has to fetch the canonical payload and return its
		 * signature after a potentially slow measurement RPC.  Do not expire
		 * the lease at the original 60s rendezvous deadline during this handoff. */
		lease.expiresMonotonicMs=max(lease.expiresMonotonicMs,now+PAIRED_WAN_ATTESTATION_TIMEOUT_MS+30000);
		return {ok:true,accepted:true,waiting:'wan-attestation',expiresMonotonicMs:lease.expiresMonotonicMs};
	}
	let lease=benchmark_endpoint_pair_agent_lease(body.leaseId,pair), key=lease?`${lease.sessionId}|${lease.phase}`:null;
	let pending=key?benchmark_endpoint_pair_attestations[key]:null;
	if (!lease || !pending || !pending.lanSignature || type(body.signatureForEvidence)!='string')
		return {ok:false,error:'wan-evidence-intent-not-found'};
	let wan=json_read(benchmark_endpoint_pair_path(pair_id),null);
	if (!benchmark_endpoint_pair_verify_signature(wan,'pm-paired-evidence/v1',pending.payload,body.signatureForEvidence))
		return {ok:false,error:'paired-endpoint-evidence-signature-invalid'};
	let result=benchmark_endpoint_pair_submit({pairId:lease.pairId,sessionId:lease.sessionId,phase:lease.phase,
		leaseId:lease.leaseId,evidence:pending.evidence,signature:pending.lanSignature,
		wanSignature:body.signatureForEvidence});
	delete benchmark_endpoint_pair_attestations[key];
	delete benchmark_endpoint_pair_server_jobs[key];
	return {ok:result.ok===true,result:result};
}

function benchmark_endpoint_pair_agent_dispatch_wan_ops(pair, pair_id, body, op, now) {
	if (op=='wan-poll') {
		for (let key in keys(benchmark_endpoint_pair_leases)) {
			let live=benchmark_endpoint_pair_leases[key];
			if (live && live.wanServerPairId==pair_id) live.lastWanSeenMonotonicMs=now;
		}
		let selected=null;
		/* LAN evidence/signature has priority over starting another server
		 * leg.  Otherwise a slow first iperf result can cause a duplicate
		 * measurement instead of completing the existing attestation. */
		for (let key in keys(benchmark_endpoint_pair_attestations)) {
			let pending=benchmark_endpoint_pair_attestations[key];
			if (pending && pending.lanSignature && !pending.wanSignature &&
				pending.lease.wanServerPairId==pair_id && pending.lease.expiresMonotonicMs>now)
				return {ok:true,attest:{leaseId:pending.lease.leaseId,payload:pending.payload}};
		}
		for (let key in keys(benchmark_endpoint_pair_server_jobs)) {
			let job=benchmark_endpoint_pair_server_jobs[key], lease=benchmark_endpoint_pair_leases[key];
			/* A failed LAN rendezvous consumes its lease.  Such a job must not
			 * block a newer valid job for the same WAN pair. */
			if (!lease || lease.expiresMonotonicMs<=now) {
				delete benchmark_endpoint_pair_server_jobs[key];
				continue;
			}
			if (lease.wanServerPairId!=pair_id) continue;
			/* Only re-offer a job whose dispatch response may have been lost,
			 * or one that never reached ready/measuring.  A live one-shot iperf
			 * process may still be measuring or returning a large result;
			 * re-dispatching ready/measuring jobs starts a SECOND server and
			 * can race the LAN evidence and consume the attestation window. */
			if (job && (job.status=='pending' || job.status=='failed' ||
				(job.status=='dispatched' && now-(job.dispatchedMonotonicMs ?? 0)>10000))) {
				selected={key:key,job:job,lease:lease}; break;
			}
		}
		if (selected) {
			selected.job.status='dispatched'; selected.job.dispatchedMonotonicMs=now;
			let lease=selected.lease;
			return {ok:true,server:{leaseId:lease.leaseId,sessionId:lease.sessionId,phase:lease.phase,
				host:lease.targetHost,port:lease.targetPort,durationSeconds:lease.budget.durationSeconds,
				maxAggregateBitrateBps:lease.budget.maxAggregateBitrateBps}};
		}
		return {ok:true,wait:'no-active-wan-job'};
	}
	if (op=='wan-ready') {
		let lease=benchmark_endpoint_pair_agent_lease(body.leaseId,pair), key=lease?`${lease.sessionId}|${lease.phase}`:null;
		let job=key?benchmark_endpoint_pair_server_jobs[key]:null;
		if (!job || job.leaseId!=lease?.leaseId) return {ok:false,error:'wan-server-job-not-found'};
		job.status='ready'; job.readyMonotonicMs=now;
		/* The initial 60s lease covers rendezvous.  Once the WAN listener is
		 * live, allow the bounded measurement and dual-signature submission
		 * to finish without expiring between phases. */
		lease.expiresMonotonicMs=max(lease.expiresMonotonicMs,now+180000);
		return {ok:true,accepted:true,expiresMonotonicMs:lease.expiresMonotonicMs};
	}
	return {ok:false,error:'unknown-paired-agent-operation'};
}

function benchmark_endpoint_pair_agent_dispatch(body) {
	let auth=benchmark_endpoint_pair_agent_dispatch_authorize(body);
	if (auth.ok !== true || !auth.pair) return auth;
	let pair=auth.pair, pair_id=auth.pairId, op=auth.op, now=auth.now;
	if (op=='lan-poll') return benchmark_endpoint_pair_agent_dispatch_lan_poll(pair,body,now);
	if (op=='lan-server-status' || op=='lan-server-arm') return benchmark_endpoint_pair_agent_dispatch_lan_server(pair,body,op,now);
	if (op=='lan-measurement-failed') return benchmark_endpoint_pair_agent_dispatch_lan_measurement_failed(pair,body,now);
	if (op=='lan-evidence') return benchmark_endpoint_pair_agent_dispatch_lan_evidence(pair,body,now);
	if (op=='lan-signature' || op=='wan-signature') return benchmark_endpoint_pair_agent_dispatch_signature_ops(pair,pair_id,body,op,now);
	if (op=='wan-poll' || op=='wan-ready') return benchmark_endpoint_pair_agent_dispatch_wan_ops(pair,pair_id,body,op,now);
	return {ok:false,error:'unknown-paired-agent-operation'};
}


function benchmark_endpoint_pair_agent(args) {
	let raw=args?.body;
	if (type(raw)!='string' || !length(raw) || length(raw)>262144) return {ok:false,error:'invalid-agent-body'};
	let body=null;
	try { body=json(raw); } catch (e) { return {ok:false,error:'invalid-agent-json'}; }
	if (!body || type(body)!='object') return {ok:false,error:'invalid-agent-message'};
	return benchmark_endpoint_pair_agent_dispatch(body);
}

function benchmark_endpoint_claim(args) {
	let session_id=args?.sessionId, phase=args?.phase;
	if (type(session_id)!='string' || !match(session_id,/^[A-Za-z0-9_.:-]{8,128}$/) ||
		index(['control','candidate'],phase)<0) return {ok:false,error:'invalid-endpoint-claim'};
	let session=json_read(benchmark_path(session_id),null);
	if (!session || session.executionSource!='autonomy' || session.userInitiated===true ||
		session.evaluationSemantics!='local' || session.evaluationPath!='path:local-endpoint' ||
		session.endpointStopRequested===true || !session.autonomyTaskId || !session.authorization?.grantId || !session.authorization?.revision)
		return {ok:false,error:'endpoint-claim-session-not-eligible'};
	let expected_state=phase=='control'?'awaiting_control':'candidate_applied';
	if (session.state!=expected_state) return {ok:false,error:'endpoint-claim-phase-state-mismatch',state:session.state};
	let task=autonomy_task_read_hook ? autonomy_task_read_hook() : null, auth=authorization_record(), now=monotonic_ms();
	let expected_stage=phase=='control'?'baseline':'candidate_measure';
	if (!task || task.taskId!=session.autonomyTaskId || task.benchmarkSessionId!=session_id ||
		task.authorizationGrantId!=session.authorization.grantId ||
		task.authorizationRevision!=session.authorization.revision || task.status!='waiting_endpoint' || task.stage!=expected_stage)
		return {ok:false,error:'endpoint-claim-task-binding-mismatch'};
	if (!authorization_allows_benchmark(auth,session))
		return {ok:false,error:'endpoint-claim-authorization-mismatch'};
	let phase_key=`${session_id}|${phase}`;
	if (benchmark_endpoint_claimed_phases[phase_key] || benchmark_endpoint_leases[session_id])
		return {ok:false,error:'endpoint-claim-already-issued'};
	benchmark_endpoint_lease_counter++;
	let nonce=trimstr(read('/proc/sys/kernel/random/uuid') ?? '');
	if (!match(nonce,/^[0-9a-f-]{36}$/)) return {ok:false,error:'endpoint-claim-random-nonce-unavailable'};
	let binding={sessionId:session_id,taskId:task.taskId,phase:phase,grantId:auth.grantId,
		grantRevision:auth.revision,instanceId:core_instance_identity,counter:benchmark_endpoint_lease_counter,
		nonce:nonce,claimedMonotonicMs:now,expiresMonotonicMs:now+60000};
	let lease_id=sha256_json(binding);
	if (!lease_id) return {ok:false,error:'endpoint-claim-lease-id-failed'};
	binding.leaseId=lease_id;
	benchmark_endpoint_claimed_phases[phase_key]=true;
	benchmark_endpoint_leases[session_id]=binding;
	history('benchmark.endpoint-claimed',{sessionId:session_id,taskId:task.taskId,phase:phase,grantId:auth.grantId,expiresMonotonicMs:binding.expiresMonotonicMs});
	return {ok:true,leaseId:lease_id,sessionId:session_id,phase:phase,expiresMonotonicMs:binding.expiresMonotonicMs};
}

function benchmark_endpoint_submit(args) {
	let session_id=args?.sessionId, phase=args?.phase, lease_id=args?.leaseId;
	let lease=benchmark_endpoint_leases[session_id], now=monotonic_ms();
	if (!lease || lease.leaseId!=lease_id || lease.phase!=phase || lease.instanceId!=core_instance_identity ||
		lease.expiresMonotonicMs<=now) return {ok:false,error:'endpoint-submit-lease-invalid-or-expired'};
	/* Consume before any evidence validation or provider write: retries and a
	 * second RPC cannot replay an approved phase capability. */
	delete benchmark_endpoint_leases[session_id];
	let session=json_read(benchmark_path(session_id),null), task=autonomy_task_read_hook ? autonomy_task_read_hook() : null, auth=authorization_record();
	if (!session || session.endpointStopRequested===true || session.autonomyTaskId!=lease.taskId || session.executionSource!='autonomy' ||
		session.state!=(phase=='control'?'awaiting_control':'candidate_applied') ||
		!task || task.taskId!=lease.taskId || task.benchmarkSessionId!=session_id ||
		task.authorizationGrantId!=lease.grantId || task.authorizationRevision!=lease.grantRevision ||
		task.status!='waiting_endpoint' || task.stage!=(phase=='control'?'baseline':'candidate_measure') ||
		!authorization_allows_benchmark(auth,session))
		return {ok:false,error:'endpoint-submit-binding-changed'};
	if (type(args?.evidence)!='object' || args.evidence.sessionId!=session_id || args.evidence.phase!=phase)
		return {ok:false,error:'endpoint-submit-evidence-binding-mismatch'};
	history('benchmark.endpoint-evidence-submitted',{sessionId:session_id,taskId:lease.taskId,phase:phase,grantId:lease.grantId});
	let result=benchmark_start_forward({phase:phase,sessionId:session_id,evidence:args.evidence},null,true);
	if (result?.ok) delete benchmark_endpoint_claimed_phases[`${session_id}|${phase}`];
	if (autonomy_session_sync_hook) autonomy_session_sync_hook(session_id);
	return result;
}

/* ===== 10 Loopback worker 管理 (5568–5738) ===== */
/* The uloop.process resource exposes pid() as a method on the ucode build in
 * OpenWrt 25.12 and as a numeric property on older builds.  Reading the
 * property without calling it stored a function; int(function) was invalid,
 * so stop never signalled the child and the watchdog skipped every session. */
function loopback_process_pid(process) {
	if (!process) return 0;
	try {
		if (type(process.pid)=='function') return int(process.pid());
		return int(process.pid ?? 0);
	} catch (e) { return 0; }
}

function loopback_worker_pid(entry) {
	let pid=loopback_process_pid(entry?.process);
	if (pid <= 1) pid=int(entry?.pid ?? 0);
	return pid;
}

function benchmark_endpoint_worker_status() {
	let workers=[];
	for (let session_id in keys(loopback_endpoint_workers)) {
		let entry=loopback_endpoint_workers[session_id];
		push(workers,{sessionId:session_id,pid:loopback_worker_pid(entry),stopping:entry.stopping===true});
	}
	return {ok:true,workers:workers};
}

function benchmark_endpoint_cleanup() {
	let stopped=[];
	for (let path in fs.glob(`${state_dir()}/benchmarks/*.json`) ?? []) {
		let session=json_read(path,null);
		if (!session || session.executionSource!='autonomy' || session.evaluationSemantics!='local' ||
			index(['awaiting_control','candidate_applied'],session.state)<0) continue;
		let result=benchmark_stop(session.sessionId);
		push(stopped,{sessionId:session.sessionId,ok:result.ok===true,pending:result.pending===true,error:result.error ?? null});
		if (!result.ok) return {ok:false,error:'loopback-session-cleanup-failed',stopped:stopped};
	}
	return {ok:true,stopped:stopped,workers:benchmark_endpoint_worker_status().workers};
}

function loopback_endpoint_worker_stop(session_id, reason) {
	let worker=loopback_endpoint_workers[session_id];
	if (!worker) return false;
	if (worker.stopping===true) return true;
	let pid=loopback_worker_pid(worker);
	if (pid > 1) {
		let killed=run([ 'kill', '-TERM', `${pid}` ]);
		if (killed.rc!=0) return false;
	}
	worker.stopping=true; worker.stopReason=reason ?? 'cancelled';
	return true;
}
loopback_endpoint_worker_stop_hook=loopback_endpoint_worker_stop;

function loopback_endpoint_worker_exited(session_id, code) {
	/* The uloop child-exit callback and the /proc liveness watchdog can race
	 * for the same death.  Only the first observer owns cleanup. */
	let entry=loopback_endpoint_workers[session_id];
	if (!entry) return;
	let stop_requested=entry.stopping===true;
	delete loopback_endpoint_workers[session_id];
	let current=json_read(benchmark_path(session_id),null);
	/* Do not trust `code` alone: the shipped uloop process callback reports 0
	 * for a child killed by a signal (verified on OpenWrt 25.12: SIGKILL was
	 * delivered as code 0).  A worker leaving while the session is still in an
	 * active phase is therefore always an interrupted experiment, even when
	 * the reported code is 0.  Normal completion has already moved the session
	 * to a terminal state by the time the worker exits. */
	if (current && index(['awaiting_control','candidate_applied'],current.state)>=0) {
		let stopped=benchmark_stop(session_id);
		if (stopped.ok) {
			let task=autonomy_task_read_hook ? autonomy_task_read_hook() : null;
			if (task?.taskId==current.autonomyTaskId) {
				if (task.status=='stopping' && autonomy_task_finalize_endpoint_stop_hook)
					autonomy_task_finalize_endpoint_stop_hook(session_id);
				else if (index(['paused','cancelled'],task.status)<0 && autonomy_session_sync_hook)
					autonomy_session_sync_hook(session_id);
			}
		} else {
			current.state='intervention_required';
			current.result={validated:false,error:'endpoint-worker-exit-rollback-failed',rollback:'failed',detail:stopped.error ?? 'unknown'};
			current.endpointStopRequested=true;
			json_write(benchmark_path(session_id),current);
			history('benchmark.endpoint-stop-intervention-required',{sessionId:session_id,error:stopped.error ?? 'unknown'});
			let task=autonomy_task_read_hook ? autonomy_task_read_hook() : null;
			if (task?.taskId==current.autonomyTaskId && autonomy_task_save_hook) {
				task.status='intervention_required'; task.stage='restore_and_verify';
				task.summary='The local test worker stopped, but rollback could not be verified. The tuning lock remains held.';
				task.blockers=[{code:'benchmark_rollback_intervention_required'}];
				autonomy_task_save_hook(task);
			}
		}
	}
}

let loopback_worker_watchdog_timer=null;
function schedule_loopback_worker_watchdog() {
	if (loopback_worker_watchdog_timer) return;
	loopback_worker_watchdog_timer=uloop.timer(2000,function() {
		loopback_worker_watchdog_timer=null;
		let still_running=false;
		for (let session_id in keys(loopback_endpoint_workers)) {
			let entry=loopback_endpoint_workers[session_id];
			if (!entry) continue;
			let pid=loopback_worker_pid(entry);
			/* A pending spawn has no PID yet; the deferred start timer owns it. */
			if (pid <= 1) { still_running=true; continue; }
			let cmdline=fs.readfile(`/proc/${pid}/cmdline`) ?? '';
			/* Empty cmdline also covers a zombie awaiting reap.  Requiring the
			 * exact session id prevents PID reuse from hiding a dead worker. */
			if (!length(cmdline) || index(cmdline,session_id)<0) {
				history('benchmark.endpoint-worker-watchdog',{sessionId:session_id,pid:pid});
				loopback_endpoint_worker_exited(session_id,-999);
			} else still_running=true;
		}
		if (still_running) schedule_loopback_worker_watchdog();
	});
}

function loopback_endpoint_worker_spawn(session_id, entry) {
	let process=uloop.process('/usr/sbin/performance-manager-loopback-endpoint',
		[ session_id, core_instance_identity, `${run_pid()}` ], null, function(code) {
			loopback_endpoint_worker_exited(session_id,code);
		});
	if (!process) {
		if (loopback_endpoint_workers[session_id] === entry) delete loopback_endpoint_workers[session_id];
		benchmark_stop(session_id);
		let task=autonomy_task_read_hook ? autonomy_task_read_hook() : null;
		if (task?.benchmarkSessionId==session_id && task.status!='stopping' && autonomy_task_save_hook) {
			task.status='blocked'; task.stage='plan_exploration';
			task.blockers=[{code:'loopback_endpoint_worker_start_failed',reason:'loopback-worker-spawn-failed'}];
			task.summary='The local measurement worker could not start; no benchmark mutation was retained.';
			autonomy_task_save_hook(task);
		}
		return;
	}
	entry.process=process; entry.pid=loopback_process_pid(process); entry.pending=false;
	schedule_loopback_worker_watchdog();
}

function loopback_endpoint_worker_start(session_id) {
	if (loopback_endpoint_workers[session_id]) return {ok:true,alreadyRunning:true};
	if (!match(session_id ?? '', /^[A-Za-z0-9_.:-]{8,128}$/) || !core_instance_identity)
		return {ok:false,error:'invalid-loopback-worker-binding'};
	/* Spawn only after this handler returns to the uloop event loop.  Starting
	 * the worker inline let its first guard RPC (status) race the single-threaded
	 * Core while autonomy inspection was still running; on a slow/emulated host
	 * that guard exhausted its bounded retries, the worker aborted, and a valid
	 * session was stopped with no candidate mutation.  The registry entry stays
	 * pending so stop requests are honoured before the process exists. */
	let entry={process:null,pid:0,stopping:false,pending:true};
	loopback_endpoint_workers[session_id]=entry;
	uloop.timer(50,function() {
		if (loopback_endpoint_workers[session_id] !== entry) return;
		if (entry.stopping===true) {
			delete loopback_endpoint_workers[session_id];
			benchmark_stop(session_id);
			if (autonomy_session_sync_hook) autonomy_session_sync_hook(session_id);
			return;
		}
		let session=json_read(benchmark_path(session_id),null);
		if (!session || index(['awaiting_control','candidate_applied'],session.state)<0 || session.endpointStopRequested===true) {
			delete loopback_endpoint_workers[session_id];
			return;
		}
		loopback_endpoint_worker_spawn(session_id,entry);
	});
	return {ok:true,pending:true};
}

/* ===== 11 执行：apply_ring / apply_action / replay / benchmark_start (5739–6500) ===== */
function benchmark_apply_candidate(action_id, path_id, session_id, rill_decision) {
	let plan=benchmark_provider_plan_with_failure_guard(action_id, path_id);
	if (!plan.ok) return plan;
	let action=benchmark_action_contract(action_id, path_id, plan);
	let tx=tx_new(action, rill_decision ? 'benchmark-rill' : 'manual', rill_decision); tx.result={ benchmarkSessionId:session_id };
	if (!tx_save(tx)) {
		if (rill_decision) rill_binding_release_reservation(rill_decision, 'benchmark-transaction-journal-write-failed-before-mutation');
		return { ok:false, error:'transaction-journal-write-failed' };
	}
	let lock=acquire_locks(action.requiredLocks, tx.transactionId);
	if (!lock.ok) {
		tx.state='failed'; tx.result={error:'lock-conflict',detail:lock,benchmarkSessionId:session_id}; tx_save(tx);
		if (rill_decision) rill_binding_release_reservation(rill_decision, 'benchmark-transaction-lock-conflict-before-mutation');
		return {ok:false,error:'lock-conflict',transaction:tx};
	}
	tx.state='locked'; if (!tx_save(tx)) {
		release_locks(tx.requiredLocks,tx.transactionId);
		if (rill_decision) rill_binding_release_reservation(rill_decision, 'benchmark-locked-journal-write-failed-before-mutation');
		return {ok:false,error:'transaction-journal-write-failed'};
	}
	let before_health=baseline_health(path_id);
	tx.before={ benchmark:plan, health:before_health }; tx.state='snapshotted';
	if (!tx_save(tx)) {
		release_locks(tx.requiredLocks,tx.transactionId);
		if (rill_decision) rill_binding_release_reservation(rill_decision, 'benchmark-snapshot-journal-write-failed-before-mutation');
		return {ok:false,error:'transaction-journal-write-failed'};
	}
	tx.state='pending'; if (!tx_save(tx)) {
		release_locks(tx.requiredLocks,tx.transactionId);
		if (rill_decision) rill_binding_release_reservation(rill_decision, 'benchmark-pending-marker-write-failed-before-mutation');
		return {ok:false,error:'pending-marker-write-failed'};
	}
	if (rill_decision && !rill_execution_mark_mutation_started(rill_decision)) {
		tx.state='failed'; tx.result={error:'rill-mutation-journal-write-failed',benchmarkSessionId:session_id}; tx_save(tx);
		release_locks(tx.requiredLocks,tx.transactionId); return {ok:false,error:'rill-mutation-journal-write-failed',transaction:tx};
	}
	let candidate_value=plan.kind == 'governor' ? 'candidate' : plan.candidate;
	let restore_value=plan.kind == 'governor' ? 'before' : plan.before;
	let ap=benchmark_provider_apply(plan, candidate_value);
	if (ap.rc != 0) {
		/* Provider application may have partially changed a multi-value target
		 * (for example per-CPU governors, or a UCI delta before firewall reload).
		 * Always attempt exact snapshot restoration before releasing the lock. */
		benchmark_provider_record_apply_failure(plan,'apply-failed',ap.out ?? '');
		let rr=benchmark_provider_restore_snapshot(plan), restored=rr.rc == 0;
		tx.verification={readBack:'apply-failed',healthRegression:'not-evaluated',rollbackReadBack:restored?'pass':'fail',commitConfirm:'not_armed'};
		tx.state=restored?'rolled_back':'failed'; tx.result={error:'apply-failed',output:ap.out,rollback:restored?(rr.alreadyAtSnapshot?'already-at-snapshot':'restored'):'failed',rollbackOutput:rr.out ?? '',benchmarkSessionId:session_id};
		tx_save(tx); if (rill_decision) rill_execution_finalize_without_outcome(rill_decision, restored ? 'retired-restored-after-failure' : 'intervention-required', 'benchmark-provider-apply-failed', { rollback: restored ? 'exact' : 'failed' }); release_locks(tx.requiredLocks,tx.transactionId); return {ok:false,error:'apply-failed',rollback:restored?'restored':'failed',transaction:tx};
	}
	tx.state='applied'; tx.applied={ benchmark:plan, candidate:plan.candidate, benchmarkSessionId:session_id };
	if (!tx_save(tx)) {
		let rr=benchmark_provider_restore_snapshot(plan), restored=rr.rc == 0;
		tx.verification.rollbackReadBack=restored?'pass':'fail'; tx.state=restored?'rolled_back':'failed'; tx.result={error:'transaction-journal-write-failed-after-apply',rollback:restored?'restored':'failed',benchmarkSessionId:session_id}; tx_save(tx);
		if (rill_decision) rill_execution_finalize_without_outcome(rill_decision, restored ? 'retired-restored-after-failure' : 'intervention-required', 'benchmark-post-apply-journal-failed', { rollback: restored ? 'exact' : 'failed' }); release_locks(tx.requiredLocks,tx.transactionId); return {ok:false,error:'transaction-journal-write-failed-after-apply',rollback:restored?'restored':'failed',transaction:tx};
	}
	let matches=benchmark_provider_matches(plan, candidate_value);
	let hcmp=compare_health(before_health, baseline_health(path_id));
	if (!matches || !hcmp.pass) {
		let rr=benchmark_provider_restore_snapshot(plan);
		let restored=rr.rc == 0;
		tx.verification={readBack:matches?'pass':'fail',healthRegression:hcmp.pass?'none':hcmp.failures,rollbackReadBack:restored?'pass':'fail',commitConfirm:'not_required'};
		tx.state=restored?'rolled_back':'failed'; tx.result={error:'verification-failed',rollback:restored?'restored':'failed',benchmarkSessionId:session_id}; tx_save(tx); if (rill_decision) rill_execution_finalize_without_outcome(rill_decision, restored ? 'retired-restored-after-failure' : 'intervention-required', 'benchmark-verification-failed', { rollback: restored ? 'exact' : 'failed' }); release_locks(tx.requiredLocks,tx.transactionId);
		return {ok:false,error:'verification-failed',transaction:tx};
	}
	tx.state='verified'; tx.verification={readBack:'pass',healthRegression:'none',commitConfirm:'pending'}; tx.result={benchmarkSessionId:session_id};
	if (!tx_save(tx)) {
		let rr=benchmark_provider_restore_snapshot(plan), restored=rr.rc == 0;
		tx.verification.rollbackReadBack=restored?'pass':'fail'; tx.state=restored?'rolled_back':'failed'; tx.result={error:'transaction-journal-write-failed-after-verify',rollback:restored?'restored':'failed',benchmarkSessionId:session_id}; tx_save(tx);
		if (rill_decision) rill_execution_finalize_without_outcome(rill_decision, restored ? 'retired-restored-after-failure' : 'intervention-required', 'benchmark-post-verify-journal-failed', { rollback: restored ? 'exact' : 'failed' }); release_locks(tx.requiredLocks,tx.transactionId); return {ok:false,error:'transaction-journal-write-failed-after-verify',rollback:restored?'restored':'failed'};
	}
	let armed=arm_commit_confirm(tx, max(15,int_cfg('benchmark.candidate_timeout_seconds',120))*1000);
	if (!armed.ok) { rollback_transaction(tx.transactionId,'benchmark-arm-failed'); return {ok:false,error:armed.error}; }
	return { ok:true, transaction:tx, plan:plan };
}

let core_payload_fingerprint_cache = null;
function core_payload_fingerprint() {
	if (core_payload_fingerprint_cache) return core_payload_fingerprint_cache;
	let result=run([ 'sha256sum', '/usr/sbin/performance-manager.uc' ]);
	let m=result.rc==0?match(result.out ?? '',/^([a-fA-F0-9]{64})\s/):null;
	core_payload_fingerprint_cache=m?lc(m[1]):null;
	return core_payload_fingerprint_cache;
}

function benchmark_context(path_id, masked_keys) {
	let caps=capabilities(), topo=topology(), path=primary_path(path_id);
	/* Blocker B: fastpath sessions verify the live nft ruleset via expected
	 * delta (nft_comparable) and therefore exclude the nft row from the raw
	 * fingerprint; everything else must match exactly.  The snapshot is stored
	 * on the session so the candidate leg can compute the structural delta. */
	let fastpath = index(masked_keys ?? [], 'fastpath-expected-delta') >= 0;
	/* The snapshot is stored on the session as the control leg of a structural
	 * delta, so it must describe the ruleset as it is right now - never a
	 * cached copy. */
	let nft = nft_snapshot(true);
	return {
		capabilityHash:capability_hash(caps), topologyGeneration:topology_generation,
		routeIdentity:path?.routeIdentity ?? 'unresolved', routeProvider:path?.routeProvider ?? null,
		integrationState:integration_state(), integrationFingerprint:integration_fingerprint(masked_keys, fastpath ? null : nft),
		corePayloadSha256:core_payload_fingerprint(),
		nftSnapshot:nft,
		workloadClass:path?.workloadClass ?? [ 'plain_forwarding' ], goal:goal()
	};
}

function rill_action_descriptor(action_id) {
	if (action_id == 'pm.noop')
		return { exists: true, kind: 'noop', authority: 'advisory-only', executionAuthority: 'none', executionPath: 'none', mutation: false, action: { id: 'pm.noop', risk: 'none', available: true } };
	for (let action in candidate_actions())
		if (smart_candidate_identity(action) == action_id)
			return { exists: true, kind: 'safe-direct', authority: 'advisory-only', executionAuthority: 'safe-direct', executionPath: 'apply', action: action };
	for (let action in benchmark_catalog()) if (action.status != 'blocked') {
		for (let path_id in action.evaluationPaths ?? []) {
			let plan = benchmark_provider_plan_with_failure_guard(action.id, path_id);
			if (!plan.ok) continue;
			let candidate = benchmark_action_contract(action.id, path_id, plan);
			if (smart_candidate_identity(candidate) == action_id)
				return { exists: true, kind: 'benchmark', authority: 'advisory-only', executionAuthority: 'benchmark', executionPath: 'benchmark_start', action: candidate };
		}
	}
	return null;
}

function rill_available_actions(mode) {
	let out = [ { id: 'pm.noop', applyScope: 'none', applyTarget: null, evaluationPaths: [], risk: 'none', authority: 'advisory-only', executionAuthority: 'none', executionPath: 'none', mutation: false, actionFamily: 'noop', available: true } ];
	for (let a in candidate_actions()) {
		push(out, { id: smart_candidate_identity(a), actionId: a.id, applyScope: a.applyScope, applyTarget: a.applyTarget, evaluationPaths: a.evaluationPaths, risk: a.risk, authority: 'advisory-only', executionAuthority: 'safe-direct', executionPath: 'apply', mutation: true, actionFamily: smart_action_family(a.id), available: true });
	}
	/* Conservative ranking is deliberately scoped before the Runtime call:
	 * benchmark-only actions cannot win a conservative decision by accident. */
	if (mode == 'conservative') return out;
	/* Smart Autopilot names one exact action/target pair.  Ranking anything
	 * outside that grant produces a decision the controller must reject as
	 * incompatible, leaving the task waiting forever; keep the advisory set
	 * scoped to what the current grant can actually authorize.  The Core still
	 * re-checks the full authorization before any side effect. */
	let autopilot_grant = null;
	{
		let row = authorization_record();
		if (row?.status == 'active' && row.bootId == boot_id() && row.mode == 'smart_autopilot' &&
			(row.expiresMonotonicMs ?? 0) > monotonic_ms()) autopilot_grant = row;
	}
	for (let b in benchmark_catalog()) {
		if (b.status == 'blocked') continue;
		for (let path_id in b.evaluationPaths ?? []) {
			/* Advice must stay executable: never let Rill rank a benchmark action
			 * whose semantic path has no trusted endpoint. Otherwise autonomy is
			 * steered to an untestable forwarding action and stalls on the
			 * endpoint capability gate even though local actions are available. */
			let endpoint = benchmark_endpoint_capability(b.evaluationSemantics, path_id);
			if (!endpoint.ok) continue;
			let plan = benchmark_provider_plan_with_failure_guard(b.id, path_id);
			if (!plan.ok) continue;
			let candidate = benchmark_action_contract(b.id, path_id, plan);
			/* Autopilot grants name the provider resource (or its stable target
			 * ref), which is exactly what benchmark_start checks.  The contract's
			 * applyTarget is a scope label ('system:kernel'), not that resource. */
			let grant_target = plan.targetRef?.stableId ?? plan.resource;
			if (autopilot_grant && (index(autopilot_grant.actionIds ?? [], candidate.id) < 0 ||
				index(autopilot_grant.targetRefs ?? [], grant_target) < 0)) continue;
			push(out, { id: smart_candidate_identity(candidate), actionId: candidate.id, applyScope: candidate.applyScope, applyTarget: candidate.applyTarget, evaluationPaths: candidate.evaluationPaths, risk: candidate.risk, authority: 'advisory-only', executionAuthority: 'benchmark', executionPath: 'benchmark_start', mutation: true, actionFamily: smart_action_family(candidate.id), available: true });
		}
	}
	return out;
}

function rill_advisory_get() {
	/* Latest valid advisory for UI display.  Invalidated on ANY drift
	 * (topology generation, route identity, integration fingerprint, goal) or
	 * on action disappearance / decision TTL expiry — fail-closed: a stale
	 * advisory is never surfaced as if it were current.  This definition is
	 * deliberately after rill_available_actions(): raw ucode resolves callees
	 * at definition time and the shipped daemon has no source transformation. */
	if (!rill_advisory) return null;
	let a = rill_advisory;
	if (monotonic_ms() > a.expiresMonotonicMs) { rill_advisory = null; return null; }
	if ((a.selectorMode ?? null) != active_selector_mode()) { rill_advisory = null; return null; }
	let topo = topology();
	if ((a.topologyGeneration ?? null) != topology_generation) { rill_advisory = null; return null; }
	let scope_paths = [];
	for (let candidate in rill_available_actions(a.selectorMode)) for (let path_id in candidate.evaluationPaths ?? []) push_unique(scope_paths, path_id);
	let scope = rill_context_scope(length(scope_paths) ? scope_paths : topo.paths);
	if (a.pathScope && (a.pathScope.pathId != scope.pathId || a.pathScope.routeIdentity != scope.routeIdentity)) { rill_advisory = null; return null; }
	if ((a.integrationFingerprint ?? '') != integration_fingerprint([], nft_snapshot())) { rill_advisory = null; return null; }
	if ((a.goal ?? '') != goal()) { rill_advisory = null; return null; }
	if (rill_binding_peek(a.decisionId) == null) { rill_advisory = null; return null; }
	return a;
}

function rill_context_key_observe() {
	let caps = capabilities(), topo = topology(), actions = rill_available_actions(active_selector_mode()), paths = [];
	for (let action in actions) for (let path_id in action.evaluationPaths ?? []) push_unique(paths, path_id);
	let scope = rill_context_scope(length(paths) ? paths : topo.paths);
	return rill_context_key_build(cfg('main.profile','recommended'), capability_hash(caps), topology_generation,
		scope.pathId, scope.routeIdentity, workload_for_paths(paths), integration_fingerprint([], nft_snapshot()), goal());
}


function apply_ring_preflight(action, options) {
	options = options ?? {};
	let ref = resolve_target(action.applyTarget);
	if (!ref) { if (options.rillDecision) rill_binding_release_reservation(options.rillDecision,'target-unresolved-before-mutation'); return { ok: false, error: 'target-unresolved' }; }
	let comp = compatibility(action.id, ref, action.evaluationPaths?.[0]);
	if (!comp.allowed) { if (options.rillDecision) rill_binding_release_reservation(options.rillDecision,'compatibility-blocked-before-mutation'); return { ok: false, error: 'compatibility-blocked', compatibility: comp }; }
	return { ok: true, ref: ref };
}

function apply_ring_begin_transaction(action, options) {
	let tx = options.transaction ?? tx_new(action, options.executionSource ?? 'manual', options.rillDecision ?? null);
	if (!tx_save(tx)) {
		if (tx.rillDecision) rill_binding_release_reservation(tx.rillDecision, 'transaction-journal-write-failed');
		return { ok: false, error: 'transaction-journal-write-failed' };
	}
	let lock = acquire_locks(action.requiredLocks, tx.transactionId);
	if (!lock.ok) {
		tx.state = 'failed'; tx.result = { error: 'lock-conflict', detail: lock }; tx_save(tx);
		if (tx.rillDecision) rill_binding_release_reservation(tx.rillDecision, 'lock-conflict-before-mutation');
		return { ok: false, transaction: tx };
	}
	tx.state = 'locked'; if (!tx_save(tx)) {
		release_locks(tx.requiredLocks, tx.transactionId);
		if (tx.rillDecision) rill_binding_release_reservation(tx.rillDecision, 'locked-journal-write-failed-before-mutation');
		return { ok: false, error: 'transaction-journal-write-failed' };
	}
	return { ok: true, tx: tx };
}

function apply_ring_snapshot(tx, ref) {
	let before_health = baseline_health();
	let snap = ring_snapshot(ref);
	if (!snap) {
		tx.state = 'failed'; tx.result = { error: 'snapshot-failed' }; tx_save(tx); release_locks(tx.requiredLocks, tx.transactionId);
		if (tx.rillDecision) rill_binding_release_reservation(tx.rillDecision, 'snapshot-failed-before-mutation');
		return { ok: false, transaction: tx };
	}
	tx.before = { ring: snap, health: before_health, targetRef: ref };
	tx.state = 'snapshotted'; if (!tx_save(tx)) {
		release_locks(tx.requiredLocks, tx.transactionId);
		if (tx.rillDecision) rill_binding_release_reservation(tx.rillDecision, 'snapshot-journal-write-failed-before-mutation');
		return { ok: false, error: 'transaction-journal-write-failed' };
	}
	tx.state = 'pending';
	if (!tx_save(tx)) {
		tx.state = 'failed'; tx.result = { error: 'pending-marker-write-failed' }; tx_save(tx); release_locks(tx.requiredLocks, tx.transactionId);
		if (tx.rillDecision) rill_binding_release_reservation(tx.rillDecision, 'pending-marker-write-failed-before-mutation');
		return { ok: false, transaction: tx };
	}
	return { ok: true, snap: snap, before_health: before_health };
}

function apply_ring_apply(action, tx, ref, snap) {
	let ap = ring_apply(ref, action.params);
	if (ap.rc != 0) {
		let restore = ring_restore(ref, snap), restored = restore.rc == 0 && ring_matches(ref, snap);
		tx.state = restored ? 'rolled_back' : 'failed'; tx.verification.rollbackReadBack = restored ? 'pass' : 'fail';
		tx.result = { error: 'apply-failed', output: ap.out, rollback: restored ? 'restored' : 'failed' }; tx_save(tx);
		smart_record_action_event(tx.rillDecision?.contextKey ?? rill_context_key_observe(), smart_candidate_identity(action), restored ? 'rollback' : 'failure');
		if (tx.rillDecision) rill_execution_finalize_without_outcome(tx.rillDecision, restored ? 'retired-restored-after-failure' : 'intervention-required', 'safe-direct-apply-failed', { rollback: restored ? 'exact' : 'failed' });
		release_locks(tx.requiredLocks, tx.transactionId);
		return { ok: false, transaction: tx };
	}
	tx.state = 'applied'; tx.applied = action.params;
	if (!tx_save(tx)) {
		let restore=ring_restore(ref,snap), restored=restore.rc == 0 && ring_matches(ref,snap);
		tx.verification.rollbackReadBack=restored?'pass':'fail'; tx.state=restored?'rolled_back':'failed'; tx.result={error:'transaction-journal-write-failed-after-apply',rollback:restored?'restored':'failed'};
		tx_save(tx); if (tx.rillDecision) rill_execution_finalize_without_outcome(tx.rillDecision, restored ? 'retired-restored-after-failure' : 'intervention-required', 'safe-direct-post-apply-journal-failed', { rollback: restored ? 'exact' : 'failed' });
		release_locks(tx.requiredLocks,tx.transactionId); return {ok:false,error:'transaction-journal-write-failed-after-apply',transaction:tx};
	}
	return { ok: true };
}

function apply_ring_verify(action, options, tx, ref, snap, before_health) {
	let after_ring = ring_snapshot(ref);
	let after_health = baseline_health();
	let hcmp = compare_health(before_health, after_health);
	let readback = after_ring &&
		(action.params.rxFloor == null || after_ring.rxCurrent >= action.params.rxFloor) &&
		(action.params.txFloor == null || after_ring.txCurrent >= action.params.txFloor);
	let link = link_ok(ref);
	if (!readback || !link || !hcmp.pass) {
		let restore = ring_restore(ref, snap);
		let restored = restore.rc == 0 && ring_matches(ref, snap);
		tx.verification = { readBack: readback ? 'pass' : 'fail', link: link ? 'pass' : 'fail', healthRegression: hcmp.pass ? 'none' : hcmp.failures, rollbackReadBack: restored ? 'pass' : 'fail', commitConfirm: 'not_required' };
		 tx.state = restored ? 'rolled_back' : 'failed';
		tx.result = { error: 'verification-failed', rollback: restored ? 'restored' : 'failed', rollbackOutput: restore.out ?? '' };
		smart_record_action_event(tx.rillDecision?.contextKey ?? rill_context_key_observe(), smart_candidate_identity(action), restored ? 'rollback' : 'failure');
		if (!tx_save(tx)) {
			if (tx.rillDecision) rill_execution_finalize_without_outcome(tx.rillDecision, restored ? 'retired-restored-after-failure' : 'intervention-required', 'safe-direct-verification-terminal-journal-failed', { rollback: restored ? 'exact' : 'failed' });
			release_locks(tx.requiredLocks,tx.transactionId); return {ok:false,error:'transaction-terminal-journal-write-failed',transaction:tx};
		}
		if (!options.runtimeOnly && restored && tx.rillDecision)
			rill_execution_finalize_without_outcome(tx.rillDecision, 'retired-no-valid-outcome', 'no-controlled-ab-evidence', { measurementClass: 'health_only', ownerState: 'rolled_back' });
		release_locks(tx.requiredLocks, tx.transactionId);
		(options.runtimeOnly ? runtime_history : history)(restored ? 'transaction.rollback' : 'transaction.rollback_failed', tx);
		return { ok: false, transaction: tx };
	}
	tx.verification = { readBack: 'pass', link: 'pass', healthRegression: 'none', commitConfirm: action.requiresCommitConfirm ? 'pending' : 'not_required' };
	tx.state = 'verified'; tx.result = { ring: after_ring };
	if (!tx_save(tx)) {
		let restore = ring_restore(ref, snap);
		let restored = restore.rc == 0 && ring_matches(ref, snap);
		tx.state = restored ? 'rolled_back' : 'failed'; tx.result = { error: 'transaction-journal-write-failed', rollback: restored ? 'restored' : 'failed' };
		smart_record_action_event(tx.rillDecision?.contextKey ?? rill_context_key_observe(), smart_candidate_identity(action), restored ? 'rollback' : 'failure');
		tx_save(tx); if (tx.rillDecision) rill_execution_finalize_without_outcome(tx.rillDecision, restored ? 'retired-restored-after-failure' : 'intervention-required', 'safe-direct-verification-journal-failed', { rollback: restored ? 'exact' : 'failed' });
		release_locks(tx.requiredLocks, tx.transactionId); return { ok: false, transaction: tx };
	}
	return { ok: true, after_ring: after_ring };
}

function apply_ring_commit(action, options, tx, ref, snap, after_ring) {
	if (action.requiresCommitConfirm) {
		let armed = arm_commit_confirm(tx, max(5, int_cfg('main.commit_confirm_seconds', 30)) * 1000);
		if (!armed.ok) { rollback_transaction(tx.transactionId, 'commit-confirm-arm-failed'); return { ok: false, error: armed.error, transaction: tx }; }
		return { ok: true, awaitingConfirm: true, transaction: tx };
	}
	if (!options.skipPersistence && !persist_ring_policy(ref, action.params, tx.transactionId, snap, after_ring)) {
		let restore = ring_restore(ref, snap);
		let restored = restore.rc == 0 && ring_matches(ref, snap);
		tx.verification.rollbackReadBack = restored ? 'pass' : 'fail';
		tx.state = restored ? 'rolled_back' : 'failed';
		tx.result = { error: 'persistence-failed', rollback: restored ? 'restored' : 'failed' };
		smart_record_action_event(tx.rillDecision?.contextKey ?? rill_context_key_observe(), smart_candidate_identity(action), restored ? 'rollback' : 'failure');
		tx_save(tx); if (tx.rillDecision) rill_execution_finalize_without_outcome(tx.rillDecision, restored ? 'retired-restored-after-failure' : 'intervention-required', 'safe-direct-persistence-failed', { rollback: restored ? 'exact' : 'failed' }); release_locks(tx.requiredLocks, tx.transactionId);
		history(restored ? 'transaction.rollback' : 'transaction.rollback_failed', tx);
		return { ok: false, transaction: tx };
	}
	tx.state = 'committed'; tx.result = { ring: after_ring };
	smart_record_action_event(tx.rillDecision?.contextKey ?? rill_context_key_observe(), smart_candidate_identity(action), 'success');
	if (!tx_save(tx)) {
		/* Do not report success if terminal journal/pending-marker cleanup failed.
		 * For PM-owned policy writes, restore both runtime and policy ownership. */
		let policy=json_read(ring_policy_path(ref.stableId),null); if (policy?.ownerTransactionId == tx.transactionId) fs.unlink(ring_policy_path(ref.stableId));
		let restore=ring_restore(ref,snap), restored=restore.rc == 0 && ring_matches(ref,snap);
		tx.state=restored?'rolled_back':'failed'; tx.result={error:'commit-journal-write-failed',rollback:restored?'restored':'failed'}; tx.verification.rollbackReadBack=restored?'pass':'fail'; tx_save(tx);
		cancel_tx_timer(tx.transactionId); if (tx.rillDecision) rill_execution_finalize_without_outcome(tx.rillDecision, restored ? 'retired-restored-after-failure' : 'intervention-required', 'safe-direct-commit-journal-failed', { rollback: restored ? 'exact' : 'failed' }); release_locks(tx.requiredLocks,tx.transactionId); history(restored?'transaction.rollback':'transaction.rollback_failed',tx); return {ok:false,error:'commit-journal-write-failed',transaction:tx};
	}
	if (!options.runtimeOnly && tx.rillDecision)
		rill_execution_finalize_without_outcome(tx.rillDecision, 'retired-no-valid-outcome', 'no-controlled-ab-evidence', { measurementClass: 'health_only', ownerState: 'committed' });
	cancel_tx_timer(tx.transactionId); release_locks(tx.requiredLocks, tx.transactionId);
	(options.runtimeOnly ? runtime_history : history)('transaction.commit', tx);
	return { ok: true, transaction: tx };
}

function apply_ring(action, options) {
	options = options ?? {};
	let pre = apply_ring_preflight(action, options);
	if (pre.ok !== true) return pre;
	let ref = pre.ref;
	let guard = system_guard();
	if (!guard.pass) { if (options.rillDecision) rill_binding_release_reservation(options.rillDecision,'health-guard-blocked-before-mutation'); return { ok: false, error: 'health-guard-blocked', guard: guard }; }
	let begun = apply_ring_begin_transaction(action, options);
	if (begun.ok !== true) return begun;
	let tx = begun.tx;
	let snapshotted = apply_ring_snapshot(tx, ref);
	if (snapshotted.ok !== true) return snapshotted;
	let snap = snapshotted.snap, before_health = snapshotted.before_health;
	if (tx.rillDecision && !rill_execution_mark_mutation_started(tx.rillDecision)) {
		tx.state='failed'; tx.result={error:'rill-mutation-journal-write-failed'}; tx_save(tx); release_locks(tx.requiredLocks,tx.transactionId);
		rill_binding_release_reservation(tx.rillDecision, 'mutation-journal-write-failed-before-mutation');
		return {ok:false,error:'rill-mutation-journal-write-failed',transaction:tx};
	}
	let applied = apply_ring_apply(action, tx, ref, snap);
	if (applied.ok !== true) return applied;
	let verified = apply_ring_verify(action, options, tx, ref, snap, before_health);
	if (verified.ok !== true) return verified;
	return apply_ring_commit(action, options, tx, ref, snap, verified.after_ring);
}


function smart_selector_context_for_mode(mode) {
	mode = mode == 'assisted' || mode == 'conservative' ? mode : active_selector_mode();
	let caps = capabilities(), topo = topology(), integ = integration_fingerprint([], nft_snapshot()), actions = rill_available_actions(mode), scope_paths = [];
	for (let action in actions) for (let path_id in action.evaluationPaths ?? []) push_unique(scope_paths, path_id);
	let scope = rill_context_scope(length(scope_paths) ? scope_paths : topo.paths);
	if (scope.ok === false) return { ok: false, error: scope.error };
	return {
		profile: cfg('main.profile', 'recommended'), pathId: scope.pathId, workloadClass: workload_for_paths(scope_paths), integrationState: integration_state(),
		contextKey: rill_context_key_build(cfg('main.profile','recommended'), capability_hash(caps), topology_generation,
			scope.pathId, scope.routeIdentity, workload_for_paths(scope_paths), integ, goal()),
		goal: goal(), selectorMode: mode, pathScope: scope, topologyGeneration: topology_generation, routeIdentity: scope.routeIdentity,
		integrationFingerprint: integ
	};
}

function smart_selector_context() {
	return smart_selector_context_for_mode(active_selector_mode());
}

function apply_action(msg) {
	let action_id = msg?.actionId;
	let descriptor = rill_action_descriptor(action_id), a = descriptor?.action ?? null;
	if (!a && action_id == 'nic.ring.floor') a = find_action(action_id, msg?.target);
	if (a?.id == 'nic.ring.floor') {
		if (msg?.target != null && a.applyTarget != msg.target) return { ok: false, error: 'target-mismatch' };
		if (!a) return { ok: false, error: 'no-legal-candidate' };
		let source = msg?.executionSource ?? 'manual', frozen = null, tx = null;
		if (source == 'rill-advisory') {
			let current = smart_selector_context();
			if (current.ok === false) return { ok: false, error: current.error };
			let candidate_id = smart_candidate_identity(a);
			let exact = rill_binding_context_check(msg?.decisionId, candidate_id, current, current.goal);
			if (!exact.ok) return { ok: false, error: exact.error, contextMismatches: exact.mismatches };
			tx = tx_new(a, source, null);
			frozen = rill_binding_reserve(msg?.decisionId, candidate_id, 'safe-direct', 'transaction', tx.transactionId);
			if (!frozen) return { ok: false, error: 'rill-decision-already-reserved' };
			tx.rillDecision = frozen;
		} else if (source != 'manual' || msg?.decisionId != null) {
			return { ok: false, error: 'invalid-execution-source' };
		}
		return apply_ring(a, { executionSource: source, rillDecision: frozen, transaction: tx });
	}
	return { ok: false, error: 'action-not-allowlisted-for-direct-apply', actionId: action_id };
}

function replay_policies(reason) {
	let results = [];
	for (let p in fs.glob(`${persist_dir()}/policies/*.json`) ?? []) {
		let pol = json_read(p, null);
		if (!pol || pol.owner != 'performance_manager' || pol.actionId != 'nic.ring.floor') continue;
		if (reason && length(pol.reapplyTriggers ?? []) && index(pol.reapplyTriggers, reason) < 0 && reason != 'manual') continue;
		let ref = resolve_target(pol.targetRef.stableId);
		if (!ref) { push(results, { policy: pol.actionId, target: pol.targetRef.stableId, status: 'unresolved' }); continue; }
		let ring = ethtool_ring(ref.runtimeName);
		if (!ring) { push(results, { policy: pol.actionId, target: ref.stableId, status: 'capability-missing' }); continue; }
		/* Blocker 4: cede-on-live-drift.  If the value PM left is no longer
		 * present (user/external changed it), replay must NOT overwrite that
		 * live change.  Relinquish ownership instead of reapplying. */
		let owned_ring = pol?.runtimeLease?.ownedRing ?? null;
		if (owned_ring && !ring_matches(ref, owned_ring)) {
			pol.ownershipRelinquished = { reason: 'live-drift', atMonotonicMs: monotonic_ms(), driftRing: ring_snapshot(ref), ownedRing: owned_ring };
			pol.owner = 'external';
			json_write(p, pol);
			push(results, { policy: pol.actionId, target: ref.stableId, status: 'ceded-live-drift' });
			continue;
		}
		let params = pol.params ?? {};
		let need = (params.rxFloor != null && ring.rxCurrent < params.rxFloor) || (params.txFloor != null && ring.txCurrent < params.txFloor);
		if (!need) { push(results, { policy: pol.actionId, target: ref.stableId, status: 'already-satisfied' }); continue; }
		let eval_paths=[];
		for (let path in topology().paths ?? []) if (path.id != 'path:local-endpoint' && index(path.targetRefs ?? [],ref.stableId)>=0) push_unique(eval_paths,path.id);
		if (!length(eval_paths)) { push(results,{policy:pol.actionId,target:ref.stableId,status:'path-unresolved'}); continue; }
		let a = {
			id: 'nic.ring.floor', applyScope: 'device', applyTarget: ref.stableId, affectedTargets: [ref.stableId],
			affectedPaths: eval_paths, evaluationPaths: eval_paths, workloadClass: workload_for_paths(eval_paths),
			params: params, risk: 'safe', requiresBenchmark: false, persistenceClass: 'pm_policy_replay',
			commitPolicy: 'policy_replay_on_accept', reapplyTriggers: pol.reapplyTriggers, requiredLocks: [`netdev:${ref.stableId}`],
			requiresCommitConfirm: false, requiresLinkVerification: true
		};
		let before=ring_snapshot(ref), r = apply_ring(a, { skipPersistence: true, runtimeOnly: true });
		if (r.ok) {
			let owned=ring_snapshot(ref);
			pol.targetRef=ref; pol.schemaVersion=2; pol.runtimeLease={bootId:boot_id(),runtimeName:ref.runtimeName,topologyGeneration:topology_generation,beforeRing:before,ownedRing:owned};
			if (!json_write(p,pol)) {
				let rr=ring_restore(ref,before), restored=rr.rc==0 && ring_matches(ref,before);
				push(results,{policy:pol.actionId,target:ref.stableId,status:'lease-persist-failed',rollback:restored?'restored':'failed'}); continue;
			}
		}
		push(results, { policy: pol.actionId, target: ref.stableId, status: r.ok ? 'reapplied' : 'failed', detail: r.error ?? null });
	}
	return results;
}

function benchmark_start_verify_context(session, phase, sid) {
	/* Every phase re-verifies the FULL frozen context, not only capability
	 * and topology: integration runtime/config fingerprint and workload
	 * class are part of the A/B attribution and must not drift. */
	let nowctx=benchmark_context(session.evaluationPath, benchmark_masked_keys(session.actionId));
	let workload_drift=stable_list_hash('workload',nowctx.workloadClass) != stable_list_hash('workload',session.workloadClass);
	let goal_drift=nowctx.goal != session.goal;
	/* Blocker B: fastpath sessions verify the live nft ruleset by expected
	 * delta — the candidate may toggle EXACTLY the PM flowtable/flow-rule
	 * and nothing else (unrelated flowtable/rule changes fail closed). */
	let nft_drift=false, nft_cmp=null;
	if (index(benchmark_masked_keys(session.actionId) ?? [], 'fastpath-expected-delta') >= 0) {
		/* Control runs before the treatment is applied, so require exact
		 * equality with the frozen baseline. Candidate runs after apply and
		 * must contain exactly the expected PM flowtable/flow-rule delta. */
		nft_cmp = phase == 'control'
			? nft_unchanged(session.nftSnapshot ?? null, nowctx.nftSnapshot ?? null)
			: phase == 'candidate'
				? nft_comparable(session.nftSnapshot ?? null, nowctx.nftSnapshot ?? null)
				: { comparable: false, reason: 'invalid-benchmark-phase' };
		nft_drift=!nft_cmp.comparable;
}
	let context_drift = {
		capabilityHash: nowctx.capabilityHash != session.capabilityHash,
		topologyGeneration: nowctx.topologyGeneration != session.topologyGeneration,
		routeIdentity: nowctx.routeIdentity != session.routeIdentity,
		integrationFingerprint: nowctx.integrationFingerprint != session.integrationFingerprint,
		nft: nft_drift, workloadClass: workload_drift, goal: goal_drift,
		expected: {
			capabilityHash: session.capabilityHash, topologyGeneration: session.topologyGeneration,
			routeIdentity: session.routeIdentity, integrationFingerprint: session.integrationFingerprint,
			workloadClass: session.workloadClass, goal: session.goal
		},
		actual: {
			capabilityHash: nowctx.capabilityHash, topologyGeneration: nowctx.topologyGeneration,
			routeIdentity: nowctx.routeIdentity, integrationFingerprint: nowctx.integrationFingerprint,
			workloadClass: nowctx.workloadClass, goal: nowctx.goal
		}
	};
	if (context_drift.capabilityHash || context_drift.topologyGeneration || context_drift.routeIdentity || context_drift.integrationFingerprint || nft_drift || workload_drift || goal_drift) {
		if (session.transactionId) rollback_transaction(session.transactionId,'benchmark-context-drift');
		benchmark_fail_session(benchmark_path(sid), sid, 'benchmark-context-drift');
		release_benchmark_lock(session.benchmarkLock?.domain, session.sessionId);
		session.state='failed'; session.result={validated:false,error:'benchmark-context-drift',nftDelta:nft_cmp,contextDrift:context_drift}; json_write(benchmark_path(sid),session); return {ok:false,error:'benchmark-context-drift',session:session,nftDelta:nft_cmp,contextDrift:context_drift};
}
		return { ok: true };
}

function benchmark_start_phase_control(msg, session, sid) {
	if (session.state != 'awaiting_control') return {ok:false,error:'benchmark-not-awaiting-control'};
	/* The control leg is passive, but this transition applies the
	 * candidate. Recheck the exact grant revision immediately before
	 * mutation so pause/revoke or a replacement grant cannot race it. */
	let grant = authorization_record();
	if (!authorization_allows_benchmark(grant,session)) {
		let aborted = session.authorization?.grantId && authorization_abort_hook
			? authorization_abort_hook(session.authorization.grantId, 'authorization-changed-before-candidate') : [];
		return {ok:false,error:'authorization-changed-before-candidate',authorization:authorization_status(),abortedExperiments:aborted};
}
	let valid=companion_evidence_valid(msg?.evidence,session,'control'); if (!valid.ok) return valid;
		session.controlEvidence=msg.evidence; session.controlCpuEnd=cpu_stat();
		session.controlTelemetry=telemetry_snapshot();
		let control_cpu=cpu_interval(session.controlCpuStart,session.controlCpuEnd);
		session.controlTelemetry.cpuBusyInterval = control_cpu.valid ? control_cpu.busyInterval : null;
		session.controlTelemetry.cpuWindowValid = control_cpu.valid;
	/* Freeze the measurement methodology from the control leg so the
	 * candidate must reproduce it exactly (Blocker 3). */
	session.companion.methodology=measurement_methodology(msg.evidence);
		session.candidateCpuStart=cpu_stat();
		let applied=benchmark_apply_candidate(session.actionId,session.evaluationPath,session.sessionId,session.rillDecision);
	if (!applied.ok) { benchmark_fail_session(benchmark_path(sid),sid,applied.error); return {ok:false,error:applied.error,session:session,detail:applied}; }
	session.transactionId=applied.transaction.transactionId; session.state='candidate_applied'; session.candidateDeadlineMonotonicMs=applied.transaction.deadlineMonotonicMs;
	session.candidateAppliedMonotonicMs=monotonic_ms();
	if (session.evaluationSemantics=='forwarding' && session.executionSource=='autonomy')
		benchmark_endpoint_pair_schedule_disconnect_monitor();
	if (!json_write(benchmark_path(sid),session)) {
		let rr=rollback_transaction(session.transactionId,'benchmark-session-write-failed');
		release_benchmark_lock(session.benchmarkLock?.domain, sid);
		session.state='failed'; session.result={validated:false,error:'benchmark-session-write-failed',rollback:rr.ok?'restored':'failed'};
		json_write(benchmark_path(sid),session);
		benchmark_fail_session(benchmark_path(sid), sid, 'benchmark-session-write-failed');
		return {ok:false,error:'benchmark-session-write-failed',rollback:rr,session:session};
}
	history('benchmark.candidate_applied',{sessionId:sid,actionId:session.actionId,transactionId:session.transactionId});
	return {ok:true,stage:'candidate',session:session,companion:session.companion};
}

function benchmark_start_phase_candidate(msg, session, sid) {
	if (session.state != 'candidate_applied') { benchmark_fail_session(benchmark_path(sid),sid,'benchmark-not-awaiting-candidate'); return {ok:false,error:'benchmark-not-awaiting-candidate'}; }
	let valid=companion_evidence_valid(msg?.evidence,session,'candidate'); if (!valid.ok) { benchmark_fail_session(benchmark_path(sid),sid,valid.error); return valid; }
	/* Candidate must reproduce the frozen control methodology exactly.
	 * A mismatch invalidates the A/B: no reward, no Rill outcome. */
	if (!session.companion?.methodology || !methodology_matches(session.companion.methodology,msg.evidence)) {
		benchmark_fail_session(benchmark_path(sid),sid,'measurement-methodology-mismatch');
		return {ok:false,error:'measurement-methodology-mismatch',session:session};
}
	let tx=json_read(tx_path(session.transactionId),null);
	if (!tx || tx.state != 'awaiting_confirm') { benchmark_fail_session(benchmark_path(sid),sid,'benchmark-candidate-transaction-not-live'); return {ok:false,error:'benchmark-candidate-transaction-not-live'}; }
	let hcmp=compare_health(tx.before?.health ?? baseline_health(session.evaluationPath),baseline_health(session.evaluationPath));
	let restore=rollback_transaction(session.transactionId,'benchmark-complete');
	if (!restore.ok || !hcmp.pass) { benchmark_fail_session(benchmark_path(sid),sid,!restore.ok?'candidate-rollback-failed':'health-regression'); return {ok:false,error:!restore.ok?'candidate-rollback-failed':'health-regression',health:hcmp,session:session}; }
		session.candidateEvidence=msg.evidence; session.candidateCpuEnd=cpu_stat();
		session.candidateTelemetry=telemetry_snapshot();
		let candidate_cpu=cpu_interval(session.candidateCpuStart,session.candidateCpuEnd);
		session.candidateTelemetry.cpuBusyInterval = candidate_cpu.valid ? candidate_cpu.busyInterval : null;
		session.candidateTelemetry.cpuWindowValid = candidate_cpu.valid;
	let reward_result=build_reward(session.goal,session.controlEvidence,session.candidateEvidence,session.controlTelemetry,session.candidateTelemetry,!hcmp.pass);
	let c0=+session.controlEvidence.bitsPerSecond, c1=+session.candidateEvidence.bitsPerSecond;
	session.state='completed'; session.result={validated:reward_result.validated,changedSystemState:true,rolledBack:true,oneVariable:true,reward:reward_result.reward,rewardResult:reward_result,controlBitsPerSecond:c0,candidateBitsPerSecond:c1,health:hcmp};
	if (!reward_result.validated) {
		if (session.rillDecision) rill_execution_finalize_without_outcome(session.rillDecision, 'retired-restored-after-failure', 'benchmark-reward-not-validated', { rollback: 'exact', reason: reward_result.reason });
		if (!json_write(benchmark_path(sid),session)) return {ok:false,error:'benchmark-result-write-failed-after-safe-rollback',session:session};
		release_benchmark_lock(session.benchmarkLock?.domain, sid); history('benchmark.completed-unvalidated',session);
		return {ok:true,stage:'result',session:session};
}
	if (session.rillDecision) {
		let intent=rill_prepare_outcome(session.rillDecision,'controlled_ab',reward_result.reward,sid,'completed');
		if (!intent.ok) { rill_execution_finalize_without_outcome(session.rillDecision, 'retired-restored-after-failure', 'benchmark-outcome-intent-failed', { rollback: 'exact' }); return {ok:false,error:'rill-outcome-intent-write-failed',session:session,detail:intent}; }
}
	if (!json_write(benchmark_path(sid),session)) { rill_execution_finalize_without_outcome(session.rillDecision, 'retired-restored-after-failure', 'benchmark-result-journal-failed', { rollback: 'exact' }); return {ok:false,error:'benchmark-result-write-failed-after-safe-rollback',session:session}; }
		smart_record_validated_outcome(session.rillDecision?.contextKey ?? rill_context_key_observe(), session.goal, session.candidateId ?? smart_candidate_identity({ id: session.actionId, applyTarget: session.applyTarget, evaluationPaths: [ session.evaluationPath ] }), reward_result.reward, reward_result.components, reward_result.measurementQuality, !hcmp.pass);
	if (session.rillDecision) {
		let armed=rill_arm_outcome(session.rillDecision);
		if (!armed.ok) { rill_execution_finalize_without_outcome(session.rillDecision, 'intervention-required', 'benchmark-outcome-arm-failed', armed); return {ok:false,error:'rill-outcome-arm-failed',session:session,detail:armed}; }
}
	release_benchmark_lock(session.benchmarkLock?.domain, sid);
	history('benchmark.completed',session);
	if (session.rillDecision)
		rill_report_outcome(session.rillDecision,'controlled_ab',reward_result.reward,sid,{});
	return {ok:true,stage:'result',session:session};
}

function benchmark_start_validate_path(msg, action) {
	let semantics=action == 'observe' ? 'forwarding' : benchmark_semantics(action);
	let expected_path=semantics == 'local' ? 'path:local-endpoint' : 'path:lan-to-wan';
	let path_id=msg?.pathId ?? expected_path;
	if (path_id != null && type(path_id)!='string')
		return {ok:false,error:'invalid-evaluation-path'};
	let selected_path=primary_path(path_id);
	/* Every measurement class persists and attributes its evaluation path.
	 * Resolve it through the authoritative topology before building context,
	 * even for health_only/passive runs which do not enter the A/B gate. */
	if (!selected_path) return {ok:false,error:'evaluation-path-not-found'};
	/* Observe is a non-mutating health/passive snapshot, not a candidate
	 * experiment: the expert UI intentionally lets the operator inspect either
	 * topology path.  Concrete actions must still match their own semantics. */
	if (action != 'observe' &&
		((semantics == 'local' && path_id != 'path:local-endpoint') ||
		(semantics == 'forwarding' && path_id == 'path:local-endpoint')))
		return {ok:false,error:'measurement-path-semantics-mismatch',expectedSemantics:semantics};
		return { ok: true, semantics: semantics, path_id: path_id, selected_path: selected_path };
}

function benchmark_start_begin_checks(msg, autonomy_task, action, semantics, path_id, selected_path, id) {
	if (action == 'observe') return {ok:false,error:'controlled-ab-requires-action'};
	let grant = authorization_record();
	if (!authorization_allows('temporary_experiments', null))
		return {ok:false,error:'temporary-experiment-authorization-required'};
	/* Goal must be measurable with the current methodology; otherwise the
	 * experiment fails-closed instead of degrading to throughput. */
	let cur_goal = goal(), goal_meas = goal_measurable(cur_goal);
	if (goal_meas == null) return {ok:false,error:'goal-unsupported-for-controlled-ab',goal:cur_goal,required:{methodology:goal_meas}};
	if (!bool_cfg('benchmark.one_variable',true)) return {ok:false,error:'one-variable-contract-disabled'};
	let comp=compatibility(action,null,path_id); if (!comp.allowed) return {ok:false,error:'compatibility-blocked',compatibility:comp};
	let plan=benchmark_provider_plan_with_failure_guard(action,path_id); if (!plan.ok) return {ok:false,error:plan.error,provider:plan};
	let authorization_target=plan.targetRef?.stableId ?? plan.resource;
	let authorization_probe={authorization:{grantId:grant?.grantId,revision:grant?.revision},actionId:action,
		evaluationSemantics:semantics,authorizationTargetRef:authorization_target};
	if (!authorization_allows_benchmark(grant,authorization_probe))
		return {ok:false,error:grant?.mode=='smart_autopilot'?'autopilot-experiment-scope-mismatch':'temporary-experiment-authorization-required',actionId:action,targetRef:authorization_target};
	/* Blocker B: fastpath A/B attribution requires the live nft ruleset so
	 * the candidate delta can be verified against the EXACT expected
	 * flowtable/flow-rule toggle.  Without nft the experiment fails closed
	 * instead of expanding a mask. */
	if ((action == 'fastpath.software_flow_offload' || action == 'fastpath.hardware_flow_offload') && nft_snapshot() == null)
		return {ok:false,error:'provider-unavailable:nft-ruleset-required-for-fastpath-delta'};
	/* Forwarding A/B requires a REAL resolved route identity with explicit
	 * ip/rule evidence.  netifd-fallback identity is not evidence.  When the
	 * route tool itself cannot produce JSON, report the missing capability
	 * instead of hiding it behind a generic "route unresolved" error. */
	if (semantics == 'forwarding' && selected_path.routeCapability)
		return {ok:false,error:'evaluation-route-capability-missing',capability:selected_path.routeCapability,required:{routeResolved:true,routeProvider:'ip-full+rtnl-events'},path:selected_path};
	if (semantics == 'forwarding' && (!(selected_path.routeResolved === true) || selected_path.routeProvider != 'ip-full+rtnl-events'))
		return {ok:false,error:'evaluation-route-unresolved',required:{routeResolved:true,routeProvider:'ip-full+rtnl-events'},path:selected_path};
	/* Local benchmarks measure router-local kernel paths and therefore
	 * define their own route requirement: the local endpoint path must
	 * exist; no external WAN route evidence is required. */
	let benchmark_action=benchmark_action_contract(action,path_id,plan), candidate_id=smart_candidate_identity(benchmark_action);
	let lock_domain=benchmark_lock_domain(action, plan, path_id);
	let execution_source=msg?.executionSource ?? 'manual', frozen_decision=null;
	if (execution_source == 'benchmark-rill') {
		/* Verify the exact still-current Rill decision before reserving it or
		 * creating a benchmark lock/session. Goal, candidate, selector context
		 * and topology are bound at observe time; a stale advisory must not
		 * turn into a newly attributed experiment after UCI/context changes. */
		let current_context = smart_selector_context();
		if (current_context.ok === false)
			return {ok:false,error:'rill-decision-context-unavailable',detail:current_context};
		let exact = rill_binding_context_check(msg?.decisionId, candidate_id, current_context, cur_goal);
		if (!exact.ok)
			return {ok:false,error:'rill-decision-context-mismatch',decisionId:msg?.decisionId ?? null,
				contextMismatches:exact.mismatches,
				bound:{actionId:exact.binding?.actionId ?? null,goal:exact.binding?.goal ?? null,
					contextKey:exact.binding?.contextKey ?? null,topologyGeneration:exact.binding?.topologyGeneration ?? null},
				current:{actionId:candidate_id,goal:cur_goal,contextKey:current_context.contextKey,
					topologyGeneration:current_context.topologyGeneration}};
		frozen_decision=rill_binding_reserve(msg?.decisionId,candidate_id,'benchmark','benchmark',id);
		if (!frozen_decision) return {ok:false,error:'rill-decision-already-reserved'};
	} else if (execution_source == 'autonomy') {
		if (!autonomy_task || autonomy_task.taskId == null || autonomy_task.authorizationRevision != grant.revision ||
			autonomy_task.authorizationGrantId != grant.grantId || !msg?.decisionId)
			return {ok:false,error:'invalid-autonomy-benchmark-owner'};
		let endpoint=benchmark_endpoint_capability(semantics,path_id);
		if (endpoint?.ok !== true || (semantics == 'local' && endpoint.kind != 'loopback') ||
			(semantics == 'forwarding' && endpoint.kind != 'paired-forwarding'))
			return {ok:false,error:'trusted-benchmark-endpoint-required',endpoint:endpoint};
		/* Autonomous experiments require the same exact, live Runtime decision
		 * as an explicitly initiated Rill benchmark. Observe is scoped to the
		 * Assisted action set because that is where benchmark-only candidates
		 * are advertised; deriving the context again catches goal, topology,
		 * route, integration and selector drift before reserving anything. */
		let current_context = smart_selector_context_for_mode('assisted');
		if (current_context.ok === false)
			return {ok:false,error:'rill-decision-context-unavailable',detail:current_context};
		let exact = rill_binding_context_check(msg.decisionId, candidate_id, current_context, cur_goal);
		if (!exact.ok || exact.binding?.executionAuthority != 'benchmark')
			return {ok:false,error:'rill-decision-context-mismatch',decisionId:msg.decisionId,
				contextMismatches:exact.mismatches ?? {binding:true,executionAuthority:exact.binding?.executionAuthority != 'benchmark'}};
		frozen_decision=rill_binding_reserve(msg.decisionId,candidate_id,'benchmark','benchmark',id);
		if (!frozen_decision) return {ok:false,error:'rill-decision-already-reserved'};
	} else if (execution_source != 'manual' || msg?.decisionId != null) {
		return {ok:false,error:'invalid-execution-source'};
}
		return { ok: true, grant: grant, cur_goal: cur_goal, plan: plan, authorization_target: authorization_target, benchmark_action: benchmark_action, candidate_id: candidate_id, lock_domain: lock_domain, execution_source: execution_source, frozen_decision: frozen_decision };
}

function benchmark_start_create_session(autonomy_task, action, id, semantics, path_id, ctx, checks) {
		let grant=checks.grant, cur_goal=checks.cur_goal, plan=checks.plan, authorization_target=checks.authorization_target,
			candidate_id=checks.candidate_id, lock_domain=checks.lock_domain, execution_source=checks.execution_source, frozen_decision=checks.frozen_decision;
	let lock=acquire_benchmark_lock(lock_domain, id);
	if (!lock.ok) {
		if (frozen_decision) rill_binding_release_reservation(frozen_decision,'benchmark-lock-conflict-before-mutation');
		return {ok:false,error:'benchmark-domain-lock-conflict',conflict:lock.conflict,domain:lock_domain};
}
	let session={schemaVersion:2,sessionId:id,state:'awaiting_control',userInitiated:execution_source != 'autonomy',autonomyTaskId:execution_source == 'autonomy' ? autonomy_task.taskId : null,actionId:action,candidateId:candidate_id,executionSource:execution_source,rillDecision:frozen_decision,authorization:{grantId:grant.grantId,revision:grant.revision},evaluationSemantics:semantics,authorizationTargetRef:authorization_target,applyTarget:plan.targetRef?.stableId ?? null,evaluationPath:path_id,workloadClass:ctx.workloadClass,capabilityHash:ctx.capabilityHash,topologyGeneration:ctx.topologyGeneration,routeIdentity:ctx.routeIdentity,integrationState:ctx.integrationState,integrationFingerprint:ctx.integrationFingerprint,corePayloadSha256:ctx.corePayloadSha256,nftSnapshot:ctx.nftSnapshot,deviceProfile:cfg('main.profile','recommended'),goal:cur_goal,benchmarkLock:{domain:lock_domain,sessionId:id},createdEpochMs:epoch_ms(),createdMonotonicMs:monotonic_ms(),controlCpuStart:cpu_stat(),controlCpuEnd:null,candidateCpuStart:null,candidateCpuEnd:null,measurementClass:'controlled_ab',variableCount:1,transactionId:null,controlEvidence:null,candidateEvidence:null,result:null,companion:{contract:'pm-companion/v2',requiredRole:semantics=='local'?'router-local-client':'lan-client',phases:['control','candidate'],methodology:null,metadata:{sessionId:id,actionId:action,pathId:path_id,topologyGeneration:ctx.topologyGeneration,routeIdentity:ctx.routeIdentity,capabilityHash:ctx.capabilityHash,goal:cur_goal}}};
	ensure_dir(`${state_dir()}/benchmarks`);
	if (!json_write(benchmark_path(id),session)) {
		release_benchmark_lock(lock_domain,id);
		if (frozen_decision) rill_binding_release_reservation(frozen_decision,'benchmark-session-write-failed-before-mutation');
		return {ok:false,error:'benchmark-session-write-failed'};
}
	history('benchmark.started',session);
	return {ok:true,stage:'control',session:session,companion:session.companion};
}

function benchmark_start_passive_observe(msg, action, measurement, path_id, ctx, id) {
	let snap=telemetry_snapshot();
	let session={schemaVersion:2,sessionId:id,state:'completed',userInitiated:true,actionId:action,executionSource:'manual',rillDecision:null,applyTarget:msg?.target ?? null,evaluationPath:path_id,workloadClass:ctx.workloadClass,capabilityHash:ctx.capabilityHash,topologyGeneration:ctx.topologyGeneration,routeIdentity:ctx.routeIdentity,integrationState:ctx.integrationState,integrationFingerprint:ctx.integrationFingerprint,corePayloadSha256:ctx.corePayloadSha256,nftSnapshot:ctx.nftSnapshot,deviceProfile:cfg('main.profile','recommended'),measurementClass:measurement,variableCount:0,createdEpochMs:epoch_ms(),createdMonotonicMs:monotonic_ms(),before:snap,after:snap,result:{validated:false,changedSystemState:false,note:measurement=='health_only'?'Health snapshot captured; this is not a performance validation.':'Passive observation captured; no A/B intervention occurred.'}};
	ensure_dir(`${state_dir()}/benchmarks`);
	if (!json_write(benchmark_path(id),session)) return {ok:false,error:'benchmark-session-write-failed'};
	history('benchmark.observed',session); return {ok:true,session:session};
}

function benchmark_start(msg, autonomy_task, endpoint_submission) {
	if (!bool_cfg('benchmark.require_explicit_start', true)) return { ok:false, error:'invalid-config-explicit-start-disabled' };
	let phase=msg?.phase ?? 'begin';
	if (phase != 'begin') {
		let sid=msg?.sessionId, session=sid ? json_read(benchmark_path(sid),null) : null;
		if (!session) return {ok:false,error:'benchmark-session-not-found'};
		if (session.executionSource=='autonomy' && endpoint_submission!==true)
			return {ok:false,error:'autonomous-endpoint-lease-required'};
		let checked=benchmark_start_verify_context(session, phase, sid);
		if (checked.ok !== true) return checked;
		if (phase == 'control') return benchmark_start_phase_control(msg, session, sid);
		if (phase == 'candidate') return benchmark_start_phase_candidate(msg, session, sid);
		return {ok:false,error:'invalid-benchmark-phase'};
	}
	let action=msg?.actionId;
	if (action == null || !length(trimstr(`${action}`)))
		return { ok:false, error:'benchmark-action-required', missing:[ 'actionId' ], detail:'benchmark_start requires an explicit actionId; the implicit observe default was removed' };
	let guard=system_guard(); if (!guard.pass) return {ok:false,error:'health-guard-blocked',guard:guard};
	if (action != 'observe' && index(BENCHMARK_ACTIONS,action) < 0) return {ok:false,error:'unknown-benchmark-action'};
	let measurement=msg?.measurementClass ?? cfg('benchmark.default_measurement_class','passive_before_after');
	if (index(['controlled_ab','passive_before_after','health_only'],measurement)<0) return {ok:false,error:'invalid-measurement-class'};
	let validation=benchmark_start_validate_path(msg, action);
	if (validation.ok !== true) return validation;
	let semantics=validation.semantics, path_id=validation.path_id, selected_path=validation.selected_path;
	let ctx=benchmark_context(path_id, benchmark_masked_keys(action)), id=sprintf('bench-%s-%d',substr(boot_id(),0,8),monotonic_ms());
	if (measurement == 'controlled_ab') {
		let checks=benchmark_start_begin_checks(msg, autonomy_task, action, semantics, path_id, selected_path, id);
		if (checks.ok !== true) return checks;
		return benchmark_start_create_session(autonomy_task, action, id, semantics, path_id, ctx, checks);
	}
	return benchmark_start_passive_observe(msg, action, measurement, path_id, ctx, id);
}


benchmark_start_forward = benchmark_start;

/* ===== 12 Rill observe / 智能选择 / 推荐 (6501–6751) ===== */
function authorization_abort_uncommitted(grant_id, reason) {
	let aborted = [];
	for (let path in fs.glob(`${state_dir()}/benchmarks/*.json`) ?? []) {
		let session = json_read(path, null);
		if (!session || session.authorization?.grantId != grant_id ||
			index([ 'awaiting_control', 'candidate_applied' ], session.state) < 0) continue;
		if (loopback_endpoint_workers[session.sessionId]) {
			let requested=benchmark_stop(session.sessionId);
			push(aborted,{sessionId:session.sessionId,state:requested?.pending?'stop-pending':'stop-request-failed',rollback:'deferred-until-worker-exit',error:requested?.error ?? null});
			continue;
		}
		let rollback = { ok: true, restored: true, state: 'no-candidate-mutation' };
		if (session.state == 'candidate_applied' && session.transactionId)
			rollback = rollback_transaction(session.transactionId, reason);
		session.state = rollback.ok ? 'cancelled' : 'intervention_required';
		session.result = {
			validated: false, changedSystemState: session.state == 'intervention_required',
			error: reason, rollback: rollback.ok ? 'restored' : 'failed', rollbackResult: rollback
		};
		session.authorizationEndedMonotonicMs = monotonic_ms();
		if (!json_write(path, session)) {
			session.state = 'intervention_required';
			session.result = { validated: false, error: 'authorization-state-persist-failed', rollback: rollback.ok ? 'restored' : 'failed' };
			json_write(path, session);
		}
		release_benchmark_lock(session.benchmarkLock?.domain, session.sessionId);
		history('benchmark.authorization-abort', { sessionId: session.sessionId, state: session.state, rollback: rollback.ok ? 'restored' : 'failed', reason: reason });
		if (session.autonomyTaskId && autonomy_session_sync_hook) autonomy_session_sync_hook(session.sessionId);
		push(aborted, { sessionId: session.sessionId, state: session.state, rollback: rollback.ok ? 'restored' : 'failed' });
	}
	return aborted;
}

authorization_abort_hook = authorization_abort_uncommitted;

function rill_observe(mode) {
	/* Observe is a decision-registration call on the adapter's ledger.  It is
	 * throttled so PM stays inside the adapter's pending-decision capacity
	 * (each observe registers one pending decision that only an outcome or the
	 * 1h TTL resolves). */
	let now = monotonic_ms();
	if (rill_last_observe_ms && (now - rill_last_observe_ms) < RILL_OBSERVE_MIN_INTERVAL_MS)
		return { ok: false, state: 'throttled', retryAfterMs: RILL_OBSERVE_MIN_INTERVAL_MS };
	let caps = capabilities();
	let topo = topology();
	let integ_fp = integration_fingerprint([], nft_snapshot());
	let g = goal();
	mode = mode == 'assisted' ? 'assisted' : 'conservative';
	let available_actions = rill_available_actions(mode);
	if (!length(available_actions)) return { ok: false, state: 'no-available-actions' };
	let scope_paths = [];
	for (let candidate in available_actions) for (let path_id in candidate.evaluationPaths ?? []) push_unique(scope_paths, path_id);
	let scope = rill_context_scope(length(scope_paths) ? scope_paths : topo.paths);
	let scoped_workload = workload_for_paths(scope_paths);
	let payload = {
		protocolVersion: RILL_RUNTIME_API_VERSION, requestId: sprintf('obs-%d', now), op: 'observe', deviceProfile: cfg('main.profile','recommended'),
		capabilityHash: capability_hash(caps), topologyGeneration: topology_generation,
		pathId: scope.pathId, routeIdentity: scope.routeIdentity, pathScope: scope, workloadClass: scoped_workload,
		measurementClass: 'passive_before_after', context: telemetry_snapshot(), integrations: rill_integrations_payload(), goal: g,
		integrationFingerprint: integ_fp,
		contextKey: rill_context_key_build(cfg('main.profile','recommended'), capability_hash(caps), topology_generation,
			scope.pathId, scope.routeIdentity, scoped_workload, integ_fp, g),
		availableActions: available_actions, selectorMode: mode
	};
	rill_last_observe_ms = now;
	rill_runtime_counters.rillObserveAttempts++;
	let r = rill_send(payload);
	if (!r.ok) return r;
	let resp = r.response ?? {};
	let valid = rill_validate_observe_response(payload, resp);
	if (!valid.ok)
		return { ok: false, state: 'invalid-observe-response', reason: valid.error, requestId: payload.requestId, response: r.response };
	let binding = rill_binding_register(payload, resp);
	let advisory = binding ? rill_advisory_update(resp, payload) : null;
	if (!binding || !advisory) return { ok: false, state: 'binding-registration-failed', requestId: payload.requestId };
	rill_runtime_counters.rillObserveAccepted++;
	return { ok: true, decisionId: resp.decisionId, recommendation: resp.recommendation, binding: binding, response: r.response };
}

function smart_eligible_action(action, mode, context) {
	if (action.id == 'pm.noop') return { ok: true, action: action };
	if (action.risk != 'safe' || index(SAFE_ACTIONS, action.id) < 0) return { ok: false, reason: 'mode-policy-blocked' };
	let ref = resolve_target(action.applyTarget);
	if (!ref) return { ok: false, reason: 'target-unresolved' };
	let comp = compatibility(action.id, ref, action.evaluationPaths?.[0]);
	if (!comp.allowed) return { ok: false, reason: 'compatibility-blocked', detail: comp };
	let candidate_id = smart_candidate_identity(action), cooldown = smart_cooldown_state(context.contextKey, candidate_id);
	if (cooldown.active) return { ok: false, reason: 'action-cooldown', cooldownUntil: cooldown.until, cooldownRemaining: max(0, cooldown.until - monotonic_ms()), cooldownReason: cooldown.reason, candidateId: candidate_id };
	return { ok: true, action: action, ref: ref };
}

function smart_deterministic_safe_action(action) {
	/* Only this provider-backed, evidence-specific repair is deterministic
	 * enough to use when Rill has no ready advisory. General optimization
	 * candidates must wait for validated learning or remain NO_OP. */
	return action?.id == 'nic.ring.floor' && action.risk == 'safe' &&
		action.requiresBenchmark !== true && action.reason ==
		'Hyper-V hv_netvsc ring is below the conservative 1024 floor while hardware maximum supports it.' &&
		(action.params?.rxFloor == 1024 || action.params?.txFloor == 1024) &&
		action.persistenceClass == 'pm_policy_replay' &&
		action.commitPolicy == 'policy_replay_on_accept';
}

function select_smart_action(mode, candidates, context, runtime_status) {
	/* One selector is shared by Conservative and Assisted.  Mode can narrow
	 * the legal set, never widen it; Rill can only rank a Core-approved set. */
	let all = [ { id: 'pm.noop', risk: 'none', executionAuthority: 'none', mutation: false, actionFamily: 'noop', available: true } ];
	for (let action in candidates ?? []) push(all, action);
	let legal = [], blocked = [];
	for (let action in all) {
		let check = smart_eligible_action(action, mode, context);
		if (check.ok) push(legal, action);
		else if (action.id != 'pm.noop') push(blocked, { actionId: action.id, reason: check.reason, cooldownUntil: check.cooldownUntil ?? null });
	}
	let fallback = null;
	for (let action in legal)
		if (smart_deterministic_safe_action(action) && smart_eligible_action(action, mode, context).ok) { fallback = action; break; }
	let result = { source: 'core-fallback', mode: mode, selectedActionId: fallback?.id ?? 'pm.noop', selectedCandidateId: fallback ? smart_candidate_identity(fallback) : null, decisionId: null,
		confidence: 0, learningStage: 'cold', autoEligible: true, reason: fallback ? 'deterministic-core-fallback' : 'no-deterministic-safe-action',
		fallback: fallback?.id ?? 'pm.noop', coreRecommendation: fallback?.id ?? 'pm.noop', blockedReasons: blocked, ranking: [], goal: context.goal, contextKey: context.contextKey, context: context };
	if (!bool_cfg('main.smart_rill_auto', true)) { result.reason = 'smart-rill-opt-out'; return result; }
	let rill = runtime_status ?? rill_status(), advisory = rill_advisory_get();
	/* A decision made for one Auto mode is not reusable by the other mode:
	 * Conservative receives only safe-direct candidates, while Assisted may
	 * inspect benchmark recommendations as non-direct advice. */
	if (advisory && advisory.selectorMode != mode) { rill_advisory = null; advisory = null; }
	if (!advisory && (rill.state == RILL_STATES.available || rill.state == RILL_STATES.learning)) {
		let observed = rill_observe(mode);
		advisory = rill_advisory_get();
		if (!advisory && observed?.state) result.reason = `rill-${observed.state}`;
	}
	let stage = smart_learning_stage(context.contextKey, advisory?.confidence ?? 0);
	result.learningStage = stage.stage; result.validatedSamples = stage.validatedSamples; result.minimumSamples = stage.minimumSamples ?? SMART_MIN_VALIDATED_SAMPLES;
	let context_stats = smart_context_stats(context.contextKey, '', false).context;
	result.lastReward = context_stats?.lastReward ?? null; result.lastRewardComponents = context_stats?.lastRewardComponents ?? {}; result.lastOutcome = context_stats?.lastOutcome ?? null;
	result.drifted = stage.drifted; result.confidence = advisory?.confidence ?? 0; result.rillState = rill.state;
	result.ranking = advisory?.ranking ?? [];
	if (!advisory) { if (rill.state != RILL_STATES.available && rill.state != RILL_STATES.learning) result.reason = `rill-${rill.reason ?? rill.state}`; return result; }
	result.decisionId = advisory.decisionId;
	if (stage.stage != 'ready') { result.reason = `rill-${stage.stage}`; return result; }
	let minimum = mode == 'assisted' ? smart_float_cfg('main.min_confidence_assisted', 0.75) : smart_float_cfg('main.min_confidence_conservative', 0.65);
	if (advisory.confidence < minimum) { result.reason = 'confidence-below-policy'; return result; }
	let descriptor = rill_action_descriptor(advisory.actionId), runtime_candidates = all;
	/* Assisted Observe may advertise benchmark-only candidates that are not in
	 * the direct-apply input list. Include the exact descriptor for validation,
	 * while keeping it non-direct below. */
	if (descriptor?.kind == 'benchmark') {
		runtime_candidates = [];
		for (let candidate in all) push(runtime_candidates, candidate);
		push(runtime_candidates, descriptor.action);
	}
	let runtime_selection = smart_runtime_selection_valid(advisory, runtime_candidates);
	if (!runtime_selection.ok) { result.reason = runtime_selection.reason; return result; }
	let selected = null;
	for (let action in all) if (smart_candidate_identity(action) == advisory.actionId) { selected = action; break; }
	if (!selected && descriptor?.kind == 'benchmark' && rill_binding_peek(advisory.decisionId) != null) {
		result.source = 'rill'; result.selectedActionId = descriptor.action.id; result.selectedCandidateId = advisory.actionId; result.decisionId = advisory.decisionId;
		result.autoEligible = false; result.reason = 'recommended-for-benchmark'; return result;
	}
	if (!selected || rill_binding_peek(advisory.decisionId) == null) { result.reason = 'missing-exact-decision'; return result; }
	if (selected.id == 'pm.noop') {
		result.source = 'rill'; result.selectedActionId = 'pm.noop'; result.fallback = null; result.reason = 'rill-selected-noop';
		return result;
	}
	if (selected.executionAuthority == 'benchmark' || selected.risk == 'benchmark') {
		result.source = 'rill'; result.selectedActionId = selected.id; result.autoEligible = false; result.reason = 'recommended-for-benchmark';
		return result;
	}
	let eligibility = smart_eligible_action(selected, mode, context);
	if (!eligibility.ok) { result.reason = `rill-${eligibility.reason}`; return result; }
	result.source = 'rill'; result.selectedActionId = selected.id; result.selectedCandidateId = smart_candidate_identity(selected); result.candidateHistory = smart_context_stats(context.contextKey, result.selectedCandidateId, false).stats ?? null; result.fallback = null; result.reason = 'runtime-selected-eligible-candidate';
	return result;
}

function smart_selector_action(result, candidates) {
	for (let action in candidates ?? []) if (smart_candidate_identity(action) == (result?.selectedCandidateId ?? result?.selectedActionId)) return action;
	return result?.selectedActionId == 'pm.noop' ? { id: 'pm.noop', risk: 'none', executionAuthority: 'none' } : null;
}

build_reward = function(goal_id, control, candidate, control_telemetry, candidate_telemetry, health_regressed) {
	let c_bps = smart_evidence_num(control?.bitsPerSecond, 0), n_bps = smart_evidence_num(candidate?.bitsPerSecond, 0);
	let components = { throughput: null, latency: null, latencyMedian: null, latencyP95: null, cpuEfficiency: null, cpuBusyInterval: { control: null, candidate: null }, cpuWindowValid: { control: false, candidate: false } };
	if (c_bps <= 0 || n_bps <= 0 || health_regressed === true)
		return { goal: goal_id, reward: null, components: components, measurementQuality: 'invalid', validated: false, reason: health_regressed === true ? 'health-regression' : 'missing-throughput-evidence' };
	components.throughput = 1.0 * (n_bps - c_bps) / c_bps;
	let c_median = smart_evidence_num(control?.latencyMedianMs, null), n_median = smart_evidence_num(candidate?.latencyMedianMs, null);
	let c_p95 = smart_evidence_num(control?.latencyP95Ms, null), n_p95 = smart_evidence_num(candidate?.latencyP95Ms, null);
	if (c_median != null && n_median != null && c_median > 0) components.latencyMedian = 1.0 * (c_median - n_median) / c_median;
	if (c_p95 != null && n_p95 != null && c_p95 > 0) components.latencyP95 = 1.0 * (c_p95 - n_p95) / c_p95;
	if (components.latencyMedian != null && components.latencyP95 != null) components.latency = 0.5 * components.latencyMedian + 0.5 * components.latencyP95;
	let c_cpu = control_telemetry?.cpuWindowValid === true ? smart_num(control_telemetry?.cpuBusyInterval, null) : null;
	let n_cpu = candidate_telemetry?.cpuWindowValid === true ? smart_num(candidate_telemetry?.cpuBusyInterval, null) : null;
	components.cpuBusyInterval = { control: c_cpu, candidate: n_cpu };
	components.cpuWindowValid = { control: control_telemetry?.cpuWindowValid === true, candidate: candidate_telemetry?.cpuWindowValid === true };
	if (components.cpuWindowValid.control && components.cpuWindowValid.candidate && c_cpu != null && n_cpu != null && c_cpu >= 0 && c_cpu <= 1 && n_cpu >= 0 && n_cpu <= 1)
		components.cpuEfficiency = ((1.0 * n_bps / max(0.01, n_cpu)) - (1.0 * c_bps / max(0.01, c_cpu))) / max(0.01, 1.0 * c_bps / max(0.01, c_cpu));
	let reward = null, missing = [];
	if (goal_id == 'throughput') reward = components.throughput;
	else if (goal_id == 'latency') { if (components.latency == null) push(missing, 'latency'); else reward = components.latency; }
	else if (goal_id == 'cpu_efficiency') { if (components.cpuEfficiency == null) push(missing, 'cpuEfficiency'); else reward = components.cpuEfficiency; }
	else if (goal_id == 'balanced') {
		if (components.latency == null) push(missing, 'latency');
		if (components.cpuEfficiency == null) push(missing, 'cpuEfficiency');
		if (!length(missing)) reward = 0.45 * components.throughput + 0.35 * components.latency + 0.20 * components.cpuEfficiency;
	}
	else push(missing, 'unsupported-goal');
	if (length(missing)) return { goal: goal_id, reward: null, components: components, measurementQuality: 'invalid', validated: false, reason: `missing-evidence:${join(',',missing)}` };
	return { goal: goal_id, reward: reward, components: components, measurementQuality: 'controlled_ab', validated: true, reason: 'validated-controlled-ab' };
};

function recommendations(allow_observe) {
	/* Only the explicit recommendations/rill_refresh surfaces may register a
	 * decision. Diagnostics and periodic telemetry are read-only consumers of
	 * the current cache and must never create an Observe/persistence storm.
	 * Defined after rill_observe() because raw ucode does not hoist callees. */
	/* This is a query surface used by LuCI and diagnostics. Registering a Rill
	 * decision is a persistent external side effect, so only explicit control
	 * paths such as rill_refresh() may call rill_observe(). */
	allow_observe = allow_observe === true;
	let acts = candidate_actions();
	let packet = packet_steering_capability();
	let notes = [];
	if (packet.availability == 'available')
		push(notes, { id: 'network.packet_steering.native', disposition: 'respect', detail: 'Native OpenWrt provider detected; no ownership seizure.' });
	let port = port_capacity_capability();
	let po = port.evidence[0]?.observed;
	if ((po?.conntrackPressure ?? 0) >= 0.70 || integration_state().transparentProxy)
		push(notes, { id: 'network.local_port_capacity', disposition: 'analyze', detail: 'Local port capacity is relevant under proxy/high-connection pressure; reserved ports and ownership must be preserved. Any change remains benchmark-only.' });
	let rill = rill_status();
	let selector_mode = active_selector_mode(), rill_advisory_live = rill_advisory_get();
	let rill_observation = null;
	if (allow_observe && !rill_advisory_live && (rill.state == RILL_STATES.available || rill.state == RILL_STATES.learning)) {
		rill_observation = rill_observe(selector_mode);
		rill_advisory_live = rill_advisory_get();
	}
	let smart_selection = null;
	if (allow_observe) {
		let selector_context = smart_selector_context();
		if (selector_context.ok !== false) smart_selection = select_smart_action(selector_mode, acts, selector_context, rill);
	}
	return {
		topologyGeneration: topology_generation, actions: acts, observations: notes,
		benchmarkActions: benchmark_catalog(),
		rill: rill,
		rillObservation: rill_observation,
		smartSelection: smart_selection,
		learnedAdvisory: rill_advisory_live ? [rill_advisory_live] : [],
	};
}

/* ===== 13 依赖准备（包安装） (6752–7153) ===== */
/* `apk list -I` without a filter dumps every installed package (501 entries,
 * 47 KB) in ~10 ms, while a filtered query costs ~15 ms per package because it
 * still walks the whole installed database.  The recommended profile asks
 * about nine packages on every status()/profile_status() call, so the
 * per-package form used to cost ~140 ms per page load for information that one
 * query already answers.  Read the database once, answer from memory. */
let installed_fields_cache = null, installed_fields_cache_ms = 0;
const INSTALLED_FIELDS_TTL_MS = 10000;

function installed_fields_invalidate() {
	installed_fields_cache = null;
	installed_fields_cache_ms = 0;
}

function installed_fields() {
	/* Returns the first field ("name-version") of every installed package, or
	 * null when the release has no batch form and the caller must fall back to
	 * a per-package query. */
	let now = monotonic_ms();
	if (installed_fields_cache != null && (now - installed_fields_cache_ms) < INSTALLED_FIELDS_TTL_MS)
		return installed_fields_cache;
	if (!command_exists('apk')) return null;
	let r = run([ 'apk', 'list', '-I' ]);
	if (r.rc != 0) return null;
	let fields = [];
	for (let line in split(r.out, '\n')) {
		let trimmed = trimstr(line);
		if (!length(trimmed)) continue;
		let field = split(trimmed, ' ')[0];
		if (field != null && length(field)) push(fields, field);
	}
	installed_fields_cache = fields;
	installed_fields_cache_ms = now;
	return fields;
}

function package_installed(name) {
	if (!match(name ?? '', /^[A-Za-z0-9_.+-]+$/)) return false;
	let fields = installed_fields();
	if (fields != null) {
		/* Same prefix test the filtered query relied on, tightened so a shorter
		 * name cannot match a longer package ("luci-app-nginx" must not match
		 * "luci-app-nginx-manager-1.8.11-r34"): the character after the dash
		 * starts an apk version and is therefore always a digit. */
		let prefix = `${name}-`;
		for (let field in fields)
			if (substr(field, 0, length(prefix)) == prefix && match(substr(field, length(prefix), 1), /^[0-9]$/))
				return true;
		return false;
	}
	if (command_exists('opkg')) {
		/* `opkg status <unknown>` also exits 0 with empty output on 24.10.
		 * Require this exact package's installed stanza instead. */
		let status=run([ 'opkg', 'status', name ]);
		if (status.rc!=0) return false;
		let package_seen=false;
		for (let line in split(status.out,'\n')) {
			let trimmed=trimstr(line);
			if (match(trimmed,/^Package:\s*/)) package_seen=trimmed==`Package: ${name}`;
			else if (package_seen && match(trimmed,/^Status:\s*install\s+\S+\s+installed\s*$/)) return true;
		}
		return false;
	}
	/* Package-manager metadata may be unavailable in stripped recovery images.
	 * Do not falsely report a package as installed. */
	return false;
}

function profile_package_installed(name) {
	/* The all-in-one APK physically owns the Core, LuCI and Rill-glue payloads
	 * but deliberately does not use APK PROVIDES aliases for the split package
	 * names.  Treat it as an exact, bounded equivalent only while evaluating
	 * Performance Manager's own profile requirements. */
	if (package_installed(name)) return true;
	if (index([ 'performance-manager', 'luci-app-performance-manager', 'performance-manager-rill' ], name) < 0)
		return false;
	return package_installed('luci-app-performance-manager-all');
}

function profile_requirement_installed(name, alternatives) {
	if (profile_package_installed(name)) return true;
	let alts = alternatives?.[name];
	if (type(alts) == 'array')
		for (let alt in alts)
			if (profile_package_installed(alt)) return true;
	return false;
}

function profile_status() {
	let id=cfg('main.profile','recommended'), merged=merge_profile(id,{});
	if (!merged.ok) return {id:id,healthy:false,errors:[merged.error]};
	let p=merged.profile, alternatives=p.packageAlternatives ?? {}, caps=capabilities(), cmap={}, missing_required=[], missing_recommended=[], missing_conditional=[], missing_commands=[], missing_caps=[];
	for (let c in caps.capabilities ?? []) cmap[c.id]=c;
	for (let x in p.requiredPackages ?? []) if (!profile_requirement_installed(x, alternatives)) push(missing_required,x);
	for (let x in p.recommendedPackages ?? []) if (!profile_requirement_installed(x, alternatives)) push(missing_recommended,x);
	for (let x in p.expectedCommands ?? []) if (!command_exists(x)) push(missing_commands,x);
	for (let x in p.expectedCapabilities ?? []) if ((cmap[x]?.availability ?? 'unavailable') != 'available') push(missing_caps,x);
	for (let item in p.conditionalPackages ?? []) if ((cmap[item.whenCapability]?.availability ?? 'unavailable') == 'available' && !profile_requirement_installed(item.name, alternatives)) push(missing_conditional,item.name);
	let arch=trimstr(run(['uname','-m']).out), target_ok=index(p.targets ?? ['*'],'*') >= 0 || index(p.targets ?? [],arch) >= 0;
	let healthy=target_ok && !length(missing_required) && !length(missing_commands) && !length(missing_caps) && !length(missing_conditional);
	return {id:id,chain:p.chain,healthy:healthy,degraded:healthy && length(missing_recommended)>0,targetMatched:target_ok,architecture:arch,packageManager:command_exists('apk') ? 'apk' : (command_exists('opkg') ? 'opkg' : null),missingRequiredPackages:missing_required,missingRecommendedPackages:missing_recommended,missingConditionalPackages:missing_conditional,missingCommands:missing_commands,missingCapabilities:missing_caps,requiredPackages:p.requiredPackages,recommendedPackages:p.recommendedPackages,conditionalPackages:p.conditionalPackages,expectedCommands:p.expectedCommands,expectedCapabilities:p.expectedCapabilities,targets:p.targets};
}

const DEPENDENCY_PREPARATION_ALLOWLIST = {
	ethtool: 'ethtool',
	ss: 'ss',
	nstat: 'nstat',
	conntrack: 'conntrack',
	iperf3: 'iperf3'
};
const DEPENDENCY_OPERATION_RETENTION = 32;
const DEPENDENCY_MIN_FREE_KIB=16384;

function dependency_operation_dir() {
	return `${persist_dir()}/dependency-operations`;
}

function dependency_operation_path(request_id) {
	return `${dependency_operation_dir()}/${safe_name(request_id)}.json`;
}

function dependency_operation_save(row) {
	ensure_dir(dependency_operation_dir());
	if (!json_write(dependency_operation_path(row.requestId), row)) return false;
	let rows=[];
	for (let path in fs.glob(`${dependency_operation_dir()}/*.json`) ?? []) {
		let old=json_read(path,null);
		if (old?.requestId && old.status!='running') push(rows,{path:path,at:old.finishedMonotonicMs ?? old.createdMonotonicMs ?? 0});
	}
	sort(rows,function(a,b){return b.at-a.at;});
	for (let i=DEPENDENCY_OPERATION_RETENTION;i<length(rows);i++) fs.unlink(rows[i].path);
	return true;
}

function dependency_status() {
	let rows=[];
	for (let path in fs.glob(`${dependency_operation_dir()}/*.json`) ?? []) {
		let row=json_read(path,null);
		if (row?.requestId) push(rows,row);
	}
	sort(rows,function(a,b){return (b.createdMonotonicMs??0)-(a.createdMonotonicMs??0);});
	let running=null;
	for (let row in rows) if (row.status=='running') { running=row; break; }
	return {ok:true,operations:slice(rows,0,12),running:running,
		allowlist:keys(DEPENDENCY_PREPARATION_ALLOWLIST)};
}

function dependency_disk_check() {
	let result=run([ 'df', '-Pk', '/' ]), lines=split(trimstr(result.out),'\n'), fields=length(lines)>1?filter(split(trimstr(lines[1]),/\s+/),length):[];
	let available_text=length(fields)>=4?fields[3]:null, available=smart_evidence_num(available_text,null);
	if (result.rc!=0 || available==null || !match(available_text ?? '',/^[0-9]+$/))
		return {ok:false,error:'dependency-disk-check-unavailable',rc:result.rc,output:substr(trimstr(result.err || result.out),0,1000)};
	if (available < DEPENDENCY_MIN_FREE_KIB)
		return {ok:false,error:'dependency-insufficient-disk-space',availableKiB:available,requiredKiB:DEPENDENCY_MIN_FREE_KIB};
	return {ok:true,availableKiB:available,requiredKiB:DEPENDENCY_MIN_FREE_KIB};
}

function dependency_trust_check(package_manager) {
	let repositories=[], keys=[], signature=false;
	if (package_manager=='opkg') {
		let configs=[ '/etc/opkg.conf' ];
		for (let path in fs.glob('/etc/opkg/*.conf') ?? []) push(configs,path);
		for (let path in configs) {
			for (let line in split(read(path,65536) ?? '','\n')) {
				let trimmed=trimstr(line);
				if (match(trimmed,/^#/)) continue;
				if (match(trimmed,/^option\s+check_signature\b/)) signature=true;
				if (match(trimmed,/^src\//)) push(repositories,trimmed);
			}
		}
		for (let path in fs.glob('/etc/opkg/keys/*') ?? []) if (file_exists(path)) push(keys,path);
	} else {
		let files=['/etc/apk/repositories'];
		for (let path in fs.glob('/etc/apk/repositories.d/*.list') ?? []) push(files,path);
		for (let path in files) {
			for (let line in split(read(path,65536) ?? '','\n'))
				if (length(trimstr(line)) && !match(trimstr(line),/^#/)) push(repositories,trimstr(line));
		}
		for (let path in fs.glob('/etc/apk/keys/*') ?? []) if (file_exists(path)) push(keys,path);
		signature=true; /* APK verifies repository signatures by default. */
	}
	if (!signature || !length(repositories) || !length(keys))
		return {ok:false,error:'dependency-feed-trust-unavailable',signature:signature,repositoryCount:length(repositories),keyCount:length(keys)};
	return {ok:true,signature:signature,repositoryCount:length(repositories),keyCount:length(keys)};
}

function dependency_preflight_checks(package_manager) {
	let disk=dependency_disk_check();
	if (!disk.ok) return disk;
	let trust=dependency_trust_check(package_manager);
	if (!trust.ok) return trust;
	return {ok:true,disk:disk,trust:trust};
}

function dependency_preflight_plan_safe(output, rc) {
	let text=`${output ?? ''}`;
	if (rc!=0) return {ok:false,error:'dependency-preflight-failed',reason:'solver-nonzero',rc:rc};
	for (let line in split(text,'\n')) {
		let normalized=replace(trimstr(line),/^\([0-9]+\/[0-9]+\)\s+/,'');
		let lower_line=lc(normalized);
		for (let pattern in [ 'Removing', 'Purging', 'Upgrading', 'Downgrading', 'Replacing' ])
			if (substr(lower_line,0,length(pattern)+1)==`${lc(pattern)} `) return {ok:false,error:'dependency-unsafe-package-plan',reason:pattern};
	}
	let lower=lc(text);
	for (let pattern in [ 'unable to select packages', 'no such package', 'uninstallable', 'conflict', 'unable to lock database', 'could not lock' ])
		if (index(lower,pattern)>=0) return {ok:false,error:'dependency-preflight-failed',reason:pattern};
	return {ok:true};
}

function dependency_spawn_phase(path,row,argv,phase) {
	let request_id=row.requestId, safe=safe_name(request_id);
	let output_path=`${state_dir()}/dependency-${safe}.log`, done_path=`${state_dir()}/dependency-${safe}.done`;
	let pid_path=`${state_dir()}/dependency-${safe}.pid`;
	fs.unlink(output_path);fs.unlink(done_path);
	row.phase=phase; row.outputPath=output_path; row.status='running'; row.error=null;
	if (!dependency_operation_save(row)) return {ok:false,error:'dependency-operation-persist-failed'};
	let shell_command=`(echo $$ >${shell_quote(pid_path)}; ${join(' ',map(argv,shell_quote))} >${shell_quote(output_path)} 2>&1; echo $? >${shell_quote(done_path)}) </dev/null >/dev/null 2>&1 &`;
	let spawn=run_shell(shell_command);
	if (!spawn.spawned || spawn.rc!=0) return {ok:false,error:'dependency-worker-spawn-failed'};
	return {ok:true};
}

function dependency_finish_operation(path,row,status,ok,error,extra) {
	if (row.status!='running') return false;
	row.status=status; row.ok=ok===true; row.error=error??null;
	for (let key in extra ?? {}) row[key]=extra[key];
	row.finishedMonotonicMs=monotonic_ms();
	dependency_operation_save(row);
	fs.unlink(`${state_dir()}/dependency-${safe_name(row.requestId)}.done`);
	if (row.outputPath) fs.unlink(row.outputPath);
	release_benchmark_lock('benchmark:global',`dependency:${row.requestId}`);
	history('dependency.prepare',{requestId:row.requestId,grantId:row.authorizationGrantId??null,
		packages:row.packages??[],ok:row.ok,phase:row.phase??null,exitCode:row.exitCode??null,
		preflightExitCode:row.preflightExitCode??null,missing:row.missing??[],error:row.error});
	if (autonomy_authorization_hook) autonomy_authorization_hook('dependencies-changed');
	return true;
}

function dependency_begin_install(path,row) {
	if (!authorization_allows('dependency_install')) {
		dependency_finish_operation(path,row,'cancelled',false,'dependency-install-authorization-revoked');
		return;
	}
	let disk=dependency_disk_check();
	if (!disk.ok) {
		dependency_finish_operation(path,row,'failed',false,disk.error,{preflightChecks:{...(row.preflightChecks??{}),finalDisk:disk}});
		return;
	}
	let argv=row.packageManager=='apk'
		? [ 'timeout','-k','5','240','apk','add','--no-interactive' ]
		: [ 'timeout','-k','5','240','opkg','install' ];
	for (let name in row.packages ?? []) push(argv,name);
	let spawn=dependency_spawn_phase(path,row,argv,'install');
	if (!spawn.ok) dependency_finish_operation(path,row,'failed',false,spawn.error);
}

function dependency_poll_operations() {
	dependency_poll_timer=null;
	let pending=false;
	for (let path in fs.glob(`${dependency_operation_dir()}/*.json`) ?? []) {
		let row=json_read(path,null);
		if (!row || row.status!='running') continue;
		let done_path=`${state_dir()}/dependency-${safe_name(row.requestId)}.done`;
		if (!file_exists(done_path)) { pending=true; continue; }
		let rc_text=trimstr(read(done_path,64) ?? ''), rc=match(rc_text,/^[0-9]+$/) ? +rc_text : null;
		let output=substr(trimstr(read(row.outputPath ?? '',8192) ?? ''),0,8192);
		if (row.phase=='preflight') {
			let plan=dependency_preflight_plan_safe(output,rc);
			row.preflightExitCode=rc; row.preflightOutput=output;
			row.preflightChecks={...(row.preflightChecks??{}),solver:plan};
			fs.unlink(done_path);
			if (!plan.ok) {
				dependency_finish_operation(path,row,'failed',false,plan.error,{exitCode:rc,output:output});
				continue;
			}
			dependency_begin_install(path,row);
			pending=true;
			continue;
		}
		row.exitCode=rc; row.output=output;
		installed_fields_invalidate();
		row.verified=[];row.missing=[];
		for (let name in row.packages ?? []) {
			let command=DEPENDENCY_PREPARATION_ALLOWLIST[name];
			let package_ok=package_installed(name), command_ok=command_exists(command);
			push(row.verified,{package:name,command:command,packageInstalled:package_ok,commandAvailable:command_ok});
			if (!package_ok || !command_ok) push(row.missing,name);
		}
		let ok=rc==0 && !length(row.missing);
		let status=ok?'completed':(rc==0?'uncertain':'failed');
		let error=ok?null:(rc==0?(length(row.missing)?'dependency-read-back-incomplete':'package-manager-exit-uncertain'):'package-manager-exit-nonzero');
		dependency_finish_operation(path,row,status,ok,error);
	}
	if (pending) dependency_poll_timer=uloop.timer(2000,dependency_poll_operations);
}

let dependency_recovery_done_boot = null;
function dependency_recover_interrupted() {
	let current_boot=boot_id();
	if (dependency_recovery_done_boot==current_boot) return;
	dependency_recovery_done_boot=current_boot;
	for (let path in fs.glob(`${dependency_operation_dir()}/*.json`) ?? []) {
		let row=json_read(path,null);
		if (!row || row.status!='running') continue;
		let done_path=`${state_dir()}/dependency-${safe_name(row.requestId)}.done`;
		if (file_exists(done_path)) { dependency_poll_operations(); continue; }
		let pid_path=`${state_dir()}/dependency-${safe_name(row.requestId)}.pid`;
		let pid=trimstr(read(pid_path,32) ?? '');
		let alive=row.createdBootId==boot_id() && match(pid,/^[0-9]+$/) && run_shell(`kill -0 ${pid} 2>/dev/null`).rc==0;
		if (alive) { if (!dependency_poll_timer) dependency_poll_timer=uloop.timer(2000,dependency_poll_operations); continue; }
		row.status='uncertain';row.ok=false;row.error=row.createdBootId==boot_id()?'package-worker-exit-without-completion':'package-operation-interrupted-by-boot';
		row.finishedMonotonicMs=monotonic_ms();row.recoveredBootId=current_boot;
		row.recoveryRequiresStatusReadback=true;
		json_write(path,row);
		release_benchmark_lock('benchmark:global',`dependency:${row.requestId}`);
	}
}

function dependency_prepare(msg) {
	let request_id=msg?.requestId;
	if (!request_id_valid(request_id)) return {ok:false,error:'invalid-idempotency-key'};
	if (!authorization_allows('dependency_install'))
		return {ok:false,error:'dependency-install-authorization-required'};
	if (!bool_cfg('main.failsafe', true))
		return {ok:false,error:'failsafe-required'};
	let prior=json_read(dependency_operation_path(request_id),null);
	if (prior) {
		if (prior.status=='running') return {ok:true,accepted:true,idempotent:true,operation:prior};
		/* Deferred means no package command was ever started. Reusing the same
		 * autonomy request ID after a competing A/B finishes must be able to
		 * retry safely. Terminal install outcomes remain idempotent records. */
		if (prior.status!='deferred')
			return {ok:prior.ok===true,idempotent:true,operation:prior,error:prior.error??null};
		fs.unlink(dependency_operation_path(request_id));
	}
	let requested=msg?.packages ?? [];
	if (type(requested)!='array' || length(requested)>8)
		return {ok:false,error:'invalid-dependency-package-selection'};
	if (!length(requested)) {
		let profile=profile_status();
		for (let name in profile.missingRecommendedPackages ?? [])
			if (DEPENDENCY_PREPARATION_ALLOWLIST[name]) push(requested,name);
	}
	let selected=[];
	for (let name in requested) {
		if (type(name)!='string' || !DEPENDENCY_PREPARATION_ALLOWLIST[name])
			return {ok:false,error:'dependency-package-not-preauthorized-or-not-automatic',package:name??null};
		if (index(selected,name)<0) push(selected,name);
	}
	let packages=[];
	for (let name in selected) if (!package_installed(name)) push(packages,name);
	let auth=authorization_status(), now=monotonic_ms();
	let row={schemaVersion:1,requestId:request_id,status:'running',ok:false,createdBootId:boot_id(),
		createdMonotonicMs:now,finishedMonotonicMs:null,authorizationGrantId:auth.grantId??null,
		authorizationRevision:auth.revision??0,packages:packages,packageManager:command_exists('apk')?'apk':(command_exists('opkg')?'opkg':null),
		exitCode:null,output:null,verified:[],missing:[],error:null};
	if (!dependency_operation_save(row)) return {ok:false,error:'dependency-operation-persist-failed'};
	if (!length(packages)) {
		row.status='completed';row.ok=true;row.finishedMonotonicMs=monotonic_ms();row.error=null;
		for (let name in requested) {
			let command=DEPENDENCY_PREPARATION_ALLOWLIST[name], available=command_exists(command);
			push(row.verified,{package:name,alreadyPresent:true,command:command,commandAvailable:available});
			if (!available) push(row.missing,name);
		}
		if (length(row.missing)) {
			row.ok=false; row.status='uncertain'; row.error='dependency-read-back-incomplete';
		}
		if (!dependency_operation_save(row)) return {ok:false,error:'dependency-operation-persist-failed'};
		return {ok:row.ok,idempotent:false,operation:row,error:row.error};
	}
	if (!row.packageManager) {
		row.status='failed';row.error='package-manager-unavailable';row.finishedMonotonicMs=monotonic_ms();
		dependency_operation_save(row);return {ok:false,error:row.error,operation:row};
	}
	let lock_domain='benchmark:global';
	let lock=acquire_benchmark_lock(lock_domain,`dependency:${request_id}`);
	if (!lock.ok) {
		row.status='deferred';row.error='benchmark-domain-lock-conflict';row.finishedMonotonicMs=monotonic_ms();
		dependency_operation_save(row);return {ok:false,error:row.error,operation:row,detail:lock.conflict??null};
	}
	let path=dependency_operation_path(request_id);
	let checks=dependency_preflight_checks(row.packageManager);
	if (!checks.ok) {
		row.phase='preflight'; row.preflightChecks=checks;
		dependency_finish_operation(dependency_operation_path(request_id),row,'failed',false,checks.error);
		return {ok:false,error:checks.error,detail:checks,operation:row};
	}
	row.preflightChecks=checks;
	let argv=row.packageManager=='apk'
		? [ 'timeout','-k','5','120','apk','add','--simulate','--no-interactive' ]
		: [ 'timeout','-k','5','120','opkg','--noaction','install' ];
	for (let name in packages) push(argv,name);
	let spawn=dependency_spawn_phase(path,row,argv,'preflight');
	if (!spawn.ok) {
		dependency_finish_operation(dependency_operation_path(request_id),row,'failed',false,spawn.error);
		return {ok:false,error:spawn.error,operation:row};
	}
	if (!dependency_poll_timer) dependency_poll_timer=uloop.timer(2000,dependency_poll_operations);
	return {ok:true,accepted:true,idempotent:false,operation:row};
}

/* ===== 14 自动 tick / 分析 / 状态 / 诊断 / 刷新 (7154–7413) ===== */
function clock_hhmm() {
	let r = run([ 'date', '+%H%M' ]);
	if (r.rc != 0) return null;
	let v = +trimstr(r.out);
	return v >= 0 && v <= 2359 ? v : null;
}

function cfg_hhmm(key, fallback) {
	let raw = replace(cfg(key, fallback), /:/g, '');
	let v = +raw;
	return v >= 0 && v <= 2359 ? v : +replace(fallback, /:/g, '');
}

function in_maintenance_window() {
	let now = clock_hhmm();
	if (now == null) return false;
	let start = cfg_hhmm('main.maintenance_start', '03:00');
	let end = cfg_hhmm('main.maintenance_end', '05:00');
	if (start == end) return false;
	return start < end ? (now >= start && now < end) : (now >= start || now < end);
}

function explicit_temporary_experiment_active() {
	/* Smart Approval is a short-lived, explicit decision by the person at the
	 * router. It starts a controlled experiment right away and is therefore
	 * not subject to the unattended maintenance window. */
	return authorization_allows('temporary_experiments', 'smart_approval');
}

function maintenance_window_allows_autonomous_experiment() {
	return in_maintenance_window() || explicit_temporary_experiment_active();
}

function assisted_low_traffic(current, runtime) {
	if (!runtime) return { pass: false, reason: 'path-target-unresolved' };
	/* Baseline is kept per runtime so a target-specific gate never borrows an
	 * interval measured on a different interface's counters. */
	let file = `${state_dir()}/telemetry/assisted-previous-${safe_name(runtime)}.json`;
	let prev = json_read(file, null);
	json_write(file, current);
	if (!prev || prev.bootId != current.bootId || prev.topologyGeneration != current.topologyGeneration)
		return { pass: false, reason: 'baseline-not-ready' };
	let dt = ((current.monotonicMs ?? 0) - (prev.monotonicMs ?? 0)) / 1000;
	if (dt <= 0) return { pass: false, reason: 'invalid-interval' };
	let a = prev.interfaces?.[runtime], b = current.interfaces?.[runtime];
	if (!a || !b) return { pass: false, reason: 'interface-counters-unavailable', runtimeName: runtime };
	let delta = max(0, (b.rxBytes ?? 0) - (a.rxBytes ?? 0)) + max(0, (b.txBytes ?? 0) - (a.txBytes ?? 0));
	let rate = delta / dt;
	let threshold = max(65536, int_cfg('main.assisted_max_bytes_per_second', 1048576));
	return { pass: rate <= threshold, bytesPerSecond: rate, threshold: threshold, runtimeName: runtime };
}

function assisted_auto_tick(current) {
	/* Legacy assisted_auto is migration input, never a grant. The single
	 * authorization record is the authority for all autonomous side effects. */
	if (!authorization_allows('policy_auto_apply', 'smart_autopilot') ||
		!authorization_allows('temporary_experiments', 'smart_autopilot'))
		return { enabled: false, state: 'awaiting-explicit-authorization' };
	/* The controller owns future smart-mode scheduling. Do not let this legacy
	 * second tick race the authorized safe-direct path. */
	return { enabled: false, state: 'superseded-by-autonomy-controller' };
}

function benchmark_active() {
	/* True while a controlled A/B experiment holds the global tuning domain on
	 * this boot.  Conservative must never auto-apply concurrently with it. */
	let lock = json_read(benchmark_lock_path('benchmark:global'), null);
	if (!lock || lock.bootId != boot_id()) return false;
	let session = json_read(benchmark_path(lock.sessionId), null);
	return benchmark_session_active(session);
}

function conservative_auto_tick(current) {
	/* Conservative is the DEFAULT automation mode (planning v0.3.2 Phase 6 /
	 * MANIFEST defaultProfile.automation=conservative): it is a real safe
	 * optimizer that auto-applies ONLY the v0.1 safe allowlist through the full
	 * transactional safety chain (capability -> compatibility -> ownership ->
	 * health guard -> locks -> snapshot -> transaction -> apply -> readback ->
	 * health verification -> commit -> rollback) inside apply_ring().  It never
	 * auto-applies benchmark/unsafe/unknown actions, and it never seizes
	 * preexisting values. */
	if (!authorization_allows('policy_auto_apply', 'smart_autopilot') ||
		!authorization_allows('temporary_experiments', 'smart_autopilot'))
		return { enabled: false, state: 'awaiting-explicit-authorization' };
	if (!current) return { enabled: true, state: 'telemetry-snapshot-unavailable' };
	if (!in_maintenance_window()) return { enabled: true, state: 'outside-maintenance-window' };
	let guard = system_guard();
	if (!guard.pass) return { enabled: true, state: 'health-guard', guard: guard };
	/* Never race an active benchmark experiment (holds the global tuning
	 * domain). */
	if (benchmark_active()) return { enabled: true, state: 'benchmark-active' };
	/* Backoff: a transient apply failure is rolled back by apply_ring, so the
	 * candidate would otherwise reappear every telemetry tick; require a quiet
	 * gap before retrying to avoid a hot loop. */
	let attempt = json_read(`${state_dir()}/conservative-last-attempt.json`, null);
	if (attempt && attempt.bootId == boot_id() && (monotonic_ms() - (attempt.monotonicMs ?? 0)) < max(120000, int_cfg('main.conservative_retry_ms', 300000)))
		return { enabled: true, state: 'backoff' };
	let actions = candidate_actions();
	if (!length(actions)) return { enabled: true, state: 'no-safe-candidate' };
	let context = smart_selector_context();
	/* A context that could not be scoped is not a licence to act on a guessed
	 * path: skip this pass and report the reason instead of selecting against a
	 * degraded context. */
	if (context.ok === false) {
		runtime_history('conservative.context-unavailable', { error: context.error });
		return { enabled: true, state: 'context-unavailable', error: context.error };
	}
	let selection = select_smart_action('conservative', actions, context);
	let action = smart_selector_action(selection, actions);
	if (!action || action.id == 'pm.noop') {
		runtime_history('conservative.noop', { selection: selection });
		return { enabled: true, state: action ? 'noop' : 'candidate-not-safe', selection: selection };
	}
	let target_ref = resolve_target(action.applyTarget);
	let traffic = assisted_low_traffic(current, target_ref?.runtimeName ?? null);
	if (!traffic.pass) return { enabled: true, state: 'traffic-gate', traffic: traffic };
	if (!authorization_allows('policy_auto_apply', 'smart_autopilot', action.id, action.applyTarget))
		return { enabled: false, state: 'authorization-scope-mismatch', actionId: action.id, target: action.applyTarget };
	json_write(`${state_dir()}/conservative-last-attempt.json`, { bootId: boot_id(), monotonicMs: monotonic_ms(), actionId: action.id, decisionId: selection.decisionId, source: selection.source });
	let result = selection.source == 'rill' && selection.decisionId ? apply_action({ actionId: action.id, target: action.applyTarget, executionSource: 'rill-advisory', decisionId: selection.decisionId }) : apply_ring(action);
	history('conservative.action', { actionId: action.id, target: action.applyTarget, ok: result.ok, state: result.ok ? 'applied' : 'failed', selection: selection, result: result });
	return { enabled: true, state: result.ok ? 'applied' : 'failed', actionId: action.id, selection: selection, traffic: traffic, result: result };
}

function analysis_report(allow_observe) {
	let caps=capabilities(), topo=topology(), guard=system_guard(), profile=profile_status(), findings=[], evidence=[];
	let unresolved=[];
	for (let p in topo.paths ?? []) {
		if (p.id == 'path:local-endpoint') continue;
		push(evidence,{kind:'path',id:p.id,routeIdentity:p.routeIdentity,routeProvider:p.routeProvider,resolved:p.routeResolved,targetRefs:p.targetRefs ?? []});
		if (!(p.routeResolved ?? false)) push(unresolved,p.id);
	}
	if (length(unresolved)) push(findings,{id:'topology.route-unresolved',severity:'block',confidence:'high',evidence:{paths:unresolved},recommendation:'Resolve the WAN-specific route identity before active forwarding benchmarks.'});
	if (!guard.pass) push(findings,{id:'system.health-guard',severity:'block',confidence:'high',evidence:{reasons:guard.reasons,health:guard.health},recommendation:'Do not auto-tune or benchmark until the health guard is clear.'});
	if (!profile.healthy) push(findings,{id:'profile.contract-degraded',severity:'degraded',confidence:'high',evidence:{missingRequiredPackages:profile.missingRequiredPackages,missingCommands:profile.missingCommands,missingCapabilities:profile.missingCapabilities,missingConditionalPackages:profile.missingConditionalPackages,targetMatched:profile.targetMatched},recommendation:'Satisfy the selected profile contract or deliberately select a smaller profile.'});
	let packet=null, port=null;
	for (let c in caps.capabilities ?? []) {
		if (c.id=='network.packet_steering.native') packet=c;
		if (c.id=='network.local_port_capacity') port=c;
	}
	if (packet?.availability=='available') push(findings,{id:'network.packet-steering-native',severity:'info',confidence:packet.confidence ?? 'high',evidence:packet.evidence,recommendation:'Respect the OpenWrt native provider; do not seize RPS ownership.'});
	let pressure=port?.evidence?.[0]?.observed?.conntrackPressure;
	if (pressure != null && pressure >= 0.70) push(findings,{id:'network.local-port-capacity',severity:'observe',confidence:port.confidence ?? 'high',evidence:port.evidence,recommendation:'Capacity pressure is relevant; preserve reserved ports and use benchmark-only changes.'});
	for (let a in candidate_actions()) push(findings,{id:`candidate.${a.id}`,severity:'recommend',confidence:'high',evidence:{applyTarget:a.applyTarget,affectedPaths:a.affectedPaths,params:a.params,risk:a.risk},recommendation:'Conservative candidate is supported by direct provider readback and remains transactional.'});
	let confidence = !length(unresolved) && guard.pass ? 'high' : (length(topo.paths ?? []) ? 'medium' : 'low');
	return {schemaVersion:2,topologyGeneration:topology_generation,confidence:confidence,evidence:evidence,findings:findings,guard:guard,profile:profile,integrations:integration_state(),platform:platform_info(),recommendations:recommendations(allow_observe)};
}

function conservative_disposition() {
	/* Conservative is a real safety optimizer, not a UI string.  It encodes
	 * exactly what the Core will and will not do automatically, so reviewers
	 * (and the behavioral tests) can assert the semantics rather than a label. */
	let automation = cfg('main.automation', 'conservative');
	let safe = candidate_actions();
	return {
		schemaVersion: 2,
		automation: automation,
		/* Conservative/Runtime: only the safe allowlist can ever auto-apply, and
		 * only through the full transactional path (ownership + precheck +
		 * backup + bounded apply + verification + rollback).  `conservative` is
		 * the default mode and drives conservative_auto_tick(); `manual` never
		 * auto-applies; `assisted` is double opt-in + additionally gated. */
		autoAppliesSafeAllowlistOnly: authorization_allows('policy_auto_apply', 'smart_autopilot'),
		/* Assisted Auto is double opt-in and additionally gated by maintenance
		 * window, health guard and target-specific low traffic. */
		assistedAutoEnabled: automation == 'assisted' && bool_cfg('main.assisted_auto', false),
		neverAutoApplies: [ 'benchmark', 'unsafe' ],
		seizesPreexisting: false,
		packetSteeringPolicy: 'observe-respect',
		/* Every write is transactional; nothing is directly applied outside the
		 * Core.  Rill is advisory only and cannot write state. */
		writesAreTransactional: true,
		benchmarkActionsAreUserInitiated: true,
		concrete: safe,
		explicitGuarantees: [
			'safe-allowlist-only', 'never-seize-preexisting', 'observe-respect-packet-steering',
			'ownership-precheck-backup-verify-rollback', 'benchmark-user-initiated-only',
			'no-apply-outside-core', 'rill-advisory-only'
		]
	};
}

function status() {
	let guard = system_guard();
	let profile = profile_status();
	return {
		version: VERSION, running: true, automation: cfg('main.automation', 'smart_approval'), goal: cfg('main.goal', 'balanced'),
		coreInstanceId: core_instance_identity, telemetry: bool_cfg('main.telemetry', true), history: bool_cfg('main.history', true), failsafe: bool_cfg('main.failsafe', true),
		topologyGeneration: topology_generation, bootId: boot_id(),
		profile: profile, healthGuard: guard, rill: rill_status(), nativePacketSteering: packet_steering_capability(), platform: platform_info(),
		automationDisposition: conservative_disposition(), authorization: authorization_status(),
		assistedAuto: { enabled: authorization_allows('policy_auto_apply', 'smart_autopilot'), maintenanceWindow: [ cfg('main.maintenance_start','03:00'), cfg('main.maintenance_end','05:00') ] }
	};
}

function resource_usage() {
	let vmrss=null, vmsize=null, pid=null;
	for (let line in split(read('/proc/self/status') ?? '', '\n')) {
		let m=match(line,/^VmRSS:\s+([0-9]+)\s+kB/); if (m) vmrss=+m[1];
		m=match(line,/^VmSize:\s+([0-9]+)\s+kB/); if (m) vmsize=+m[1];
		m=match(line,/^Pid:\s+([0-9]+)/); if (m) pid=+m[1];
	}
	let rill_dir=cfg('runtime.state_dir',`${persist_dir()}/rill`);
	let hs=fs.stat(`${persist_dir()}/history.jsonl`), outcomes=fs.stat(`${rill_dir}/validated-outcomes.tsv`), ledger=fs.stat(`${rill_dir}/decision-ledger.jsonl`);
	let counters = {};
	for (let key in keys(rill_runtime_counters)) counters[key] = rill_runtime_counters[key];
	let prepared=0, pending=0, sent_unknown=0, executing=0, intervention=0, active=0, retired=0, journal_bytes=0, journal_files=0;
	for (let path in fs.glob(`${persist_dir()}/rill-executions/*.json`) ?? []) {
		let row=json_read(path,null);
		let stat=fs.stat(path); journal_files++; journal_bytes += stat?.size ?? 0;
		if (rill_execution_active(row)) active++;
		if (row?.executionState == 'executing') executing++;
		if (row?.executionState == 'intervention-required') intervention++;
		if (match(row?.executionState ?? '', /^retired-/)) retired++;
		if (row?.executionState == 'outcome-prepared') prepared++;
		if (row?.executionState == 'outcome-pending') pending++;
		if (row?.executionState == 'sent-unknown') sent_unknown++;
	}
	counters.rillDecisionAvailable = length(keys(rill_bindings));
	counters.rillOutcomePrepared = prepared;
	counters.rillOutcomePending = pending;
	counters.rillOutcomeSentUnknown = sent_unknown;
	counters.rillExecutionActive = active;
	counters.rillExecutionExecuting = executing;
	counters.rillExecutionInterventionRequired = intervention;
	counters.rillExecutionRetired = retired;
	counters.pmPersistentWrites = persistent_write_count;
	counters.expectedRuntimePersistenceEvents = rill_runtime_counters.rillObserveAccepted + rill_runtime_counters.rillOutcomeAccepted + rill_runtime_counters.rillOutcomeReconciled;
	counters.persistenceAccounting = 'logical/inferred-from-pinned-rill-contract';
	return {corePid:pid,coreVmRssKiB:vmrss,coreVmSizeKiB:vmsize,corePersistentWritesSinceStart:persistent_write_count,corePersistentWriteBytesSinceStart:persistent_write_bytes,persistentHistoryBytes:hs?.size ?? 0,rillOutcomeBytes:outcomes?.size ?? 0,rillLedgerBytes:ledger?.size ?? 0,historyLineLimit:MAX_HISTORY_LINES,rillCounters:counters,rillBounds:{runtimeStateFileBytes:4194304,bindingCacheEntries:RILL_BINDINGS_MAX,executionJournalMaxFiles:RILL_EXECUTION_JOURNAL_MAX_FILES,executionJournalMaxBytes:RILL_EXECUTION_JOURNAL_MAX_BYTES,retiredExecutionRetentionMax:RETIRED_EXECUTION_RETENTION_MAX},rillExecutionHealth:{interventionRequired:intervention > 0,interventionRequiredCount:intervention,active:active,executing:executing,retired:retired,journalFileCount:journal_files,journalBytes:journal_bytes}};
}

function diagnostics() {
	return {
		status: status(), capabilities: capabilities(), topology: topology(), targets: target_refs(), paths: topology().paths,
		integrations: integration_state(), recommendations: recommendations(false), transactions: transaction_list(), locks: lock_list(),
		/* Diagnostics must stay a bounded observability surface: sessions are
		 * projected through the same response shaper as benchmark_status so the
		 * frozen nftSnapshot/health evidence cannot grow the ubus reply past the
		 * transport limit and take the whole Core down. */
		benchmarks: benchmark_status_list(50), history: read_lines(`${persist_dir()}/history.jsonl`, 100), telemetry: telemetry_snapshot(), resources: resource_usage(), profile: profile_status(), analysis: analysis_report(false)
	};
}

function topology_signature(t) {
	let rows=[];
	for (let i in t.interfaces ?? []) push(rows,sprintf('if:%s|%s|%s|%s|%s',i.name ?? '',i.l3Device ?? '',i.up ?? '',i.proto ?? '',i.device ?? ''));
	for (let d in t.devices ?? []) push(rows,sprintf('dev:%s|%s|%s|%s',d.name ?? '',d.targetRef ?? '',d.driver ?? '',d.operstate ?? ''));
	for (let p in t.paths ?? []) push(rows,sprintf('path:%s|%s|%s|%s|%s',p.id ?? '',p.wanInterface ?? '',p.routeIdentity ?? '',join(',',p.targetRefs ?? []),join(',',p.workloadClass ?? [])));
	return stable_list_hash('topology-v2',rows);
}

function refresh(reason) {
	/* A topology/interface/firewall event is exactly the signal that the
	 * cached live-state views are stale, so drop them before re-reading. */
	nft_snapshot_invalidate();
	integration_fingerprint_invalidate();
	installed_fields_invalidate();
	benchmark_catalog_invalidate();
	let observed=topology(), signature=topology_signature(observed), changed=false;
	if (last_topology_signature == null) last_topology_signature=signature;
	else if (signature != last_topology_signature) { topology_generation++; last_topology_signature=signature; changed=true; }
	let replay_reason=reason == 'boot' ? 'boot' : (match(reason ?? '', /device|interface|rtnl/) ? 'device_up' : 'topology_change');
	let replay=changed || reason == 'boot' ? replay_policies(replay_reason) : [];
	if (changed) rill_invalidate_runtime_decisions(reason ?? 'topology-change');
	runtime_history('topology.refresh',{reason:reason ?? 'manual',changed:changed,topologySignature:signature,topologyGeneration:topology_generation,replay:replay});
	if (autonomy_refresh_hook) autonomy_refresh_hook(reason ?? 'manual');
	return {ok:true,changed:changed,topologyGeneration:topology_generation,replay:replay,rillAdvisoryInvalidated:changed};
}

/* ===== 15 Verified Plan (7414–7970) ===== */
const AUTONOMY_TASK_SCHEMA_VERSION = 1;
const VERIFIED_PLAN_SCHEMA_VERSION = 1;
const VERIFIED_PLAN_STATES = [ 'awaiting_approval', 'approved', 'rejected', 'applied', 'restored', 'expired', 'invalidated', 'failed' ];
/* Promotion evidence is a bounded group, not one favorable A/B.  Four recent
 * consecutive valid attempts are required; the first is warm-up and the
 * remaining three must all clear the existing per-attempt safety gates. */
const VERIFIED_PLAN_EVIDENCE_ATTEMPTS = 4;
const VERIFIED_PLAN_EVIDENCE_WARMUP = 1;
const VERIFIED_PLAN_EVIDENCE_EVALUATED = 3;
const VERIFIED_PLAN_MIN_REWARD = 0.03;
const VERIFIED_PLAN_MAX_REWARD_CV = 0.50;

function verified_plans_dir() {
	return `${persist_dir()}/plans`;
}

function verified_plan_path(plan_id) {
	if (type(plan_id) != 'string' || !match(plan_id, /^plan-[a-f0-9]{64}$/)) return null;
	return `${verified_plans_dir()}/${plan_id}.json`;
}

function verified_plan_digest(plan) {
	return type(plan?.content) == 'object' ? sha256_json(plan.content) : null;
}

function verified_plan_read(plan_id) {
	let path = verified_plan_path(plan_id), row = path ? json_read(path, null) : null;
	if (type(row) != 'object' || row.schemaVersion != VERIFIED_PLAN_SCHEMA_VERSION || row.planId != plan_id ||
		type(row.revision) != 'int' || row.revision < 1 || index(VERIFIED_PLAN_STATES, row.status) < 0 ||
		type(row.content) != 'object' || type(row.contentDigest) != 'string' ||
		row.contentDigest != verified_plan_digest(row) || row.planId != `plan-${row.contentDigest}`)
		return null;
	return row;
}

function verified_plan_save(row) {
	if (type(row) != 'object' || type(row.content) != 'object') return false;
	let digest = verified_plan_digest(row);
	if (!digest) return false;
	row.contentDigest = digest;
	row.planId = `plan-${digest}`;
	row.updatedMonotonicMs = monotonic_ms();
	ensure_dir(verified_plans_dir());
	return json_write(`${verified_plans_dir()}/${row.planId}.json`, row);
}

function verified_plan_context_mismatches(content) {
	let now=benchmark_context(content.evaluationPath,benchmark_masked_keys(content.actionId)), expected=content.context;
	return {
		capabilityHash: now.capabilityHash==expected.capabilityHash ? null : {expected:expected.capabilityHash,actual:now.capabilityHash},
		topologyGeneration: topology_generation==expected.topologyGeneration ? null : {expected:expected.topologyGeneration,actual:topology_generation},
		routeIdentity: now.routeIdentity==expected.routeIdentity ? null : {expected:expected.routeIdentity,actual:now.routeIdentity},
		integrationFingerprint: now.integrationFingerprint==expected.integrationFingerprint ? null : {expected:expected.integrationFingerprint,actual:now.integrationFingerprint},
		corePayloadSha256: now.corePayloadSha256==expected.corePayloadSha256 ? null : {expected:expected.corePayloadSha256,actual:now.corePayloadSha256},
		goal: now.goal==expected.goal ? null : {expected:expected.goal,actual:now.goal},
		workloadHash: stable_list_hash('workload',now.workloadClass)==expected.workloadHash ? null :
			{expected:expected.workloadHash,actual:stable_list_hash('workload',now.workloadClass),workloadClass:now.workloadClass}
	};
}

function verified_plan_environment_ok(content) {
	if (type(content) != 'object' || type(content.context) != 'object') return { ok:false, reason:'plan-context-missing' };
	let now = benchmark_context(content.evaluationPath, benchmark_masked_keys(content.actionId));
	let expected = content.context;
	if (now.capabilityHash != expected.capabilityHash || topology_generation != expected.topologyGeneration ||
		now.routeIdentity != expected.routeIdentity || now.integrationFingerprint != expected.integrationFingerprint ||
		now.corePayloadSha256 != expected.corePayloadSha256 || now.corePayloadSha256 == null ||
		now.goal != expected.goal || stable_list_hash('workload', now.workloadClass) != expected.workloadHash)
		return { ok:false, reason:'plan-environment-drift', mismatches:verified_plan_context_mismatches(content) };
	let live=benchmark_provider_plan_with_failure_guard(content.actionId,content.evaluationPath), frozen=content.provider;
	if (!live.ok || live.kind!=frozen?.kind || live.resource!=frozen?.resource || `${live.before}`!=`${frozen.before}` || `${live.candidate}`!=`${frozen.candidate}`)
		return {ok:false,reason:'plan-provider-state-drift',actual:live.ok?{kind:live.kind,resource:live.resource,before:live.before,candidate:live.candidate}:{error:live.error}};
	return { ok:true };
}

function verified_plan_evidence_number(value) {
	return smart_num(value, null);
}

function verified_plan_median(values) {
	if (!length(values)) return null;
	let sorted=slice(values,0);
	sort(sorted,function(a,b){return a-b;});
	let middle=int(length(sorted)/2);
	return length(sorted)%2 ? sorted[middle] : (sorted[middle-1]+sorted[middle])/2;
}

function verified_plan_evidence_group_sessions(anchor, expected_session_ids) {
	/* The group is deliberately selected from consecutive attempts for the
	 * exact same candidate.  Callers cannot omit an unfavorable prior run and
	 * then ask the aggregator to cherry-pick the remaining sessions. */
	let wanted=anchor?.candidateId ?? anchor?.authorizationTargetRef ?? null;
	let selected=[];
	if (type(expected_session_ids)=='array') {
		if (length(expected_session_ids)!=VERIFIED_PLAN_EVIDENCE_ATTEMPTS)
			return {ok:false,error:'verified-plan-evidence-group-invalid',reason:'session-count'};
		for (let sid in expected_session_ids) {
			if (type(sid)!='string' || !match(sid,/^bench-[A-Za-z0-9_.-]{8,100}$/))
				return {ok:false,error:'verified-plan-evidence-group-invalid',reason:'session-id'};
			let row=json_read(benchmark_path(sid),null);
			if (!row) return {ok:false,error:'verified-plan-evidence-session-missing',sessionId:sid};
			push(selected,row);
		}
	} else {
		let matching=[];
		for (let row in benchmark_list()) {
			let identity=row.candidateId ?? row.authorizationTargetRef ?? null;
			/* Select the latest consecutive attempts for this exact candidate.
			 * Other candidates have separate evidence histories; unfavorable
			 * runs of THIS candidate are never filtered out. */
			if (row.measurementClass=='controlled_ab' && row.actionId==anchor?.actionId &&
				row.evaluationPath==anchor?.evaluationPath && identity==wanted && row.goal==anchor?.goal)
				push(matching,row);
		}
		sort(matching,function(a,b){
			let ae=smart_num(benchmark_session_response(a).createdEpochMs,0);
			let be=smart_num(benchmark_session_response(b).createdEpochMs,0);
			if (ae!=be) return ae-be;
			return smart_num(a.createdMonotonicMs,0)-smart_num(b.createdMonotonicMs,0);
		});
		if (length(matching)<VERIFIED_PLAN_EVIDENCE_ATTEMPTS)
			return {ok:false,error:'verified-plan-insufficient-repeated-evidence',gates:{
				requiredAttempts:VERIFIED_PLAN_EVIDENCE_ATTEMPTS,availableAttempts:length(matching),
				warmupAttempts:VERIFIED_PLAN_EVIDENCE_WARMUP,evaluatedAttempts:VERIFIED_PLAN_EVIDENCE_EVALUATED}};
		selected=slice(matching,length(matching)-VERIFIED_PLAN_EVIDENCE_ATTEMPTS);
	}
	if (length(selected)!=VERIFIED_PLAN_EVIDENCE_ATTEMPTS)
		return {ok:false,error:'verified-plan-evidence-group-invalid',reason:'selection-count'};
	if (anchor?.sessionId) {
		let anchor_included=false;
		for (let row in selected) if (row.sessionId==anchor.sessionId) anchor_included=true;
		if (!anchor_included) return {ok:false,error:'verified-plan-anchor-not-in-recent-evidence-group'};
	}
	return {ok:true,selected:selected,wanted:wanted};
}

function verified_plan_evidence_group_completeness(anchor, selected, wanted) {
	let ids=[], attempts=[], provider_signature=null;
	for (let session in selected) {
		let sid=session.sessionId;
		if (index(ids,sid)>=0) return {ok:false,error:'verified-plan-evidence-group-invalid',reason:'duplicate-session'};
		push(ids,sid);
		let identity=session.candidateId ?? session.authorizationTargetRef ?? null;
		if (session.actionId!=anchor?.actionId || session.evaluationPath!=anchor?.evaluationPath ||
			identity!=wanted || session.goal!=anchor?.goal || session.measurementClass!='controlled_ab' ||
			session.corePayloadSha256!=anchor?.corePayloadSha256 || session.corePayloadSha256==null ||
			session.capabilityHash!=anchor?.capabilityHash || session.topologyGeneration!=anchor?.topologyGeneration ||
			session.routeIdentity!=anchor?.routeIdentity || session.integrationFingerprint!=anchor?.integrationFingerprint ||
			stable_list_hash('workload',session.workloadClass ?? [])!=stable_list_hash('workload',anchor?.workloadClass ?? []) ||
			!methodology_matches(anchor.companion?.methodology ?? anchor.companion,session.companion?.methodology ?? session.companion))
			return {ok:false,error:'verified-plan-evidence-context-mismatch',sessionId:sid};
		let reward=verified_plan_evidence_number(session.result?.reward);
		let c0=verified_plan_evidence_number(session.result?.controlBitsPerSecond);
		let c1=verified_plan_evidence_number(session.result?.candidateBitsPerSecond);
		let l0=verified_plan_evidence_number(session.controlEvidence?.latencyP95Ms);
		let l1=verified_plan_evidence_number(session.candidateEvidence?.latencyP95Ms);
		let cm=measurement_methodology(session.controlEvidence), nm=measurement_methodology(session.candidateEvidence);
		/* Measurement caliber v2: sampling only.  The 1.10x p95 gate is
		 * unchanged; the exact 50 x 200 ms fixed methodology and >=30
		 * post-warm-up samples are required on both legs, so a missing or
		 * unknown probe and any other request/interval pair cannot promote. */
		let loaded_latency=cm.latencyProbe=='icmp-echo-during-iperf' && nm.latencyProbe=='icmp-echo-during-iperf' &&
			cm.requestedLatencySamples==50 && nm.requestedLatencySamples==50 &&
			cm.latencyIntervalMs==200 && nm.latencyIntervalMs==200 &&
			cm.latencySamples>=30 && nm.latencySamples>=30 && cm.duration>=8 && nm.duration>=8 &&
			cm.latencyWarmupDiscardMs>=2000 && nm.latencyWarmupDiscardMs>=2000;
		let tx=json_read(tx_path(session.transactionId),null);
		let provider=tx?.before?.benchmark;
		let current_provider_signature=provider?sha256_json({kind:provider.kind,resource:provider.resource,path:provider.path??null,key:provider.key??null,service:provider.service??null,targetRef:provider.targetRef??null,before:provider.before,candidate:provider.candidate}):null;
		if (!provider_signature) provider_signature=current_provider_signature;
		if (!provider || current_provider_signature!=provider_signature)
			return {ok:false,error:'verified-plan-evidence-provider-mismatch',sessionId:sid};
		if (session.state!='completed' || session.result?.validated!==true || session.result?.health?.pass!==true ||
			session.result?.rolledBack!==true || session.result?.oneVariable!==true || session.measurementClass!='controlled_ab' ||
			reward==null || c0==null || c1==null || c0<=0 || c1<=0 || l0==null || l1==null || l0<=0 || l1>l0*1.10 || !loaded_latency ||
			!tx || tx.state!='rolled_back' || tx.verification?.rollbackReadBack!='pass')
			return {ok:false,error:'verified-plan-evidence-attempt-invalid',sessionId:sid,gates:{
				completed:session.state=='completed',validated:session.result?.validated===true,
				healthPass:session.result?.health?.pass===true,rolledBack:session.result?.rolledBack===true,
				oneVariable:session.result?.oneVariable===true,p95LatencyWithinTenPercent:l0!=null&&l1!=null&&l0>=0&&l1<=l0*1.10,
				loadedLatencyMethodology:loaded_latency,
				rollbackReadBack:tx?.verification?.rollbackReadBack=='pass'}};
		let throughput_delta=(c1-c0)/c0;
		push(attempts,{sessionId:sid,transactionId:session.transactionId,reward:reward,
			controlBitsPerSecond:c0,candidateBitsPerSecond:c1,throughputImprovement:throughput_delta,
			controlLatencyP95Ms:l0,candidateLatencyP95Ms:l1,rollbackReadBack:'pass',
			warmup:length(attempts)<VERIFIED_PLAN_EVIDENCE_WARMUP});
	}
	return {ok:true,ids:ids,attempts:attempts};
}

function verified_plan_evidence_group_aggregate(attempts, ids) {
	let rewards=[], throughput_deltas=[], p95_ratios=[];
	let evaluated=slice(attempts,VERIFIED_PLAN_EVIDENCE_WARMUP);
	for (let row in evaluated) {
		push(rewards,row.reward);push(throughput_deltas,row.throughputImprovement);push(p95_ratios,row.candidateLatencyP95Ms/row.controlLatencyP95Ms);
	}
	let mean=0;for (let value in rewards) mean+=value;mean/=length(rewards);
	let median=verified_plan_median(rewards), throughput_median=verified_plan_median(throughput_deltas);
	let variance=0;for (let value in rewards) variance+=(value-mean)**2;variance/=length(rewards);
	let worst_p95=0;for (let value in p95_ratios) if (value>worst_p95) worst_p95=value;
	let gates={
		requiredAttempts:VERIFIED_PLAN_EVIDENCE_ATTEMPTS,evaluatedAttempts:length(evaluated),
		minimumMeanReward:VERIFIED_PLAN_MIN_REWARD,meanReward:mean,medianReward:median,
		maximumRewardVariance:mean>0?(mean*VERIFIED_PLAN_MAX_REWARD_CV)**2:null,rewardVariance:variance,
		medianThroughputImproved:throughput_median!=null&&throughput_median>0,
		noSevereThroughputRegression:true,p95LatencyWithinTenPercent:worst_p95<=1.10,
		allRollbackReadBackPass:true};
	for (let row in evaluated) {
		if (row.throughputImprovement < -0.02) gates.noSevereThroughputRegression=false;
	}
	gates.eachEvaluatedRewardAtLeastMinimum=true;
	for (let row in evaluated) if (row.reward<VERIFIED_PLAN_MIN_REWARD) gates.eachEvaluatedRewardAtLeastMinimum=false;
	gates.rewardStable=mean>0&&variance<=(mean*VERIFIED_PLAN_MAX_REWARD_CV)**2;
	gates.promotion=mean>=VERIFIED_PLAN_MIN_REWARD&&median>=VERIFIED_PLAN_MIN_REWARD&&
		gates.rewardStable&&gates.medianThroughputImproved&&gates.noSevereThroughputRegression&&
		gates.p95LatencyWithinTenPercent&&gates.eachEvaluatedRewardAtLeastMinimum;
	let evidence={schemaVersion:1,selection:'recent-consecutive-same-candidate',sessionIds:ids,
		warmupSessionIds:slice(ids,0,VERIFIED_PLAN_EVIDENCE_WARMUP),
		evaluatedSessionIds:slice(ids,VERIFIED_PLAN_EVIDENCE_WARMUP),
		attempts:attempts,rewardMean:mean,rewardMedian:median,rewardVariance:variance,
		throughputMedianImprovement:throughput_median,worstP95Ratio:worst_p95,gates:gates};
	return {ok:gates.promotion===true,error:gates.promotion?'verified-plan-evidence-group-qualified':'verified-plan-repeated-evidence-gates-failed',
		evidence:evidence,gates:gates};
}

function verified_plan_evidence_group(anchor, expected_session_ids) {
	let selection=verified_plan_evidence_group_sessions(anchor, expected_session_ids);
	if (selection.ok !== true) return selection;
	let checked=verified_plan_evidence_group_completeness(anchor, selection.selected, selection.wanted);
	if (checked.ok !== true) return checked;
	return verified_plan_evidence_group_aggregate(checked.attempts, checked.ids);
}


function verified_plan_create(msg) {
	let sid=msg?.sessionId;
	if (type(sid) != 'string' || !match(sid,/^bench-[A-Za-z0-9_.-]{8,100}$/)) return {ok:false,error:'invalid-benchmark-session-id'};
	let session=json_read(benchmark_path(sid),null);
	if (!session || session.state != 'completed' || session.result?.validated !== true || session.result?.health?.pass !== true)
		return {ok:false,error:'benchmark-evidence-not-eligible'};
	/* Reconcile re-entry must be idempotent before any environment comparison:
	 * once an Autopilot plan is applied the live provider value *is* the plan's
	 * candidate, so a second environment check would report drift and mark a
	 * perfectly healthy task blocked.  Apply still revalidates the environment
	 * at verified_plan_apply time, so returning the existing plan here cannot
	 * bypass the drift gate. */
	for (let p in fs.glob(`${verified_plans_dir()}/*.json`) ?? []) {
		let prior=json_read(p,null);
		if (prior?.content?.evidence?.benchmarkSessionId == sid && index(['awaiting_approval','approved','applied','restored'],prior.status)>=0)
			return {ok:true,idempotent:true,plan:prior};
	}
	let repeated=verified_plan_evidence_group(session);
	if (!repeated.ok)
		return {ok:false,error:repeated.error,gates:repeated.gates ?? null,evidence:repeated.evidence ?? null};
	let reward=repeated.evidence.rewardMean, c0=smart_evidence_num(session.result.controlBitsPerSecond, null), c1=smart_evidence_num(session.result.candidateBitsPerSecond, null);
	let l0=smart_evidence_num(session.controlEvidence?.latencyP95Ms, -1), l1=smart_evidence_num(session.candidateEvidence?.latencyP95Ms, -1);
	let tx=json_read(tx_path(session.transactionId),null), provider=tx?.before?.benchmark;
	if (!tx || tx.state != 'rolled_back' || tx.verification?.rollbackReadBack != 'pass' ||
		(provider?.before == null && provider?.kind != 'uci-firewall') || provider?.candidate == null)
		return {ok:false,error:'benchmark-restore-proof-missing'};
	let env=verified_plan_environment_ok({actionId:session.actionId,evaluationPath:session.evaluationPath,provider:provider,context:{
		capabilityHash:session.capabilityHash,topologyGeneration:session.topologyGeneration,routeIdentity:session.routeIdentity,
		integrationFingerprint:session.integrationFingerprint,corePayloadSha256:session.corePayloadSha256,goal:session.goal,workloadHash:stable_list_hash('workload',session.workloadClass)
	}});
	if (!env.ok) return {ok:false,error:env.reason,detail:env.actual ?? null};
	let auth=authorization_status(), now=monotonic_ms(), content={
		schemaVersion:1,actionId:session.actionId,targetRef:provider.targetRef?.stableId ?? provider.resource,
		provider:{kind:provider.kind,resource:provider.resource,path:provider.path ?? null,key:provider.key ?? null,service:provider.service ?? null,targetRef:provider.targetRef ?? null,rows:provider.rows ?? null,before:provider.before,candidate:provider.candidate},
		evaluationPath:session.evaluationPath,context:{capabilityHash:session.capabilityHash,topologyGeneration:session.topologyGeneration,routeIdentity:session.routeIdentity,integrationFingerprint:session.integrationFingerprint,corePayloadSha256:session.corePayloadSha256,goal:session.goal,workloadHash:stable_list_hash('workload',session.workloadClass)},
		evidence:{benchmarkSessionId:sid,transactionId:session.transactionId,measurementClass:session.measurementClass,reward:reward,controlBitsPerSecond:c0,candidateBitsPerSecond:c1,controlLatencyP95Ms:l0,candidateLatencyP95Ms:l1,healthPass:true,rollbackReadBack:'pass',repeated:repeated.evidence},
		authorization:{grantId:session.authorization?.grantId ?? null,revision:session.authorization?.revision ?? 0},
		generatedBootId:boot_id(),generatedMonotonicMs:now,expiresMonotonicMs:now+1800000,runtimeLeaseSeconds:1800,risk:'caution',rollback:'restore exact captured provider value if current value remains PM-owned',
		impact:{actionId:session.actionId,target:provider.targetRef?.stableId ?? provider.resource,pathId:session.evaluationPath}
	};
	let current_grant=authorization_record(), authorization_probe={authorization:session.authorization,
		actionId:content.actionId,evaluationSemantics:session.evaluationSemantics ?? benchmark_semantics(session.actionId),
		authorizationTargetRef:content.targetRef};
	if (!current_grant || current_grant.status!='active' || current_grant.grantId!=session.authorization?.grantId ||
		current_grant.revision!=session.authorization?.revision ||
		!authorization_allows_benchmark(current_grant,authorization_probe))
		return {ok:false,error:'authorization-changed-before-plan-creation'};
	let row={schemaVersion:VERIFIED_PLAN_SCHEMA_VERSION,revision:1,status:'awaiting_approval',content:content,contentDigest:null,createdBootId:boot_id(),createdMonotonicMs:now,updatedMonotonicMs:now,requestHistory:[],approval:null,transactionId:null,result:null};
	if (!verified_plan_save(row)) return {ok:false,error:'verified-plan-persist-failed'};
	history('verified-plan.created',{planId:row.planId,actionId:content.actionId,evidenceSessionId:sid});
	return {ok:true,idempotent:false,plan:row};
}

function verified_plan_restore_retryable(row) {
	let txid=row?.transactionId ?? row?.result?.transactionId;
	let tx=txid ? json_read(tx_path(txid),null) : null;
	return !!tx && tx.result?.verifiedPlanId==row.planId && tx.bootId==boot_id() &&
		(tx.state=='committed' || (tx.state=='failed' && tx.verification?.rollbackReadBack=='fail' && !!tx.before?.benchmark));
}

function verified_plan_transaction_already_restored(row) {
	if (index([ 'applied', 'failed' ], row?.status)<0 || row.appliedBootId!=boot_id()) return false;
	let txid=row.transactionId ?? row.result?.transactionId;
	let tx=txid ? json_read(tx_path(txid),null) : null;
	return !!tx && tx.result?.verifiedPlanId==row.planId && tx.state=='rolled_back' &&
		tx.verification?.rollbackReadBack=='pass';
}

function verified_plan_status_projection(row) {
	let valid=row.contentDigest==verified_plan_digest(row) && row.planId==`plan-${row.contentDigest}`;
	let projection={planId:row.planId ?? null,revision:row.revision ?? 0,status:valid?row.status:'invalidated',
		contentDigest:row.contentDigest ?? null,actionId:row.content.actionId ?? null,targetRef:row.content.targetRef ?? null,
		evidence:row.content.evidence ?? null,expiresMonotonicMs:row.content.expiresMonotonicMs ?? null,
		transactionId:row.transactionId ?? null,reason:valid?null:'plan-content-digest-mismatch',
		evaluationPath:row.content.evaluationPath ?? null,provider:row.content.provider ?? null,
		risk:row.content.risk ?? null,rollback:row.content.rollback ?? null,impact:row.content.impact ?? null,
		approval:row.approval ?? null,result:row.result ?? null,generatedBootId:row.content.generatedBootId ?? null,
		appliedBootId:row.appliedBootId ?? null,appliedMonotonicMs:row.appliedMonotonicMs ?? null,
		leaseExpiresMonotonicMs:row.leaseExpiresMonotonicMs ?? null};
	if (valid && verified_plan_transaction_already_restored(row)) {
		projection.status='restored';
		projection.reason='transaction-rollback-verified';
		projection.restoreRetryable=false;
	} else if (valid && row.status=='applied' && (row.appliedBootId!=boot_id() || monotonic_ms()>=row.leaseExpiresMonotonicMs)) {
		projection.status=row.appliedBootId!=boot_id()?'expired':'restoring';
		projection.reason=row.appliedBootId!=boot_id()?'lease-ended-on-reboot':'runtime-lease-expired';
	} else if (valid && row.status=='failed') {
		projection.restoreRetryable=verified_plan_restore_retryable(row);
	} else if (valid && index(['awaiting_approval','approved'],row.status)>=0) {
		if (row.content.generatedBootId!=boot_id() || monotonic_ms()>=row.content.expiresMonotonicMs) {
			projection.status='expired'; projection.reason='plan-expired-or-rebooted';
		} else {
			let auth=authorization_status();
			let expected_grant=row.status=='approved' ? row.approval?.grantId : row.content.authorization?.grantId;
			let expected_revision=row.status=='approved' ? row.approval?.authorizationRevision : row.content.authorization?.revision;
			if (auth.status=='expired') {
				projection.status='expired'; projection.reason='authorization-expired';
			} else if (auth.status!='active' || auth.revision != expected_revision || auth.grantId != expected_grant) {
				projection.status='invalidated';
				projection.reason=row.status=='approved'?'authorization-changed-after-approval':'authorization-changed-since-evidence';
			} else {
				let env=verified_plan_environment_ok(row.content);
				if (!env.ok) { projection.status='invalidated'; projection.reason=env.reason; }
			}
		}
	}
	return projection;
}

function verified_plan_status(msg) {
	let rows=[];
	for (let p in fs.glob(`${verified_plans_dir()}/*.json`) ?? []) {
		let row=json_read(p,null);
		if (!row || type(row.content)!='object') continue;
		push(rows,verified_plan_status_projection(row));
	}
	sort(rows,function(a,b){return (b.expiresMonotonicMs??0)-(a.expiresMonotonicMs??0);});
	if (length(rows)>20) rows=slice(rows,0,20);
	let id=msg?.planId;
	if (id) for (let row in rows) if (row.planId==id) return {found:true,plan:row};
	return {plans:rows};
}

function verified_plan_change(msg, operation) {
	let id=msg?.planId,row=verified_plan_read(id),request=msg?.requestId;
	if (!row) return {ok:false,error:'verified-plan-not-found-or-content-invalid'};
	if (!request_id_valid(request)) return {ok:false,error:'invalid-idempotency-key'};
	if (index(row.requestHistory??[],request)>=0) return row.lastRequestId==request?{ok:true,idempotent:true,plan:row}:{ok:false,error:'stale-idempotency-key'};
	let expected=int(msg?.expectedRevision??-1);
	if (expected!=row.revision) return {ok:false,error:'stale-verified-plan-revision',expectedRevision:expected,currentRevision:row.revision};
	if (msg?.contentDigest!=row.contentDigest) return {ok:false,error:'verified-plan-content-digest-mismatch'};
	if (row.content.generatedBootId!=boot_id()||monotonic_ms()>=row.content.expiresMonotonicMs) return {ok:false,error:'verified-plan-expired'};
	if (row.status!='awaiting_approval') return {ok:false,error:'invalid-verified-plan-transition',state:row.status};
	let env=verified_plan_environment_ok(row.content);
	if (!env.ok) { row.status='invalidated';row.result={reason:env.reason};row.revision++;verified_plan_save(row);return {ok:false,error:env.reason}; }
	let auth=authorization_status();
	if (auth.status!='active' || auth.grantId!=row.content.authorization.grantId || auth.revision!=row.content.authorization.revision)
		return {ok:false,error:'authorization-changed-since-evidence'};
	if (operation=='approve') {
		row.status='approved';row.approval={approvedMonotonicMs:monotonic_ms(),grantId:auth.grantId,authorizationRevision:auth.revision,requestId:request};
	} else if (operation=='reject') {
		row.status='rejected';row.result={reason:'user-rejected',requestId:request};
	} else return {ok:false,error:'invalid-verified-plan-operation'};
	row.revision++;row.requestHistory??=[];push(row.requestHistory,request);while(length(row.requestHistory)>32)shift(row.requestHistory);row.lastRequestId=request;
	if (!verified_plan_save(row)) return {ok:false,error:'verified-plan-persist-failed'};
	history(`verified-plan.${operation}`,{planId:row.planId,contentDigest:row.contentDigest,authorizationRevision:auth.revision});
	return {ok:true,idempotent:false,plan:row};
}

function verified_plan_autopilot_authorized(content, auth) {
	auth=auth ?? authorization_status();
	let action=content?.actionId,target=content?.targetRef;
	return auth.status=='active' && auth.mode=='smart_autopilot' &&
		auth.grantId==content?.authorization?.grantId && auth.revision==content?.authorization?.revision &&
		authorization_allows('temporary_experiments','smart_autopilot',action,target) &&
		authorization_allows('policy_auto_apply','smart_autopilot',action,target);
}

function verified_plan_topology_warmup() {
	/* netifd evidence is loaded asynchronously after Core starts.  During that
	 * short window route filtering and workload classification can legitimately
	 * differ from the frozen plan even though the live network did not change.
	 * Do not roll back on that transient; wait for provider evidence.  The grace
	 * is bounded and does not delay lease expiry, authorization, transaction or
	 * provider-ownership checks in the monitor. */
	if (interface_dump_cache != null && device_dump_cache != null) return null;
	let age=monotonic_ms()-PM_CORE_STARTED_MONOTONIC_MS;
	if (age>=VERIFIED_PLAN_TOPOLOGY_GRACE_MS) return null;
	return {reason:'topology-provider-warmup',elapsedMs:age,graceMs:VERIFIED_PLAN_TOPOLOGY_GRACE_MS,
		interfacesReady:interface_dump_cache != null,devicesReady:device_dump_cache != null};
}

function verified_plan_context_matches(content) {
	let mismatches=verified_plan_context_mismatches(content);
	for (let key in keys(mismatches)) if (mismatches[key]!=null) return false;
	return true;
}

function verified_plan_finish_apply(row, tx, error, rollback) {
	row.status='failed';
	row.result={error:error,rollback:rollback?.ok?'restored':(rollback?.error??'failed'),transactionId:tx?.transactionId??null};
	row.revision++;
	verified_plan_save(row);
	return {ok:false,error:error,rollback:rollback,plan:row};
}

function schedule_verified_plan_monitor() {
	if (verified_plan_monitor_timer) return;
	verified_plan_monitor_timer=verified_plan_timer(1000,function(){verified_plan_monitor_tick();});
}

function verified_plan_apply(msg) {
	let id=msg?.planId,row=verified_plan_read(id),request=msg?.requestId;
	if (!row) return {ok:false,error:'verified-plan-not-found-or-content-invalid'};
	if (!request_id_valid(request)) return {ok:false,error:'invalid-idempotency-key'};
	if (index(row.requestHistory??[],request)>=0) return row.lastRequestId==request?{ok:true,idempotent:true,plan:row}:{ok:false,error:'stale-idempotency-key'};
	let expected=int(msg?.expectedRevision??-1);
	if (expected!=row.revision) return {ok:false,error:'stale-verified-plan-revision',expectedRevision:expected,currentRevision:row.revision};
	if (msg?.contentDigest!=row.contentDigest) return {ok:false,error:'verified-plan-content-digest-mismatch'};
	if (row.status!='approved') return {ok:false,error:'verified-plan-not-approved',state:row.status};
	if (row.content.generatedBootId!=boot_id()||monotonic_ms()>=row.content.expiresMonotonicMs) return {ok:false,error:'verified-plan-expired'};
	let auth=authorization_status();
	if (auth.status!='active'||auth.grantId!=row.approval?.grantId||auth.revision!=row.approval?.authorizationRevision||auth.revision!=row.content.authorization.revision)
		return {ok:false,error:'authorization-changed-after-approval'};
	if (auth.mode=='smart_approval') {
		if (!authorization_allows('temporary_experiments')) return {ok:false,error:'temporary-experiment-authorization-required'};
	} else if (auth.mode=='smart_autopilot') {
		if (!verified_plan_autopilot_authorized(row.content,auth)) return {ok:false,error:'autopilot-plan-scope-mismatch'};
	} else return {ok:false,error:'verified-plan-application-mode-not-qualified'};
	if (!verified_plan_context_matches(row.content)) { row.status='invalidated';row.result={reason:'plan-environment-drift'};row.revision++;verified_plan_save(row);return {ok:false,error:'plan-environment-drift'}; }
	let frozen=row.content.provider, live=benchmark_provider_plan_with_failure_guard(row.content.actionId,row.content.evaluationPath);
	let normalized=live.ok?{kind:live.kind,resource:live.resource,path:live.path??null,key:live.key??null,service:live.service??null,targetRef:live.targetRef??null,rows:live.rows??null,before:live.before,candidate:live.candidate}:null;
	if (!live.ok||sha256_json(normalized)!=sha256_json(frozen)) { row.status='invalidated';row.result={reason:'plan-provider-state-drift'};row.revision++;verified_plan_save(row);return {ok:false,error:'plan-provider-state-drift'}; }
	let guard=system_guard();
	if (!guard.pass) return {ok:false,error:'health-guard-blocked',guard:guard};
	let session=json_read(benchmark_path(row.content.evidence.benchmarkSessionId),null);
	if (!session||session.state!='completed'||session.result?.validated!==true||session.result?.reward==null)
		return {ok:false,error:'verified-plan-evidence-no-longer-valid'};
	let repeated=verified_plan_evidence_group(session,row.content.evidence.repeated?.sessionIds);
	if (!repeated.ok || sha256_json(repeated.evidence)!=sha256_json(row.content.evidence.repeated))
		return {ok:false,error:'verified-plan-repeated-evidence-changed',detail:repeated.error??'digest-mismatch',gates:repeated.gates??null};
	let action=benchmark_action_contract(row.content.actionId,row.content.evaluationPath,live);
	action.risk='caution';action.requiresBenchmark=false;action.commitPolicy='verified_policy_lease';action.requiresCommitConfirm=false;
	let tx=tx_new(action,'verified-plan',null);tx.result={verifiedPlanId:row.planId,contentDigest:row.contentDigest};
	if (!tx_save(tx)) return {ok:false,error:'transaction-journal-write-failed'};
	let lock=acquire_locks(action.requiredLocks,tx.transactionId);
	if (!lock.ok) { tx.state='failed';tx.result={error:'lock-conflict',detail:lock,verifiedPlanId:row.planId};tx_save(tx);return {ok:false,error:'lock-conflict',detail:lock}; }
	tx.state='locked';if(!tx_save(tx)){release_locks(tx.requiredLocks,tx.transactionId);return {ok:false,error:'transaction-journal-write-failed'};}
	let before_health=baseline_health(row.content.evaluationPath);
	tx.before={benchmark:live,health:before_health};tx.state='snapshotted';
	if(!tx_save(tx)){release_locks(tx.requiredLocks,tx.transactionId);return {ok:false,error:'transaction-journal-write-failed'};}
	tx.state='pending';if(!tx_save(tx)){release_locks(tx.requiredLocks,tx.transactionId);return {ok:false,error:'pending-marker-write-failed'};}
	let apply_value=live.kind=='governor'?'candidate':live.candidate, restore_value=live.kind=='governor'?'before':live.before;
	let applied=benchmark_provider_apply(live,apply_value);
	if(applied.rc!=0){let rr=benchmark_provider_apply(live,restore_value),restored=rr.rc==0&&benchmark_provider_matches(live,restore_value);tx.state=restored?'rolled_back':'failed';tx.verification.rollbackReadBack=restored?'pass':'fail';tx.result={error:'provider-apply-failed',rollback:restored?'restored':'failed',output:applied.out??'',verifiedPlanId:row.planId};tx_save(tx);release_locks(tx.requiredLocks,tx.transactionId);return verified_plan_finish_apply(row,tx,'provider-apply-failed',{ok:restored,error:restored?null:'provider-rollback-failed'});}
	tx.state='applied';tx.applied={benchmark:live,candidate:live.candidate,verifiedPlanId:row.planId};
	if(!tx_save(tx)){let rr=benchmark_provider_apply(live,restore_value),restored=rr.rc==0&&benchmark_provider_matches(live,restore_value);tx.state=restored?'rolled_back':'failed';tx.verification.rollbackReadBack=restored?'pass':'fail';tx.result={error:'transaction-journal-write-failed-after-apply',rollback:restored?'restored':'failed'};tx_save(tx);release_locks(tx.requiredLocks,tx.transactionId);return verified_plan_finish_apply(row,tx,'transaction-journal-write-failed-after-apply',{ok:restored,error:restored?null:'provider-rollback-failed'});}
	let readback=benchmark_provider_matches(live,apply_value),health=compare_health(before_health,baseline_health(row.content.evaluationPath));
	if(!readback||!health.pass){let rr=benchmark_provider_apply(live,restore_value),restored=rr.rc==0&&benchmark_provider_matches(live,restore_value);tx.state=restored?'rolled_back':'failed';tx.verification={readBack:readback?'pass':'fail',healthRegression:health.failures,rollbackReadBack:restored?'pass':'fail'};tx.result={error:'verified-plan-post-apply-check-failed',rollback:restored?'restored':'failed',health:health};tx_save(tx);release_locks(tx.requiredLocks,tx.transactionId);return verified_plan_finish_apply(row,tx,'verified-plan-post-apply-check-failed',{ok:restored,error:restored?null:'provider-rollback-failed'});}
	tx.state='verified';tx.verification={readBack:'pass',healthRegression:'none',commitConfirm:'pending'};
	if(!tx_save(tx)){let rr=benchmark_provider_apply(live,restore_value),restored=rr.rc==0&&benchmark_provider_matches(live,restore_value);tx.state=restored?'rolled_back':'failed';tx.verification.rollbackReadBack=restored?'pass':'fail';tx.result={error:'verified-plan-verify-journal-failed',rollback:restored?'restored':'failed'};tx_save(tx);release_locks(tx.requiredLocks,tx.transactionId);return verified_plan_finish_apply(row,tx,'verified-plan-verify-journal-failed',{ok:restored,error:restored?null:'provider-rollback-failed'});}
	let armed=arm_commit_confirm(tx,60000);
	if(!armed.ok){let rr=rollback_transaction(tx.transactionId,'verified-plan-arm-failed');return verified_plan_finish_apply(row,tx,'verified-plan-arm-failed',rr);}
	let committed=confirm_transaction(tx.transactionId);
	if(!committed.ok){let rr=committed.rollback??rollback_transaction(tx.transactionId,'verified-plan-commit-failed');return verified_plan_finish_apply(row,tx,'verified-plan-commit-failed',rr);}
	row.status='applied';row.transactionId=tx.transactionId;row.appliedBootId=boot_id();row.appliedMonotonicMs=monotonic_ms();row.leaseExpiresMonotonicMs=row.appliedMonotonicMs+row.content.runtimeLeaseSeconds*1000;
	row.result={readBack:'pass',health:'pass',runtimeLeaseSeconds:row.content.runtimeLeaseSeconds};row.revision++;row.requestHistory??=[];push(row.requestHistory,request);while(length(row.requestHistory)>32)shift(row.requestHistory);row.lastRequestId=request;
	if(!verified_plan_save(row)){let rr=rollback_transaction(tx.transactionId,'verified-plan-state-write-failed');return {ok:false,error:'verified-plan-state-write-failed',rollback:rr};}
	history('verified-plan.applied',{planId:row.planId,transactionId:tx.transactionId,contentDigest:row.contentDigest});
	schedule_verified_plan_monitor();
	return {ok:true,idempotent:false,plan:row,transaction:committed.transaction};
}

function verified_plan_restore(msg) {
	let id=msg?.planId,row=verified_plan_read(id),request=msg?.requestId;
	if (!row) return {ok:false,error:'verified-plan-not-found-or-content-invalid'};
	if (!request_id_valid(request)) return {ok:false,error:'invalid-idempotency-key'};
	if (index(row.requestHistory??[],request)>=0) {
		if (row.lastRequestId!=request) return {ok:false,error:'stale-idempotency-key'};
		if (row.lastRequestOk===false || row.status!='restored' || row.result?.rollback!='verified')
			return {ok:false,idempotent:true,error:'verified-plan-restore-previously-failed-or-unverified',plan:row};
		return {ok:true,idempotent:true,plan:row};
	}
	let expected=int(msg?.expectedRevision??-1);
	if (expected!=row.revision) return {ok:false,error:'stale-verified-plan-revision',expectedRevision:expected,currentRevision:row.revision};
	if (msg?.contentDigest!=row.contentDigest) return {ok:false,error:'verified-plan-content-digest-mismatch'};
	if (row.status!='applied'&&row.status!='failed') return {ok:false,error:'verified-plan-not-active',state:row.status};
	if (row.appliedBootId!=boot_id()) {row.status='expired';row.result={reason:'lease-ended-on-reboot'};row.revision++;verified_plan_save(row);return {ok:false,error:'verified-plan-lease-ended-on-reboot'};}
	if (verified_plan_transaction_already_restored(row))
		return {ok:true,idempotent:true,alreadyRestored:true,plan:verified_plan_status_projection(row)};
	let txid=row.transactionId ?? row.result?.transactionId;
	let tx=txid ? json_read(tx_path(txid),null) : null;
	if (!verified_plan_restore_retryable(row))
		return {ok:false,error:'verified-plan-transaction-not-restorable'};
	let restored=rollback_transaction(tx.transactionId,'verified-plan-user-restore');
	row.status=restored.ok?'restored':'failed';row.result={reason:'user-requested-restore',rollback:restored.ok?'verified':(restored.error??'failed'),transactionId:tx.transactionId};
	if (!row.transactionId) row.transactionId=tx.transactionId;
	row.revision++;
	row.requestHistory??=[];push(row.requestHistory,request);while(length(row.requestHistory)>32)shift(row.requestHistory);row.lastRequestId=request;row.lastRequestOk=restored.ok===true;
	if(!verified_plan_save(row))return {ok:false,error:'verified-plan-persist-failed',rollback:restored};
	history(restored.ok?'verified-plan.restored':'verified-plan.restore-failed',{planId:row.planId,transactionId:tx.transactionId,rollback:restored.error??'verified'});
	let response_plan={...row,restoreRetryable:verified_plan_restore_retryable(row)};
	let restore_error=restored.error ?? restored.transaction?.result?.error ?? 'verified-plan-restore-failed';
	return {ok:restored.ok===true,error:restored.ok?null:restore_error,
		plan:response_plan,rollback:restored};
}

verified_plan_monitor_tick = function() {
	verified_plan_monitor_timer=null;
	let active=false, results=[];
	for (let p in fs.glob(`${verified_plans_dir()}/*.json`) ?? []) {
		let row=json_read(p,null);
		if (!row||row.status!='applied'||row.contentDigest!=verified_plan_digest(row)||row.planId!=`plan-${row.contentDigest}`) continue;
		if (row.appliedBootId!=boot_id()) {row.status='expired';row.result={reason:'lease-ended-on-reboot'};row.revision++;verified_plan_save(row);continue;}
		let tx=json_read(tx_path(row.transactionId),null), reason=null;
		if (!tx||tx.state!='committed') reason='verified-plan-transaction-state-lost';
		else if (monotonic_ms()>=row.leaseExpiresMonotonicMs) reason='verified-plan-runtime-lease-expired';
		else {
			let auth=authorization_status();
			if(auth.status!='active'||auth.grantId!=row.approval?.grantId||auth.revision!=row.approval?.authorizationRevision) reason='authorization-changed-after-plan-apply';
			else {
				let warmup=verified_plan_topology_warmup();
				if (warmup != null) {
					push(results,{planId:row.planId,status:row.status,deferred:warmup.reason,warmup:warmup});
				} else if(!verified_plan_context_matches(row.content)) reason='plan-environment-drift-after-apply';
				else if(!benchmark_provider_matches(tx.before.benchmark,tx.before.benchmark.kind=='governor'?'candidate':tx.before.benchmark.candidate)) {
					row.status='invalidated';row.result={reason:'external-provider-change-preserved'};row.revision++;verified_plan_save(row);push(results,{planId:row.planId,status:row.status});continue;
				}
				else {let health=compare_health(tx.before.health,baseline_health(row.content.evaluationPath));if(!health.pass)reason='health-regression';}
			}
		}
		if(reason){
			let rollback={ok:false,error:'transaction-unavailable'};
			if(tx?.state=='committed') rollback=rollback_transaction(tx.transactionId,reason);
			row.status=rollback.ok?'restored':'failed';row.result={reason:reason,rollback:rollback.ok?'verified':(rollback.error??'failed')};row.revision++;verified_plan_save(row);history(rollback.ok?'verified-plan.auto-restored':'verified-plan.restore-failed',{planId:row.planId,reason:reason,rollback:rollback.error??'verified'});push(results,{planId:row.planId,status:row.status,reason:reason});
		} else active=true;
	}
	if(active) verified_plan_monitor_timer=uloop.timer(30000,function(){verified_plan_monitor_tick();});
	return {active:active,results:results};
};

/* ===== 16 Autonomy (7971–8916) ===== */
/* `no_op` is a stable observation, not a permanent completion. Workload,
 * provider, or capability changes can create a candidate without changing
 * topology or authorization, so the worker must be allowed to re-evaluate it. */
const AUTONOMY_TERMINAL_STATES = [ 'completed', 'cancelled' ];
/* The canonical terminal-state set is declared with the Core constants above;
 * the retry path must never re-adopt one as a recoverable orphan. */

function autonomy_task_path() {
	return `${persist_dir()}/autonomy/current.json`;
}

function autonomy_task_read() {
	let row=json_read(autonomy_task_path(),null);
	if (type(row) != 'object' || row.schemaVersion != AUTONOMY_TASK_SCHEMA_VERSION ||
		type(row.revision) != 'int' || type(row.taskId) != 'string' ||
		index([ 'queued', 'analyzing', 'waiting_permission', 'waiting_endpoint', 'waiting_budget', 'waiting_low_traffic', 'waiting_telemetry', 'blocked', 'stopping', 'paused', 'cancelled', 'completed', 'no_op', 'plan_ready', 'intervention_required' ], row.status) < 0 ||
		type(row.topologySignature) != 'string' || type(row.authorizationRevision) != 'int' ||
		type(row.createdBootId) != 'string' || type(row.createdMonotonicMs) != 'int' ||
		type(row.updatedMonotonicMs) != 'int' || type(row.blockers) != 'array')
		return null;
	return row;
}
autonomy_task_read_hook=autonomy_task_read;

function autonomy_task_save(row) {
	row.revision=(row.revision ?? 0)+1; row.updatedBootId=boot_id(); row.updatedMonotonicMs=monotonic_ms();
	if (!json_write(autonomy_task_path(),row)) return false;
	return true;
}
autonomy_task_save_hook=autonomy_task_save;

function autonomy_task_finalize_pending_endpoint_stop(session_id) {
	let task=autonomy_task_read(), session=json_read(benchmark_path(session_id),null);
	let operation=task?.pendingStopOperation;
	if (!task || task.status!='stopping' || task.benchmarkSessionId!=session_id ||
		index(['pause','cancel','defer'],operation)<0 || !session || session.state!='stopped' ||
		index(['restored','not-needed'],session.result?.rollback)<0) return {ok:false,error:'endpoint-stop-finalization-not-verified'};
	let defer_reason=task.pendingStopReason ?? 'autonomy-experiment-outside-maintenance-window';
	task.benchmarkSessionHistory ??=[];
	if (index(task.benchmarkSessionHistory,session_id)<0) push(task.benchmarkSessionHistory,session_id);
	while (length(task.benchmarkSessionHistory)>16) shift(task.benchmarkSessionHistory);
	task.status=operation=='pause'?'paused':(operation=='defer'?'waiting_low_traffic':'cancelled'); task.stage='plan_exploration';
	task.benchmarkSessionId=null; task.benchmarkTransactionId=null;
	delete task.pendingStopOperation; delete task.pendingStopRequestId; delete task.pendingStopReason;
	task.blockers=operation=='defer'?[{code:defer_reason,reason:defer_reason}]:[];
	task.summary=operation=='pause'
		? 'The local test stopped and its temporary changes were restored. The task is paused.'
		: operation=='defer'
			? 'The maintenance window ended; the test stopped and its temporary changes were restored. The task is deferred until an eligible window.'
			: 'The local test stopped and its temporary changes were restored. The task is cancelled.';
	return autonomy_task_save(task)?{ok:true,task:task}:{ok:false,error:'autonomy-task-persist-failed'};
}
autonomy_task_finalize_endpoint_stop_hook=autonomy_task_finalize_pending_endpoint_stop;

/* Launch-time budget checks alone do not bound an experiment that is already
 * running when the configured maintenance window ends.  This guard is only for
 * Core-owned autonomous sessions: an expert's explicit manual benchmark is not
 * silently cancelled by the scheduler, and an explicit Smart Approval temporary
 * grant is not bounded by the unattended maintenance window at all.  Live
 * traffic utilisation is deliberately not re-sampled here because the
 * benchmark's own iperf traffic would look like external congestion; the
 * pre-launch gate remains the traffic authority. */
let autonomy_experiment_guard_timer=null;
function autonomy_active_experiment_guard_tick() {
	let result={ok:true,checked:0,stopped:[],pending:[]};
	let task=autonomy_task_read();
	if (!task?.benchmarkSessionId || index(['stopping','intervention_required'],task.status)>=0) return result;
	let session=json_read(benchmark_path(task.benchmarkSessionId),null);
	if (!session || !benchmark_session_active(session)) return result;
	if (session.executionSource != 'autonomy') return {ok:true,skipped:'manual-session',sessionId:session.sessionId};
	if (session.autonomyTaskId != task.taskId)
		return {ok:false,error:'autonomy-session-binding-mismatch',sessionId:session.sessionId,taskId:task.taskId};
	result.checked=1;
	if (maintenance_window_allows_autonomous_experiment()) return result;
	let reason='autonomy-experiment-outside-maintenance-window';
	let pending=!!loopback_endpoint_workers[session.sessionId];
	if (pending) {
		task.status='stopping'; task.stage='restore_and_verify';
		task.summary='The maintenance window ended. Stopping the autonomous test and verifying restoration before deferring it.';
		task.blockers=[{code:'benchmark_restore_pending',reason:reason}];
		task.pendingStopOperation='defer'; task.pendingStopReason=reason;
		if (!autonomy_task_save(task)) return {ok:false,error:'autonomy-task-persist-failed'};
	}
	let stopped=benchmark_stop(session.sessionId);
	if (!stopped?.ok) {
		task=autonomy_task_read() ?? task;
		task.status='intervention_required'; task.stage='restore_and_verify';
		task.summary='The maintenance window ended, but the active test could not be stopped and restored safely. Operator intervention is required.';
		task.blockers=[{code:'autonomy_experiment_guard_stop_failed',reason:reason,detail:stopped?.error ?? 'unknown'}];
		autonomy_task_save(task);
		result.ok=false; result.error=stopped?.error ?? 'autonomy-stop-failed';
		push(result.stopped,{sessionId:session.sessionId,ok:false,error:result.error});
		return result;
	}
	if (stopped.pending===true || pending) {
		push(result.pending,{sessionId:session.sessionId,operation:'defer'});
		return result;
	}
	let current=autonomy_task_read() ?? task;
	let latest=json_read(benchmark_path(session.sessionId),null);
	if (latest?.state != 'stopped' || index(['restored','not-needed'],latest.result?.rollback) < 0) {
		current.status='intervention_required'; current.stage='restore_and_verify';
		current.summary='The maintenance-window stop did not produce a verified terminal rollback state. Operator intervention is required.';
		current.blockers=[{code:'autonomy_experiment_guard_restore_unverified',reason:reason}];
		autonomy_task_save(current);
		result.ok=false; result.error='autonomy-stop-restore-unverified';
		return result;
	}
	current.benchmarkSessionHistory ??=[];
	if (index(current.benchmarkSessionHistory,session.sessionId)<0) push(current.benchmarkSessionHistory,session.sessionId);
	while (length(current.benchmarkSessionHistory)>16) shift(current.benchmarkSessionHistory);
	current.status='waiting_low_traffic'; current.stage='plan_exploration';
	current.benchmarkSessionId=null; current.benchmarkTransactionId=null;
	current.blockers=[{code:reason,reason:reason}];
	current.summary='The maintenance window ended; the test stopped and its temporary changes were restored. The task is deferred until an eligible window.';
	delete current.pendingStopOperation; delete current.pendingStopRequestId; delete current.pendingStopReason;
	if (!autonomy_task_save(current)) return {ok:false,error:'autonomy-task-persist-failed'};
	push(result.stopped,{sessionId:session.sessionId,ok:true,rollback:latest.result.rollback});
	return result;
}

function schedule_autonomy_experiment_guard() {
	if (autonomy_experiment_guard_timer) return;
	autonomy_experiment_guard_timer=uloop.timer(15000,function() {
		autonomy_experiment_guard_timer=null;
		autonomy_active_experiment_guard_tick();
		schedule_autonomy_experiment_guard();
	});
}

function autonomy_task_session_history(row, session_id) {
	row.benchmarkSessionHistory ??=[];
	if (session_id && index(row.benchmarkSessionHistory,session_id)<0) push(row.benchmarkSessionHistory,session_id);
	while (length(row.benchmarkSessionHistory)>16) shift(row.benchmarkSessionHistory);
}

function autonomy_task_plan_history(row, plan_id) {
	row.verifiedPlanHistory ??=[];
	if (plan_id && index(row.verifiedPlanHistory,plan_id)<0) push(row.verifiedPlanHistory,plan_id);
	while (length(row.verifiedPlanHistory)>16) shift(row.verifiedPlanHistory);
}

function autonomy_reconcile_plan_link(task, force_retry) {
	if (!task?.verifiedPlanId) return {linked:false,task:task};
	let projection=verified_plan_status({planId:task.verifiedPlanId})?.plan ?? null;
	let plan_status=projection?.status ?? 'invalidated';
	let live=index(['awaiting_approval','approved','applied','restoring'],plan_status)>=0;
	if (live && !force_retry) {
		let stage=plan_status=='awaiting_approval'?'plan_ready':(plan_status=='approved'?'apply':'monitor');
		let summary=plan_status=='awaiting_approval'
			? 'A Verified Plan is awaiting explicit user approval; the task will not launch another experiment.'
			: plan_status=='approved'
				? 'A Verified Plan is approved and awaits guarded application; the task will not launch another experiment.'
				: plan_status=='applied' ? 'A Verified Plan is applied under its bounded lease and health monitor.'
					: 'A Verified Plan is restoring under its transaction lease.';
		let changed=task.status!='plan_ready' || task.stage!=stage || task.verifiedPlanStatus!=plan_status ||
			task.verifiedPlanRevision!=(projection?.revision ?? 0) || task.summary!=summary || length(task.blockers ?? [])>0;
		task.status='plan_ready'; task.stage=stage; task.verifiedPlanStatus=plan_status;
		task.verifiedPlanRevision=projection?.revision ?? 0; task.summary=summary; task.blockers=[];
		if (changed && !autonomy_task_save(task)) return {linked:true,error:'autonomy-task-persist-failed',task:task};
		return {linked:true,live:true,task:task};
	}
	/* A user retry may supersede a still-live review plan, but it retains the
	 * old plan id in bounded history. Periodic discovery never takes this path. */
	autonomy_task_plan_history(task,task.verifiedPlanId);
	if (task.benchmarkSessionId) autonomy_task_session_history(task,task.benchmarkSessionId);
	task.verifiedPlanId=null; task.planContentDigest=null; task.verifiedPlanStatus=null; task.verifiedPlanRevision=null;
	task.benchmarkSessionId=null; task.benchmarkTransactionId=null;
	return {linked:false,terminal:!live,task:task};
}

function autonomy_execute_autopilot_plan(plan) {
	if (!plan || !verified_plan_autopilot_authorized(plan.content,authorization_status()))
		return {ok:false,error:'autopilot-plan-scope-mismatch',plan:plan};
	if (plan.status=='awaiting_approval') {
		let approval_request=`${plan.planId}.autopilot-approve`;
		let approved=verified_plan_change({planId:plan.planId,contentDigest:plan.contentDigest,
			expectedRevision:plan.revision,requestId:approval_request},'approve');
		if (!approved.ok) return approved;
		plan=approved.plan;
	}
	if (plan.status=='approved') {
		if (!verified_plan_autopilot_authorized(plan.content,authorization_status()))
			return {ok:false,error:'authorization-changed-after-approval',plan:plan};
		let apply_request=`${plan.planId}.autopilot-apply`;
		return verified_plan_apply({planId:plan.planId,contentDigest:plan.contentDigest,
			expectedRevision:plan.revision,requestId:apply_request});
	}
	if (plan.status=='applied' || plan.status=='restoring') return {ok:true,idempotent:true,plan:plan};
	return {ok:false,error:'autopilot-plan-state-not-applicable',state:plan.status,plan:plan};
}

function autonomy_reconcile_benchmark_task_positive_evidence(task, session) {
	let created=verified_plan_create({sessionId:session.sessionId});
	if (!created.ok && created.error=='verified-plan-insufficient-repeated-evidence') {
		/* Collection is intentionally multi-run.  Retire this session
		 * from the task link and allow the next scheduled, budgeted
		 * experiment for the same candidate; this is not a negative
		 * promotion verdict and must not fabricate a plan. */
		autonomy_task_session_history(task,session.sessionId); task.benchmarkSessionId=null;
		task.benchmarkTransactionId=null; task.stage='plan_exploration';
		task.status='waiting_endpoint';
		task.summary='Repeated evidence collection continues: one valid A/B is recorded, and more consecutive same-candidate runs are required before a plan can be reviewed.';
		task.blockers=[{code:'verified_plan_more_evidence_required',
			reason:created.error,attempts:created.gates?.availableAttempts??1,
			maxPerDay:created.gates?.requiredAttempts??VERIFIED_PLAN_EVIDENCE_ATTEMPTS}];
		/* An explicit Smart Approval grant asks PM to collect the evidence
		 * while the grant is live instead of waiting for the 30-minute
		 * periodic worker after the grant has already expired. */
		if (explicit_temporary_experiment_active() && autonomy_deferred_schedule_hook)
			autonomy_deferred_schedule_hook(30000);
	} else if (!created.ok) {
		task.status='blocked'; task.summary='Validated benchmark evidence did not satisfy Verified Plan creation gates.';
		task.blockers=[{code:'verified_plan_creation_blocked',reason:created.error ?? 'unknown'}];
	} else if (created.plan?.status == 'restored') {
		/* This evidence already produced a plan that ran its full
		 * apply/restore lifecycle.  Reconciling it again must not restart
		 * the experiment or overwrite the final plan record. */
		task.status='completed'; task.stage='plan_ready';
		task.verifiedPlanId=created.plan.planId ?? null;
		task.planContentDigest=created.plan.contentDigest ?? null;
		task.verifiedPlanStatus='restored'; task.verifiedPlanRevision=created.plan.revision ?? 1;
		task.summary='The Verified Plan for this evidence already completed its apply and restore lifecycle; no further policy action was taken.';
		task.blockers=[];
	} else {
		task.status='plan_ready'; task.stage='plan_ready'; task.verifiedPlanId=created.plan?.planId ?? null;
		task.planContentDigest=created.plan?.contentDigest ?? null;
		task.verifiedPlanStatus=created.plan?.status ?? 'awaiting_approval'; task.verifiedPlanRevision=created.plan?.revision ?? 1;
		task.summary='Positive evidence was restored and verified. A Verified Plan is ready for explicit review; no policy was applied.';
		task.blockers=[];
		let auth=authorization_status();
		if (auth.mode=='smart_autopilot') {
			let executed=autonomy_execute_autopilot_plan(created.plan);
			if (!executed.ok) {
				let rollback_failed=executed.rollback && executed.rollback.ok===false;
				task.status=rollback_failed?'intervention_required':(executed.error=='authorization-changed-since-evidence'||executed.error=='authorization-changed-after-approval'?'waiting_permission':'blocked');
				task.stage=rollback_failed?'restore_and_verify':(executed.plan?.status=='approved'?'apply':'plan_ready');
				task.verifiedPlanStatus=executed.plan?.status ?? created.plan?.status ?? 'awaiting_approval';
				task.verifiedPlanRevision=executed.plan?.revision ?? created.plan?.revision ?? 1;
				task.summary=rollback_failed?'The Autopilot plan could not verify restoration; operator intervention is required.':'The verified plan did not pass the current Autopilot authorization or apply checks.';
				task.blockers=[{code:rollback_failed?'verified_plan_restore_intervention_required':'autopilot_plan_not_applied',reason:executed.error ?? 'unknown'}];
			} else {
				task.verifiedPlanStatus=executed.plan?.status ?? executed.plan?.plan?.status ?? 'applied';
				task.verifiedPlanRevision=executed.plan?.revision ?? executed.plan?.plan?.revision ?? task.verifiedPlanRevision;
				task.stage=task.verifiedPlanStatus=='approved'?'apply':'monitor';
				task.summary='Positive evidence passed the matched Autopilot grant and Verified Plan checks; the bounded policy lease is under health monitoring.';
			}
		}
	}
}

function autonomy_reconcile_benchmark_task_terminal_update(task, session) {
	if (session.state == 'awaiting_control') {
		task.status='waiting_endpoint'; task.stage='baseline'; task.summary='A trusted endpoint must provide comparable control evidence before the candidate can be measured.';
		task.blockers=[{code:'trusted_test_endpoint_required',sessionId:session.sessionId,phase:'control'}];
	} else if (session.state == 'candidate_applied') {
		task.status='waiting_endpoint'; task.stage='candidate_measure'; task.summary='The candidate is applied under a rollback transaction; comparable endpoint evidence is required to finish and restore it.';
		task.blockers=[{code:'candidate_evidence_required',sessionId:session.sessionId,phase:'candidate'}];
	} else if (session.state == 'completed') {
		task.stage='evaluate_evidence'; task.benchmarkTransactionId=session.transactionId ?? null;
		if (session.result?.validated === true) autonomy_reconcile_benchmark_task_positive_evidence(task, session);
		else {
			task.status='blocked'; task.summary='Benchmark evidence did not demonstrate a validated positive result; no Verified Plan was created.';
			task.blockers=[{code:'benchmark_evidence_not_positive'}];
		}
	} else if (session.state == 'intervention_required' || session.result?.rollback == 'failed') {
		task.status='intervention_required'; task.stage='restore_and_verify'; task.summary='The benchmark rollback requires operator intervention.';
		task.blockers=[{code:'benchmark_rollback_intervention_required'}];
	} else if (index(['cancelled','stopped','failed'],session.state)>=0) {
		autonomy_task_session_history(task,session.sessionId); task.benchmarkSessionId=null;
		let auth=authorization_status();
		task.status=auth.grantId != task.authorizationGrantId || auth.revision != task.authorizationRevision ? 'waiting_permission' : 'blocked';
		task.stage='plan_exploration'; task.summary=task.status=='waiting_permission' ? 'The experiment authorization changed; a new explicit grant is required before retry.' : 'The controlled benchmark ended without eligible evidence.';
		task.blockers=[{code:task.status=='waiting_permission'?'temporary_experiment_permission_required':'benchmark_ended_without_positive_evidence'}];
	} else return false;
	return true;
}

function autonomy_reconcile_benchmark_task(session_id) {
	let session=session_id ? json_read(benchmark_path(session_id),null) : null;
	if (!session?.autonomyTaskId) return {ok:true,found:false};
	let task=autonomy_task_read();
	if (!task || task.taskId != session.autonomyTaskId) return {ok:false,error:'autonomy-task-session-owner-mismatch'};
	if (task.benchmarkSessionId != session.sessionId) {
		/* rollback_transaction() schedules this sync on the uloop queue.  A
		 * maintenance-window stop or another explicit stop may already have
		 * retired the link before that callback runs.  A terminal session is
		 * then harmless history, not authority to re-adopt the task and
		 * overwrite its defer/paused/cancelled state.  An active session with
		 * a missing/different link remains a real ownership conflict. */
		if (index(BENCHMARK_TERMINAL_STATES,session.state)>=0)
			return {ok:true,detached:true,unchanged:true,task:task,sessionId:session_id};
		return {ok:false,error:'autonomy-task-session-binding-mismatch'};
	}
	if (session.executionSource != 'autonomy' || session.userInitiated === true ||
		session.authorization?.grantId != task.authorizationGrantId || session.authorization?.revision != task.authorizationRevision) {
		task.status='intervention_required'; task.stage='restore_and_verify'; task.summary='The benchmark session no longer matches its task authorization binding.';
		task.blockers=[{code:'autonomy_session_binding_mismatch'}]; autonomy_task_save(task);
		return {ok:false,error:'autonomy-session-binding-mismatch',task:task};
	}
	task.benchmarkSessionId=session.sessionId; task.benchmarkTransactionId=session.transactionId ?? null;
	task.candidateActionId=session.actionId; task.candidatePathId=session.evaluationPath;
	if (autonomy_reconcile_benchmark_task_terminal_update(task, session) !== true)
		return {ok:true,found:true,unchanged:true,task:task};
	if (task.status == autonomy_task_read()?.status && task.stage == autonomy_task_read()?.stage &&
		task.benchmarkSessionId == autonomy_task_read()?.benchmarkSessionId &&
		task.verifiedPlanId == autonomy_task_read()?.verifiedPlanId &&
		sha256_json(task.blockers ?? []) == sha256_json(autonomy_task_read()?.blockers ?? []))
		return {ok:true,found:true,unchanged:true,task:task};
	if (!autonomy_task_save(task)) return {ok:false,error:'autonomy-task-persist-failed'};
	return {ok:true,found:true,task:task};
}
autonomy_session_sync_hook=autonomy_reconcile_benchmark_task;
autonomy_transaction_rollback_sync_hook=autonomy_reconcile_benchmark_task;

function autonomy_evaluation_path(candidate, wanted) {
	let paths = candidate?.evaluationPaths;
	if (type(paths) != 'array' || type(wanted) != 'string' || !length(wanted)) return null;
	for (let item in paths) {
		if (type(item) == 'string' && item == wanted) return item;
		if (type(item) == 'object') {
			if (type(item.id) == 'string' && item.id == wanted) return item.id;
			if (type(item.pathId) == 'string' && item.pathId == wanted) return item.pathId;
		}
	}
	return null;
}

function autonomy_budget_wait_state(budget) {
	if (budget?.reason=='autonomy-experiment-daily-budget-exhausted' ||
		budget?.reason=='autonomy-experiment-failure-cooldown') return 'waiting_budget';
	if (budget?.reason=='autonomy-experiment-outside-maintenance-window' ||
		budget?.reason=='autonomy-experiment-path-busy') return 'waiting_low_traffic';
	return 'waiting_telemetry';
}

function autonomy_experiment_budget_snapshot() {
	/* One retry can inspect several actions on several paths.  Parse and
	 * normalize the session journal ONCE for that inspection; reparsing every
	 * full evidence blob per candidate blocked the single Core event loop for
	 * tens of seconds on a device with ~105 sessions. */
	let now=epoch_ms(), day=int(now/86400000), attempts=0, latest_terminal_epoch=0, consecutive_failures=0;
	let path_attempts={};
	let sessions=filter(benchmark_list(),function(row){return row.executionSource=='autonomy';});
	/* benchmark_list() is ordered by opaque session ID, not wall time.  A
	 * success must break the failure streak only when it is actually newer. */
	sort(sessions,function(a,b){
		let ae=smart_num(a.createdEpochMs,0),be=smart_num(b.createdEpochMs,0);
		if (ae!=be) return be-ae;
		return smart_num(b.createdMonotonicMs,0)-smart_num(a.createdMonotonicMs,0);
	});
	let rows=[];
	for (let row in sessions) {
		let response=benchmark_session_response(row);
		push(rows,response);
		let created=smart_num(response.createdEpochMs,0);
		if (created>0 && int(created/86400000)==day) {
			attempts++;
			let path_id=row.evaluationPath ?? '';
			path_attempts[path_id]=(path_attempts[path_id] ?? 0)+1;
		}
		if (index(['completed','failed','cancelled','stopped','intervention_required'],row.state)<0) continue;
		let terminal=smart_num(response.updatedEpochMs,created);
		if (terminal>latest_terminal_epoch) latest_terminal_epoch=terminal;
	}
	for (let row in rows) {
		if (index(['completed','failed','cancelled','stopped','intervention_required'],row.state)<0) continue;
		if (row.state=='completed' && row.result?.validated===true && row.result?.reward>=VERIFIED_PLAN_MIN_REWARD) break;
		consecutive_failures++;
	}
	return { now:now, day:day, attempts:attempts, pathAttempts:path_attempts,
		latestTerminalEpoch:latest_terminal_epoch, consecutiveFailures:consecutive_failures };
}

function autonomy_experiment_budget_status(path_id, current_snapshot, history_snapshot) {
	let history=history_snapshot ?? autonomy_experiment_budget_snapshot();
	let now=history.now, day=history.day, max_per_day=max(1,int_cfg('benchmark.autonomy_max_experiments_per_day',12));
	let attempts=history.attempts, path_attempts=history.pathAttempts[path_id] ?? 0;
	let consecutive_failures=history.consecutiveFailures, latest_terminal_epoch=history.latestTerminalEpoch;
	let failure_cooldown=consecutive_failures>=3 ? min(21600,max(900,int_cfg('main.action_cooldown_base_seconds',600))*2**min(4,consecutive_failures-2)) : 0;
	let cooldown_until=latest_terminal_epoch+failure_cooldown*1000;
	let max_path_per_day=max(1,int_cfg('benchmark.autonomy_max_experiments_per_path_day',6));
	if (attempts>=max_per_day)
		return {ok:false,reason:'autonomy-experiment-daily-budget-exhausted',attempts:attempts,maxPerDay:max_per_day,day:day,pathAttempts:path_attempts,pathId:path_id};
	if (path_attempts>=max_path_per_day)
		return {ok:false,reason:'autonomy-experiment-path-daily-budget-exhausted',attempts:path_attempts,maxPerDay:max_path_per_day,deviceAttempts:attempts,deviceMaxPerDay:max_per_day,day:day,pathId:path_id};
	if (failure_cooldown>0 && latest_terminal_epoch<=0)
		return {ok:false,reason:'autonomy-experiment-cooldown-time-unavailable',attempts:attempts,consecutiveFailures:consecutive_failures};
	if (cooldown_until>now)
		return {ok:false,reason:'autonomy-experiment-failure-cooldown',attempts:attempts,consecutiveFailures:consecutive_failures,retryAfterSeconds:int((cooldown_until-now+999)/1000)};
	if (!maintenance_window_allows_autonomous_experiment())
		return {ok:false,reason:'autonomy-experiment-outside-maintenance-window',maintenanceWindow:[cfg('main.maintenance_start','03:00'),cfg('main.maintenance_end','05:00')]};
	let current=current_snapshot ?? telemetry_snapshot(), target=null;
	if (path_id=='path:local-endpoint') {
		/* Local experiments are not WAN topology paths.  Use the aggregate
		 * netdev interval and fail closed until a real previous counter
		 * baseline exists rather than looking for a nonexistent path ID. */
		target={available:smart_num(current?.intervalSeconds,0)>0,source:'aggregate-netdev-interval',
			intervalSeconds:current?.intervalSeconds??null,trafficUtilization:current?.trafficUtilization,
			ppsPressure:current?.ppsPressure,dropErrorPressure:current?.dropErrorPressure};
	} else {
		for (let path in current?.pathFeatures ?? {}) if (path==path_id) target=current.pathFeatures[path];
	}
	if (!target || target.available!==true)
		return {ok:false,reason:'autonomy-experiment-traffic-unavailable',pathId:path_id};
	let utilization=smart_num(target.trafficUtilization,null), pps=smart_num(target.ppsPressure,null), drops=smart_num(target.dropErrorPressure,null);
	let max_util=smart_float_cfg('benchmark.autonomy_max_traffic_utilization',0.20);
	if (utilization==null || pps==null || drops==null)
		return {ok:false,reason:'autonomy-experiment-traffic-measurement-unavailable',pathId:path_id};
	if (utilization>max_util || pps>0.5 || drops>0.1)
		return {ok:false,reason:'autonomy-experiment-path-busy',pathId:path_id,trafficUtilization:utilization,ppsPressure:pps,dropErrorPressure:drops,maxTrafficUtilization:max_util};
	return {ok:true,attempts:attempts,pathAttempts:path_attempts,maxPerDay:max_per_day,maxPathPerDay:max_path_per_day,consecutiveFailures:consecutive_failures,traffic:target};
}

function autonomy_start_benchmark(task, candidate, decision_id) {
	if (!candidate || task.benchmarkSessionId) return task;
	let action=candidate.id, semantics=benchmark_semantics(action), wanted=semantics=='local'?'path:local-endpoint':'path:lan-to-wan';
	let path_id=autonomy_evaluation_path(candidate, wanted);
	if (!path_id) {
		task.status='waiting_endpoint'; task.stage='plan_exploration'; task.blockers=[{code:'compatible_benchmark_path_unavailable',actionId:action}];
		task.summary='No compatible evaluation path is available for this benchmark candidate.'; return task;
	}
	let endpoint=benchmark_endpoint_capability(semantics,path_id);
	if (endpoint?.ok !== true || (semantics == 'local' && endpoint.kind != 'loopback') ||
		(semantics == 'forwarding' && endpoint.kind != 'paired-forwarding')) {
		task.status='waiting_endpoint'; task.stage='plan_exploration';
		let reason=endpoint?.reason ?? endpoint?.state ?? 'unavailable';
		task.blockers=[{code:semantics=='local'?'loopback_endpoint_unavailable':'paired_forwarding_endpoint_required',semantics:semantics,pathId:path_id,reason:reason}];
		task.summary=semantics=='local'
			? 'Install or enable the optional local loopback measurement package and its iperf3 tools before autonomous local experiments can run.'
			: 'Pair a LAN measurement endpoint before autonomous forwarding experiments can run.';
		return task;
	}
	/* Check the budget only after a usable endpoint is known to exist.  A
	 * missing runner is the actionable primary blocker and must not be
	 * masked by an unrelated maintenance/traffic deferral. */
	let budget=autonomy_experiment_budget_status(path_id);
	if (!budget.ok) {
		task.status=autonomy_budget_wait_state(budget); task.stage='plan_exploration';
		task.blockers=[{code:budget.reason,pathId:path_id,reason:budget.reason,
			attempts:budget.attempts??null,maxPerDay:budget.maxPerDay??null,retryAfterSeconds:budget.retryAfterSeconds??null}];
		task.summary='Autonomous experiments are deferred by the configured budget, maintenance window, failure cooldown or live traffic gate. No experiment was started.';
		return task;
	}
	/* Recover the session if the process stopped after writing the session file
	 * but before persisting its task link. */
	for (let path in fs.glob(`${state_dir()}/benchmarks/*.json`) ?? []) {
		let prior=json_read(path,null);
		if (prior?.autonomyTaskId == task.taskId && prior.executionSource == 'autonomy' &&
			index(BENCHMARK_TERMINAL_STATES, prior.state) < 0) {
			task.benchmarkSessionId=prior.sessionId;
			/* Persist the recovered link before reconcile: the hook reads the
			 * task back from disk and rejects an active-session mismatch. */
			if (!autonomy_task_save(task)) return {ok:false,error:'autonomy-task-persist-failed'};
			let recovered=autonomy_reconcile_benchmark_task(prior.sessionId);
			if (!recovered?.ok) return recovered;
			return recovered.task ?? autonomy_task_read() ?? task;
		}
	}
	let started=benchmark_start({phase:'begin',actionId:action,pathId:path_id,measurementClass:'controlled_ab',executionSource:'autonomy',decisionId:decision_id},task);
	if (!started?.ok || !started.session?.sessionId) {
		task.status='blocked'; task.stage='plan_exploration'; task.blockers=[{code:'controlled_benchmark_start_blocked',reason:started?.error ?? 'unknown'}];
		task.summary='The controlled benchmark could not start under the current safety and provider checks.'; return task;
	}
	task.benchmarkSessionId=started.session.sessionId; task.candidateActionId=action; task.candidatePathId=path_id;
	/* Make the new link durable before invoking the reconcile hook.  It reads
	 * autonomy_task_path() rather than this in-memory object; saving only after
	 * reconcile made it reject its own just-created active session and left the
	 * persisted task at plan_exploration, where paired agents cannot claim it. */
	if (!autonomy_task_save(task)) return {ok:false,error:'autonomy-task-persist-failed'};
	let reconciliation=autonomy_reconcile_benchmark_task(started.session.sessionId);
	if (!reconciliation?.ok) return reconciliation;
	let reconciled=reconciliation.task ?? autonomy_task_read() ?? task;
	if (semantics=='local') {
		let worker=loopback_endpoint_worker_start(started.session.sessionId);
		if (!worker.ok) {
			benchmark_stop(started.session.sessionId);
			reconciled.status='blocked'; reconciled.stage='plan_exploration';
			reconciled.blockers=[{code:'loopback_endpoint_worker_start_failed',reason:worker.error}];
			reconciled.summary='The local measurement worker could not start; no benchmark mutation was retained.';
			autonomy_task_save(reconciled);
		}
	} else {
		/* Paired LAN/WAN endpoints poll Core.  There is deliberately no SSH
		 * push, arbitrary command channel or router-side remote shell. */
		reconciled.summary='Waiting for the paired LAN client and WAN server to claim the bounded measurement phases.';
		autonomy_task_save(reconciled);
	}
	return reconciled;
}

function autonomy_inspect_reconcile_previous(resume, force, reason, signature, auth_revision, auth_signature) {
	let previous=resume.previous;
	if (previous && !force && previous.status == 'paused') return previous;
	if (previous && previous.status == 'stopping') return previous;
	/* A protection failure requires an explicit retry/recovery action.  Periodic
	 * discovery must never downgrade this state to an ordinary blocker. */
	if (previous && !force && previous.status == 'intervention_required') return previous;
	if (previous?.verifiedPlanId) {
		let plan_link=autonomy_reconcile_plan_link(previous,force && reason=='user-retry');
		if (plan_link.error) return {ok:false,error:plan_link.error};
		if (plan_link.linked) return plan_link.task;
		previous=plan_link.task;
	}
	if (previous?.benchmarkSessionId) {
		let linked=json_read(benchmark_path(previous.benchmarkSessionId),null);
		if (force && linked && index(BENCHMARK_TERMINAL_STATES,linked.state)>=0) {
			autonomy_task_session_history(previous,linked.sessionId); previous.benchmarkSessionId=null;
			previous.benchmarkTransactionId=null; previous.verifiedPlanId=null; previous.planContentDigest=null;
		} else {
			let reconciled=autonomy_reconcile_benchmark_task(previous.benchmarkSessionId);
			if (reconciled?.task && reconciled.task.benchmarkSessionId) return reconciled.task;
			previous=autonomy_task_read() ?? previous;
		}
	}
	if (previous && !force && previous.topologySignature == signature && previous.authorizationRevision == auth_revision && previous.authorizationSignature == auth_signature &&
		index(AUTONOMY_TERMINAL_STATES, previous.status) >= 0) return previous;
	resume.previous=previous;
	return null;
}

function autonomy_inspect_dependency_prepare(force, reason, previous, signature) {
	let dependency_preparation=null;
	if (authorization_allows('dependency_install')) {
		let dependency_profile=profile_status(), wanted=[];
		for (let name in dependency_profile.missingRecommendedPackages ?? [])
			if (DEPENDENCY_PREPARATION_ALLOWLIST[name]) push(wanted,name);
		if (length(wanted)) {
			let attempt=force && reason=='user-retry' ? `retry-${previous?.revision ?? 0}` : 'initial';
			let prepared=dependency_prepare({requestId:`autonomy-dependencies-${fnv1a32(`${boot_id()}|${signature}|${attempt}`)}`,packages:wanted});
			dependency_preparation=prepared;
			runtime_history('autonomy.dependency-preparation',{requestId:prepared.operation?.requestId??null,
				ok:prepared.ok===true,accepted:prepared.accepted===true,error:prepared.error??null,packages:wanted});
			installed_fields_invalidate();
		}
	}
	return dependency_preparation;
}

function autonomy_inspect_discover() {
	let analysis=analysis_report(false), targets=target_refs(), candidates=candidate_actions();
	/* Benchmark providers can be valid at service/path scope without a tunable
	 * physical NIC target (for example firewall flow offload).  Do not suppress
	 * those real exploration opportunities merely because this host exposes no
	 * device-scoped tuning target.  recommendations(false) is read-only: it
	 * discovers provider candidates without invoking Rill Observe or applying
	 * anything. */
	let benchmark_candidates=filter(analysis.recommendations?.benchmarkActions ?? [],function(candidate) {
		return candidate.requiresExplicitEndpoints === true &&
			length(candidate.evaluationPaths ?? []) > 0 && length(candidate.providers ?? []) > 0 &&
			length(candidate.blockers ?? []) == 0;
	});
	return {analysis:analysis,targets:targets,candidates:candidates,benchmark_candidates:benchmark_candidates};
}

function autonomy_inspect_evaluate_rill(experimental, blockers) {
	let status='waiting_endpoint', stage='plan_exploration', summary='A trusted test endpoint is needed before a comparable experiment can run.';
	let deferred_retry_ms=null, launch_candidate=null, launch_decision_id=null;
	/* Gate Observe on a path-appropriate endpoint capability so a waiting
	 * task cannot fill Rill's pending-decision ledger. */
	let endpoint_candidates=[], endpoint_failures=[];
	for (let candidate in experimental) {
		let semantics=benchmark_semantics(candidate.id), wanted=semantics=='local'?'path:local-endpoint':'path:lan-to-wan';
		let candidate_path=autonomy_evaluation_path(candidate,wanted);
		if (!candidate_path) continue;
		let endpoint=benchmark_endpoint_capability(semantics,candidate_path);
		if (endpoint?.ok === true && ((semantics == 'local' && endpoint.kind == 'loopback') ||
			(semantics == 'forwarding' && endpoint.kind == 'paired-forwarding')))
			push(endpoint_candidates,{candidate:candidate,pathId:candidate_path,semantics:semantics});
		else push(endpoint_failures,{semantics:semantics,pathId:candidate_path,reason:endpoint?.reason ?? endpoint?.state ?? 'unavailable'});
	}
	if (!length(endpoint_candidates)) {
		let local_missing=false, forwarding_missing=false;
		for (let failure in endpoint_failures) {
			if (failure.semantics == 'local') {
				local_missing=true;
				push(blockers,{code:'loopback_endpoint_unavailable',pathId:failure.pathId,reason:failure.reason});
			} else {
				forwarding_missing=true;
				push(blockers,{code:'paired_forwarding_endpoint_required',pathId:failure.pathId,reason:failure.reason});
			}
		}
		push(blockers,{code:'trusted_test_endpoint_required'});
		summary=local_missing && forwarding_missing
			? 'Local experiments need the optional loopback measurement package and forwarding experiments need a paired LAN endpoint. No experiment has started.'
			: local_missing
				? 'Install or enable the optional local loopback measurement package and its iperf3 tools before autonomous local experiments can run.'
				: 'Pair a LAN measurement endpoint before autonomous forwarding experiments can run.';
	} else {
	/* Budgets and live-traffic gates are side-effect-free, but they must be
	 * checked BEFORE Rill Observe: a deferred experiment must not consume
	 * an advisory/decision or create pending ledger state. */
	let budget_snapshot=telemetry_snapshot(), budget_history=autonomy_experiment_budget_snapshot(), budget_ready=[], budget_blockers=[];
	for (let entry in endpoint_candidates) {
		let budget=autonomy_experiment_budget_status(entry.pathId,budget_snapshot,budget_history);
		if (budget.ok) { push(budget_ready,entry); continue; }
		push(budget_blockers,{code:budget.reason,pathId:entry.pathId,reason:budget.reason,
			attempts:budget.attempts??null,maxPerDay:budget.maxPerDay??null,retryAfterSeconds:budget.retryAfterSeconds??null});
	}
	let budget_deferred=length(budget_ready)==0;
	if (budget_deferred) {
		let seen_budget={};
		for (let item in budget_blockers) {
			let key=`${item.code}|${item.pathId??''}`;
			if (seen_budget[key]) continue;
			seen_budget[key]=true; push(blockers,item);
		}
		let first_budget=budget_blockers[0];
		if (first_budget) status=autonomy_budget_wait_state(first_budget);
		stage='plan_exploration';
		summary='An autonomous experiment is deferred by its daily budget, failure cooldown, maintenance window or measured traffic. No experiment was started.';
		let retry=0;
		for (let item in blockers) if (item.retryAfterSeconds) retry=max(retry,int(item.retryAfterSeconds)*1000);
		if (retry) deferred_retry_ms=min(21600000,max(30000,retry));
	} else {
		/* A busy forwarding path must not block an eligible local path. */
		endpoint_candidates=budget_ready;
	}
	/* Do not launch the first provider that happens to be enumerated. Ask
	 * the Runtime for an advisory over the complete Assisted set and map its
	 * exact candidate identity back to the currently compatible provider.
	 * Cold/unavailable Runtime, NO_OP, throttling, and an incompatible pick
	 * all remain wait states with no benchmark session or lock. */
	let observed=budget_deferred?null:rill_observe('assisted'), decision=observed?.recommendation?.actionId;
	if (!budget_deferred) {
		if (!observed?.ok) {
			push(blockers,{code:'rill_decision_unavailable',state:observed?.state ?? observed?.error ?? 'unknown'});
			summary='A current Runtime decision is required before an autonomous experiment can be reserved.';
			/* A throttled/outage Observe is transient.  Without a bounded retry
			 * the unchanged task was not re-probed until the 30-minute periodic
			 * tick, so the UI stayed "waiting endpoint" long after the Runtime
			 * recovered.  Schedule an independent deferred re-check. */
			deferred_retry_ms=observed?.state=='throttled'
				? max(30000,int(observed.retryAfterMs ?? 30000)) : 60000;
		} else if (decision == 'pm.noop') {
			status='no_op'; stage='analyze'; blockers=[];
			summary='The Runtime selected NO_OP. No experiment was started; passive monitoring continues and changed environment, authorization, goal or evidence context triggers re-evaluation.';
		} else {
			for (let entry in endpoint_candidates) {
				let candidate=entry.candidate,candidate_path=entry.pathId;
				let plan=benchmark_provider_plan_with_failure_guard(candidate.id,candidate_path);
				if (!plan?.ok) continue;
				let contract=benchmark_action_contract(candidate.id,candidate_path,plan);
				let identity=smart_candidate_identity(contract), binding=rill_binding_peek(observed.decisionId);
				if (identity == decision && binding?.actionId == identity && binding?.executionAuthority == 'benchmark') {
					launch_candidate=candidate; launch_decision_id=observed.decisionId; break;
				}
			}
			if (!launch_candidate) {
				push(blockers,{code:'rill_recommendation_not_compatible',actionId:decision});
				summary='The Runtime recommendation does not match a currently compatible autonomous benchmark candidate.';
			}
		}
	}
	}
	return {status:status,stage:stage,summary:summary,blockers:blockers,deferred_retry_ms:deferred_retry_ms,launch_candidate:launch_candidate,launch_decision_id:launch_decision_id};
}

function autonomy_inspect_blockers(analysis, targets, candidates, benchmark_candidates, dependency_preparation) {
	let blockers=[], status='waiting_endpoint', stage='prepare_environment', summary='Read-only environment analysis is ready.', launch_candidate=null, launch_decision_id=null;
	if (dependency_preparation?.accepted === true && dependency_preparation?.operation?.status=='running') {
		status='preparing_environment';stage='prepare_environment';
		summary='Authorized diagnostic package preparation is running. No experiment or policy change starts until package-manager completion and command read-back pass.';
		push(blockers,{code:'dependency_preparation_running',requestId:dependency_preparation.operation.requestId,packages:dependency_preparation.operation.packages??[]});
	} else if (dependency_preparation && dependency_preparation.ok!==true && dependency_preparation.operation?.status!=='completed') {
		status='blocked';stage='prepare_environment';
		summary='Authorized dependency preparation did not verify successfully. Review the package operation before retrying; no automatic retry storm will be started.';
		push(blockers,{code:dependency_preparation.error??'dependency-preparation-failed',requestId:dependency_preparation.operation?.requestId??null,
			packages:dependency_preparation.operation?.packages??[],exitCode:dependency_preparation.operation?.exitCode??null});
	} else if (!analysis.guard?.pass) {
		status='blocked'; stage='analyze'; summary='Health checks block further optimization work.';
		push(blockers,{code:'health_guard_blocked',count:length(analysis.guard?.reasons ?? [])});
	} else if (!(analysis.profile?.targetMatched ?? false) ||
		length(analysis.profile?.missingRequiredPackages ?? []) > 0 ||
		length(analysis.profile?.missingCapabilities ?? []) > 0) {
		status='blocked'; stage='prepare_environment';
		let missing_packages=analysis.profile?.missingRequiredPackages ?? [];
		let missing_capabilities=analysis.profile?.missingCapabilities ?? [];
		if (length(missing_packages)) {
			summary='Required Performance Manager components are missing.';
			push(blockers,{code:'required_components_missing',packages:missing_packages});
		} else {
			summary='Some profile capabilities are unavailable.';
			push(blockers,{code:'profile_capabilities_missing',capabilities:missing_capabilities});
		}
	} else if (!length(targets) && !length(benchmark_candidates)) {
		status='waiting_endpoint'; stage='discover'; summary='No supported network target is available for a safe optimization test.';
		push(blockers,{code:'supported_target_unavailable'});
	} else if (!length(candidates) && !length(benchmark_candidates)) {
		let missing_commands=analysis.profile?.missingCommands ?? [];
		let missing_optional=analysis.profile?.missingRecommendedPackages ?? [];
		let missing_conditional=analysis.profile?.missingConditionalPackages ?? [];
		if (length(missing_commands) || length(missing_optional) || length(missing_conditional)) {
			status='blocked'; stage='prepare_environment'; summary='Optional tools or conditional components needed for further testing are unavailable.';
			if (length(missing_commands) || length(missing_optional))
				push(blockers,{code:'recommended_tools_missing',commands:missing_commands,packages:missing_optional});
			if (length(missing_conditional))
				push(blockers,{code:'conditional_components_missing',packages:missing_conditional});
		} else {
			status='no_op'; stage='analyze'; summary='No supported candidate currently needs testing.';
		}
	} else {
		let experimental = filter(candidates, function(candidate) { return candidate.requiresBenchmark === true; });
		for (let candidate in benchmark_candidates) push(experimental,candidate);
		/* active_network_tests is only meaningful for a forwarding experiment
		 * that could actually run: it requires a paired LAN endpoint.  Asking
		 * for the broader permission merely because a forwarding candidate is
		 * enumerated sent a single-NIC host into a permission wait it could
		 * never satisfy, while its ready local loopback experiment stayed
		 * blocked.  Without a paired endpoint the endpoint gate below reports
		 * waiting_endpoint instead.  Side-effect safety is unchanged:
		 * authorization_allows_benchmark() still refuses every forwarding
		 * session that lacks active_network_tests at start and reconcile. */
		let needs_active_network = false;
		for (let candidate in experimental) {
			if (benchmark_semantics(candidate.id) != 'forwarding') continue;
			let forwarding_path = autonomy_evaluation_path(candidate,'path:lan-to-wan');
			if (forwarding_path && benchmark_endpoint_capability('forwarding',forwarding_path)?.ok === true)
				needs_active_network = true;
		}
		if (!length(experimental)) {
			/* Direct safe candidates are not experiments and do not need a test
			 * endpoint. They still cannot be called approved or applied until M5
			 * provides a content-bound Verified Policy lifecycle. */
			status='blocked'; stage='plan_ready'; summary='A safe candidate exists, but a verified policy plan is not ready to approve or apply.';
			push(blockers,{code:'verified_policy_plan_not_ready'});
		} else if (!authorization_allows('temporary_experiments')) {
		status='waiting_permission'; stage='plan_exploration'; summary='An explicit temporary experiment grant is required before any candidate test.';
		push(blockers,{code:'temporary_experiment_permission_required'});
		} else if (needs_active_network && !authorization_allows('active_network_tests')) {
		status='waiting_permission'; stage='plan_exploration'; summary='Active network testing needs its separate explicit permission.';
		push(blockers,{code:'active_network_test_permission_required'});
	} else {
		return autonomy_inspect_evaluate_rill(experimental, blockers);
	}
	}
	return {status:status,stage:stage,summary:summary,blockers:blockers,deferred_retry_ms:null,launch_candidate:null,launch_decision_id:null};
}

function autonomy_inspect_build_row(previous, reason, task_id, now, context) {
	let status=context.status, stage=context.stage, summary=context.summary, blockers=context.blockers;
	let targets=context.targets, topo=context.topo, candidates=context.candidates, benchmark_candidates=context.benchmark_candidates;
	let analysis=context.analysis, signature=context.signature, auth_revision=context.auth_revision, auth_signature=context.auth_signature, auth=context.auth;
	let row={
		schemaVersion:AUTONOMY_TASK_SCHEMA_VERSION,taskId:task_id,
		revision:(previous?.revision ?? 0)+1,status:status,stage:stage,trigger:reason ?? 'periodic',
		createdBootId:previous?.taskId == task_id ? previous.createdBootId : boot_id(),
		createdMonotonicMs:previous?.taskId == task_id ? previous.createdMonotonicMs : now,
		updatedBootId:boot_id(),updatedMonotonicMs:now,topologyGeneration:topology_generation,
		topologySignature:signature,authorizationRevision:auth_revision,
		authorizationSignature:auth_signature,authorizationStatus:auth.status ?? 'not-granted',
		authorizationGrantId:auth.grantId ?? null,summary:summary,blockers:blockers,
		discovery:{targetCount:length(targets),pathCount:length(topo.paths ?? []),candidateCount:length(candidates)+length(benchmark_candidates),confidence:analysis.confidence ?? 'unknown'},
		requestHistory:previous?.requestHistory ?? [],lastRequestId:previous?.lastRequestId ?? null
	};
	return row;
}

function autonomy_inspect(reason, force) {
	let previous=autonomy_task_read(), auth=authorization_status(), topo=topology();
	let signature=topology_signature(topo), auth_revision=auth.revision ?? 0;
	let auth_signature=stable_list_hash('authorization-v1',[
		auth.mode ?? '',auth.status ?? '',join(',',auth.scopes ?? []),join(',',auth.actionIds ?? []),
		join(',',auth.targetRefs ?? []),auth.expiresMonotonicMs ?? ''
	]);
	let resume={previous:previous};
	let stopped=autonomy_inspect_reconcile_previous(resume,force,reason,signature,auth_revision,auth_signature);
	if (stopped) return stopped;
	previous=resume.previous;
	let dependency_preparation=autonomy_inspect_dependency_prepare(force,reason,previous,signature);
	let discovered=autonomy_inspect_discover();
	let analysis=discovered.analysis, targets=discovered.targets, candidates=discovered.candidates, benchmark_candidates=discovered.benchmark_candidates;
	let blocked=autonomy_inspect_blockers(analysis,targets,candidates,benchmark_candidates,dependency_preparation);
	let status=blocked.status, stage=blocked.stage, summary=blocked.summary, blockers=blocked.blockers;
	let deferred_retry_ms=blocked.deferred_retry_ms, launch_candidate=blocked.launch_candidate, launch_decision_id=blocked.launch_decision_id;
	let now=monotonic_ms(), task_id=previous?.taskId;
	if (!task_id || index(AUTONOMY_TERMINAL_STATES,previous?.status) >= 0 || previous.topologySignature != signature)
		task_id=`task-${fnv1a32(`${boot_id()}|${signature}|${now}`)}-${now}`;
	let row=autonomy_inspect_build_row(previous,reason,task_id,now,{
		status:status,stage:stage,summary:summary,blockers:blockers,
		targets:targets,topo:topo,candidates:candidates,benchmark_candidates:benchmark_candidates,
		analysis:analysis,signature:signature,auth_revision:auth_revision,auth_signature:auth_signature,auth:auth
	});
	/* Waiting/blocked tasks must be re-probed on the bounded worker cadence so
	 * newly available tools, targets, routes, or endpoints can unblock them.
	 * Keep the durable revision stable when that re-probe finds no material
	 * change, avoiding needless flash writes and false progress notifications. */
	if (previous && previous.taskId == row.taskId && previous.status == row.status && previous.stage == row.stage &&
		previous.topologySignature == row.topologySignature && previous.authorizationRevision == row.authorizationRevision &&
		previous.authorizationSignature == row.authorizationSignature && previous.summary == row.summary &&
		sha256_json(previous.blockers ?? []) == sha256_json(row.blockers) &&
		sha256_json(previous.discovery ?? {}) == sha256_json(row.discovery)) {
		if (deferred_retry_ms) { if (autonomy_deferred_schedule_hook) autonomy_deferred_schedule_hook(deferred_retry_ms); }
		else autonomy_deferred_attempts=0;
		return previous;
	}
	if (!json_write(autonomy_task_path(),row)) return {ok:false,error:'autonomy-task-persist-failed'};
	if (launch_candidate) {
		row=autonomy_start_benchmark(row,launch_candidate,launch_decision_id);
		if (!json_write(autonomy_task_path(),row)) return {ok:false,error:'autonomy-task-persist-failed'};
	}
	if (deferred_retry_ms) { if (autonomy_deferred_schedule_hook) autonomy_deferred_schedule_hook(deferred_retry_ms); }
	else autonomy_deferred_attempts=0;
	return row;
}


function autonomy_task_response() {
	let task=autonomy_task_read();
	return {found:task != null,task:task,authorization:authorization_status()};
}

function autonomy_task_control(msg) {
	let operation=msg?.operation,task=autonomy_task_read(),request_id=msg?.requestId;
	if (!task) return {ok:false,error:'autonomy-task-not-found'};
	if (!request_id_valid(request_id)) return {ok:false,error:'invalid-idempotency-key'};
	if (index(task.requestHistory ?? [],request_id) >= 0)
		return task.lastRequestId == request_id ? {ok:true,idempotent:true,task:task} : {ok:false,error:'stale-idempotency-key'};
	if (msg?.taskId != task.taskId) return {ok:false,error:'autonomy-task-stale-id',currentTaskId:task.taskId};
	let expected=int(msg?.expectedRevision ?? -1);
	if (expected != task.revision) return {ok:false,error:'stale-autonomy-task-revision',expectedRevision:expected,currentRevision:task.revision};
	if ((operation == 'pause' || operation == 'cancel') && task.benchmarkSessionId) {
		let linked=json_read(benchmark_path(task.benchmarkSessionId),null);
		if (linked && index(['awaiting_control','candidate_applied'],linked.state)>=0) {
			let stopped=benchmark_stop(linked.sessionId);
			if (!stopped?.ok) {
				task.status='intervention_required'; task.stage='restore_and_verify';
				task.summary='The linked benchmark could not be stopped and restored safely.';
				task.blockers=[{code:'autonomy_benchmark_stop_failed'}];
				task.revision++; task.updatedBootId=boot_id(); task.updatedMonotonicMs=monotonic_ms();
				json_write(autonomy_task_path(),task);
				return {ok:false,error:'autonomy-benchmark-stop-failed',detail:stopped,task:task};
			}
			if (stopped.pending===true) {
				task.status='stopping'; task.stage='restore_and_verify';
				task.pendingStopOperation=operation; task.pendingStopRequestId=request_id;
				task.summary='Stopping the local test and verifying restoration before completing this request.';
				task.blockers=[{code:'benchmark_restore_pending'}];
				task.requestHistory ??=[]; push(task.requestHistory,request_id);
				while(length(task.requestHistory)>32) shift(task.requestHistory);
				task.lastRequestId=request_id;
				task.revision++; task.updatedBootId=boot_id(); task.updatedMonotonicMs=monotonic_ms();
				if (!json_write(autonomy_task_path(),task)) return {ok:false,error:'autonomy-task-persist-failed'};
				return {ok:true,idempotent:false,pending:true,task:task};
			}
			autonomy_task_session_history(task,linked.sessionId); task.benchmarkSessionId=null; task.benchmarkTransactionId=null;
		}
	}
	if (operation == 'retry') {
		let retried=autonomy_inspect('user-retry',true);
		if (retried?.ok == false) return retried;
		retried.requestHistory ??= [];
		push(retried.requestHistory,request_id); while (length(retried.requestHistory)>32) shift(retried.requestHistory);
		retried.lastRequestId=request_id;
		if (!json_write(autonomy_task_path(),retried)) return {ok:false,error:'autonomy-task-persist-failed'};
		return {ok:true,idempotent:false,task:retried};
	}
	if (operation == 'pause' && index(AUTONOMY_TERMINAL_STATES,task.status) < 0) task.status='paused';
	else if (operation == 'resume' && task.status == 'paused') {
		let resumed=autonomy_inspect('user-resume',true);
		if (resumed?.ok == false) return resumed;
		resumed.requestHistory ??= [];
		push(resumed.requestHistory,request_id); while (length(resumed.requestHistory)>32) shift(resumed.requestHistory);
		resumed.lastRequestId=request_id;
		if (!json_write(autonomy_task_path(),resumed)) return {ok:false,error:'autonomy-task-persist-failed'};
		return {ok:true,idempotent:false,task:resumed};
	}
	else if (operation == 'cancel' && index(AUTONOMY_TERMINAL_STATES,task.status) < 0) task.status='cancelled';
	else return {ok:false,error:'invalid-autonomy-task-transition'};
	task.revision++; task.updatedBootId=boot_id(); task.updatedMonotonicMs=monotonic_ms();
	task.requestHistory ??= []; push(task.requestHistory,request_id); while (length(task.requestHistory)>32) shift(task.requestHistory); task.lastRequestId=request_id;
	if (!json_write(autonomy_task_path(),task)) return {ok:false,error:'autonomy-task-persist-failed'};
	return {ok:true,idempotent:false,task:task};
}

function schedule_autonomy(reason) {
	if (autonomy_debounce_timer) autonomy_debounce_timer.cancel();
	autonomy_debounce_timer=uloop.timer(1500,function() {
		autonomy_debounce_timer=null;
		autonomy_inspect(reason ?? 'event',false);
	});
}

function autonomy_worker_tick(reason) {
	let task = autonomy_inspect(reason ?? 'periodic', false);
	/* Legacy safe-direct execution remains behind the same explicit Autopilot
	 * grant and transaction chain, but runs on its own low-frequency worker.
	 * The telemetry sampler never chooses or applies a policy. */
	let policy = conservative_auto_tick(telemetry_snapshot());
	return { task: task, policy: policy };
}

function autonomy_startup_readiness_recheck() {
	let task=autonomy_task_read(), required_components_missing=false;
	if (!task) return {ok:true,skipped:true,pending:true};
	if (task.status!='blocked') return {ok:true,skipped:true};
	for (let blocker in task.blockers ?? [])
		if (blocker?.code=='required_components_missing') { required_components_missing=true; break; }
	if (!required_components_missing) return {ok:true,skipped:true};
	/* Package post-install can start Core before the package manager commits the
	 * installed database. Re-read readiness without changing task identity;
	 * authorization and endpoint gates still run normally. */
	installed_fields_invalidate();
	let inspected=autonomy_inspect('startup-readiness-recheck',false);
	let updated=autonomy_task_read(), still_blocked=false;
	for (let blocker in updated?.blockers ?? [])
		if (blocker?.code=='required_components_missing') { still_blocked=true; break; }
	inspected.pending=!!updated && updated.status=='blocked' && still_blocked;
	return inspected;
}

function schedule_autonomy_startup_readiness_retry(delay_ms) {
	if (autonomy_startup_readiness_timer || autonomy_startup_readiness_attempts>=AUTONOMY_STARTUP_READINESS_MAX_ATTEMPTS) return;
	autonomy_startup_readiness_timer=uloop.timer(delay_ms ?? AUTONOMY_STARTUP_READINESS_INTERVAL_MS,function() {
		autonomy_startup_readiness_timer=null;
		autonomy_startup_readiness_attempts++;
		let result=autonomy_startup_readiness_recheck();
		if ((result?.pending || result?.ok==false) && autonomy_startup_readiness_attempts<AUTONOMY_STARTUP_READINESS_MAX_ATTEMPTS)
			schedule_autonomy_startup_readiness_retry(AUTONOMY_STARTUP_READINESS_INTERVAL_MS);
	});
}

function schedule_autonomy_deferred_retry(delay_ms) {
	/* Keep the retry bounded: a permanently unavailable Runtime must not keep
	 * the daemon waking every 30-60 s forever.  The regular autonomy cadence
	 * and explicit user retry remain available after the cap. */
	if (autonomy_deferred_timer || autonomy_deferred_attempts>=AUTONOMY_DEFERRED_MAX_ATTEMPTS) return;
	autonomy_deferred_attempts++;
	autonomy_deferred_timer=uloop.timer(max(30000,int(delay_ms ?? 60000)),function() {
		autonomy_deferred_timer=null;
		autonomy_worker_tick('deferred-rill-retry');
	});
}
autonomy_deferred_schedule_hook=schedule_autonomy_deferred_retry;

function schedule_autonomy_worker() {
	let autonomy_interval=max(900,int_cfg('main.autonomy_interval',1800))*1000;
	autonomy_timer=uloop.timer(autonomy_interval,function() {
		autonomy_worker_tick('periodic');
		this.set(autonomy_interval);
	});
	/* The initial boot inspection may run before package manager state settles.
	 * Retry readiness at a low rate, stopping on recovery or after two minutes. */
	if (!autonomy_startup_readiness_timer) {
		autonomy_startup_readiness_attempts=0;
		schedule_autonomy_startup_readiness_retry(AUTONOMY_STARTUP_READINESS_INTERVAL_MS);
	}
}

autonomy_refresh_hook=schedule_autonomy;
autonomy_authorization_hook=schedule_autonomy;

/* ===== 17 RPC 入口 + 守护进程启动 (8917–9153) ===== */
function rill_refresh_advisory() {
	rill_invalidate_runtime_decisions('explicit-refresh');
	rill_last_observe_ms = null;
	return rill_observe(cfg('main.automation', 'conservative') == 'assisted' ? 'assisted' : 'conservative');
}

function schedule_event(reason) {
	invalidate_topology_provider_cache();
	if (event_timer) event_timer.cancel();
	event_timer = uloop.timer(750, function() {
		refresh(reason);
		event_timer = null;
	});
}

function schedule_telemetry() {
	if (!bool_cfg('main.telemetry', true)) return;
	let interval = max(30, int_cfg('main.telemetry_interval', 45)) * 1000;
	telemetry_timer = uloop.timer(interval, function() {
		let snap = telemetry_snapshot();
		json_write(`${state_dir()}/telemetry/latest.json`, snap);
		this.set(interval);
	});
	let deep_interval = max(300, int_cfg('main.deep_interval', 600)) * 1000;
	deep_timer = uloop.timer(deep_interval, function() {
		json_write(`${state_dir()}/diagnostics/latest.json`, { capabilities: capabilities(), topology: topology(), integrations: integration_state(), guard: system_guard() });
		this.set(deep_interval);
	});
}

function rill_pending_outcome_count() {
	let count=0;
	for (let path in fs.glob(`${persist_dir()}/rill-executions/*.json`) ?? []) {
		let row=json_read(path,null);
		if (row?.executionState == 'outcome-prepared' || row?.executionState == 'outcome-pending' || row?.executionState == 'sent-unknown') count++;
	}
	return count;
}

function schedule_rill_outcome_retry() {
	if (rill_outcome_timer || rill_pending_outcome_count() == 0) return;
	rill_outcome_timer = uloop.timer(5000, function() {
		rill_outcome_timer = null;
		if (bool_cfg('runtime.enabled', true)) { if (rill_recover_execution_hook) rill_recover_execution_hook(); rill_retry_pending_outcomes(); }
		if (rill_pending_outcome_count() > 0) schedule_rill_outcome_retry();
	});
}

function recover_rill_executions() {
	let recovered=0, retired=0;
	for (let path in fs.glob(`${persist_dir()}/rill-executions/*.json`) ?? []) {
		let row=json_read(path,null);
		if (!row) { fs.unlink(path); continue; }
		if (row.executionState == 'outcome-prepared') {
			let armed=rill_arm_outcome(row.binding ?? row.frozenDecision);
			if (armed.ok) { recovered++; continue; }
			if ((armed.state == 'outcome-terminal-proof-missing' || armed.state == 'outcome-terminal-proof-write-failed') && row.createdBootId != boot_id()) {
				row.executionState='intervention-required'; row.retiredReason='prepared-outcome-terminal-proof-missing-after-recovery';
				json_write(path,row); retired++;
			}
			continue;
		}
		if (row.executionState == 'outcome-pending' || row.executionState == 'sent-unknown') {
			row.nextRetryMonotonicMs=monotonic_ms();
			row.recoveredBootId=boot_id(); row.recoveredMonotonicMs=monotonic_ms();
			if (row.outcomePreparedBootId == boot_id()) rill_runtime_counters.rillOutcomeRecoveredAfterCoreRestart++;
			else rill_runtime_counters.rillOutcomeRecoveredAfterBoot++;
			json_write(path,row); recovered++; continue;
		}
		if (row.executionState == 'reserved') {
			/* A fresh Core process has no live owner for an in-memory task,
			 * even when the OpenWrt boot id is unchanged.  reserved means
			 * mutationStarted=false, so no device change can be in flight and
			 * the decision must not block every later retry forever. */
			row.executionState='retired-abandoned';
			row.retiredReason=row.createdBootId == boot_id() ?
				'core-restart-unstarted-reservation-abandoned' : 'boot-recovery-no-auto-actuation';
			row.recoveredBootId=boot_id();
			json_write(path,row); retired++;
		} else if (row.executionState == 'executing' && row.createdBootId != boot_id()) {
			row.executionState='intervention-required'; row.retiredReason='boot-recovery-mutation-state-uncertain';
			json_write(path,row); retired++;
		}
	}
	rill_execution_enforce_retention();
	if (recovered) schedule_rill_outcome_retry();
	return {recovered:recovered,retired:retired};
}

rill_outcome_schedule_hook = schedule_rill_outcome_retry;
rill_recover_execution_hook = recover_rill_executions;

function reply(req, data) { req.reply(data); }

/* LuCI's RPC proxy injects `ubus_rpc_session` into every call it forwards.
 * ubus validates the payload against the published signature and answers
 * UBUS_STATUS_INVALID_ARGUMENT (2) when an undeclared key is present, so
 * every method must declare it or the whole LuCI page stays blank. */
function rpc_args(extra) {
	let args = { ubus_rpc_session: 'string' };
	for (let key in keys(extra ?? {})) args[key] = extra[key];
	return args;
}

ensure_dir(state_dir());
ensure_dir(persist_dir());
ensure_dir(`${state_dir()}/transactions`);
ensure_dir(`${state_dir()}/locks`);
ensure_dir(`${state_dir()}/benchmarks`);
ensure_dir(`${state_dir()}/telemetry`);
ensure_dir(`${state_dir()}/diagnostics`);
ensure_dir(`${persist_dir()}/rill-executions`);
ensure_dir(`${persist_dir()}/autonomy`);
ensure_dir(verified_plans_dir());
let dir_issue = runtime_dir_diagnosis();
if (dir_issue) {
	warn(sprintf('performance-manager: state-dir-not-writable: euid %s cannot write %s; %s; publishing a ubus object also requires uid 0\n',
		dir_issue.euid ?? 'unknown', join(', ', dir_issue.paths), ubus_socket_text(dir_issue.socket)));
	exit(1);
}
uloop.init();
core_instance_identity=sprintf('%s-%d-%d',boot_id(),epoch_ms(),run_pid());
recover_pending();
reconcile_orphaned_benchmark_sessions();
dependency_recover_interrupted();
recover_rill_executions();
let obj = conn.publish(UBUS_NAME, {
	status: { args: rpc_args(), call: function(req, msg) { reply(req, status()); } },
	verified_plan_status: { args: rpc_args({ planId: 'string' }), call: function(req) { reply(req, verified_plan_status(req.args ?? {})); } },
	verified_plan_create: { args: rpc_args({ sessionId: 'string' }), call: function(req) { reply(req, verified_plan_create(req.args ?? {})); } },
	verified_plan_approve: { args: rpc_args({ planId: 'string', contentDigest: 'string', expectedRevision: 0, requestId: 'string' }), call: function(req) { reply(req, verified_plan_change(req.args ?? {}, 'approve')); } },
	verified_plan_reject: { args: rpc_args({ planId: 'string', contentDigest: 'string', expectedRevision: 0, requestId: 'string' }), call: function(req) { reply(req, verified_plan_change(req.args ?? {}, 'reject')); } },
	verified_plan_apply: { args: rpc_args({ planId: 'string', contentDigest: 'string', expectedRevision: 0, requestId: 'string' }), call: function(req) { reply(req, verified_plan_apply(req.args ?? {})); } },
	verified_plan_restore: { args: rpc_args({ planId: 'string', contentDigest: 'string', expectedRevision: 0, requestId: 'string' }), call: function(req) { reply(req, verified_plan_restore(req.args ?? {})); } },
	autonomy_task: { args: rpc_args(), call: function(req) { reply(req, autonomy_task_response()); } },
	autonomy_control: { args: rpc_args({ operation: 'string', taskId: 'string', expectedRevision: 0, requestId: 'string' }), call: function(req) { reply(req, autonomy_task_control(req.args ?? {})); } },
	dependency_status: { args: rpc_args(), call: function(req) { reply(req, dependency_status()); } },
	dependency_prepare: { args: rpc_args({ packages: [], requestId: 'string' }), call: function(req) { reply(req, dependency_prepare(req.args ?? {})); } },
	authorization_status: { args: rpc_args(), call: function(req) { reply(req, authorization_status()); } },
	authorization_grant: { args: rpc_args({ mode: 'string', scopes: [], actionIds: [], targetRefs: [], durationSeconds: 0, expectedRevision: 0, requestId: 'string' }), call: function(req) { reply(req, authorization_grant(req.args ?? {})); } },
	authorization_change: { args: rpc_args({ operation: 'string', expectedRevision: 0, requestId: 'string' }), call: function(req) { reply(req, authorization_change(req.args ?? {})); } },
	capabilities: { args: rpc_args(), call: function(req, msg) { reply(req, capabilities()); } },
	topology: { args: rpc_args(), call: function(req, msg) { reply(req, topology()); } },
	targets: { args: rpc_args(), call: function(req, msg) { reply(req, { topologyGeneration: topology_generation, targets: target_refs() }); } },
	paths: { args: rpc_args(), call: function(req, msg) { reply(req, { topologyGeneration: topology_generation, paths: topology().paths }); } },
	analyze: { args: rpc_args(), call: function(req, msg) { reply(req, analysis_report()); } },
	recommendations: { args: rpc_args(), call: function(req, msg) { reply(req, recommendations(false)); } },
	transactions: { args: rpc_args(), call: function(req, msg) { reply(req, { transactions: transaction_list() }); } },
	locks: { args: rpc_args(), call: function(req, msg) { reply(req, { locks: lock_list() }); } },
	/* Current ucode exposes validated method payloads as req.args (the handler
	 * receives one request resource), not as a second callback argument. */
	history: { args: rpc_args({ limit: 0 }), call: function(req) {
		let msg=req.args ?? {}, requested=msg?.limit ?? 100, limit=int(requested);
		/* A negative/zero limit used to be silently clamped to 1, which hid
		 * caller bugs. Reject it and keep the upper bound explicit. */
		if (limit < 1) { reply(req, { ok:false, error:'invalid-limit', limit:requested, min:1, max:MAX_HISTORY_LINES }); return; }
		let clamped = limit > MAX_HISTORY_LINES;
		if (clamped) limit = MAX_HISTORY_LINES;
		reply(req, { history: read_lines(`${persist_dir()}/history.jsonl`, limit), runtimeHistory: read_lines(`${state_dir()}/history.jsonl`, limit), limit:limit, clamped:clamped });
	} },
	history_summary: { args: rpc_args({ limit: 0 }), call: function(req) {
		let limit = min(50, max(1, int(req.args?.limit ?? 50)));
		reply(req, {
			resourceLocks: lock_list(),
			actionHistory: history_summary(`${persist_dir()}/history.jsonl`, limit),
			runtimeHistory: history_summary(`${state_dir()}/history.jsonl`, limit),
			limit: limit
		});
	} },
	rill_feedback: { args: rpc_args({ limit: 0 }), call: function(req) {
		let requested = int(req.args?.limit ?? 5), limit = min(5, max(1, requested));
		reply(req, { feedback: rill_feedback_list(limit), limit: limit });
	} },
	apply: { args: rpc_args({ actionId: 'string', target: 'string', executionSource: 'string', decisionId: 'string' }), call: function(req) { reply(req, apply_action(req.args ?? {})); } },
	confirm: { args: rpc_args({ transactionId: 'string' }), call: function(req) { reply(req, confirm_transaction(req.args?.transactionId)); } },
	rollback: { args: rpc_args({ transactionId: 'string' }), call: function(req) { reply(req, rollback_transaction(req.args?.transactionId, 'manual')); } },
	benchmark_start: { args: rpc_args({ phase: 'string', actionId: 'string', pathId: 'string', measurementClass: 'string', executionSource: 'string', decisionId: 'string', sessionId: 'string', evidence: {}, target: 'string' }), call: function(req) { let args=req.args ?? {}, result=benchmark_start(args); if (args.sessionId) autonomy_reconcile_benchmark_task(args.sessionId); reply(req, benchmark_response(result)); } },
	benchmark_endpoint_claim: { args: rpc_args({ sessionId: 'string', phase: 'string' }), call: function(req) { reply(req, benchmark_endpoint_claim(req.args ?? {})); } },
	benchmark_endpoint_submit: { args: rpc_args({ sessionId: 'string', phase: 'string', leaseId: 'string', evidence: {} }), call: function(req) { let result=benchmark_endpoint_submit(req.args ?? {}); reply(req, benchmark_response(result)); } },
	benchmark_endpoint_pair_status: { args: rpc_args(), call: function(req) { reply(req, benchmark_endpoint_pair_status()); } },
	benchmark_endpoint_pair_begin: { args: rpc_args({ role: 'string', pathId: 'string', address: 'string', port: 0 }), call: function(req) { reply(req, benchmark_endpoint_pair_begin(req.args ?? {})); } },
	benchmark_endpoint_pair_enroll: { args: rpc_args({ pairId: 'string', ticket: 'string', proof: 'string' }), call: function(req) { reply(req, benchmark_endpoint_pair_enroll(req.args ?? {})); } },
	benchmark_endpoint_pair_confirm: { args: rpc_args({ pairId: 'string', expectedEndpointId: 'string' }), call: function(req) { reply(req, benchmark_endpoint_pair_confirm(req.args ?? {})); } },
	benchmark_endpoint_pair_revoke: { args: rpc_args({ pairId: 'string' }), call: function(req) { reply(req, benchmark_endpoint_pair_revoke(req.args ?? {})); } },
	benchmark_endpoint_pair_challenge: { args: rpc_args({ pairId: 'string' }), call: function(req) { reply(req, {ok:false,error:'signed-agent-transport-required'}); } },
	benchmark_endpoint_pair_claim: { args: rpc_args({ pairId: 'string', sessionId: 'string', phase: 'string', challenge: 'string', signature: 'string' }), call: function(req) { reply(req, benchmark_endpoint_pair_claim(req.args ?? {})); } },
	benchmark_endpoint_pair_submit: { args: rpc_args({ pairId: 'string', sessionId: 'string', phase: 'string', leaseId: 'string', evidence: {}, signature: 'string', wanSignature: 'string' }), call: function(req) { let result=benchmark_endpoint_pair_submit(req.args ?? {}); reply(req, benchmark_response(result)); } },
	benchmark_endpoint_pair_agent: { args: { body: 'string' }, call: function(req) { reply(req, benchmark_endpoint_pair_agent(req.args ?? {})); } },
	benchmark_endpoint_cleanup: { args: rpc_args(), call: function(req) { reply(req, benchmark_endpoint_cleanup()); } },
	benchmark_endpoint_workers: { args: rpc_args(), call: function(req) { reply(req, benchmark_endpoint_worker_status()); } },
	benchmark_status: { args: rpc_args({ sessionId: 'string', limit: 0 }), call: function(req) {
		let msg=req.args ?? {};
		if (msg?.sessionId) {
			let s = json_read(benchmark_path(msg.sessionId), null);
			reply(req, s ? { found: true, session: benchmark_session_response(s) } : { found: false });
		} else reply(req, benchmark_response(benchmark_status_list(msg.limit)));
	} },
	benchmark_stop: { args: rpc_args({ sessionId: 'string' }), call: function(req) { let sid=req.args?.sessionId, result=benchmark_stop(sid); autonomy_reconcile_benchmark_task(sid); reply(req, result); } },
	rill_status: { args: rpc_args({ refresh: 0 }), call: function(req, msg) { reply(req, rill_status((req.args ?? {}).refresh === 1)); } },
	rill_refresh: { args: rpc_args(), call: function(req, msg) { reply(req, rill_refresh_advisory()); } },
	/* Lightweight observability surface: callers that only need bounded
	 * process/Rill counters must not pay for the full synchronous topology,
	 * profile, benchmark and analysis recomputation in diagnostics(). */
	resources: { args: rpc_args(), call: function(req, msg) { reply(req, { resources: resource_usage(), coreInstanceId: core_instance_identity, running: true }); } },
	diagnostics: { args: rpc_args(), call: function(req, msg) { reply(req, diagnostics()); } },
	cleanup: { args: rpc_args({ reason: 'string' }), call: function(req) { reply(req, cleanup_owned(req.args?.reason ?? 'package-remove')); } },
	refresh: { args: rpc_args({ reason: 'string' }), call: function(req) { reply(req, refresh(req.args?.reason ?? 'manual')); } }
});

if (!obj) {
	let sock = ubus_socket_info(), euid = proc_euid(), detail = ubusmod.error();
	let code = (euid != null && euid != 0) ? 'ubus-permission-denied' : (!sock.exists ? 'ubus-socket-unavailable' : 'ubus-publish-failed');
	let hint = (euid != null && euid != 0) ? '; publishing a ubus object requires uid 0' : '';
	warn(sprintf('performance-manager: %s: %s; euid %s%s; ubus error: %s\n', code, ubus_socket_text(sock), euid ?? 'unknown', hint, detail));
	exit(1);
}

for (let pattern in [ 'interface.*', 'network.*', 'firewall.*' ]) {
	let l = conn.listener(pattern, function(ev, data) { schedule_event(ev ?? pattern); });
	if (l) push(listeners, l);
}

/* netifd broadcasts cover logical interfaces; rtnetlink closes the device and
 * route-change gap required by the frozen topology/event contract. Use numeric
 * RTM command IDs and RTNLGRP multicast groups: these are stable kernel ABI
 * values, and the module exposes its constants inconsistently (rtnl.const.*
 * vs. top-level exports) across ucode-mod-rtnl builds. */
let route_listener = rtnl.listener(function(msg) { schedule_event('rtnl-route-or-link'); }, [ 16, 17, 24, 25 ], [ 1, 7, 11 ]);
if (route_listener) push(listeners, route_listener);

schedule_telemetry();
schedule_autonomy_worker();
schedule_autonomy_experiment_guard();
schedule_verified_plan_monitor();
uloop.timer(1500, function() { refresh('boot'); });
uloop.run();
