#!/usr/bin/env node
import path from 'node:path';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createBridge, makeToken, VERSION } from './server.mjs';
import { iosDriver } from './drivers/ios.mjs';
import { androidDriver } from './drivers/android.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const opt = (name, def) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : def; };
const multi = (name) => args.flatMap((a, i) => (a === `--${name}` ? [args[i + 1]] : [])).filter(Boolean);

if (args.includes('--help') || args.includes('-h')) {
  console.log(`GPSTorner Bridge ${VERSION}

Usage: gpstorner-bridge [command] [options]

Commands:
  (none)           start the bridge
  doctor           check Xcode / Android SDK tooling and list detected devices
  devices          list detected devices as JSON

Options:
  --port <n>            port on 127.0.0.1 (default 7420)
  --token <code>        fixed pairing code (default: random each start)
  --allow-origin <url>  allow a hosted GPSTorner (e.g. https://your-site.netlify.app); repeatable
  --static <dir>        serve the GPSTorner web app from this folder (default: bundled build)
`);
  process.exit(0);
}

const cmd = args[0] && !args[0].startsWith('--') ? args[0] : 'start';
if (cmd === 'doctor' || cmd === 'devices') {
  const drivers = [iosDriver, androidDriver];
  if (cmd === 'doctor') {
    console.log(`GPSTorner Bridge ${VERSION} on ${process.platform} ${process.arch}, Node ${process.version}\n`);
    for (const d of drivers) for (const [k, v] of Object.entries(await d.tools())) console.log(`${v.available ? '✓' : '✗'} ${k.padEnd(10)} ${v.version ?? v.detail ?? ''}`);
    console.log('');
  }
  const devices = (await Promise.all(drivers.map((d) => d.list().catch(() => [])))).flat();
  if (cmd === 'devices') console.log(JSON.stringify(devices, null, 2));
  else if (!devices.length) console.log('No devices detected.');
  else for (const d of devices) console.log(`• ${d.name} – ${d.os} ${d.osVersion} – ${d.kind} – ${d.state}${d.detail ? ` (${d.detail})` : ''}`);
  process.exit(0);
}

const port = Number(opt('port', 7420));
const token = (opt('token') ?? makeToken()).toUpperCase();
if (!/^[A-Z0-9]{6,32}$/.test(token)) { console.error('Token must be 6–32 letters/digits'); process.exit(1); }
const defaultStatic = [path.join(here, '../public'), path.join(here, '../../web-app/dist-local')].find((p) => existsSync(path.join(p, 'index.html')));
const staticDir = opt('static', defaultStatic) ?? null;
const bridge = createBridge({ port, token, allowOrigins: multi('allow-origin'), staticDir });
await bridge.listen().catch((e) => { console.error(e.code === 'EADDRINUSE' ? `Port ${port} is already in use – GPSTorner is probably already running. Close the other window first.` : e.message); process.exit(1); });
console.log(`
  GPSTorner Bridge ${VERSION}
  ─────────────────────────────────────────────
  App:           ${staticDir ? `http://127.0.0.1:${port}/#pair=${token}` : '(web app not bundled – use the hosted app)'}
  Pairing code:  ${token}
  Listening on:  127.0.0.1:${port} (this computer only)
  Allowed sites: ${['localhost', ...multi('allow-origin')].join(', ')}

  Open the App link above (pairs automatically), or: Devices → enter the pairing code → Connect.
  Press Ctrl+C to stop. Active device simulations are cleared on exit.
`);
if (args.includes('--open') && staticDir) {
  // open the app in the default browser (no shell; fixed command per OS)
  const { execFile } = await import('node:child_process');
  const url = `http://127.0.0.1:${port}/#pair=${token}`;
  const [cmd, cargs] = process.platform === 'darwin' ? ['open', [url]] : process.platform === 'win32' ? ['rundll32', ['url.dll,FileProtocolHandler', url]] : ['xdg-open', [url]];
  execFile(cmd, cargs, () => {});
}
let stopping = false;
const stop = async () => { if (stopping) return; stopping = true; console.log('\nClearing simulated locations…'); await bridge.close(); process.exit(0); };
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
