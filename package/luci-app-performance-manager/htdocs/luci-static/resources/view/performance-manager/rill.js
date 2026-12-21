'use strict';
'require view';
'require ui';
'require performance-manager.api as pm';
'require performance-manager.ui as pu';
'require performance-manager.labels as labels';

return pu.expertModule(view, {
	handleSave: null,
	handleSaveApply: null,
	handleReset: null,

	load: function() {
		return Promise.all([ pm.rill(1) ].map(function(p) {
			return p.catch(function(err) {
				console.error('performance-manager: Rill status load failed', err);
				return { _loadError: err };
			});
		}));
	},
	render: function(payload) {
		if ((payload || []).some(function(d) { return d && d._loadError; }))
			return pu.expertPage(_('Rill decisions'), null, pu.note(_('Unable to load this page. Retry; if it keeps failing, check the service log.'), 'danger'));
		const r = (payload && payload[0]) || {}, rec = (payload && payload[1]) || null, s = (rec && rec.smartSelection) || {};
		const refresh = E('button', { 'class': 'btn cbi-button cbi-button-action', 'type': 'button', 'data-pm-readonly-allow': 'true' }, [ _('Refresh Rill decision') ]);
		let refreshing = false;
		refresh.addEventListener('click', () => {
			refreshing = true;
			const restore = pu.setBusy(refresh, _('Refreshing...'));
			pm.rillRefresh().then(result => {
				if (result && result.ok === false)
					throw new Error(result.reason || result.state || _('Unable to refresh Rill.'));
				return Promise.all([ pm.rill(1), pm.recommendations() ]).then(data => {
					const next = this.render(data);
					pu.applyReadOnly(next);
					page.replaceWith(next);
				});
			}).catch(function(error) {
				ui.addNotification(null, E('p', {}, [ _('Unable to refresh Rill: %s. Try again.').format(labels.errorSummary(error)) ]), 'error');
			}).finally(function() { refreshing = false; restore(); });
		});
		const ranking = (s.ranking || []).slice(0, 5);
		const rows = ranking.length ? ranking.map(function(row, i) {
				const blocked = (s.blockedReasons || []).find(function(item) { return item.actionId === row.actionId; });
				return E('tr', { 'class': 'tr', 'aria-current': row.actionId === s.selectedCandidateId ? 'true' : 'false' }, [ E('td', { 'class': 'td', 'data-title': _('Rank') }, [ String(i + 1) ]), E('td', { 'class': 'td', 'data-title': _('Candidate') }, [ labels.actionName(row.actionId) ]), E('td', { 'class': 'td', 'data-title': _('Score') }, [ labels.percent(row.score) ]), E('td', { 'class': 'td', 'data-title': _('Eligibility') }, [ row.actionId === s.selectedCandidateId ? _('Selected') : (blocked ? labels.smartReason(blocked.reason) : _('Eligible')) ]), E('td', { 'class': 'td', 'data-title': _('Cooldown') }, [ blocked && blocked.cooldownRemaining ? labels.duration(blocked.cooldownRemaining) : '—' ]) ]);
			}) : [ E('tr', { 'class': 'tr' }, [ E('td', { 'class': 'td', 'colspan': '5', 'data-title': _('Rank') }, [ _('No ranking is available yet. Refresh the decision or wait for the next evaluation.') ]) ]) ];
		const table = E('div', { 'class': 'pu-table-scroll' }, [ E('table', { 'class': 'table' }, [ E('caption', { 'class': 'pm-visually-hidden' }, [ _('Ranking table') ]), E('thead', {}, [ E('tr', { 'class': 'tr cbi-section-table-titles' }, [ E('th', { 'class': 'th' }, [ _('Rank') ]), E('th', { 'class': 'th' }, [ _('Candidate') ]), E('th', { 'class': 'th' }, [ _('Score') ]), E('th', { 'class': 'th' }, [ _('Eligibility') ]), E('th', { 'class': 'th' }, [ _('Cooldown') ]) ]) ]), E('tbody', {}, rows) ]) ]);
		const rankingActions = pu.toolbar([ refresh ]);
		rankingActions.classList.add('pm-rill-ranking-actions');
		const context = s.context || {};
		const feedbackOutput = E('div', {}, [ _('Expand to load recent validated feedback.') ]);
		const feedbackDetails = E('details', { 'class': 'pm-disclosure' }, [
			E('summary', {}, [ _('Show recent validated feedback') ]),
			feedbackOutput
		]);
		let feedbackLoaded = false;
		feedbackDetails.addEventListener('toggle', function() {
			if (!feedbackDetails.open || feedbackLoaded) return;
			feedbackLoaded = true;
			feedbackOutput.replaceChildren(_('Loading feedback…'));
			pm.rillFeedback(5).then(function(result) {
				const feedback = ((result && result.feedback) || []).slice().reverse();
				const feedbackRows = feedback.length ? feedback.map(function(row) {
					const d = row.data || {};
					return E('tr', { 'class': 'tr' }, [
						E('td', { 'class': 'td', 'data-title': _('Candidate') }, [ labels.actionName(d.actionId) ]),
						E('td', { 'class': 'td', 'data-title': _('Goal') }, [ labels.goal(d.goal || s.goal) ]),
						E('td', { 'class': 'td', 'data-title': _('Reward') }, [ labels.percent(d.reward) ]),
						E('td', { 'class': 'td', 'data-title': _('Quality') }, [ labels.measurementQuality(d.measurementQuality) ]),
						E('td', { 'class': 'td', 'data-title': _('Result') }, [ d.accepted === true ? _('Accepted') : _('Reconciled') ])
					]);
				}) : [ E('tr', { 'class': 'tr' }, [ E('td', { 'class': 'td', 'colspan': '5', 'data-title': _('Candidate') }, [ _('No validated feedback yet.') ]) ]) ];
				const feedbackTable = E('div', { 'class': 'pu-table-scroll' }, [ E('table', { 'class': 'table' }, [
					E('caption', { 'class': 'pm-visually-hidden' }, [ _('Feedback table') ]),
					E('thead', {}, [ E('tr', { 'class': 'tr cbi-section-table-titles' }, [
						E('th', { 'class': 'th' }, [ _('Candidate') ]), E('th', { 'class': 'th' }, [ _('Goal') ]),
						E('th', { 'class': 'th' }, [ _('Reward') ]), E('th', { 'class': 'th' }, [ _('Quality') ]),
						E('th', { 'class': 'th' }, [ _('Result') ])
					]) ]),
					E('tbody', {}, feedbackRows)
				]) ]);
				feedbackOutput.replaceChildren(feedbackTable);
			}).catch(function(error) {
				feedbackOutput.replaceChildren(E('p', { 'class': 'alert-message warning', 'role': 'status' }, [
					_('Unable to load feedback records: %s').format(error.message || error)
				]));
				feedbackLoaded = false;
			});
		});
		const outcomeText = s.lastOutcome
			? _('Reward %s · %s').format(labels.percent(s.lastOutcome.reward), labels.measurementQuality(s.lastOutcome.measurementQuality))
			: '—';
		const candidateHistory = s.candidateHistory || {};
		const rillUnavailable = !!r.state && r.state !== 'available' && r.state !== 'learning';
		const eligible = rillUnavailable ? _('Rill unavailable') : (s.autoEligible === true ? _('Eligible') : (s.autoEligible === false ? _('Paused') : _('Not evaluated')));
		const decisionReason = s.reason ? labels.smartReason(s.reason) : (s.selectedActionId === 'pm.noop' ? _('The current configuration meets the policy.') : _('No decision reason is available yet.'));
		const pageNodes = [
			rec ? pu.card(_('Current decision'), E('div', {}, [
				pu.badge(labels.runtimeStatus(r.status)),
				pu.kv([
					[_('Selected action'), labels.actionName(s.selectedActionId)],
					[_('Automatic action'), eligible],
					[_('Confidence'), labels.percent(s.confidence)],
					[_('Learning stage'), labels.learningStage(s.learningStage)],
					[_('Last outcome'), outcomeText],
					[_('Why'), decisionReason]
				])
			])) : pu.card(_('Smart policy'), E('p', { 'class': 'cbi-value-description pm-rill-recommendations-placeholder', 'role': 'status', 'aria-live': 'polite' }, _('Loading recommendations when this section is reached…'))),
			pu.grid([
				pu.card(_('Top ranking'), E('div', {}, [ rankingActions, pu.tableWrap(table) ])),
				pu.card(_('Recent feedback'), feedbackDetails)
			]),
			pu.card(_('Advanced details'), pu.jsonBox({
				runtime: r,
				context: context,
				selection: s,
				candidateHistory: candidateHistory,
				advisory: (rec && rec.learnedAdvisory) || []
			}, _('Runtime, decision and candidate details')))
		];
		if (s.drifted)
			pageNodes.splice(1, 0, pu.note(_('Performance changed too much. Rill automation paused.'), 'warning'));
		const page = pu.expertPage(_('Rill decisions'), _('Rill ranks eligible actions. Performance Manager checks safety and applies changes.'), pageNodes);
		if (!rec) {
			const placeholder = page.querySelector('.pm-rill-recommendations-placeholder');
			let started = false;
			const loadRecommendations = function() {
				if (started) return;
				started = true;
				if (placeholder) {
					placeholder.replaceChildren(E('span', {
						'class': 'cbi-value-description', 'role': 'status', 'aria-live': 'polite'
					}, _('Loading...')));
				}
				pm.recommendations().then(function(result) {
					if (!refreshing && page.parentNode) page.replaceWith(this.render([r, result]));
				}.bind(this)).catch(function(error) {
					started = false;
					if (placeholder) {
						placeholder.replaceChildren(
							E('span', { 'role': 'alert', 'aria-live': 'assertive' }, _('Unable to load recommendations: %s').format(labels.errorSummary(error))),
							' ',
							E('button', {
								'class': 'btn cbi-button', 'type': 'button',
								'click': loadRecommendations
							}, _('Retry'))
						);
					}
				}.bind(this));
			}.bind(this);
			if (placeholder && typeof window.IntersectionObserver === 'function') {
				const observer = new window.IntersectionObserver(function(entries) {
					if (entries.some(function(entry) { return entry.isIntersecting; })) {
						observer.disconnect();
						loadRecommendations();
					}
				}, { threshold: 0.01 });
				observer.observe(placeholder);
			} else window.setTimeout(loadRecommendations, 0);
		}
		return page;
	}
});
