'use strict';
'require baseclass';
'require ui';
'require performance-manager.api as pm';
'require performance-manager.labels as labels';

var FOOTER_VERSION = '@PKG_FULL_VERSION@';

var FOOTER_OPTIONS = {
	project: _('Performance Manager'),
	repoUrl: 'https://github.com/hello-yunshu/luci-app-performance-manager'
};

function ensureStyles() {
	if (typeof document === 'undefined' || !document.head) return;
	if (!document.querySelector('link[data-performance-manager-style]')) {
		const link = document.createElement('link');
		link.rel = 'stylesheet';
		link.dataset.performanceManagerStyle = 'true';
		link.href = ((typeof L !== 'undefined' && L.resource) ? L.resource('performance-manager/ui.css') : '/luci-static/resources/performance-manager/ui.css') + '?ui=pm-routes-1.1.7-r6';
		document.head.appendChild(link);
	}

}

function footerSeparator(extraClass) {
	var className = 'ys-tool-footer-separator';
	if (extraClass)
		className += ' ' + extraClass;
	return E('span', { 'class': className }, '\u00a0·\u00a0');
}

function footerIcon(name) {
	if (typeof document === 'undefined' || !document.createElementNS)
		return null;
	var svgNS = 'http://www.w3.org/2000/svg';
	var svg = document.createElementNS(svgNS, 'svg');
	var path = document.createElementNS(svgNS, 'path');
	svg.setAttribute('class', 'ys-tool-footer-link-icon ' + name);
	svg.setAttribute('viewBox', '0 0 24 24');
	svg.setAttribute('width', '14');
	svg.setAttribute('height', '14');
	svg.setAttribute('aria-hidden', 'true');
	svg.setAttribute('focusable', 'false');
	svg.setAttribute('style', 'width:1em;height:1em;max-width:1em;max-height:1em;display:inline-block;flex:0 0 auto;vertical-align:-0.125em');
	if (name === 'github') {
		path.setAttribute('fill', 'currentColor');
		path.setAttribute('d', 'M12 2C6.48 2 2 6.58 2 12.26c0 4.53 2.87 8.37 6.84 9.73.5.09.68-.22.68-.49v-1.9c-2.78.62-3.37-1.22-3.37-1.22-.45-1.19-1.11-1.5-1.11-1.5-.91-.64.07-.63.07-.63 1 .07 1.53 1.06 1.53 1.06.9 1.57 2.35 1.12 2.92.86.09-.67.35-1.12.63-1.38-2.22-.26-4.56-1.14-4.56-5.07 0-1.12.39-2.03 1.03-2.75-.1-.26-.45-1.3.1-2.71 0 0 .84-.28 2.75 1.05A9.36 9.36 0 0 1 12 6.97c.85 0 1.71.12 2.51.34 1.91-1.33 2.75-1.05 2.75-1.05.55 1.41.2 2.45.1 2.71.64.72 1.03 1.63 1.03 2.75 0 3.94-2.34 4.8-4.57 5.06.36.32.68.94.68 1.9v2.82c0 .27.18.59.69.49A10.24 10.24 0 0 0 22 12.26C22 6.58 17.52 2 12 2z');
	} else if (name === 'x') {
		path.setAttribute('fill', 'currentColor');
		path.setAttribute('d', 'M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231 5.451-6.231zm-1.161 17.52h1.833L7.084 4.126H5.117L17.083 19.77z');
	} else {
		return null;
	}
	svg.appendChild(path);
	return svg;
}

function footerLink(href, label, icon) {
	var children = [];
	var iconNode = icon ? footerIcon(icon) : null;
	if (iconNode)
		children.push(iconNode);
	children.push(E('span', { 'class': 'ys-tool-footer-link-label' }, label));
	return E('a', {
		'class': 'ys-tool-footer-link' + (icon ? ' ' + icon : ''),
		'href': href,
		'target': '_blank',
		'rel': 'noopener noreferrer'
	}, children);
}

function footerVersion(version) {
	var value = version && version !== '-' ? version : FOOTER_VERSION;
	if (!value || value === '-' || value.charAt(0) === '@')
		return '';
	return /^v/i.test(value) ? value : 'v' + value;
}

