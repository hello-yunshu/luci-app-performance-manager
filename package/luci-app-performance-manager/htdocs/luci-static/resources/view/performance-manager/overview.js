'use strict';
'require view';
'require ui';
'require performance-manager.api as pm';
'require performance-manager.ui as pu';
'require performance-manager.labels as labels';
'require performance-manager.onboarding as onboarding';

function appendLoadErrors(data, overview, reloadButton) {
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
}

function renderStatusBanner(s) {
	const statusBanner = E('div', {
		'class': 'cbi-section alert-message ' + (s.running ? 'success' : 'warning'),
		'role': 'status',
		'aria-live': 'polite',
		'aria-atomic': 'true'
	});
	return statusBanner;
}

function renderTaskArea(task, taskResult, authorization, authStatusView, statusAvailable) {
	const taskHost = E('div', { 'class': 'pm-task-host' });
	let taskCard = null;
	let latestTask = task;
	let taskRequestPending = false;
	function renderTaskCard(current, loadError) {
		const currentStatus = loadError ? _('Task status unavailable') : current ? labels.taskStatus(current.status, current.blockers) : _('Starting first system check');
		const reason = loadError ? _('Task details are unavailable. Retry to read the current task.') : current && current.blockers && current.blockers.length
			? current.blockers.filter(function(blocker, index, rows) {
				return rows.findIndex(function(other) { return other.code == blocker.code && other.reason == blocker.reason; }) == index;
			}).map(function(blocker) {
				const label = labels.taskBlocker(blocker.code);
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
		if (statusAvailable) {
			card.appendChild(E('div', { 'class': 'pm-access-link' }, [
				pu.badge(authStatusView.text, authStatusView.tone),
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
	taskHost.appendChild(taskCard);

	return taskHost;
}

function profileFacts(profile) {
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

	return {
		missingRequiredPackages: missingRequiredPackages,
		missingRecommendedPackages: missingRecommendedPackages,
		missingConditionalPackages: missingConditionalPackages,
		missingCapabilities: missingCapabilities,
		missingCommands: missingCommands,
		recommendedPackages: recommendedPackages,
		expectedCommands: expectedCommands,
		recommendedToolsMissing: recommendedToolsMissing,
		profileValue: profileValue,
		profileNote: profileNote
	};
}

function renderStats(s, profile, guard, rill, facts) {
	function statCard(label, value, note, attention) {
		const children = [
			E('div', { 'class': 'pm-overview-stat-value' }, [ attention ? pu.badge(value, 'warning') : value ]),
			E('div', { 'class': 'pm-overview-stat-label' }, [ label ])
		];
		if (note)
			children.push(E('small', { 'class': 'pm-overview-stat-note' }, [ note ]));
		return E('div', { 'class': 'cbi-section pm-overview-stat-card' }, children);
	}

	const stats = E('div', { 'class': 'pm-overview-stats' }, [
		statCard(_('System profile'), facts.profileValue, facts.profileNote, !profile.healthy || profile.degraded),
		statCard(_('Health guard'), guard.pass ? _('Passed') : _('Blocked'), null, !guard.pass),
		statCard(_('Automation mode'), labels.automation(s.automation)),
		statCard(_('Rill runtime'), labels.runtimeStatusOverview(rill.status))
	]);

	return stats;
}

function renderGuide(data, s, profile, guard, task, authorization, authStatus, reloadButton, facts, statusBanner) {
	const statusError = !!(data[0] && data[0]._loadError);
	const taskError = !!(data[3] && data[3]._loadError);
	const stepBadge = function(state) {
		const map = {
			done: [ _('Done'), 'success' ],
			action: [ _('Needs your action'), 'warning' ],
			working: [ _('Running'), 'info' ],
			waiting: [ _('Waiting'), 'neutral' ],
			blocked: [ _('Needs your attention'), 'warning' ]
		};
		return map[state] || map.waiting;
	};
	const step1 = (function() {
		if (statusError)
			return { state: 'action', title: _('Check the service'), text: _('Service status is unavailable. Retry to load it.'), actionNode: reloadButton() };
		if (!s.running)
			return { state: 'action', title: _('Turn on the service'), text: _('The service is not running. Turn it on in Settings.'), action: { href: 'settings', label: _('Open settings') } };
		if (!profile.healthy)
			return { state: 'action', title: _('Check system components'), text: facts.recommendedToolsMissing
				? _('Some optional testing tools are missing. Open Settings to install them, or keep using the available features.')
				: _('Some required components or capabilities are missing. Open Settings to check them.'), action: { href: 'settings', label: _('Check system components') } };
		if (!guard.pass)
			return { state: 'waiting', title: _('Wait for the router to be ready'), text: _('A health check failed right now (for example high load or low memory). PM waits and retries automatically.') };
		return { state: 'done', title: _('Check the service'), text: _('The service is running and the basic system check passed.') };
	})();
	const step2 = (function() {
		if (statusError)
			return { state: 'waiting', title: _('Temporary authorization'), text: _('Waiting for the service status.') };
		if (authStatus == 'active')
			return { state: 'done', title: _('Temporary authorization'), text: _('Temporary authorization is active. PM starts controlled tests immediately within the granted scope, even outside the maintenance window; it expires automatically.') };
		if (authStatus == 'paused')
			return { state: 'action', title: _('Resume authorization'), text: _('Authorization is paused. Resume it to let PM continue.'), action: { href: 'access', label: _('Resume authorization') } };
		return { state: 'action', title: _('Give PM temporary authorization'), text: _('PM will not start automatic tests until you authorize it. A temporary authorization starts controlled tests immediately, lasts 30 minutes, then expires automatically; you can pause or revoke it at any time.'), grant: true, secondaryHref: 'access', secondaryLabel: _('More authorization options') };
	})();
	const step3 = (function() {
		const title = _('Automatic testing and tuning');
		if (statusError)
			return { state: 'waiting', title: title, text: _('Wait for the service status to return.') };
		if (taskError)
			return { state: 'action', title: title, text: _('Task details are unavailable. Retry to read the current task.'), actionNode: reloadButton() };
		if (!task)
			return { state: 'waiting', title: title, text: _('PM is getting ready to check your router.') };
		const blockers = task.blockers || [];
		const code = (blockers[0] || {}).code;
		if (task.status == 'waiting_permission') {
			if (authStatus != 'active')
				return { state: 'waiting', title: title, text: _('After you authorize PM, it will continue automatically.') };
			return { state: 'action', title: _('Review one more permission'), text: _('PM needs a separate permission for the next step. Open Authorization and endpoints to review it.'), action: { href: 'access', label: _('Review authorization') } };
		}
		if (task.status == 'waiting_endpoint' && code == 'verified_plan_more_evidence_required')
			return { state: 'waiting', title: title, text: labels.taskBlocker(code) };
		if (task.status == 'waiting_endpoint')
			return { state: 'waiting', title: title, text: _('PM needs a trusted test endpoint before it can run a comparison test. It will not change settings without one.'), action: { href: 'access', label: _('Set up a test endpoint') } };
		if (task.status == 'queued' || task.status == 'analyzing' || task.status == 'preparing_environment')
			return { state: 'working', title: title, text: _('PM is checking your router in the background. You can close this page.') };
		if (task.status == 'waiting_budget')
			return { state: 'waiting', title: title, text: _("Today's automatic test limit is reached or a failed test is cooling down. PM will continue automatically later.") };
		if (task.status == 'waiting_low_traffic')
			return { state: 'waiting', title: title, text: authStatus == 'active'
				? _('PM is waiting for low traffic before starting the next test. No action is needed.')
				: _('Temporary authorization starts controlled tests immediately; unattended tests wait for the maintenance window and low traffic. No action is needed.') };
		if (task.status == 'waiting_telemetry')
			return { state: 'waiting', title: title, text: _('PM is still collecting traffic measurements. It will continue automatically.') };
		if (task.status == 'stopping')
			return { state: 'working', title: title, text: _('Stopping the test and restoring the previous settings. Please wait.') };
		if (task.status == 'paused')
			return { state: 'waiting', title: title, text: _('The background task is paused. Use Resume in the task card below when you want it to continue.') };
		if (task.status == 'completed')
			return { state: 'done', title: title, text: _('PM finished this round of checks.') };
		if (task.status == 'no_op')
			return { state: 'done', title: title, text: _('PM finished checking and found nothing that needs changing right now. It will check again later.') };
		if (task.status == 'cancelled')
			return { state: 'done', title: title, text: _('This round was cancelled. You can use Recheck in the task card below if needed.') };
		if (task.status == 'blocked') {
			if (code == 'temporary_experiment_permission_required' && authStatus != 'active')
				return { state: 'waiting', title: title, text: _('After you authorize PM, it will continue automatically.') };
			if (code == 'active_network_test_permission_required' || code == 'dependency-install-authorization-required' || code == 'temporary_experiment_permission_required')
				return { state: 'action', title: _('Review one more permission'), text: _('PM needs a separate permission for the next step. Open Authorization and endpoints to review it.'), action: { href: 'access', label: _('Review authorization') } };
			if (code == 'trusted_test_endpoint_required' || code == 'loopback_endpoint_unavailable' || code == 'paired_forwarding_endpoint_required')
				return { state: 'waiting', title: title, text: _('PM needs a trusted test endpoint before it can run a comparison test. It will not change settings without one.'), action: { href: 'access', label: _('Set up a test endpoint') } };
			if (code == 'dependency_preparation_running')
				return { state: 'working', title: title, text: _('PM is preparing the recommended testing tools. No action is needed.') };
			if ([ 'required_components_missing', 'recommended_tools_missing', 'profile_capabilities_missing', 'conditional_components_missing', 'package-manager-exit-nonzero', 'dependency-read-back-incomplete' ].indexOf(code) >= 0)
				return { state: 'action', title: _('Check system components'), text: _('Some components needed for the next test are missing. Open Settings to check them.'), action: { href: 'settings', label: _('Check system components') } };
			if (code == 'health_guard_blocked')
				return { state: 'waiting', title: _('Wait for the router to be ready'), text: _('A health check failed right now. PM waits and retries automatically.') };
			if (code == 'supported_target_unavailable')
				return { state: 'waiting', title: title, text: _('No safe tuning target was found. PM will not change anything.') };
			const reason = labels.taskBlocker(code);
			return { state: 'waiting', title: title, text: reason + ' ' + _('See the task card below for details.') };
		}
		if (task.status == 'intervention_required')
			return { state: 'blocked', title: title, text: _('PM needs you to confirm or fix something. See the task card below.') };
		return { state: 'working', title: title, text: _('PM is checking your router in the background.') };
	})();
	const guideNext = (function() {
		if (step1.state == 'action' || step1.state == 'waiting') return step1;
		if (step2.state == 'action') return step2;
		if (step3.state == 'done') return { state: 'done', title: _('Nothing needs your attention'), text: step3.text };
		return step3;
	})();
	const guideNextKicker = {
		done: _('All set'),
		action: _('Next step'),
		blocked: _('Needs your attention'),
		working: _('Running'),
		waiting: _('Please wait')
	}[guideNext.state] || _('Please wait');
	const guideGrantButton = function() {
		const button = E('button', { 'class': 'btn cbi-button cbi-button-action', 'type': 'button', 'data-pm-guide-grant': '1' }, [ _('Enable 30-minute temporary authorization') ]);
		button.addEventListener('click', function() {
			const restore = pu.setBusy(button, _('Saving authorization...'));
			const requestId = 'pmui-guide-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 12);
			pm.authorizationGrant('smart_approval', [ 'temporary_experiments' ], [], [], 1800, authorization.revision || 0, requestId).then(function(result) {
				if (!result || result.ok !== true) throw new Error(result && result.error || _('Authorization update failed.'));
				ui.addNotification(null, E('p', {}, [ _('Temporary authorization enabled for 30 minutes. PM starts a controlled test as soon as safety checks pass.') ]));
				window.location.reload();
			}).catch(function(error) {
				ui.addNotification(null, E('p', {}, [ _('Unable to save authorization: %s').format(labels.errorSummary(error)) ]), 'error');
			}).finally(restore);
		});
		return button;
	};
	const guideState = data[5] || {};
	const seenGuides = onboarding.parseSeen(guideState);
	const replayGuide = !!guideState.replay;
	const basicGuideSeen = onboarding.isSeen(seenGuides, onboarding.BASIC_GUIDE_ID);
	const guideComplete = step1.state == 'done' && step2.state == 'done' && step3.state == 'done';
	const canPersistGuide = !(typeof L !== 'undefined' && L.hasViewPermission && L.hasViewPermission() === false);
	const guideVisible = replayGuide || (!basicGuideSeen && !(guideComplete && canPersistGuide));

	if (!(data[0] && data[0]._loadError)) {
		if (guideVisible) {
			statusBanner.appendChild(E('strong', {}, s.running ? _('Performance Manager is running') : _('Performance Manager is stopped')));
		} else {
			statusBanner.appendChild(E('h3', {}, s.running ? _('Performance Manager is running') : _('Performance Manager is stopped')));
			statusBanner.appendChild(E('p', {}, _('Review safeguards and system information below.')));
		}
	}

	if (!replayGuide && !basicGuideSeen && guideComplete && canPersistGuide) {
		onboarding.markSeen(onboarding.BASIC_GUIDE_ID, seenGuides).catch(function(error) {
			console.error('performance-manager: onboarding state save failed', error);
		});
	}
	let nextActionNode = null;
	if (guideNext.grant) nextActionNode = guideGrantButton();
	else if (guideNext.actionNode) nextActionNode = guideNext.actionNode;
	else if (guideNext.action) nextActionNode = E('a', { 'class': 'btn cbi-button' + (guideNext.state == 'action' ? ' cbi-button-action' : ''), 'href': guideNext.action.href }, [ guideNext.action.label ]);
	const guideNextChildren = [
		E('div', { 'class': 'pm-guide-next-kicker' }, [ guideNextKicker ]),
		E('h3', {}, [ guideNext.title ]),
		E('p', {}, [ guideNext.text ])
	];
	if (nextActionNode) guideNextChildren.push(E('div', { 'class': 'pm-guide-next-actions' }, [ nextActionNode,
		guideNext.secondaryHref ? E('a', { 'href': guideNext.secondaryHref }, [ guideNext.secondaryLabel ]) : null
	].filter(function(node) { return node != null; })));
	const renderGuideStep = function(number, step) {
		const badge = stepBadge(step.state);
		return E('li', { 'class': 'pm-guide-step pm-guide-step--' + step.state, 'data-pm-guide-step': String(number) }, [
			E('div', { 'class': 'pm-guide-step-head' }, [
				E('span', { 'class': 'pm-guide-step-number', 'aria-hidden': 'true' }, [ String(number) ]),
				E('strong', {}, [ step.title ]),
				pu.badge(badge[0], badge[1])
			]),
			E('p', { 'class': 'pm-guide-step-text' }, [ step.text ])
		]);
	};
	const dismissGuideButton = onboarding.dismissGuideButton({ guideId: onboarding.BASIC_GUIDE_ID, seen: seenGuides, canPersist: canPersistGuide });
	const guideCard = !guideVisible ? null : E('div', { 'class': 'cbi-section pm-guide', 'data-pm-guide': 'overview' }, [
		E('div', { 'class': 'pm-guide-head' }, [
			E('h3', {}, [ _('Start here') ]),
			dismissGuideButton
		]),
		E('p', { 'class': 'pm-guide-intro' }, [ _('You do not need to understand the technical details. Follow the highlighted step, and PM handles the rest safely in the background.') ]),
		E('div', { 'class': 'pm-guide-next pm-guide-next--' + guideNext.state, 'role': 'status', 'aria-live': 'polite' }, guideNextChildren),
		E('ol', { 'class': 'pm-guide-steps' }, [
			renderGuideStep(1, step1),
			renderGuideStep(2, step2),
			renderGuideStep(3, step3)
		])
	]);

	return { guideCard: guideCard };
}

function renderServiceInfo(s, profile) {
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
	return E('details', { 'class': 'pm-disclosure pm-overview-secondary' }, [
		E('summary', {}, [ _('System Information') ]),
		serviceInfo
	]);
}

function renderDependencyPanel(profile, authorization, authStatus, facts) {
	const missingRecommendedPackages = facts.missingRecommendedPackages;
	const missingCommands = facts.missingCommands;
	const recommendedPackages = facts.recommendedPackages;
	const expectedCommands = facts.expectedCommands;
	if (!(recommendedPackages.length || expectedCommands.length)) return null;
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

	return E('details', { 'class': 'pm-disclosure pm-overview-secondary' }, [
		E('summary', {}, [ _('Dependency Status') ]),
		E('div', { 'class': 'cbi-section pm-overview-dependency-status' }, dependencyRows)
	]);
}

function renderDetailGrid(data, s, t, txs, guard, recentTx) {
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
	return E('details', { 'class': 'pm-disclosure pm-overview-secondary' }, [
		E('summary', {}, [ _('Advanced details') ]),
		detailGrid
	]);
}

return view.extend({
	handleSave: null,
	handleSaveApply: null,
	handleReset: null,

	load: function() {
		return Promise.all([
			pm.status(), pm.topology(), pm.transactions(), pm.autonomyTask(), pm.verifiedPlanStatus(),
			onboarding.readState()
		].map(function(p) {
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
		appendLoadErrors(data, overview, reloadButton);
		const statusBanner = renderStatusBanner(s);
		if (!(data[0] && data[0]._loadError)) overview.push(statusBanner);

		const authorization = s.authorization || { revision: 0, mode: 'smart_approval', status: 'not-granted', scopes: [], targetRefs: [] };
		const authStatus = authorization.status || 'not-granted';
		const authStatusView = labels.authStatus(authStatus);
		const facts = profileFacts(profile);
		const taskHost = renderTaskArea(task, taskResult, authorization, authStatusView, !(data[0] && data[0]._loadError));
		const actionablePlans = ((planResult && planResult.plans) || []).filter(function(plan) {
			return [ 'awaiting_approval', 'approved', 'applied', 'restoring', 'failed', 'expired', 'invalidated' ].indexOf(plan.status) >= 0;
		});
		for (const plan of actionablePlans) {
			overview.push(pu.verifiedPlanCard(plan, { onChange: function() { window.location.reload(); } }));
		}
		if (planResult && planResult._loadError)
			overview.push(pu.note(_('Verified plans are temporarily unavailable. Other status panels remain available.'), 'warning'));
		overview.push(taskHost);
		const stats = renderStats(s, profile, guard, rill, facts);
		const guideCard = renderGuide(data, s, profile, guard, task, authorization, authStatus, reloadButton, facts, statusBanner).guideCard;

		// All four indicators come from status, independently of topology.
		if (data[0] && data[0]._loadError) {
			/* Status failure has no banner or stats, but the guide still gives
			 * the user a plain-language explanation and retry control. */
			if (guideCard)
				overview.unshift(guideCard);
		} else {
			let insertAt = overview.indexOf(statusBanner) + 1;
			if (guideCard)
				overview.splice(insertAt++, 0, guideCard);
			overview.splice(insertAt, 0, stats);
		}

		if (!(data[0] && data[0]._loadError) && !(data[1] && data[1]._loadError))
			overview.push(renderServiceInfo(s, profile));
		const dependencyPanel = renderDependencyPanel(profile, authorization, authStatus, facts);
		if (dependencyPanel)
			overview.push(dependencyPanel);
		if (!(data[0] && data[0]._loadError) && !(data[1] && data[1]._loadError))
			overview.push(renderDetailGrid(data, s, t, txs, guard, recentTx));
		return pu.page(_('Performance Manager'), null, overview);
	}
});
