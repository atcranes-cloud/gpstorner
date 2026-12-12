import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const LOG = path.join(mkdtempSync(path.join(tmpdir(), 'gpst-test-')), 'calls.log');
writeFileSync(LOG, '');
process.env.FAKE_LOG = LOG;
process.env.PATH = `${path.join(here, 'fakebin')}${path.delimiter}${process.env.PATH}`;
process.env.GPSTORNER_FORCE_IOS = '1';
const { createBridge } = await import('../src/server.mjs');

let bridge, base;
const TOKEN = 'TESTTOKEN';
const H = { 'X-GPSTorner-Token': TOKEN, 'Content-Type': 'application/json' };
const calls = () => readFileSync(LOG, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));

// BRIDGE_BIN=<path to the Rust gpstorner-bridge binary> runs the same suite against the native bridge.
before(async () => {
  const net = await import('node:net');
  const port = await new Promise((r) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); }); });
  base = `http://127.0.0.1:${port}`;
  if (process.env.BRIDGE_BIN) {
    const { spawn } = await import('node:child_process');
    const proc = spawn(process.env.BRIDGE_BIN, ['--port', String(port), '--token', TOKEN], { stdio: 'pipe', env: process.env });
    await new Promise((r, j) => { proc.stdout.on('data', (d) => String(d).includes('Pairing code') && r()); proc.on('exit', (c) => j(new Error(`bridge exited ${c}`))); });
    bridge = { close: () => new Promise((r) => { proc.once('exit', r); proc.kill('SIGINT'); }) };
    return;
  }
  bridge = createBridge({ port, token: TOKEN, log: () => {} });
  await bridge.listen();
});
after(async () => { await bridge.close(); });

test('ping needs no token, everything else does', async () => {
  assert.equal((await fetch(`${base}/api/ping`)).status, 200);
  assert.equal((await fetch(`${base}/api/devices`)).status, 401);
  assert.equal((await fetch(`${base}/api/devices`, { headers: { 'X-GPSTorner-Token': 'WRONG' } })).status, 401);
});

test('lists iOS devices, simulators and Android devices with honest states', async () => {
  const { devices } = await (await fetch(`${base}/api/devices`, { headers: H })).json();
  const by = Object.fromEntries(devices.map((d) => [d.id, d]));
  assert.equal(by['AAAA-1111'].state, 'connected');
  assert.equal(by['AAAA-1111'].model, 'iPhone 16 Plus');
  assert.equal(by['AAAA-1111'].connection, 'usb');
  assert.equal(by['BBBB-2222'].state, 'permission-required');
  assert.match(by['BBBB-2222'].detail, /Developer Mode/);
  assert.equal(by['SIM-1'].kind, 'ios-simulator');
  assert.equal(by['emulator-5554'].kind, 'android-emulator');
  assert.equal(by['R58N123ABC'].state, 'connected');
  assert.equal(by['ZX1UNAUTH'].state, 'permission-required');
});

test('set + clear location on a physical iPhone uses devicectl with exact arguments', async () => {
  writeFileSync(LOG, '');
  let r = await fetch(`${base}/api/devices/AAAA-1111/location`, { method: 'POST', headers: H, body: JSON.stringify({ lat: 50.0875, lng: 14.4213 }) });
  assert.equal(r.status, 200);
  r = await fetch(`${base}/api/devices/AAAA-1111/location`, { method: 'DELETE', headers: H });
  assert.equal(r.status, 200);
  const c = calls().filter((x) => x.includes('simulate'));
  assert.deepEqual(c[0], ['xcrun', 'devicectl', 'device', 'simulate', 'location', 'coordinate', '-d', 'AAAA-1111', '--latitude', '50.0875000', '--longitude', '14.4213000']);
  assert.deepEqual(c[1], ['xcrun', 'devicectl', 'device', 'simulate', 'location', 'clear', '-d', 'AAAA-1111']);
});

test('simulator uses simctl; emulator uses adb emu geo fix (lng first); phone uses broadcast', async () => {
  writeFileSync(LOG, '');
  for (const id of ['SIM-1', 'emulator-5554', 'R58N123ABC']) {
    const r = await fetch(`${base}/api/devices/${id}/location`, { method: 'POST', headers: H, body: JSON.stringify({ lat: 1.5, lng: 2.5 }) });
    assert.equal(r.status, 200, id);
  }
  const c = calls();
  assert.ok(c.some((x) => x.join(' ') === 'xcrun simctl location SIM-1 set 1.5000000,2.5000000'));
  assert.ok(c.some((x) => x.join(' ') === 'adb -s emulator-5554 emu geo fix 2.5000000 1.5000000'));
  assert.ok(c.some((x) => x.join(' ').includes('am broadcast -n cz.gpstorner.android/.bridge.BridgeCommandReceiver -a cz.gpstorner.android.SET_LOCATION --es lat 1.5000000 --es lng 2.5000000')));
});

test('rejects invalid coordinates, unknown devices and devices needing permission', async () => {
  assert.equal((await fetch(`${base}/api/devices/AAAA-1111/location`, { method: 'POST', headers: H, body: JSON.stringify({ lat: 91, lng: 0 }) })).status, 400);
  assert.equal((await fetch(`${base}/api/devices/AAAA-1111/location`, { method: 'POST', headers: H, body: JSON.stringify({ lat: '1; rm -rf /', lng: 0 }) })).status, 400);
  assert.equal((await fetch(`${base}/api/devices/NOPE/location`, { method: 'POST', headers: H, body: JSON.stringify({ lat: 1, lng: 1 }) })).status, 404);
  const r = await fetch(`${base}/api/devices/BBBB-2222/location`, { method: 'POST', headers: H, body: JSON.stringify({ lat: 1, lng: 1 }) });
  assert.equal(r.status, 409);
  assert.match((await r.json()).error, /Developer Mode/);
});

test('device errors are reported, not hidden', async () => {
  process.env.FAKE_FAIL = '1'; writeFileSync(LOG + '.fail', ''); // env for in-process, file for spawned binary
  const r = await fetch(`${base}/api/devices/AAAA-1111/location`, { method: 'POST', headers: H, body: JSON.stringify({ lat: 1, lng: 1 }) });
  delete process.env.FAKE_FAIL; (await import('node:fs')).rmSync(LOG + '.fail');
  assert.equal(r.status, 500);
  assert.match((await r.json()).error, /locked/);
});

test('CORS: foreign origins refused, allowed origin gets PNA headers; DNS-rebinding Host refused', async () => {
  const bad = await fetch(`${base}/api/info`, { headers: { ...H, Origin: 'https://evil.example' } });
  assert.equal(bad.status, 403);
  const pre = await fetch(`${base}/api/info`, { method: 'OPTIONS', headers: { Origin: 'http://localhost:5173', 'Access-Control-Request-Private-Network': 'true' } });
  assert.equal(pre.status, 204);
  assert.equal(pre.headers.get('access-control-allow-private-network'), 'true');
  const http = await import('node:http');
  const status = await new Promise((resolve) => {
    const u = new URL(base);
    http.get({ host: u.hostname, port: u.port, path: '/api/ping', headers: { Host: 'evil.example:80' } }, (res) => resolve(res.statusCode));
  });
  assert.equal(status, 421);
});

test('brute force lockout after 10 bad codes', async () => {
  for (let i = 0; i < 10; i++) await fetch(`${base}/api/info`, { headers: { 'X-GPSTorner-Token': 'BAD' + i } });
  assert.equal((await fetch(`${base}/api/info`, { headers: H })).status, 429);
});
