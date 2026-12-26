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
		return Promise.all([ pm.transactions(), pm.locks() ].map(function(p) {
			return p.catch(function(err) {
				console.error('performance-manager: history load failed', err);
				return { _loadError: err };
			});
		}));
	},
	render: function(data) {
		const view = this;
		if ((data || []).some(function(d) { return d && d._loadError; }))
			return pu.page(_('History and rollback'), null, pu.note(_('Unable to load this page. Retry; if it keeps failing, check the service log.'), 'danger'));
		const txs = (data[0] && data[0].transactions) || [], locks = (data[1] && data[1].locks) || [];
		let pageNode = null;
		const refreshState = function(button) {
			const wasExpanded = !!(pageNode && pageNode.querySelector('details.pm-disclosure') && pageNode.querySelector('details.pm-disclosure').open);
			const restoreBusy = button ? pu.setBusy(button, _('Refreshing...')) : function() {};
			return Promise.all([ pm.transactions(), pm.locks() ]).then(function(results) {
				const refreshed = view.render(results);
				if (pageNode && pageNode.parentNode) {
					pageNode.replaceWith(refreshed);
					pageNode = refreshed;
					if (wasExpanded) {
						const details = pageNode.querySelector('details.pm-disclosure');
						if (details) { details.open = true; details.dispatchEvent(new Event('toggle')); }
					}
				}
			}).catch(function(error) {
				ui.addNotification(null, E('p', {}, [ _('Unable to refresh history: %s. The current record is unchanged.').format(labels.errorSummary(error)) ]), 'error');
			}).finally(restoreBusy);
		}.bind(this);
		const historyOutput = E('div', { 'class': 'pm-tech-panel' }, [ _('Expand to view recent history summaries.') ]);
		const historyDetails = E('details', { 'class': 'pm-disclosure pm-tech-details' }, [
			E('summary', {}, [ _('Locks and event records') ]),
			historyOutput
		]);
		let historyLoaded = false;
		historyDetails.addEventListener('toggle', function() {
			if (!historyDetails.open || historyLoaded) return;
			historyLoaded = true;
			historyOutput.replaceChildren(_('Loading history…'));
			pm.historySummary(50).then(function(result) {
				const raw = JSON.stringify({
					resourceLocks: (result && result.resourceLocks) || locks,
					actionHistory: (result && result.actionHistory) || [],
					runtimeHistory: (result && result.runtimeHistory) || []
				}, null, 2);
				historyOutput.replaceChildren(
					E('pre', { 'class': 'pm-tech-pre' }, [ raw ]),
					pu.copyButton(raw, _('Copy'), 'pm-tech-copy')
				);
			}).catch(function(error) {
				historyOutput.replaceChildren(E('p', { 'class': 'alert-message warning', 'role': 'status' }, [
					_('Unable to load history records: %s').format(error.message || error)
				]));
				historyLoaded = false;
			});
		});
		const nodes = [];
		txs.forEach(function(tx) {
			const controls = [];
			const benchmarkTemporary = tx.commitPolicy === 'rollback_after_benchmark' || !!tx.before?.benchmark;
			if (tx.state === 'awaiting_confirm' && !benchmarkTemporary) {
				const c = E('button', { 'class': 'btn cbi-button cbi-button-positive', 'type': 'button' }, [ _('Confirm') ]);
				c.addEventListener('click', function() {
					const restore = pu.setBusy(c, _('Confirming...'));
					pm.confirm(tx.transactionId).then(function(r){
						if (r && r.ok) {
							ui.addNotification(null, E('p', {}, [ _('Transaction confirmed.') ]));
							refreshState();
						} else {
							ui.addNotification(null, E('div', {}, [
								E('p', {}, [ _('Confirmation failed: %s. Refresh the page to check the transaction state.').format(labels.errorSummary(r)) ]),
								r ? pu.jsonBox(r, _('Technical details')) : null
							]), 'error');
							refreshState();
						}
					})
						.catch(function(error) {
							ui.addNotification(null, E('p', {}, [ _('Unable to confirm transaction: %s. Checking the current transaction state.').format(labels.errorSummary(error)) ]), 'error');
							refreshState();
						})
						.finally(restore);
				});
				controls.push(c);
			}
			const canRetryFailedBenchmarkRollback = tx.state === 'failed' &&
				tx.verification?.rollbackReadBack === 'fail' && benchmarkTemporary;
			if (tx.state !== 'rolled_back' && (tx.state !== 'failed' || canRetryFailedBenchmarkRollback)) {
				const b = E('button', { 'class': 'btn cbi-button cbi-button-negative', 'type': 'button' },
					[ canRetryFailedBenchmarkRollback ? _('Retry rollback') : _('Rollback') ]);
				b.addEventListener('click', function() {
					const restore = pu.setBusy(b, _('Rolling back...'));
					pm.rollback(tx.transactionId).then(function(r){
						if (r && r.ok) {
							ui.addNotification(null, E('p', {}, [ _('Rollback completed and read-back verified.') ]));
							refreshState();
						} else {
							ui.addNotification(null, E('div', {}, [
								E('p', {}, [ _('Rollback could not be completed: %s. Check the transaction details before trying again.').format(labels.errorSummary(r)) ]),
								r ? pu.jsonBox(r, _('Technical details')) : null
							]), 'error');
							refreshState();
						}
					})
						.catch(function(error) {
							ui.addNotification(null, E('p', {}, [ _('Unable to roll back transaction: %s. Checking the current transaction state.').format(labels.errorSummary(error)) ]), 'error');
							refreshState();
						})
						.finally(restore);
				});
				controls.push(b);
			}
			const body = [ pu.kv([ [_('Action'), labels.actionName(tx.actionId)], [_('State'), labels.state(tx.state)], [_('Target'), labels.target(tx.applyTarget)] ]) ];
			if (controls.length)
				body.push(E('div', { 'class': 'ys-actions' }, controls));
			body.push(pu.jsonBox(tx, _('Transaction details')));
			nodes.push(pu.card(labels.transaction(tx.transactionId), E('div', {}, body)));
		});
		if (!txs.length) nodes.push(pu.note(_('No transactions are currently recorded.'), 'success'));
		const refresh = E('button', { 'class': 'btn cbi-button', 'type': 'button', 'data-pm-readonly-allow': 'true' }, [ _('Refresh history') ]);
		refresh.addEventListener('click', function() { refreshState(refresh); });
		pageNode = pu.page(_('History and rollback'), null, [
			E('div', { 'class': 'pm-history-toolbar' }, [ refresh ]),
			pu.grid(nodes),
			pu.card(_('Advanced history details'), historyDetails)
		]);
		return pageNode;
	}
});
