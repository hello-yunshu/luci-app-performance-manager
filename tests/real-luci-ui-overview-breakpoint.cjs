'use strict';
/* Focused visual matrix for the Overview summary-card breakpoint. */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { chromium } = require('playwright');

const base = process.env.PM_UI_BASE || 'http://127.0.0.1:18080';
const container = process.env.PM_UI_CONTAINER || 'pm-ui-gate';
const password = process.env.PM_UI_PASSWORD || 'pm-gate';
const output = process.env.PM_BREAKPOINT_OUT || path.join(process.cwd(), 'overview-breakpoint-evidence');
const language = process.env.PM_UI_LANG || 'en';
if (!['en', 'zh_cn'].includes(language)) throw new Error('Unsupported PM_UI_LANG: ' + language);

const themes = [
	{ id: 'bootstrap-default-light', media: 'bootstrap', theme: 'bootstrap', colorScheme: 'light', dark: 'false' },
	{ id: 'bootstrap-default-dark', media: 'bootstrap', theme: 'bootstrap', colorScheme: 'dark', dark: 'true' },
	{ id: 'bootstrap-light', media: 'bootstrap', theme: 'bootstrap-light', colorScheme: 'light', dark: 'false' },
	{ id: 'bootstrap-dark', media: 'bootstrap', theme: 'bootstrap-dark', colorScheme: 'dark', dark: 'true' },
	{ id: 'aurora-light', media: 'aurora', theme: 'aurora', colorScheme: 'light', dark: 'false', aurora: 'light' },
	{ id: 'aurora-dark', media: 'aurora', theme: 'aurora', colorScheme: 'dark', dark: 'true', aurora: 'dark' }
];
const themeSet = process.env.LUCI_UI_THEME_SET || 'all';
if (!['all', 'bootstrap-only'].includes(themeSet)) throw new Error('Unsupported LUCI_UI_THEME_SET: ' + themeSet);
const smoke = process.env.PM_UI_SMOKE_ONLY === '1';
const themeCandidates = themeSet === 'bootstrap-only' ? themes.filter(theme => !theme.id.startsWith('aurora-')) : themes;
if (themeCandidates.length !== (themeSet === 'all' ? 6 : 4)) throw new Error('Unexpected theme count for LUCI_UI_THEME_SET=' + themeSet);
const smokeThemeId = themeSet === 'bootstrap-only' ? 'bootstrap-default-light' : 'aurora-light';
const selectedThemes = smoke ? themeCandidates.filter(theme => theme.id === smokeThemeId) : themeCandidates;
const widths = smoke ? [432, 1024] : [431, 432, 433, 1023, 1024, 1025];
const expectedRows = selectedThemes.length * widths.length;
if (!smoke && expectedRows !== (themeSet === 'all' ? 36 : 24))
	throw new Error('Unexpected Overview breakpoint matrix row count for LUCI_UI_THEME_SET=' + themeSet + ': ' + expectedRows);
const report = { schemaVersion: 1, sha: process.env.GITHUB_SHA || 'unknown', language, mode: smoke ? 'pr-smoke' : 'full-matrix',
	themeSet, themes: selectedThemes.map(theme => theme.id),
	playwrightVersion: JSON.parse(fs.readFileSync(path.join(path.dirname(require.resolve('playwright')), 'package.json'), 'utf8')).version,
	method: smoke
		? `PR smoke: Overview 27rem/64rem breakpoint widths 432/1024px, one theme from ${themeSet}.`
		: `Real LuCI Overview screenshots at 431/432/433px and 1023/1024/1025px, adjacent to the 27rem and 64rem summary-card grid breakpoints; selected theme set: ${themeSet}.`,
	widths, rowsPerTheme: widths.length, expectedRows, rows: [], errors: [] };
fs.mkdirSync(output, { recursive: true });

function shell(command) {
	return execFileSync('docker', ['exec', container, 'sh', '-c', command], { encoding: 'utf8' }).trim();
}

