'use strict';
'require view';
'require ui';
'require performance-manager.api as pm';
'require performance-manager.ui as pu';
'require performance-manager.labels as labels';
'require performance-manager.onboarding as onboarding';

return view.extend({
	handleSave: null,
	handleSaveApply: null,
	handleReset: null,

	load: function() {
		return Promise.all([ pm.status(), pm.targets(), pm.endpointPairStatus(), pm.recommendations(), onboarding.readState() ].map(function(p) {
			return p.catch(function(err) { return { _loadError: err }; });
		}));
	},
	render: function(data) {
		const s = data[0] || {};
		const targetResult = data[1] || {};
		const targetRefs = targetResult.targets || [];
		const endpointPairsResult = data[2] || {};
		const endpointPairs = endpointPairsResult.pairs || [];
		const recommendationResult = data[3] || {};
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
			E('p', { 'class': 'cbi-value-description' }, [ authStatus == 'active' || authStatus == 'paused'
				? _('Authorization applies only to the scopes and targets listed below. You can pause or revoke it at any time.')
				: _('No authorization has been granted. Passive checks remain available; new side effects stay disabled.') ]),
			dependencyScope,
			E('div', { 'class': 'pm-authorization-mode' }, [
				E('h4', {}, [ _('Smart Approval'), ' ', pu.badge(_('Recommended'), 'success') ]),
				E('p', {}, [ _('Turn this on to let PM run controlled tests for 30 minutes. It expires automatically, and you can pause or revoke it at any time.') ]),
				E('p', { 'class': 'cbi-value-description' }, [ _('Smart Approval expires after 30 minutes. New persistent changes still need your approval; active network tests need separate permission.') ]),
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
			authBody.splice(1, 3, E('div', {}, [
				E('p', {}, [ _('Authorized action IDs: %s').format((authorization.actionIds || []).map(labels.actionName).join(', ') || _('None')) ]),
				pu.kv([[_('Authorized targets'), (authorization.targetRefs || []).map(labels.target).join(', ') || _('None')]])
			]));
		}
		if (authStatus == 'active' || authStatus == 'paused') {
			const actionButton = E('button', { 'class': 'btn cbi-button cbi-button-action', 'type': 'button', 'data-pm-auth': authStatus == 'active' ? 'pause' : 'resume' }, [ authStatus == 'active' ? _('Pause authorization') : _('Resume authorization') ]);
			const revokeButton = E('button', { 'class': 'btn cbi-button cbi-button-negative', 'type': 'button', 'data-pm-auth': 'revoke' }, [ _('Revoke authorization') ]);
			authBody.push(E('div', { 'class': 'pm-authorization-controls' }, [ actionButton, revokeButton ]));
		}
		const authCard = pu.card(_('Authorization'), E('div', { 'class': 'pm-access' }, authBody));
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
		/* Pairing is explicit and identity-first. The proof is a compact token
		 * generated by Companion; LuCI never asks users to edit JSON. Pairing an
		 * endpoint does not itself authorize active tests or start a benchmark. */
		const pairBody = E('div', { 'class': 'pm-pairing' }, [
			E('p', {}, [ _('Pair a LAN client or WAN server by verifying the key created on that endpoint. This only registers identity; active tests still require separate authorization.') ])
		]);
		const pairCard = pu.card(_('Measurement endpoints'), pairBody);
		function pairField(title, control) {
			return E('label', { 'class': 'pm-pair-field' }, [ E('span', {}, [ title ]), control ]);
		}
		const pairTicketInput = E('input', { 'type': 'text', 'class': 'cbi-input-text', 'autocomplete': 'off', 'spellcheck': 'false' });
		const pairProofInput = E('input', { 'type': 'text', 'class': 'cbi-input-text', 'autocomplete': 'off', 'spellcheck': 'false' });
		const commandHost = E('div', { 'class': 'pm-pair-command' });
		const roleSelect = E('select', { 'class': 'cbi-input-select' }, [
			E('option', { 'value': 'lan-client' }, [ _('LAN client') ]),
			E('option', { 'value': 'wan-server' }, [ _('WAN server') ])
		]);
		const wanTargetAddress = E('input', { 'type': 'text', 'class': 'cbi-input-text', 'autocomplete': 'off', 'required': true });
		const wanTargetPort = E('input', { 'type': 'number', 'class': 'cbi-input-text', 'min': '1', 'max': '65535', 'value': '5201', 'required': true });
		const wanTargetFields = E('div', { 'class': 'pm-endpoint-wan-target', 'hidden': true }, [
			pairField(_('WAN server IPv4 address'), wanTargetAddress),
			pairField(_('iperf3 port'), wanTargetPort)
		]);
		const beginPairButton = E('button', { 'class': 'btn cbi-button cbi-button-action', 'type': 'button' }, [ _('Create temporary pairing ticket') ]);
		const enrollPairButton = E('button', { 'class': 'btn cbi-button', 'type': 'button' }, [ _('Verify endpoint proof') ]);
		const pairMessage = E('p', { 'role': 'status', 'aria-live': 'polite' }, []);
		if (!endpointPairsResult.cryptoAvailable)
			pairBody.appendChild(pu.note(_('Secure endpoint pairing needs OpenSSL with Ed25519 support on this router.'), 'warning'));
		const ticketMessage = E('p', { 'role': 'status', 'aria-live': 'polite' });
		const setup = E('div', { 'class': 'pm-pair-step' }, [
			E('h4', {}, [ '1 · ', _('Create temporary pairing ticket') ]),
			pairField(_('Endpoint role'), roleSelect), wanTargetFields, beginPairButton, ticketMessage, commandHost
		]);
		const verify = E('div', { 'class': 'pm-pair-step' }, [
			E('h4', {}, [ '2 · ', _('Verify endpoint proof') ]),
			E('p', { 'class': 'cbi-value-description' }, [ _('On the endpoint, run the Companion pairing command with this ticket and selected role. Paste its proof token below; the endpoint fingerprint will be shown before you confirm.') ]),
			pairField(_('Temporary ticket'), pairTicketInput),
			pairField(_('Companion proof token'), pairProofInput),
			enrollPairButton, pairMessage
		]);
		pairBody.appendChild(E('div', { 'class': 'pm-pair-steps' }, [ setup, verify ]));
		function resetTicket() {
			wanTargetFields.hidden = roleSelect.value != 'wan-server';
			if (commandHost.firstChild) {
				commandHost.replaceChildren();
				pairTicketInput.value = '';
				pairProofInput.value = '';
				ticketMessage.textContent = '';
			}
		}
		roleSelect.addEventListener('change', resetTicket);
		wanTargetAddress.addEventListener('input', resetTicket);
		wanTargetPort.addEventListener('input', resetTicket);
		pairTicketInput.addEventListener('input', function() {
			commandHost.replaceChildren();
			ticketMessage.textContent = '';
		});
		beginPairButton.disabled = !endpointPairsResult.cryptoAvailable;
		beginPairButton.addEventListener('click', function() {
			if (roleSelect.value == 'wan-server' && (!wanTargetAddress.reportValidity() || !wanTargetPort.reportValidity())) return;
			beginPairButton.disabled = roleSelect.disabled = wanTargetAddress.disabled = wanTargetPort.disabled = true;
			const role = roleSelect.value, address = role == 'wan-server' ? wanTargetAddress.value.trim() : '',
				port = role == 'wan-server' ? parseInt(wanTargetPort.value, 10) : 0;
			pm.endpointPairBegin(role, 'path:lan-to-wan', address, port).then(function(result) {
				if (!result || result.ok !== true) throw new Error(result && result.error || _('Pairing ticket could not be created.'));
				pairTicketInput.value = result.ticket;
				pairProofInput.value = '';
				const command = 'python3 pm_companion_agent.py pair --ticket ' + result.ticket + ' --role ' + result.role +
					(result.role == 'wan-server' ? ' --address ' + result.address + ' --port ' + result.port : '');
				commandHost.replaceChildren(E('code', { 'class': 'pm-code-inline' }, [ command ]));
				ticketMessage.textContent = _('Ticket created. It expires after five minutes and works once.');
			}).catch(function(error) {
				ticketMessage.textContent = _('Unable to create pairing ticket: %s').format(labels.errorSummary(error));
			}).finally(function() {
				beginPairButton.disabled = roleSelect.disabled = wanTargetAddress.disabled = wanTargetPort.disabled = false;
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
			const row = E('div', { 'class': 'pm-pair-record' }, [
				E('strong', {}, [ pair.role == 'lan-client' ? _('LAN client') : _('WAN server') ]),
				pu.badge(pairStatusLabel, pair.status == 'active' ? 'success' : pair.status == 'awaiting_user_confirmation' ? 'warning' : 'neutral'),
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
		const accessGuideBody = [];
		if (authStatus == 'active') {
			accessGuideBody.push(E('p', {}, [ _('You are all set. PM will work only within the authorized scope below. The authorization expires automatically and you can pause or revoke it at any time.') ]));
			accessGuideBody.push(E('a', { 'class': 'btn cbi-button', 'href': 'overview' }, [ _('Back to overview') ]));
		} else if (authStatus == 'paused') {
			accessGuideBody.push(E('p', {}, [ _('Authorization is paused. Use Resume authorization below to let PM continue.') ]));
		} else {
			accessGuideBody.push(E('p', {}, [ _('Most people only need to do this one thing on this page:') ]));
			accessGuideBody.push(E('ol', { 'class': 'pm-guide-list' }, [
				E('li', {}, [ _('Under Smart Approval below, keep the default options. Tick an optional checkbox only if you understand and need that extra permission.') ]),
				E('li', {}, [ _('Click Enable Smart Approval. It lasts 30 minutes, expires automatically, and can be paused or revoked at any time.') ])
			]));
			accessGuideBody.push(E('p', { 'class': 'cbi-value-description' }, [ _('After you authorize, PM continues automatically. Return to Overview to see the current step.') ]));
			accessGuideBody.push(E('a', { 'class': 'btn cbi-button', 'href': 'overview' }, [ _('Back to overview') ]));
		}
		accessGuideBody.push(E('p', { 'class': 'cbi-value-description' }, [ _('Measurement endpoints are optional and only needed for more accurate comparison tests. You can skip them for now.') ]));
		const guideState = data[4] || {};
		const seenGuides = onboarding.parseSeen(guideState);
		const replayGuide = !!guideState.replay;
		const basicGuideSeen = onboarding.isSeen(seenGuides, onboarding.BASIC_GUIDE_ID);
		const accessGuideSeen = onboarding.isSeen(seenGuides, onboarding.ACCESS_GUIDE_ID);
		const canPersistGuide = !(typeof L !== 'undefined' && typeof L.hasViewPermission === 'function' && L.hasViewPermission() === false);
		const dismissGuideButton = E('button', {
			'class': 'btn cbi-button',
			'type': 'button',
			'data-pm-guide-dismiss': '1'
		}, [ _('Hide guide') ]);
		if (!canPersistGuide)
			dismissGuideButton.disabled = true;
		dismissGuideButton.addEventListener('click', function() {
			if (!canPersistGuide || dismissGuideButton.disabled)
				return;
			const restore = pu.setBusy(dismissGuideButton, _('Saving...'));
			onboarding.markSeen(onboarding.ACCESS_GUIDE_ID, seenGuides, { preserveReplay: true, replay: replayGuide }).then(function() {
				window.location.reload();
			}).catch(function(error) {
				restore();
				ui.addNotification(null, E('p', {}, [ _('Unable to save guide state: %s').format(labels.errorSummary(error)) ]), 'error');
			});
		});
		const accessGuide = !accessGuideSeen && (replayGuide || !basicGuideSeen) ? E('div', { 'class': 'cbi-section pm-guide', 'data-pm-guide': 'access' }, [
			E('div', { 'class': 'pm-guide-head' }, [
				E('h3', {}, [ _('Start here') ]),
				dismissGuideButton
			]),
			...accessGuideBody
		]) : null;
		const panels = [ pairCard ];
		if (s._loadError || !data[0]) {
			const retry = E('button', { 'class': 'btn cbi-button', 'type': 'button', 'data-pm-readonly-allow': 'true' }, [ _('Retry') ]);
			retry.addEventListener('click', function() { window.location.reload(); });
			panels.unshift(pu.card(_('Service status'), E('div', {}, [
				pu.note(_('Service status is unavailable. Other panels remain available; retry to refresh the status.'), 'warning'), retry
			])));
		} else {
			panels.unshift(authCard);
			if (accessGuide)
				panels.unshift(accessGuide);
		}
		return pu.page(_('Authorization and endpoints'), null, panels);
	}
});
