import sys
import unittest
import re
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from core_regions import function_family

ROOT=Path(__file__).resolve().parents[1]
CORE=(ROOT/'package/performance-manager/files/usr/sbin/performance-manager.uc').read_text()
UI=(ROOT/'package/luci-app-performance-manager/htdocs/luci-static/resources/view/performance-manager/benchmark.js').read_text()

def function_body(src,name):
    # Single-function body extraction by brace matching (skipping strings and
    # comments).  The shipped Core is reordered callee-before-caller, so
    # neighbouring-function slicing would be unstable.
    m=re.search(r'function '+re.escape(name)+r'\s*\(',src)
    if not m: raise KeyError('function '+name+' not found')
    start=m.start(); i=src.index('{',start); depth=0
    while i<len(src):
        c=src[i]
        if c=='`':
            i+=1
            while i<len(src):
                if src[i]=='\\': i+=2; continue
                if src[i]=='`': break
                i+=1
            i+=1; continue
        if c in "'\"":
            q=c; i+=1
            while i<len(src):
                if src[i]=='\\': i+=2; continue
                if src[i]==q: break
                i+=1
            i+=1; continue
        if c=='/' and src[i:i+2]=='//':
            i=src.index('\n',i); continue
        if c=='/' and src[i:i+2]=='/*':
            j=src.find('*/',i); i=(j+2) if j>=0 else len(src); continue
        if c=='{': depth+=1
        elif c=='}':
            depth-=1
            if depth==0: return src[start:i+1]
        i+=1
    return src[start:]

