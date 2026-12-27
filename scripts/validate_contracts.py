#!/usr/bin/env python3
from __future__ import annotations
import ast, json, re, sys
from pathlib import Path
import jsonschema
from po_parser import missing_msgids
ROOT=Path(__file__).resolve().parents[1]
errors=[]
def fail(msg): errors.append(msg)
def load(p):
    try:return json.loads(p.read_text())
    except Exception as e: fail(f'invalid JSON {p.relative_to(ROOT)}: {e}'); return None

# Parse every implementation JSON and validate all frozen profile contracts.
for p in sorted((ROOT/'profiles').glob('*.json'))+sorted((ROOT/'contracts').glob('*.json'))+sorted((ROOT/'schemas').glob('*.json')): load(p)
profile_schema=load(ROOT/'contracts/profile.schema.json')
profiles={p.stem:load(p) for p in (ROOT/'profiles').glob('*.json')}
for name,obj in profiles.items():
    try: jsonschema.Draft202012Validator(profile_schema).validate(obj)
    except Exception as e: fail(f'profile {name}: {getattr(e,"message",e)}')

def resolve(name,stack=()):
    if name in stack: raise ValueError('profile cycle: '+' -> '.join(stack+(name,)))
    if name not in profiles: raise ValueError(f'missing profile {name}')
    fields=['requiredPackages','recommendedPackages','conditionalPackages','expectedCommands','expectedCapabilities','targets']; out={k:[] for k in fields}; chain=[]
    for parent in profiles[name].get('extends',[]):
        m,c=resolve(parent,stack+(name,))
        for k in fields:
            for x in m[k]:
                if x not in out[k]: out[k].append(x)
        for x in c:
            if x not in chain: chain.append(x)
    for k in fields:
        for x in profiles[name].get(k,[]):
            if x not in out[k]: out[k].append(x)
    chain.append(name); return out,chain
for name in profiles:
    try: resolve(name)
    except ValueError as e: fail(str(e))
for p in (ROOT/'profiles').glob('*.json'):
    frozen=ROOT/'docs/planning-v0.3.2/profiles'/p.name
    if frozen.exists() and load(p)!=load(frozen): fail(f'profile drift from frozen plan: {p.name}')

pairs={
'action.example.json':'action.schema.json','fastpath-action.example.json':'action.schema.json','capability.example.json':'capability.schema.json',
'target-ref.example.json':'target-ref.schema.json','topology-path.example.json':'topology-path.schema.json','transaction.example.json':'transaction.schema.json',
'rill-ipc.example.json':'rill-ipc.schema.json','profile.schema.example.json':'profile.schema.json','persistence.example.json':'persistence.schema.json',
'lock.example.json':'lock.schema.json','health.example.json':'health.schema.json','benchmark-session.example.json':'benchmark-session.schema.json',
'companion-measurement.example.json':'companion-measurement.schema.json','authorization.example.json':'authorization.schema.json',
'verified-plan.example.json':'verified-plan.schema.json','autonomy-task.example.json':'autonomy-task.schema.json'}
for ex,sch in pairs.items():
    obj=load(ROOT/'schemas'/ex); schema=load(ROOT/'contracts'/sch)
    if obj is not None and schema is not None:
        try: jsonschema.Draft202012Validator(schema).validate(obj)
        except Exception as e: fail(f'{ex} violates {sch}: {getattr(e,"message",e)}')
# Every formal schema must ship in Core payload and stay identical. `contracts/`
# is the only active source; root `schemas/` contains examples only.
dest=ROOT/'package/performance-manager/files/usr/share/performance-manager/schemas'
for sch in (ROOT/'contracts').glob('*.schema.json'):
    dst=dest/sch.name
    if not dst.exists(): fail(f'runtime schema missing: {sch.name}')
    elif load(sch)!=load(dst): fail(f'runtime schema drift: {sch.name}')
active_ids = {}
for sch in sorted((ROOT/'contracts').glob('*.schema.json')):
    obj = load(sch)
    if obj and obj.get('$id'):
        if obj['$id'] in active_ids: fail(f'duplicate active schema $id: {obj["$id"]}')
        active_ids[obj['$id']] = sch.name
for sch in sorted((ROOT/'schemas').glob('*.schema.json')):
    fail(f'active schema must not live in schemas/: {sch.name}')

