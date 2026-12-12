/**
 * Integration test: real GPSTorner Bridge process + web app in Chrome, with fake xcrun/adb
 * binaries (apps/bridge/test/fakebin) that record every invocation. Verifies the full chain
 * UI → engine → BridgeSink → HTTP → Bridge → devicectl/simctl/adb command line.
 */
import { spawn } from 'node:child_process';
import { chromium } from 'playwright-core';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '../..');
const LOG = path.join(mkdtempSync(path.join(tmpdir(), 'gpst-int-')), 'calls.log');
writeFileSync(LOG, '');
const env = { ...process.env, FAKE_LOG: LOG, GPSTORNER_FORCE_IOS: '1', PATH: `${path.join(root, 'apps/bridge/test/fakebin')}${path.delimiter}${process.env.PATH}` };
// BRIDGE_BIN=<native gpstorner-bridge> runs the same scenario against the Rust bridge used by the desktop app.
const bridgeArgs = ['--port', '7431', '--token', 'INTEGRATION1', '--static', path.join(root, 'apps/web-app/dist-local')];
const proc = process.env.BRIDGE_BIN ? spawn(process.env.BRIDGE_BIN, bridgeArgs, { env, stdio: 'pipe' }) : spawn(process.execPath, [path.join(root, 'apps/bridge/src/cli.mjs'), ...bridgeArgs], { env, stdio: 'pipe' });
await new Promise((r) => proc.stdout.on('data', (d) => String(d).includes('Pairing code') && r()));

const results = [];
const check = (name, ok, info = '') => { results.push({ name, ok }); console.log(`  ${ok ? '✓' : '✗'} ${name}${ok ? '' : ` – ${info}`}`); };
const calls = () => readFileSync(LOG, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l).join(' '));

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
await ctx.route(/tiles\.openfreemap\.org|tiles\.maps\.eox\.at/, (r) => r.abort());
const page = await ctx.newPage();
page.setDefaultTimeout(10000);
try {
  await page.goto('http://127.0.0.1:7431/');
  await page.waitForSelector('[data-testid=map] canvas');
  const nav = (n) => page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: n, exact: true }).click();
  await nav('Devices');
  await page.getByLabel('Pairing code').fill('INTEGRATION1');
  await page.getByRole('button', { name: 'Connect', exact: true }).click();
  await page.waitForSelector('[data-testid=device-list]');
  const listText = await page.textContent('[data-testid=device-list]');
  check('device list shows iPhone 16 Plus, simulator, emulator', /iPhone 16 Plus/.test(listText) && /Simulator/.test(listText) && /Pixel 9/.test(listText), listText.slice(0, 200));
  check('iPad without Developer Mode shown as Permission Required', /Permission Required/.test(listText));
  const card = page.locator('[data-testid=device-list] li', { hasText: "Max's iPhone" });
  await card.getByRole('button', { name: 'Send simulation' }).click();
  await nav('Teleport');
  await page.fill('[data-testid=coord-input]', '50.0875, 14.4213');
  await page.press('[data-testid=coord-input]', 'Enter');
  await page.click('[data-testid=move-here]');
  await page.waitForTimeout(1500);
  check('teleport → devicectl simulate location coordinate', calls().includes('xcrun devicectl device simulate location coordinate -d AAAA-1111 --latitude 50.0875000 --longitude 14.4213000'), calls().slice(-3).join(' | '));
  check('top bar shows device environment', (await page.textContent('[data-testid=bottom-bar]')).includes('1 device(s) via Bridge'));
  await page.click('[data-testid=reset-location]');
  await page.getByText('Location reset').waitFor();
  check('Reset Location → devicectl simulate location clear', calls().includes('xcrun devicectl device simulate location clear -d AAAA-1111'));
  await nav('Devices');
  const sim = page.locator('[data-testid=device-list] li', { hasText: 'Simulator' });
  await sim.getByRole('button', { name: 'Send simulation' }).click();
  await nav('Teleport');
  await page.fill('[data-testid=coord-input]', '40.7128, -74.006'); await page.press('[data-testid=coord-input]', 'Enter');
  await page.click('[data-testid=move-here]');
  await page.waitForTimeout(1500);
  check('teleport → simctl location set on booted simulator', calls().some((c) => c.startsWith('xcrun simctl location SIM-1 set 40.7128000,-74.0060000')), calls().slice(-3).join(' | '));
  writeFileSync(LOG, '');
  await page.click('[data-testid=emergency-stop]');
  await page.waitForTimeout(1500);
  check('emergency stop clears every active device', calls().includes('xcrun devicectl device simulate location clear -d AAAA-1111') && calls().includes('xcrun simctl location SIM-1 clear'), calls().join(' | '));
  // one-click pairing link (desktop app / CLI print http://127.0.0.1:<port>/#pair=<code>)
  const p2 = await (await browser.newContext({ viewport: { width: 1280, height: 800 } })).newPage();
  await p2.route(/tiles\.openfreemap\.org|tiles\.maps\.eox\.at/, (r) => r.abort());
  await p2.goto('http://127.0.0.1:7431/#pair=INTEGRATION1');
  await p2.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'Devices', exact: true }).click();
  await p2.waitForSelector('[data-testid=device-list]', { timeout: 10000 });
  check('#pair link connects automatically and is removed from the address bar', !p2.url().includes('pair='), p2.url());
} catch (e) { check('integration flow', false, e.message.split('\n')[0]); }
await browser.close();
// bridge shutdown must clear devices it left on a simulated location
writeFileSync(LOG, '');
await fetch('http://127.0.0.1:7431/api/devices/AAAA-1111/location', { method: 'POST', headers: { 'X-GPSTorner-Token': 'INTEGRATION1', 'Content-Type': 'application/json' }, body: JSON.stringify({ lat: 48.2, lng: 16.37 }) });
const exited = new Promise((r) => proc.once('exit', r));
proc.kill('SIGTERM');
await exited;
check('stopping the bridge clears active simulations', calls().includes('xcrun devicectl device simulate location clear -d AAAA-1111'), calls().join(' | '));
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
writeFileSync(path.join(root, process.env.BRIDGE_BIN ? 'test-results/bridge-integration-native.json' : 'test-results/bridge-integration.json'), JSON.stringify({ date: new Date().toISOString(), results }, null, 2));
process.exit(failed ? 1 : 0);
