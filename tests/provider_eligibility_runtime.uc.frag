/* Real Core provider eligibility logic, appended by build-harness.py.
 * No ethtool SET is ever executed by this fixture: `run` is a seam and records
 * argv, so the test proves planning is read-only and fail-closed. */
let _pe_failures = 0;
let _pe_calls = [];
function pe_check(condition, label, detail) {
	if (condition) print('PASS ' + label + '\n');
	else { _pe_failures++; print('FAIL ' + label + ' ' + sprintf('%.J', detail) + '\n'); }
}
let _pe_features = '0010010000000001111101010000110010000000100000000000000000000000';
let _pe_coalesce_output = 'Coalesce parameters for eth0:\nrx-usecs: 0\nrx-frames: 1\ntx-usecs: 0\n';
let _pe_driver = 'virtio_net';
let _pe_read = read;
read = function(path, limit) {
	if (match(path, /\/device\/features$/)) return _pe_features;
	return _pe_read(path, limit);
};
command_exists = function(name) { return name == 'ethtool'; };
run = function(argv) {
	push(_pe_calls, argv);
	if (argv[0] == 'ethtool' && argv[1] == '-c')
		return { rc: 0, out: _pe_coalesce_output };
	if (argv[0] == 'ethtool' && argv[1] == '-k')
		return { rc: 0, out: 'rx-checksumming: on\n' };
	return { rc: 1, out: '' };
};
benchmark_netdev = function(path_id) {
	return { stableId: 'nic:pci:0000:00:03.0', runtimeName: 'eth0', driver: _pe_driver };
};

pe_check(virtio_feature_bit(_pe_features, 52) === false &&
	virtio_feature_bit(_pe_features, 53) === false,
	'QEMU feature bitmap has no notification coalescing', _pe_features);
pe_check(virtio_feature_bit('0020000000000000', 53) === true &&
	virtio_feature_bit('20000000000000', 53) === true &&
	virtio_feature_bit('0010000000000000', 53) === false,
	'virtio feature parser handles full and shortened bitmaps');
pe_check(virtio_feature_bit('not-a-bitmap', 53) === null &&
	virtio_feature_bit('', 53) === null,
	'malformed feature bitmap is unknown rather than writable');

let _pe_unsupported = benchmark_provider_plan('nic.coalescing', 'path:lan-to-wan');
pe_check(_pe_unsupported.ok === false &&
	_pe_unsupported.error == 'provider-unavailable:coalescing-usecs-unsupported' &&
	_pe_unsupported.reason == 'virtio-net-notification-coalescing-not-negotiated',
	'virtio without NOTF_COAL is not an experiment candidate', _pe_unsupported);
pe_check(length(filter(_pe_calls, function(argv) { return index(argv, '-C') >= 0; })) == 0,
	'planning never probes writability by changing the NIC');

_pe_features = null;
let _pe_unknown = benchmark_provider_plan('nic.coalescing', 'path:lan-to-wan');
pe_check(_pe_unknown.ok === false &&
	_pe_unknown.error == 'provider-unavailable:virtio-coalescing-features',
	'missing virtio feature evidence fails closed', _pe_unknown);

_pe_features = '0020000000000000';
let _pe_supported = benchmark_provider_plan('nic.coalescing', 'path:lan-to-wan');
pe_check(_pe_supported.ok === true && _pe_supported.before == '0' && _pe_supported.candidate == '16',
	'negotiated notification coalescing remains eligible', _pe_supported);

_pe_driver = 'e1000e';
_pe_features = null;
let _pe_other = benchmark_provider_plan('nic.coalescing', 'path:lan-to-wan');
pe_check(_pe_other.ok === true,
	'non-virtio drivers retain the bounded apply-guarded policy', _pe_other);
_pe_driver = 'virtio_net';
_pe_features = '0010010000000001111101010000110010000000100000000000000000000000';
_pe_coalesce_output = 'Adaptive RX: off\nrx-frames: 1\n';
let _pe_no_rx = benchmark_provider_plan('nic.coalescing', 'path:lan-to-wan');
pe_check(_pe_no_rx.ok === false && _pe_no_rx.error == 'provider-unavailable:rx-usecs',
	'coalesce output without rx-usecs is unavailable', _pe_no_rx);
_pe_coalesce_output = 'Coalesce parameters for eth0:\nrx-usecs: 0\n';

/* Exercise the actual capability projection, with unrelated providers sealed. */
packet_steering_capability = function() { return { id: 'test.packet-steering' }; };
port_capacity_capability = function() { return { id: 'test.port-capacity' }; };
fastpath_capability = function() { return { id: 'test.fastpath' }; };
kernel_benchmark_capability = function() { return { id: 'test.kernel' }; };
wireless_capability = function() { return { id: 'test.wireless' }; };
ethtool_ring = function() { return null; };
target_refs = function() {
	return [ { stableId: 'nic:pci:0000:00:03.0', runtimeName: 'eth0', driver: 'virtio_net' } ];
};
let _pe_caps = capabilities().capabilities ?? [];
let _pe_coal_cap = null;
for (let c in _pe_caps) if (c.id == 'nic.coalescing') _pe_coal_cap = c;
pe_check(_pe_coal_cap?.availability == 'unavailable' &&
	_pe_coal_cap?.experimentAllowed === false &&
	_pe_coal_cap?.unavailableReason == 'virtio-net-notification-coalescing-not-negotiated' &&
	_pe_coal_cap?.policy == 'read-only-usecs-unverified-or-unsupported',
	'capability inventory reports read-only unsupported coalescing', _pe_coal_cap);

print('PROVIDER_ELIGIBILITY_RUNTIME ' + (_pe_failures ? 'FAIL' : 'PASS') + ' failures=' + _pe_failures + '\n');
if (_pe_failures) exit(1);
