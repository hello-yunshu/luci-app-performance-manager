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
		return Promise.all([ pm.status(), pm.topology(), pm.transactions(), pm.targets(), pm.autonomyTask(), pm.endpointPairStatus(), pm.recommendations(), pm.verifiedPlanStatus() ].map(function(p) {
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
		const targetResult = data[3] || {};
		const taskResult = data[4] || {};
		const task = taskResult.task || null;
		const endpointPairsResult = data[5] || {};
		const endpointPairs = endpointPairsResult.pairs || [];
		const recommendationResult = data[6] || {};
		const planResult = data[7] || {};
		const targetRefs = targetResult.targets || [];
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
			E('h3', {}, s.running ? _('Performance Manager is running') : _('Performance Manager is stopped')),
			E('p', {}, _('Review safeguards and system information below.'))
		]);
		if (!(data[0] && data[0]._loadError)) overview.push(statusBanner);

		const authorization = s.authorization || { revision: 0, mode: 'smart_approval', status: 'not-granted', scopes: [], targetRefs: [] };
		const authStatus = authorization.status || 'not-granted';
		const authStatusLabel = authStatus == 'active' ? _('Authorization is active') :
			authStatus == 'paused' ? _('Authorization is paused') :
			authStatus == 'revoked' ? _('Authorization is revoked') :
			authStatus == 'expired' ? _('Authorization has expired') : _('Not authorized');
		const authStatusTone = authStatus == 'active' ? 'success' : authStatus == 'paused' ? 'warning' : 'info';
		const dependencyScope = E('label', { 'class': 'pm-authorization-target' }, [
			E('input', { 'type': 'checkbox', 'name': 'pm-auth-dependency-install' }),
			' ', _('Allow PM to install only missing recommended diagnostic tools from configured signed feeds. PM/Rill upgrades and kernel modules are excluded.')
		]);
		const authBody = [
			pu.badge(authStatusLabel, authStatusTone),
			pu.kv([[_('Automation mode'), labels.automation(s.automation)]]),
			E('p', { 'class': 'cbi-value-description' }, [ authStatus == 'active' || authStatus == 'paused'
				? _('Authorization applies only to the scopes and targets listed below. You can pause or revoke it at any time.')
				: _('No authorization has been granted. Passive checks remain available; new side effects stay disabled.') ]),
			dependencyScope,
			E('div', { 'class': 'pm-authorization-mode' }, [
				E('h4', {}, [ _('Smart Approval') ]),
				E('p', {}, [ _('Smart Approval expires after 30 minutes. New persistent changes still need your approval; active network tests need separate permission.') ]),
				E('label', { 'class': 'pm-authorization-target' }, [
					E('input', { 'type': 'checkbox', 'name': 'pm-auth-active-network-tests' }),
					' ', _('Allow active LAN-to-WAN tests when a verified endpoint is available.')
				]),
				E('button', { 'class': 'btn cbi-button cbi-button-action', 'type': 'button', 'data-pm-auth': 'approval' }, [ _('Enable Smart Approval') ])
			]),
			E('details', { 'class': 'pm-disclosure pm-overview-secondary' }, [
				E('summary', {}, [ _('Smart Autopilot') ]),
				E('div', { 'class': 'pm-authorization-mode' }, [
					E('p', {}, [ _('Choose an eligible NIC ring-floor action or one exact benchmark action/provider target. It runs only in the maintenance window under low traffic. Active LAN-to-WAN tests need a separate grant. This grant expires in 30 days or on reboot.') ])
				])
			])
		];
		const autopilotMode = authBody[authBody.length - 1].children[1];
		const selectedDependencyScopes = function() {
			return dependencyScope.querySelector('input:checked') ? [ 'dependency_install' ] : [];
		};
		const eligibleRingTargets = targetRefs.filter(function(target) {
			return typeof target.stableId == 'string' && /^nic:(pci|vmbus|device):[A-Za-z0-9_.:-]{1,128}$/.test(target.stableId);
		});
		/* Keep this mapping in lockstep with Core authorization_target_allowed().
		 * Provider `resource` strings are not always authorization targets: the
		 * NIC queue/coalescing providers bind grants to the stable NIC target. */
		const benchmarkTargetFor = function(actionId, resource) {
			const exact = {
				'network.backlog': 'sysctl:net.core.netdev_max_backlog',
				'network.budget': 'sysctl:net.core.netdev_budget',
				'network.buffers': 'sysctl:net.core.rmem_max',
				'network.busy_poll': 'sysctl:net.core.busy_poll',
				'tcp.cc': 'sysctl:net.ipv4.tcp_congestion_control',
				'service.irqbalance': 'service:irqbalance',
				'cpu.governor': 'cpu:governor',
				'fastpath.software_flow_offload': 'uci:firewall.@defaults[0].flow_offloading',
				'fastpath.hardware_flow_offload': 'uci:firewall.@defaults[0].flow_offloading_hw'
			};
			if (Object.prototype.hasOwnProperty.call(exact, actionId))
				return resource == exact[actionId] ? resource : null;
			if (actionId == 'netdev.tx_queue_len' || actionId == 'nic.coalescing') {
				const suffix = actionId == 'netdev.tx_queue_len' ? ':txqueuelen' : ':coalescing';
				const prefix = 'netdev:';
				if (typeof resource != 'string' || resource.indexOf(prefix) != 0 || resource.slice(-suffix.length) != suffix) return null;
				const stableId = resource.slice(prefix.length, -suffix.length);
				return /^nic:(pci|vmbus|device):[A-Za-z0-9_.:-]{1,128}$/.test(stableId) ? stableId : null;
			}
			return null;
		};
		const benchmarkCandidates = [];
		const ringInputs = [];
		const benchmarkInputs = [];
		const benchmarkRows = recommendationResult && Array.isArray(recommendationResult.benchmarkActions)
			? recommendationResult.benchmarkActions : [];
		for (const action of benchmarkRows) {
			const actionId = action && action.id;
			if (!actionId) continue;
			if (action.status == 'blocked') {
				benchmarkCandidates.push({ actionId: actionId, unavailable: true,
					reason: _('Core reports this benchmark provider as unavailable.') });
				continue;
			}
			const providers = Array.isArray(action.providers) ? action.providers : [];
			let mapped = false;
			for (const provider of providers) {
				if (!provider || typeof provider.pathId != 'string' ||
					!Array.isArray(action.evaluationPaths) || action.evaluationPaths.indexOf(provider.pathId) < 0 ||
					['local', 'forwarding'].indexOf(action.evaluationSemantics) < 0) continue;
				const grantTarget = benchmarkTargetFor(actionId, provider && provider.resource);
				if (!grantTarget) continue;
				mapped = true;
				benchmarkCandidates.push({ actionId: actionId, targetRef: grantTarget,
					pathId: provider.pathId, semantics: action.evaluationSemantics });
			}
			if (!mapped) benchmarkCandidates.push({ actionId: actionId, unavailable: true,
				reason: action.status == 'blocked' ? _('Core reports this benchmark provider as unavailable.') : _('Core does not allow this action/provider target for Smart Autopilot.') });
		}
		if (targetResult._loadError) {
			autopilotMode.appendChild(E('p', { 'class': 'cbi-value-description', 'role': 'status' }, [ _('Unable to check adapter targets. Smart Autopilot is unavailable until the target list loads.') ]));
		}
		else if (eligibleRingTargets.length) {
			autopilotMode.appendChild(E('fieldset', { 'class': 'pm-authorization-targets' }, [
				E('legend', {}, [ _('NIC ring-floor action: select adapter targets') ]),
				...eligibleRingTargets.map(function(target) {
					const id = target.stableId;
					const input = E('input', { 'type': 'checkbox', 'name': 'pm-autopilot-target', 'value': id });
					ringInputs.push(input);
					return E('label', { 'class': 'pm-authorization-target' }, [ input, ' ', labels.target(id) ]);
				})
			]));
		}
		else {
			autopilotMode.appendChild(E('p', { 'class': 'cbi-value-description' }, [ targetResult._loadError
				? _('NIC ring-floor authorization is unavailable because the current target list could not be checked.')
				: _('No Core-eligible NIC targets are currently available for the ring-floor action.') ]));
		}
		autopilotMode.appendChild(E('p', { 'class': 'cbi-value-description' }, [ _('Choose either NIC ring-floor targets or one benchmark action/provider target. No action or target is selected by default; the Core only accepts one scope shape per grant.') ]));
		const benchmarkFieldset = E('fieldset', { 'class': 'pm-authorization-targets' }, [
			E('legend', {}, [ _('Benchmark action and provider targets') ])
		]);
		if (recommendationResult._loadError) {
			benchmarkFieldset.appendChild(E('p', { 'class': 'cbi-value-description', role: 'status' }, [ _('Benchmark authorization is unavailable because current provider eligibility could not be checked.') ]));
		}
		else if (!benchmarkRows.length) {
			benchmarkFieldset.appendChild(E('p', { 'class': 'cbi-value-description' }, [ _('Core reports no benchmark action candidates right now.') ]));
		}
		else {
			for (const row of benchmarkCandidates) {
				if (row.unavailable) {
					benchmarkFieldset.appendChild(E('p', { 'class': 'cbi-value-description', 'aria-disabled': 'true' }, [ labels.actionName(row.actionId), ': ', row.reason ]));
					continue;
				}
				const input = E('input', { 'type': 'radio', 'name': 'pm-autopilot-benchmark', 'value': row.targetRef,
					'data-action-id': row.actionId, 'data-path-id': row.pathId || '', 'data-semantics': row.semantics || '' });
				benchmarkInputs.push(input);
				benchmarkFieldset.appendChild(E('label', { 'class': 'pm-authorization-target' }, [ input, ' ', labels.actionName(row.actionId), ' · ', row.targetRef, ' · ', labels.path(row.pathId) ]));
			}
		}
		autopilotMode.appendChild(benchmarkFieldset);
		const activeNetworkInput = E('input', { 'type': 'checkbox', 'name': 'pm-autopilot-active-network-tests' });
		const activeNetworkLabel = E('label', { 'class': 'pm-authorization-target' }, [ activeNetworkInput, ' ', _('Separately allow active LAN-to-WAN tests for the selected forwarding benchmark. Off by default; a verified endpoint is still required.') ]);
		autopilotMode.appendChild(activeNetworkLabel);
		const autopilotButton = E('button', { 'class': 'btn cbi-button cbi-button-action', 'type': 'button', 'data-pm-auth': 'autopilot', 'disabled': true }, [ _('Enable Smart Autopilot') ]);
		autopilotMode.appendChild(autopilotButton);
		const updateAutopilotAvailability = function() {
			const ringSelected = ringInputs.some(function(input) { return input.checked; });
			const selectedBenchmarks = benchmarkInputs.filter(function(input) { return input.checked; });
			const forwardingNeedsGrant = selectedBenchmarks.length == 1 && selectedBenchmarks[0].getAttribute('data-semantics') == 'forwarding';
			autopilotButton.disabled = !(ringSelected || (selectedBenchmarks.length == 1 && (!forwardingNeedsGrant || activeNetworkInput.checked)));
			pu.applyReadOnly(autopilotMode);
		};
		for (const input of ringInputs) input.addEventListener('change', function() {
			if (input.checked) for (const benchmark of benchmarkInputs) benchmark.checked = false;
			updateAutopilotAvailability();
		});
		for (const input of benchmarkInputs) input.addEventListener('change', function() {
			if (input.checked) for (const ring of ringInputs) ring.checked = false;
			updateAutopilotAvailability();
		});
		activeNetworkInput.addEventListener('change', updateAutopilotAvailability);
		updateAutopilotAvailability();
		if (authStatus == 'active' && authorization.mode == 'smart_autopilot') {
			authBody.splice(1, 4, E('div', {}, [
				E('p', {}, [ _('Authorized action IDs: %s').format((authorization.actionIds || []).map(labels.actionName).join(', ') || _('None')) ]),
				pu.kv([[_('Authorized targets'), (authorization.targetRefs || []).map(labels.target).join(', ') || _('None')]])
			]));
		}
		if (authStatus == 'active' || authStatus == 'paused') {
			const actionButton = E('button', { 'class': 'btn cbi-button cbi-button-action', 'type': 'button', 'data-pm-auth': authStatus == 'active' ? 'pause' : 'resume' }, [ authStatus == 'active' ? _('Pause authorization') : _('Resume authorization') ]);
			const revokeButton = E('button', { 'class': 'btn cbi-button cbi-button-negative', 'type': 'button', 'data-pm-auth': 'revoke' }, [ _('Revoke authorization') ]);
			authBody.push(E('div', { 'class': 'pm-authorization-controls' }, [ actionButton, revokeButton ]));
		}
		const authCard = pu.card(_('Authorization'), E('div', {}, authBody));
		const authActions = authCard.querySelectorAll('[data-pm-auth]');
		for (let button of authActions) button.addEventListener('click', function() {
			const operation = button.getAttribute('data-pm-auth');
			const requestId = 'pmui-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 12);
			const expectedRevision = authorization.revision || 0;
			const restore = pu.setBusy(button, _('Saving authorization...'));
			let request;
			if (operation == 'approval') {
				const scopes = [ 'temporary_experiments' ].concat(selectedDependencyScopes());
				if (authCard.querySelectorAll('input[name="pm-auth-active-network-tests"]:checked').length)
					scopes.push('active_network_tests');
				request = pm.authorizationGrant('smart_approval', scopes, [], [], 1800, expectedRevision, requestId);
			}
			else if (operation == 'autopilot') {
				const selectedTargets = Array.from(authCard.querySelectorAll('input[name="pm-autopilot-target"]:checked')).map(function(input) { return input.value; });
				const selectedBenchmarks = Array.from(authCard.querySelectorAll('input[name="pm-autopilot-benchmark"]:checked'));
				const selectedScopes = [ 'temporary_experiments', 'policy_auto_apply' ].concat(selectedDependencyScopes());
				let actionIds = [], selected = selectedTargets;
				if (selectedBenchmarks.length > 1 || (selectedTargets.length && selectedBenchmarks.length)) {
					restore();
					ui.addNotification(null, E('p', {}, [ _('Choose NIC ring-floor targets or one benchmark action/provider target, not both.') ]), 'warning');
					return;
				}
				if (selectedBenchmarks.length == 1) {
					const input = selectedBenchmarks[0];
					actionIds = [ input.getAttribute('data-action-id') ];
					selected = [ input.value ];
					if (input.getAttribute('data-semantics') == 'forwarding') {
						if (!activeNetworkInput.checked) {
							restore();
							ui.addNotification(null, E('p', {}, [ _('Explicitly allow active LAN-to-WAN tests for this forwarding benchmark before granting it.') ]), 'warning');
							return;
						}
						selectedScopes.push('active_network_tests');
					}
				}
				else if (selectedTargets.length) actionIds = [ 'nic.ring.floor' ];
				if (!selected.length || !actionIds.length) {
					restore();
					ui.addNotification(null, E('p', {}, [ _('Select an eligible NIC target or one benchmark action/provider target to enable Smart Autopilot.') ]), 'warning');
					return;
				}
				request = pm.authorizationGrant('smart_autopilot', selectedScopes, actionIds, selected, 2592000, expectedRevision, requestId);
			}
			else request = pm.authorizationChange(operation, expectedRevision, requestId);
			request.then(function(result) {
				if (!result || result.ok !== true) throw new Error(result && result.error || _('Authorization update failed.'));
				ui.addNotification(null, E('p', {}, [ _('Authorization updated. Reloading status...') ]));
				window.location.reload();
			}).catch(function(error) {
				ui.addNotification(null, E('p', {}, [ _('Unable to save authorization: %s').format(labels.errorSummary(error)) ]), 'error');
			}).finally(restore);
		});
		const taskStatusLabel = taskResult._loadError ? _('Task status unavailable') : task ? ({
			queued: _('Queued'), analyzing: _('Analyzing'), waiting_permission: _('Waiting for permission'),
			preparing_environment: _('Preparing recommended tools'),
			waiting_endpoint: _('Waiting for a test endpoint'), waiting_budget: _('Waiting for experiment budget or failure cooldown'),
			waiting_low_traffic: _('Waiting for the maintenance window or low traffic'), waiting_telemetry: _('Waiting for path traffic measurements'),
			stopping: _('Stopping and restoring'), blocked: _('Blocked'), paused: _('Paused'),
			cancelled: _('Cancelled'), completed: _('Completed'), no_op: _('No change needed'),
			intervention_required: _('Intervention required')
		}[task.status] || _('Unknown')) : _('Starting first system check');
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
		const taskReason = taskResult._loadError ? _('Task details are unavailable. Retry to read the current task.') : task && task.blockers && task.blockers.length
			? task.blockers.filter(function(blocker, index, rows) {
				return rows.findIndex(function(other) { return other.code == blocker.code && other.reason == blocker.reason; }) == index;
			}).map(function(blocker) {
				const label = taskBlockerLabels[blocker.code] || _('An additional task requirement is not met.');
				return blocker.pathId ? label + ' (' + labels.path(blocker.pathId) + ')' : label;
			}).join(' ')
			: task && task.status == 'waiting_endpoint' ? _('No trusted test endpoint is available. Install the optional local loopback measurement package and iperf3 tools, or pair a trusted LAN endpoint.')
			: (task && task.status == 'no_op' ? _('No supported candidate currently needs testing.') : _('The Core is checking the system in the background.'));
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
				E('h3', {}, [ _('Background optimization task') ]),
				pu.badge(currentStatus, current && current.status == 'blocked' ? 'warning' : 'info'),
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
					card.appendChild(button);
				});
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
		if (!(data[0] && data[0]._loadError)) overview.push(authCard);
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
		/* Pairing is explicit and identity-first. The proof is a compact token
		 * generated by Companion; LuCI never asks users to edit JSON. Pairing an
		 * endpoint does not itself authorize active tests or start a benchmark. */
		const pairBody = E('div', {}, [
			E('p', {}, [ _('Pair a LAN client or WAN server by verifying the key created on that endpoint. This only registers identity; active tests still require separate authorization.') ])
		]);
		const pairCard = pu.card(_('Measurement endpoints'), pairBody);
		let pairTicketInput = E('input', { 'type': 'text', 'class': 'cbi-input-text', 'autocomplete': 'off', 'placeholder': _('Temporary ticket') });
		let pairProofInput = E('input', { 'type': 'text', 'class': 'cbi-input-text', 'autocomplete': 'off', 'placeholder': _('Companion proof token') });
		const pairCommand = E('code', { 'class': 'pm-code-inline' }, []);
		const roleSelect = E('select', { 'class': 'cbi-input-select' }, [
			E('option', { 'value': 'lan-client' }, [ _('LAN client') ]),
			E('option', { 'value': 'wan-server' }, [ _('WAN server') ])
		]);
		const wanTargetAddress = E('input', { 'type': 'text', 'class': 'cbi-input-text', 'autocomplete': 'off', 'placeholder': _('WAN server IPv4 address') });
		const wanTargetPort = E('input', { 'type': 'number', 'class': 'cbi-input-text', 'min': '1', 'max': '65535', 'value': '5201' });
		const wanTargetFields = E('div', { 'class': 'pm-endpoint-wan-target', 'hidden': true }, [
			E('label', { 'class': 'cbi-value' }, [ E('span', { 'class': 'cbi-value-title' }, [ _('WAN server IPv4 address') ]), wanTargetAddress ]),
			E('label', { 'class': 'cbi-value' }, [ E('span', { 'class': 'cbi-value-title' }, [ _('iperf3 port') ]), wanTargetPort ])
		]);
		const beginPairButton = E('button', { 'class': 'btn cbi-button cbi-button-action', 'type': 'button' }, [ _('Create temporary pairing ticket') ]);
		const enrollPairButton = E('button', { 'class': 'btn cbi-button', 'type': 'button' }, [ _('Verify endpoint proof') ]);
		const pairMessage = E('p', { 'role': 'status', 'aria-live': 'polite' }, []);
		if (!endpointPairsResult.cryptoAvailable)
			pairBody.appendChild(pu.note(_('Secure endpoint pairing needs OpenSSL with Ed25519 support on this router.'), 'warning'));
		pairBody.appendChild(E('label', { 'class': 'cbi-value' }, [ E('span', { 'class': 'cbi-value-title' }, [ _('Endpoint role') ]), roleSelect ]));
		roleSelect.addEventListener('change', function() {
			if (roleSelect.value == 'wan-server' && wanTargetFields.parentNode != pairBody)
				pairBody.insertBefore(wanTargetFields, beginPairButton);
			else if (roleSelect.value != 'wan-server' && wanTargetFields.parentNode == pairBody)
				pairBody.removeChild(wanTargetFields);
		});
		pairBody.appendChild(beginPairButton);
		pairBody.appendChild(E('p', { 'class': 'cbi-value-description' }, [ _('On the endpoint, run the Companion pairing command with this ticket and selected role. Paste its proof token below; the endpoint fingerprint will be shown before you confirm.') ]));
		pairBody.appendChild(pairTicketInput);
		pairBody.appendChild(E('p', {}, [ pairCommand ]));
		pairBody.appendChild(pairProofInput);
		pairBody.appendChild(enrollPairButton);
		pairBody.appendChild(pairMessage);
		beginPairButton.disabled = !endpointPairsResult.cryptoAvailable;
		beginPairButton.addEventListener('click', function() {
			beginPairButton.disabled = true;
			const role = roleSelect.value, address = role == 'wan-server' ? wanTargetAddress.value.trim() : '',
				port = role == 'wan-server' ? parseInt(wanTargetPort.value, 10) : 0;
			pm.endpointPairBegin(role, 'path:lan-to-wan', address, port).then(function(result) {
				if (!result || result.ok !== true) throw new Error(result && result.error || _('Pairing ticket could not be created.'));
				pairTicketInput.value = result.ticket;
				pairCommand.textContent = 'python3 pm_companion_agent.py pair --ticket ' + result.ticket + ' --role ' + result.role +
					(result.role == 'wan-server' ? ' --address ' + result.address + ' --port ' + result.port : '');
				pairMessage.textContent = _('Ticket created. It expires after five minutes and works once.');
			}).catch(function(error) {
				pairMessage.textContent = _('Unable to create pairing ticket: %s').format(labels.errorSummary(error));
			}).finally(function() {
				beginPairButton.disabled = false;
				pu.applyReadOnly(beginPairButton.parentNode || beginPairButton);
			});
		});
		enrollPairButton.addEventListener('click', function() {
			const code = pairTicketInput.value.trim(), proof = pairProofInput.value.trim(), splitAt = code.indexOf('.');
			if (splitAt < 1 || !proof) {
				pairMessage.textContent = _('Enter the temporary ticket and the Companion proof token.');
				return;
			}
			enrollPairButton.disabled = true;
			pm.endpointPairEnroll(code.slice(0, splitAt), code.slice(splitAt + 1), proof).then(function(result) {
				if (!result || result.ok !== true) throw new Error(result && result.error || _('Endpoint proof was rejected.'));
				pairMessage.textContent = _('Proof verified. Review the pending fingerprint below and confirm only if it matches the endpoint.');
				window.location.reload();
			}).catch(function(error) {
				pairMessage.textContent = _('Unable to verify endpoint proof: %s').format(labels.errorSummary(error));
			}).finally(function() {
				enrollPairButton.disabled = false;
				pu.applyReadOnly(enrollPairButton.parentNode || enrollPairButton);
			});
		});
		if (endpointPairsResult._loadError)
			pairBody.appendChild(pu.note(_('Endpoint pairing status is unavailable.'), 'warning'));
		else if (!endpointPairs.length)
			pairBody.appendChild(pu.note(_('No endpoints are paired.'), 'info'));
		else {
			const activePairs = endpointPairs.filter(function(pair) { return [ 'active', 'awaiting_enrollment', 'awaiting_user_confirmation' ].indexOf(pair.status) >= 0; });
			const inactivePairs = endpointPairs.filter(function(pair) { return activePairs.indexOf(pair) < 0; });
			const appendPair = function(pair, container) {
			const pairStatusLabel = {
				awaiting_enrollment: _('Waiting for Companion proof'),
				awaiting_user_confirmation: _('Needs your confirmation'),
				active: _('Paired'), revoked: _('Revoked'), expired: _('Expired')
			}[pair.status] || _('Unknown');
			const row = E('div', { 'class': 'cbi-section' }, [
				E('strong', {}, [ pair.role == 'lan-client' ? _('LAN client') : _('WAN server') ]),
				E('span', {}, [ ' — ', pairStatusLabel ]),
				pair.role == 'wan-server' && pair.address ? E('p', {}, [ _('WAN target: '), E('code', {}, [ pair.address + ':' + pair.port ]) ]) : null,
				pair.endpointId ? E('p', {}, [ _('Fingerprint: '), E('code', {}, [ pair.endpointId ]) ]) : null
			].filter(function(node) { return node != null; }));
			if (pair.status == 'awaiting_user_confirmation') {
				const confirmPair = E('button', { 'class': 'btn cbi-button cbi-button-action', 'type': 'button' }, [ _('Confirm this endpoint identity') ]);
				confirmPair.addEventListener('click', function() {
					pm.endpointPairConfirm(pair.pairId, pair.endpointId).then(function(result) {
						if (!result || result.ok !== true) throw new Error(result && result.error || _('Pair confirmation failed.'));
						window.location.reload();
					}).catch(function(error) { ui.addNotification(null, E('p', {}, [ labels.errorSummary(error) ]), 'error'); });
				});
				row.appendChild(confirmPair);
			}
			if (pair.status == 'active') {
				const revokePair = E('button', { 'class': 'btn cbi-button cbi-button-negative', 'type': 'button' }, [ _('Revoke pairing') ]);
				revokePair.addEventListener('click', function() {
					pm.endpointPairRevoke(pair.pairId).then(function(result) {
						if (!result || result.ok !== true) throw new Error(result && result.error || _('Pair revocation failed.'));
						window.location.reload();
					}).catch(function(error) { ui.addNotification(null, E('p', {}, [ labels.errorSummary(error) ]), 'error'); });
				});
				row.appendChild(revokePair);
			}
			container.appendChild(row);
			};
			activePairs.forEach(function(pair) { appendPair(pair, pairBody); });
			if (inactivePairs.length) {
				const history = E('details', { 'class': 'pm-disclosure pm-overview-secondary' }, [
					E('summary', {}, [ _('Revoked and expired endpoint history (%s)').format(inactivePairs.length) ])
				]);
				const historyBody = E('div', {});
				inactivePairs.forEach(function(pair) { appendPair(pair, historyBody); });
				history.appendChild(historyBody);
				pairBody.appendChild(history);
			}
		}
		overview.push(pairCard);

		function statCard(label, value, note) {
			const children = [
				E('div', { 'class': 'pm-overview-stat-value' }, [ value ]),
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
		if (recommendedToolsMissing)
			overview.splice(2, 0, pu.note(profileValue, 'warning'));

		const stats = E('div', { 'class': 'pm-overview-stats' }, [
			statCard(_('System profile'), profileValue, profileNote),
			statCard(_('Health guard'), guard.pass ? _('Passed') : _('Blocked')),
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

		const serviceInfo = E('div', { 'class': 'cbi-section' }, [
			table([
				[_('Goal'), labels.goal(s.goal)],
				[_('Profile'), labels.profile(profile.id)],
				[_('Failsafe'), pu.badge(s.failsafe ? _('Enabled') : _('Disabled'), s.failsafe ? 'success' : 'warning')]
			], 'pm-overview-info-table')
		]);
		if (!(data[0] && data[0]._loadError) && !(data[1] && data[1]._loadError)) overview.push(E('details', { 'class': 'pm-disclosure pm-overview-secondary' }, [
			E('summary', {}, [ _('System Information') ]),
			E('div', {}, [ stats, serviceInfo ])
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
					dependencyRows.push(prepareButton);
					dependencyRows.push(E('a', {
						'class': 'btn cbi-button',
						'href': '/cgi-bin/luci/admin/system/package-manager'
					}, [ _('Open package manager') ]));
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