const profile = JSON.parse(shell("ubus call performance-manager status '{}'" )).profile || {};
const expectedMissingPackages = profile.missingRecommendedPackages || [];
const expectedMissingCommands = profile.missingCommands || [];
const dependencySectionExpected = (profile.recommendedPackages || []).length > 0 || (profile.expectedCommands || []).length > 0;
const recommendedToolsStateExpected = !profile.healthy &&
	!(profile.missingRequiredPackages || []).length && !(profile.missingConditionalPackages || []).length &&
	!(profile.missingCapabilities || []).length && profile.targetMatched !== false &&
	(expectedMissingPackages.length > 0 || expectedMissingCommands.length > 0);
const recommendedToolsStateLabel = language === 'zh_cn' ? '推荐工具未安装' : 'Recommended tools missing';

async function login(page) {
	// Target the PM route directly so the stock Status Overview page is not
	// rendered as an intermediate route after login. That page can emit its own
	// optional service/RPC warnings, which are unrelated to this PM visual gate.
	await page.goto(base + '/cgi-bin/luci/admin/services/performance-manager/overview', { waitUntil: 'domcontentloaded' });
	const username = page.locator('input[name="luci_username"]');
	try {
		await username.waitFor({ state: 'visible', timeout: 15000 });
	} catch (error) {
		if (await page.locator('input[name="luci_password"]').count()) throw error;
	}
	if (await username.isVisible().catch(() => false)) {
		await username.fill('root');
		await page.locator('input[name="luci_password"]').fill(password);
		const submit = page.locator('button[type="submit"], input[type="submit"]').first();
		if (await submit.count() && await submit.isVisible()) await submit.click();
		else await page.locator('input[name="luci_password"]').press('Enter');
	}
	await page.waitForTimeout(800);
	if (await page.locator('input[name="luci_password"]').count()) throw new Error('LuCI login failed');
}

