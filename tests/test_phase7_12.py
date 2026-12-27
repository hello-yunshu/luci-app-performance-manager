from pathlib import Path
import re
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parent))
from core_regions import function_family

ROOT=Path(__file__).resolve().parents[1]
CORE=(ROOT/'package/performance-manager/files/usr/sbin/performance-manager.uc').read_text()
CFG=(ROOT/'package/performance-manager/files/etc/config/performance-manager').read_text()
CONTRACTS=(ROOT/'package/performance-manager/files/usr/share/performance-manager/contracts.uc').read_text()

class Phase712Tests(unittest.TestCase):
    def function(self,name):
        # Extract a single function body by brace matching (skipping strings and
        # comments).  The shipped Core is reordered callee-before-caller to
        # remove forward references, so neighbouring-function slicing would be
        # unstable; each body is located and balanced independently.
        m=re.search(r'function '+re.escape(name)+r'\s*\(',CORE)
        self.assertIsNotNone(m,'function '+name+' not found in Core')
        start=m.start(); i=CORE.index('{',start); depth=0
        while i<len(CORE):
            c=CORE[i]
            if c=='`':
                i+=1
                while i<len(CORE):
                    if CORE[i]=='\\': i+=2; continue
                    if CORE[i]=='`': break
                    i+=1
                i+=1; continue
            if c in "'\"":
                q=c; i+=1
                while i<len(CORE):
                    if CORE[i]=='\\': i+=2; continue
                    if CORE[i]==q: break
                    i+=1
                i+=1; continue
            if c=='/' and CORE[i:i+2]=='//':
                i=CORE.index('\n',i); continue
            if c=='/' and CORE[i:i+2]=='/*':
                j=CORE.find('*/',i); i=(j+2) if j>=0 else len(CORE); continue
            if c=='{': depth+=1
            elif c=='}':
                depth-=1
                if depth==0: return CORE[start:i+1]
            i+=1
        return CORE[start:]
    def test_controlled_ab_is_transactional_and_rollback_first(self):
        body=function_family('benchmark_start', CORE)
        for call in ['companion_evidence_valid(', 'benchmark_apply_candidate(', 'rollback_transaction(session.transactionId', "measurementClass:'controlled_ab'"]:
            self.assertIn(call,body)
        candidate=function_family('benchmark_start_phase_candidate', CORE)
        self.assertLess(candidate.index("rollback_transaction(session.transactionId,'benchmark-complete')"),candidate.index('build_reward('))
        self.assertIn("validated:reward_result.validated",candidate)
    def test_failed_provider_apply_confirms_snapshot_before_blind_rewrite(self):
        restore=self.function('benchmark_provider_restore_snapshot')
        self.assertIn('benchmark_provider_matches(plan, restore_value)',restore)
        self.assertLess(restore.index('if (benchmark_provider_matches(plan, restore_value))'),
                        restore.index('benchmark_provider_apply(plan, restore_value)'))
        self.assertIn('r.rc != null && r.rc != 0 ? r.rc : 1', restore)
        self.assertIn('restored ? 0 :', restore)
        rollback=self.function('benchmark_restore_transaction')
        self.assertIn("live-state-drift-refuses-stale-rollback",rollback)
        self.assertIn('benchmark_provider_restore_snapshot(plan)',rollback)
        candidate=self.function('benchmark_apply_candidate')
        failed=candidate[candidate.index("if (ap.rc != 0)"):candidate.index("tx.state='applied'")]
        self.assertIn('benchmark_provider_restore_snapshot(plan)',failed)
        self.assertNotIn('benchmark_provider_apply(plan, restore_value)',failed)

    def test_failed_rollback_preserves_plan_owner_and_session_metadata(self):
        body=self.function('rollback_transaction')
        self.assertIn("tx.result={...(tx.result ?? {}),error:r.error",body)
        self.assertIn("tx.result = {...(tx.result ?? {}), error: 'rollback-apply-or-readback-failed'",body)
        self.assertIn("tx.result = {...(tx.result ?? {}), reason: reason ?? 'manual'",body)
        restore=self.function('verified_plan_restore')
        self.assertIn("transactionId:tx.transactionId",restore)
        self.assertIn("if (!row.transactionId) row.transactionId=tx.transactionId",restore)

    def test_verified_repeat_rollback_can_reconcile_unknown_intervention(self):
        body=self.function('rollback_transaction')
        self.assertIn("tx.state == 'rolled_back'",body)
        self.assertIn("tx.verification?.rollbackReadBack == 'pass'",body)
        self.assertIn('alreadyRolledBack: true',body)
        start=CORE.index('rill_finalize_transaction_failure = function(tx, reason)')
        finalize=CORE[start:CORE.index('\nfunction rill_binding_retire',start)]
        self.assertIn("journal.executionState == 'intervention-required'",finalize)
        self.assertIn("journal.transportState != 'not-sent'",finalize)
        self.assertIn('journal.mayHaveReachedPeer === true',finalize)
        self.assertIn("journal.executionState='retired-restored-after-failure'",finalize)

    def test_rejected_provider_is_isolated_for_remainder_of_core_runtime(self):
        declaration=CORE.index('let benchmark_provider_apply_failures = {};')
        guard_at=CORE.index('function benchmark_provider_plan_with_failure_guard')
        self.assertLess(declaration,guard_at,'ucode runtime requires declaration before first executing caller')
        guard=self.function('benchmark_provider_plan_with_failure_guard')
        self.assertIn('benchmark_provider_apply_failures[key]',guard)
        self.assertIn('provider-unavailable:apply-rejected-for-runtime',guard)
        record=self.function('benchmark_provider_record_apply_failure')
        self.assertIn('benchmark_catalog_invalidate()',record)
        candidate=self.function('benchmark_apply_candidate')
        self.assertIn("benchmark_provider_record_apply_failure(plan,'apply-failed'",candidate)

    def test_core_restart_retires_unstarted_reservation_but_not_executing(self):
        start=CORE.index('function recover_rill_executions()')
        body=CORE[start:CORE.index('\nrill_outcome_schedule_hook',start)]
        self.assertIn("if (row.executionState == 'reserved')",body)
        self.assertIn('core-restart-unstarted-reservation-abandoned',body)
        self.assertIn("row.executionState == 'executing' && row.createdBootId != boot_id()",body)
        self.assertLess(body.index("if (row.executionState == 'reserved')"),
                        body.index("row.executionState == 'executing'"))

    def test_orphan_session_recovers_tx_link_and_uses_actual_rollback_result(self):
        body=self.function('benchmark_fail_session')
        self.assertIn("let txid = sess.transactionId ?? sess.appliedTransactionId ?? null;",body)
        self.assertIn("candidate.result?.benchmarkSessionId ?? candidate.applied?.benchmarkSessionId",body)
        self.assertIn("candidate.rillDecision?.decisionId == sess.rillDecision.decisionId",body)
        self.assertIn("sess.transactionId = txid;",body)
        self.assertIn("if (txid) tx = json_read(tx_path(txid), null);",body)
        self.assertIn("tx?.state == 'rolled_back' && tx?.verification?.rollbackReadBack == 'pass'",body)
        finalize=CORE[CORE.index('rill_execution_finalize_without_outcome = function'):]
        finalize=finalize[:finalize.index('\nrill_finalize_transaction_failure')]
        self.assertIn("index(RILL_EXECUTION_TERMINAL_STATES, journal.executionState) >= 0",finalize)
        self.assertIn("journal.executionState == 'outcome-pending'",finalize)
        self.assertIn("journal.executionState == 'sent-unknown'",finalize)
        self.assertIn('rill.execution.terminal-transition-ignored',finalize)

    def test_passive_measurements_never_claim_validation(self):
        body=self.function('benchmark_start_passive_observe')
        passive=body[body.rindex('let snap=telemetry_snapshot()'):]
        self.assertIn('validated:false',passive)
        self.assertIn('changedSystemState:false',passive)
    def test_benchmark_inventory_and_provider_boundary(self):
        plan=self.function('benchmark_provider_plan')
        actions=['service.irqbalance','network.backlog','network.budget','network.buffers','network.busy_poll','netdev.tx_queue_len','nic.coalescing','tcp.cc','qdisc.replace','fastpath.software_flow_offload','fastpath.hardware_flow_offload','fastpath.third_party_sfe','cpu.governor']
        for action in actions: self.assertIn(action,CORE+CONTRACTS)
        self.assertIn('exact-qdisc-restore-not-proven',plan)
        self.assertIn('no-generic-third-party-sfe-contract',plan)
        for action in set(actions)-{'qdisc.replace','fastpath.third_party_sfe'}: self.assertIn(action,plan)
        self.assertIn('let probe = ethtool_coalescing_probe(ref);',plan)
        self.assertNotIn("run([ 'ethtool', '-c', ref.runtimeName ])",plan)
    def test_virtio_coalescing_get_is_not_treated_as_write_eligibility(self):
        probe=self.function('ethtool_coalescing_probe')
        self.assertIn("ref.driver == 'virtio_net'",probe)
        self.assertIn("read(`/sys/class/net/${ref.runtimeName}/device/features`)",probe)
        self.assertIn('virtio_feature_bit(raw, 53)',probe)
        self.assertIn('VIRTIO_NET_F_NOTF_COAL',probe)
        self.assertIn("'provider-unavailable:coalescing-usecs-unsupported'",probe)
        self.assertIn("'provider-unavailable:virtio-coalescing-features'",probe)
        self.assertNotIn("'ethtool', '-C'",probe)
        feature=self.function('virtio_feature_bit')
        self.assertIn('length(hex) - 1 - int(bit / 4)',feature)
        self.assertIn('return null',feature)
        caps=self.function('capabilities')
        self.assertIn('experimentAllowed: coal.ok === true',caps)
        self.assertIn("availability: coal.ok ? 'available' : (coal_unknown ? 'unknown' : 'unavailable')",caps)
        workflow=(ROOT/'.github/workflows/ci.yml').read_text()
        self.assertIn('tests/provider_eligibility_runtime.uc.frag',workflow)
        self.assertIn('provider-eligibility-runtime.log',workflow)
    def test_rill_integration_is_external_and_fail_closed(self):
        # Rill is an external runtime: the Core never compiles/bundles it and
        # only drives it through a bounded capability/protocol gate.  A missing
        # runtime or contract/protocol mismatch is fail-closed, never assumed OK.
        self.assertIn("const RILL_RUNTIME_API_VERSION = 3",CORE)
        self.assertIn('RILL_RUNTIME_CAPABILITIES',CORE)
        self.assertIn('preview-serve',CORE)
        self.assertIn('external-runtime-not-provisioned',CORE)
        self.assertIn('runtime-version-mismatch',CORE)
        self.assertIn("state: RILL_STATES.incompatible",CORE)
        self.assertNotIn('cargo',(ROOT/'package/performance-manager-rill/Makefile').read_text())
        self.assertNotIn('rust',(ROOT/'package/performance-manager-rill/Makefile').read_text())
    def test_legacy_assisted_tick_is_superseded_by_explicit_autopilot_authorization(self):
        self.assertIn("option automation 'smart_approval'",CFG); self.assertIn("option assisted_auto '0'",CFG)
        body=self.function('assisted_auto_tick')
        for token in ["authorization_allows('policy_auto_apply', 'smart_autopilot')",
                      "authorization_allows('temporary_experiments', 'smart_autopilot')",
                      "state: 'superseded-by-autonomy-controller'"]:
            self.assertIn(token,body)
        self.assertNotIn('candidate_actions()',body)
        conservative=self.function('conservative_auto_tick')
        self.assertLess(conservative.index("authorization_allows('policy_auto_apply'"),conservative.index('candidate_actions()'))
        self.assertLess(conservative.index('let action = smart_selector_action(selection, actions)'),conservative.index('assisted_low_traffic(current, target_ref?.runtimeName ?? null)'))
        self.assertIn('assisted_low_traffic(current, runtime)',CORE)
        self.assertIn('assisted-previous-',CORE)
        self.assertIn('resolve_target(action.applyTarget)',conservative)
    def test_topology_uses_route_evidence_and_rtnl_events(self):
        route=self.function('route_context')
        self.assertIn("'-j', '-4', 'route'",route); self.assertIn("'-j', '-4', 'rule', 'show'",route)
        self.assertIn('rtnl.listener(',CORE); self.assertIn('[ 16, 17, 24, 25 ]',CORE); self.assertIn('wanCandidates',CORE)
    def test_recovery_starts_after_uloop_init(self):
        self.assertLess(CORE.rindex('uloop.init();'),CORE.rindex('recover_pending();'))
        rec=self.function('recover_pending')
        self.assertIn("rollback_transaction(tx.transactionId, 'core-crash-recovery')",rec)
        self.assertIn('arm_tx_timer(tx)',rec)
        # Benchmark transactions have no surviving caller/worker after a Core
        # restart; waiting for the confirm deadline leaves the mutation live.
        self.assertIn("tx.commitPolicy == 'rollback_after_benchmark' || tx.before?.benchmark", rec)
        self.assertIn("rollback_transaction(tx.transactionId, 'core-restart-orphaned-benchmark')", rec)
        self.assertLess(rec.index("core-restart-orphaned-benchmark"), rec.index("if (monotonic_ms() >= tx.deadlineMonotonicMs)"))
if __name__=='__main__': unittest.main()
