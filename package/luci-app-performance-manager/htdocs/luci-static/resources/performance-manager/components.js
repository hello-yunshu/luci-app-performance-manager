'use strict';
'require baseclass';
'require ui';
'require performance-manager.api as pm';
'require performance-manager.ui as pu';
'require performance-manager.labels as labels';

function managerStatus() {
	return Promise.all([
		Promise.resolve().then(function() { return pm.runtimeManagerStatus(); }).catch(function(error) { return { _loadError: error }; }),
		Promise.resolve().then(function() { return pm.rill(); }).catch(function(error) { return { _loadError: error }; })
	]).then(function(results) { return { manager: results[0], rill: results[1] }; });
}

function rpcTimeout(call) {
	const env = (typeof L !== 'undefined' && L && L.env) ? L.env : null;
	const previous = env ? env.rpctimeout : undefined;
	if (!env || previous === 120) return Promise.resolve().then(call);
	env.rpctimeout = 120;
	return Promise.resolve().then(call).finally(function() { env.rpctimeout = previous; });
}

return baseclass.extend({
	load: managerStatus,
	render: function(initial, extraActions) {
		let state = initial || {};
		let extraActionFields = Array.isArray(extraActions) ? extraActions.filter(Boolean) : [];
		let running = false;
		let cardNode = null;
		let mutationButtons = [];
		function renderCurrent() {
			const manager = state.manager || {};
			const rill = state.rill || {};
			mutationButtons = [];
			const available = manager.ok === true && !manager._loadError;
			const supported = available && manager.supported !== false;
			const busy = running || manager.busy === true;
			const legacyPreview = available && (manager.channel === 'legacy-preview' || manager.channel === 'preview' || manager.package === 'rill-runtime-preview' || manager.legacyPreviewInstalled === true);
			const handshakeCompatible = rill.compatibility === 'compatible';
			const managerCompatible = manager.compatible === true || (manager.compatible === false && handshakeCompatible);
			const runtimeConflict = available && (legacyPreview || manager.channel === 'unknown' || (manager.installed === true && manager.compatible === false && !handshakeCompatible));
			const actions = [];
			const updatePending = available ? labels.managerUpdatePending(manager) : null;
			const statusRows = available ? pu.kv([
				[_('OpenWrt release'), manager.release || _('Unknown')],
				[_('Package architecture'), manager.architecture || _('Unknown')],
				[_('Rill Runtime package'), legacyPreview ? 'rill-runtime-preview' : (manager.package || (manager.installed ? 'rill-runtime' : handshakeCompatible ? _('Unknown') : _('Not installed')))],
				[_('Rill Runtime version'), (manager.version && /^[0-9][0-9A-Za-z.+~_-]{0,39}$/.test(manager.version) ? manager.version : null) || (handshakeCompatible && rill.rillVersion) || _('Unknown')],
				[_('Runtime channel'), manager.channel || _('Unknown')],
				[_('Runtime compatibility'), managerCompatible ? pu.badge(_('Compatible'), 'success') : manager.compatible === false ? pu.badge(_('Needs attention'), 'warning') : pu.badge(_('Unknown'))],
				[_('Package updates'), updatePending === true ? pu.badge(_('Update available'), 'info') : updatePending === false ? pu.badge(_('Up to date'), 'success') : pu.badge(_('Not checked'))]
			]) : null;
			function refresh() {
				return managerStatus().then(function(next) {
					state = next;
					const replacement = renderCurrent();
					if (cardNode && cardNode.parentNode) cardNode.replaceWith(replacement);
					cardNode = replacement;
				});
			}
			function run(action, packageName, button) {
				if (running) return;
				running = true;
				if (button) pu.setBusy(button, action === 'refresh' ? _('Refreshing package indexes...') : _('Working...'));
				mutationButtons.forEach(function(control) { control.disabled = true; });
				const call = action === 'refresh' ? pm.runtimeManagerRefresh :
					action === 'install' ? function() { return pm.runtimeManagerInstall(packageName); } :
					action === 'repair' ? function() { return pm.runtimeManagerRepair(packageName); } :
					function() { return pm.runtimeManagerUpdate(packageName); };
				rpcTimeout(call).then(function(result) {
					if (!result || result.ok === false) throw new Error(result && (result.errorCode || result.error || result.reason) || _('Package action failed.'));
					ui.addNotification(null, E('p', {}, [ labels.managerActionOutcome(action) ]));
				}).catch(function(error) {
					ui.addNotification(null, E('p', {}, [ _('Package operation result is uncertain: %s. Check the component status before retrying.').format(labels.errorSummary(error)) ]), 'warning');
				}).then(function() {
					return managerStatus().then(function(next) {
						state = next;
						running = !!(next.manager && next.manager.busy === true);
						const replacement = renderCurrent();
						if (cardNode && cardNode.parentNode) cardNode.replaceWith(replacement);
						cardNode = replacement;
					});
				}).catch(function(error) {
					ui.addNotification(null, E('p', {}, [ _('Package manager status could not be verified: %s. Do not retry until status is available.').format(labels.errorSummary(error)) ]), 'error');
				});
			}
			function addAction(label, action, packageName, help) {
				const button = E('button', { 'class': 'btn cbi-button cbi-button-action', 'type': 'button', 'disabled': busy || !supported }, [ label ]);
				mutationButtons.push(button);
				button.addEventListener('click', function() { run(action, packageName, button); });
				actions.push(pu.field(label, button, help));
			}
			const statusButton = E('button', { 'class': 'btn cbi-button pm-component-check', 'type': 'button', 'data-pm-readonly-allow': 'true' }, [ available ? _('Refresh component status') : _('Retry status') ]);
			statusButton.addEventListener('click', function() { refresh(); });
			actions.push(pu.field(_('Component status'), statusButton, _('Read installed versions and runtime compatibility without refreshing the package index.')));
			const refreshButton = E('button', { 'class': 'btn cbi-button pm-component-check', 'type': 'button', 'disabled': busy || !supported }, [ _('Check for updates') ]);
			mutationButtons.push(refreshButton);
			refreshButton.addEventListener('click', function() { run('refresh', null, refreshButton); });
			actions.push(pu.field(_('Package index'), refreshButton, _('Refreshes the trusted feed index, then reports whether an update is available.')));
			let warning = null;
			const previewConflict = legacyPreview;
			if (!available) {
				warning = pu.note(_('Component manager status is unavailable. Retry the status check before changing packages.'), 'warning');
			} else if (manager.supported === false) {
				warning = pu.note(_('Package management for Rill Runtime is unavailable on this platform.'), 'warning');
			} else if (previewConflict) {
				warning = pu.note(_('The installed Preview Runtime is left untouched. Back up Performance Manager data and check other package consumers before migrating it in System > Software.'), 'warning');
			} else if (manager.compatible === false && manager.installed === true && !handshakeCompatible) {
				warning = pu.note(_('An incompatible Rill Runtime is installed. Resolve that package conflict before changing Runtime packages.'), 'warning');
			} else if (manager.errorCode === 'feed-not-configured') {
				warning = pu.note(labels.errorSummary(manager.errorCode), 'warning');
			} else if (manager.installed !== true) {
				warning = pu.note(_('Rill Runtime is not installed. Install it to enable Rill decisions.'), 'warning');
			}
			if (available && !runtimeConflict && !busy) {
				if (manager.supported === true && manager.installed !== true)
					addAction(_('Install Rill Runtime'), 'install', 'rill-runtime', _('Installs the shared Runtime package for this release and architecture.'));
				if (manager.supported === true && manager.runtimeUpdateAvailable === true)
					addAction(_('Update Rill Runtime'), 'update', 'rill-runtime', _('Updates only a compatible Stable Runtime; Preview installs are never replaced.'));
				if (manager.repairAvailable === true)
					addAction(_('Repair Rill Runtime'), 'repair', 'rill-runtime', _('Reinstalls the same Stable package when its executable is missing; the version does not change.'));
				if (manager.pmUpdateAvailable === true)
					addAction(_('Update Performance Manager'), 'update', 'luci-app-performance-manager-all', _('Installs the newer Performance Manager package from the unified feed.'));
			}
			const content = [];
			if (warning) content.push(warning);
			if (statusRows) content.push(statusRows);
			content.push(E('div', { 'class': 'pm-package-actions' }, actions.concat(extraActionFields)));
			cardNode = pu.card(_('System components'), E('div', {}, content));
			return cardNode;
		}
		return renderCurrent();
	}
});
