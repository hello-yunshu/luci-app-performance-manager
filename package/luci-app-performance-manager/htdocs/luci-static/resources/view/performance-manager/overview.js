'use strict';
'require view';
'require ui';
'require performance-manager.api as pm';
'require performance-manager.ui as pu';
'require performance-manager.labels as labels';

return view.extend({
	handleSave: null,
	handleSaveApply: null,
	handleReset: null,

	load: function() {
		return Promise.all([ pm.status(), pm.topology(), pm.transactions(), pm.autonomyTask(), pm.verifiedPlanStatus() ].map(function(p) {
			return p.catch(function(err) {
				console.error('performance-manager: overview data load failed', err);
				return { _loadError: err };
			});
		}));
	},
	render: function(data) {
		const reloadButton = function() {
			const retry = E('button', { 'class': 'btn cbi-button', 'type': 'button', 'data-pm-readonly-allow': 'true' }, [ _('Retry') ]);
			retry.addEventListener('click', function() { window.location.reload(); });
			return retry;
		};
		const s = data[0] && !data[0]._loadError ? data[0] : {},
			t = data[1] && !data[1]._loadError ? data[1] : {};
		const txs = (data[2] && data[2].transactions) || [];
		const taskResult = data[3] || {};
		const task = taskResult.task || null;
		const planResult = data[4] || {};
		const profile = s.profile || {}, rill = s.rill || {}, guard = s.healthGuard || {};
		/* degraded means "healthy but a recommended package is missing"; an
		 * unhealthy profile is a different state and must not be labelled
		 * degraded. */
		const recentTx = txs[0] || {};
		const overview = [];
		if (data[0] && data[0]._loadError)
			overview.push(pu.card(_('Service status'), E('div', { 'role': 'alert', 'aria-live': 'assertive' }, [
				pu.note(_('Service status is unavailable. Other panels remain available; retry to refresh the status.'), 'warning'), reloadButton()
			])));
		if (data[1] && data[1]._loadError)
			overview.push(pu.card(_('Network path'), E('div', { 'role': 'status', 'aria-live': 'polite' }, [
				pu.note(_('Network path details are unavailable. Retry to load them.'), 'warning'), reloadButton()
			])));
		if (data[2] && data[2]._loadError)
			overview.push(pu.card(_('Recent activity'), E('div', { 'role': 'status', 'aria-live': 'polite' }, [
				pu.note(_('Recent transactions are unavailable. Retry to load them.'), 'warning'), reloadButton()
			])));
		const statusBanner = E('div', {
			'class': 'cbi-section alert-message pm-status-banner ' + (s.running ? 'success' : 'warning'),
			'role': 'status'
		}, [
			E('strong', {}, s.running ? _('Performance Manager is running') : _('Performance Manager is stopped'))
		]);
		if (!(data[0] && data[0]._loadError)) overview.push(statusBanner);

		const authorization = s.authorization || { revision: 0, mode: 'smart_approval', status: 'not-granted', scopes: [], targetRefs: [] };
		const authStatus = authorization.status || 'not-granted';
		const authStatusLabel = authStatus == 'active' ? _('Authorization is active') :
			authStatus == 'paused' ? _('Authorization is paused') :
			authStatus == 'revoked' ? _('Authorization is revoked') :
			authStatus == 'expired' ? _('Authorization has expired') : _('Not authorized');
		const authStatusTone = authStatus == 'active' ? 'success' : authStatus == 'paused' ? 'warning' : 'info';
		const taskBlockerLabels = {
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
			'autonomy-experiment-cooldown-time-unavailable': _('The failure cooldown cannot be timed safely because persistent completion time is unavailable.'),
			'autonomy-experiment-outside-maintenance-window': _('New autonomous experiments wait for the configured maintenance window.'),
			'autonomy-experiment-path-busy': _('The measured path is above the configured traffic, packet or drop limit.'),
			'autonomy-experiment-traffic-unavailable': _('A first real traffic sample is needed before an autonomous experiment can start.'),
			'autonomy-experiment-traffic-measurement-unavailable': _('Current traffic utilization, packet pressure or drop measurements are unavailable.'),
			'multiple-lan-client-pairs-require-revocation': _('More than one LAN client pairing is active. Revoke obsolete pairings below so exactly one current LAN client and one WAN server remain.'),
			'multiple-wan-server-pairs-require-revocation': _('More than one WAN server pairing is active. Revoke obsolete pairings below so exactly one current LAN client and one WAN server remain.')
		};
		const taskHost = E('div', { 'class': 'pm-task-host' });
		let taskCard = null;
		let latestTask = task;
		let taskRequestPending = false;
		function renderTaskCard(current, loadError) {
			const currentStatus = loadError ? _('Task status unavailable') : current ? ({
				queued: _('Queued'), analyzing: _('Analyzing'), waiting_permission: _('Waiting for permission'),
				preparing_environment: _('Preparing recommended tools'),
				waiting_endpoint: _('Waiting for a test endpoint'), waiting_budget: _('Waiting for experiment budget or failure cooldown'),
				waiting_low_traffic: _('Waiting for the maintenance window or low traffic'), waiting_telemetry: _('Waiting for path traffic measurements'),
				stopping: _('Stopping and restoring'), blocked: _('Blocked'), paused: _('Paused'),
				cancelled: _('Cancelled'), completed: _('Completed'), no_op: _('No change needed'),
				intervention_required: _('Intervention required')
			}[current.status] || _('Unknown')) : _('Starting first system check');
			const reason = loadError ? _('Task details are unavailable. Retry to read the current task.') : current && current.blockers && current.blockers.length
				? current.blockers.filter(function(blocker, index, rows) {
					return rows.findIndex(function(other) { return other.code == blocker.code && other.reason == blocker.reason; }) == index;
				}).map(function(blocker) {
					const label = taskBlockerLabels[blocker.code] || _('An additional task requirement is not met.');
					return blocker.pathId ? label + ' (' + labels.path(blocker.pathId) + ')' : label;
				}).join(' ')
				: current && current.status == 'waiting_endpoint' ? _('No trusted test endpoint is available. Install the optional local loopback measurement package and iperf3 tools, or pair a trusted LAN endpoint.')
				: current && current.status == 'no_op' ? _('No supported candidate currently needs testing.')
				: _('The Core is checking the system in the background.');
			const card = E('div', { 'class': 'cbi-section pm-autonomy-task', 'aria-live': 'polite' }, [
				E('h3', { 'class': 'pm-task-heading' }, [
					_('Background optimization task'),
					pu.badge(currentStatus, current && current.status == 'blocked' ? 'warning' : 'info')
				]),
				E('p', {}, [ reason || _('The Core checks the system in the background. This page can be closed.') ])
			]);
			if (loadError) card.appendChild(pu.note(_('Task status is temporarily unavailable.'), 'warning'));
			if (current) {
				const taskActions = [];
				if (current.status != 'stopping') {
					if (current.status == 'paused') taskActions.push([ 'resume', _('Resume') ]);
					else if ([ 'completed', 'no_op', 'cancelled' ].indexOf(current.status) < 0) taskActions.push([ 'pause', _('Pause') ]);
					if ([ 'blocked', 'waiting_permission', 'preparing_environment', 'waiting_endpoint', 'waiting_budget', 'waiting_low_traffic', 'waiting_telemetry', 'no_op', 'completed', 'cancelled' ].indexOf(current.status) >= 0)
						taskActions.push([ 'retry', _('Recheck') ]);
					if ([ 'completed', 'no_op', 'cancelled' ].indexOf(current.status) < 0) taskActions.push([ 'cancel', _('Cancel task') ]);
				}
				const controls = E('div', { 'class': 'pm-task-controls' });
				taskActions.forEach(function(action) {
					const button = E('button', { 'class': 'btn cbi-button', 'type': 'button', 'data-pm-task-action': action[0] }, [ action[1] ]);
					button.addEventListener('click', function() {
						button.disabled = true;
						const requestId = 'luci-autonomy-' + Date.now() + '-' + Math.random().toString(16).slice(2, 10);
						pm.autonomyControl(action[0], current.taskId, current.revision, requestId).then(function(result) {
							if (!result || result.ok !== true) throw new Error(result && result.error || _('Task update failed.'));
							if (result.task) replaceTask(result.task);
							else window.location.reload();
						}).catch(function(error) {
							ui.addNotification(null, E('p', {}, [ _('Unable to update task: %s').format(labels.errorSummary(error)) ]), 'error');
							button.disabled = false;
							pu.applyReadOnly(button.parentNode || button);
						});
					});
					controls.appendChild(button);
				});
				if (taskActions.length) card.appendChild(controls);
			}
			if (!(data[0] && data[0]._loadError)) {
				card.appendChild(E('div', { 'class': 'pm-access-link' }, [
					pu.badge(authStatusLabel, authStatusTone),
					E('a', { 'href': 'access' }, [
						_('Authorization and endpoints'), E('span', { 'aria-hidden': 'true' }, [ ' →' ])
					])
				]));
			}
			return card;
		}
		function replaceTask(current) {
			latestTask = current;
			const replacement = renderTaskCard(current, false);
			/* Polling can fire after this view has constructed its node tree but
			 * before LuCI mounts it.  Replacing an unparented card would update
			 * only a detached subtree and then append the stale initial card.
			 * Keep the newest card here so the final append below uses it; once
			 * mounted, replace the visible card in place. */
			if (taskCard && taskCard.parentNode) taskCard.replaceWith(replacement);
			else taskHost.replaceChildren(replacement);
			taskCard = replacement;
		}
		taskCard = renderTaskCard(task, !task || !!taskResult._loadError);
		if (typeof window !== 'undefined' && window.setInterval) {
			window.setInterval(function() {
				if (document.hidden || taskRequestPending) return;
				taskRequestPending = true;
				pm.autonomyTask().then(function(result) {
					const next = result && result.task;
					const nextAuth = result && result.authorization;
					if (nextAuth && authorization.revision != null && nextAuth.revision !== authorization.revision) {
						window.location.reload();
						return;
					}
					if (next && (!latestTask || next.revision !== latestTask.revision || next.status !== latestTask.status))
						replaceTask(next);
				}).catch(function() {
					/* Keep the last authoritative state and its timestamp-free
					 * unknown indication; a transient poll failure must not
					 * blank the whole overview or fabricate a new task. */
				}).finally(function() { taskRequestPending = false; });
			}, 8000);
		}
		const actionablePlans = ((planResult && planResult.plans) || []).filter(function(plan) {
			return [ 'awaiting_approval', 'approved', 'applied', 'restoring', 'failed', 'expired', 'invalidated' ].indexOf(plan.status) >= 0;
		});
		for (const plan of actionablePlans) {
			overview.push(pu.verifiedPlanCard(plan, { onChange: function() { window.location.reload(); } }));
		}
		if (planResult && planResult._loadError)
			overview.push(pu.note(_('Verified plans are temporarily unavailable. Other status panels remain available.'), 'warning'));
		taskHost.appendChild(taskCard);
		overview.push(taskHost);

		function statCard(label, value, note, attention) {
			const children = [
				E('div', { 'class': 'pm-overview-stat-value' }, [ attention ? pu.badge(value, 'warning') : value ]),
				E('div', { 'class': 'pm-overview-stat-label' }, [ label ])
			];
			if (note)
				children.push(E('small', { 'class': 'pm-overview-stat-note' }, [ note ]));
			return E('div', { 'class': 'cbi-section pm-overview-stat-card' }, children);
		}

		let profileValue = profile.healthy
			? (profile.degraded ? _('Degraded') : _('Healthy'))
			: _('Incomplete');
		let profileNote = '';
		const missingRequiredPackages = profile.missingRequiredPackages || [];
		const missingRecommendedPackages = profile.missingRecommendedPackages || [];
		const missingConditionalPackages = profile.missingConditionalPackages || [];
		const missingCapabilities = profile.missingCapabilities || [];
		const missingCommands = profile.missingCommands || [];
		const recommendedPackages = profile.recommendedPackages || [];
		const expectedCommands = profile.expectedCommands || [];
		/* Missing recommended tools should explain a partial profile without
		 * making it look like required components or capabilities are broken. */
		const recommendedToolsMissing = !profile.healthy &&
			!missingRequiredPackages.length && !missingConditionalPackages.length &&
			!missingCapabilities.length && profile.targetMatched !== false &&
			(missingRecommendedPackages.length > 0 || missingCommands.length > 0);
		if (recommendedToolsMissing)
			profileValue = _('Recommended tools missing');
		if (!profile.healthy) {
			if (recommendedToolsMissing)
				profileNote = _('Some recommended testing and diagnostic tools are missing.');
			else if (missingRequiredPackages.length)
				profileNote = _('Required components are unavailable.');
			else if (missingCommands.length || missingRecommendedPackages.length)
				profileNote = _('Some recommended testing and diagnostic tools are missing.');
			else if (missingCapabilities.length || missingConditionalPackages.length)
				profileNote = _('Some profile capabilities are unavailable.');
			else
				profileNote = _('Review profile details for unavailable components.');
		}
		else if (profile.degraded) {
			profileNote = _('Some optional components are missing.');
		}
		const stats = E('div', { 'class': 'pm-overview-stats' }, [
			statCard(_('System profile'), profileValue, profileNote, !profile.healthy || profile.degraded),
			statCard(_('Health guard'), guard.pass ? _('Passed') : _('Blocked'), null, !guard.pass),
			statCard(_('Automation mode'), labels.automation(s.automation)),
			statCard(_('Rill runtime'), labels.runtimeStatusOverview(rill.status))
		]);

		function table(rows, className) {
			return E('table', { 'class': 'table ' + (className || '') }, rows.map(function(row) {
				return E('tr', { 'class': 'tr' }, [
					E('th', { 'class': 'th', 'scope': 'row' }, [ row[0] ]),
					E('td', { 'class': 'td' }, [ row[1] == null || row[1] === '' ? '—' : row[1] ])
				]);
			}));
		}

		// All four indicators come from status, independently of topology.
		if (!(data[0] && data[0]._loadError))
			overview.splice(overview.indexOf(statusBanner) + 1, 0, stats);

		const serviceInfo = E('div', { 'class': 'cbi-section' }, [
			table([
				[_('Goal'), labels.goal(s.goal)],
				[_('Profile'), labels.profile(profile.id)],
				[_('Failsafe'), pu.badge(s.failsafe ? _('Enabled') : _('Disabled'), s.failsafe ? 'success' : 'warning')]
			], 'pm-overview-info-table')
		]);
		if (!(data[0] && data[0]._loadError) && !(data[1] && data[1]._loadError)) overview.push(E('details', { 'class': 'pm-disclosure pm-overview-secondary' }, [
			E('summary', {}, [ _('System Information') ]),
			serviceInfo
		]));

		if (recommendedPackages.length || expectedCommands.length) {
			const dependencyRows = [];
			if (missingRecommendedPackages.length || missingCommands.length) {
				dependencyRows.push(pu.note(_('Some recommended testing and diagnostic tools are missing.'), 'warning'));
				function dependencyLine(label, value) {
					return E('p', {}, [ E('strong', {}, [ label + ':' ]), ' ', E('code', {}, [ value ]) ]);
				}
				if (missingRecommendedPackages.length)
					dependencyRows.push(dependencyLine(_('Missing recommended packages'), missingRecommendedPackages.join(' ')));
				if (missingCommands.length)
					dependencyRows.push(dependencyLine(_('Missing commands'), missingCommands.join(' ')));

				if (missingRecommendedPackages.length &&
					(profile.packageManager === 'apk' || profile.packageManager === 'opkg')) {
					dependencyRows.push(E('p', { 'class': 'cbi-value-description' }, [
						_('Review optional packages in System > Package manager; install only what your device needs.')
					]));
					dependencyRows.push(E('p', { 'class': 'cbi-value-description' }, [
						_('You may also authorize PM to prepare only the supported diagnostic tools.')
					]));
					const canPrepare = authStatus == 'active' && (authorization.scopes || []).indexOf('dependency_install') >= 0;
					const prepareButton = E('button', {
						'class': 'btn cbi-button cbi-button-action', 'type': 'button',
						'data-pm-dependency-prepare': '1', 'disabled': !canPrepare
					}, [ _('Prepare recommended tools') ]);
					prepareButton.addEventListener('click', function() {
						if (!canPrepare) return;
						const restore = pu.setBusy(prepareButton, _('Starting package preparation...'));
						const requestId = 'pmui-dep-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
						pm.dependencyPrepare([], requestId).then(function(result) {
							if (!result || result.ok !== true) throw new Error(result && result.error || _('Package preparation could not start.'));
							ui.addNotification(null, E('p', {}, [ result.accepted ? _('Package preparation started. Status will update after package-manager completion and read-back.') : _('Recommended tools are already present.') ]));
							window.setTimeout(function() { window.location.reload(); }, 1200);
						}).catch(function(error) {
							ui.addNotification(null, E('p', {}, [ _('Unable to prepare recommended tools: %s').format(labels.errorSummary(error)) ]), 'error');
						}).finally(restore);
					});
					dependencyRows.push(pu.toolbar([ prepareButton, E('a', {
						'class': 'btn cbi-button',
						'href': '/cgi-bin/luci/admin/system/package-manager'
					}, [ _('Open package manager') ]) ]));
					if (!canPrepare)
						dependencyRows.push(pu.note(_('Enable the dependency-install permission in an explicit authorization to use automatic preparation. It is off by default.'), 'info'));
				}
			}
			else {
				dependencyRows.push(pu.note(_('All recommended dependencies are available.'), 'success'));
			}

			overview.push(E('details', { 'class': 'pm-disclosure pm-overview-secondary' }, [
				E('summary', {}, [ _('Dependency Status') ]),
				E('div', { 'class': 'cbi-section pm-overview-dependency-status' }, dependencyRows)
			]));
		}

		const recentBody = [
			pu.kv([
				[_('Action'), labels.actionName(recentTx.actionId)],
				[_('State'), labels.state(recentTx.state)],
				[_('Target'), labels.target(recentTx.applyTarget)]
			])
		];
		if (txs.length)
			recentBody.push(pu.jsonBox(recentTx, _('Technical details')));

		const detailGrid = E('div', { 'class': 'pm-grid pm-overview-details' }, [
			pu.card(_('System health guard'), E('div', {}, [
				pu.badge(guard.pass ? _('Health guard passed') : _('Blocked by health guard'), guard.pass ? 'success' : 'warning'),
				pu.kv([
					[_('Reasons'), (guard.reasons || []).map(labels.guardReason).join('、') || _('None')]
				])
			])),

			pu.card(_('Recent transaction'), data[2] && data[2]._loadError ? pu.note(_('Recent transactions are unavailable.'), 'warning') : (txs.length ? E('div', {}, recentBody) : pu.note(_('No transactions are available yet.'), 'info'))),

			pu.card(_('Path'), E('div', {}, [
				pu.kv([
					[_('LAN → WAN'), labels.routeIdentity(t.paths && t.paths[0] && t.paths[0].routeIdentity)],
					[_('Workload'), ((t.paths && t.paths[0] && t.paths[0].workloadClass) || []).map(labels.workloadClass).join('、') || _('None')]
				]),
				t.paths && t.paths[0] ? pu.jsonBox({
					routeIdentity: t.paths[0].routeIdentity,
					routeProvider: t.paths[0].routeProvider,
					workloadClass: t.paths[0].workloadClass,
					targetRefs: t.paths[0].targetRefs
				}, _('Technical details')) : null
			].filter(function(node) { return node != null; }))),

			pu.card(_('Advanced details'), pu.jsonBox({
				status: s,
				topology: t,
				nativePacketSteering: s.nativePacketSteering || {}
			}, _('Status, path and provider details')))
		]);
		if (!(data[0] && data[0]._loadError) && !(data[1] && data[1]._loadError)) overview.push(E('details', { 'class': 'pm-disclosure pm-overview-secondary' }, [
			E('summary', {}, [ _('Advanced details') ]),
			detailGrid
		]));
		return pu.page(_('Performance Manager'), null, overview);
	}
});