class BenchmarkPersistenceTests(unittest.TestCase):
    def test_begin_refuses_unpersisted_session(self):
        body=function_family('benchmark_start', CORE)
        self.assertGreaterEqual(body.count("benchmark-session-write-failed"),2)

    def test_passive_sessions_have_timestamps_for_latest_session_recovery(self):
        body=function_family('benchmark_start', CORE)
        passive_session=body[body.index("let snap=telemetry_snapshot()"):]
        controlled_session=body[body.index("let session={schemaVersion:2,sessionId:id,state:'awaiting_control'"):]
        self.assertIn("createdEpochMs:epoch_ms()",controlled_session)
        self.assertIn("createdMonotonicMs:monotonic_ms()",passive_session)
        self.assertIn("createdEpochMs:epoch_ms()",passive_session)
        import json
        schema=json.loads((ROOT/'package/performance-manager/files/usr/share/performance-manager/schemas/benchmark-session.schema.json').read_text())
        self.assertIn('createdMonotonicMs',schema['properties'])
        self.assertIn('createdEpochMs',schema['properties'])
        self.assertNotIn('createdMonotonicMs',schema['required'])
        self.assertNotIn('createdEpochMs',schema['required'])
        self.assertIn('createdMonotonicMs',UI)
        self.assertIn('createdEpochMs',UI)

    def test_legacy_saved_sessions_get_ordering_time_without_rewrite(self):
        body=function_body(CORE,'benchmark_session_response')
        self.assertIn('parts[1] == substr(boot_id(), 0, 8)',body)
        self.assertIn('epoch_ms() - monotonic_ms() + created_monotonic',body)
        self.assertIn('fs.stat(benchmark_path(session.sessionId))',body)

    def test_terminal_session_cooldown_uses_mtime_not_creation_time(self):
        body=function_body(CORE,'benchmark_session_response')
        self.assertIn('if (!(+response.updatedEpochMs > 0) &&',body)
        self.assertIn("response.state == 'intervention_required'",body)
        self.assertIn('response.updatedEpochMs=int(terminal_stat.mtime)*1000',body)
        self.assertIn('active sessions must not inherit it',body)
        budget=function_body(CORE,'autonomy_experiment_budget_snapshot')
        self.assertIn('let terminal=smart_num(response.updatedEpochMs,created)',budget)
        self.assertNotIn('let terminal=smart_num(row.updatedEpochMs,created)',budget)
        self.assertEqual(CORE.count("const BENCHMARK_TERMINAL_STATES = [ 'completed', 'cancelled', 'stopped', 'failed' ];"),1)

    def test_diagnostics_projects_benchmark_sessions_before_reply(self):
        # Diagnostics used to return benchmark_list() raw.  Each session carries
        # its frozen nftSnapshot, so enough completed sessions pushed the ubus
        # reply over the transport limit and the daemon exited (procd then
        # respawned it in a crash loop).  Diagnostics must use the same bounded
        # projection as benchmark_status.
        body=function_body(CORE,'diagnostics')
        self.assertNotIn('benchmarks: benchmark_list()',body)
        self.assertIn('benchmarks: benchmark_status_list(50)',body)
        self.assertNotIn('benchmarks: map(benchmark_list(), benchmark_session_response)',body)

    def test_benchmark_list_is_bounded_and_omits_raw_evidence(self):
        list_body=function_body(CORE,'benchmark_status_list')
        projection=function_body(CORE,'benchmark_session_list_response')
        self.assertLess(CORE.index('function benchmark_session_list_response('),
                        CORE.index('function benchmark_response('),
                        'ucode does not hoist function declarations')
        rpc=CORE[CORE.index('benchmark_status: { args:'):CORE.index('benchmark_stop: { args:')]
        self.assertIn('requested=min(50,max(1,requested))',list_body)
        self.assertIn("index(['awaiting_control','candidate_applied'],s.state)",list_body)
        self.assertIn('truncated:length(all)>length(selected)',list_body)
        for field in ('controlEvidence','candidateEvidence','before','after'):
            self.assertIn(f'delete response.{field};',projection)
            self.assertIn(f'{field}Available',projection)
            self.assertIn(f"session.{field}Available === true",projection)
        self.assertIn('Idempotent projection',projection)
        self.assertIn('benchmark_status_list(msg.limit)',rpc)
        self.assertIn('for (let s in selected) push(projected,benchmark_session_list_response(s));',list_body)
        self.assertIn('sessions:projected',list_body)
        self.assertIn("limit: 0",rpc)
        # The page must fetch full detail by id before rendering promotion.
        self.assertIn('controlEvidenceAvailable',UI)
        self.assertIn('pm.benchmarkStatus(res.session.sessionId)',UI)
        self.assertIn('function renderSessionDetail(res)',UI)

    def test_reward_is_not_sent_if_result_cannot_be_persisted(self):
        body=function_family('benchmark_start', CORE)
        # The controlled-A/B result branch persists the result FIRST and returns
        # early on write failure; only then does it report the outcome (which
        # internally sends via rill_send).  A reward must never be sent for a
        # result that could not be persisted.
        self.assertLess(body.index('benchmark-result-write-failed-after-safe-rollback'), body.index('rill_report_outcome('))

    def test_forwarding_path_is_user_selectable(self):
        self.assertIn('pathSelect',UI)
        body=function_family('benchmark_start', CORE)
        self.assertIn("path_id=msg?.pathId ?? expected_path",body)
        self.assertNotIn("path_id='path:lan-to-wan'",body)

    def test_benchmark_start_requires_explicit_action_id(self):
        # An empty benchmark_start used to default actionId to 'observe' and run
        # a full passive measurement.  The guard must run before system_guard()
        # (and therefore before any session/telemetry work).
        body=function_family('benchmark_start', CORE)
        guard=body.index("error:'benchmark-action-required'")
        self.assertLess(guard, body.index('let guard=system_guard()'))
        self.assertIn("missing:[ 'actionId' ]", body)
        self.assertNotIn("msg?.actionId ?? 'observe'", body)

    def test_rill_benchmark_begin_rejects_stale_context_before_reserving_or_creating_session(self):
        body=function_family('benchmark_start', CORE)
        guard=body.index('rill_binding_context_check(msg?.decisionId, candidate_id, current_context, cur_goal)')
        reject=body.index("error:'rill-decision-context-mismatch'", guard)
        reserve=body.index('rill_binding_reserve(msg?.decisionId,candidate_id', guard)
        lock=body.index('acquire_benchmark_lock(lock_domain, id)', guard)
        session=body.index("let session={schemaVersion:2,sessionId:id,state:'awaiting_control'", guard)
        self.assertLess(guard, reject)
        self.assertLess(reject, reserve)
        self.assertLess(reject, lock)
        self.assertLess(reject, session)
        check=function_body(CORE,'rill_binding_context_check')
        for key in ('candidateId', 'goal', 'contextKey', 'topologyGeneration', 'selectorMode'):
            self.assertIn(key, check)
        self.assertIn('binding.modelGeneration', function_body(CORE,'rill_binding_valid'))
        self.assertIn('binding.bootId != boot_id()', function_body(CORE,'rill_binding_valid'))
        harness=(ROOT/'tools/docker-validate/harness/production_core_rill_test.uc.frag').read_text()
        self.assertIn("_production_goal = 'latency'", harness)
        self.assertIn("executionSource: 'benchmark-rill'", harness)
        self.assertIn("'rill-decision-context-mismatch'", harness)
        self.assertIn('_stale_mismatches.goal === true', harness)
        self.assertIn('_stale_mismatches.contextKey === true', harness)
        self.assertIn('benchmark_list().length == _stale_sessions_before.length', harness)
        self.assertIn('lock_list().length == _stale_locks_before.length', harness)

    def test_terminal_session_stop_releases_experiment_domain_lock(self):
        # A session that is already stopped/failed/completed must still release
        # the experiment-domain lock; otherwise one interrupted run blocks every
        # later benchmark with benchmark-domain-lock-conflict until reboot.
        body=function_body(CORE,'benchmark_stop')
        terminal=body.index("session.state == 'completed'")
        release=body.index('release_benchmark_lock(')
        not_running=body.index("error:'benchmark-session-not-running'")
        self.assertLess(terminal, release)
        self.assertLess(release, not_running)

    def test_acquire_benchmark_lock_reclaims_terminal_holder(self):
        # The domain may only be held by a live experiment. A lock recorded for
        # a missing/terminal/expired session is reclaimed by the next start.
        body=function_body(CORE,'acquire_benchmark_lock')
        self.assertIn('benchmark_session_active(holder)', body)
        self.assertIn('benchmark_session_expired(holder, monotonic_ms())', body)
        live_branch = body[body.index('let holder = json_read'):]
        self.assertLess(live_branch.index('benchmark_session_active(holder)'), live_branch.index('conflict: existing'))

    def test_history_limit_is_rejected_not_silently_clamped(self):
        self.assertIn("error:'invalid-limit'", CORE)
        self.assertNotIn('max(1, +(msg?.limit ?? 100))', CORE)
        self.assertIn('clamped:clamped', CORE)

if __name__=='__main__': unittest.main()
