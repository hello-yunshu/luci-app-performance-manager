'use strict';
'require view';
'require form';
'require ui';
'require performance-manager.ui as pu';
'require performance-manager.components as components';
'require performance-manager.api as pm';
'require performance-manager.onboarding as onboarding';

return view.extend({
	load: function() {
		return Promise.all([ components.load(), onboarding.readState(),
			Promise.resolve().then(function() { return pm.status(); }).catch(function() { return null; })
		]).then(function(data) {
			return [ data[0], data[1], data[2] ];
		});
	},
	render: function(data) {
		let m = new form.Map('performance-manager', null, null);
		m.readonly = typeof L !== 'undefined' && L.hasViewPermission && L.hasViewPermission() === false;
		let s = m.section(form.NamedSection, 'main', 'core', _('Core'));
		s.tab('basic', _('Basic settings'));
		s.tab('advanced', _('Advanced settings'), _('Adjust measurement, learning and automation thresholds.'));
		s.tab('expert', _('Expert settings'), _('Review detailed provider and data-collection controls. These settings never grant authorization.'));
		let o = s.taboption('basic', form.Flag, 'enabled', _('Enable Core')); o.default = o.enabled; o.rmempty = false; o.description = _('Enable the Performance Manager service.');
		o = s.taboption('expert', form.ListValue, 'automation', _('Legacy automation preference')); [
			['smart_approval', _('Smart Approval')],
			['smart_autopilot', _('Smart Autopilot')],
			['manual', _('Manual')],
			['conservative', _('Conservative')],
			['assisted', _('Assisted')]
		].forEach(function(v) { o.value(v[0], v[1]); });
		o.description = _('Compatibility preference for migration and expert diagnostics. It neither grants nor extends permissions; use Authorization and endpoints to grant, pause or revoke Smart Approval or Smart Autopilot.');
		o = s.taboption('expert', form.Flag, 'assisted_auto', _('Legacy assisted automation preference')); o.default = o.disabled; o.rmempty = false; o.depends('automation', 'assisted');
		o.description = _('Preserved legacy configuration only. It does not authorize experiments, active tests or autonomous policy application.');
		o = s.taboption('advanced', form.Value, 'maintenance_start', _('Maintenance window start')); o.default='03:00'; o.description = _('Local time when unattended automatic changes may start. An explicit 30-minute temporary authorization starts controlled tests immediately, even outside this window.');
		o = s.taboption('advanced', form.Value, 'maintenance_end', _('Maintenance window end')); o.default='05:00'; o.description = _('Local time when unattended automatic changes must stop. Explicit temporary authorization is not cut off by this window.');
		o = s.taboption('advanced', form.Value, 'assisted_max_bytes_per_second', _('Low-traffic threshold (bytes/s)')); o.datatype='uinteger'; o.default='1048576'; o.description = _('Authorized automatic changes run only while traffic is below this limit. The default is about 1 MiB/s.');
		/* LuCI tab bars are scoped to a single NamedSection. A section with only
		 * one tab would render an isolated tab strip, so only Core declares
		 * tabs; benchmark and Runtime settings stay as plain titled sections. */
		let b = m.section(form.NamedSection, 'benchmark', 'benchmark', _('Controlled experiments'));
		o = b.option(form.Value, 'autonomy_max_experiments_per_day', _('Maximum autonomous experiments per day')); o.datatype='uinteger'; o.default='12'; o.description = _('Device-wide daily bound for Core-initiated experiments only. Manual tests remain available under their separate explicit authorization.');
		o = b.option(form.Value, 'autonomy_max_experiments_per_path_day', _('Maximum autonomous experiments per path per day')); o.datatype='uinteger'; o.default='6'; o.description = _('Per-path daily bound prevents one local or forwarding path from consuming the whole device budget.');
		o = b.option(form.Value, 'autonomy_max_traffic_utilization', _('Maximum path utilization for autonomous experiments (0–1 ratio)')); o.datatype='ufloat'; o.default='0.20'; o.description = _('New autonomous experiments wait when the measured path is busy or its traffic measurements are unavailable.');
		// Every goal uses controlled A/B; latency and CPU efficiency require the
		// corresponding real evidence rather than a throughput proxy.
		o = s.taboption('basic', form.ListValue, 'goal', _('Goal')); [
			['balanced', _('Balanced (requires latency and CPU evidence)')],
			['throughput', _('Throughput')],
			['latency', _('Latency (requires latency evidence)')],
			['cpu_efficiency', _('CPU efficiency (requires Core CPU evidence)')]
		].forEach(function(v){ o.value(v[0], v[1]); }); o.default='balanced'; o.description = _('Rank supported actions and evaluate results against this goal.');
		o = s.taboption('expert', form.ListValue, 'profile', _('Profile')); [['minimal', _('Minimal')], ['recommended', _('Recommended')], ['performance-x86', _('Performance x86')], ['wireless', _('Wireless')], ['diagnostics', _('Diagnostics')]].forEach(function(v){ o.value(v[0], v[1]); }); o.default='recommended'; o.description = _('Load this profile and its expected capabilities.');
		o = s.taboption('expert', form.Flag, 'telemetry', _('Telemetry')); o.default=o.enabled; o.rmempty = false; o.description = _('Collect data for health checks and decisions.');
		o = s.taboption('expert', form.Flag, 'history', _('History')); o.default=o.enabled; o.rmempty = false; o.description = _('Save events for review and rollback.');
		o = s.taboption('expert', form.Flag, 'failsafe', _('Failsafe')); o.default=o.enabled; o.rmempty = false; o.description = _('Required for new changes: when disabled, all new experiments, policy applications and dependency installation are blocked. Stop, rollback and restore remain available.');
		o = s.taboption('expert', form.Value, 'telemetry_interval', _('Fast telemetry interval (seconds)')); o.datatype='uinteger'; o.default='45'; o.description = _('How often to collect fast measurements.');
		o = s.taboption('expert', form.Value, 'deep_interval', _('Deep telemetry interval (seconds)')); o.datatype='uinteger'; o.default='600'; o.description = _('How often to collect deeper measurements.');
		let r = m.section(form.NamedSection, 'runtime', 'rill', _('Rill Runtime'), _('The Runtime is advisory only; Core retains all device access and authorization.'));
		o = r.option(form.Flag, 'enabled', _('Enable Runtime')); o.default=o.enabled; o.rmempty = false; o.description = _('Enable Rill. Performance Manager still checks safety and applies changes.');
		o = r.option(form.Value, 'binary', _('Generic Runtime binary')); o.default=''; o.placeholder='/usr/bin/rill-runtime'; o.description = _('Path to the external Rill program.');
		o = s.taboption('advanced', form.Flag, 'smart_rill_auto', _('Use Rill ranking in automatic modes')); o.default=o.enabled; o.rmempty = false; o.description = _('Let Rill rank eligible actions. Performance Manager still chooses and applies them.');
		o = s.taboption('expert', form.Value, 'min_validated_samples', _('Minimum validated samples')); o.datatype='uinteger'; o.default='8'; o.description = _('Validated samples needed before an action can be considered automatically.');
		o = s.taboption('expert', form.Value, 'min_confidence_conservative', _('Conservative minimum confidence (0–1 ratio)')); o.datatype='ufloat'; o.default='0.65'; o.description = _('Minimum confidence for conservative mode. 0.65 = 65%.');
		o = s.taboption('expert', form.Value, 'min_confidence_assisted', _('Assisted minimum confidence (0–1 ratio)')); o.datatype='ufloat'; o.default='0.75'; o.description = _('Minimum confidence for assisted mode. 0.75 = 75%.');
		o = s.taboption('expert', form.Value, 'performance_drift_threshold', _('Performance drift threshold (0–1 ratio)')); o.datatype='ufloat'; o.default='0.20'; o.description = _('Pause automatic Rill decisions when performance changes by more than this value. 0.20 = 20%.');
		o = s.taboption('expert', form.Value, 'action_cooldown_base_seconds', _('Action cooldown (seconds)')); o.datatype='uinteger'; o.default='600'; o.description = _('Minimum time between repeated applications of the same action.');
		/* Options that live in a tab which is not currently shown are treated
		 * as inactive by the generic save path and would be deleted on save.
		 * Retain every option so saving one tab preserves the other tabs. */
		[s, r, b].forEach(function(section) {
			(section.children || []).forEach(function(option) { option.retain = true; });
		});
		const rendered = m.render();
		const flagTitles = {
			'main.enabled': _('Enable Core'),
			'main.assisted_auto': _('Legacy assisted automation preference'),
			'main.telemetry': _('Telemetry'),
			'main.history': _('History'),
			'main.failsafe': _('Failsafe'),
			'runtime.enabled': _('Enable Runtime'),
			'main.smart_rill_auto': _('Use Rill ranking in automatic modes')
		};
		const annotateFlagLabels = function(node) {
			node.querySelectorAll('[data-field]').forEach(function(field) {
				const key = field.getAttribute('data-field').replace(/^cbid\.performance-manager\./, '');
				const title = flagTitles[key];
				const checkbox = field.querySelector('input[type="checkbox"]');
				if (title && checkbox) checkbox.setAttribute('aria-label', title);
			});
		};
		/* pu.page() already renders a .cbi-map container. Nesting the CBI map
		 * inside another .cbi-map makes LuCI's generic save walk call
		 * DOM.callClassMethod('save') on the outer wrapper first, which aborts
		 * before the real map is reached. Keep the visual container but let the
		 * inner map remain the only .cbi-map the framework saves. */
		const wrap = function(form) {
			const guideState = (data && data[1]) || {};
			const seenGuides = onboarding.parseSeen(guideState);
			const replayGuide = !!guideState.replay;
			const basicGuideSeen = onboarding.isSeen(seenGuides, onboarding.BASIC_GUIDE_ID);
			const settingsGuideSeen = onboarding.isSeen(seenGuides, onboarding.SETTINGS_GUIDE_ID);
			const settingsGuideVisible = !settingsGuideSeen && (replayGuide || !basicGuideSeen);
			const canPersistGuide = !m.readonly;
			const resetGuideButton = onboarding.hasDismissedGuide(seenGuides) && canPersistGuide ? E('button', {
				'class': 'btn cbi-button',
				'type': 'button',
				'data-pm-guide-reset': '1'
			}, [ _('Show beginner guide again') ]) : null;
			if (resetGuideButton) {
				resetGuideButton.addEventListener('click', function() {
					if (!canPersistGuide || resetGuideButton.disabled)
						return;
					const restore = pu.setBusy(resetGuideButton, _('Saving...'));
					onboarding.resetSeen(onboarding.BASIC_GUIDE_ID, seenGuides).then(function() {
						window.location.href = 'overview';
					}).catch(function(error) {
						restore();
						ui.addNotification(null, E('p', {}, [ _('Unable to save guide state: %s').format(error && error.message ? error.message : error) ]), 'error');
					});
				});
			}
			const dismissGuideButton = onboarding.dismissGuideButton({ visible: settingsGuideVisible, guideId: onboarding.SETTINGS_GUIDE_ID, seen: seenGuides, preserveReplay: true, replay: replayGuide, canPersist: canPersistGuide });
			const resetGuideField = resetGuideButton ? pu.field(_('Beginner guide'), resetGuideButton, _('Show the guide again on Overview, Authorization and endpoints, and Settings.')) : null;
			const authorization = (data && data[2] && data[2].authorization) || {};
			const authStatus = authorization.status || 'not-granted';
			const settingsGuideStatus = authStatus == 'active'
				? [ E('p', {}, [ _('Temporary authorization is active. PM starts controlled tests immediately within the granted scope, even outside the maintenance window; it expires automatically.') ]),
					E('a', { 'class': 'btn cbi-button', 'href': 'access' }, [ _('Review authorization') ]) ]
				: authStatus == 'paused'
				? [ E('p', {}, [ _('Authorization is paused. Resume it to let PM continue.') ]),
					E('a', { 'class': 'btn cbi-button cbi-button-action', 'href': 'access' }, [ _('Resume authorization') ]) ]
				: [ E('p', {}, [ _('To let PM start testing and tuning, the only decision is whether to authorize it in Authorization and endpoints.') ]),
					E('a', { 'class': 'btn cbi-button cbi-button-action', 'href': 'access' }, [ _('Go to authorization') ]) ];
			const settingsGuide = settingsGuideVisible ? E('div', { 'class': 'cbi-section pm-guide', 'data-pm-guide': 'settings' }, [
				E('div', { 'class': 'pm-guide-head' }, [
					E('h3', {}, [ _('Daily use: keep the defaults') ]),
					dismissGuideButton
				]),
				E('p', {}, [ _('Most people do not need to change anything on this page. Performance Manager already runs with the recommended configuration; the Advanced and Expert tabs are only for troubleshooting or special needs.') ]),
				...settingsGuideStatus
			]) : null;
			/* Saving and applying stay on LuCI's native footer buttons. Keep the
			 * inner CBI map as the only .cbi-map so the shell binds to it. */
			const componentCard = components.render(data && data[0], resetGuideField ? [ resetGuideField ] : []);
			const node = pu.page(_('Settings'), null, [ settingsGuide, componentCard, form ]);
			if (node && node.classList) {
				node.classList.remove('cbi-map');
				node.classList.add('pm-settings-page');
			}
			annotateFlagLabels(node);
			/* Native Save re-renders the CBI map, which drops our accessible
			 * checkbox names; restore them once the save promise resolves. */
			const saveMap = m.save.bind(m);
			m.save = function() {
				return saveMap.apply(null, arguments).then(function(result) {
					annotateFlagLabels(node);
					return result;
				});
			};
			return node;
		};
		if (rendered && typeof rendered.then === 'function') return rendered.then(wrap);
		return wrap(rendered);
	}
});
