'use strict';
// Runtime component package controls are owned by Settings, not Rill decisions.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');

const root = path.join(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'package/luci-app-performance-manager/htdocs/luci-static/resources/performance-manager/components.js'), 'utf8');
const labelsSource = fs.readFileSync(path.join(root, 'package/luci-app-performance-manager/htdocs/luci-static/resources/performance-manager/labels.js'), 'utf8');
if (!String.prototype.format) String.prototype.format = function() {
  const args = [...arguments];
  return this.replace(/%[sd]/g, () => String(args.shift()));
};
const labels = new Function('baseclass', '_', labelsSource)({ extend: x => x }, x => x);
function E(tag, attrs, children) {
  const node = { tag, attrs: attrs || {}, children: [], listeners: {}, disabled: !!(attrs && attrs.disabled),
    addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); },
    appendChild(child) { this.children.push(child); return child; }, replaceChildren(...items) { this.children = items.flat(); },
    setAttribute() {}, removeAttribute() {}, classList: { add() {}, remove() {} },
    get text() { return this.children.map(c => typeof c === 'string' ? c : (c && c.text || '')).join(' '); } };
  for (const child of (Array.isArray(children) ? children : children == null ? [] : [children])) node.appendChild(child);
  return node;
}
function findButton(node, label) {
  if (!node || typeof node !== 'object') return null;
  if (node.tag === 'button' && node.text.includes(label)) return node;
  for (const child of node.children || []) { const found = findButton(child, label); if (found) return found; }
  return null;
}
function visible(node) { return node && typeof node === 'object' ? [node.text || '', ...(node.children || []).map(visible)].join(' ') : String(node || ''); }
const tick = () => new Promise(resolve => setImmediate(resolve));
function load(overrides = {}) {
  const calls = [];
  const notices = [];
  const manager = { ok: true, supported: true, installed: true, channel: 'stable', compatible: true,
    version: '1.5.6-r9', updateAvailable: false, runtimeUpdateAvailable: false,
    pmUpdateAvailable: false, busy: false, ...overrides.manager };
  const pm = {
    runtimeManagerStatus: () => Promise.resolve(manager),
    rill: () => Promise.resolve({ compatibility: 'compatible', rillVersion: '1.5.6' }),
    runtimeManagerInstall: name => { calls.push(['install', name]); return (overrides.install || (() => Promise.resolve({ ok: true })))(); },
    runtimeManagerRepair: name => { calls.push(['repair', name]); return (overrides.repair || (() => Promise.resolve({ ok: true })))(); },
    runtimeManagerRefresh: () => { calls.push(['refresh']); return (overrides.refresh || (() => Promise.resolve({ ok: true })))(); },
    runtimeManagerUpdate: name => { calls.push(['update', name]); return (overrides.update || (() => Promise.resolve({ ok: true })))(); },
  };
  const pu = {
    badge: (text, kind) => E('span', { 'class': 'label', 'role': 'status', 'aria-label': text }, text),
    note: text => E('div', {}, text), field: (label, control, help) => E('div', {}, [label, control, help]),
    kv: rows => E('div', {}, rows.map(row => E('div', {}, row))), card: (title, body) => E('section', {}, [title, body]),
    setBusy: (button, label) => { button.busy = true; button.busyLabel = label; return () => { button.busy = false; }; },
  };
  const ui = { addNotification: (level, node, type) => notices.push({ text: node && node.text || String(node), type }) };
  const body = source.replace(/^return \{/m, 'const moduleObject = {') + '\nreturn moduleObject;';
  const baseclass = { extend: definition => definition };
  const module = new Function('ui', 'pm', 'pu', 'labels', 'E', '_', 'L', 'window', 'baseclass', body)(ui, pm, pu, labels, E, x => x, { env: { rpctimeout: 20 } }, { setTimeout }, baseclass);
  return { module, calls, notices, manager };
}
(async () => {
  const env = load({ manager: { pmUpdateAvailable: false, clientUpdateAvailable: true } });
  let page = env.module.render({ manager: env.manager, rill: { compatibility: 'compatible' } });
  assert(!visible(page).includes('Update Performance Manager'), 'CFI-only update must not show PM update action');

  const pmUpdate = load({ manager: { pmUpdateAvailable: true, clientUpdateAvailable: false } });
  page = pmUpdate.module.render({ manager: pmUpdate.manager, rill: { compatibility: 'compatible' } });
  assert(findButton(page, 'Update Performance Manager'), 'PM-specific update must be visible');

  const preview = load({ manager: { channel: 'legacy-preview', package: 'rill-runtime-preview', runtimeUpdateAvailable: true, repairAvailable: true } });
  page = preview.module.render({ manager: preview.manager, rill: { compatibility: 'compatible' } });
  assert(visible(page).includes('rill-runtime-preview'), 'Preview owner must be identified');
  assert(visible(page).includes('left untouched'), 'Preview migration safety warning must be visible');
  assert(!findButton(page, 'Update Rill Runtime') && !findButton(page, 'Repair Rill Runtime'), 'Preview package must not be replaced');

  const install = load({ manager: { installed: false, channel: 'stable', compatible: false } });
  page = install.module.render({ manager: install.manager, rill: { compatibility: 'not-provisioned' } });
  const installButton = findButton(page, 'Install Rill Runtime');
  assert(installButton, 'missing Runtime must offer its supported install action');
  installButton.listeners.click[0]({});
  await tick(); await tick();
  assert.deepEqual(install.calls[0], ['install', 'rill-runtime']);

  const handshake = load({ manager: { installed: true, compatible: false, version: 'Generic package description', runtimeUpdateAvailable: true } });
  page = handshake.module.render({ manager: handshake.manager, rill: { compatibility: 'compatible', rillVersion: '1.5.6' } });
  assert(findButton(page, 'Update Rill Runtime'), 'successful Runtime handshake must override metadata parser mismatch');
  assert(!visible(page).includes('Generic package description'), 'unparsed manager description must not render as version');
  assert(visible(page).includes('1.5.6'), 'Runtime handshake version must be used as fallback');

  console.log('PASS component package controls preserve package-specific ownership and move out of Rill decisions');
})().catch(error => { console.error(error); process.exitCode = 1; });
