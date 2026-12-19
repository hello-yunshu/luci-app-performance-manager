/* Real telemetry_snapshot() regression: rapid consecutive samples must not
 * destroy the last usable path interval before autonomy evaluates it. */
let telemetry_pass = 0, telemetry_fail = 0;
function tcheck(name, cond, detail) {
	if (cond) { telemetry_pass++; printf("PASS %s\n", name); }
	else { telemetry_fail++; printf("FAIL %s %s\n", name, detail ?? ""); }
}

let _tel_now = 50000;
let _tel_boot = "tel-test-boot";
let _tel_gen = 7;
let _tel_previous = null;
let _tel_wan = { rxBytes: 1000, rxPackets: 10, rxErrors: 0, rxDrop: 0, txBytes: 2000, txPackets: 20, txErrors: 0, txDrop: 0 };
let _tel_written = [];
let _tel_real_read = read;
let _tel_real_json_write = json_write;
boot_id = function() { return _tel_boot; };
monotonic_ms = function() { return _tel_now; };
topology_generation = _tel_gen;
read = function(path, limit) {
	if (path == '/proc/net/dev') return sprintf("Inter-|   Receive                                                |  Transmit\n face |bytes    packets errs drop fifo frame compressed multicast|bytes    packets errs drop fifo colls carrier compressed\n    lo: 100 10 0 0 0 0 0 0 100 10 0 0 0 0 0 0\n  wan1: %d %d %d %d 0 0 0 0 %d %d %d %d 0 0 0 0\n",
		_tel_wan.rxBytes, _tel_wan.rxPackets, _tel_wan.rxErrors, _tel_wan.rxDrop,
		_tel_wan.txBytes, _tel_wan.txPackets, _tel_wan.txErrors, _tel_wan.txDrop);
	if (path == '/proc/meminfo') return "MemTotal: 100000 kB\nMemAvailable: 50000 kB\n";
	if (path == '/proc/stat') return "cpu  100 0 100 800 0 0 0 0 0 0\n";
	if (path == '/proc/net/softnet_stat') return "00000064 00000000 00000000\n";
	if (path == '/sys/class/net/wan1/speed') return "1000\n";
	return _tel_real_read(path, limit);
};
cpu_stat = function() { return { user: 100, nice: 0, system: 100, idle: 800, iowait: 0, irq: 0, softirq: 0, steal: 0 }; };
cpu_interval = function(before, after) { return { valid: true, busyInterval: 0.1 }; };
softnet = function() { return { processed: 100, dropped: 0, timeSqueezed: 0 }; };
meminfo = function() { return { MemTotal: 100000, MemAvailable: 50000 }; };
baseline_health = function() { return { pass: true, reasons: [] }; };
state_dir = function() { return '/tmp/telemetry-runtime-test'; };
cfg = function(key, fallback) { return fallback; };
interface_dump = function() { return { interface: [ { interface: 'wan', up: true, device: 'wan1', l3_device: 'wan1' } ] }; };
topology = function() { return { paths: [
	{ id: 'path:lan-to-wan', wanInterface: 'wan', underlayChain: [] },
	{ id: 'path:local-endpoint', wanInterface: 'wan', underlayChain: [] }
] }; };
json_read = function(path, fallback) {
	if (path == '/tmp/telemetry-runtime-test/telemetry/feature-baseline.json') return _tel_previous;
	return fallback;
};
json_write = function(path, value) {
	if (path == '/tmp/telemetry-runtime-test/telemetry/feature-baseline.json') {
		_tel_previous = value;
		push(_tel_written, { monotonicMs: value.monotonicMs, seconds: value.interval?.seconds ?? null, available: value.pathFeatures?.['path:lan-to-wan']?.available === true });
	}
	return true;
};

/* First sample has no previous interval by design. */
let first = telemetry_snapshot();
tcheck('first-sample-unavailable', first.pathFeatures['path:lan-to-wan'].available === false, sprintf('%J', first.pathFeatures));

/* A normal later sample exposes WAN counter deltas. */
_tel_now = 60000;
_tel_wan.rxBytes = 2000; _tel_wan.rxPackets = 20;
_tel_wan.txBytes = 4000; _tel_wan.txPackets = 40;
let second = telemetry_snapshot();
let path2 = second.pathFeatures['path:lan-to-wan'];
tcheck('second-sample-wan-interval', path2.available === true && path2.netdevs[0] == 'wan1' && path2.intervalSeconds == 10, sprintf('%J', path2));

/* A repeated sample at the same timestamp currently erases the interval. */
let repeated = telemetry_snapshot();
let path3 = repeated.pathFeatures['path:lan-to-wan'];
printf("REPEATED %J\n", { intervalSeconds: repeated.intervalSeconds, path: path3, previous: _tel_previous.interval?.seconds ?? null });
tcheck('same-instant-sample-preserves-usable-path', path3.available === true && path3.intervalSeconds == 10, sprintf('%J', path3));
tcheck('same-instant-sample-does-not-double-count', repeated.interval.bytes == 3000 && repeated.interval.packets == 30,
	sprintf('%J', repeated.interval));

/* A small positive elapsed interval with no counter delta is still a valid
 * measured idle window, not an unavailable path. */
_tel_now = 60240;
let positive = telemetry_snapshot();
let path4 = positive.pathFeatures['path:lan-to-wan'];
tcheck('positive-elapsed-idle-is-available', path4.available === true && path4.trafficUtilization == 0, sprintf('%J', path4));

printf("TELEMETRY_RUNTIME %d passed %d failed writes=%J\n", telemetry_pass, telemetry_fail, _tel_written);
if (telemetry_fail) exit(1);