core=(ROOT/'package/performance-manager/files/usr/sbin/performance-manager.uc').read_text(); contracts=(ROOT/'package/performance-manager/files/usr/share/performance-manager/contracts.uc').read_text(); make=(ROOT/'package/luci-app-performance-manager-all/Makefile').read_text()
for m in ['ucode-mod-fs','ucode-mod-ubus','ucode-mod-uci','ucode-mod-rtnl','ucode-mod-uloop','ucode-mod-socket','ucode-mod-log','python3-light','python3-ctypes','python3-logging','python3-urllib','iperf3','iputils-ping']:
    if m not in make: fail(f'package dependency missing {m}')
depends_line=next((line for line in make.splitlines() if line.startswith('DEPENDS:=')), '')
for forbidden in ['+performance-manager ', '+luci-app-performance-manager ', '+performance-manager-rill ', '+performance-manager-loopback-endpoint ']:
    if forbidden in depends_line: fail(f'single package must not depend on legacy split package: {forbidden.strip()}')
required_ubus=['status','autonomy_task','autonomy_control','authorization_status','authorization_grant','authorization_change','verified_plan_status','verified_plan_create','verified_plan_approve','verified_plan_reject','verified_plan_apply','verified_plan_restore','capabilities','topology','targets','paths','analyze','recommendations','transactions','locks','history','apply','confirm','rollback','benchmark_start','benchmark_status','benchmark_stop','rill_status','rill_refresh','diagnostics']
assert "cleanup: { args: rpc_args({ reason: 'string' }), call:" in core \
       and "cleanup_owned(req.args?.reason ?? 'package-remove')" in core, \
       'root-only ownership cleanup method/payload policy missing'
publish=core[core.find('conn.publish(UBUS_NAME'):]
for method in required_ubus:
    if not re.search(rf'\b{re.escape(method)}\s*:',publish): fail(f'ubus method missing: {method}')
if "run([ 'sh', '-c'" in core or 'run([ "sh", "-c"' in core: fail('shell -c execution forbidden')
for token in ['pending_marker_path','arm_commit_confirm','deadlineMonotonicMs = monotonic_ms()','core-crash-recovery','boot-recovery-runtime-reset-no-stale-replay','live-state-drift-refuses-stale-rollback']:
    if token not in core: fail(f'transaction safety mechanism missing: {token}')
if core.rfind('uloop.init();')>core.rfind('recover_pending();'): fail('recover_pending runs before uloop initialization')
for token in ['rtnl.listener','[ 16, 17, 24, 25 ]',"'-j', '-4', 'route'","'-j', '-4', 'rule', 'show'",'wanCandidates','routeProvider']:
    if token not in core: fail(f'topology/route mechanism missing: {token}')
for token in ['dns_health()','proxy_health()','vpn_health()','thermal_health()','recent_oom_state()','persistentStorageWritable','high-cpu-steal']:
    if token not in core: fail(f'health mechanism missing: {token}')
for token in ['function profile_package_installed(name)',
              "[ 'performance-manager', 'luci-app-performance-manager', 'performance-manager-rill' ]",
              "package_installed('luci-app-performance-manager-all')",
              'if (!profile_requirement_installed(x, alternatives))']:
    if token not in core: fail(f'all-in-one profile equivalence missing: {token}')
for token in ["'/etc/init.d/packet_steering'","'/usr/libexec/network/packet-steering.uc'","'/usr/libexec/platform/packet-steering.sh'","policy: 'observe-respect'"]:
    if token not in core: fail(f'Native Packet Steering observe/respect missing: {token}')

def function_body(src,name):
    # Extract a single function body by brace matching (skipping strings and
    # comments).  The shipped Core is reordered callee-before-caller, so
    # neighbouring-function slicing would be unstable.
    m=re.search(r'function '+re.escape(name)+r'\s*\(',src)
    if not m: return ''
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


def function_family(src,name):
    matches=list(re.finditer(r"(?m)^function ([A-Za-z_]\w*)\s*\(",src))
    index=next((i for i,m in enumerate(matches) if m.group(1)==name),None)
    if index is None: return ''
    def in_family(member): return member==name or member.startswith(name+'_')
    low=high=index
    while low>0 and in_family(matches[low-1].group(1)): low-=1
    while high+1<len(matches) and in_family(matches[high+1].group(1)): high+=1
    start=matches[low].start()
    end=matches[high+1].start() if high+1<len(matches) else len(src)
    return src[start:end]

