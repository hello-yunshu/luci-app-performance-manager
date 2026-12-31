#!/usr/bin/env node
'use strict';
/*
 * LuCI render smoke harness (host-side, non-compiling).
 *
 * This is NOT a syntax check: it loads each view's `render()` against a real
 * (mock) payload and asserts it does not throw, then exercises the Benchmark
 * view's interactive graph (action switch -> path selector rebuild) to prove
 * there is no temporal-dead-zone or missing-element runtime crash.
 *
 * The LuCI runtime is mimicked with a tiny fake DOM (`E`, element with
 * appendChild/replaceChildren/addEventListener/value) so render logic executes
 * for real; only the browser rendering layer is replaced.  `_()` is backed by
 * the shipped zh_Hans catalog so the smoke run renders exactly the Chinese the
 * user sees and can assert that no raw contract value leaks into the UI.
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const RES = path.join(ROOT, 'package', 'luci-app-performance-manager', 'htdocs', 'luci-static', 'resources');
const VIEW_DIR = path.join(RES, 'view', 'performance-manager');
const PO_FILE = path.join(ROOT, 'package', 'luci-app-performance-manager', 'po', 'zh_Hans', 'performance-manager.po');

/* ---------- zh_Hans catalog ---------- */
function loadPo(file) {
  const map = Object.create(null);
  let id = null, str = '', field = null;
  for (const raw of fs.readFileSync(file, 'utf8').split('\n')) {
    if (raw.startsWith('msgid ')) {
      const v = raw.slice(6);
      id = v.startsWith('"') ? v.slice(1, -1) : '';
      field = 'id';
    } else if (raw.startsWith('msgstr ')) {
      const v = raw.slice(7);
      str = v.startsWith('"') ? v.slice(1, -1) : '';
      if (id !== null) map[id] = str;
      field = 'str';
    } else if (raw.startsWith('"') && field) {
      const frag = raw.slice(1, -1);
      if (field === 'id') id += frag;
      else if (id !== null) map[id] = str += frag;
    } else if (!raw.trim()) {
      field = null;
    }
  }
  return map;
}
const CATALOG = loadPo(PO_FILE);
const EN_CATALOG = loadPo(path.join(ROOT, 'package', 'luci-app-performance-manager', 'po', 'en', 'performance-manager.po'));
function _(s) {
  return Object.prototype.hasOwnProperty.call(CATALOG, s) && CATALOG[s] !== '' ? CATALOG[s] : s;
}

/* ---------- minimal fake DOM ---------- */
class FakeEl {
  constructor(tag, attrs, children) {
    this.tag = tag;
    this.nodeType = 1;
    this.attrs = attrs || {};
    this.children = [];
    this._listeners = {};
    this.disabled = false;
    this.style = {};
    this.classList = {
      add: (name) => { this.attrs['class'] = [this.attrs['class'], name].filter(Boolean).join(' '); },
      remove: (name) => { this.attrs['class'] = String(this.attrs['class'] || '').split(/\s+/).filter((c) => c && c !== name).join(' '); },
      contains: (name) => String(this.attrs['class'] || '').split(/\s+/).includes(name),
    };
    if (this.attrs.class) this.class = this.attrs['class'];
    /* LuCI's `dom.append` stringifies every array member that is not a node and
     * guards with `children !== null` — the ARRAY, never the member — so a null
     * element inside a children array renders as the literal text "null".
     * Mirror that exactly, otherwise the smoke run cannot see the leak. */
    if (Array.isArray(children))
      children.forEach((c) => {
        if (c instanceof FakeEl) this.appendChild(c);
        else this.children.push(String(c));
      });
    else if (children != null)
      this.appendChild(children);
  }
  get firstChild() { return this.children[0] || null; }
  get parentNode() { return this.parent || null; }
  get value() { return this._value !== undefined ? this._value : (this.attrs.value !== undefined ? String(this.attrs.value) : (this.options.length ? this.options[0].attrs.value : '')); }
  set value(v) { this._value = v; }
  appendChild(c) { if (c != null) this.children.push(c); if (c instanceof FakeEl) c.parent = this; return c; }
  replaceChildren(...nodes) { this.children = []; nodes.forEach((n) => this.appendChild(n)); }
  insertBefore(node, before) { const i = this.children.indexOf(before); if (i < 0) this.appendChild(node); else this.children.splice(i, 0, node); node.parent = this; return node; }
  replaceWith(node) {
    if (!this.parent) throw new Error('replaceWith requires a parent');
    const i = this.parent.children.indexOf(this);
    this.parent.children[i] = node; node.parent = this.parent; return node;
  }
  focus() { globalThis.__pmFocusedElement = this; }
  querySelector(selector) {
    if (selector === 'h3') {
      const visit = (n) => {
        if (!(n instanceof FakeEl)) return null;
        if (n.tag === 'h3') return n;
        for (const c of n.children || []) { const hit = visit(c); if (hit) return hit; }
        return null;
      };
      return visit(this);
    }
    if (selector.startsWith('.')) return byClass(this, selector.slice(1));
    return null;
  }
  querySelectorAll(selector) {
    const matches = [];
    const visit = (node) => {
      if (!(node instanceof FakeEl)) return;
      const attrs = node.attrs || {};
      if (selector === '[data-pm-auth]' && attrs['data-pm-auth'] != null)
        matches.push(node);
      else if (selector === '[data-pm-task-action]' && attrs['data-pm-task-action'] != null)
        matches.push(node);
      else if (selector === 'input[name="pm-autopilot-target"]:checked' &&
          node.tag === 'input' && attrs.name === 'pm-autopilot-target' && node.checked)
        matches.push(node);
      else if (selector === 'input[name="pm-autopilot-benchmark"]:checked' &&
          node.tag === 'input' && attrs.name === 'pm-autopilot-benchmark' && node.checked)
        matches.push(node);
      else if (selector === 'input[name="pm-autopilot-benchmark"]' &&
          node.tag === 'input' && attrs.name === 'pm-autopilot-benchmark')
        matches.push(node);
      else if (selector === 'input[name="pm-autopilot-active-network-tests"]' &&
          node.tag === 'input' && attrs.name === 'pm-autopilot-active-network-tests')
        matches.push(node);
      else if (selector === 'input[name="pm-auth-active-network-tests"]:checked' &&
          node.tag === 'input' && attrs.name === 'pm-auth-active-network-tests' && node.checked)
        matches.push(node);
      else if (selector === 'button, input, select, textarea' &&
          ['button', 'input', 'select', 'textarea'].includes(node.tag))
        matches.push(node);
      else if (selector === 'input[name="pm-autopilot-active-network-tests"]:checked' &&
          node.tag === 'input' && attrs.name === 'pm-autopilot-active-network-tests' && node.checked)
        matches.push(node);
      (node.children || []).forEach(visit);
    };
    visit(this);
    return matches;
  }
  get className() { return String(this.attrs.class || ''); }
  set className(value) { this.attrs.class = String(value); }
  getAttribute(name) { return this.attrs[name] == null ? null : String(this.attrs[name]); }
  addEventListener(evt, fn) { (this._listeners[evt] = this._listeners[evt] || []).push(fn); }
  setAttribute(name, value) { this.attrs[name] = String(value); }
  removeAttribute(name) { delete this.attrs[name]; }
  hasAttribute(name) { return Object.prototype.hasOwnProperty.call(this.attrs, name); }
  matches(selector) {
    if (selector === 'button, input, select, textarea')
      return ['button', 'input', 'select', 'textarea'].includes(this.tag);
    return false;
  }
  dispatch(evt) { (this._listeners[evt] || []).forEach((fn) => fn({})); }
  get options() { return this.children.filter((c) => c.tag === 'option'); }
  get textContent() { return this.children.map((c) => (typeof c === 'string' ? c : c.textContent)).join(''); }
  set textContent(value) { this.children = value == null ? [] : [String(value)]; }
}

function E(a, b, c) {
  if (Array.isArray(a)) return new FakeEl('#fragment', null, b || []);
  return new FakeEl(a, b, c);
}
/* LuCI's `_()` returns a string whose `.format()` substitutes %s / {n}. */
String.prototype.format = function () {
  const args = Array.prototype.slice.call(arguments);
  return this.replace(/%[sd]/g, () => String(args.shift()))
             .replace(/\{(\d+)\}/g, (m, i) => (args[i] != null ? String(args[i]) : m));
};

/* ---------- element search helper ---------- */
function byAria(root, label) {
  if (!root) return null;
  if (root.attrs && root.attrs['aria-label'] === label) return root;
  for (const c of root.children || []) {
    if (typeof c === 'string') continue;
    const hit = byAria(c, label);
    if (hit) return hit;
  }
  return null;
}

function byClass(root, className) {
  if (!root) return null;
  if (root.attrs && String(root.attrs.class || '').split(/\s+/).includes(className)) return root;
  for (const c of root.children || []) {
    if (typeof c === 'string') continue;
    const hit = byClass(c, className);
    if (hit) return hit;
  }
  return null;
}

/* Everything the user reads without expanding a disclosure.  <summary> is
 * always visible, so it is included; the disclosure body is covered by the
 * separate raw-JSON check. */
function visibleText(node) {
  if (node == null) return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (node.tag === 'details')
    return (node.children || []).filter((c) => c && c.tag === 'summary').map(visibleText).join(' ');
  return (node.children || []).map(visibleText).join(' ');
}

/* Text carried by attributes that assistive tech or the user reads directly. */
function attributeText(node) {
  if (node == null || typeof node !== 'object') return '';
  const out = [];
  for (const key of ['aria-label', 'title', 'placeholder', 'alt']) {
    if (typeof node.attrs?.[key] === 'string') out.push(node.attrs[key]);
  }
  for (const c of node.children || []) out.push(attributeText(c));
  return out.join('\n');
}

function allText(node) {
  if (node == null) return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  return (node.children || []).map(allText).join(' ');
}

