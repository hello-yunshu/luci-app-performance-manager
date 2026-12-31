let _aeb_failures = 0;
function aeb_check(condition, label, detail) {
	if (condition) print('PASS ' + label + '\n');
	else { _aeb_failures++; print('FAIL ' + label + ' ' + sprintf('%.J', detail) + '\n'); }
}
let _aeb_now = 1797090000000;
let _aeb_hour = 4;
let _aeb_sessions = [];
let _aeb_traffic = { available: true, trafficUtilization: 0.05, ppsPressure: 0.1, dropErrorPressure: 0 };
epoch_ms = function() { return _aeb_now; };
monotonic_ms = function() { return _aeb_now; };
benchmark_list = function() { return _aeb_sessions; };
benchmark_path = function(id) { return id; };
in_maintenance_window = function() { return _aeb_hour >= 3 && _aeb_hour < 5; };
let _aeb_temp_auth = false;
explicit_temporary_experiment_active = function() { return _aeb_temp_auth === true; };
telemetry_snapshot = function() { return { intervalSeconds: 45, trafficUtilization: _aeb_traffic.trafficUtilization,
	ppsPressure: _aeb_traffic.ppsPressure, dropErrorPressure: _aeb_traffic.dropErrorPressure,
	pathFeatures: { 'path:lan-to-wan': _aeb_traffic } }; };
function aeb_row(created, state, source, reward, path_id) {
	return { sessionId: sprintf('bench-aeb-runtime-%d', created), createdEpochMs: created, createdMonotonicMs: created,
		updatedEpochMs: created, updatedMonotonicMs: created, state: state, executionSource: source,
		evaluationPath: path_id ?? 'path:local-endpoint',
		result: reward == null ? null : { validated: true, reward: reward } };
}
_aeb_sessions = [];
let _aeb_ok = autonomy_experiment_budget_status('path:local-endpoint');
aeb_check(_aeb_ok.ok === true, 'inside window with low traffic permits one autonomous experiment', _aeb_ok);
_aeb_hour = 12;
let _aeb_window = autonomy_experiment_budget_status('path:local-endpoint');
aeb_check(!_aeb_window.ok && _aeb_window.reason == 'autonomy-experiment-outside-maintenance-window',
	'outside maintenance window defers without starting', _aeb_window);
_aeb_temp_auth = true;
let _aeb_temp_window = autonomy_experiment_budget_status('path:local-endpoint');
aeb_check(_aeb_temp_window.ok === true,
	'explicit Smart Approval temporary grant starts outside the maintenance window', _aeb_temp_window);
_aeb_traffic = { available: true, trafficUtilization: 0.9, ppsPressure: 0.2, dropErrorPressure: 0 };
let _aeb_temp_busy = autonomy_experiment_budget_status('path:local-endpoint');
aeb_check(!_aeb_temp_busy.ok && _aeb_temp_busy.reason == 'autonomy-experiment-path-busy',
	'explicit Smart Approval temporary grant still enforces the live traffic gate', _aeb_temp_busy);
_aeb_temp_auth = false;
_aeb_hour = 4;
_aeb_traffic = { available: true, trafficUtilization: 0.05, ppsPressure: 0.1, dropErrorPressure: 0 };
_aeb_traffic = { available: true, trafficUtilization: 0.9, ppsPressure: 0.2, dropErrorPressure: 0 };
let _aeb_busy = autonomy_experiment_budget_status('path:local-endpoint');
aeb_check(!_aeb_busy.ok && _aeb_busy.reason == 'autonomy-experiment-path-busy',
	'busy path defers autonomous experiment', _aeb_busy);
_aeb_traffic = { available: true, trafficUtilization: null, ppsPressure: null, dropErrorPressure: null };
let _aeb_unknown = autonomy_experiment_budget_status('path:local-endpoint');
aeb_check(!_aeb_unknown.ok && _aeb_unknown.reason == 'autonomy-experiment-traffic-measurement-unavailable',
	'missing traffic measurements fail closed', _aeb_unknown);
_aeb_traffic = { available: true, trafficUtilization: 0.05, ppsPressure: 0.1, dropErrorPressure: 0 };
_aeb_sessions = [];
for (let i = 0; i < 12; i++) push(_aeb_sessions, aeb_row(_aeb_now - i * 1000, 'failed', 'autonomy', null));
let _aeb_daily = autonomy_experiment_budget_status('path:local-endpoint');
aeb_check(!_aeb_daily.ok && _aeb_daily.reason == 'autonomy-experiment-daily-budget-exhausted',
	'twelve autonomous attempts exhaust the daily budget before launch', _aeb_daily);