function renderFooter(options) {
	options = options || {};
	var project = options.project || FOOTER_OPTIONS.project;
	var version = footerVersion(options.version);
	var repoUrl = options.repoUrl || FOOTER_OPTIONS.repoUrl;
	return E('div', { 'class': 'ys-tool-footer' }, [
		E('div', { 'class': 'ys-tool-footer-brand' }, [
			E('span', { 'class': 'ys-tool-footer-mark' }, '云云舒'),
			footerSeparator('ys-tool-footer-title-separator'),
			E('span', { 'class': 'ys-tool-footer-title' }, project),
			version ? footerSeparator('ys-tool-footer-version-separator') : '',
			version ? E('span', { 'class': 'ys-tool-footer-version' }, version) : ''
		]),
		E('div', { 'class': 'ys-tool-footer-links' }, [
			E('span', { 'class': 'ys-tool-footer-project-link' }, footerLink(repoUrl, _('Project'))),
			footerSeparator('ys-tool-footer-project-separator'),
			footerLink('https://github.com/hello-yunshu', 'GitHub', 'github'),
			footerSeparator(),
			footerLink('https://x.com/yunyunyshu', '@云云舒', 'x')
		])
	]);
}

function appendFooter(node, options) {
	ensureStyles();
	if (node)
		node.appendChild(renderFooter(options));
	return node;
}

function renderWithFooter(rendered, options) {
	return Promise.resolve(rendered).then(function(node) {
		return appendFooter(node, options);
	});
}

function badge(text, kind) {
	const tone = ({ success: 'success', warning: 'warning', danger: 'important', neutral: '' })[kind || 'neutral'] || '';
	return E('span', {
		'class': ('label ' + tone).trim(),
		'role': 'status',
		'aria-label': text
	}, [ text ]);
}

function readOnlyView() {
	return typeof L !== 'undefined' && typeof L.hasViewPermission === 'function' && L.hasViewPermission() === false;
}

function applyReadOnly(root) {
	if (!readOnlyView() || !root || !root.querySelectorAll) return;
	root.querySelectorAll('button, input, select, textarea').forEach(function(control) {
		if (control.hasAttribute('data-pm-readonly-allow')) return;
		control.disabled = true;
		control.setAttribute('aria-disabled', 'true');
	});
}

function observeReadOnly(root) {
	if (!readOnlyView()) return;
	applyReadOnly(root);
	if (typeof MutationObserver === 'undefined') return;
	const observer = new MutationObserver(function(records) {
		for (const record of records) {
			if (record.type === 'attributes') {
				const target = record.target;
				if (target && target.nodeType === 1 && target.matches &&
					target.matches('button, input, select, textarea') &&
					!target.hasAttribute('data-pm-readonly-allow') && target.disabled === false) {
					target.disabled = true;
					target.setAttribute('aria-disabled', 'true');
				}
				continue;
			}
			for (const node of record.addedNodes) {
				if (node.nodeType !== 1) continue;
				if (node.matches && node.matches('button, input, select, textarea') &&
					!node.hasAttribute('data-pm-readonly-allow')) {
					node.disabled = true;
					node.setAttribute('aria-disabled', 'true');
				}
				applyReadOnly(node);
			}
		}
	});
	observer.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: [ 'disabled' ] });
}

function page(title, description, content) {
	ensureStyles();
	const body = (Array.isArray(content) ? content : [ content ]).filter(function(node) { return node != null; });
	const header = [ E('h2', { 'name': 'content' }, [ title ]) ];
	if (description)
		header.push(E('p', { 'class': 'cbi-map-descr' }, [ description ]));
	const nodes = [];
	if (readOnlyView())
		nodes.push(note(_('Read-only view: status and history are available. Ask an administrator to change authorization, settings, tests or recovery actions.'), 'info'));
	const root = E('div', { 'class': 'cbi-map pm-page', 'data-pm-view': '1' }, [
		...header,
		...nodes,
		...body,
		renderFooter(FOOTER_OPTIONS)
	]);
	observeReadOnly(root);
	return root;
}

// LuCI instantiates every required module. A view constructor mounts into
// #view immediately, so expert tools loaded by optimize must be plain modules.
function embeddedExpert() {
	const path = L.env && L.env.dispatchpath;
	return Array.isArray(path) && path.slice(-2).join('/') == 'performance-manager/optimize';
}

function expertModule(view, methods) {
	return (embeddedExpert() ? baseclass : view).extend(methods);
}

