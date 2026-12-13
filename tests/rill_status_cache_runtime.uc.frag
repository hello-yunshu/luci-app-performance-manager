let _rsc_failures = 0;
function rsc_check(condition, label, detail) {
	if (condition) print('PASS ' + label + '\n');
	else { _rsc_failures++; print('FAIL ' + label + ' ' + sprintf('%.J', detail) + '\n'); }
}
let _rsc_now = 500000;
monotonic_ms = function() { return _rsc_now; };
let _rsc_probes = 0, _rsc_probe_ms = 0;
rill_status_uncached = function() {
	_rsc_probes++;
	_rsc_now += _rsc_probe_ms;
	return { state: _rsc_probes == 1 ? 'available' : 'unavailable', probe: _rsc_probes };
};
rill_status_cache = null; rill_status_cache_ms = 0;
let _rsc_first = rill_status();
let _rsc_second = rill_status();
rsc_check(_rsc_first.probe == 1 && _rsc_second.probe == 1 && _rsc_probes == 1,
	'repeated status within TTL reuses one real Runtime probe', { first: _rsc_first, second: _rsc_second, probes: _rsc_probes });
_rsc_now += RILL_STATUS_CACHE_MS + 1;
let _rsc_expired = rill_status();
let _rsc_failure_cached = rill_status();
rsc_check(_rsc_expired.probe == 2 && _rsc_failure_cached.probe == 2 && _rsc_probes == 2,
	'status after TTL probes once and failures are cached', { expired: _rsc_expired, repeated: _rsc_failure_cached, probes: _rsc_probes });
_rsc_now += RILL_STATUS_CACHE_MS + 1;
_rsc_probe_ms = 30000;
let _rsc_slow = rill_status();
let _rsc_after_slow = rill_status();
rsc_check(_rsc_slow.probe == 3 && _rsc_after_slow.probe == 3 && _rsc_probes == 3,
	'TTL starts after a slow probe completes', { slow: _rsc_slow, after: _rsc_after_slow, probes: _rsc_probes });
_rsc_probe_ms = 0;
let _rsc_forced = rill_status(true);
rsc_check(_rsc_forced.probe == 4 && _rsc_probes == 4, 'explicit refresh bypasses cache for Rill diagnostics', _rsc_forced);
print('RILL_STATUS_CACHE_RUNTIME ' + (_rsc_failures ? 'FAIL' : 'PASS') + ' failures=' + _rsc_failures + '\n');
if (_rsc_failures) exit(1);