# Benchmark must use explicit evidence + the common transaction/rollback engine.
bench=function_family(core,'benchmark_start')
for token in ['companion_evidence_valid(','benchmark_apply_candidate(','rollback_transaction(session.transactionId','validated:reward_result.validated','validated:false']:
    if token not in bench: fail(f'benchmark state-machine mechanism missing: {token}')
if bench.index("rollback_transaction(session.transactionId,'benchmark-complete')")>bench.index('let reward_result=build_reward'): fail('benchmark reward computed before rollback verification')
for unsafe_refusal in ['exact-qdisc-restore-not-proven','no-generic-third-party-sfe-contract']:
    if unsafe_refusal not in core: fail(f'explicit unsafe-provider refusal missing: {unsafe_refusal}')

# Rill boundary, persistence and bounded storage. Rill is an EXTERNAL runtime:
# this repository has no bundled Rust source, daemon, or private executable.
rill_mk=(ROOT/'package/luci-app-performance-manager-all/Makefile').read_text()
if (ROOT/'package/performance-manager-rill/src').exists(): fail('bundled Rill source must not exist (external runtime)')
for token in ['rust/host','rust-package.mk','RUST_PKG_LOCKED:=1','cargo']:
    if token in rill_mk: fail(f'Rill build invariant must NOT be present (external runtime): {token}')
for token in ['Build/Compile','+rill-runtime','/usr/bin/rill-runtime']:
    if token not in rill_mk: fail(f'external Runtime package dependency mechanism missing: {token}')
for token in ['const RILL_RUNTIME_API_VERSION = 3','RILL_RUNTIME_CAPABILITIES','preview-serve','binary-invalid','external-runtime-not-provisioned','RILL_RESOLVED_VERSION']:
    if token not in core: fail(f'Core generic Runtime v3 gate mechanism missing: {token}')
runtime_contract=ROOT/'contracts/rill-runtime.json'
if not runtime_contract.exists(): fail('contracts/rill-runtime.json missing')
else:
    try:
        rill=json.loads(runtime_contract.read_text())
        if rill.get('openwrtPackage',{}).get('binary') != '/usr/bin/rill-runtime': fail('Rill contract binary identity mismatch')
        if rill.get('qualification',{}).get('verdict') != 'PASS': fail('Rill contract qualification is not PASS')
    except Exception as e: fail(f'invalid Rill Runtime contract: {e}')

companion=(ROOT/'companion/pm_companion_agent.py').read_text()
for token in ['pm-companion/v2','shell=False','routerMutation','sessionId','capabilityHash','routeIdentity']:
    if token not in companion: fail(f'Companion v2 boundary missing: {token}')
for token in ['shell=True','uci set','/proc/sys','nft ','iptables']:
    if token in companion: fail(f'Companion mutation primitive forbidden: {token}')

# LuCI required surfaces + full literal zh_Hans coverage.
for page in ['overview','access','optimize','benchmark','capabilities','rill','history','advanced','settings']:
    if not (ROOT/f'package/luci-app-performance-manager/htdocs/luci-static/resources/view/performance-manager/{page}.js').exists(): fail(f'LuCI page missing: {page}')
po=(ROOT/'package/luci-app-performance-manager/po/zh_Hans/performance-manager.po').read_text(); js_ids=set()
for p in (ROOT/'package/luci-app-performance-manager/htdocs/luci-static/resources').rglob('*.js'):
    for m in re.finditer(r"_\('((?:\\.|[^'\\])*)'\)",p.read_text()):
        try: js_ids.add(ast.literal_eval("'"+m.group(1)+"'"))
        except Exception: js_ids.add(m.group(1))
for msg in missing_msgids(po, js_ids): fail(f'zh_Hans missing msgid: {msg}')

# The recommended all-in-one APK must physically own every application layer;
# it is not allowed to regress into a meta package depending on the split APKs.
bundle=(ROOT/'package/luci-app-performance-manager-all/Makefile').read_text()
for token in ['po2lmo','/usr/sbin/performance-manager.uc','luci-app-performance-manager/htdocs',
              'luci-app-performance-manager/root/usr/share/rpcd',
              '/usr/lib/lua/luci/i18n/performance-manager.zh-cn.lmo',
              'performance-manager-loopback-endpoint/files/usr/sbin/performance-manager-loopback-endpoint',
              'performance-manager-loopback-endpoint/files/usr/libexec/performance-manager-loopback/pm_companion_agent.py']:
    if token not in bundle: fail(f'all-in-one physical payload mechanism missing: {token}')