function expertPage(title, description, content) {
	if (!embeddedExpert()) {
		// Preserve standalone links from earlier releases.
		return page(title, description, content);
	}
	const body = description ? [ E('p', { 'class': 'cbi-map-descr' }, [ description ]) ] : [];
	return E('div', { 'class': 'pm-tool-content' }, body.concat(content));
}

function expertTabs(policy) {
	const tabs = [
		[ 'policy', _('Smart policy') ], [ 'benchmark', _('Performance test') ],
		[ 'capabilities', _('Capabilities') ], [ 'rill', _('Rill decisions') ],
		[ 'advanced', _('Advanced') ]
	];
	const items = [], panels = [], links = [];
	function load(index) {
		const panel = panels[index];
		if (index == 0 || panel.firstChild) return;
		panel.setAttribute('aria-busy', 'true');
		panel.replaceChildren(E('p', { 'role': 'status' }, [ _('Loading...') ]));
		L.require('view.performance-manager.' + tabs[index][0]).then(function(tool) {
			return tool.load().then(function(data) { return tool.render(data); });
		}).then(function(body) {
			applyReadOnly(body);
			panel.replaceChildren(body);
		}).catch(function(error) {
			console.error('performance-manager: expert tool load failed', error);
			const retry = E('button', { 'class': 'btn cbi-button', 'type': 'button', 'data-pm-readonly-allow': 'true' }, [ _('Retry') ]);
			retry.addEventListener('click', function() {
				panel.replaceChildren();
				load(index);
			});
			panel.replaceChildren(note(_('Unable to load this page. Retry; if it keeps failing, check the service log.'), 'warning'), retry);
		}).finally(function() { panel.setAttribute('aria-busy', 'false'); });
	}
	function select(index) {
		items.forEach(function(item, i) {
			const active = i == index;
			item.setAttribute('class', active ? 'cbi-tab' : 'cbi-tab-disabled');
			links[i].setAttribute('aria-selected', String(active));
			links[i].setAttribute('tabindex', active ? '0' : '-1');
			panels[i].hidden = !active;
		});
		load(index);
	}
	tabs.forEach(function(tab, index) {
		const id = 'pm-tool-' + tab[0];
		const link = E('a', { 'id': id + '-tab', 'href': '#' + id, 'role': 'tab', 'aria-controls': id }, [ tab[1] ]);
		link.addEventListener('click', function(event) {
			event.preventDefault();
			select(index);
		});
		link.addEventListener('keydown', function(event) {
			const next = { ArrowRight: (index + 1) % tabs.length, ArrowLeft: (index + tabs.length - 1) % tabs.length,
				Home: 0, End: tabs.length - 1, ' ': index }[event.key];
			if (next == null) return;
			event.preventDefault();
			select(next);
			links[next].focus();
		});
		links.push(link);
		items.push(E('li', { 'role': 'presentation' }, [ link ]));
		panels.push(E('div', { 'id': id, 'role': 'tabpanel', 'aria-labelledby': id + '-tab', 'tabindex': '0' },
			index == 0 ? policy : []));
	});
	select(0);
	return E('div', { 'class': 'pm-expert-tabs' }, [
		E('div', { 'class': 'pm-expert-nav' }, [
			E('ul', { 'class': 'cbi-tabmenu', 'role': 'tablist', 'aria-label': _('Expert tools') }, items)
		]),
		...panels
	]);
}

function card(title, body) {
	return E('div', { 'class': 'cbi-section' }, [ E('h3', {}, [ title ]), body ]);
}

function kv(rows) {
	return E('div', { 'class': 'pm-facts' }, rows.map(function(r) {
		const value = r[1] == null ? '—' : (typeof r[1] === 'string' || typeof r[1] === 'number' ? String(r[1]) : r[1]);
		return E('div', { 'class': 'cbi-value' }, [
			E('label', { 'class': 'cbi-value-title' }, [ r[0] ]),
			E('div', { 'class': 'cbi-value-field' }, [ value ])
		]);
	}));
}

function copyText(text) {
	if (typeof navigator !== 'undefined' && navigator.clipboard && navigator.clipboard.writeText)
		return navigator.clipboard.writeText(text).catch(function() { return copyTextFallback(text); });
	return copyTextFallback(text);
}

function copyTextFallback(text) {
	return Promise.resolve().then(function() {
		const area = E('textarea', { 'class': 'pm-copy-source' }, [ text ]);
		document.body.appendChild(area);
		try {
			area.select();
			if (!document.execCommand('copy'))
				throw new Error('copy rejected');
			return true;
		} finally {
			document.body.removeChild(area);
		}
	});
}

