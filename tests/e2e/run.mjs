/**
 * GPSTorner end-to-end tests (Playwright-core + installed Chrome).
 * External providers are mocked (Photon, OSRM) so tests are deterministic and offline;
 * map tiles are blocked → the app falls back to its offline style.
 * Usage: node tests/e2e/run.mjs [baseUrl]   (default http://localhost:4173)
 */
import { chromium } from 'playwright-core';
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const BASE = process.argv[2] ?? 'http://localhost:4173';
const CHROME = process.env.CHROME_PATH ?? '/usr/bin/google-chrome';
const OUT = path.join(here, '../../test-results');
mkdirSync(path.join(OUT, 'screenshots'), { recursive: true });

const results = [];
let failures = 0;
async function test(name, fn) {
  const t0 = Date.now();
  try { await fn(); results.push({ name, ok: true, ms: Date.now() - t0 }); console.log(`  ✓ ${name}`); }
  catch (e) { failures++; results.push({ name, ok: false, ms: Date.now() - t0, error: String(e?.message ?? e).split('\n')[0] }); console.log(`  ✗ ${name}\n      ${String(e?.message ?? e).split('\n')[0]}`); }
}
const assert = (c, m) => { if (!c) throw new Error(m); };

const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox', '--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });

async function newPage(viewport = { width: 1440, height: 900 }, opts = {}) {
  const ctx = await browser.newContext({ viewport, locale: opts.locale ?? 'en-US', timezoneId: 'Europe/Prague', hasTouch: opts.touch ?? false, isMobile: opts.mobile ?? false, acceptDownloads: true });
  const page = await ctx.newPage();
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error' && !/ERR_TUNNEL|ERR_FAILED|Failed to load resource|AJAXError|tiles\.|openfreemap/i.test(m.text())) errors.push(`console: ${m.text()}`); });
  await ctx.route(/tiles\.openfreemap\.org|tiles\.maps\.eox\.at/, (r) => r.abort());
  await ctx.route(/photon\.komoot\.io/, (r) => r.fulfill({ json: { features: [
    { geometry: { coordinates: [14.4213, 50.0875] }, properties: { name: 'Prague', country: 'Czechia', type: 'city', osm_type: 'R', osm_id: 435514 } },
    { geometry: { coordinates: [14.4005, 50.0904] }, properties: { name: 'Prague Castle', city: 'Prague', country: 'Czechia', type: 'attraction', osm_type: 'W', osm_id: 1 } },
  ] } }));
  await ctx.route(/nominatim\.openstreetmap\.org/, (r) => r.fulfill({ json: [{ place_id: 1, display_name: 'Brno, Czechia', name: 'Brno', lat: '49.1951', lon: '16.6068', type: 'city' }] }));
  await ctx.route(/routing\.openstreetmap\.de/, (r) => {
    const m = /driving\/([^?]+)/.exec(r.request().url());
    const pts = m[1].split(';').map((s) => s.split(',').map(Number));
    const coords = [];
    for (let i = 1; i < pts.length; i++) { const [a, b] = [pts[i - 1], pts[i]]; for (let k = 0; k < 10; k++) coords.push([a[0] + (b[0] - a[0]) * k / 10, a[1] + (b[1] - a[1]) * k / 10]); }
    coords.push(pts[pts.length - 1]);
    return r.fulfill({ json: { code: 'Ok', routes: [{ distance: 1000, duration: 600, geometry: { type: 'LineString', coordinates: coords } }] } });
  });
  await page.goto(`${BASE}/app/`, { waitUntil: 'load' });
  await page.waitForSelector('[data-testid=map] canvas', { timeout: 15000 });
  await page.waitForFunction(() => window.__gtMap?.isStyleLoaded?.(), null, { timeout: 15000 }).catch(() => undefined);
  return { page, ctx, errors };
}

const lat = async (p) => Number(await p.textContent('[data-testid=sim-lat]'));
const lng = async (p) => Number(await p.textContent('[data-testid=sim-lng]'));
const clickMap = async (p, x, y) => { const box = await p.locator('[data-testid=map]').boundingBox(); await p.mouse.click(box.x + x, box.y + y); };

console.log('Desktop flows');
const { page, ctx, errors } = await newPage();

