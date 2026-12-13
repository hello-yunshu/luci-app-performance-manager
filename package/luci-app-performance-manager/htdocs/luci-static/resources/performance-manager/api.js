'use strict';
'require baseclass';
'require rpc';

return baseclass.extend({
	__init__: function() {
		this.status = rpc.declare({ object: 'performance-manager', method: 'status', params: [], nobatch: true });
		this.autonomyTask = rpc.declare({ object: 'performance-manager', method: 'autonomy_task', params: [], nobatch: true });
		this.autonomyControl = rpc.declare({ object: 'performance-manager', method: 'autonomy_control', params: [ 'operation', 'taskId', 'expectedRevision', 'requestId' ] });
		this.authorizationStatus = rpc.declare({ object: 'performance-manager', method: 'authorization_status', params: [] });
		this.authorizationGrant = rpc.declare({ object: 'performance-manager', method: 'authorization_grant', params: [ 'mode', 'scopes', 'actionIds', 'targetRefs', 'durationSeconds', 'expectedRevision', 'requestId' ] });
		this.authorizationChange = rpc.declare({ object: 'performance-manager', method: 'authorization_change', params: [ 'operation', 'expectedRevision', 'requestId' ] });
		this.capabilities = rpc.declare({ object: 'performance-manager', method: 'capabilities', params: [] });
		this.topology = rpc.declare({ object: 'performance-manager', method: 'topology', params: [] });
		this.targets = rpc.declare({ object: 'performance-manager', method: 'targets', params: [] });
		this.recommendations = rpc.declare({ object: 'performance-manager', method: 'recommendations', params: [], nobatch: true });
		this.transactions = rpc.declare({ object: 'performance-manager', method: 'transactions', params: [], nobatch: true });
		this.locks = rpc.declare({ object: 'performance-manager', method: 'locks', params: [] });
		this.history = rpc.declare({ object: 'performance-manager', method: 'history', params: [ 'limit' ] });
		this.historySummary = rpc.declare({ object: 'performance-manager', method: 'history_summary', params: [ 'limit' ] });
		this.rillFeedback = rpc.declare({ object: 'performance-manager', method: 'rill_feedback', params: [ 'limit' ] });
		this.rill = rpc.declare({ object: 'performance-manager', method: 'rill_status', params: [ 'refresh' ] });
		this.rillRefresh = rpc.declare({ object: 'performance-manager', method: 'rill_refresh', params: [] });
		this.runtimeManagerStatus = rpc.declare({ object: 'rill-runtime-manager', method: 'status', params: [] });
		this.runtimeManagerRefresh = rpc.declare({ object: 'rill-runtime-manager', method: 'refresh', params: [] });
		this.runtimeManagerInstall = rpc.declare({ object: 'rill-runtime-manager', method: 'install', params: [ 'package' ] });
		this.runtimeManagerRepair = rpc.declare({ object: 'rill-runtime-manager', method: 'repair', params: [ 'package' ] });
		this.runtimeManagerUpdate = rpc.declare({ object: 'rill-runtime-manager', method: 'update', params: [ 'package' ] });
		this.resources = rpc.declare({ object: 'performance-manager', method: 'resources', params: [] });
		this.diagnostics = rpc.declare({ object: 'performance-manager', method: 'diagnostics', params: [] });
		this.apply = rpc.declare({ object: 'performance-manager', method: 'apply', params: [ 'actionId', 'target', 'executionSource', 'decisionId' ] });
		this.confirm = rpc.declare({ object: 'performance-manager', method: 'confirm', params: [ 'transactionId' ] });
		this.rollback = rpc.declare({ object: 'performance-manager', method: 'rollback', params: [ 'transactionId' ] });
		this.benchmarkStart = rpc.declare({ object: 'performance-manager', method: 'benchmark_start', params: [ 'actionId', 'pathId', 'measurementClass', 'phase', 'sessionId', 'evidence', 'executionSource', 'decisionId' ] });
		this.benchmarkStatus = rpc.declare({ object: 'performance-manager', method: 'benchmark_status', params: [ 'sessionId' ] });
		this.benchmarkStop = rpc.declare({ object: 'performance-manager', method: 'benchmark_stop', params: [ 'sessionId' ] });
		this.endpointPairStatus = rpc.declare({ object: 'performance-manager', method: 'benchmark_endpoint_pair_status', params: [] });
		this.endpointPairBegin = rpc.declare({ object: 'performance-manager', method: 'benchmark_endpoint_pair_begin', params: [ 'role', 'pathId', 'address', 'port' ] });
		this.endpointPairEnroll = rpc.declare({ object: 'performance-manager', method: 'benchmark_endpoint_pair_enroll', params: [ 'pairId', 'ticket', 'proof' ] });
		this.endpointPairConfirm = rpc.declare({ object: 'performance-manager', method: 'benchmark_endpoint_pair_confirm', params: [ 'pairId', 'expectedEndpointId' ] });
		this.endpointPairRevoke = rpc.declare({ object: 'performance-manager', method: 'benchmark_endpoint_pair_revoke', params: [ 'pairId' ] });
		this.verifiedPlanStatus = rpc.declare({ object: 'performance-manager', method: 'verified_plan_status', params: [], nobatch: true });
		this.verifiedPlanCreate = rpc.declare({ object: 'performance-manager', method: 'verified_plan_create', params: [ 'sessionId' ] });
		this.verifiedPlanApprove = rpc.declare({ object: 'performance-manager', method: 'verified_plan_approve', params: [ 'planId', 'contentDigest', 'expectedRevision', 'requestId' ] });
		this.verifiedPlanReject = rpc.declare({ object: 'performance-manager', method: 'verified_plan_reject', params: [ 'planId', 'contentDigest', 'expectedRevision', 'requestId' ] });
		this.verifiedPlanApply = rpc.declare({ object: 'performance-manager', method: 'verified_plan_apply', params: [ 'planId', 'contentDigest', 'expectedRevision', 'requestId' ] });
		this.verifiedPlanRestore = rpc.declare({ object: 'performance-manager', method: 'verified_plan_restore', params: [ 'planId', 'contentDigest', 'expectedRevision', 'requestId' ] });
	}
});
