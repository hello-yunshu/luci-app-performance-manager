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
		return Promise.resolve({ _lazy: true });
	},
	render: function(r, planResult, taskResult, transactionResult) {
		if (r && r._lazy) {
			const placeholderTitle = E('h3', {}, [ _('Optimization recommendations') ]);
			const placeholder = E('div', { 'class': 'cbi-section' }, [ placeholderTitle, E('p', {
				'class': 'cbi-value-description', 'role': 'status', 'aria-live': 'polite'
			}, _('Loading recommendations when this section is reached…')) ]);
			const page = pu.page(_('Smart optimization'), _('Review supported actions. Performance Manager checks safety before applying changes.'), [ placeholder ]);
			let started = false;
			const load = function() {
				if (started) return;
				started = true;
				placeholder.replaceChildren(placeholderTitle, E('p', {
					'class': 'cbi-value-description', 'role': 'status', 'aria-live': 'polite'
				}, _('Loading...')));
				Promise.all([
					Promise.resolve().then(pm.recommendations).catch(function() { return { _loadError: true }; }),
					Promise.resolve().then(pm.verifiedPlanStatus).catch(function() { return { _loadError: true }; }),
					Promise.resolve().then(pm.autonomyTask).catch(function() { return { _loadError: true }; }),
					Promise.resolve().then(pm.transactions).catch(function() { return { _loadError: true }; })
				]).then(function(results) {
					page.replaceWith(this.render(results[0], results[1], results[2], results[3]));
				}.bind(this)).catch(function(error) {
					started = false;
					placeholder.replaceChildren(
						placeholderTitle,
						E('p', { 'role': 'alert', 'aria-live': 'assertive' }, _('Unable to load recommendations: %s').format(labels.errorSummary(error))),
						E('button', {
							'class': 'btn cbi-button', 'type': 'button',
							'click': load
						}, _('Retry'))
					);
				}.bind(this));
			}.bind(this);
			if (typeof window.IntersectionObserver === 'function') {
				const observer = new window.IntersectionObserver(function(entries) {
					if (entries.some(function(entry) { return entry.isIntersecting; })) {
						observer.disconnect();
						load();
					}
				}, { threshold: 0.01 });
				observer.observe(placeholder);
			} else window.setTimeout(load, 0);
			return page;
		}
		const recommendationLoadError = !!(r && r._loadError);
		const actions = (r && r.actions) || [];
		const mainNodes = [];
		const expertNodes = [];
		let pageNode = null;
		let refreshing = false;
		const refreshAuthoritative = function() {
			if (refreshing) return;
			refreshing = true;
			Promise.all([
				Promise.resolve().then(pm.recommendations).catch(function() { return { _loadError: true }; }),
				Promise.resolve().then(pm.verifiedPlanStatus).catch(function() { return { _loadError: true }; }),
				Promise.resolve().then(pm.autonomyTask).catch(function() { return { _loadError: true }; }),
				Promise.resolve().then(pm.transactions).catch(function() { return { _loadError: true }; })
			]).then(function(results) {
				if (pageNode && pageNode.parentNode)
					pageNode.replaceWith(this.render(results[0], results[1], results[2], results[3]));
				else if (typeof window !== 'undefined' && window.location)
					window.location.reload();
			}.bind(this)).catch(function(error) {
				ui.addNotification(null, E('p', {}, [ _('Current status could not be refreshed: %s. Refresh this page before retrying.').format(labels.errorSummary(error)) ]), 'warning');
			}).finally(function() { refreshing = false; });
		}.bind(this);
		if (recommendationLoadError) {
			const retry = E('button', { 'class': 'btn cbi-button', 'type': 'button' }, [ _('Retry') ]);
			retry.addEventListener('click', function() { window.location.reload(); });
			mainNodes.push(E('div', { 'class': 'alert-message warning' }, [
				E('p', {}, [ _('Recommendations are temporarily unavailable. Verified plans and task status can still be reviewed.') ]), retry
			]));
		}
		const verifiedPlans = (planResult && planResult.plans) || [];
		if (verifiedPlans.length) {
			const planCards = verifiedPlans.map(function(plan) {
				const planStatus = ({ awaiting_approval: _('Awaiting approval'), approved: _('Approved'), applied: _('Applied'), rejected: _('Rejected'), restored: _('Restored'), expired: _('Expired'), invalidated: _('Invalidated'), failed: _('Failed') })[plan.status] || _('Unknown');
				const body = E('div', {}, [
					pu.badge(planStatus, plan.status == 'applied' ? 'success' : plan.status == 'awaiting_approval' ? 'warning' : 'neutral'),
					pu.kv([
						[_('Action'), labels.actionName(plan.actionId)],
						[_('Reward'), plan.evidence && typeof plan.evidence.reward == 'number' ? plan.evidence.reward.toFixed(3) : '—'],
						[_('Evidence'), plan.evidence && plan.evidence.benchmarkSessionId || '—']
					]),
					pu.jsonBox({ planId: plan.planId, contentDigest: plan.contentDigest, revision: plan.revision, reason: plan.reason, transactionId: plan.transactionId }, _('Plan details'))
				]);
				function requestId() { return 'luci-verified-plan-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 12); }
				function sendPlanChange(button, successText, call, classifySuccess) {
					const restoreBusy = pu.setBusy(button, _('Working...'));
					Promise.resolve().then(call).then(function(result) {
						if (!result || result.ok !== true) {
							const details = [ E('p', {}, [ _('Plan update failed: %s').format(labels.errorSummary(result)) ]) ];
							if (result) details.push(pu.jsonBox(result, _('Technical details')));
							ui.addNotification(null, E('div', {}, details), 'error');
							refreshAuthoritative();
							return;
						}
						const outcome = classifySuccess ? classifySuccess(result) : { text: successText };
						ui.addNotification(null, E('p', {}, [ outcome.text ]), outcome.type);
						refreshAuthoritative();
					}).catch(function(error) {
						ui.addNotification(null, E('p', {}, [ _('Plan update failed: %s').format(labels.errorSummary(error)) ]), 'error');
						refreshAuthoritative();
					}).finally(restoreBusy);
				}
				if (plan.status == 'awaiting_approval') {
					const approve = E('button', { 'class': 'btn cbi-button cbi-button-action', type: 'button' }, [ _('Approve and apply verified plan') ]);
					const reject = E('button', { 'class': 'btn cbi-button cbi-button-negative', type: 'button' }, [ _('Reject plan') ]);
					approve.addEventListener('click', function() {
						sendPlanChange(approve, _('Plan applied after verification.'), function() {
							return pm.verifiedPlanApprove(plan.planId, plan.contentDigest, plan.revision, requestId()).then(function(approved) {
								if (!approved || approved.ok !== true) return approved;
								return pm.verifiedPlanApply(approved.plan.planId, approved.plan.contentDigest, approved.plan.revision, requestId());
							});
						}, function(result) {
							const transactionState = result.transaction && result.transaction.state;
							if (result.awaitingConfirm === true || transactionState === 'awaiting_confirm')
								return { text: _('The plan is temporary while safety checks finish. It will be restored if the checks fail.'), type: 'warning' };
							if (result.plan && result.plan.status === 'applied' &&
								(transactionState === 'committed' || (result.idempotent === true && !result.transaction)))
								return { text: _('Plan applied after verification.') };
							return { text: _('The plan request returned, but its committed state could not be verified. Refresh the page before trying again.'), type: 'warning' };
						});
					});
					reject.addEventListener('click', function() {
						sendPlanChange(reject, _('Plan rejected.'), function() { return pm.verifiedPlanReject(plan.planId, plan.contentDigest, plan.revision, requestId()); });
					});
					body.appendChild(E('div', {}, [ approve, ' ', reject ]));
				}
				else if (plan.status == 'applied') {
					const restore = E('button', { 'class': 'btn cbi-button cbi-button-negative', type: 'button' }, [ _('Restore previous settings') ]);
					restore.addEventListener('click', function() {
						sendPlanChange(restore, _('Previous settings restored and verified.'), function() {
							return pm.verifiedPlanRestore(plan.planId, plan.contentDigest, plan.revision, requestId());
						});
					});
					body.appendChild(restore);
				}
				return pu.card(_('Verified optimization plan'), body);
			});
			mainNodes.push(...planCards);
		}
		if (planResult && planResult._loadError)
			mainNodes.push(pu.note(_('Verified plans are temporarily unavailable.'), 'warning'));
		const task = taskResult && taskResult.task;
		if (taskResult && taskResult._loadError) {
			mainNodes.push(pu.note(_('Background task status is temporarily unavailable.'), 'warning'));
		} else if (task) {
			const taskLabels = {
				queued: _('Queued'), analyzing: _('Analyzing'), waiting_permission: _('Waiting for permission'),
				waiting_endpoint: _('Waiting for a test endpoint'), blocked: _('Blocked'), paused: _('Paused'),
				cancelled: _('Cancelled'), completed: _('Completed'), no_op: _('No change needed'),
				intervention_required: _('Intervention required')
			};
			const taskTitle = taskLabels[task.status] || _('Unknown');
			const taskReason = task.blockers && task.blockers.length ? ({
				health_guard_blocked: _('Health checks block further optimization work.'),
				required_components_missing: _('Required Performance Manager components are missing.'),
				recommended_tools_missing: _('Some recommended testing and diagnostic tools are missing.'),
				profile_capabilities_missing: _('Some profile capabilities are unavailable.'),
				supported_target_unavailable: _('No supported network target is available for a safe optimization test.'),
				temporary_experiment_permission_required: _('An explicit temporary experiment grant is required before any candidate test.'),
				active_network_test_permission_required: _('Active network testing needs its separate explicit permission.'),
				trusted_test_endpoint_required: _('A trusted test endpoint is needed before a comparable experiment can run.')
			}[task.blockers[0].code] || _('An additional task requirement is not met.')) :
				task.status == 'waiting_endpoint' ? _('No trusted test endpoint is available. Install the optional local loopback measurement package and iperf3 tools, or pair a trusted LAN endpoint.') :
				task.status == 'no_op' ? _('No supported candidate currently needs testing.') : _('The Core is checking the system in the background.');
			mainNodes.push(pu.card(_('Current optimization'), E('div', {}, [
				pu.badge(taskTitle, task.status == 'blocked' || task.status == 'intervention_required' ? 'warning' : 'info'),
				E('p', { 'aria-live': 'polite' }, [ taskReason || _('The Core checks the system in the background. This page can be closed.') ]),
				E('a', { 'class': 'btn cbi-button', 'href': '/cgi-bin/luci/admin/services/performance-manager/overview' }, [ _('View task and authorization') ])
			])));
		} else {
			mainNodes.push(pu.note(_('Background task status is not available.'), 'warning'));
		}
		const observationItems = [];
		const smart = (r && r.smartSelection) || {};
		const noChangeNeeded = smart.selectedActionId === 'pm.noop';
		const rillUnavailable = !!smart.rillState && smart.rillState !== 'available' && smart.rillState !== 'learning';
		const autoState = rillUnavailable ? _('Rill unavailable') :
			noChangeNeeded ? _('No change needed') :
			smart.autoEligible === true ? _('Eligible') :
			smart.autoEligible === false ? _('Paused') : _('Not evaluated');
		const statusText = rillUnavailable ? _('Rill unavailable') :
			noChangeNeeded ? _('No change needed') :
			smart.autoEligible === true ? _('Ready for automatic action') :
			smart.autoEligible === false ? _('Automatic action paused') : _('Automatic action not evaluated');
		const statusTone = rillUnavailable ? 'warning' :
			noChangeNeeded ? 'neutral' :
			smart.autoEligible === true ? 'success' :
			smart.autoEligible === false ? 'warning' : 'neutral';
		const smartBody = E('div', {}, [
			pu.badge(statusText, statusTone),
			pu.kv([
				[_('Selected action'), labels.actionName(smart.selectedActionId)],
				[_('Automatic action'), autoState]
			]),
			pu.jsonBox({
				learningStage: smart.learningStage,
				selectedActionId: smart.selectedActionId,
				confidence: smart.confidence,
				lastReward: smart.lastReward,
				autoEligible: smart.autoEligible,
				coreRecommendation: smart.coreRecommendation,
				reason: smart.reason
			}, _('Learning and policy details'))
		]);
		const smartCard = pu.card(_('Smart policy'), smartBody);
		expertNodes.push(smartCard);
		if (smart.drifted) expertNodes.push(pu.note(_('Performance changed too much. Automatic Rill decisions paused.'), 'warning'));
		if (!actions.length && smart.selectedActionId !== 'pm.noop') expertNodes.push(pu.note(_('No changes are recommended right now.'), 'success'));
		actions.forEach(function(a) {
			const apply = E('button', { 'class': 'btn cbi-button cbi-button-action', 'type': 'button' }, [ _('Apply safely') ]);
			apply.addEventListener('click', function() {
				const restore = pu.setBusy(apply, _('Applying...'));
				pm.apply(a.id, a.applyTarget).then(function(res) {
					if (res && res.ok && res.transaction && res.transaction.state == 'committed') {
						ui.addNotification(null, E('p', {}, [ _('Action committed after verification.') ]));
						refreshAuthoritative();
					} else if (res && res.ok && (res.awaitingConfirm === true || res.transaction?.state == 'awaiting_confirm')) {
						ui.addNotification(null, E('p', {}, [ _('The change is temporary while safety checks finish. It will be restored if the checks fail.') ]), 'warning');
						refreshAuthoritative();
					}
					else {
						const details = [ E('p', {}, [ _('Action was not committed: %s. Check the transaction details and try again.').format(labels.errorSummary(res)) ]) ];
						if (res) details.push(pu.jsonBox(res, _('Technical details')));
						ui.addNotification(null, E('div', {}, details), 'error');
						refreshAuthoritative();
					}
				}).catch(function(error) {
					ui.addNotification(null, E('p', {}, [ _('Unable to apply action: %s. Check the transaction details and try again.').format(labels.errorSummary(error)) ]), 'error');
					refreshAuthoritative();
				}).finally(restore);
			});
			expertNodes.push(pu.card(labels.actionName(a.id), E('div', {}, [
				E('p', { 'class': 'cbi-value-description' }, [ labels.actionDesc(a.id) ]),
				pu.kv([
					[_('Applies to'), labels.target(a.applyTarget)],
					[_('Risk'), labels.risk(a.risk)],
					[_('Why'), labels.actionReason(a.reason)]
				]),
				pu.jsonBox({ id: a.id, applyTarget: a.applyTarget, affectedTargets: a.affectedTargets, evaluationPaths: a.evaluationPaths, reason: a.reason }, _('Affected targets and evaluation details')),
				E('div', {}, [ apply ])
			])));
		});
		((r && r.observations) || []).forEach(function(o) {
			observationItems.push(E('div', {}, [
				E('h4', {}, [ labels.capabilityName(o.id) ]),
				E('p', { 'class': 'cbi-value-description' }, [ labels.observationDetail(o.detail) ]),
				pu.jsonBox(o, _('Technical details'))
			]));
		});
		if (observationItems.length)
			expertNodes.push(pu.card(_('Observations'), E('div', {}, observationItems)));
		((r && r.learnedAdvisory) || []).forEach(function(a) {
			const body = E('div', {}, [ pu.kv([ [_('Authority'), labels.authority(a.authority)], [_('Execution path'), a.kind === 'benchmark' ? _('Controlled benchmark') : (a.kind === 'noop' ? _('No mutation') : _('Safe direct apply'))], [_('Confidence'), labels.percent(a.confidence)] ]) ]);
			if (a.kind === 'safe-direct') {
				const apply = E('button', { 'class': 'btn cbi-button cbi-button-action', 'type': 'button' }, [ _('Apply this Rill recommendation') ]);
				apply.addEventListener('click', function() {
					const restore = pu.setBusy(apply, _('Applying...'));
					pm.apply(a.actionId, a.applyTarget, 'rill-advisory', a.decisionId).then(function(res) {
					if (res && res.ok && res.transaction && res.transaction.state == 'committed') {
						ui.addNotification(null, E('p', {}, [ _('Rill recommendation applied and verified.') ]));
						refreshAuthoritative();
					} else if (res && res.ok && (res.awaitingConfirm === true || res.transaction?.state == 'awaiting_confirm')) {
						ui.addNotification(null, E('p', {}, [ _('The change is temporary while safety checks finish. It will be restored if the checks fail.') ]), 'warning');
						refreshAuthoritative();
					}
						else {
							const details = [ E('p', {}, [ _('Rill recommendation was not applied: %s. Review the safety state and try again.').format(labels.errorSummary(res)) ]) ];
							if (res) details.push(pu.jsonBox(res, _('Technical details')));
							ui.addNotification(null, E('div', {}, details), 'error');
						refreshAuthoritative();
						}
					}).catch(function(error) {
						ui.addNotification(null, E('p', {}, [ _('Unable to apply Rill recommendation: %s. Review the safety state and try again.').format(labels.errorSummary(error)) ]), 'error');
						refreshAuthoritative();
					}).finally(restore);
				});
				body.appendChild(E('div', {}, [ apply ]));
			} else if (a.kind === 'noop') {
				/* The selected-action summary already communicates the no-change
				 * outcome; avoid repeating the same sentence in a second card. */
			} else {
				body.appendChild(E('p', { 'class': 'cbi-value-description' }, [ _('Run a performance test for this action. Use the companion tool for both stages; do not apply it directly.') ]));
			}
			body.appendChild(pu.jsonBox({ actionId: a.actionId, kind: a.kind, authority: a.authority, decisionId: a.decisionId }, _('Technical details')));
			const advisoryTitle = a.kind === 'noop' ? _('Rill recommendation') : _('Rill recommendation: %s').format(labels.actionName(a.actionId));
			smartBody.appendChild(E('h4', {}, [ advisoryTitle ]));
			smartBody.appendChild(body);
		});
		/* Keep the Core task and verified plan as the ordinary-user path. The
		 * older direct actions, Rill advisory, and raw policy details remain
		 * available below an explicit expert disclosure. */
		const expert = E('details', { 'class': 'cbi-section pm-expert-tools' }, [
			E('summary', {}, [ _('Expert tools') ]),
			pu.grid(expertNodes)
		]);
		const transactions = transactionResult && transactionResult.transactions || [];
		const txState = transactionResult && transactionResult._loadError
			? pu.note(_('Transaction state is temporarily unavailable. Refresh this page before retrying a change.'), 'warning')
			: transactions.length
				? pu.kv([ [_('Most recent transaction'), labels.transaction(transactions[0].transactionId)], [_('Transaction state'), labels.state(transactions[0].state)] ])
				: pu.note(_('No recent transaction is recorded.'), 'info');
		mainNodes.push(pu.card(_('Latest transaction state'), txState));
		pageNode = pu.page(_('Smart optimization'), _('Review the current task and any verified plan. Performance Manager checks safety before applying changes.'), [ pu.grid(mainNodes), expert ]);
		return pageNode;
	}
});