(async () => {
	const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_EXECUTABLE || undefined });
	report.browserVersion = browser.version();
	try {
		for (const theme of selectedThemes) {
			shell(`uci set luci.main.mediaurlbase='/luci-static/${theme.media}'; uci set luci.main.theme='${theme.theme}'; uci commit luci; rm -rf /tmp/luci-indexcache* /tmp/luci-modulecache*; /etc/init.d/uhttpd restart >/dev/null 2>&1`);
			await new Promise(resolve => setTimeout(resolve, 800));
			const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, colorScheme: theme.colorScheme });
			if (theme.aurora) await context.addInitScript(mode => localStorage.setItem('aurora.theme', mode), theme.aurora);
			const page = await context.newPage();
			const browserErrors = [];
			page.on('console', message => { if (message.type() === 'error') browserErrors.push(message.text()); });
			page.on('pageerror', error => browserErrors.push('PAGE_ERROR ' + error.message));
			try {
				await login(page);
				browserErrors.length = 0;
				for (const width of widths) {
					const screenshot = `${theme.id}-${width}-overview-breakpoint.png`;
					const failures = [];
					await page.setViewportSize({ width, height: 900 });
					await page.goto(base + '/cgi-bin/luci/admin/services/performance-manager/overview', { waitUntil: 'domcontentloaded', timeout: 30000 });
					await page.waitForFunction(() => {
						const main = document.querySelector('#maincontent');
						return main && main.querySelector('.pm-overview-stats > .pm-overview-stat-card');
					}, null, { timeout: 20000 });
					await page.waitForTimeout(350);
					const metrics = await page.evaluate(({ media, expectedColumns, dark, expectedMissingPackages, expectedMissingCommands, dependencySectionExpected, recommendedToolsStateExpected, recommendedToolsStateLabel }) => {
						const root = document.documentElement;
						const grid = document.querySelector('#maincontent .pm-overview-stats');
						const cards = grid ? Array.from(grid.querySelectorAll(':scope > .pm-overview-stat-card')) : [];
						const dependencies = document.querySelector('#maincontent .pm-overview-dependency-status');
						const dependencyText = dependencies ? dependencies.textContent : '';
						const profileCardText = cards[0] ? cards[0].textContent : '';
						const columns = grid ? getComputedStyle(grid).gridTemplateColumns.trim().split(/\s+/).length : 0;
						const labels = cards.flatMap(card => Array.from(card.querySelectorAll('.pm-overview-stat-label, .pm-overview-stat-value')).map(el => ({
							text: el.textContent.trim(), width: Math.round(el.getBoundingClientRect().width), scrollWidth: el.scrollWidth,
							overflowWrap: getComputedStyle(el).overflowWrap, wordBreak: getComputedStyle(el).wordBreak
						})));
						const resources = Array.from(document.querySelectorAll('link[href],script[src]')).map(el => el.href || el.src);
						return { columns, expectedColumns, cardCount: cards.length, labels,
							dependencySectionExpected, dependencySectionPresent: !!dependencies,
							missingPackagesVisible: expectedMissingPackages.every(name => dependencyText.includes(name)),
							missingCommandsVisible: expectedMissingCommands.every(name => dependencyText.includes(name)),
						recommendedToolsStateExpected, recommendedToolsStateVisible: !recommendedToolsStateExpected || profileCardText.includes(recommendedToolsStateLabel),
						dependencyOverflow: dependencies ? Array.from(dependencies.querySelectorAll('.cbi-value-field, code')).some(el => el.scrollWidth > el.clientWidth + 1) : false,
							horizontalOverflow: root.scrollWidth > innerWidth + 1, scrollWidth: root.scrollWidth,
							darkMode: root.getAttribute('data-darkmode'), expectedDarkMode: dark,
							themeLoaded: resources.some(src => src.includes('/luci-static/' + media + '/')),
							pluginCssLoaded: resources.some(src => src.includes('performance-manager/ui.css')) };
					}, { media: theme.media, expectedColumns: width < 432 ? 1 : width < 1024 ? 2 : 4, dark: theme.dark,
						expectedMissingPackages, expectedMissingCommands, dependencySectionExpected, recommendedToolsStateExpected, recommendedToolsStateLabel });
					if (metrics.columns !== metrics.expectedColumns) failures.push('unexpected-grid-column-count');
					if (metrics.cardCount !== 4) failures.push('expected-four-summary-cards');
					if (metrics.dependencySectionPresent !== metrics.dependencySectionExpected) failures.push('dependency-status-visibility-mismatch');
					if (!metrics.missingPackagesVisible || !metrics.missingCommandsVisible) failures.push('missing-dependency-details-not-visible');
					if (!metrics.recommendedToolsStateVisible) failures.push('recommended-tools-state-label-mismatch');
					if (metrics.dependencyOverflow) failures.push('dependency-content-overflow');
					if (metrics.horizontalOverflow) failures.push('horizontal-overflow');
					if (metrics.darkMode !== metrics.expectedDarkMode) failures.push('theme-mode-mismatch');
					if (!metrics.themeLoaded || !metrics.pluginCssLoaded) failures.push('theme-or-plugin-css-not-loaded');
				if (metrics.labels.some(label => label.scrollWidth > label.width + 1 || label.overflowWrap !== 'normal' || label.wordBreak !== 'normal')) failures.push('summary-label-overflow-or-forced-word-break');
					await page.screenshot({ path: path.join(output, screenshot), fullPage: true, animations: 'disabled' });
					const row = { theme: theme.id, language, width, height: 900, screenshot, result: failures.length ? 'FAIL' : 'PASS', failures, metrics, browserErrors: browserErrors.splice(0, 8) };
					if (row.browserErrors.length) { row.result = 'FAIL'; row.failures.push('browser-errors'); }
					report.rows.push(row);
					if (failures.length) report.errors.push({ theme: theme.id, width, failures: row.failures });
					fs.writeFileSync(path.join(output, 'report.json'), JSON.stringify(report, null, 2) + '\n');
					console.log(`${row.result} ${theme.id} ${width}px columns=${metrics.columns}${row.failures.length ? ' -- ' + row.failures.join(', ') : ''}`);
				}
			} finally { await context.close(); }
		}
	} finally { await browser.close(); }
	console.log('OVERVIEW_BREAKPOINT_MATRIX ' + JSON.stringify({ total: report.rows.length, expected: expectedRows, pass: report.rows.filter(row => row.result === 'PASS').length, fail: report.errors.length }));
	if (report.rows.length !== expectedRows || report.errors.length) process.exitCode = 1;
})().catch(error => {
	report.errors.push({ fatal: error.stack || error.message });
	fs.writeFileSync(path.join(output, 'report.json'), JSON.stringify(report, null, 2) + '\n');
	console.error(error);
	process.exitCode = 1;
});
