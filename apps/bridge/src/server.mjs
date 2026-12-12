import http from 'node:http';
import { randomInt, timingSafeEqual } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { iosDriver } from './drivers/ios.mjs';
import { androidDriver } from './drivers/android.mjs';

export const VERSION = '0.2.0';
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const makeToken = (n = 8) => Array.from({ length: n }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json', '.ico': 'image/x-icon' };

/**
 * Create the Bridge HTTP server.
 * Security model: binds to loopback only, rejects foreign Host headers (DNS rebinding),
 * requires a pairing token on every API call, CORS only for allow-listed origins,
 * device ids must match a currently detected device, numbers are validated, commands run without a shell.
 */
export function createBridge({ port = 7420, token = makeToken(), allowOrigins = [], staticDir = null, drivers = [iosDriver, androidDriver], log = console.log } = {}) {
  const origins = new Set([`http://127.0.0.1:${port}`, `http://localhost:${port}`, 'http://localhost:5173', 'http://127.0.0.1:5173', ...allowOrigins]);
  const state = new Map(); // id -> { lat, lng, at }
  let cache = { at: 0, devices: [] };
  const failures = { count: 0, windowStart: Date.now() };

  async function listDevices(force = false) {
    if (!force && Date.now() - cache.at < 2000) return cache.devices;
    const lists = await Promise.all(drivers.map(async (d) => (await d.list().catch(() => [])).map((dev) => ({ ...dev, driver: d.name }))));
    const devices = lists.flat().map((d) => ({ ...d, simulated: state.get(d.id) ?? null, lastSync: state.get(d.id)?.at ?? null }));
    cache = { at: Date.now(), devices };
    return devices;
  }
  const driverOf = (dev) => drivers.find((d) => d.name === dev.driver);

  function checkToken(req) {
    const given = String(req.headers['x-gpstorner-token'] ?? '').toUpperCase();
    const a = Buffer.from(given.padEnd(64, '\0').slice(0, 64)), b = Buffer.from(token.padEnd(64, '\0').slice(0, 64));
    return given.length === token.length && timingSafeEqual(a, b);
  }

  const json = (res, status, body, extra = {}) => { res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...extra }); res.end(JSON.stringify(body)); };

  async function readBody(req) {
    let size = 0; const chunks = [];
    for await (const c of req) { size += c.length; if (size > 16_384) throw new Error('Body too large'); chunks.push(c); }
    return chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {};
  }

  const server = http.createServer(async (req, res) => {
    try {
      const host = String(req.headers.host ?? '');
      if (!new RegExp(`^(127\\.0\\.0\\.1|localhost|\\[::1\\]):${port}$`).test(host)) { res.writeHead(421); res.end('Misdirected request'); return; }
      const origin = req.headers.origin;
      const cors = {};
      if (origin && origins.has(origin)) {
        Object.assign(cors, { 'Access-Control-Allow-Origin': origin, Vary: 'Origin', 'Access-Control-Allow-Headers': 'Content-Type, X-GPSTorner-Token', 'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS', 'Access-Control-Max-Age': '600', 'Access-Control-Allow-Private-Network': 'true' });
      } else if (origin && req.url?.startsWith('/api/')) {
        json(res, 403, { error: `Origin ${origin} not allowed. Start the Bridge with --allow-origin ${origin}` }); return;
      }
      if (req.method === 'OPTIONS') { res.writeHead(204, cors); res.end(); return; }
      const url = new URL(req.url ?? '/', `http://${host}`);

      if (url.pathname.startsWith('/api/')) {
        if (url.pathname === '/api/ping') return json(res, 200, { name: 'gpstorner-bridge', version: VERSION }, cors);
        if (Date.now() - failures.windowStart > 60_000) { failures.count = 0; failures.windowStart = Date.now(); }
        if (failures.count >= 10) return json(res, 429, { error: 'Too many invalid pairing codes – wait a minute' }, cors);
        if (!checkToken(req)) { failures.count++; return json(res, 401, { error: 'Invalid pairing code' }, cors); }

        if (url.pathname === '/api/info' && req.method === 'GET') {
          const tools = Object.assign({}, ...(await Promise.all(drivers.map((d) => d.tools().catch(() => ({}))))));
          return json(res, 200, { name: 'gpstorner-bridge', version: VERSION, platform: `${process.platform} ${process.arch}`, tools }, cors);
        }
        if (url.pathname === '/api/devices' && req.method === 'GET') return json(res, 200, { devices: await listDevices(url.searchParams.has('refresh')) }, cors);
        if (url.pathname === '/api/stop-all' && req.method === 'POST') {
          const devices = await listDevices(true);
          const results = await Promise.all([...state.keys()].map(async (id) => {
            const dev = devices.find((d) => d.id === id);
            if (!dev) return { id, ok: false, error: 'Device not connected' };
            try { await driverOf(dev).clearLocation(dev); state.delete(id); return { id, ok: true }; } catch (e) { return { id, ok: false, error: e.message }; }
          }));
          return json(res, 200, { ok: results.every((r) => r.ok), results }, cors);
        }
        const m = /^\/api\/devices\/([^/]{1,200})\/location$/.exec(url.pathname);
        if (m) {
          const id = decodeURIComponent(m[1]);
          const dev = (await listDevices()).find((d) => d.id === id) ?? (await listDevices(true)).find((d) => d.id === id);
          if (!dev) return json(res, 404, { error: 'Device not found or disconnected' }, cors);
          const drv = driverOf(dev);
          if (req.method === 'POST') {
            const body = await readBody(req);
            const lat = Number(body.lat), lng = Number(body.lng);
            if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return json(res, 400, { error: 'Invalid coordinates' }, cors);
            if (dev.state !== 'connected' && dev.state !== 'simulation-active') return json(res, 409, { error: dev.detail ?? `Device state: ${dev.state}` }, cors);
            await drv.setLocation(dev, lat, lng);
            state.set(id, { lat, lng, at: Date.now() });
            cache.at = 0;
            return json(res, 200, { ok: true, verified: false, note: 'Command accepted by platform tool. iOS/Android expose no API to read back the simulated location.' }, cors);
          }
          if (req.method === 'DELETE') {
            await drv.clearLocation(dev);
            state.delete(id);
            cache.at = 0;
            return json(res, 200, { ok: true }, cors);
          }
        }
        return json(res, 404, { error: 'Not found' }, cors);
      }

      // static web app (same origin → no mixed-content / CORS issues in Safari)
      if (!staticDir || (req.method !== 'GET' && req.method !== 'HEAD')) { res.writeHead(404); res.end('Not found'); return; }
      const rel = decodeURIComponent(url.pathname).replace(/^\/+/, '');
      let file = path.resolve(staticDir, rel || 'index.html');
      if (!file.startsWith(path.resolve(staticDir))) { res.writeHead(403); res.end(); return; }
      let st = await stat(file).catch(() => null);
      if (!st || st.isDirectory()) { file = path.join(staticDir, 'index.html'); st = await stat(file).catch(() => null); }
      if (!st) { res.writeHead(404); res.end('Web app not built. Run: pnpm build'); return; }
      res.writeHead(200, {
        'Content-Type': MIME[path.extname(file)] ?? 'application/octet-stream',
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'no-referrer',
        'Cache-Control': file.includes('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
      });
      res.end(req.method === 'HEAD' ? undefined : await readFile(file));
    } catch (e) {
      log(`[bridge] error: ${e.message}`);
      if (!res.headersSent) json(res, 500, { error: e.message });
    }
  });

  return {
    server, token,
    listen: () => new Promise((resolve, reject) => { server.once('error', reject); server.listen(port, '127.0.0.1', () => { server.off('error', reject); resolve(server.address().port); }); }),
    close: async () => {
      // never leave a device stuck on a simulated location when the bridge stops
      const devices = cache.devices;
      await Promise.all([...state.keys()].map(async (id) => { const dev = devices.find((d) => d.id === id); if (dev) await driverOf(dev).clearLocation(dev).catch(() => undefined); }));
      state.clear();
      await new Promise((r) => server.close(() => r()));
    },
  };
}
