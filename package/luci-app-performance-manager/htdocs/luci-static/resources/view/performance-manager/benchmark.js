'use strict';
'require view';
'require ui';
'require performance-manager.api as pm';
'require performance-manager.ui as pu';
'require performance-manager.labels as labels';

function parseEvidence(text) {
	try { return JSON.parse(text); }
	catch (e) { throw new Error(_('Unable to read evidence. Paste valid JSON and try again.')); }
}

function stageRow(stage, active) {
	return E('li', { 'class': 'pm-stage' }, [
		pu.badge(active ? _('Complete') : _('Pending'), active ? 'success' : 'neutral'),
		E('span', {}, [ stage ])
	]);
}

function benchmarkField(label, control, help) {
	var row = pu.field(label, control, help);
	row.classList.add('pm-benchmark-field');
	return row;
}

function sessionOrder(session) {
	return +((session && session.createdEpochMs) || (session && session.updatedEpochMs) ||
		(session && session.createdMonotonicMs) || 0);
}

return pu.expertModule(view, {
	handleSave: null,
	handleSaveApply: null,
	handleReset: null,

	load: function() {
		return Promise.all([
			pm.recommendations().catch(function(err) {
				console.error('performance-manager: benchmark recommendations failed', err);
				return { _loadError: err };
			}),
			pm.benchmarkStatus().catch(function(err) {
				console.error('performance-manager: benchmark status failed', err);
				return { _loadError: err };
			})
		]).then(function(results) {
			const rec = results[0] || {};
			rec._benchmarkSessions = (results[1] && results[1].sessions) || [];
			rec._benchmarkStatusError = results[1] && results[1]._loadError;
				rec._benchmarkStatusLoaded = !(results[1] && results[1]._loadError);
			return rec;
		});
	},
	render: function(rec) {
		if (rec && rec._loadError)
			return pu.expertPage(_('Performance test'), null, pu.note(_('Unable to load this page. Retry; if it keeps failing, check the service log.'), 'danger'));
		const benchmarkActions = (rec && rec.benchmarkActions) || [];
		const actions = benchmarkActions.filter(function(a) { return a.status !== 'blocked'; });
		const blockedActions = benchmarkActions.filter(function(a) { return a.status === 'blocked'; });
		const advisories = (rec && rec.learnedAdvisory) || [];
		const root = E('div');
		const action = E('select', { 'class': 'pm-benchmark-select', 'aria-label': _('Benchmark action') });
		function actionLabel(a) {
			return labels.actionName(a.id) + ' · ' + labels.evaluationSemantics(a.evaluationSemantics);
		}
		actions.forEach(function(a) { action.appendChild(E('option', { value: a.id }, [ actionLabel(a) ])); });
		const actionScope = E('span', { 'class': 'pm-selected-action', 'aria-hidden': 'true' });
		const pathSelect = E('select', { 'class': 'pm-benchmark-select', 'aria-label': _('Evaluation path') });
		function refreshPaths() {
			pathSelect.replaceChildren();
			const selected = actions.find(function(a){ return a.id === action.value; });
			actionScope.textContent = selected ? actionLabel(selected) : '';
			((selected && selected.evaluationPaths) || []).forEach(function(p){ pathSelect.appendChild(E('option', { value: p }, [ labels.path(p) ])); });
		}
		action.addEventListener('change', refreshPaths);
		refreshPaths();
		const measurement = E('select', { 'class': 'pm-benchmark-select', 'aria-label': _('Measurement class') }, [
			E('option', { value: 'controlled_ab' }, [ _('Controlled A/B') ]),
			E('option', { value: 'passive_before_after' }, [ _('Passive before/after') ]),
			E('option', { value: 'health_only' }, [ _('Health only') ])
		]);
		if (!actions.length)
			measurement.value = 'health_only';
		const start = E('button', { 'class': 'btn cbi-button cbi-button-action', type: 'button' }, [ _('Start test') ]);
		const refresh = E('button', { 'class': 'btn cbi-button', type: 'button', 'data-pm-readonly-allow': 'true' }, [ _('Refresh test status') ]);
		const output = E('div');
		const sessions = (rec && rec._benchmarkSessions) || [];
		const sessionIsActive = function(s) {
			return !!s && [ 'awaiting_control', 'candidate_applied', 'stopping', 'restoring', 'rollback_pending', 'intervention_required' ].indexOf(s.state) >= 0;
		};
		let statusLoaded = !!(rec && rec._benchmarkStatusLoaded !== false && !rec._benchmarkStatusError);
		let pendingStop = false;
		let activeSession = sessions.find(sessionIsActive);
		const latestSession = activeSession || sessions.slice().sort(function(a, b) {
			return sessionOrder(b) - sessionOrder(a);
		})[0];

		function updateStartAvailability() {
			const requiresCandidate = measurement.value === 'controlled_ab';
			start.disabled = !statusLoaded || pendingStop || !!activeSession || (requiresCandidate && !actions.length);
			action.disabled = !actions.length;
			/* Status refreshes recompute disabled state after page-level read-only
			 * locking. Reapply the server-view permission contract every time. */
			pu.applyReadOnly(root);
		}

		function pollPendingStop(sessionId, attempts) {
			attempts = attempts || 0;
			if (attempts >= 20) {
				output.appendChild(pu.note(_('The test worker has not confirmed restoration yet. Starting another test remains disabled; refresh status to check again.'), 'warning'));
				return;
			}
			window.setTimeout(function() {
				pm.benchmarkStatus(sessionId).then(function(result) {
					const stopped = result && result.session;
					if (stopped && !sessionIsActive(stopped)) {
						pendingStop = false;
						statusLoaded = true;
						renderSession({ ok: true, session: stopped });
						return;
					}
					pollPendingStop(sessionId, attempts + 1);
				}).catch(function(error) {
					output.appendChild(pu.note(_('The test is still stopping, but its status could not be read: %s').format(labels.errorSummary(error)), 'warning'));
				});
			}, 1000);
		}

		function renderSession(res) {
			output.replaceChildren();
			if (rec && rec._benchmarkStatusError)
				output.appendChild(pu.note(_('Unable to refresh saved test status. The start and stop actions still use Core state.'), 'warning'));
			if (res && !res.session && Array.isArray(res.sessions)) {
				const active = res.sessions.find(sessionIsActive);
				const latest = active || res.sessions.slice().sort(function(a, b) {
					return sessionOrder(b) - sessionOrder(a);
				})[0];
				if (!latest) {
					activeSession = null;
					pendingStop = false;
					statusLoaded = true;
					updateStartAvailability();
					output.appendChild(pu.note(_('No saved test session is available.'), 'info'));
					return;
				}
				activeSession = active || null;
				statusLoaded = true;
				updateStartAvailability();
				res = { ok: true, session: latest };
			}
			if (!res || !res.ok) { output.appendChild(pu.inset(_('Test blocked'), E('div', {}, [ E('p', {}, [ labels.errorSummary(res) ]), pu.jsonBox(res || {}, _('Details')) ]), 'warning')); return; }
			/* List rows omit raw evidence to keep polling bounded.  Fetch the
			 * selected session before rendering phase details or promotion. */
			if (res.session && !res.session.controlEvidence && !res.session.candidateEvidence &&
			    (res.session.controlEvidenceAvailable || res.session.candidateEvidenceAvailable)) {
				pm.benchmarkStatus(res.session.sessionId).then(function(detail) {
					if (detail && detail.found && detail.session) renderSession({ ok: true, session: detail.session });
					else renderSessionDetail(res);
				}).catch(function(error) {
					console.error('performance-manager: benchmark session detail failed', error);
					renderSessionDetail(res);
				});
				return;
			}
			renderSessionDetail(res);
		}

		function renderSessionDetail(res) {
			const s = (res && res.session) || {};
			if (res && res.pending === true && res.sessionId) {
				pendingStop = true;
				statusLoaded = true;
				activeSession = activeSession || { sessionId: res.sessionId, state: res.state || 'stopping' };
				updateStartAvailability();
				output.replaceChildren(pu.note(_('The local test worker is stopping. Waiting for restoration to be verified before another test can start.'), 'warning'));
				pollPendingStop(res.sessionId, 0);
				return;
			}
			if (res && res.session) statusLoaded = true;
			/* A pending stop must keep the start lock and "restoring" notice
			 * even when a stale/terminal-looking list row arrives before the
			 * authoritative single-session read. */
			if (pendingStop && res && res.session) {
				activeSession = res.session;
				statusLoaded = true;
				updateStartAvailability();
				output.replaceChildren(pu.note(_('The local test worker is stopping. Waiting for restoration to be verified before another test can start.'), 'warning'));
				return;
			}
			if (res && res.session && res.session.endpointStopRequested === true && sessionIsActive(res.session)) {
				pendingStop = true;
				activeSession = res.session;
				updateStartAvailability();
				output.replaceChildren(pu.note(_('The local test worker is stopping. Waiting for restoration to be verified before another test can start.'), 'warning'));
				pollPendingStop(res.session.sessionId, 0);
				return;
			}
			activeSession = sessionIsActive(s) ? s : null;
			updateStartAvailability();
			let stageItems;
			if (s.measurementClass === 'controlled_ab') {
				stageItems = [
					stageRow(_('Environment'), true), stageRow(_('Path'), true), stageRow(_('Compatibility'), true), stageRow(_('Locks / Failsafe'), s.state !== 'awaiting_control'),
					stageRow(_('Baseline'), !!s.controlEvidence), stageRow(_('Candidate'), s.state === 'candidate_applied' || s.state === 'completed'),
					stageRow(_('Rollback protection'), s.state === 'candidate_applied' || (s.state === 'completed' && s.result?.rolledBack === true)),
					stageRow(_('Result'), s.state === 'completed')
				];
			}
			else if (s.measurementClass === 'passive_before_after') {
				stageItems = [
					stageRow(_('Environment'), true), stageRow(_('Path'), true), stageRow(_('Compatibility'), true), stageRow(_('Locks / Failsafe'), true),
					stageRow(_('Passive observation'), !!s.before && !!s.after), stageRow(_('Result'), s.state === 'completed')
				];
			}
			else {
				stageItems = [
					stageRow(_('Environment'), true), stageRow(_('Path'), true), stageRow(_('Compatibility'), true), stageRow(_('Locks / Failsafe'), true),
					stageRow(_('Health snapshot'), !!s.after), stageRow(_('Result'), s.state === 'completed')
				];
			}
			const stages = E('ol', { 'class': 'pm-stage-list' }, stageItems);
			output.appendChild(stages);
			const terminalStates = [ 'stopped', 'failed', 'cancelled', 'canceled', 'expired', 'invalidated', 'intervention_required' ];
			if (terminalStates.indexOf(s.state) >= 0 || (s.result && s.state !== 'completed' && s.state !== 'awaiting_control' && s.state !== 'candidate_applied')) {
				const intervention = s.state === 'intervention_required' || s.result?.rollback === 'failed';
				const reason = s.result?.error || s.error || s.reason || s.state;
				const details = [
					E('p', {}, [ _('Session: %s').format(s.sessionId || '-') ]),
					E('p', {}, [ _('State: %s').format(s.state || _('unknown')) ]),
					E('p', {}, [ _('Restoration: %s').format(s.result?.rollback || _('not reported')) ])
				];
				if (s.transactionId)
					details.push(E('p', {}, [ _('Transaction: %s').format(s.transactionId) ]));
				output.appendChild(pu.inset(intervention
					? _('Test stopped and restoration needs attention')
					: _('Test stopped before a validated result'), E('div', {}, [
						pu.note(labels.errorSummary({ error: reason }), intervention ? 'danger' : 'warning'),
						...details
					]), intervention ? 'danger' : 'warning'));
			}
			if (s.measurementClass === 'controlled_ab' && s.state === 'completed' && s.result) {
				const validated = s.result.validated === true && s.result.rolledBack === true && s.result.health?.pass === true;
				output.appendChild(pu.note(validated
					? _('Test complete. The candidate was rolled back and health checks passed.')
					: _('Test complete, but the result was not validated. Review the details below.'), validated ? 'success' : 'warning'));
				if (validated) {
					const prepare = E('button', { 'class': 'btn cbi-button cbi-button-action', type: 'button' }, [ _('Prepare verified plan') ]);
					prepare.addEventListener('click', function() {
						const restore = pu.setBusy(prepare, _('Preparing...'));
						pm.verifiedPlanCreate(s.sessionId).then(function(result) {
							if (!result || result.ok !== true) {
								const failureDetails = [ pu.note(labels.errorSummary(result), 'warning') ];
								if (result) failureDetails.push(pu.jsonBox(result, _('Promotion checks')));
								output.appendChild(pu.inset(_('No plan was created'), E('div', {}, failureDetails), 'warning'));
								return;
							}
							output.appendChild(pu.inset(_('Plan ready for review'), E('div', {}, [
								pu.note(_('The evidence passed promotion checks. Review and approve the plan on the Smart optimization page.'), 'success'),
								pu.jsonBox(result.plan, _('Verified plan'))
							]), 'success'));
						}).catch(function(error) {
							output.appendChild(pu.note(_('Unable to prepare a verified plan: %s').format(labels.errorSummary(error)), 'danger'));
						}).finally(restore);
					});
					output.appendChild(E('div', { 'class': 'pm-benchmark-plan-action' }, [ prepare ]));
				}
			}
			else if (s.measurementClass === 'health_only' && s.result)
				output.appendChild(pu.note(_('Health snapshot captured. This is not a performance result.'), 'info'));
			else if (s.measurementClass === 'passive_before_after' && s.result)
				output.appendChild(pu.note(_('Passive observation captured. No settings were changed.'), 'info'));
			if (s.state === 'awaiting_control' || s.state === 'candidate_applied') {
				const phase = s.state === 'awaiting_control' ? 'control' : 'candidate';
				const meta = (s.companion && s.companion.metadata) || {};
				const command = 'python3 pm_companion_agent.py client --host <WAN_SERVER> --role ' + ((s.companion && s.companion.requiredRole) || 'lan-client') +
					' --session-id ' + s.sessionId + ' --phase ' + phase + ' --action-id ' + s.actionId + ' --path-id ' + s.evaluationPath +
					' --topology-generation ' + meta.topologyGeneration + ' --route-identity ' + meta.routeIdentity + ' --capability-hash ' + meta.capabilityHash;
				const evidenceBox = E('textarea', { class: 'cbi-input-textarea', rows: 9, placeholder: _('Paste the JSON evidence produced by the companion test tool') });
				const submitEvidence = E('button', { class: 'btn cbi-button cbi-button-positive', type: 'button' }, [ phase === 'control' ? _('Validate baseline and apply candidate') : _('Validate candidate and restore original state') ]);
				const advanced = E('details', { 'class': 'pm-disclosure' }, [
					E('summary', {}, [ _('Advanced: submit evidence manually') ]),
					E('p', {}, [ _('Run the companion test tool on a client or the router to create test evidence. Use this only for manual performance-test validation.') ]),
					E('p', { 'class': 'cbi-value-description' }, [ _('Required role: %s').format(labels.clientRole((s.companion && s.companion.requiredRole) || 'lan-client')) ]),
					E('p', { 'class': 'cbi-value-description' }, [ _('Replace <WAN_SERVER> with the router WAN address before running the command.') ]),
					E('div', { 'class': 'pm-tech-panel pm-code-panel' }, [
						E('pre', { 'class': 'pm-tech-pre' }, [ command ]),
						pu.copyButton(command, _('Copy'), 'pm-tech-copy')
					])
				]);
				submitEvidence.addEventListener('click', function() {
					let evidence;
					try { evidence = parseEvidence(evidenceBox.value); } catch (e) { ui.addNotification(null, E('p', {}, [ e.message ])); return; }
					const restore = pu.setBusy(submitEvidence, _('Working...'));
					pm.benchmarkStart(s.actionId, s.evaluationPath, 'controlled_ab', phase, s.sessionId, evidence)
						.then(renderSession)
						.catch(function(error) { ui.addNotification(null, E('p', {}, [ _('Unable to submit evidence: %s. Check the evidence and try again.').format(labels.errorSummary(error)) ]), 'error'); })
						.finally(restore);
				});
				output.appendChild(pu.inset(phase === 'control' ? _('Baseline evidence') : _('Candidate evidence'), E('div', {}, [
					E('p', {}, [ phase === 'control' ? _('Run the companion test tool, then paste its JSON result.') : _('The candidate is active temporarily with automatic rollback protection. Run the same endpoint test now; the system restores the original setting before checking the result.') ]),
					evidenceBox, E('div', {}, [ submitEvidence ]), advanced
				])));
				const stop = E('button', { class: 'btn cbi-button cbi-button-negative', type: 'button' }, [ _('Stop test and restore settings') ]);
				stop.addEventListener('click', function() {
					const restore = pu.setBusy(stop, _('Stopping...'));
					pm.benchmarkStop(s.sessionId).then(function(result) {
						if (!result || result.ok !== true) {
							renderSession(result);
							return;
						}
						renderSession(result);
					}).catch(function(error) {
						output.appendChild(pu.note(_('Unable to stop test: %s').format(labels.errorSummary(error)), 'danger'));
					}).finally(restore);
				});
				output.appendChild(E('div', { class: 'pm-benchmark-stop' }, [ stop ]));
			}
			output.appendChild(pu.jsonBox(s, _('Benchmark session JSON')));
		}

		refresh.addEventListener('click', function() {
			const restore = pu.setBusy(refresh, _('Refreshing...'));
			pm.benchmarkStatus().then(function(result) {
				statusLoaded = true;
				pendingStop = false;
				renderSession(result);
			}).catch(function(error) {
				statusLoaded = false;
				updateStartAvailability();
				output.appendChild(pu.note(_('Unable to refresh saved test status: %s. Starting another test remains disabled until status is available.').format(labels.errorSummary(error)), 'danger'));
			}).finally(restore);
		});

		start.addEventListener('click', function() {
			const restore = pu.setBusy(start, _('Starting...'));
			const selected = actions.find(function(a){ return a.id === action.value; });
			const path = pathSelect.value || (selected && selected.evaluationPaths && selected.evaluationPaths[0]) || 'path:lan-to-wan';
			const selectedAdvisory = advisories.find(function(a) { return a.kind === 'benchmark' && a.actionId === action.value; });
			/* Optional arguments must be `undefined`, never `null`: rpc.declare
			 * forwards every declared key, and ubus rejects a null payload for a
			 * typed signature with UBUS_STATUS_INVALID_ARGUMENT. */
			pm.benchmarkStart(measurement.value === 'controlled_ab' ? action.value : 'observe', path, measurement.value, 'begin', undefined, undefined,
				selectedAdvisory && measurement.value === 'controlled_ab' ? 'benchmark-rill' : 'manual',
				selectedAdvisory && measurement.value === 'controlled_ab' ? selectedAdvisory.decisionId : undefined)
				.then(renderSession)
				.catch(function(error) { output.replaceChildren(pu.inset(_('Unable to start test'), pu.note(_('Check the selected action and path, then try again: %s').format(labels.errorSummary(error)), 'warning'))); })
				.finally(restore);
		});

		measurement.addEventListener('change', updateStartAvailability);
		updateStartAvailability();
		const controls = pu.toolbar([
			benchmarkField(_('Benchmark action'), action, actions.length ? actionScope : null),
			benchmarkField(_('Evaluation path'), pathSelect),
			benchmarkField(_('Measurement class'), measurement),
			pu.toolbar([ start, refresh ])
		]);
		controls.classList.add('pm-benchmark-toolbar');
		root.appendChild(controls);
		if (!actions.length) root.appendChild(pu.note(_('No active benchmark candidate is available. Health snapshots and passive observation remain available.'), 'warning'));
		root.appendChild(output);
		if (rec && rec._benchmarkStatusError)
			root.appendChild(pu.note(_('Saved test sessions could not be loaded. Use Refresh test status to retry.'), 'warning'));
		else if (latestSession)
			renderSession({ ok: true, session: latestSession });
		else
			renderSession({ sessions: [] });
		if (rec && rec._benchmarkStatusError) {
			statusLoaded = false;
			updateStartAvailability();
			output.appendChild(pu.note(_('Saved test sessions could not be loaded. Starting another test is disabled until status is available.'), 'danger'));
		}
		const content = [ pu.card(_('Test setup and progress'), root) ];
		if (blockedActions.length)
			content.push(pu.jsonBox(blockedActions, _('Unavailable benchmark providers and reasons')));
		return pu.expertPage(_('Performance test'), _('Run one test at a time. Controlled A/B tests check system health and restore the original settings.'), content);
	}
});