function copyButton(text, label, extraClass) {
	const defaultLabel = label || _('Copy');
	const button = E('button', {
		'class': 'cbi-button' + (extraClass ? ' ' + extraClass : ''),
		'type': 'button',
		'aria-label': _('Copy technical details')
	}, [ defaultLabel ]);
	if (button && typeof button.addEventListener === 'function') button.addEventListener('click', function() {
		copyText(text).then(function() {
			button.textContent = _('Copied');
			if (typeof window !== 'undefined') window.setTimeout(function() { button.textContent = defaultLabel; }, 1500);
		}).catch(function() {
			button.textContent = _('Copy failed');
			if (typeof window !== 'undefined') window.setTimeout(function() { button.textContent = defaultLabel; }, 1500);
		});
	});
	return button;
}

function jsonBox(obj, label) {
	const raw = JSON.stringify(obj, null, 2);
	return E('details', { 'class': 'pm-disclosure pm-tech-details' }, [
		E('summary', {}, [ label || _('Raw JSON') ]),
		E('div', { 'class': 'pm-tech-panel' }, [
			E('pre', { 'class': 'pm-tech-pre' }, [ raw ]),
			copyButton(raw, _('Copy'), 'pm-tech-copy')
		])
	]);
}

function grid(items) {
	return E('div', { 'class': 'pm-grid' }, items);
}

function toolbar(items) {
	return E('div', { 'class': 'ys-actions' }, items);
}

function note(text, kind) {
	const tone = ({ success: 'success', warning: 'warning', danger: 'danger', info: 'info' })[kind || 'info'] || 'info';
	return E('div', { 'class': 'alert-message pm-note ' + tone, 'role': 'status' }, [ text ]);
}

function field(label, control, help) {
	var fieldContent = [ control ];
	if (help)
		fieldContent.push(E('div', { 'class': 'cbi-value-description' }, [ help ]));

	return E('div', { 'class': 'cbi-value' }, [
		E('label', { 'class': 'cbi-value-title' }, [ label ]),
		E('div', { 'class': 'cbi-value-field' }, fieldContent)
	]);
}

function inset(title, body, kind) {
	const alertKind = ({ warning: 'warning', danger: 'danger', info: 'info', success: 'success' })[kind];
	const attrs = { 'class': alertKind ? 'alert-message ' + alertKind : 'cbi-section' };
	if (alertKind)
		attrs.role = 'status';
	return E('div', attrs, [
		title ? E(alertKind ? 'h3' : 'h4', {}, [ title ]) : null,
		body
	]);
}

function tableWrap(table) {
	return table;
}

function setBusy(button, busyLabel) {
	const original = button.textContent;
	button.disabled = true;
	button.setAttribute('aria-busy', 'true');
	button.classList.add('pm-button--busy');
	button.replaceChildren(busyLabel || _('Working...'));
	return function() {
		button.disabled = false;
		button.removeAttribute('aria-busy');
		button.classList.remove('pm-button--busy');
		button.replaceChildren(original);
		/* Busy restoration must not re-enable a control in a read-only view. */
		applyReadOnly(button.parentNode || button);
	};
}

function planRequestId() {
	return 'luci-verified-plan-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 12);
}

function planValue(value) {
	if (value == null || value === '') return _('Not provided');
	if (Array.isArray(value)) return value.map(planValue).join(', ');
	if (typeof value === 'object') return JSON.stringify(value);
	return String(value);
}