_aeb_sessions = [];
for (let i = 0; i < 3; i++) push(_aeb_sessions, aeb_row(_aeb_now - i * 1000, 'failed', 'autonomy', null));
let _aeb_cooldown = autonomy_experiment_budget_status('path:local-endpoint');
aeb_check(!_aeb_cooldown.ok && _aeb_cooldown.reason == 'autonomy-experiment-failure-cooldown' &&
	_aeb_cooldown.retryAfterSeconds > 0, 'three consecutive failures enter bounded cooldown', _aeb_cooldown);
_aeb_sessions = [ aeb_row(_aeb_now - 1000, 'failed', 'manual', null) ];
let _aeb_manual = autonomy_experiment_budget_status('path:local-endpoint');
aeb_check(_aeb_manual.ok === true, 'manual sessions do not consume autonomous budget', _aeb_manual);
_aeb_sessions = [];
for (let i = 0; i < 3; i++) push(_aeb_sessions, aeb_row(_aeb_now - (3-i)*1000, 'failed', 'autonomy', null));
push(_aeb_sessions, aeb_row(_aeb_now - 500, 'completed', 'autonomy', 0.20));
let _aeb_success_newest = autonomy_experiment_budget_status('path:local-endpoint');
aeb_check(_aeb_success_newest.ok === true, 'a newer validated success breaks the failure streak despite opaque list order', _aeb_success_newest);
_aeb_sessions = [ aeb_row(_aeb_now - 1000, 'failed', 'autonomy', null),
	aeb_row(_aeb_now - 3000, 'failed', 'autonomy', null), aeb_row(_aeb_now - 2000, 'failed', 'autonomy', null) ];
let _aeb_unordered = autonomy_experiment_budget_status('path:local-endpoint');
aeb_check(!_aeb_unordered.ok && _aeb_unordered.reason == 'autonomy-experiment-failure-cooldown',
	'created timestamps, not list order, determine the consecutive failure streak', _aeb_unordered);
let _aeb_state = autonomy_budget_wait_state({ reason: 'autonomy-experiment-outside-maintenance-window' });
aeb_check(_aeb_state == 'waiting_low_traffic', 'maintenance deferral maps to a distinct user-visible wait state', _aeb_state);
_aeb_sessions = [];
for (let i = 0; i < 2; i++) push(_aeb_sessions, aeb_row(_aeb_now - i * 1000, 'failed', 'autonomy', null, 'path:lan-to-wan'));
let _aeb_path = autonomy_experiment_budget_status('path:local-endpoint');
aeb_check(_aeb_path.ok === true && _aeb_path.pathAttempts == 0, 'other path history does not consume path-local daily budget', _aeb_path);
_aeb_sessions = [];
for (let i = 0; i < 6; i++) push(_aeb_sessions, aeb_row(_aeb_now - i * 1000, 'failed', 'autonomy', null, 'path:local-endpoint'));
for (let i = 0; i < 2; i++) push(_aeb_sessions, aeb_row(_aeb_now - (10+i) * 1000, 'failed', 'autonomy', null, 'path:lan-to-wan'));
let _aeb_path_exhausted = autonomy_experiment_budget_status('path:local-endpoint');
aeb_check(!_aeb_path_exhausted.ok && _aeb_path_exhausted.reason == 'autonomy-experiment-path-daily-budget-exhausted' &&
	_aeb_path_exhausted.attempts == 6, 'six same-path attempts exhaust only that path budget before launch', _aeb_path_exhausted);
let _aeb_list_loads=0, _aeb_list_previous=benchmark_list;
benchmark_list = function() { _aeb_list_loads++; return _aeb_sessions; };
let _aeb_shared_history=autonomy_experiment_budget_snapshot();
let _aeb_shared_local=autonomy_experiment_budget_status('path:local-endpoint',null,_aeb_shared_history);
let _aeb_shared_wan=autonomy_experiment_budget_status('path:lan-to-wan',null,_aeb_shared_history);
aeb_check(_aeb_list_loads == 1 && _aeb_shared_history.attempts == 8 &&
	_aeb_shared_history.pathAttempts['path:local-endpoint'] == 6 &&
	_aeb_shared_history.pathAttempts['path:lan-to-wan'] == 2 &&
	_aeb_shared_local.attempts == 6 && _aeb_shared_wan.attempts == 8 &&
	_aeb_shared_local.reason == 'autonomy-experiment-path-daily-budget-exhausted',
	'multiple path checks share one normalized journal snapshot without mixing path counts',
	{ loads: _aeb_list_loads, history: _aeb_shared_history, local: _aeb_shared_local, wan: _aeb_shared_wan });
benchmark_list=_aeb_list_previous;
print('AUTONOMY_EXPERIMENT_BUDGET_RUNTIME ' + (_aeb_failures ? 'FAIL' : 'PASS') + ' failures=' + _aeb_failures + '\n');
if (_aeb_failures) exit(1);