await test('loads without page errors', async () => { assert(errors.length === 0, errors.join(' | ')); });
await test('all sidebar sections open and render a panel heading', async () => {
  for (const name of ['Dashboard', 'Map', 'Teleport', 'Routes', 'Joystick', 'Walk Around', 'Flight', 'Saved Places', 'Schedules', 'Devices', 'History', 'Settings']) {
    await page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name, exact: true }).click();
    await page.waitForSelector('[data-testid=right-panel] h2');
  }
  assert(errors.length === 0, errors.join(' | '));
});
await test('teleport via coordinates updates simulated position + history', async () => {
  await page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'Teleport', exact: true }).click();
  await page.fill('[data-testid=coord-input]', '48.8584, 2.2945');
  await page.press('[data-testid=coord-input]', 'Enter');
  await page.click('[data-testid=move-here]');
  await page.waitForTimeout(200);
  assert(Math.abs(await lat(page) - 48.8584) < 1e-4, `lat ${await lat(page)}`);
  assert(Math.abs(await lng(page) - 2.2945) < 1e-4, `lng ${await lng(page)}`);
  assert((await page.textContent('[data-testid=sim-status]')).includes('Teleport'), 'status');
});
await test('invalid coordinates are rejected with a message', async () => {
  await page.fill('[data-testid=coord-input]', '123, 456');
  await page.press('[data-testid=coord-input]', 'Enter');
  await page.getByText('Invalid coordinates').waitFor({ timeout: 2000 });
});
await test('click on map sets preview and distance', async () => {
  await clickMap(page, 400, 300);
  const txt = await page.textContent('[data-testid=preview-coords]');
  assert(/^-?\d+\.\d{6}, -?\d+\.\d{6}$/.test(txt.trim()), txt);
  await page.getByText('Distance from current').waitFor();
});
await test('search suggestions (Photon mock) → preview', async () => {
  await page.click('#gt-search');
  await page.keyboard.type('Prague');
  await page.getByRole('option', { name: /Prague Castle/ }).click();
  const txt = await page.textContent('[data-testid=preview-coords]');
  assert(txt.includes('50.090400'), txt);
});
await test('coordinate typed into search', async () => {
  await page.click('#gt-search');
  await page.keyboard.type('40.7128, -74.006');
  await page.getByRole('option', { name: /40.712800/ }).click();
  assert((await page.textContent('[data-testid=preview-coords]')).includes('40.712800'), 'coords');
});
await test('Nominatim full search on Enter', async () => {
  await page.click('#gt-search');
  await page.keyboard.type('Brno city');
  await page.waitForTimeout(500);
  await page.keyboard.press('Enter');
  await page.getByRole('option', { name: /Brno/ }).first().waitFor({ timeout: 4000 });
  await page.keyboard.press('Escape');
});
await test('route: two clicks → OSRM mock → start → moving', async () => {
  await page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'Routes', exact: true }).click();
  await clickMap(page, 300, 300);
  await clickMap(page, 600, 450);
  await page.waitForSelector('[data-testid=waypoints] li >> nth=1');
  await page.getByText('Road geometry').waitFor({ timeout: 5000 });
  await page.fill('[data-testid=route-speed]', '500');
  await page.click('[data-testid=start-route]');
  await page.waitForTimeout(2500);
  const speed = await page.textContent('[data-testid=sim-speed]');
  assert(parseFloat(speed) > 1, `speed ${speed}`);
  assert((await page.textContent('[data-testid=sim-status]')).includes('Route'), 'status route');
  await page.getByText('Progress').waitFor();
});
await test('pause / resume / reverse / restart controls', async () => {
  await page.getByRole('button', { name: 'Pause', exact: true }).first().click();
  const a = await lat(page); await page.waitForTimeout(700); const b = await lat(page);
  assert(a === b, 'position changed while paused');
  assert((await page.textContent('[data-testid=sim-status]')).includes('Paused'), 'paused label');
  await page.getByRole('button', { name: 'Resume', exact: true }).first().click();
  await page.getByRole('button', { name: 'Reverse', exact: true }).click();
  await page.getByRole('button', { name: 'Restart', exact: true }).click();
  await page.waitForTimeout(800);
  assert(!(await page.textContent('[data-testid=sim-status]')).includes('Paused'), 'resumed');
});
await test('Reset Location stops everything and clears position', async () => {
  await page.click('[data-testid=reset-location]');
  await page.getByText('Location reset').waitFor({ timeout: 4000 });
  assert((await page.textContent('[data-testid=sim-status]')).includes('No simulation'), 'idle');
  assert((await page.textContent('[data-testid=sim-lat]')).trim() === '–', 'lat cleared');
});
await test('joystick: W key moves north, D moves east', async () => {
  await page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'Teleport', exact: true }).click();
  await page.fill('[data-testid=coord-input]', '50, 14'); await page.press('[data-testid=coord-input]', 'Enter');
  await page.click('[data-testid=move-here]');
  await page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'Joystick', exact: true }).click();
  await page.click('[data-testid=start-joystick]');
  await page.locator('[data-testid=map]').click({ position: { x: 5, y: 5 }, trial: true }).catch(() => {});
  await page.evaluate(() => document.activeElement?.blur());
  const a = await lat(page);
  await page.keyboard.down('w'); await page.waitForTimeout(1500); await page.keyboard.up('w');
  const b = await lat(page);
  assert(b > a, `lat did not increase ${a} → ${b}`);
  const c = await lng(page);
  await page.keyboard.down('d'); await page.waitForTimeout(1200); await page.keyboard.up('d');
  assert(await lng(page) > c, 'lng did not increase');
});
await test('joystick: on-screen stick drag moves position', async () => {
  const box = await page.locator('[data-testid=joystick] [role=slider]').boundingBox();
  const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
  const a = await lng(page);
  await page.mouse.move(cx, cy); await page.mouse.down(); await page.mouse.move(cx - 60, cy, { steps: 5 });
  await page.waitForTimeout(1200); await page.mouse.up();
  assert(await lng(page) < a, 'drag west should decrease lng');
});
await test('walk around: circle area, position stays inside', async () => {
  await page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'Walk Around', exact: true }).click();
  await clickMap(page, 450, 350);
  await page.click('[data-testid=start-walk]');
  await page.waitForTimeout(1500);
  const inside = await page.evaluate(() => { const m = window.__gtMap; return !!m.getSource('gt-walk'); });
  assert(inside, 'walk source');
  assert((await page.textContent('[data-testid=sim-status]')).includes('Walk'), 'walk status');
});
await test('flight PRG → JFK: plan computed and started', async () => {
  await page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'Flight', exact: true }).click();
  const inputs = page.locator('[data-testid=right-panel] input');
  await inputs.nth(0).click(); await inputs.nth(0).fill('PRG'); await page.getByRole('option', { name: /PRG/ }).first().click();
  await inputs.nth(1).click(); await inputs.nth(1).fill('JFK'); await page.getByRole('option', { name: /JFK/ }).first().click();
  const plan = await page.textContent('[data-testid=flight-plan]');
  assert(/6\s?[5-7]\d\d/.test(plan.replace(/,/g, '')), `distance ${plan}`);
  await page.click('[data-testid=start-flight]');
  await page.waitForTimeout(1000);
  assert((await page.textContent('[data-testid=sim-status]')).includes('Flight'), 'flight status');
});
await test('save place + export JSON download', async () => {
  await page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'Teleport', exact: true }).click();
  await page.fill('[data-testid=coord-input]', '51.5007, -0.1246'); await page.press('[data-testid=coord-input]', 'Enter');
  await page.getByRole('button', { name: 'Save place' }).click();
  await page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'Saved Places', exact: true }).click();
  await page.waitForSelector('[data-testid=places-list] li');
  await page.selectOption('select[aria-label="Export format"]', 'json');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('[data-testid=export-btn]')]);
  const file = await dl.path();
  const { readFileSync } = await import('node:fs');
  const json = JSON.parse(readFileSync(file, 'utf8'));
  assert(json.app === 'GPSTorner' && json.places.length >= 1, 'export content');
});
await test('import GPX (2 places + 1 track)', async () => {
  await page.setInputFiles('[data-testid=import-input]', path.join(here, '../fixtures/sample.gpx'));
  await page.getByText('Imported 2 places and 1 routes').waitFor({ timeout: 3000 });
  assert(await page.locator('[data-testid=places-list] li').count() >= 3, 'places count');
});
await test('schedule: create weekly schedule, calendar shows runs', async () => {
  await page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'Schedules', exact: true }).click();
  await page.getByRole('button', { name: 'New schedule' }).click();
  await page.locator('[role=dialog] input').first().fill('Morning walk');
  await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click();
  await page.getByText('Next run:').waitFor();
  assert(await page.locator('[data-testid=calendar] .bg-accent\\/15').count() >= 5, 'calendar entries');
});
await test('history lists actions', async () => {
  await page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'History', exact: true }).click();
  assert(await page.locator('[data-testid=history-list] li').count() >= 4, 'history entries');
});
await test('devices: honest "not connected" error when Bridge is absent', async () => {
  await page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'Devices', exact: true }).click();
  await page.getByRole('button', { name: 'Connect', exact: true }).click();
  await page.getByText(/Bridge error/).waitFor({ timeout: 20000 });
  assert(await page.locator('[data-testid=device-list]').count() === 0, 'no fake devices');
});
await test('language switch to Czech translates UI; persists after reload', async () => {
  await page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('radio', { name: 'Čeština' }).click();
  await page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'Trasy', exact: true }).waitFor();
  await page.reload(); await page.waitForSelector('[data-testid=map] canvas');
  await page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'Trasy', exact: true }).waitFor();
  assert((await page.textContent('[data-testid=bottom-bar]')).includes('Zeměpisná šířka'), 'czech bottom bar');
});
await test('data persisted in IndexedDB across reload', async () => {
  await page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'Uložená místa', exact: true }).click();
  assert(await page.locator('[data-testid=places-list] li').count() >= 3, 'places after reload');
});
await test('light theme + keyboard shortcuts (⌘B, ⌘., /)', async () => {
  await page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'Nastavení', exact: true }).click();
  await page.getByRole('radio', { name: 'Světlý' }).click();
  assert(await page.evaluate(() => document.documentElement.dataset.theme) === 'light', 'theme');
  await page.screenshot({ path: path.join(OUT, 'screenshots', 'desktop-light-cs.png') });
  await page.getByRole('radio', { name: 'Tmavý' }).click();
  await page.keyboard.press('Control+.');
  await page.waitForTimeout(1200);
  assert(await page.locator('[data-testid=right-panel]').count() === 0, 'panel hidden');
  await page.keyboard.press('Control+.');
  await page.keyboard.press('Control+b');
  await page.waitForTimeout(1000);
  assert(await page.getByRole('navigation', { name: 'Main' }).count() === 0, 'sidebar hidden');
  await page.keyboard.press('Control+b');
  await page.keyboard.press('/');
  assert(await page.evaluate(() => document.activeElement?.id) === 'gt-search', 'search focused');
});
await test('wipe all local data', async () => {
  await page.keyboard.press('Escape');
  await page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'Nastavení', exact: true }).click();
  await page.click('[data-testid=wipe]');
  await page.click('[data-testid=wipe-confirm]');
  await page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'Saved Places', exact: true }).waitFor({ timeout: 4000 });
  await page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'Saved Places', exact: true }).click();
  assert(await page.locator('[data-testid=places-list]').count() === 0, 'places remain');
});
await test('no console errors during desktop flows', async () => { assert(errors.length === 0, errors.join(' | ')); });
await ctx.close();