/* ---------- LuCI module shims ---------- */
function stripRequires(body) {
  return body.split('\n').filter((l) => !/^\s*'require\s/.test(l) && !/^\s*'use strict';?/.test(l)).join('\n');
}

function loadModule(file, globals) {
  const src = stripRequires(fs.readFileSync(file, 'utf8'));
  const keys = Object.keys(globals);
  const vals = Object.values(globals);
  const body = `return (function(){ ${src}\n})();`;
  // eslint-disable-next-line no-new-func
  return new Function(...keys, `"use strict"; ${body}`)(...vals);
}

/* Minimal `form` (settings view).  Option labels, descriptions and list values
 * are rendered as text so the settings page is subject to the same language
 * and raw-value assertions as the other pages. */
function Opt(label) {
  this.label = label;
  this.description = '';
  this._values = [];
  this.value = function (value, text) { if (text != null) this._values.push(text); };
  this.depends = function () {};
  this.default = null;
  this.readonly = false;
  this.disabled = false;
  this.enabled = false;
  this.placeholder = '';
}
let lastFormMap = null;
function Sec(title, description) {
  this.title = title;
  this.description = description || '';
  this._opts = [];
  this._tabs = [];
  this.option = function (kind, key, label) { const o = new Opt(label); this._opts.push(o); return o; };
  this.tab = function (name) { this._tabs.push(name); };
  this.taboption = function (tab, kind, key, label) { return this.option(kind, key, label); };
}
function FormMap(title, description) {
  this.title = title;
  this.description = description;
  this._sections = [];
  this.section = function (kind, name, type, title, sectionDescription) { const s = new Sec(title, sectionDescription); this._sections.push(s); return s; };
  this.save = function () { return Promise.resolve(); };
  this.render = function () {
    lastFormMap = this;
    return E('form', null, this._sections.map((s) => E('fieldset', null, [
      E('legend', null, [s.title]),
      s.description || '',
      ...s._opts.map((o) => E('div', null, [o.label, o.description || '', ...o._values]))
    ])));
  };
}
const form = {
  Map: FormMap,
  NamedSection: Symbol('NamedSection'), Flag: Symbol('Flag'), ListValue: Symbol('ListValue'), Value: Symbol('Value'),
};

const rpc = { declare: (d) => (...args) => {
  if (d && d.object === 'uci') {
    if (d.method === 'apply') {
      uciState.calls.push(['rpc-apply', ...args]);
      return Promise.resolve(0);
    }
    if (d.method === 'confirm') {
      uciState.calls.push(['rpc-confirm']);
      return Promise.resolve(0);
    }
  }
  return Promise.resolve({ ok: false, error: 'rpc-unavailable-in-smoke' });
} };
const pm = { status: rpc.declare({}), capabilities: rpc.declare({}), topology: rpc.declare({}),
  recommendations: rpc.declare({}), transactions: rpc.declare({}), locks: rpc.declare({}),
  history: rpc.declare({}), rill: rpc.declare({}), diagnostics: rpc.declare({}), apply: rpc.declare({}),
  runtimeManagerStatus: rpc.declare({}),
  rillRefresh: rpc.declare({}), authorizationGrant: rpc.declare({}), authorizationChange: rpc.declare({}),
  autonomyTask: rpc.declare({}), autonomyControl: rpc.declare({}),
  targets: rpc.declare({}),
  confirm: rpc.declare({}), rollback: rpc.declare({}), benchmarkStart: rpc.declare({}),
  benchmarkStatus: rpc.declare({}), benchmarkStop: rpc.declare({}), verifiedPlanStatus: rpc.declare({}),
  verifiedPlanCreate: rpc.declare({}), verifiedPlanApprove: rpc.declare({}), verifiedPlanReject: rpc.declare({}),
  verifiedPlanApply: rpc.declare({}), verifiedPlanRestore: rpc.declare({}) };
const notifications = [];
globalThis.document = { createElement: (tag) => E(tag, null) };
const ui = { addNotification: (level, node, type) => { notifications.push({ level, node, type }); } };
const view = { extend: (o) => o };
/* LuCI 26 loads module factories through baseclass.extend(); a plain object
 * literal is rejected as "factory yields invalid constructor". */
const baseclass = { extend: (o) => o };
const labels = loadModule(path.join(RES, 'performance-manager', 'labels.js'), { _, baseclass });
const L = { hasViewPermission: () => true, url: (...parts) => '/cgi-bin/luci/' + parts.join('/') };
class FakeMutationObserver {
  constructor(callback) { this.callback = callback; this.observe = (root, options) => { this.root = root; this.options = options; }; }
}
const mutationObservers = [];
const MutationObserver = function(callback) {
  const observer = new FakeMutationObserver(callback);
  mutationObservers.push(observer);
  return observer;
};
const puModule = loadModule(path.join(RES, 'performance-manager', 'ui.js'), { E, _, baseclass, pm, labels, ui, L, MutationObserver });
const pu = puModule;

const uciState = { values: {}, calls: [] };
const uci = {
  state: uciState,
  load: (conf) => Promise.resolve(uciState.values[conf] || {}),
  get: (conf, sid, opt) => {
    const section = uciState.values[conf] && uciState.values[conf][sid];
    if (!section) return null;
    return opt == null ? section : (section[opt] == null ? null : section[opt]);
  },
  add: (conf, type, name) => {
    uciState.values[conf] = uciState.values[conf] || {};
    uciState.values[conf][name] = { '.type': type, '.name': name };
    uciState.calls.push(['add', conf, type, name]);
    return name;
  },
  set: (conf, sid, opt, val) => {
    uciState.values[conf] = uciState.values[conf] || {};
    uciState.values[conf][sid] = uciState.values[conf][sid] || { '.name': sid };
    uciState.values[conf][sid][opt] = val;
    uciState.calls.push(['set', conf, sid, opt, val]);
  },
  unset: (conf, sid, opt) => {
    if (uciState.values[conf] && uciState.values[conf][sid])
      delete uciState.values[conf][sid][opt];
    uciState.calls.push(['unset', conf, sid, opt]);
  },
  save: () => { uciState.calls.push(['save']); return Promise.resolve(); },
  apply: () => { uciState.calls.push(['apply']); return Promise.resolve(0); }
};

const onboarding = loadModule(path.join(RES, 'performance-manager', 'onboarding.js'), { E, _, ui, pu, labels, uci, rpc, baseclass });
const baseGlobals = { E, _, view, ui, pu, pm, rpc, form, uci, baseclass, labels, onboarding, L, JSON, Object, Array, String, Number };
baseGlobals.components = loadModule(path.join(RES, 'performance-manager', 'components.js'), baseGlobals);

/* ---------- mock backend payloads ---------- */
const mockTx = {
  transactionId: '5f0c9a1e-1111-4222-8333-444455556666', actionId: 'nic.ring.floor',
  state: 'awaiting_confirm', applyTarget: 'netdev:eth0', bootId: 'a1b2c3d4-0000-4000-8000-123456789012',
};
const mockStatus = {
  version: '1.0.0-rc', running: true, automation: 'conservative', goal: 'balanced',
  telemetry: true, failsafe: true, topologyGeneration: 9,
  platform: { hyperv: true, kvm: false },
  rill: { status: 'Runtime · Available', version: '0.9.1' }, healthGuard: { pass: true, reasons: ['high-cpu-load'] },
  profile: { id: 'recommended', healthy: true, degraded: false },
  nativePacketSteering: { provider: 'openwrt-netifd', availability: 'available', ownership: 'user' },
};
const mockTopology = {
  paths: [{
    id: 'path:lan-to-wan', workloadClass: ['plain_forwarding'], lanInterface: 'lan', wanInterface: 'wan',
    routeResolved: true, routeIdentity: 'abc123def456', routeProvider: 'netifd-fallback',
    targetRefs: ['netdev:eth0'],
  }],
};
const mockCaps = [{
  id: 'network.packet_steering.native', provider: 'openwrt-netifd', availability: 'available',
  scope: 'system', confidence: 'high', adjustable: false, policy: 'observe-respect', targetRef: 'netdev:eth0',
}];
const mockRill = { status: 'Runtime · Available', rillVersion: '0.9.1', transport: 'connected', protocolVersion: 2 };
const mockFeedback = {
  event: 'rill.outcome.accepted',
  data: { actionId: 'tcp.cc', goal: 'latency', reward: 0.2, measurementQuality: 'controlled_ab', accepted: true },
};
const mockRec = {
  benchmarkActions: [
    { id: 'network.backlog', status: 'ready', evaluationSemantics: 'forwarding', evaluationPaths: ['path:lan-to-wan', 'path:local-endpoint'] },
    { id: 'tcp.cc', status: 'ready', evaluationSemantics: 'local', evaluationPaths: ['path:lan-to-wan'] },
    { id: 'qdisc.replace', status: 'blocked', evaluationSemantics: 'blocked', evaluationPaths: [] },
  ],
  actions: [{
    id: 'nic.ring.floor', applyTarget: 'netdev:eth0', affectedTargets: ['netdev:eth0'],
    evaluationPaths: ['path:lan-to-wan'], risk: 'safe',
    reason: 'Hyper-V hv_netvsc ring is below the conservative 1024 floor while hardware maximum supports it.',
  }],
  observations: [{ id: 'network.packet_steering.native', detail: 'Native OpenWrt provider detected; no ownership seizure.' }],
  learnedAdvisory: [{ actionId: 'benchmark.kernel-network', kind: 'benchmark', authority: 'advisory-only', confidence: 0.62, decisionId: 'd-1' }],
  smartSelection: {
    learningStage: 'warming', selectedActionId: 'nic.ring.floor',
    selectedCandidateId: 'nic.ring.floor@target=deadbeef|path=cafebabe',
    confidence: 0.71, lastReward: 0.08, autoEligible: true, coreRecommendation: 'nic.ring.floor',
    drifted: false, reason: 'runtime-selected-eligible-candidate',
    ranking: [{ actionId: 'nic.ring.floor', score: 0.71 }, { actionId: 'tcp.cc', score: 0.4 }],
    blockedReasons: [{ actionId: 'tcp.cc', reason: 'action-cooldown', cooldownRemaining: 125000 }],
    context: {
      profile: 'recommended', goal: 'balanced', pathId: 'path:lan-to-wan', workloadClass: ['plain_forwarding'],
      topologyGeneration: 9, routeIdentity: 'abc123def456', integrationState: { openclash: true, sqm: false },
    },
    lastOutcome: { candidateId: 'c1', businessActionId: 'nic.ring.floor', reward: 0.08, measurementQuality: 'controlled_ab', validated: true },
    candidateHistory: { recentRewardMean: 0.08, successCount: 3, failureCount: 0, rollbackCount: 0, cooldownReason: 'action-cooldown' },
    validatedSamples: 4, minimumSamples: 6,
  },
};
const mockPayloads = {
  overview: [mockStatus, mockTopology, { transactions: [mockTx] }, { found: true, task: {
    taskId: 'task-1234abcd-1000', revision: 1, status: 'blocked', summary: 'Required components are missing.',
    blockers: [{ code: 'required_components_missing' }],
  } }],
  optimize: mockRec,
  capabilities: [{ capabilities: mockCaps }, mockTopology],
  history: [{ transactions: [mockTx] }, { locks: [] }, { history: [mockFeedback], runtimeHistory: [] }],
  rill: [mockRill, mockRec],
  benchmark: mockRec,
};

(async () => {
let failures = 0;
async function expect(name, fn) {
  try {
    await fn();
    console.log('ok  - ' + name);
  } catch (e) {
    failures++;
    console.error('FAIL- ' + name + ': ' + (e && e.stack ? e.stack : e));
  }
}

const PAGES = ['overview', 'access', 'optimize', 'capabilities', 'rill', 'history', 'benchmark', 'settings', 'advanced'];
const LABELS_SRC = fs.readFileSync(path.join(RES, 'performance-manager', 'labels.js'), 'utf8');

await expect('field without help omits a null DOM child', () => {
  const strictE = (tag, attrs, children) => {
    if (Array.isArray(children) && children.includes(null))
      throw new Error('null passed as a DOM child');
    return E(tag, attrs, children);
  };
  const strictPu = loadModule(path.join(RES, 'performance-manager', 'ui.js'), { E: strictE, _, baseclass, pm, labels, ui });
  const rendered = strictPu.field('Label', E('select'), undefined);
  if (!visibleText(rendered).includes('Label')) throw new Error('field label is missing');
});

/* Read the real mapping tables so coverage is driven by every value the module
 * knows about, not by a hand-picked sample. */
function tableKeys(name) {
  const start = LABELS_SRC.indexOf(`const ${name} = {`);
  if (start < 0) throw new Error('labels table not found: ' + name);
  let i = LABELS_SRC.indexOf('{', start), depth = 0, end = -1;
  for (; i < LABELS_SRC.length; i++) {
    if (LABELS_SRC[i] === '{') depth++;
    else if (LABELS_SRC[i] === '}' && --depth === 0) { end = i; break; }
  }
  const keys = [];
  for (const line of LABELS_SRC.slice(i === -1 ? 0 : LABELS_SRC.indexOf('{', start), end + 1).split('\n')) {
    const m = line.match(/^\t'?([A-Za-z0-9][A-Za-z0-9._:@-]*)'?\s*:\s*(?:_\(|\{)/);
    if (m) keys.push(m[1]);
  }
  return keys;
}
const TABLE_NAMES = (LABELS_SRC.match(/^const ([A-Z_]+) = \{/gm) || [])
  .map((l) => l.match(/^const ([A-Z_]+) = \{/)[1]);
const CATALOG_KEYS = TABLE_NAMES.flatMap((t) => tableKeys(t));
const RUNTIME_STATUS_VALUES = [
  'Runtime · Disabled', 'Runtime · Binary invalid', 'Runtime · Not provisioned', 'Runtime · Unavailable',
  'Runtime · Version mismatch', 'Runtime · Error', 'Runtime · Missing capabilities', 'Runtime · Unhealthy',
  'Runtime · Learning', 'Runtime · Available',
];
/* Values the ucode backend actually emits into smartSelection.reason,
 * rill.reason, blockedReasons[].reason and candidateHistory.cooldownReason. */
const BACKEND_REASONS = [
  'external-runtime-not-provisioned', 'runtime-spawn-failed', 'runtime-exit-7', 'empty-response', 'bad-response',
  'oversized-local-context', 'unsupported-operation', 'runtime-state-invalid', 'sent-unknown-journal-failed',
  'throttled', 'no-available-actions', 'invalid-observe-response', 'binding-registration-failed',
  'runtime-version-mismatch', 'runtime-unavailable', 'missing-required-capability', 'model-unhealthy',
  'duplicate-candidate-id', 'duplicate-ranking-candidate-id', 'rill-selected-candidate-missing',
  'rill-score-invalid', 'rill-ranking-candidate-unknown', 'mode-policy-blocked', 'target-unresolved',
  'compatibility-blocked', 'action-cooldown', 'negative-reward', 'validated-success', 'success-debounce',
  'health-regression-rollback', 'execution-failure', 'response-not-object', 'ok-not-boolean',
  'status-fields-invalid', 'status-version-missing', 'decision-id-invalid', 'recommendation-invalid',
  'confidence-invalid', 'scores-invalid', 'score-row-invalid', 'score-candidate-duplicate',
  'score-action-unknown', 'recommendation-action-unknown', 'outcome-not-accepted',
  'disabled', 'not-provisioned', 'binary-invalid', 'starting', 'incompatible', 'unhealthy', 'unavailable',
];
const UNKNOWN_REASON_TEXT = _('Unrecognized reason, see technical details');

function escapeRe(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

function findByText(root, tag, text) {
  if (root == null || typeof root !== 'object') return null;
  if (root.tag === tag && String(root.textContent || '').includes(text)) return root;
  for (const c of root.children || []) {
    const hit = findByText(c, tag, text);
    if (hit) return hit;
  }
  return null;
}

/* ---------- catalog and backend enum coverage ---------- */
await expect('zh_Hans catalog is complete and non-empty', () => {
  const empty = Object.keys(CATALOG).filter((k) => k !== '' && !CATALOG[k]);
  if (empty.length) throw new Error('empty translations: ' + empty.slice(0, 5).join(', '));
});
await expect('en catalog mirrors the zh_Hans msgid set', () => {
  const zh = Object.keys(CATALOG).filter((k) => k !== '');
  const en = Object.keys(EN_CATALOG).filter((k) => k !== '');
  const missing = zh.filter((k) => !(k in EN_CATALOG));
  const extra = en.filter((k) => !(k in CATALOG));
  if (missing.length || extra.length)
    throw new Error(`catalog drift: missing in en ${missing.slice(0, 5).join(' | ')}; extra in en ${extra.slice(0, 5).join(' | ')}`);
  const bad = en.filter((k) => EN_CATALOG[k] !== k);
  if (bad.length) throw new Error('en translations must equal msgid: ' + bad.slice(0, 5).join(' | '));
});
await expect('every Rill runtime status maps to text', () => {
  for (const value of RUNTIME_STATUS_VALUES) {
    const text = labels.runtimeStatus(value);
    if (text === _('Unknown state')) throw new Error('unmapped runtime status: ' + value);
  }
  if (labels.runtimeStatusOverview('Runtime · Not provisioned') !== _('Not provisioned'))
    throw new Error('overview runtime status should use its concise translated label');
  if (labels.runtimeStatusOverview('Runtime · Available') !== _('Available'))
    throw new Error('overview available runtime status should be concise');
  if (labels.runtimeStatus('Runtime · Not provisioned') !== _('Runtime not provisioned'))
    throw new Error('Rill runtime detail should retain its full status label');
});
await expect('every backend Rill reason maps to text (plain and rill- prefixed)', () => {
  for (const value of BACKEND_REASONS) {
    for (const key of [value, 'rill-' + value]) {
      const text = labels.smartReason(key);
      if (text === UNKNOWN_REASON_TEXT || text === '—') throw new Error('unmapped Rill reason: ' + key);
    }
  }
});
await expect('every ERROR_CODE table key resolves instead of falling back', () => {
  for (const key of tableKeys('ERROR_CODE')) {
    const text = labels.errorSummary(key);
    if (text === _('Unknown error, see technical details')) throw new Error('unmapped error code: ' + key);
  }
});
/* The shared rill-runtime-manager reports these codes verbatim in its RPC
 * result.  Package actions surface the code, so an unmapped one turns a precise
 * manager failure into "未知错误，详见技术详情". */
const MANAGER_ERROR_CODES = [
  'feed-not-configured', 'feed-refresh-failed', 'legacy-feed-configured',
  'legacy-runtime-migration-required', 'legacy-preview', 'package-manager-busy',
  'package-manager-failed', 'package-manager-unavailable', 'package-action-not-supported',
  'package-not-allowed', 'trust-key-missing', 'runtime-not-installed',
  'runtime-binary-missing', 'runtime-package-unavailable', 'runtime-repair-required',
  'runtime-unsupported-architecture', 'unknown-runtime-owner',
  'consumer-runtime-incompatible', 'consumer-compatibility-unknown', 'unsupported-release',
];
await expect('every rill-runtime-manager error code maps to text', () => {
  for (const code of MANAGER_ERROR_CODES) {
    const text = labels.errorSummary(code);
    if (text === _('Unknown error, see technical details')) throw new Error('unmapped manager error code: ' + code);
  }
});

/* ---------- percent / duration / identity / error formatting ---------- */
await expect('percent renders ratios above 1 as percentages', () => {
  const cases = [[1.2, '120%'], [2, '200%'], [0.4, '40%'], [0.085, '8.5%'], [-0.2, '-20%'], [0, '0%']];
  for (const [input, want] of cases) {
    const got = labels.percent(input);
    if (got !== want) throw new Error(`percent(${input}) = ${got}, want ${want}`);
  }
});
await expect('duration keeps Chinese units and singular forms', () => {
  const cases = [[1000, _('About 1 second')], [125000, _('About %s min %s sec').format(2, 5)], [60000, _('About 1 minute')]];
  for (const [input, want] of cases) {
    const got = labels.duration(input);
    if (got !== want) throw new Error(`duration(${input}) = ${got}, want ${want}`);
  }
});
await expect('raw identifiers are reported without exposing short UUIDs', () => {
  const value = labels.reference('5f0c9a1e-1111-4222-8333-444455556666');
  if (!value.includes(_('Recorded, see technical details'))) throw new Error('reference() did not use the human label');
  if (/\b[0-9a-f]{8}\b/.test(value)) throw new Error('reference() leaked a truncated UUID');
  if (labels.transaction('5f0c9a1e-1111-4222-8333-444455556666') !== _('Change transaction'))
    throw new Error('transaction() must render a human title, not a short UUID');
});
await expect('errorSummary is readable and never repeats the details suffix', () => {
  const a = labels.errorSummary('lock-conflict: lock exists');
  if (a !== _('Another operation holds the required lock')) throw new Error('lock-conflict not readable: ' + a);
  const b = labels.errorSummary({ ok: false, error: 'transaction-not-found' });
  if (b !== _('The transaction no longer exists')) throw new Error('object error not readable: ' + b);
  const authorization = labels.errorSummary({ ok: false, error: 'temporary-experiment-authorization-required' });
  if (authorization !== _('Grant temporary experiment permission before starting a controlled test'))
    throw new Error('controlled-test authorization refusal is not readable: ' + authorization);
  const activeNetwork = labels.errorSummary({ ok: false, error: 'active-network-test-authorization-required' });
  if (activeNetwork !== _('Grant separate active network test permission before starting this test'))
    throw new Error('active-network authorization refusal is not readable: ' + activeNetwork);
  const promotion = labels.errorSummary({ ok: false, error: 'benchmark-evidence-does-not-meet-promotion-gates' });
  if (promotion !== _('The test did not meet the requirements for a verified plan. Review the promotion checks below.'))
    throw new Error('verified-plan promotion refusal is not readable: ' + promotion);
  const c = labels.errorSummary('something-unmapped: detail');
  if ((c.match(/详见技术详情/g) || []).length > 1) throw new Error('details suffix repeated: ' + c);
  for (const state of ['no-available-actions', 'invalid-observe-response', 'binding-registration-failed',
    'throttled', 'empty-response', 'bad-response', 'runtime-spawn-failed',
    'external-runtime-not-provisioned', 'runtime-state-invalid']) {
    const text = labels.errorSummary({ ok: false, state });
    if (text === _('Unknown error, see technical details') || text === UNKNOWN_REASON_TEXT)
      throw new Error('Rill failure state is not readable: ' + state);
  }
});

/* ---------- render every view, including settings and advanced ---------- */
const MOCK = {
  access: [mockStatus, { targets: [] }, { pairs: [] }, mockRec],
  overview: [mockStatus, mockTopology, { transactions: [mockTx] }, { found: true, task: {
    taskId: 'task-1234abcd-1000', revision: 1, status: 'blocked', summary: 'Required components are missing.',
    blockers: [{ code: 'required_components_missing' }],
  } }],
  optimize: mockRec,
  capabilities: [{ capabilities: mockCaps }, mockTopology],
  history: [{ transactions: [mockTx] }, { locks: [] }, { history: [mockFeedback], runtimeHistory: [] }],
  rill: [mockRill, mockRec],
  benchmark: mockRec,
  settings: undefined,
  advanced: [mockStatus, { capabilities: mockCaps }, mockTopology, mockRec, { transactions: [mockTx] }, { locks: [] }, { resources: {} }],
};
const EMPTY = {
  access: [{}, {}, {}, {}],
  overview: [{}, {}, { transactions: [] }, { found: false }],
  optimize: { actions: [], observations: [], learnedAdvisory: [], benchmarkActions: [], smartSelection: null },
  capabilities: [{ capabilities: [] }, { paths: [] }],
  history: [{ transactions: [] }, { locks: [] }, { history: [], runtimeHistory: [] }],
  rill: [{}, { history: [] }],
  benchmark: { benchmarkActions: [], learnedAdvisory: [] },
  settings: undefined,
  advanced: [{}, {}, {}, {}, {}, {}, {}],
};

for (const name of PAGES) {
  await expect('render ' + name, () => {
    const module = loadModule(path.join(VIEW_DIR, name + '.js'), baseGlobals);
    if (!module || typeof module.render !== 'function') throw new Error('view does not expose render()');
    const rendered = module.render(MOCK[name]);
    if (!byClass(rendered, 'ys-tool-footer')) throw new Error('shared footer missing');
    const text = visibleText(rendered) + ' ' + attributeText(rendered);
    if (!/[\u4e00-\u9fff]/.test(visibleText(rendered))) throw new Error('page rendered without Chinese text');
    if (text.length < 40) throw new Error('page rendered almost no text');
  });
  await expect('render empty state: ' + name, () => {
    const module = loadModule(path.join(VIEW_DIR, name + '.js'), baseGlobals);
    const rendered = module.render(EMPTY[name]);
    if (!byClass(rendered, 'ys-tool-footer')) throw new Error('shared footer missing');
    if (!/[\u4e00-\u9fff]/.test(visibleText(rendered))) throw new Error('empty state rendered without Chinese text');
  });
}

await expect('pairing keeps idle commands empty and shows WAN fields only for a server', () => {
  const root = loadModule(path.join(VIEW_DIR, 'access.js'), baseGlobals).render(MOCK.access);
  const role = byClass(root, 'pm-pair-field').children.find(node => node.tag === 'select');
  const fields = byClass(root, 'pm-endpoint-wan-target');
  if (byClass(root, 'pm-pair-command').children.length || !fields.attrs.hidden)
    throw new Error('unexpected command or WAN inputs before role selection');
  role.value = 'wan-server';
  role.dispatch('change');
  if (fields.hidden !== false) throw new Error('WAN fields stayed hidden');
  role.value = 'lan-client';
  role.dispatch('change');
  if (!fields.hidden) throw new Error('WAN fields still visible for LAN role');
});

await expect('expert tabs swap only their local panel and reuse loaded tools', async () => {
  const previous = L.require, env = L.env;
  const calls = [];
  L.env = { dispatchpath: ['admin', 'services', 'performance-manager', 'optimize'] };
  L.require = async name => {
    calls.push(name);
    const id = name.split('.').pop();
    const tool = loadModule(path.join(VIEW_DIR, id + '.js'), baseGlobals);
    return { load: async () => MOCK[id], render: data => tool.render(data) };
  };
  try {
    const root = pu.expertTabs([E('p', {}, ['policy'])]);
    const items = byClass(root, 'cbi-tabmenu').children;
    const panels = root.children.slice(1);
    if (items.length !== 5 || calls.length) throw new Error('expert tabs must be lazy');
    for (const index of [1, 2, 3, 4, 0, 1]) {
      const tab = items[index].children[0];
      tab._listeners.click[0]({ preventDefault() {} });
      await new Promise(resolve => setImmediate(resolve));
      if (tab.attrs['aria-selected'] !== 'true' || panels[index].hidden ||
          panels.filter(p => !p.hidden).length !== 1 || !panels[index].children.length ||
          byClass(panels[index], 'ys-tool-footer') || byClass(panels[index], 'pm-page'))
        throw new Error('incorrect inline expert panel ' + index);
    }
    if (calls.length !== 4) throw new Error('tool was loaded twice');
  } finally { L.require = previous; L.env = env; }
});

await expect('overview renders the background task state and user controls', () => {
  const module = loadModule(path.join(VIEW_DIR, 'overview.js'), baseGlobals);
  const rendered = module.render(MOCK.overview);
  if (byClass(rendered, 'pm-access') || byClass(rendered, 'pm-pairing') || !byClass(byClass(rendered, 'pm-autonomy-task'), 'pm-access-link'))
    throw new Error('overview must link to the separate authorization page');
  const access = loadModule(path.join(VIEW_DIR, 'access.js'), baseGlobals).render(MOCK.access);
  if (!byClass(access, 'pm-access') || !byClass(access, 'pm-pairing'))
    throw new Error('authorization or pairing missing from access page');
  const card = byClass(rendered, 'pm-autonomy-task');
  if (!card || !visibleText(card).includes(_('Background optimization task')))
    throw new Error('background task card is missing');
  if (!visibleText(card).includes(_('Required Performance Manager components are missing.')))
    throw new Error('task blocker is not localized and visible');
  const actions = card.querySelectorAll('[data-pm-task-action]').map((node) => node.attrs['data-pm-task-action']);
  if (!actions.includes('retry') || !actions.includes('cancel'))
    throw new Error('blocked task does not expose retry and cancel actions');
});

await expect('overview guide turns a revoked authorization into one clear beginner action', async () => {
	const module = loadModule(path.join(VIEW_DIR, 'overview.js'), baseGlobals);
	const status = { ...mockStatus, authorization: { revision: 4, mode: 'smart_approval', status: 'revoked', scopes: [], targetRefs: [] } };
	const task = { taskId: 'task-guide-1234', revision: 1, status: 'waiting_permission', blockers: [{ code: 'temporary_experiment_permission_required' }] };
	const rendered = module.render([status, mockTopology, { transactions: [] }, { found: true, task }]);
	const guide = byClass(rendered, 'pm-guide');
	if (!guide) throw new Error('overview did not render the beginner guide');
	const text = visibleText(guide);
	if (!text.includes(_('Start here')) || !text.includes(_('Give PM temporary authorization')) || !text.includes(_('Next step')))
		throw new Error('guide does not present the authorization step as the next action: ' + text.slice(0, 240));
	if (!text.includes(_('After you authorize PM, it will continue automatically.')))
		throw new Error('guide did not explain that the waiting task resumes after authorization');
	const button = findByText(guide, 'button', _('Enable 30-minute temporary authorization'));
	if (!button) throw new Error('guide is missing the one-click authorization button');
	const originalGrant = pm.authorizationGrant;
	const previousWindow = global.window;
	const calls = [];
	let reloads = 0;
	try {
		pm.authorizationGrant = (...args) => { calls.push(args); return Promise.resolve({ ok: true, authorization: { status: 'active', revision: 5 } }); };
		global.window = { location: { reload: () => { reloads++; } } };
		button.dispatch('click');
		await new Promise((resolve) => setTimeout(resolve, 0));
		if (calls.length !== 1) throw new Error('guide authorization button did not call authorizationGrant once');
		const args = calls[0];
		if (args[0] !== 'smart_approval' || JSON.stringify(args[1]) !== JSON.stringify(['temporary_experiments']) ||
			JSON.stringify(args[2]) !== '[]' || JSON.stringify(args[3]) !== '[]' || args[4] !== 1800 || args[5] !== 4 ||
			!/^pmui-guide-/.test(args[6]))
			throw new Error('guide authorization request did not use the safe 30-minute defaults: ' + JSON.stringify(args));
		if (reloads !== 1) throw new Error('guide authorization did not reload the view');
	} finally {
		pm.authorizationGrant = originalGrant;
		if (previousWindow === undefined) delete global.window;
		else global.window = previousWindow;
	}
});

await expect('overview guide becomes a passive waiting state once authorized and explains endpoint need', () => {
	const module = loadModule(path.join(VIEW_DIR, 'overview.js'), baseGlobals);
	const status = { ...mockStatus, authorization: { revision: 5, mode: 'smart_approval', status: 'active', scopes: ['temporary_experiments'], targetRefs: [] } };
	const task = { taskId: 'task-guide-5678', revision: 2, status: 'waiting_endpoint', blockers: [{ code: 'trusted_test_endpoint_required' }] };
	const rendered = module.render([status, mockTopology, { transactions: [] }, { found: true, task }]);
	const guide = byClass(rendered, 'pm-guide');
	const text = visibleText(guide);
	if (!text.includes(_('Please wait')) || !text.includes(_('Automatic testing and tuning')) ||
		!text.includes(_('PM needs a trusted test endpoint before it can run a comparison test. It will not change settings without one.')))
		throw new Error('authorized waiting state is not explained in plain language: ' + text.slice(0, 240));
	if (findByText(guide, 'button', _('Enable 30-minute temporary authorization')))
		throw new Error('guide still offers authorization after it is already active');
	const endpointLink = findByText(guide, 'a', _('Set up a test endpoint'));
	if (!endpointLink || endpointLink.attrs.href !== 'access')
		throw new Error('guide does not link to endpoint setup when a test endpoint is missing');
});

await expect('overview guide stays available with a retry control when service status fails to load', () => {
	const module = loadModule(path.join(VIEW_DIR, 'overview.js'), baseGlobals);
	const rendered = module.render([{ _loadError: new Error('status unavailable') }, mockTopology, { transactions: [] }, { found: false }, {}, { seen: '' }]);
	const guide = byClass(rendered, 'pm-guide');
	if (!guide) throw new Error('guide disappeared when service status failed to load');
	const firstSection = rendered.children.find((node) => node.attrs && String(node.attrs.class || '').split(/\s+/).includes('cbi-section'));
	if (firstSection !== guide) throw new Error('guide is not the first content block in the status-error state');
	const text = visibleText(guide);
	if (!text.includes(_('Check the service')) || !text.includes(_('Service status is unavailable. Retry to load it.')))
		throw new Error('status-error guide does not explain the failure: ' + text.slice(0, 240));
	if (!findByText(guide, 'button', _('Retry')))
		throw new Error('status-error guide has no Retry control');
});

await expect('overview guide keeps blocked and working task states distinct instead of calling them nothing to do', () => {
	const module = loadModule(path.join(VIEW_DIR, 'overview.js'), baseGlobals);
	const status = { ...mockStatus, authorization: { revision: 5, mode: 'smart_approval', status: 'active', scopes: ['temporary_experiments'], targetRefs: [] } };
	const blocked = module.render([status, mockTopology, { transactions: [] }, { found: true, task: { taskId: 'task-guide-blocked', revision: 1, status: 'intervention_required', blockers: [] } }]);
	const blockedText = visibleText(byClass(blocked, 'pm-guide'));
	if (!blockedText.includes(_('Needs your attention')) || blockedText.includes(_('Nothing to do right now')))
		throw new Error('blocked guide state is presented as passive waiting: ' + blockedText.slice(0, 240));
	const working = module.render([status, mockTopology, { transactions: [] }, { found: true, task: { taskId: 'task-guide-working', revision: 1, status: 'analyzing', blockers: [] } }]);
	const workingText = visibleText(byClass(working, 'pm-guide'));
	if (!workingText.includes(_('Running')) || workingText.includes(_('Nothing to do right now')))
		throw new Error('working guide state is not shown as running: ' + workingText.slice(0, 240));
});

await expect('overview guide gives a retry control when background task details fail to load', async () => {
	const module = loadModule(path.join(VIEW_DIR, 'overview.js'), baseGlobals);
	const previousWindow = global.window;
	let reloads = 0;
	global.window = { location: { reload: () => { reloads++; } } };
	try {
		const activeStatus = { ...mockStatus, authorization: { revision: 5, mode: 'smart_approval', status: 'active', scopes: ['temporary_experiments'], targetRefs: [] } };
		const rendered = module.render([activeStatus, mockTopology, { transactions: [] }, { _loadError: new Error('task unavailable') }]);
		const guide = byClass(rendered, 'pm-guide');
		const text = visibleText(guide);
		if (!text.includes(_('Task details are unavailable. Retry to read the current task.')) || text.includes('Retry above'))
			throw new Error('task load failure copy is missing or still points above: ' + text.slice(0, 240));
		const retry = findByText(guide, 'button', _('Retry'));
		if (!retry) throw new Error('task load failure guide has no Retry control');
		retry.dispatch('click');
		if (reloads !== 1) throw new Error('task load failure Retry did not reload the view');
	} finally {
		if (previousWindow === undefined) delete global.window;
		else global.window = previousWindow;
	}
});

await expect('authorization guide is the first block and reflects active and paused authorization states', () => {
	const module = loadModule(path.join(VIEW_DIR, 'access.js'), baseGlobals);
	const firstSection = (root) => root.children.find((node) => node.attrs && String(node.attrs.class || '').split(/\s+/).includes('cbi-section'));
	const pending = module.render(MOCK.access.concat([ { seen: '' } ]));
	const pendingFirst = firstSection(pending);
	if (!pendingFirst || pendingFirst.attrs['data-pm-guide'] !== 'access')
		throw new Error('Access guide is not the first content block before Authorization');
	const activeStatus = { ...mockStatus, authorization: { revision: 2, mode: 'smart_approval', status: 'active', scopes: ['temporary_experiments'], targetRefs: [] } };
	const active = module.render([activeStatus, { targets: [] }, { pairs: [] }, mockRec, { seen: '' }]);
	const activeGuide = byClass(active, 'pm-guide');
	if (!activeGuide || !visibleText(activeGuide).includes(_('You are all set. PM will work only within the authorized scope below. The authorization expires automatically and you can pause or revoke it at any time.')) ||
		!findByText(activeGuide, 'a', _('Back to overview')))
		throw new Error('active authorization guide does not confirm setup and link back');
	if (firstSection(active) !== activeGuide)
		throw new Error('Access guide moved away from the first block in active state');
	const pausedStatus = { ...activeStatus, authorization: { ...activeStatus.authorization, status: 'paused' } };
	const paused = module.render([pausedStatus, { targets: [] }, { pairs: [] }, mockRec, { seen: '' }]);
	const pausedGuide = byClass(paused, 'pm-guide');
	if (!pausedGuide || !visibleText(pausedGuide).includes(_('Authorization is paused. Use Resume authorization below to let PM continue.')))
		throw new Error('paused authorization guide does not point to the resume control');
	if (firstSection(paused) !== pausedGuide)
		throw new Error('Access guide is not first before the Resume control in paused state');
	if (!findByText(byClass(paused, 'pm-access'), 'button', _('Resume authorization')))
		throw new Error('paused authorization card lost the Resume authorization control');
});

await expect('overview hides the guide after persisted dismissal and restores the standard status block', () => {
	const module = loadModule(path.join(VIEW_DIR, 'overview.js'), baseGlobals);
	const status = { ...mockStatus, running: true, profile: { id: 'recommended', healthy: true, degraded: false }, healthGuard: { pass: true, reasons: [] },
		authorization: { revision: 1, mode: 'smart_approval', status: 'not-granted', scopes: [], targetRefs: [] } };
	const task = { taskId: 'task-guide-seen', revision: 1, status: 'waiting_permission', blockers: [{ code: 'temporary_experiment_permission_required' }] };
	const rendered = module.render([status, mockTopology, { transactions: [] }, { found: true, task }, {}, { seen: 'basic' }]);
	if (byClass(rendered, 'pm-guide'))
		throw new Error('persisted dismissal did not hide the beginner guide');
	const banner = byClass(rendered, 'alert-message');
	const tags = banner.children.map((child) => child.tag);
	if (!tags.includes('h3') || !tags.includes('p') || tags.includes('strong'))
		throw new Error('finished guide did not restore the normal h3 + p status banner: ' + tags.join(','));
	if (!visibleText(banner).includes(_('Review safeguards and system information below.')))
		throw new Error('normal status banner is missing its explanatory paragraph');
});

await expect('overview keeps the compact status block while the guide is visible and offers a dismiss control', () => {
	const module = loadModule(path.join(VIEW_DIR, 'overview.js'), baseGlobals);
	const status = { ...mockStatus, running: true, profile: { id: 'recommended', healthy: true, degraded: false }, healthGuard: { pass: true, reasons: [] },
		authorization: { revision: 1, mode: 'smart_approval', status: 'not-granted', scopes: [], targetRefs: [] } };
	const task = { taskId: 'task-guide-visible', revision: 1, status: 'waiting_permission', blockers: [{ code: 'temporary_experiment_permission_required' }] };
	const rendered = module.render([status, mockTopology, { transactions: [] }, { found: true, task }, {}, { seen: '' }]);
	const guide = byClass(rendered, 'pm-guide');
	if (!guide) throw new Error('fresh state did not show the beginner guide');
	const banner = byClass(rendered, 'alert-message');
	const tags = banner.children.map((child) => child.tag);
	if (!tags.includes('strong') || tags.includes('h3') || tags.includes('p'))
		throw new Error('guide state did not keep the compact single-line status banner: ' + tags.join(','));
	if (!findByText(guide, 'button', _('Hide guide')))
		throw new Error('guide is missing its dismiss control');
});

await expect('overview persists dismissal into UCI and records the versioned guide ID', async () => {
	const module = loadModule(path.join(VIEW_DIR, 'overview.js'), baseGlobals);
	uci.state.values = {};
	uci.state.calls = [];
	const previousWindow = global.window;
	let reloads = 0;
	global.window = { location: { reload: () => { reloads++; } } };
	try {
		const status = { ...mockStatus, running: true, profile: { id: 'recommended', healthy: true, degraded: false }, healthGuard: { pass: true, reasons: [] },
			authorization: { revision: 4, mode: 'smart_approval', status: 'revoked', scopes: [], targetRefs: [] } };
		const task = { taskId: 'task-guide-dismiss', revision: 1, status: 'waiting_permission', blockers: [{ code: 'temporary_experiment_permission_required' }] };
		const rendered = module.render([status, mockTopology, { transactions: [] }, { found: true, task }, {}, { seen: '' }]);
		const button = findByText(byClass(rendered, 'pm-guide'), 'button', _('Hide guide'));
		if (!button) throw new Error('dismiss button is missing');
		button.dispatch('click');
		for (let i = 0; i < 8; i++) await new Promise((resolve) => setImmediate(resolve));
		if (reloads !== 1) throw new Error('dismiss did not reload after saving');
		const add = uci.state.calls.find((call) => call[0] === 'add');
		const set = uci.state.calls.find((call) => call[0] === 'set');
		if (!add || add[1] !== 'performance-manager' || add[2] !== 'guide' || add[3] !== 'onboarding')
			throw new Error('dismiss did not create the named onboarding section');
		if (!set || set[1] !== 'performance-manager' || set[2] !== 'onboarding' || set[3] !== 'seen' || set[4] !== 'basic')
			throw new Error('dismiss did not persist the basic guide ID: ' + JSON.stringify(set));
		if (!uci.state.calls.some((call) => call[0] === 'save') ||
			!uci.state.calls.some((call) => call[0] === 'rpc-apply' && call[1] === 30 && call[2] === true) ||
			!uci.state.calls.some((call) => call[0] === 'rpc-confirm'))
			throw new Error('dismiss did not save, apply and confirm UCI before reload');
	} finally {
		if (previousWindow === undefined) delete global.window;
		else global.window = previousWindow;
	}
});

await expect('overview auto-finishes the guide when all three steps are ready and persists it', async () => {
	const module = loadModule(path.join(VIEW_DIR, 'overview.js'), baseGlobals);
	uci.state.values = {};
	uci.state.calls = [];
	const previousWindow = global.window;
	global.window = { location: { reload: () => {} } };
	try {
		const status = { ...mockStatus, running: true, profile: { id: 'recommended', healthy: true, degraded: false }, healthGuard: { pass: true, reasons: [] },
			authorization: { revision: 5, mode: 'smart_approval', status: 'active', scopes: ['temporary_experiments'], targetRefs: [] } };
		const task = { taskId: 'task-guide-complete', revision: 1, status: 'completed', blockers: [] };
		const rendered = module.render([status, mockTopology, { transactions: [] }, { found: true, task }, {}, { seen: '' }]);
		if (byClass(rendered, 'pm-guide'))
			throw new Error('completed guide was not hidden automatically');
		if (!visibleText(byClass(rendered, 'alert-message')).includes(_('Review safeguards and system information below.')))
			throw new Error('auto-finished guide did not restore the normal status banner');
		for (let i = 0; i < 8; i++) await new Promise((resolve) => setImmediate(resolve));
		const set = uci.state.calls.find((call) => call[0] === 'set');
		if (!set || set[3] !== 'seen' || set[4] !== 'basic')
			throw new Error('auto-finished guide was not persisted: ' + JSON.stringify(set));
	} finally {
		if (previousWindow === undefined) delete global.window;
		else global.window = previousWindow;
	}
});

await expect('access and settings guides each expose Hide guide and persist only their own page dismissal', async () => {
	const cases = [
		{ name: 'access', id: 'page:access', module: loadModule(path.join(VIEW_DIR, 'access.js'), baseGlobals), input: MOCK.access.concat([ { seen: '' } ]) },
		{ name: 'settings', id: 'page:settings', module: loadModule(path.join(VIEW_DIR, 'settings.js'), baseGlobals), input: [ undefined, { seen: '' } ] },
	];
	for (const item of cases) {
		uci.state.values = {};
		uci.state.calls = [];
		const previousWindow = global.window;
		let reloads = 0;
		global.window = { location: { reload: () => { reloads++; } } };
		try {
			const rendered = item.module.render(item.input);
			const guide = byClass(rendered, 'pm-guide');
			if (!guide) throw new Error(item.name + ' fresh state did not show the guide');
			const button = findByText(guide, 'button', _('Hide guide'));
			if (!button) throw new Error(item.name + ' guide is missing the Hide guide control');
			button.dispatch('click');
			for (let i = 0; i < 8; i++) await new Promise((resolve) => setImmediate(resolve));
			if (reloads !== 1) throw new Error(item.name + ' Hide guide did not reload after saving');
			const set = uci.state.calls.find((call) => call[0] === 'set');
			if (!set || set[1] !== 'performance-manager' || set[2] !== 'onboarding' || set[3] !== 'seen' || set[4] !== item.id)
				throw new Error(item.name + ' Hide guide did not persist its page-local guide ID: ' + JSON.stringify(uci.state.calls));
			if (!uci.state.calls.some((call) => call[0] === 'rpc-apply' && call[1] === 30 && call[2] === true) ||
				!uci.state.calls.some((call) => call[0] === 'rpc-confirm'))
				throw new Error(item.name + ' Hide guide did not save, apply and confirm UCI');
			const seenInput = item.name === 'access' ? MOCK.access.concat([ { seen: item.id } ]) : [ undefined, { seen: item.id } ];
			const after = item.module.render(seenInput);
			if (byClass(after, 'pm-guide')) throw new Error(item.name + ' still shows the guide after page-local dismissal');
			const otherSeen = item.name === 'access' ? [ undefined, { seen: item.id } ] : MOCK.access.concat([ { seen: item.id } ]);
			const otherModule = item.name === 'access' ? loadModule(path.join(VIEW_DIR, 'settings.js'), baseGlobals) : loadModule(path.join(VIEW_DIR, 'access.js'), baseGlobals);
			if (!byClass(otherModule.render(otherSeen), 'pm-guide'))
				throw new Error(item.name + ' dismissal must not hide the other guide page');
		} finally {
			if (previousWindow === undefined) delete global.window;
			else global.window = previousWindow;
		}
	}
});

await expect('dismissed guide is hidden on access and settings pages and can be shown again from settings', async () => {
	const accessModule = loadModule(path.join(VIEW_DIR, 'access.js'), baseGlobals);
	const localAccessMap = accessModule.render(MOCK.access.concat([ { seen: 'page:access' } ]));
	if (byClass(localAccessMap, 'pm-guide'))
		throw new Error('page-local access dismissal did not hide the access guide');
	const settingsFromAccess = loadModule(path.join(VIEW_DIR, 'settings.js'), baseGlobals).render([ undefined, { seen: 'page:access' } ]);
	if (!byClass(settingsFromAccess, 'pm-guide'))
		throw new Error('page-local access dismissal must not hide the settings guide');
	const seenAccess = accessModule.render(MOCK.access.concat([ { seen: 'basic' } ]));
	if (byClass(seenAccess, 'pm-guide'))
		throw new Error('dismissed guide is still shown on Authorization and endpoints');
	const settingsModule = loadModule(path.join(VIEW_DIR, 'settings.js'), baseGlobals);
	const seenSettings = settingsModule.render([ undefined, { seen: 'basic' } ]);
	if (byClass(seenSettings, 'pm-guide'))
		throw new Error('dismissed guide is still shown on Settings');
	const reset = seenSettings.querySelectorAll('button, input, select, textarea').find((node) => node.attrs['data-pm-guide-reset'] === '1');
	if (!reset || !visibleText(reset).includes(_('Show beginner guide again')))
		throw new Error('Settings does not offer an entry to show the beginner guide again');
	let resetSection = reset;
	while (resetSection && !(resetSection.attrs && String(resetSection.attrs.class || '').split(/\s+/).includes('cbi-section')))
		resetSection = resetSection.parent;
	if (!resetSection || !visibleText(resetSection).includes(_('System components')))
		throw new Error('Show-again entry is not inside the System components block');
	uci.state.values = { 'performance-manager': { onboarding: { '.name': 'onboarding', '.type': 'guide', seen: 'basic' } } };
	uci.state.calls = [];
	const previousWindow = global.window;
	let href = '';
	global.window = { location: { get href() { return href; }, set href(value) { href = value; } } };
	try {
		reset.dispatch('click');
		for (let i = 0; i < 8; i++) await new Promise((resolve) => setImmediate(resolve));
		if (!uci.state.calls.some((call) => call[0] === 'unset' && call[1] === 'performance-manager' && call[2] === 'onboarding' && call[3] === 'seen'))
			throw new Error('show-again did not remove the basic guide ID from UCI');
		if (!uci.state.calls.some((call) => call[0] === 'set' && call[1] === 'performance-manager' && call[2] === 'onboarding' && call[3] === 'replay' && call[4] === '1'))
			throw new Error('show-again did not persist replay state');
		if (!uci.state.calls.some((call) => call[0] === 'rpc-apply') || !uci.state.calls.some((call) => call[0] === 'rpc-confirm'))
			throw new Error('show-again did not apply and confirm UCI before navigating');
		if (href !== 'overview')
			throw new Error('show-again did not return to Overview: ' + href);
	} finally {
		if (previousWindow === undefined) delete global.window;
		else global.window = previousWindow;
	}
});

await expect('show-again clears global and page dismissals while preserving later guide versions', async () => {
	uci.state.values = { 'performance-manager': { onboarding: { '.name': 'onboarding', '.type': 'guide', seen: 'basic,feature-x,page:access,page:settings' } } };
	uci.state.calls = [];
	const settingsModule = loadModule(path.join(VIEW_DIR, 'settings.js'), baseGlobals);
	const root = settingsModule.render([ undefined, { seen: 'basic,feature-x,page:access,page:settings' } ]);
	const reset = root.querySelectorAll('button, input, select, textarea').find((node) => node.attrs['data-pm-guide-reset'] === '1');
	if (!reset) throw new Error('show-again entry missing for versioned guide state');
	const previousWindow = global.window;
	let href = '';
	global.window = { location: { get href() { return href; }, set href(value) { href = value; } } };
	try {
		reset.dispatch('click');
		for (let i = 0; i < 8; i++) await new Promise((resolve) => setImmediate(resolve));
		const set = uci.state.calls.find((call) => call[0] === 'set');
		if (!set || set[1] !== 'performance-manager' || set[2] !== 'onboarding' || set[3] !== 'seen' || set[4] !== 'feature-x')
			throw new Error('show-again did not preserve later guide IDs: ' + JSON.stringify(uci.state.calls));
		if (uci.state.calls.some((call) => call[0] === 'unset'))
			throw new Error('show-again removed the seen option while later guide IDs remain');
		if (href !== 'overview') throw new Error('show-again did not return to Overview');
	} finally {
		if (previousWindow === undefined) delete global.window;
		else global.window = previousWindow;
	}
});

await expect('settings keeps show-again inside System components after refreshing component status', async () => {
	const settingsModule = loadModule(path.join(VIEW_DIR, 'settings.js'), baseGlobals);
	const root = settingsModule.render([ undefined, { seen: 'basic' } ]);
	const findReset = () => root.querySelectorAll('button, input, select, textarea')
		.find((node) => node.attrs['data-pm-guide-reset'] === '1');
	const refresh = root.querySelectorAll('button, input, select, textarea').find((node) =>
		node.tag === 'button' && (visibleText(node).includes(_('Retry status')) || visibleText(node).includes(_('Refresh component status'))));
	if (!findReset() || !refresh) throw new Error('show-again or component status control missing before refresh');
	refresh.dispatch('click');
	for (let i = 0; i < 8; i++) await new Promise((resolve) => setImmediate(resolve));
	const reset = findReset();
	if (!reset) throw new Error('component status refresh dropped the show-again entry');
	let section = reset;
	while (section && !(section.attrs && String(section.attrs.class || '').split(/\s+/).includes('cbi-section')))
		section = section.parent;
	if (!section || !visibleText(section).includes(_('System components')))
		throw new Error('show-again entry left System components after refresh');
});

await expect('overview keeps a replayed guide visible after all steps are complete without auto-dismissing it', () => {
	const module = loadModule(path.join(VIEW_DIR, 'overview.js'), baseGlobals);
	uci.state.values = {};
	uci.state.calls = [];
	const status = { ...mockStatus, running: true, profile: { id: 'recommended', healthy: true, degraded: false }, healthGuard: { pass: true, reasons: [] },
		authorization: { revision: 6, mode: 'smart_approval', status: 'active', scopes: ['temporary_experiments'], targetRefs: [] } };
	const task = { taskId: 'task-guide-replay', revision: 1, status: 'completed', blockers: [] };
	const rendered = module.render([status, mockTopology, { transactions: [] }, { found: true, task }, {}, { seen: '', replay: true }]);
	const guide = byClass(rendered, 'pm-guide');
	if (!guide) throw new Error('replayed guide was auto-hidden on completed setup');
	if (!visibleText(byClass(rendered, 'alert-message')).includes(_('Performance Manager is running')) ||
		byClass(rendered, 'alert-message').children.some((child) => child.tag === 'h3'))
		throw new Error('replayed guide did not keep the compact status banner');
	if (uci.state.calls.some((call) => call[0] === 'set' && call[3] === 'seen'))
		throw new Error('replayed guide auto-persisted seen while replay was active');
});

await expect('replayed guide hides only the current page and keeps replay active for other pages', async () => {
	const cases = [
		{ name: 'access', id: 'page:access', module: loadModule(path.join(VIEW_DIR, 'access.js'), baseGlobals), input: MOCK.access.concat([ { seen: '', replay: true } ]) },
		{ name: 'settings', id: 'page:settings', module: loadModule(path.join(VIEW_DIR, 'settings.js'), baseGlobals), input: [ undefined, { seen: '', replay: true } ] },
	];
	for (const item of cases) {
		const rendered = item.module.render(item.input);
		if (!byClass(rendered, 'pm-guide')) throw new Error(item.name + ' did not show replayed guide');
		uci.state.values = { 'performance-manager': { onboarding: { '.name': 'onboarding', '.type': 'guide', seen: '', replay: '1' } } };
		uci.state.calls = [];
		const previousWindow = global.window;
		let reloads = 0;
		global.window = { location: { reload: () => { reloads++; } } };
		try {
			const button = findByText(byClass(rendered, 'pm-guide'), 'button', _('Hide guide'));
			if (!button) throw new Error(item.name + ' replayed guide is missing its dismiss control');
			button.dispatch('click');
			for (let i = 0; i < 8; i++) await new Promise((resolve) => setImmediate(resolve));
			if (reloads !== 1) throw new Error(item.name + ' dismiss did not reload');
			if (!uci.state.calls.some((call) => call[0] === 'set' && call[3] === 'seen' && call[4] === item.id))
				throw new Error(item.name + ' dismiss did not persist its page-local guide ID');
			if (!uci.state.calls.some((call) => call[0] === 'set' && call[3] === 'replay' && call[4] === '1'))
				throw new Error(item.name + ' dismiss did not keep replay active');
		} finally {
			if (previousWindow === undefined) delete global.window;
			else global.window = previousWindow;
		}
	}
});

await expect('access and settings guides explain that beginners can keep defaults and skip endpoints', () => {
	const access = loadModule(path.join(VIEW_DIR, 'access.js'), baseGlobals).render(MOCK.access);
	const accessText = visibleText(byClass(access, 'pm-guide'));
	if (!accessText.includes(_('Most people only need to do this one thing on this page:')) ||
		!accessText.includes(_('Measurement endpoints are optional and only needed for more accurate comparison tests. You can skip them for now.')))
		throw new Error('access guide does not give the beginner path: ' + accessText.slice(0, 240));
	if (!visibleText(byClass(access, 'pm-access')).includes(_('Recommended')))
		throw new Error('Smart Approval is not marked as the recommended beginner choice');
	const settings = loadModule(path.join(VIEW_DIR, 'settings.js'), baseGlobals).render(undefined);
	const settingsText = visibleText(byClass(settings, 'pm-guide'));
	if (!settingsText.includes(_('Daily use: keep the defaults')) || !settingsText.includes(_('Go to authorization')))
		throw new Error('settings guide does not tell beginners that defaults are enough and where to authorize');
});

await expect('settings guide follows the real authorization state instead of always asking to authorize', () => {
	const module = loadModule(path.join(VIEW_DIR, 'settings.js'), baseGlobals);
	const base = { revision: 2, mode: 'smart_approval', scopes: ['temporary_experiments'], targetRefs: [] };
	const activeGuide = byClass(module.render([ undefined, { seen: '' }, { authorization: { ...base, status: 'active' } } ]), 'pm-guide');
	const activeText = visibleText(activeGuide);
	if (!activeText.includes(_('Temporary authorization is active. PM starts controlled tests immediately within the granted scope, even outside the maintenance window; it expires automatically.')) ||
		activeText.includes(_('Go to authorization')) || activeText.includes(_('To let PM start testing and tuning, the only decision is whether to authorize it in Authorization and endpoints.')) ||
		!findByText(activeGuide, 'a', _('Review authorization')))
		throw new Error('active settings guide still reads as unauthorized: ' + activeText.slice(0, 300));
	const pausedGuide = byClass(module.render([ undefined, { seen: '' }, { authorization: { ...base, status: 'paused' } } ]), 'pm-guide');
	const pausedText = visibleText(pausedGuide);
	if (!pausedText.includes(_('Authorization is paused. Resume it to let PM continue.')) ||
		pausedText.includes(_('Go to authorization')) || !findByText(pausedGuide, 'a', _('Resume authorization')))
		throw new Error('paused settings guide does not point to resume authorization: ' + pausedText.slice(0, 300));
});

await expect('any existing authorization shows status and lifecycle controls instead of the grant forms', () => {
	const module = loadModule(path.join(VIEW_DIR, 'access.js'), baseGlobals);
	const authActions = (card) => card.querySelectorAll('[data-pm-auth]').map((button) => button.attrs['data-pm-auth']);
	const grantInputs = (card) => card.querySelectorAll('input').filter((input) => {
		const name = input.attrs.name || '';
		return name.indexOf('pm-autopilot-') === 0 || name === 'pm-auth-active-network-tests' || name === 'pm-auth-dependency-install';
	});
	const activeStatus = { ...mockStatus, authorization: { revision: 5, mode: 'smart_approval', status: 'active', scopes: ['temporary_experiments'], targetRefs: [] } };
	const card = byClass(module.render([ activeStatus, { targets: [] }, { pairs: [] }, mockRec, { seen: 'basic' } ]), 'pm-access');
	if (findByText(card, 'button', _('Enable Smart Approval')) || findByText(card, 'button', _('Enable Smart Autopilot')) ||
		JSON.stringify(authActions(card)) !== JSON.stringify(['pause', 'revoke']) ||
		grantInputs(card).length ||
		!visibleText(card).includes(_('Temporary authorization is active. PM starts controlled tests immediately within the granted scope, even outside the maintenance window; it expires automatically.')))
		throw new Error('active Smart Approval still offers grant forms instead of the authorized state: ' + JSON.stringify(authActions(card)));
	const autopilotStatus = { ...mockStatus, authorization: { revision: 7, mode: 'smart_autopilot', status: 'active', scopes: ['temporary_experiments', 'policy_auto_apply'], actionIds: ['network.buffers'], targetRefs: ['sysctl:net.core.rmem_max'] } };
	const autopilotCard = byClass(module.render([ autopilotStatus, { targets: [] }, { pairs: [] }, mockRec, { seen: 'basic' } ]), 'pm-access');
	if (findByText(autopilotCard, 'button', _('Enable Smart Approval')) || findByText(autopilotCard, 'button', _('Enable Smart Autopilot')) ||
		JSON.stringify(authActions(autopilotCard)) !== JSON.stringify(['pause', 'revoke']) ||
		grantInputs(autopilotCard).length ||
		!visibleText(autopilotCard).includes(_('Authorized targets')) ||
		!visibleText(autopilotCard).includes(_('Authorized action IDs: %s').split('%s')[0].trim()))
		throw new Error('active Smart Autopilot still offers grant forms instead of the authorized state: ' + JSON.stringify(authActions(autopilotCard)));
	const pausedStatus = { ...activeStatus, authorization: { ...activeStatus.authorization, status: 'paused' } };
	const pausedCard = byClass(module.render([ pausedStatus, { targets: [] }, { pairs: [] }, mockRec, { seen: 'basic' } ]), 'pm-access');
	if (findByText(pausedCard, 'button', _('Enable Smart Approval')) || findByText(pausedCard, 'button', _('Enable Smart Autopilot')) ||
		JSON.stringify(authActions(pausedCard)) !== JSON.stringify(['resume', 'revoke']) ||
		grantInputs(pausedCard).length ||
		!visibleText(pausedCard).includes(_('Authorization is paused. Resume it to let PM continue.')))
		throw new Error('paused authorization still offers grant forms instead of resuming or revoking: ' + JSON.stringify(authActions(pausedCard)));
	const expiredStatus = { ...activeStatus, authorization: { ...activeStatus.authorization, status: 'expired' } };
	const expired = module.render([ expiredStatus, { targets: [] }, { pairs: [] }, mockRec, { seen: 'basic' } ]);
	if (!findByText(byClass(expired, 'pm-access'), 'button', _('Enable Smart Approval')))
		throw new Error('expired Smart Approval does not offer authorization again');
});

await expect('overview gives separate localized guidance for local and forwarding endpoint blockers', () => {
  const module = loadModule(path.join(VIEW_DIR, 'overview.js'), baseGlobals);
  const task = {
    taskId: 'task-endpoint-1234', revision: 2, status: 'waiting_endpoint', summary: 'Waiting for a test endpoint.',
    blockers: [
      { code: 'loopback_endpoint_unavailable', reason: 'loopback-endpoint-package-or-tools-missing' },
      { code: 'paired_forwarding_endpoint_required', reason: 'trusted-test-endpoint-not-installed-or-paired' },
    ],
  };
  const rendered = module.render([...MOCK.overview.slice(0, 3), { found: true, task }]);
  const card = byClass(rendered, 'pm-autonomy-task');
  const text = visibleText(card);
  if (!text.includes(_('Local tests need the optional loopback measurement package and iperf3 tools. Install the package in System > Software.')))
    throw new Error('local endpoint blocker lacks package-manager guidance');
  if (!text.includes(_('Forwarding tests need an explicitly paired LAN measurement endpoint in Settings.')))
    throw new Error('forwarding endpoint blocker lacks pairing guidance');
  if (text.includes('loopback-endpoint-package-or-tools-missing') || text.includes('trusted-test-endpoint-not-installed-or-paired'))
    throw new Error('raw endpoint capability details leaked into ordinary task text');
});

await expect('waiting endpoint task never leaks the raw Core summary', () => {
	const summary = 'Install or enable the optional local loopback measurement package and its iperf3 tools before autonomous local experiments can run.';
	const task = { taskId: 'task-waiting-endpoint-1234', revision: 2, status: 'waiting_endpoint', summary, blockers: [] };
	const overview = loadModule(path.join(VIEW_DIR, 'overview.js'), baseGlobals).render([...MOCK.overview.slice(0, 3), { found: true, task }]);
	const optimize = loadModule(path.join(VIEW_DIR, 'optimize.js'), baseGlobals).render(MOCK.optimize, null, { found: true, task }, { transactions: [] });
	for (const [name, root] of [['overview', overview], ['optimize', optimize]]) {
		const text = visibleText(root);
		if (!text.includes(_('No trusted test endpoint is available. Install the optional local loopback measurement package and iperf3 tools, or pair a trusted LAN endpoint.')))
			throw new Error(name + ' does not explain the endpoint requirement in the active locale');
		if (text.includes(summary)) throw new Error(name + ' leaked the raw Core summary');
	}
});

await expect('overview shows restoration pending before task cancellation finalizes', () => {
  const module = loadModule(path.join(VIEW_DIR, 'overview.js'), baseGlobals);
  const task = {
    taskId: 'task-stopping-1234', revision: 3, status: 'stopping', summary: 'restoring',
    blockers: [{ code: 'benchmark_restore_pending' }], benchmarkSessionId: 'bench-live-session',
  };
  const rendered = module.render([...MOCK.overview.slice(0, 3), { found: true, task }]);
  const card = byClass(rendered, 'pm-autonomy-task');
  const text = visibleText(card);
  if (!text.includes(_('Stopping and restoring')) || !text.includes(_('Stopping the local test and verifying restoration before completing this request.')))
    throw new Error('stopping state is not shown as pending restoration');
  if (card.querySelectorAll('[data-pm-task-action]').length)
    throw new Error('task actions were exposed before restoration completed');
});

await expect('overview keeps independent task state visible when one read RPC fails and provides a working retry', () => {
	const module = loadModule(path.join(VIEW_DIR, 'overview.js'), baseGlobals);
	const previousWindow = global.window;
	let reloads = 0;
	global.window = { location: { reload: () => { reloads++; } } };
	try {
		const task = { taskId: 'task-partial-1234', revision: 2, status: 'waiting_permission', summary: 'permission needed', blockers: [] };
		const root = module.render([{ _loadError: new Error('status unavailable') }, mockTopology,
			{ transactions: [] }, { found: true, task }]);
		if (!visibleText(root).includes(_('Service status is unavailable. Other panels remain available; retry to refresh the status.')))
			throw new Error('status RPC failure did not produce a local unavailable panel');
		if (!visibleText(byClass(root, 'pm-autonomy-task')).includes(_('Waiting for permission')))
			throw new Error('status RPC failure hid the independently loaded task state');
		const retry = findByText(root, 'button', _('Retry'));
		if (!retry) throw new Error('partial failure did not expose a Retry control');
		retry.dispatch('click');
		if (reloads !== 1) throw new Error('Retry did not start a fresh read');
		const topologyFailure = module.render([mockStatus, { _loadError: new Error('topology unavailable') }, { transactions: [] }, { found: false }]);
		if (!visibleText(topologyFailure).includes(_('Network path details are unavailable. Retry to load them.')) ||
			!visibleText(topologyFailure).includes(_('Performance Manager is running')))
			throw new Error('topology failure hid service health instead of staying local');
		const taskFailure = module.render([mockStatus, mockTopology, { transactions: [] }, { _loadError: new Error('task unavailable') }]);
		const taskCard = byClass(taskFailure, 'pm-autonomy-task');
		if (!visibleText(taskCard).includes(_('Task status unavailable')) || visibleText(taskCard).includes(_('Starting first system check')))
			throw new Error('unreadable task RPC was presented as an empty/starting task state');
	} finally {
		if (previousWindow === undefined) delete global.window;
		else global.window = previousWindow;
	}
});

await expect('overview renders Core smart automation modes without unknown fallback', () => {
  const module = loadModule(path.join(VIEW_DIR, 'overview.js'), baseGlobals);
  for (const [mode, label] of [
    ['smart_approval', _('Smart Approval')],
    ['smart_autopilot', _('Smart Autopilot')],
  ]) {
    const status = { ...mockStatus, automation: mode };
    const rendered = module.render([status, mockTopology, { transactions: [] }, { found: false }]);
    const text = visibleText(rendered);
    if (!text.includes(_('Automation mode')) || !text.includes(label))
      throw new Error('Core automation mode did not render its localized label: ' + mode);
    if (text.includes(_('Unknown state')))
      throw new Error('Core automation mode fell back to Unknown state: ' + mode);
  }
});

await expect('overview explains missing recommended tools in a disclosure without shell package commands', () => {
  const view = loadModule(path.join(VIEW_DIR, 'overview.js'), baseGlobals);
  const profile = {
    ...mockStatus.profile,
    healthy: false,
    degraded: false,
    targetMatched: true,
    packageManager: 'opkg',
    missingRecommendedPackages: ['iperf3', 'ethtool'],
    missingCommands: ['iperf3'],
    recommendedPackages: ['iperf3', 'ethtool'],
    expectedCommands: ['iperf3'],
  };
  const rendered = view.render([{ ...mockStatus, profile }, mockTopology, { transactions: [] }]);
  const text = visibleText(rendered);
  const details = byClass(rendered, 'pm-overview-dependency-status');
  const expandedText = allText(rendered);
  if (!text.includes(_('Recommended tools missing'))) throw new Error('overview status does not identify missing recommended tools');
  for (const name of ['iperf3', 'ethtool']) {
    if (!expandedText.includes(name)) throw new Error('overview disclosure did not list missing package: ' + name);
  }
  if (!details) throw new Error('overview did not place optional dependencies in a disclosure');
  if (!expandedText.includes(_('Open package manager')) || !expandedText.includes(_('Review optional packages in System > Package manager; install only what your device needs.')))
    throw new Error('overview did not provide the safe package-manager route');
  if (text.includes('iperf3') || text.includes('ethtool'))
    throw new Error('overview exposed optional package identifiers before disclosure expansion');
  if (text.includes('opkg install') || text.includes('apk add'))
    throw new Error('overview exposed a shell package installation command');

  const ipFullProfile = {
    ...profile,
    missingRecommendedPackages: ['ip-full'],
    missingCommands: ['ip'],
    recommendedPackages: ['ip-full'],
    expectedCommands: ['ip'],
  };
  const ipFullText = visibleText(view.render([{ ...mockStatus, profile: ipFullProfile }, mockTopology, { transactions: [] }]));
  if (!allText(view.render([{ ...mockStatus, profile: ipFullProfile }, mockTopology, { transactions: [] }])).includes('ip-full')) throw new Error('overview hid the missing ip-full package from its disclosure');
  if (ipFullText.includes('opkg install ip-full') || ipFullText.includes('apk add ip-full'))
    throw new Error('overview suggested a shell command for the package with replacement risk');
});

/* ---------- no raw contract value or English prose reaches the UI ---------- */
const RAW_VALUES = [
  'nic.ring.floor', 'network.backlog', 'tcp.cc', 'qdisc.replace',
  'network.packet_steering.native', 'benchmark.kernel-network', 'netdev:eth0', 'netdev:wan',
  'Runtime · Available', 'Runtime · Collecting',
  'plain_forwarding', 'controlled_ab', 'awaiting_confirm', 'action-cooldown',
  'advisory-only', 'runtime-selected-eligible-candidate', 'warming', 'recommended',
  'Native OpenWrt provider detected', 'no ownership seizure',
  '5f0c9a1e-1111-4222-8333-444455556666', 'a1b2c3d4-0000-4000-8000-123456789012',
  '5f0c9a1e', 'a1b2c3d4', 'deadbeef', 'cafebabe', 'abc123def456', 'd-1', '125000',
  'performance-x86', 'openclash', 'path:lan-to-wan', 'path:local-endpoint',
];
function assertCleanPage(name, payload) {
  const module = loadModule(path.join(VIEW_DIR, name + '.js'), baseGlobals);
  const rendered = module.render(payload);
  const text = visibleText(rendered);
  if (!/[\u4e00-\u9fff]/.test(text)) throw new Error('page rendered without Chinese text');
  for (const raw of RAW_VALUES.concat(CATALOG_KEYS)) {
    const re = new RegExp('(^|[^A-Za-z0-9_.:@-])' + escapeRe(raw) + '($|[^A-Za-z0-9_.:@-])');
    if (re.test(text)) throw new Error('raw contract value leaked to UI: ' + raw);
  }
  /* hv_netvsc is a Linux driver name in a translated description, not a
   * contract identifier leaking from the backend. */
  const machineText = text.replace(/hv_netvsc/g, '');
  const machineId = machineText.match(/[a-z][a-z0-9]*(?:[._:][a-z0-9][a-z0-9._:-]*)+/);
  if (machineId) throw new Error('machine identifier leaked to UI: ' + machineId[0]);
  const kebab = machineText.match(/(^|[^A-Za-z0-9_-])[a-z][a-z0-9]*(?:-[a-z0-9]+)+(?=$|[^A-Za-z0-9_-])/);
  if (kebab) throw new Error('kebab-case identifier leaked to UI: ' + kebab[0].trim());
  const uuid = text.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}/i);
  if (uuid) throw new Error('UUID leaked to UI: ' + uuid[0]);
  /* M3 regression guard: an 8-character truncated UUID must not come back. */
  const shortUuid = text.match(/(^|[^0-9A-Za-z])[0-9a-f]{8}(?=$|[^0-9A-Za-z])/i);
  if (shortUuid) throw new Error('short UUID leaked to UI: ' + shortUuid[0]);
  if (/\b\d+\s*ms\b/.test(text)) throw new Error('bare millisecond value leaked to UI');
  /* LuCI stringifies a null/undefined children entry, so a conditional block
   * that stays empty must be filtered out instead of rendered. */
  const placeholder = text.match(/(^|[^A-Za-z0-9_])(null|undefined|NaN)(?=$|[^A-Za-z0-9_])/);
  if (placeholder) throw new Error('placeholder value rendered to UI: ' + placeholder[2]);
  const english = text.match(/[A-Za-z][A-Za-z0-9-]*(?:\s+[A-Za-z][A-Za-z0-9-]*){2,}/);
  if (english) throw new Error('English prose leaked to UI: ' + english[0]);
  const attrs = attributeText(rendered);
  for (const value of attrs.split('\n')) {
    if (/^\/|^<|^$/.test(value) || /[\u4e00-\u9fff]/.test(value)) continue;
    /* Values with no Latin letters (for example "—") are not untranslated text. */
    if (!/[A-Za-z]/.test(value)) continue;
    throw new Error('untranslated attribute text: ' + value);
  }
}
for (const name of PAGES) {
  await expect('no raw contract values: ' + name, () => assertCleanPage(name, MOCK[name]));
  await expect('no raw contract values (empty state): ' + name, () => assertCleanPage(name, EMPTY[name]));
}

/* Default install: the external Rill runtime is not provisioned.  This is the
 * first screen a fresh user sees, so it must explain itself instead of
 * falling back to the generic "unknown state" label. */
const DEFAULT_INSTALL_RILL = [
  { status: 'Runtime · Not provisioned', transport: 'unavailable' },
  { smartSelection: { reason: 'external-runtime-not-provisioned', ranking: [] } },
];
await expect('default install Rill page explains the missing runtime', () => {
  assertCleanPage('rill', DEFAULT_INSTALL_RILL);
  const text = visibleText(loadModule(path.join(VIEW_DIR, 'rill.js'), baseGlobals).render(DEFAULT_INSTALL_RILL));
  if (!text.includes(_('Runtime not provisioned'))) throw new Error('runtime state is not explained: ' + text.slice(0, 160));
  if (!text.includes(_('The external Rill runtime is not installed')))
    throw new Error('policy reason is not explained: ' + text.slice(0, 160));
  if (text.includes(_('Unknown state')) || text.includes(_('Unrecognized reason, see technical details')))
    throw new Error('default install fell back to an unknown label');
  if (text.includes(_('Unknown action')))
    throw new Error('default install invented an unknown action instead of showing a dash');
  /* Every absent field must read as "not recorded", never as "unknown". */
  const unknown = text.match(/未知[^\s，。]{0,4}/);
  if (unknown) throw new Error('default install shows an unknown value: ' + unknown[0]);
	if (text.includes(_('Package management')) || text.includes(_('Install Rill Runtime')) || text.includes(_('Update Performance Manager')))
		throw new Error('Rill decision page still owns component/package operations');
});

await expect('Settings owns component operations and low-level options are routed to Expert tabs', () => {
	const settingsSource = fs.readFileSync(path.join(VIEW_DIR, 'settings.js'), 'utf8');
	const settingsModule = loadModule(path.join(VIEW_DIR, 'settings.js'), baseGlobals);
	const rendered = settingsModule.render(undefined);
	if (!rendered.classList.contains('pm-settings-page') || rendered.classList.contains('cbi-map'))
		throw new Error('settings view must not nest a second .cbi-map wrapper around the CBI map');
	if (/pm-save-settings|_\('Save settings'\)|cbi-page-actions/.test(settingsSource))
		throw new Error('settings view must leave Save and Apply to the native LuCI footer');
	if (/m\.save\(\)|uci\.apply\(/.test(settingsSource))
		throw new Error('settings view must not duplicate native Save and Apply handling');
	if (!/retain = true/.test(settingsSource))
		throw new Error('settings must retain options in tabs that are not currently visible');
	if ((settingsSource.match(/rmempty = false/g) || []).length < 6)
		throw new Error('every settings flag must persist its explicit on/off value');
	if (!visibleText(rendered).includes(_('System components'))) throw new Error('Settings page does not expose the Components section');
	for (const label of [_('Profile'), _('Failsafe'), _('Telemetry'), _('Generic Runtime binary')])
		if (!visibleText(rendered).includes(label)) throw new Error('a low-level setting is missing from the Expert settings: ' + label);
	if (!lastFormMap || lastFormMap._sections.length !== 3)
		throw new Error('settings page must still render the Core, benchmark and Runtime sections');
	const tabCounts = lastFormMap._sections.map((section) => section._tabs.length);
	if (tabCounts.join(',') !== '3,0,0')
		throw new Error('only the Core section may declare tabs; isolated single-tab sections found: ' + tabCounts.join(','));
	if (!lastFormMap._sections[2].description.includes(_('The Runtime is advisory only; Core retains all device access and authorization.')))
		throw new Error('the flat Runtime section lost its advisory description when its tab was removed');
});

await expect('component status load awaits both asynchronous RPC results', async () => {
	const manager = { ok: true, supported: true, installed: true, errorCode: 'feed-not-configured' };
	const runtime = { status: 'Runtime · Available', compatibility: 'compatible' };
	let resolveManager, resolveRill;
	const calls = [];
	const customPm = Object.assign({}, pm, {
		runtimeManagerStatus: () => { calls.push('manager'); return new Promise(resolve => { resolveManager = resolve; }); },
		rill: () => { calls.push('rill'); return new Promise(resolve => { resolveRill = resolve; }); },
	});
	const globals = Object.assign({}, baseGlobals, { pm: customPm });
	const components = loadModule(path.join(RES, 'performance-manager', 'components.js'), globals);
	const pending = components.load();
	await new Promise(resolve => setImmediate(resolve));
	if (calls.length !== 2 || !resolveManager || !resolveRill)
		throw new Error('component manager did not start both status RPCs');
	let finished = false;
	pending.then(() => { finished = true; });
	resolveManager(manager);
	await new Promise(resolve => setImmediate(resolve));
	if (finished) throw new Error('component status resolved before the Rill RPC completed');
	resolveRill(runtime);
	const result = await pending;
	if (result.manager !== manager || result.rill !== runtime)
		throw new Error('component status load did not return both RPC payloads');
	const rendered = visibleText(components.render(result));
	if (!rendered.includes(_('The signed Runtime package feed is not configured')))
		throw new Error('feed-not-configured RPC result did not render its actionable warning');
	if (rendered.includes(_('Component manager status is unavailable')))
		throw new Error('successful asynchronous RPCs were rendered as unavailable');
});

await expect('lazy recommendation failures expose a working retry on Optimize and Rill', async () => {
  const previousWindow = global.window;
  const previousRecommendations = pm.recommendations;
  try {
    const observers = [];
    global.window = {
      IntersectionObserver: function (callback) {
        this.callback = callback;
        this.observe = function () {};
        this.disconnect = function () {};
        observers.push(this);
      },
    };
    for (const [name, payload] of [
      ['optimize', { _lazy: true }],
      ['rill', [mockRill, null]],
    ]) {
      let attempts = 0;
      pm.recommendations = () => {
        attempts++;
        return Promise.reject(new Error('controlled recommendation failure'));
      };
      const page = loadModule(path.join(VIEW_DIR, name + '.js'), baseGlobals).render(payload);
      const observer = observers.pop();
      if (!observer) throw new Error(name + ' did not register a lazy-load observer');
      observer.callback([{ isIntersecting: true }]);
      await new Promise((resolve) => setImmediate(resolve));

      const retry = findByText(page, 'button', _('Retry'));
      if (!retry) throw new Error(name + ' did not offer Retry after the first RPC failure');
      if (!visibleText(page).includes(_('Unable to load recommendations: %s').split('%s')[0]))
        throw new Error(name + ' did not explain the recommendation load failure');

      retry.attrs.click.call(retry);
      await new Promise((resolve) => setImmediate(resolve));
      if (attempts !== 2) throw new Error(name + ' Retry did not issue a second recommendations RPC');
      if (!findByText(page, 'button', _('Retry')))
        throw new Error(name + ' did not retain Retry after the second RPC failure');
    }
  } finally {
    pm.recommendations = previousRecommendations;
    if (previousWindow === undefined) delete global.window;
    else global.window = previousWindow;
  }
});

await expect('component checks use matching titled rows and one read-only status action', () => {
  for (const ok of [true, false]) {
    const node = baseGlobals.components.render({ manager: { ok, supported: true, installed: true }, rill: mockRill });
    const rows = byClass(node, 'pm-package-actions').children;
    const buttons = rows.map(row => byClass(row, 'pm-component-check')).filter(Boolean);
    if (buttons.length !== 2 || !buttons[0].attrs['data-pm-readonly-allow'] || buttons[1].attrs['data-pm-readonly-allow'])
      throw new Error('component check permissions or actions changed');
    for (const row of rows.slice(0, 2)) {
      if (!byClass(row, 'cbi-value-title') || !byClass(row, 'cbi-value-description'))
        throw new Error('component action missing row title or description');
    }
    if (rows.length !== 2 || visibleText(buttons[0]) !== _(ok ? 'Refresh component status' : 'Retry status'))
      throw new Error('expected one status action');
  }
});

await expect('component controls follow package availability and live outside Rill decisions', () => {
  const components = loadModule(path.join(RES, 'performance-manager', 'components.js'), baseGlobals);
  const renderPackageControls = (manager, rill = mockRill) => visibleText(components.render({ manager: {
    ok: true, supported: true, installed: true, channel: 'stable', compatible: true,
    runtimeUpdateAvailable: false, ...manager,
  }, rill }));
  const noRuntime = renderPackageControls({ installed: false, channel: 'none', compatible: false });
  if (!noRuntime.includes(_('Install Rill Runtime')))
    throw new Error('missing Runtime incorrectly hid the install action');
  const cfiOnly = renderPackageControls({ pmUpdateAvailable: false, clientUpdateAvailable: true });
  if (cfiOnly.includes(_('Update Performance Manager')))
    throw new Error('CFI-only update incorrectly displayed the PM update action');
  const pmOnly = renderPackageControls({ pmUpdateAvailable: true, clientUpdateAvailable: false });
  if (!pmOnly.includes(_('Update Performance Manager')))
    throw new Error('PM update action was hidden when PM-specific update was available');
  const repairAvailable = renderPackageControls({ repairAvailable: true });
  if (!repairAvailable.includes(_('Repair Rill Runtime')))
    throw new Error('Runtime repair action was hidden when the manager confirmed safe repair');
  const legacyPreview = renderPackageControls({
    installed: true, channel: 'legacy-preview', version: '1.5.6-r10',
    runtimeUpdateAvailable: true, repairAvailable: true,
  });
  if (!legacyPreview.includes('rill-runtime-preview') || !legacyPreview.includes('1.5.6-r10'))
    throw new Error('legacy Runtime owner/version was not identified');
  if (!legacyPreview.includes(_('The installed Preview Runtime is left untouched. Back up Performance Manager data and check other package consumers before migrating it in System > Software.')))
    throw new Error('legacy Runtime migration safety guidance was not shown');
  if (legacyPreview.includes(_('Install Rill Runtime')) || legacyPreview.includes(_('Update Rill Runtime')) ||
      legacyPreview.includes(_('Repair Rill Runtime')))
    throw new Error('legacy Preview Runtime could be replaced without a manual migration');
  if (!components.render.toString().includes('pm.runtimeManagerRepair(packageName)'))
    throw new Error('Runtime repair action does not call the dedicated repair RPC');
  const unknownRuntime = renderPackageControls({ installed: false, channel: 'unknown', compatible: false });
  if (unknownRuntime.includes(_('Install Rill Runtime')))
    throw new Error('unknown Runtime ownership must not show an install action');
});

/* The shared rill-runtime-manager parses the installed package metadata itself.
 * When that parse fails (apk 3.x prints the package description for
 * `apk info -v`) it reports incompatible while the Runtime answered PM's own
 * version handshake.  The handshake is authoritative, so the page must not
 * raise the conflict banner, must keep the package actions enabled, and must
 * never print the unparsed description as the Runtime version. */
await expect('a manager version-parse failure does not fake a Runtime conflict', () => {
  const view = loadModule(path.join(RES, 'performance-manager', 'components.js'), baseGlobals);
  const description = 'Generic Rill Runtime packaged for OpenWrt. This distribution recipe installs only the runtime executable from an immutable upstream Git commit promoted to the Stable package channel.';
  const handshakeOk = { ...mockRill, compatibility: 'compatible' };
  const page = visibleText(view.render({ rill: handshakeOk, manager: {
    ok: true, supported: true, installed: true, channel: 'stable',
    compatible: false, version: description, runtimeUpdateAvailable: true,
  }}));
  if (page.includes(_('An incompatible Rill Runtime is installed. Resolve that package conflict before changing Runtime packages.')))
    throw new Error('handshake-compatible Runtime was reported as a package conflict');
  if (!page.includes(_('Update Rill Runtime')))
    throw new Error('Runtime update action stayed hidden after the handshake cleared the conflict');
  if (page.includes('packaged for OpenWrt'))
    throw new Error('unparsed manager version leaked the package description into the details table');
  if (!page.includes('0.9.1'))
    throw new Error('valid Runtime handshake version was not used when package metadata parsing failed');
  const feedUnavailable = visibleText(view.render({ rill: handshakeOk, manager: {
    ok: true, supported: true, installed: true, channel: 'stable',
    compatible: false, version: description, errorCode: 'feed-not-configured',
    runtimeUpdateAvailable: true,
  }}));
  if (!feedUnavailable.includes(_('The signed Runtime package feed is not configured')))
    throw new Error('missing signed Runtime feed was not explained to the user');
  /* A real ownership conflict still wins over a passing handshake. */
  const legacy = visibleText(view.render({ rill: handshakeOk, manager: {
    ok: true, supported: true, installed: true, channel: 'legacy-preview',
    compatible: false, version: description, runtimeUpdateAvailable: true,
  }}));
  if (!legacy.includes('rill-runtime-preview'))
    throw new Error('handshake override silently dropped the legacy Preview conflict');
});

/* Prove the scanner itself would catch the exact regressions it is meant to
 * catch, so a future refactor cannot silently weaken it. */
await expect('raw-value scanner self-test', () => {
  const bad = '事务 5f0c9a1e 冷却 success-debounce 路径 nic.ring.floor 延迟 125000 ms';
  const found = [];
  if (/(^|[^0-9A-Za-z])[0-9a-f]{8}(?=$|[^0-9A-Za-z])/i.test(bad)) found.push('short-uuid');
  if (/(^|[^A-Za-z0-9_-])[a-z][a-z0-9]*(?:-[a-z0-9]+)+(?=$|[^A-Za-z0-9_-])/.test(bad)) found.push('kebab');
  if (/[a-z][a-z0-9]*(?:[._:][a-z0-9][a-z0-9._:-]*)+/.test(bad)) found.push('machine-id');
  if (/\b\d+\s*ms\b/.test(bad)) found.push('bare-ms');
  if (found.sort().join(',') !== 'bare-ms,kebab,machine-id,short-uuid')
    throw new Error('scanner missed a known-bad fixture: ' + found.join(','));
});

/* ---------- interactive error branches surface readable reasons ---------- */
await expect('verified plan approval replaces the card after apply without a missing-ui exception', async () => {
  const planId = 'plan-' + 'a'.repeat(64);
  const digest = 'a'.repeat(64);
  const plan = {
    planId, contentDigest: digest, revision: 1, status: 'awaiting_approval',
    actionId: 'network.busy_poll', targetRef: 'sysctl:net.core.busy_poll',
    evaluationPath: 'path:local-endpoint', provider: { before: '0', candidate: '50' },
    evidence: { reward: 0.1, benchmarkSessionId: 'bench-smoke', controlLatencyP95Ms: 0.4, candidateLatencyP95Ms: 0.3 },
  };
  const originalApprove = pm.verifiedPlanApprove, originalApply = pm.verifiedPlanApply;
  notifications.length = 0;
  try {
    pm.verifiedPlanApprove = () => Promise.resolve({ ok: true, plan: { ...plan, revision: 2, status: 'approved' } });
    pm.verifiedPlanApply = () => Promise.resolve({ ok: true,
      plan: { ...plan, revision: 3, status: 'applied', transactionId: 'tx-smoke' },
      transaction: { state: 'committed', transactionId: 'tx-smoke' } });
    const root = pu.verifiedPlanCard(plan, {});
    const host = E('div', null, [root]);
    const approve = findByText(root, 'button', _('Approve and apply verified plan'));
    if (!approve) throw new Error('approve button missing');
    approve.dispatch('click');
    await new Promise((resolve) => setTimeout(resolve, 0));
    await new Promise((resolve) => setTimeout(resolve, 0));
    if (!notifications.length) throw new Error('approval notification did not run');
    if (findByText(host, 'button', _('Approve and apply verified plan')))
      throw new Error('old awaiting card remains after authoritative apply response');
    const restore = findByText(host, 'button', _('Restore previous settings'));
    if (!restore) throw new Error('applied card/restore action was not rendered: ' + allText(host).slice(-1800));
    const heading = host.querySelector('h3');
    if (globalThis.__pmFocusedElement !== heading || heading.getAttribute('data-pm-plan-heading') !== planId)
      throw new Error('new plan heading was not focused');
    const live = byClass(host, 'pm-plan-status-announcement');
    if (!live || live.getAttribute('aria-live') !== 'polite' || !live.textContent.includes(_('Applied')) && !live.textContent.includes('已应用'))
      throw new Error('applied status was not announced: ' + JSON.stringify({ text: live && live.textContent, children: live && live.children, attrs: live && live.attrs, applied: _('Applied'), updated: _('Plan status updated: %s') }));
  } finally {
    pm.verifiedPlanApprove = originalApprove;
    pm.verifiedPlanApply = originalApply;
  }
});
await expect('optimize apply failure shows a readable reason and details', async () => {
  notifications.length = 0;
  pm.apply = () => Promise.resolve({ ok: false, error: 'lock-conflict: lock exists' });
  const module = loadModule(path.join(VIEW_DIR, 'optimize.js'), baseGlobals);
  const root = module.render(mockRec);
  const button = findByText(root, 'button', _('Apply safely'));
  if (!button) throw new Error('apply button missing');
  button.dispatch('click');
  await new Promise((r) => setTimeout(r, 0));
  if (!notifications.length) throw new Error('no notification emitted');
  const text = allText(notifications[0].node);
  if (!text.includes(_('Another operation holds the required lock')))
    throw new Error('notification did not surface the readable reason: ' + text);
  if (!byClass(notifications[0].node, 'pm-disclosure')) throw new Error('notification has no collapsed technical details');
  if ((text.match(/详见技术详情/g) || []).length > 1) throw new Error('details suffix repeated: ' + text);
});
await expect('optimization keeps task and verified plan in the main user path', () => {
  const module = loadModule(path.join(VIEW_DIR, 'optimize.js'), baseGlobals);
  const root = module.render(mockRec, { plans: [] }, { found: true, task: {
    taskId: 'task-1234abcd-1000', revision: 3, status: 'waiting_permission',
    summary: 'An explicit temporary experiment grant is required.',
    blockers: [{ code: 'temporary_experiment_permission_required' }],
  } });
  const text = visibleText(root);
  if (!text.includes(_('Current optimization')) || !text.includes(_('Waiting for permission')))
    throw new Error('current task state is missing from optimization page');
  const expert = byClass(root, 'pm-expert-tools');
  if (!expert || expert.tag !== 'section' || !byClass(expert, 'pm-expert-tabs') || !allText(expert).includes(_('Smart policy')))
    throw new Error('expert tabs must remain visible inside the expert section');
});
await expect('optimize does not call an awaiting-confirm transaction committed', async () => {
  const previousWindow = global.window;
  const original = pm.apply;
  let reloads = 0;
  notifications.length = 0;
  global.window = { location: { reload: () => { reloads++; } } };
  try {
    pm.apply = () => Promise.resolve({ ok: true, transaction: { state: 'awaiting_confirm' } });
    const module = loadModule(path.join(VIEW_DIR, 'optimize.js'), baseGlobals);
    const root = module.render(mockRec);
    const button = findByText(root, 'button', _('Apply safely'));
    if (!button) throw new Error('expert direct action button missing');
    button.dispatch('click');
    await new Promise((resolve) => setImmediate(resolve));
    if (!notifications.length || notifications[0].type !== 'warning')
      throw new Error('awaiting-confirm state was not shown as temporary');
    if (allText(notifications[0].node).includes(_('Action committed after verification.')))
      throw new Error('awaiting-confirm state was misreported as committed');
    if (reloads !== 1) throw new Error('transaction state did not trigger a refresh');
  } finally {
    pm.apply = original;
    if (previousWindow === undefined) delete global.window;
    else global.window = previousWindow;
  }
});
await expect('verified plan review approves with CAS then applies the returned revision', async () => {
  const previousWindow = global.window;
  const original = { approve: pm.verifiedPlanApprove, apply: pm.verifiedPlanApply };
  const calls = [];
  let reloads = 0;
  global.window = { location: { reload: () => { reloads++; } } };
  try {
    pm.verifiedPlanApprove = (id, digest, revision, requestId) => {
      calls.push(['approve', id, digest, revision, requestId]);
      return Promise.resolve({ ok: true, plan: { planId: id, contentDigest: digest, revision: revision + 1 } });
    };
    pm.verifiedPlanApply = (id, digest, revision, requestId) => {
      calls.push(['apply', id, digest, revision, requestId]);
      return Promise.resolve({ ok: true, plan: { status: 'applied' }, transaction: { state: 'committed' } });
    };
    const module = loadModule(path.join(VIEW_DIR, 'optimize.js'), baseGlobals);
    const root = module.render(mockRec, { plans: [{
      planId: 'plan-' + 'a'.repeat(64), contentDigest: 'a'.repeat(64), revision: 4,
      status: 'awaiting_approval', actionId: 'nic.ring.floor', expiresMonotonicMs: 999999,
      evidence: { reward: 0.08, benchmarkSessionId: 'bench-example' },
    }] });
    const button = findByText(root, 'button', _('Approve and apply verified plan'));
    if (!button) throw new Error('verified-plan approval button is missing');
    button.dispatch('click');
    await new Promise((resolve) => setImmediate(resolve));
    await new Promise((resolve) => setImmediate(resolve));
    if (calls.length !== 2 || calls[0][0] !== 'approve' || calls[0][3] !== 4 || calls[1][0] !== 'apply' || calls[1][3] !== 5)
      throw new Error('approval/apply did not use the CAS revision returned by approval: ' + JSON.stringify(calls));
    if (calls[0][4] === calls[1][4]) throw new Error('approval and application reused one idempotency key');
    if (reloads !== 1) throw new Error('successful application did not refresh the view');
  } finally {
    pm.verifiedPlanApprove = original.approve;
    pm.verifiedPlanApply = original.apply;
    if (previousWindow === undefined) delete global.window;
    else global.window = previousWindow;
  }
});
await expect('verified plan awaiting-confirm is shown as temporary, never committed', async () => {
  const previousWindow = global.window;
  const original = { approve: pm.verifiedPlanApprove, apply: pm.verifiedPlanApply };
  let reloads = 0;
  notifications.length = 0;
  global.window = { location: { reload: () => { reloads++; } } };
  try {
    pm.verifiedPlanApprove = () => Promise.resolve({ ok: true, plan: {
      planId: 'plan-' + 'b'.repeat(64), contentDigest: 'b'.repeat(64), revision: 2,
    } });
    pm.verifiedPlanApply = () => Promise.resolve({ ok: true, awaitingConfirm: true, transaction: { state: 'awaiting_confirm' } });
    const module = loadModule(path.join(VIEW_DIR, 'optimize.js'), baseGlobals);
    const root = module.render(mockRec, { plans: [{
      planId: 'plan-' + 'b'.repeat(64), contentDigest: 'b'.repeat(64), revision: 1,
      status: 'awaiting_approval', actionId: 'nic.ring.floor', expiresMonotonicMs: 999999,
      evidence: { reward: 0.08, benchmarkSessionId: 'bench-example' },
    }] });
    findByText(root, 'button', _('Approve and apply verified plan')).dispatch('click');
    await new Promise((resolve) => setImmediate(resolve));
    await new Promise((resolve) => setImmediate(resolve));
    if (!notifications.length || notifications[0].type !== 'warning')
      throw new Error('awaiting-confirm plan was not surfaced as temporary');
    const message = allText(notifications[0].node);
    if (!message.includes(_('The plan is temporary while safety checks finish. It will be restored if the checks fail.')) ||
        message.includes(_('Plan applied after verification.')))
      throw new Error('awaiting-confirm plan was misreported: ' + message);
    if (reloads !== 1) throw new Error('awaiting-confirm plan did not refresh the view');
  } finally {
    pm.verifiedPlanApprove = original.approve;
    pm.verifiedPlanApply = original.apply;
    if (previousWindow === undefined) delete global.window;
    else global.window = previousWindow;
  }
});

await expect('verified-plan timeout refetches authoritative plan, task, recommendations, and transaction state', async () => {
	const previousWindow = global.window;
	const originals = { approve: pm.verifiedPlanApprove, apply: pm.verifiedPlanApply, plans: pm.verifiedPlanStatus,
		task: pm.autonomyTask, rec: pm.recommendations, transactions: pm.transactions };
	const calls = [];
	global.window = { location: { reload: () => {} } };
	try {
		pm.verifiedPlanApprove = () => Promise.resolve({ ok: true, plan: { planId: 'plan-timeout', contentDigest: 'c'.repeat(64), revision: 2 } });
		pm.verifiedPlanApply = () => Promise.reject(new Error('RPC timed out after request dispatch'));
		pm.verifiedPlanStatus = () => { calls.push('plan'); return Promise.resolve({ plans: [{ planId: 'plan-timeout', status: 'applied', revision: 3 }] }); };
		pm.autonomyTask = () => { calls.push('task'); return Promise.resolve({ task: { status: 'completed' } }); };
		pm.recommendations = () => { calls.push('recommendations'); return Promise.resolve(mockRec); };
		pm.transactions = () => { calls.push('transactions'); return Promise.resolve({ transactions: [{ transactionId: 'tx-timeout', state: 'committed' }] }); };
		const module = loadModule(path.join(VIEW_DIR, 'optimize.js'), baseGlobals);
		const root = module.render(mockRec, { plans: [{ planId: 'plan-timeout', contentDigest: 'c'.repeat(64), revision: 1,
			status: 'awaiting_approval', actionId: 'nic.ring.floor', evidence: { reward: 0.1 } }] }, { task: { status: 'waiting_permission' } });
		findByText(root, 'button', _('Approve and apply verified plan')).dispatch('click');
		await new Promise(resolve => setImmediate(resolve));
		await new Promise(resolve => setImmediate(resolve));
		await new Promise(resolve => setImmediate(resolve));
		for (const key of ['plan', 'task', 'recommendations', 'transactions'])
			if (!calls.includes(key)) throw new Error('mutation timeout did not refresh authoritative ' + key + ' state');
	} finally {
		pm.verifiedPlanApprove = originals.approve;
		pm.verifiedPlanApply = originals.apply;
		pm.verifiedPlanStatus = originals.plans;
		pm.autonomyTask = originals.task;
		pm.recommendations = originals.rec;
		pm.transactions = originals.transactions;
		if (previousWindow === undefined) delete global.window;
		else global.window = previousWindow;
	}
});
await expect('overview polling replaces stale permission task after authorization changes in Core', async () => {
  const original = pm.autonomyTask;
  const previousWindow = global.window;
  const previousDocument = global.document;
  let timer = null;
  const reloads = [];
  global.window = { setInterval: (fn) => { timer = fn; return 1; }, location: { reload: () => reloads.push('reload') } };
  global.document = { hidden: false };
  const initialTask = { taskId: 'task-auth-fresh', revision: 30, status: 'waiting_permission', blockers: [{ code: 'temporary_experiment_permission_required' }] };
  const nextTask = { taskId: 'task-auth-fresh', revision: 31, status: 'waiting_low_traffic', blockers: [{ code: 'autonomy-experiment-path-busy', pathId: 'path:local-endpoint' }] };
  let pollCalls = 0;
  pm.autonomyTask = () => { pollCalls++; return Promise.resolve({ found: true, task: nextTask, authorization: { revision: 37 } }); };
  try {
    const module = loadModule(path.join(VIEW_DIR, 'overview.js'), baseGlobals);
    const status = { ...mockStatus, authorization: { revision: 37, status: 'active', mode: 'smart_approval', scopes: [] } };
    const root = module.render([status, mockTopology, { transactions: [] },
      { found: true, task: initialTask }, { plans: [] }]);
    const before = visibleText(root);
    if (!before.includes(_('Waiting for permission'))) throw new Error('initial task fixture not rendered');
    if (typeof timer !== 'function') throw new Error('overview task polling was not scheduled');
    timer();
    await new Promise((resolve) => setImmediate(resolve));
    await new Promise((resolve) => setImmediate(resolve));
    const after = visibleText(root);
    if (pollCalls !== 1) throw new Error('expected exactly one poll call, got ' + pollCalls);
    if (reloads.length) throw new Error('same authorization revision triggered an unnecessary full reload');
    if (!after.includes(_('Waiting for low traffic or an allowed run time')) ||
        !after.includes(_('The measured path is above the configured traffic, packet or drop limit.')))
      throw new Error('polled task revision did not replace the stale permission card: ' + after.slice(-1200));
    if (after.includes(_('An explicit temporary experiment grant is required before any candidate test.')))
      throw new Error('old permission reason remains in the rendered overview');
  } finally {
    pm.autonomyTask = original;
    global.window = previousWindow;
    global.document = previousDocument;
  }
});

await expect('read-only LuCI pages disable mutations but retain refresh controls', async () => {
  const previousPermission = L.hasViewPermission;
  try {
    L.hasViewPermission = () => false;
    const write = E('button', { type: 'button', 'data-pm-auth': 'approval' }, [_('Enable Smart Approval')]);
    const refresh = E('button', { type: 'button', 'data-pm-readonly-allow': 'true' }, [_('Refresh history')]);
    const input = E('input', { type: 'checkbox', name: 'pm-auth-active-network-tests' });
    const root = pu.page(_('Overview'), null, [write, refresh, input]);
    if (!write.disabled || write.attrs['aria-disabled'] !== 'true') throw new Error('write button was not disabled');
    if (!input.disabled) throw new Error('input was not disabled');
    if (refresh.disabled) throw new Error('explicit refresh action was disabled');
    const restoreBusy = pu.setBusy(write, _('Working...'));
    restoreBusy();
    if (!write.disabled || write.attrs['aria-disabled'] !== 'true')
      throw new Error('setBusy restoration re-enabled a read-only write button');
    const observer = mutationObservers[mutationObservers.length - 1];
    if (!observer || !observer.options.attributeFilter.includes('disabled'))
      throw new Error('read-only observer does not watch disabled attribute changes');
    write.disabled = false;
    observer.callback([{ type: 'attributes', target: write }]);
    if (!write.disabled || write.attrs['aria-disabled'] !== 'true')
      throw new Error('observer did not relock a programmatically enabled read-only control');
    if (!visibleText(root).includes(_('Read-only view: status and history are available. Ask an administrator to change authorization, settings, tests or recovery actions.')))
      throw new Error('read-only explanation missing');
    L.hasViewPermission = () => true;
    const allowed = E('button', { type: 'button' }, [_('Enable Smart Approval')]);
    pu.page(_('Overview'), null, [allowed]);
    if (allowed.disabled) throw new Error('write control disabled in writable view');
  } finally {
    L.hasViewPermission = previousPermission;
  }
});

await expect('benchmark start failure shows a readable reason and details', async () => {
  pm.benchmarkStart = () => Promise.resolve({ ok: false, error: 'benchmark-session-not-running' });
  const module = loadModule(path.join(VIEW_DIR, 'benchmark.js'), baseGlobals);
  const root = module.render(mockRec);
  const button = findByText(root, 'button', _('Start test'));
  if (!button) throw new Error('start button missing');
  button.dispatch('click');
  await new Promise((r) => setTimeout(r, 0));
  const text = visibleText(root) + ' ' + allText(root);
  if (!text.includes(_('The performance test session is not running')))
    throw new Error('blocked panel did not surface the readable reason');
});

await expect('benchmark view restores a persisted session and stops it through Core', async () => {
  const activeSession = {
    sessionId: 'bench-restored-123', state: 'awaiting_control', measurementClass: 'controlled_ab',
    actionId: 'tcp.cc', evaluationPath: 'path:lan-to-wan', companion: { requiredRole: 'lan-client', metadata: {} },
  };
  const original = { status: pm.benchmarkStatus, stop: pm.benchmarkStop };
  const calls = [];
  pm.benchmarkStatus = () => Promise.resolve({ found: true, sessions: [activeSession] });
  pm.benchmarkStop = (sessionId) => {
    calls.push(sessionId);
    return Promise.resolve({ ok: true, session: { ...activeSession, state: 'stopped', result: { validated: false, error: 'stopped-by-user' } } });
  };
  try {
    const module = loadModule(path.join(VIEW_DIR, 'benchmark.js'), baseGlobals);
    const loaded = await module.load();
    if (!loaded._benchmarkSessions || loaded._benchmarkSessions[0].sessionId !== activeSession.sessionId)
      throw new Error('Core persisted session was not loaded with benchmark recommendations');
    const root = module.render(loaded);
    const start = findByText(root, 'button', _('Start test'));
    const stop = findByText(root, 'button', _('Stop test and restore settings'));
    if (!start || !start.disabled) throw new Error('new test was not disabled while a persisted test is active');
    if (!stop) throw new Error('restored active session has no safe stop control');
    stop.dispatch('click');
    await new Promise((resolve) => setImmediate(resolve));
    await new Promise((resolve) => setImmediate(resolve));
    if (calls.length !== 1 || calls[0] !== activeSession.sessionId)
      throw new Error('stop action did not use the restored Core session id');
    const stoppedText = visibleText(root);
    if (!stoppedText.includes(_('Test stopped before a validated result')) ||
        !stoppedText.includes(_('The performance test was stopped by the user')) ||
        !stoppedText.includes(activeSession.sessionId))
      throw new Error('stopped session lacks a visible terminal explanation and session identity');
    if (start.disabled)
      throw new Error('stopped terminal session did not release the start control');
    L.hasViewPermission = () => false;
    const readOnlyModule = loadModule(path.join(VIEW_DIR, 'benchmark.js'), baseGlobals);
    const readOnlyRoot = readOnlyModule.render(loaded);
    const readOnlyStart = findByText(readOnlyRoot, 'button', _('Start test'));
    if (!readOnlyStart || !readOnlyStart.disabled)
      throw new Error('read-only benchmark start was not disabled after status update');
    const readOnlyAction = readOnlyRoot.querySelector('select');
    if (readOnlyAction && !readOnlyAction.disabled)
      throw new Error('read-only benchmark action select was re-enabled by status update');
  } finally {
    L.hasViewPermission = () => true;
    pm.benchmarkStatus = original.status;
    pm.benchmarkStop = original.stop;
  }
});

await expect('benchmark status uncertainty blocks new tests and pending stop holds the start lock until restoration', async () => {
	const module = loadModule(path.join(VIEW_DIR, 'benchmark.js'), baseGlobals);
	const original = { status: pm.benchmarkStatus, stop: pm.benchmarkStop };
	const previousWindow = global.window;
	const previousConsoleError = console.error;
	try {
		console.error = function() {};
		pm.benchmarkStatus = () => Promise.reject(new Error('RPC unavailable'));
		let unknown = await module.load();
		let unknownRoot = module.render(unknown);
		let start = findByText(unknownRoot, 'button', _('Start test'));
		if (!start || !start.disabled) throw new Error('Start remained enabled while saved session status was unknown');

		const active = { sessionId: 'bench-stop-pending', state: 'candidate_applied', measurementClass: 'controlled_ab',
			actionId: 'tcp.cc', evaluationPath: 'path:local-endpoint', transactionId: 'tx-pending',
			companion: { requiredRole: 'router-local-client', metadata: {} } };
		const timers = [];
		global.window = { setTimeout: fn => { timers.push(fn); return timers.length; } };
		pm.benchmarkStop = () => Promise.resolve({ ok: true, pending: true, sessionId: active.sessionId, state: active.state });
		pm.benchmarkStatus = sessionId => {
			if (sessionId !== active.sessionId) throw new Error('poll lost session identity');
			return Promise.resolve({ found: true, session: { ...active, state: 'stopped', endpointStopRequested: true,
				result: { validated: false, rollback: 'restored' } } });
		};
		const ready = { ...mockRec, _benchmarkSessions: [active], _benchmarkStatusLoaded: true };
		const root = module.render(ready);
		start = findByText(root, 'button', _('Start test'));
		const stop = findByText(root, 'button', _('Stop test and restore settings'));
		if (!stop) throw new Error('active test has no stop action');
		stop.dispatch('click');
		await new Promise(resolve => setImmediate(resolve));
		if (!start.disabled || !visibleText(root).includes(_('The local test worker is stopping. Waiting for restoration to be verified before another test can start.')))
			throw new Error('pending worker stop was presented as a terminal session');
		if (findByText(root, 'button', _('Stop test and restore settings')))
			throw new Error('pending restoration left a duplicate Stop action available');
		if (!timers.length) throw new Error('pending worker stop did not poll authoritative session status');
		timers.shift()();
		await new Promise(resolve => setImmediate(resolve));
		await new Promise(resolve => setImmediate(resolve));
		if (start.disabled || visibleText(root).includes(_('The local test worker is stopping. Waiting for restoration to be verified before another test can start.')))
			throw new Error('terminal restoration status did not release the test start lock');
	} finally {
		pm.benchmarkStatus = original.status;
		pm.benchmarkStop = original.stop;
		console.error = previousConsoleError;
		if (previousWindow === undefined) delete global.window;
		else global.window = previousWindow;
	}
});

await expect('health-only measurement stays available when no active candidate exists', async () => {
  const original = pm.benchmarkStart;
  const calls = [];
  pm.benchmarkStart = (...args) => {
    calls.push(args);
    return Promise.resolve({ ok: true, session: {
      sessionId: 'bench-health-only', state: 'completed', measurementClass: 'health_only',
      evaluationPath: args[1], result: { validated: false, changedSystemState: false },
    } });
  };
  try {
    const module = loadModule(path.join(VIEW_DIR, 'benchmark.js'), baseGlobals);
    const root = module.render({ ...mockRec, benchmarkActions: [], _benchmarkSessions: [] });
    const measurement = byAria(root, _('Measurement class'));
    const start = findByText(root, 'button', _('Start test'));
    if (!measurement || measurement.value !== 'health_only') throw new Error('empty candidate state did not default to a read-only health snapshot');
    if (!start || start.disabled) throw new Error('health snapshot was disabled with no benchmark candidate');
    start.dispatch('click');
    await new Promise((resolve) => setImmediate(resolve));
    await new Promise((resolve) => setImmediate(resolve));
    if (!calls.length || calls[0][0] !== 'observe' || calls[0][2] !== 'health_only')
      throw new Error('candidate-free health snapshot did not call the read-only Core measurement path');
  } finally {
    pm.benchmarkStart = original;
  }
});

/* ---------- Benchmark interactive graph ---------- */
await expect('benchmark action switch rebuilds path selector (no TDZ)', () => {
  const module = loadModule(path.join(VIEW_DIR, 'benchmark.js'), baseGlobals);
  const root = module.render(mockRec);
  const action = byAria(root, _('Benchmark action'));
  const pathSelect = byAria(root, _('Evaluation path'));
  if (!action) throw new Error('action select missing');
  if (!pathSelect) throw new Error('path select missing');
  // One option per non-blocked action, labelled with the Chinese action name.
  const opts = action.options;
  if (opts.length !== 2) throw new Error('expected 2 non-blocked action options, got ' + opts.length);
  if (!(opts[0].textContent.includes(_('Kernel receive backlog')) && opts[0].textContent.includes(_('Forwarding path'))))
    throw new Error('action option label missing human-readable name+semantics: ' + opts[0].textContent);
  // Initial path list = first action's paths.
  if (pathSelect.options.length !== 2) throw new Error('initial path list should have 2 entries, got ' + pathSelect.options.length);
  // Switch to the second action -> path list rebuilds to its single path.
  action.value = 'tcp.cc';
  action.dispatch('change');
  if (pathSelect.options.length !== 1 || pathSelect.options[0].textContent !== _('LAN to WAN'))
    throw new Error('path selector did not rebuild after action switch');
  // Switch to an action with no explicit paths -> empty (no crash).
  action.value = 'qdisc.replace';
  action.dispatch('change');
  if (pathSelect.options.length !== 0) throw new Error('blocked action should yield empty path list');
});

await expect('failed plan restore refreshes revision and permits a fresh retry only when Core says it is retryable', async () => {
  const original = pm.verifiedPlanRestore;
  const calls = [];
  const planId = 'plan-' + 'd'.repeat(64);
  const digest = 'd'.repeat(64);
  try {
    pm.verifiedPlanRestore = (id, hash, revision, requestId) => {
      calls.push({ id, hash, revision, requestId });
      if (calls.length === 1) return Promise.resolve({ ok: false, error: 'live-state-drift-refuses-stale-rollback',
        plan: { planId, contentDigest: digest, revision: 8, status: 'failed', restoreRetryable: true,
          result: { rollback: 'live-state-drift-refuses-stale-rollback', transactionId: 'tx-retry' } } });
      return Promise.resolve({ ok: true,
        plan: { planId, contentDigest: digest, revision: 9, status: 'restored', restoreRetryable: false },
        rollback: { ok: true } });
    };
    const initial = pu.verifiedPlanCard({ planId, contentDigest: digest, revision: 7, status: 'applied',
      transactionId: 'tx-retry', actionId: 'network.busy_poll' }, {});
    const host = E('div', null, [initial]);
    findByText(host, 'button', _('Restore previous settings')).dispatch('click');
    await new Promise(resolve => setImmediate(resolve));
    await new Promise(resolve => setImmediate(resolve));
    const retry = findByText(host, 'button', _('Retry rollback'));
    if (!retry) throw new Error('failed retryable plan did not replace stale card with retry action');
    retry.dispatch('click');
    await new Promise(resolve => setImmediate(resolve));
    await new Promise(resolve => setImmediate(resolve));
    if (calls.length !== 2 || calls[0].revision !== 7 || calls[1].revision !== 8)
      throw new Error('retry did not use the authoritative new revision: ' + JSON.stringify(calls));
    if (!calls[0].requestId || !calls[1].requestId || calls[0].requestId === calls[1].requestId)
      throw new Error('retry reused the failed idempotency request');
    if (findByText(host, 'button', _('Retry rollback')))
      throw new Error('restored card still offers retry');
    const unavailable = pu.verifiedPlanCard({ planId: 'plan-' + 'e'.repeat(64), contentDigest: 'e'.repeat(64),
      revision: 2, status: 'failed', restoreRetryable: false }, {});
    if (findByText(unavailable, 'button', _('Retry rollback')))
      throw new Error('non-retryable failed plan exposed restore');
  } finally {
    pm.verifiedPlanRestore = original;
  }
});

await expect('history offers retry only for failed benchmark rollback with unverified read-back', () => {
  const module = loadModule(path.join(VIEW_DIR, 'history.js'), baseGlobals);
  const base = { transactionId: 'tx-failed-recovery', actionId: 'network.busy_poll', state: 'failed',
    commitPolicy: 'rollback_after_benchmark', before: { benchmark: { before: '0', candidate: '17' } },
    verification: { rollbackReadBack: 'fail' } };
  const root = module.render([{ transactions: [base] }, { locks: [] }]);
  if (!findByText(root, 'button', _('Retry rollback')))
    throw new Error('failed unverified benchmark rollback lacks retry');
  const nonBenchmark = { ...base, transactionId: 'tx-failed-direct', commitPolicy: 'confirmed', before: null };
  const root2 = module.render([{ transactions: [nonBenchmark] }, { locks: [] }]);
  if (findByText(root2, 'button', _('Retry rollback')) || findByText(root2, 'button', _('Rollback')))
    throw new Error('ordinary failed transaction incorrectly exposes rollback retry');
  const rolledBack = { ...base, transactionId: 'tx-rolled-back', state: 'rolled_back',
    verification: { rollbackReadBack: 'pass' } };
  const root3 = module.render([{ transactions: [rolledBack] }, { locks: [] }]);
  if (findByText(root3, 'button', _('Retry rollback')) || findByText(root3, 'button', _('Rollback')))
    throw new Error('verified rolled-back transaction offers another rollback');
});

await expect('history exposes refresh and rechecks transactions and locks after rollback outcome', async () => {
	const original = { transactions: pm.transactions, locks: pm.locks, rollback: pm.rollback };
	const calls = [];
	let currentTx = { ...mockTx };
	try {
		pm.transactions = () => { calls.push('transactions'); return Promise.resolve({ transactions: [currentTx] }); };
		pm.locks = () => { calls.push('locks'); return Promise.resolve({ locks: [] }); };
		pm.rollback = () => { currentTx = { ...currentTx, state: 'rolled_back', verification: { rollbackReadBack: 'pass' } }; return Promise.resolve({ ok: true }); };
		const module = loadModule(path.join(VIEW_DIR, 'history.js'), baseGlobals);
		const host = E('div');
		let root = module.render([{ transactions: [mockTx] }, { locks: [] }]);
		host.appendChild(root);
		const notificationsBefore = notifications.length;
		const refresh = findByText(root, 'button', _('Refresh history'));
		if (!refresh) throw new Error('history has no refresh action');
		refresh.dispatch('click');
		await new Promise(resolve => setImmediate(resolve));
		await new Promise(resolve => setImmediate(resolve));
		if (!calls.includes('transactions') || !calls.includes('locks')) throw new Error('manual history refresh omitted current transaction/lock reads');
		if (host.children[0] === root)
			throw new Error('successful history refresh did not replace the stale page node');
		if (notifications.length !== notificationsBefore)
			throw new Error('history refresh reported failure despite successful RPC/render');
		root = host.children[0];
		calls.length = 0;
		const rollback = findByText(root, 'button', _('Rollback'));
		if (!rollback) throw new Error('pending transaction lacks rollback control');
		rollback.dispatch('click');
		await new Promise(resolve => setImmediate(resolve));
		await new Promise(resolve => setImmediate(resolve));
		if (!calls.includes('transactions') || !calls.includes('locks')) throw new Error('rollback completion did not reconcile against backend history');
		const refreshFailure = _('Unable to refresh history: %s. The current record is unchanged.');
		const unexpectedFailure = notifications.slice(notificationsBefore).some((n) => allText(n.node).includes(refreshFailure.split(':')[0]));
		if (host.children[0] === root || unexpectedFailure)
			throw new Error('rollback completion did not render the authoritative refreshed history');
	} finally {
		pm.transactions = original.transactions;
		pm.locks = original.locks;
		pm.rollback = original.rollback;
	}
});

await expect('Autopilot grants only an explicitly selected Core-eligible action/provider pair and LAN-WAN scope', async () => {
	const originalGrant = pm.authorizationGrant;
	const previousWindow = global.window;
	const calls = [];
	pm.authorizationGrant = (...args) => { calls.push(args); return Promise.resolve({ ok: true }); };
	global.window = { location: { reload: () => {} } };
	try {
		const module = loadModule(path.join(VIEW_DIR, 'access.js'), baseGlobals);
		const rec = { benchmarkActions: [
			{ id: 'network.backlog', status: 'endpoint-required', evaluationSemantics: 'forwarding', evaluationPaths: ['path:lan-to-wan'], providers: [
				{ pathId: 'path:lan-to-wan', resource: 'sysctl:net.core.netdev_max_backlog' }
			] },
			{ id: 'fastpath.third_party_sfe', status: 'endpoint-required', evaluationSemantics: 'forwarding', evaluationPaths: ['path:lan-to-wan'], providers: [
				{ pathId: 'path:lan-to-wan', resource: 'service:sfe' }
			] },
		] };
		const data = [mockStatus, { targets: [] }, {}, rec];
		data[1] = { targets: [{ stableId: 'nic:vmbus:hv_netvsc-0' }, { stableId: 'netdev:eth0' }] };
		const root = module.render(data);
		const button = root.querySelectorAll('[data-pm-auth]').find((node) => node.attrs['data-pm-auth'] === 'autopilot');
		if (!button || !button.disabled) throw new Error('Autopilot grant must start disabled with all scopes and targets off');
		const radios = root.querySelectorAll('input[name="pm-autopilot-benchmark"]');
		if (radios.length !== 1 || radios[0].attrs['data-action-id'] !== 'network.backlog' || radios[0].value !== 'sysctl:net.core.netdev_max_backlog')
			throw new Error('UI did not expose only the exact Core-allowed action/provider target pair: ' + JSON.stringify(radios.map((input) => input.attrs)));
		if (!allText(root).includes(_('Core does not allow this action/provider target for Smart Autopilot.')))
			throw new Error('unsupported provider candidate was hidden without an honest reason');
		radios[0].checked = true;
		radios[0].dispatch('change');
		if (!button.disabled) throw new Error('forwarding benchmark became grantable without active LAN-to-WAN authorization');
		const active = root.querySelectorAll('input[name="pm-autopilot-active-network-tests"]')[0];
		active.checked = true;
		active.dispatch('change');
		if (button.disabled) throw new Error('explicit active LAN-to-WAN grant did not enable the eligible benchmark grant');
		button.dispatch('click');
		await new Promise((resolve) => setImmediate(resolve));
		if (!calls.length || calls[0][0] !== 'smart_autopilot' ||
			JSON.stringify(calls[0][1]) !== JSON.stringify(['temporary_experiments', 'policy_auto_apply', 'active_network_tests']) ||
			JSON.stringify(calls[0][2]) !== JSON.stringify(['network.backlog']) ||
			JSON.stringify(calls[0][3]) !== JSON.stringify(['sysctl:net.core.netdev_max_backlog']))
			throw new Error('grant RPC did not carry the selected action, exact target and separate active-test scope');
	} finally {
		pm.authorizationGrant = originalGrant;
		if (previousWindow === undefined) delete global.window;
		else global.window = previousWindow;
	}
});

await expect('read-only Autopilot availability refreshes never enable grant controls', () => {
	const previousPermission = L.hasViewPermission;
	try {
		L.hasViewPermission = () => false;
		const module = loadModule(path.join(VIEW_DIR, 'access.js'), baseGlobals);
		const data = [mockStatus, { targets: [] }, {}, { benchmarkActions: [
			{ id: 'network.backlog', status: 'ready', evaluationSemantics: 'forwarding', evaluationPaths: ['path:lan-to-wan'], providers: [
				{ pathId: 'path:lan-to-wan', resource: 'sysctl:net.core.netdev_max_backlog' }
			] },
		] }];
		data[1] = { targets: [{ stableId: 'netdev:eth0' }] };
		const root = module.render(data);
		const button = root.querySelectorAll('[data-pm-auth]').find((node) => node.attrs['data-pm-auth'] === 'autopilot');
		const radio = root.querySelectorAll('input[name="pm-autopilot-benchmark"]')[0];
		const active = root.querySelectorAll('input[name="pm-autopilot-active-network-tests"]')[0];
		if (!button || !radio || !active || !button.disabled) throw new Error('read-only Autopilot controls were not initially locked');
		radio.checked = true;
		radio.dispatch('change');
		active.checked = true;
		active.dispatch('change');
		if (!button.disabled || !radio.disabled || !active.disabled)
			throw new Error('Autopilot availability refresh re-enabled a read-only control');
	} finally {
		L.hasViewPermission = previousPermission;
	}
});

await expect('settings leaves Save and Apply to the native LuCI footer without a duplicate button', async () => {
	const previousPermission = L.hasViewPermission;
	try {
		L.hasViewPermission = () => true;
		const module = loadModule(path.join(VIEW_DIR, 'settings.js'), baseGlobals);
		const root = module.render([ undefined, { seen: 'basic' } ]);
		if (root.querySelectorAll('button, input, select, textarea').find((node) => node.attrs.name === 'pm-save-settings'))
			throw new Error('settings still renders a duplicate save button');
		if (byClass(root, 'cbi-page-actions'))
			throw new Error('settings still renders its own action footer');
		const reset = root.querySelectorAll('button, input, select, textarea').find((node) => node.attrs['data-pm-guide-reset'] === '1');
		if (!reset) throw new Error('System components block lost the show-again entry');
		if (lastFormMap && lastFormMap.save === undefined)
			throw new Error('settings lost the native CBI map save entry point');
	} finally {
		L.hasViewPermission = previousPermission;
	}
});

await expect('no candidate or noncanonical provider target can create a grantable Autopilot row', () => {
	const module = loadModule(path.join(VIEW_DIR, 'access.js'), baseGlobals);
	const data = [mockStatus, { targets: [] }, {}, { benchmarkActions: [
		{ id: 'qdisc.replace', status: 'blocked', evaluationSemantics: 'forwarding', providers: [] },
		{ id: 'network.backlog', status: 'ready', evaluationSemantics: 'forwarding', evaluationPaths: ['path:lan-to-wan'], providers: [
			{ pathId: 'path:lan-to-wan', resource: 'sysctl:net.core.netdev_budget' }
		] },
	] }];
	const root = module.render(data);
	const button = root.querySelectorAll('[data-pm-auth]').find((node) => node.attrs['data-pm-auth'] === 'autopilot');
	if (!button || !button.disabled || root.querySelectorAll('input[name="pm-autopilot-benchmark"]').length)
		throw new Error('empty or mismatched candidate set exposed a grantable row');
});

/* ---------- optional HTML snapshot for visual evidence ---------- */
const htmlFlag = process.argv.indexOf('--html');
if (htmlFlag !== -1 && process.argv[htmlFlag + 1]) {
  const outDir = process.argv[htmlFlag + 1];
  fs.mkdirSync(outDir, { recursive: true });
  const css = fs.readFileSync(path.join(RES, 'performance-manager', 'ui.css'), 'utf8');
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const toHtml = (node) => {
    if (node == null) return '';
    if (typeof node === 'string' || typeof node === 'number') return esc(node);
    const attrs = Object.entries(node.attrs || {}).map(([k, v]) => ` ${k}="${esc(v)}"`).join('');
    const inner = (node.children || []).map(toHtml).join('');
    return node.tag === '#fragment' ? inner : `<${node.tag}${attrs}>${inner}</${node.tag}>`;
  };
  for (const name of PAGES) {
    const module = loadModule(path.join(VIEW_DIR, name + '.js'), baseGlobals);
    const body = toHtml(module.render(MOCK[name]));
    fs.writeFileSync(path.join(outDir, name + '.html'),
      `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>${name}</title>` +
      `<style>${css}</style><style>body{background:#f6f7f9;margin:0;padding:24px;font-family:system-ui,-apple-system,"PingFang SC",sans-serif}</style>` +
      `</head><body>${body}</body></html>`);
  }
  const rillDefault = toHtml(loadModule(path.join(VIEW_DIR, 'rill.js'), baseGlobals).render(DEFAULT_INSTALL_RILL));
  fs.writeFileSync(path.join(outDir, 'rill-default-install.html'),
    `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>rill-default-install</title>` +
    `<style>${css}</style><style>body{background:#f6f7f9;margin:0;padding:24px;font-family:system-ui,-apple-system,"PingFang SC",sans-serif}</style>` +
    `</head><body>${rillDefault}</body></html>`);
  console.log('html snapshots written to ' + outDir);
}

/* ---------- pomodoro: never let a missing require leak a crash ---------- */
process.exit(failures === 0 ? 0 : 1);
})();