function verifiedPlanCard(plan, options) {
	options = options || {};
	const status = plan.status || 'unknown';
	const statusLabels = {
		awaiting_approval: _('Awaiting approval'), approved: _('Approved'), applied: _('Applied'),
		rejected: _('Rejected'), restored: _('Restored'), expired: _('Expired'),
		invalidated: _('Invalidated'), failed: _('Failed'), restoring: _('Restoring')
	};
	const evidence = plan.evidence || {};
	const provider = plan.provider || {};
	const previous = provider.before;
	const candidate = provider.candidate;
	const rows = [
		[_('Action'), labels.actionName(plan.actionId)],
		[_('Change'), previous == null && candidate == null ? _('See technical details') :
			E('span', { 'class': 'pm-plan-change' }, [
				E('code', {}, [ planValue(previous) ]), ' → ', E('code', {}, [ planValue(candidate) ])
			])],
		[_('Target'), labels.target(plan.targetRef || provider.resource)],
		[_('Evaluation path'), labels.path(plan.evaluationPath)],
		[_('Measured reward'), typeof evidence.reward == 'number' ? evidence.reward.toFixed(4) : '—'],
		[_('Latency p95'), evidence.controlLatencyP95Ms != null && evidence.candidateLatencyP95Ms != null
			? '%s ms → %s ms'.format(planValue(evidence.controlLatencyP95Ms), planValue(evidence.candidateLatencyP95Ms)) : '—'],
		[_('Evidence'), evidence.benchmarkSessionId || '—'],
		[_('Safety'), _('Core revalidates authorization, environment, ownership, provider value and health before applying. Rollback restores the exact captured value only while PM still owns it.')],
		[_('Rollback condition'), plan.rollback == 'restore exact captured provider value if current value remains PM-owned'
			? _('Restore the exact captured value if PM still owns the current setting; otherwise preserve external changes and refuse stale rollback.')
			: (plan.rollback || _('External changes are preserved; stale rollback is refused.'))]
	];
	const body = E('div', {}, [
		badge(statusLabels[status] || _('Unknown'), status == 'applied' ? 'success' : status == 'awaiting_approval' || status == 'approved' ? 'warning' : 'neutral'),
		kv(rows),
		jsonBox({ planId: plan.planId, contentDigest: plan.contentDigest, revision: plan.revision,
			reason: plan.reason, transactionId: plan.transactionId, risk: plan.risk,
			approval: plan.approval, result: plan.result }, _('Plan details'))
	]);
	let cardReplaced = false;
	let liveRegion = null;
	if (typeof document !== 'undefined' && document.createElement) {
		liveRegion = document.createElement('p');
		liveRegion.className = 'pm-visually-hidden pm-plan-status-announcement';
		liveRegion.setAttribute('role', 'status');
		liveRegion.setAttribute('aria-live', 'polite');
		liveRegion.setAttribute('aria-atomic', 'true');
	}
	function send(button, call, operation) {
		const restore = setBusy(button, _('Working...'));
		Promise.resolve().then(call).then(function(result) {
			let planReplaced = false;
			if (!result || result.ok !== true) {
				const details = [ E('p', {}, [ _('Plan update failed: %s').format(labels.errorSummary(result)) ]) ];
				if (result) details.push(jsonBox(result, _('Technical details')));
				ui.addNotification(null, E('div', {}, details), 'error');
				/* A failed restore increments the plan revision and records the
				 * failed request. Replace stale actions from the authoritative
				 * response so a retry uses the new revision and request ID. */
				if (result && result.plan && result.plan.planId == plan.planId && result.plan.contentDigest) {
					cardReplaced = true;
					planReplaced = true;
					const nextCard = verifiedPlanCard(result.plan, options);
					const heading = nextCard.querySelector('h3');
					if (heading) {
						heading.tabIndex = -1;
						heading.setAttribute('data-pm-plan-heading', result.plan.planId);
					}
					root.replaceWith(nextCard);
					if (heading && typeof heading.focus === 'function') heading.focus({ preventScroll: true });
				}
			} else {
				let message = _('Plan applied after verification.'), tone = 'success';
				const transactionState = result.transaction && result.transaction.state;
				if (operation == 'restore') message = _('Previous settings restored and verified.');
				else if (operation == 'reject') message = _('Plan rejected.');
				else if (result.awaitingConfirm === true || transactionState === 'awaiting_confirm') {
					message = _('The plan is temporary while safety checks finish. It will be restored if the checks fail.');
					tone = 'warning';
				} else if (operation != 'apply' && !(result.plan && result.plan.status == 'applied' &&
					(transactionState === 'committed' || (result.idempotent === true && !result.transaction)))) {
					message = _('The plan request returned, but its committed state could not be verified. Refresh the page before trying again.');
					tone = 'warning';
				}
				ui.addNotification(null, E('p', {}, [ message ]), tone);
				/* Replace this card from the authoritative Core response instead
				 * of forcing a full document reload.  A reload can race LuCI's
				 * unsaved-change handling and leave the old awaiting/approved
				 * actions on screen even though Core already applied the plan. */
				if (result.plan && result.plan.planId == plan.planId && result.plan.contentDigest) {
					cardReplaced = true;
					const nextCard = verifiedPlanCard(result.plan, options);
					const heading = nextCard.querySelector('h3');
					if (heading) {
						heading.tabIndex = -1;
						heading.setAttribute('data-pm-plan-heading', result.plan.planId);
					}
					if (liveRegion) {
						const nextStatus = statusLabels[result.plan.status] || _('Unknown');
						liveRegion.textContent = _('Plan status updated: %s').format(nextStatus);
						nextCard.insertBefore(liveRegion, nextCard.firstChild);
					}
					root.replaceWith(nextCard);
					if (heading && typeof heading.focus === 'function') heading.focus({ preventScroll: true });
				}
			}
			if (!planReplaced && !cardReplaced && typeof options.onChange == 'function') options.onChange(result);
		}).catch(function(error) {
			ui.addNotification(null, E('p', {}, [ _('Plan update failed: %s').format(labels.errorSummary(error)) ]), 'error');
			if (!cardReplaced && typeof options.onChange == 'function') options.onChange(null, error);
		}).finally(function() { if (!cardReplaced) restore(); });
	}
	if (status == 'awaiting_approval') {
		const approve = E('button', { 'class': 'btn cbi-button cbi-button-action', type: 'button' },
			[ _('Approve and apply verified plan') ]);
		const reject = E('button', { 'class': 'btn cbi-button cbi-button-negative', type: 'button' }, [ _('Reject plan') ]);
		approve.addEventListener('click', function() {
			send(approve, function() {
				return pm.verifiedPlanApprove(plan.planId, plan.contentDigest, plan.revision, planRequestId()).then(function(approved) {
					if (!approved || approved.ok !== true) return approved;
					return pm.verifiedPlanApply(approved.plan.planId, approved.plan.contentDigest, approved.plan.revision, planRequestId());
				});
			}, 'approve');
		});
		reject.addEventListener('click', function() {
			send(reject, function() { return pm.verifiedPlanReject(plan.planId, plan.contentDigest, plan.revision, planRequestId()); }, 'reject');
		});
		body.appendChild(E('div', { 'class': 'pm-plan-actions' }, [ approve, ' ', reject ]));
	} else if (status == 'approved') {
		const apply = E('button', { 'class': 'btn cbi-button cbi-button-action', type: 'button' }, [ _('Apply approved plan') ]);
		apply.addEventListener('click', function() {
			send(apply, function() { return pm.verifiedPlanApply(plan.planId, plan.contentDigest, plan.revision, planRequestId()); }, 'apply');
		});
		body.appendChild(E('div', { 'class': 'pm-plan-actions' }, [ apply ]));
	} else if (status == 'applied') {
		const restore = E('button', { 'class': 'btn cbi-button cbi-button-negative', type: 'button' }, [ _('Restore previous settings') ]);
		restore.addEventListener('click', function() {
			send(restore, function() { return pm.verifiedPlanRestore(plan.planId, plan.contentDigest, plan.revision, planRequestId()); }, 'restore');
		});
		body.appendChild(E('div', { 'class': 'pm-plan-actions' }, [ restore ]));
	} else if (status == 'failed' && plan.restoreRetryable === true) {
		const restore = E('button', { 'class': 'btn cbi-button cbi-button-negative', type: 'button' }, [ _('Retry rollback') ]);
		restore.addEventListener('click', function() {
			send(restore, function() { return pm.verifiedPlanRestore(plan.planId, plan.contentDigest, plan.revision, planRequestId()); }, 'restore');
		});
		body.appendChild(E('div', { 'class': 'pm-plan-actions' }, [ restore ]));
	}
	const root = card(_('Verified optimization plan'), body);
	return root;
}

return baseclass.extend({ expertModule: expertModule, expertTabs: expertTabs, expertPage: expertPage, applyReadOnly: applyReadOnly, badge: badge, card: card, field: field, grid: grid, inset: inset, jsonBox: jsonBox, copyButton: copyButton, kv: kv, note: note, page: page, setBusy: setBusy, tableWrap: tableWrap, toolbar: toolbar, verifiedPlanCard: verifiedPlanCard,
	FOOTER_VERSION: FOOTER_VERSION, FOOTER_OPTIONS: FOOTER_OPTIONS, renderFooter: renderFooter, appendFooter: appendFooter, renderWithFooter: renderWithFooter });
