'use strict';
'require baseclass';

var FOOTER_VERSION = '@PKG_FULL_VERSION@';

var FOOTER_OPTIONS = {
	project: _('Performance Manager'),
	repoUrl: 'https://github.com/hello-yunshu/luci-app-performance-manager'
};

function ensureStyles() {
	if (typeof document === 'undefined' || !document.head) return;
	if (!document.querySelector('link[data-performance-manager-style]')) {
		const link = document.createElement('link');
		link.rel = 'stylesheet';
		link.dataset.performanceManagerStyle = 'true';
		link.href = ((typeof L !== 'undefined' && L.resource) ? L.resource('performance-manager/ui.css') : '/luci-static/resources/performance-manager/ui.css') + '?ui=pm-overview-rhythm-v8';
		document.head.appendChild(link);
	}

}

function footerSeparator(extraClass) {
	var className = 'ys-tool-footer-separator';
	if (extraClass)
		className += ' ' + extraClass;
	return E('span', { 'class': className }, '\u00a0·\u00a0');
}

function footerIcon(name) {
	if (typeof document === 'undefined' || !document.createElementNS)
		return null;
	var svgNS = 'http://www.w3.org/2000/svg';
	var svg = document.createElementNS(svgNS, 'svg');
	var path = document.createElementNS(svgNS, 'path');
	svg.setAttribute('class', 'ys-tool-footer-link-icon ' + name);
	svg.setAttribute('viewBox', '0 0 24 24');
	svg.setAttribute('width', '14');
	svg.setAttribute('height', '14');
	svg.setAttribute('aria-hidden', 'true');
	svg.setAttribute('focusable', 'false');
	svg.setAttribute('style', 'width:1em;height:1em;max-width:1em;max-height:1em;display:inline-block;flex:0 0 auto;vertical-align:-0.125em');
	if (name === 'github') {
		path.setAttribute('fill', 'currentColor');
		path.setAttribute('d', 'M12 2C6.48 2 2 6.58 2 12.26c0 4.53 2.87 8.37 6.84 9.73.5.09.68-.22.68-.49v-1.9c-2.78.62-3.37-1.22-3.37-1.22-.45-1.19-1.11-1.5-1.11-1.5-.91-.64.07-.63.07-.63 1 .07 1.53 1.06 1.53 1.06.9 1.57 2.35 1.12 2.92.86.09-.67.35-1.12.63-1.38-2.22-.26-4.56-1.14-4.56-5.07 0-1.12.39-2.03 1.03-2.75-.1-.26-.45-1.3.1-2.71 0 0 .84-.28 2.75 1.05A9.36 9.36 0 0 1 12 6.97c.85 0 1.71.12 2.51.34 1.91-1.33 2.75-1.05 2.75-1.05.55 1.41.2 2.45.1 2.71.64.72 1.03 1.63 1.03 2.75 0 3.94-2.34 4.8-4.57 5.06.36.32.68.94.68 1.9v2.82c0 .27.18.59.69.49A10.24 10.24 0 0 0 22 12.26C22 6.58 17.52 2 12 2z');
	} else if (name === 'x') {
		path.setAttribute('fill', 'currentColor');
		path.setAttribute('d', 'M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231 5.451-6.231zm-1.161 17.52h1.833L7.084 4.126H5.117L17.083 19.77z');
	} else {
		return null;
	}
	svg.appendChild(path);
	return svg;
}

function footerLink(href, label, icon) {
	var children = [];
	var iconNode = icon ? footerIcon(icon) : null;
	if (iconNode)
		children.push(iconNode);
	children.push(E('span', { 'class': 'ys-tool-footer-link-label' }, label));
	return E('a', {
		'class': 'ys-tool-footer-link' + (icon ? ' ' + icon : ''),
		'href': href,
		'target': '_blank',
		'rel': 'noopener noreferrer'
	}, children);
}

function footerVersion(version) {
	var value = version && version !== '-' ? version : FOOTER_VERSION;
	if (!value || value === '-' || value.charAt(0) === '@')
		return '';
	return /^v/i.test(value) ? value : 'v' + value;
}

function renderFooter(options) {
	options = options || {};
	var project = options.project || FOOTER_OPTIONS.project;
	var version = footerVersion(options.version);
	var repoUrl = options.repoUrl || FOOTER_OPTIONS.repoUrl;
	return E('div', { 'class': 'ys-tool-footer' }, [
		E('div', { 'class': 'ys-tool-footer-brand' }, [
			E('span', { 'class': 'ys-tool-footer-mark' }, '云云舒'),
			footerSeparator('ys-tool-footer-title-separator'),
			E('span', { 'class': 'ys-tool-footer-title' }, project),
			version ? footerSeparator('ys-tool-footer-version-separator') : '',
			version ? E('span', { 'class': 'ys-tool-footer-version' }, version) : ''
		]),
		E('div', { 'class': 'ys-tool-footer-links' }, [
			E('span', { 'class': 'ys-tool-footer-project-link' }, footerLink(repoUrl, _('Project'))),
			footerSeparator('ys-tool-footer-project-separator'),
			footerLink('https://github.com/hello-yunshu', 'GitHub', 'github'),
			footerSeparator(),
			footerLink('https://x.com/yunyunyshu', '@云云舒', 'x')
		])
	]);
}