bundle_pkg=re.search(r'define Package/luci-app-performance-manager-all\n(.*?)\nendef',bundle,re.S)
if not bundle_pkg: fail('all-in-one package definition missing')
else:
    for forbidden in ['+performance-manager ', '+luci-app-performance-manager', '+performance-manager-rill', '+rill-runtime ']:
        if forbidden in bundle_pkg.group(1): fail(f'all-in-one meta dependency forbidden: {forbidden}')
    owner_source=re.search(r'^PM_ALL_CONFLICTS:=(.*)$',bundle,re.M)
    owners=set(owner_source.group(1).split()) if owner_source else set()
    for conflict in ['performance-manager','luci-app-performance-manager',
                     'performance-manager-rill', 'performance-manager-loopback-endpoint',
                     'rill-runtime-preview', 'luci-i18n-performance-manager-zh-cn']:
        if conflict not in owners: fail(f'all-in-one split-owner conflict missing: {conflict}')
    if 'CONFLICTS:=$(PM_ALL_CONFLICTS)' not in bundle_pkg.group(1):
        fail('all-in-one IPK conflicts must consume the single owner source')
    if 'EXTRA_DEPENDS:=$(if $(CONFIG_USE_APK),$(foreach conflict,$(PM_ALL_CONFLICTS),!$(conflict) (>=0)$(comma)))' not in bundle_pkg.group(1):
        fail('all-in-one APK negative dependencies must consume the same owner source')
    if re.search(r'^\s*PKGARCH:=all\s*$', bundle, re.M): fail('all-in-one must be architecture-specific')
    if '+rill-runtime' not in bundle_pkg.group(1):
        fail('all-in-one must depend on the shared Stable Runtime provider')
    if '$(INSTALL_BIN) $(RILL_RUNTIME_BINARY)' in bundle or 'RILL_RUNTIME_BINARY?=' in bundle:
        fail('all-in-one must not own or stage a duplicate Runtime binary')
    for token in ['/usr/bin/rill-runtime',
                  'performance-manager-rill/files/lib/upgrade/keep.d/performance-manager-rill']:
        if token not in bundle: fail(f'all-in-one shared Runtime contract missing: {token}')
if 'PROVIDES:=performance-manager-core' not in bundle: fail('all-in-one virtual core capability missing')
if re.search(r'^\s*PROVIDES:=performance-manager\s*$', bundle, re.M) or re.search(r'^\s*PROVIDES:=luci-app-performance-manager\s*$', bundle, re.M):
    fail('all-in-one must not alias split package names through APK PROVIDES')

# Scan only the repository's own files.  In CI the workspace also contains the
# downloaded OpenWrt SDK tree (a subdirectory whose feeds legitimately include
# filenames like ".../0024-spi-pl022-Prompt-warning-....patch"); those must not
# count as this repository shipping a prompt artifact, so walk git-tracked
# files (the SDK tree is untracked), falling back to the on-disk walk when git
# is unavailable.
try:
    import subprocess
    _out = subprocess.run(['git', 'ls-files', '-z'], cwd=ROOT, capture_output=True, text=True)
    _tracked = [ROOT / p for p in _out.stdout.split('\0') if p and (ROOT / p).is_file()]
except Exception:
    _tracked = [p for p in ROOT.rglob('*') if p.is_file() and '__pycache__' not in p.parts and '.git' not in p.parts]
for p in _tracked:
    if p.is_file() and ('提示词' in p.name or re.search(r'(^|[_-])prompt([_.-]|$)', p.name, re.I)):
        fail(f'prompt artifact must not ship: {p.relative_to(ROOT)}')
if errors:
    print(f'CONTRACT VALIDATION FAILED ({len(errors)})'); [print(' -',e) for e in errors]; sys.exit(1)
print(f'CONTRACT VALIDATION PASSED: {len(profiles)} profiles, {len(pairs)} schema examples, {len(required_ubus)} ubus methods, full zh_Hans literal coverage')
