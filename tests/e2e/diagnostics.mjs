/** Rust bridge: Xcode-missing banner (simulated macOS /api/info) + diagnostics report. */
import { spawn } from 'node:child_process';
import { chromium } from 'playwright-core';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '../..');
const LOG = path.join(mkdtempSync(path.join(tmpdir(), 'gpst-diag-')), 'calls.log'); writeFileSync(LOG, '');
const env = { ...process.env, GPSTORNER_HELPER_DIR: path.join(path.dirname(LOG), 'helper'), FAKE_LOG: LOG, GPSTORNER_FORCE_IOS: '1', PATH: `${path.join(root, 'apps/bridge/test/fakebin')}${path.delimiter}${process.env.PATH}` };
const bin = process.env.BRIDGE_BIN ?? path.join(root, 'apps/desktop/target/debug/gpstorner-bridge');
const proc = spawn(bin, ['--port', '7433', '--token', 'DIAGTEST1', '--static', path.join(root, 'apps/web-app/dist-local')], { env, stdio: 'pipe' });
await new Promise((r) => proc.stdout.on('data', (d) => String(d).includes('Pairing code') && r()));
const results = []; const check = (n, ok, info = '') => { results.push({ name: n, ok }); console.log(`  ${ok ? '✓' : '✗'} ${n}${ok ? '' : ` – ${info}`}`); };
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome' });
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
await page.route(/tiles\.openfreemap\.org|tiles\.maps\.eox\.at/, (r) => r.abort());
// pretend the bridge runs on a Mac without Xcode (only Command Line Tools)
await page.route('**/api/info', async (r) => { const res = await r.fetch(); const j = await res.json(); j.platform = 'macos aarch64'; j.tools = { ...j.tools, xcrun: { available: true, version: 'xcrun version 72' }, xcode: { available: false, detail: 'Install Xcode' }, devicectl: { available: false } }; await r.fulfill({ response: res, json: j }); });
try {
  await page.goto('http://127.0.0.1:7433/#pair=DIAGTEST1');
  await page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'Devices', exact: true }).click();
  await page.waitForSelector('[data-testid=xcode-missing]', { timeout: 10000 });
  check('missing Xcode shows a clear banner with App Store button', await page.getByRole('button', { name: 'Open Xcode in the App Store' }).isVisible());
  check('iPhone-without-Xcode helper is offered first', await page.locator('[data-testid=ios-helper]').isVisible());
  await page.getByRole('button', { name: 'Install iPhone helper' }).click();
  // in CI/sandbox without internet the install must fail visibly, never silently
  await page.locator('[data-testid=ios-helper] .text-danger, [data-testid=ios-helper-done]').first().waitFor({ timeout: 120000 }).catch(() => {});
  const helperTxt = await page.textContent('body');
  check('helper install reports progress or a clear result', /Cannot reach|download failed|failed|installed|Installing|Downloading/i.test(helperTxt), helperTxt.slice(0, 200));
  await page.getByRole('button', { name: 'Run diagnostics' }).click();
  await page.waitForSelector('[data-testid=diagnostics] details', { timeout: 20000 });
  const txt = await page.textContent('[data-testid=diagnostics]');
  check('diagnostics lists devicectl and adb output', /devicectl/.test(txt) && /Android \(adb\)/.test(txt) && /emulator-5554/.test(txt), txt.slice(0, 300));
  await page.screenshot({ path: path.join(root, 'test-results/diagnostics.png') });
} catch (e) { check('flow', false, e.message.split('\n')[0]); }
await browser.close(); proc.kill('SIGTERM');
const failed = results.filter((r) => !r.ok).length; console.log(`\n${results.length - failed}/${results.length} passed`); process.exit(failed ? 1 : 0);