function appendFooter(node, options) {
	ensureStyles();
	if (node)
		node.appendChild(renderFooter(options));
	return node;
}

function renderWithFooter(rendered, options) {
	return Promise.resolve(rendered).then(function(node) {
		return appendFooter(node, options);
	});
}

function badge(text, kind) {
	const tone = ({ success: 'success', warning: 'warning', danger: 'important', neutral: '' })[kind || 'neutral'] || '';
	return E('span', {
		'class': ('label ' + tone).trim(),
		'role': 'status',
		'aria-label': text
	}, [ text ]);
}

function page(title, description, content) {
	ensureStyles();
	const body = (Array.isArray(content) ? content : [ content ]).filter(function(node) { return node != null; });
	const header = [ E('h2', { 'name': 'content' }, [ title ]) ];
	if (description)
		header.push(E('p', { 'class': 'cbi-map-descr' }, [ description ]));
	return E('div', { 'class': 'cbi-map pm-page', 'data-pm-view': '1' }, [
		...header,
		...body,
		renderFooter(FOOTER_OPTIONS)
	]);
}

function card(title, body) {
	return E('div', { 'class': 'cbi-section' }, [ E('h3', {}, [ title ]), body ]);
}

function kv(rows) {
	return E('div', {}, rows.map(function(r) {
		const value = r[1] == null ? '—' : (typeof r[1] === 'string' || typeof r[1] === 'number' ? String(r[1]) : r[1]);
		return E('div', { 'class': 'cbi-value' }, [
			E('label', { 'class': 'cbi-value-title' }, [ r[0] ]),
			E('div', { 'class': 'cbi-value-field' }, [ value ])
		]);
	}));
}

function jsonBox(obj, label) {
	return E('details', { 'class': 'pm-disclosure' }, [
		E('summary', {}, [ label || _('Raw JSON') ]),
		E('pre', {}, [ JSON.stringify(obj, null, 2) ])
	]);
}

function grid(items) {
	return E('div', { 'class': 'pm-grid' }, items);
}

function toolbar(items) {
	return E('div', { 'class': 'ys-actions' }, items);
}

function note(text, kind) {
	const tone = ({ success: 'success', warning: 'warning', danger: 'danger', info: 'info' })[kind || 'info'] || 'info';
	return E('div', { 'class': 'alert-message ' + tone, 'role': 'status' }, [ text ]);
}

function field(label, control, help) {
	var fieldContent = [ control ];
	if (help)
		fieldContent.push(E('div', { 'class': 'cbi-value-description' }, [ help ]));

	return E('div', { 'class': 'cbi-value' }, [
		E('label', { 'class': 'cbi-value-title' }, [ label ]),
		E('div', { 'class': 'cbi-value-field' }, fieldContent)
	]);
}

function inset(title, body, kind) {
	const alertKind = ({ warning: 'warning', danger: 'danger', info: 'info', success: 'success' })[kind];
	const attrs = { 'class': alertKind ? 'alert-message ' + alertKind : 'cbi-section' };
	if (alertKind)
		attrs.role = 'status';
	return E('div', attrs, [
		title ? E(alertKind ? 'h3' : 'h4', {}, [ title ]) : null,
		body
	]);
}

function tableWrap(table) {
	return table;
}

function setBusy(button, busyLabel) {
	const original = button.textContent;
	button.disabled = true;
	button.setAttribute('aria-busy', 'true');
	button.classList.add('pm-button--busy');
	button.replaceChildren(busyLabel || _('Working...'));
	return function() {
		button.disabled = false;
		button.removeAttribute('aria-busy');
		button.classList.remove('pm-button--busy');
		button.replaceChildren(original);
	};
}

return baseclass.extend({ badge: badge, card: card, field: field, grid: grid, inset: inset, jsonBox: jsonBox, kv: kv, note: note, page: page, setBusy: setBusy, tableWrap: tableWrap, toolbar: toolbar,
	FOOTER_VERSION: FOOTER_VERSION, FOOTER_OPTIONS: FOOTER_OPTIONS, renderFooter: renderFooter, appendFooter: appendFooter, renderWithFooter: renderWithFooter });