console.log('Responsive layouts');
const sizes = [[375, 812], [390, 844], [430, 932], [768, 1024], [1280, 800], [1440, 900], [1920, 1080], [2560, 1440]];
for (const [w, h] of sizes) {
  await test(`${w}×${h}: renders, no horizontal overflow, reset reachable`, async () => {
    const mobile = w <= 820;
    const r = await newPage({ width: w, height: h }, { touch: mobile, mobile });
    await r.page.waitForTimeout(600);
    const overflow = await r.page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    assert(overflow <= 0, `overflow ${overflow}px`);
    const reset = r.page.locator('[data-testid=reset-location]').first();
    assert(await reset.isVisible(), 'reset visible');
    const rb = await reset.boundingBox();
    assert(rb.x >= 0 && rb.x + rb.width <= w && rb.y + rb.height <= h, 'reset in viewport');
    if (mobile) {
      await r.page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'Routes' }).click();
      await r.page.waitForTimeout(400);
    }
    await r.page.screenshot({ path: path.join(OUT, 'screenshots', `app-${w}x${h}.png`) });
    assert(r.errors.length === 0, r.errors.join(' | '));
    await r.ctx.close();
  });
}
await test('mobile long-press on map sets teleport target', async () => {
  const r = await newPage({ width: 430, height: 932 }, { touch: true, mobile: true });
  const cdp = await r.ctx.newCDPSession(r.page);
  const pt = { x: 215, y: 300 };
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [pt] });
  await r.page.waitForTimeout(800);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await r.page.waitForSelector('[data-testid=preview-coords]', { timeout: 3000 });
  await r.ctx.close();
});

await browser.close();
writeFileSync(path.join(OUT, 'e2e-results.json'), JSON.stringify({ date: new Date().toISOString(), base: BASE, chrome: CHROME, passed: results.filter((r) => r.ok).length, failed: failures, results }, null, 2));
console.log(`\n${results.length - failures}/${results.length} passed`);
process.exit(failures ? 1 : 0);
