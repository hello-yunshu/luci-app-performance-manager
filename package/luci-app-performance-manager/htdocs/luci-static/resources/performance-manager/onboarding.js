'use strict';
'require uci';
'require rpc';
'require baseclass';
'require ui';
'require performance-manager.ui as pu';
'require performance-manager.labels as labels';

var ONBOARDING_CONFIG = 'performance-manager';
var ONBOARDING_SECTION = 'onboarding';
var ONBOARDING_OPTION = 'seen';
var ONBOARDING_REPLAY_OPTION = 'replay';
var BASIC_GUIDE_ID = 'basic';
var ACCESS_GUIDE_ID = 'page:access';
var SETTINGS_GUIDE_ID = 'page:settings';
var PAGE_GUIDE_IDS = [ ACCESS_GUIDE_ID, SETTINGS_GUIDE_ID ];

var callApplyUci = rpc.declare({ object: 'uci', method: 'apply', params: [ 'timeout', 'rollback' ], reject: true });
var callConfirmUci = rpc.declare({ object: 'uci', method: 'confirm', reject: true });

function parseSeen(value) {
	if (value && typeof value === 'object' && !Array.isArray(value)) {
		if (value._loadError)
			return [];
		value = value.seen;
	}
	if (Array.isArray(value))
		return value.map(function(id) { return String(id).trim(); }).filter(Boolean);
	return String(value || '').split(/[\s,]+/).filter(Boolean);
}

function isSeen(seen, id) {
	return parseSeen(seen).indexOf(id) >= 0;
}

function readState() {
	return uci.load(ONBOARDING_CONFIG).then(function() {
		var seen = uci.get(ONBOARDING_CONFIG, ONBOARDING_SECTION, ONBOARDING_OPTION) || '';
		var replay = uci.get(ONBOARDING_CONFIG, ONBOARDING_SECTION, ONBOARDING_REPLAY_OPTION) || '';
		return {
			seen: parseSeen(seen),
			replay: String(replay).trim() === '1'
		};
	}).catch(function(error) {
		console.error('performance-manager: onboarding state load failed', error);
		return { seen: [], replay: false };
	});
}

function isUciNoData(error) {
	var message = error && error.message ? error.message : String(error);
	return error === 5 || /\bubus code 5\b/.test(message) || /No data|未收到数据/.test(message);
}

function applyAndConfirm() {
	/* uci.apply() resolves before its delayed confirm timer; confirm here so a
	 * page reload cannot leave the router to roll the saved guide state back. */
	return callApplyUci(30, true).then(function(code) {
		if (code === 5) return false;
		if (code !== 0) throw new Error(_('Unable to verify the applied configuration. Reload and try again.'));
		return callConfirmUci().then(function(confirmCode) {
			if (confirmCode !== 0) throw new Error(_('Unable to verify the applied configuration. Reload and try again.'));
			return true;
		});
	}, function(error) {
		if (isUciNoData(error)) return false;
		throw error;
	});
}

var pendingSave = null;

function persistState(seen, replay) {
	if (pendingSave)
		return pendingSave;
	var values = parseSeen(seen);
	var replayActive = !!replay;
	var operation = uci.load(ONBOARDING_CONFIG).then(function() {
		var section = uci.get(ONBOARDING_CONFIG, ONBOARDING_SECTION);
		var sid = ONBOARDING_SECTION;
		if (!section)
			sid = uci.add(ONBOARDING_CONFIG, 'guide', ONBOARDING_SECTION) || ONBOARDING_SECTION;
		if (values.length)
			uci.set(ONBOARDING_CONFIG, sid, ONBOARDING_OPTION, values.join(','));
		else
			uci.unset(ONBOARDING_CONFIG, sid, ONBOARDING_OPTION);
		if (replayActive)
			uci.set(ONBOARDING_CONFIG, sid, ONBOARDING_REPLAY_OPTION, '1');
		else
			uci.unset(ONBOARDING_CONFIG, sid, ONBOARDING_REPLAY_OPTION);
		return uci.save().then(applyAndConfirm);
	});
	pendingSave = operation.then(function(result) {
		pendingSave = null;
		return result;
	}, function(error) {
		pendingSave = null;
		throw error;
	});
	return pendingSave;
}

function markSeen(id, currentlySeen, options) {
	var ids = parseSeen(currentlySeen);
	if (ids.indexOf(id) < 0)
		ids.push(id);
	var opts = options || {};
	if (opts.preserveReplay)
		return persistState(ids, !!opts.replay);
	return persistState(ids, false);
}

function resetSeen(id, currentlySeen) {
	var ids = parseSeen(currentlySeen).filter(function(item) {
		if (item == id)
			return false;
		if (id == BASIC_GUIDE_ID && PAGE_GUIDE_IDS.indexOf(item) >= 0)
			return false;
		return true;
	});
	return persistState(ids, true);
}

function hasDismissedGuide(seen) {
	var ids = parseSeen(seen);
	if (ids.indexOf(BASIC_GUIDE_ID) >= 0)
		return true;
	return PAGE_GUIDE_IDS.some(function(id) { return ids.indexOf(id) >= 0; });
}

/* Shared "Hide guide" button for the overview, access and settings guides.
 * `visible: false` returns null so views can inline the call. */
function dismissGuideButton(options) {
	var opts = options || {};
	if (opts.visible === false)
		return null;
	var button = E('button', {
		'class': 'btn cbi-button',
		'type': 'button',
		'data-pm-guide-dismiss': '1'
	}, [ _('Hide guide') ]);
	if (!opts.canPersist)
		button.disabled = true;
	button.addEventListener('click', function() {
		if (!opts.canPersist || button.disabled)
			return;
		var restore = pu.setBusy(button, _('Saving...'));
		var args = [ opts.guideId, opts.seen ];
		if (opts.preserveReplay)
			args.push({ preserveReplay: true, replay: !!opts.replay });
		markSeen.apply(null, args).then(function() {
			window.location.reload();
		}).catch(function(error) {
			restore();
			ui.addNotification(null, E('p', {}, [ _('Unable to save guide state: %s').format(labels.errorSummary(error)) ]), 'error');
		});
	});
	return button;
}

return baseclass.extend({
	BASIC_GUIDE_ID: BASIC_GUIDE_ID,
	ACCESS_GUIDE_ID: ACCESS_GUIDE_ID,
	SETTINGS_GUIDE_ID: SETTINGS_GUIDE_ID,
	parseSeen: parseSeen,
	isSeen: isSeen,
	readState: readState,
	markSeen: markSeen,
	resetSeen: resetSeen,
	hasDismissedGuide: hasDismissedGuide,
	dismissGuideButton: dismissGuideButton
});
