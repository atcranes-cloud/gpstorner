import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { run, fmt } from '../exec.mjs';

/**
 * iOS support – only Apple's own developer tooling (Xcode command line tools):
 *  - Physical devices (Xcode 15+/CoreDevice):  xcrun devicectl list devices --json-output <file>
 *      set:   xcrun devicectl device simulate location coordinate -d <id> --latitude <lat> --longitude <lng>
 *      clear: xcrun devicectl device simulate location clear -d <id>
 *    Requirements: device paired/trusted with this Mac, Developer Mode on, developer disk services available.
 *  - Simulators: xcrun simctl list devices booted -j ; xcrun simctl location <udid> set <lat>,<lng> | clear
 */
export const iosDriver = {
  name: 'ios',
  async tools() {
    if (process.platform !== 'darwin') return { xcrun: { available: false, detail: 'iOS device control requires macOS with Xcode' } };
    const x = await run('xcrun', ['--version']);
    const xc = await run('xcodebuild', ['-version']);
    const dc = await run('xcrun', ['devicectl', '--version']);
    return {
      xcrun: { available: x.code === 0, version: x.stdout.trim() || undefined, detail: x.code ? x.stderr.trim().slice(0, 200) : undefined },
      xcode: { available: xc.code === 0, version: xc.stdout.split('\n')[0]?.trim(), detail: xc.code ? 'Install Xcode from the Mac App Store and run: sudo xcode-select -s /Applications/Xcode.app' : undefined },
      devicectl: { available: dc.code === 0, version: dc.stdout.trim() || undefined, detail: dc.code ? 'devicectl not available (Xcode 15+ required)' : undefined },
    };
  },

  async list() {
    if (process.platform !== 'darwin' && !process.env.GPSTORNER_FORCE_IOS) return [];
    const out = [];
    // physical devices
    const dir = await mkdtemp(path.join(tmpdir(), 'gpst-'));
    const file = path.join(dir, 'devices.json');
    try {
      const r = await run('xcrun', ['devicectl', 'list', 'devices', '--json-output', file, '--quiet'], { timeout: 30_000 });
      if (r.code === 0) {
        const data = JSON.parse(await readFile(file, 'utf8'));
        for (const d of data?.result?.devices ?? []) {
          const props = d.deviceProperties ?? {}, hw = d.hardwareProperties ?? {}, conn = d.connectionProperties ?? {};
          if (hw.platform && !/iOS|iPadOS/i.test(hw.platform)) continue;
          const paired = conn.pairingState === 'paired';
          const devMode = props.developerModeStatus;
          const reachable = conn.tunnelState !== 'unavailable' && !!conn.transportType;
          let state = 'connected', detail;
          if (!paired) { state = 'permission-required'; detail = 'Unlock the device and tap "Trust This Computer".'; }
          else if (devMode && devMode !== 'enabled') { state = 'permission-required'; detail = 'Enable Settings → Privacy & Security → Developer Mode, then restart the device.'; }
          else if (!reachable) { state = 'disconnected'; detail = 'Device is paired but not currently reachable (connect by USB or join the same network).'; }
          out.push({
            id: String(d.identifier),
            name: props.name ?? hw.marketingName ?? 'iOS device',
            model: hw.marketingName ?? hw.productType ?? 'iPhone',
            os: hw.platform ?? 'iOS',
            osVersion: props.osVersionNumber ?? '',
            kind: 'ios-device',
            connection: conn.transportType === 'wired' ? 'usb' : conn.transportType === 'localNetwork' ? 'network' : 'unknown',
            state,
            detail,
            capabilities: { setLocation: true, clearLocation: true, gpxReplay: false },
          });
        }
      }
    } catch { /* devicectl unavailable or JSON shape changed – reported via tools() */ }
    finally { await rm(dir, { recursive: true, force: true }); }
    // booted simulators
    const s = await run('xcrun', ['simctl', 'list', 'devices', 'booted', '-j']);
    if (s.code === 0) {
      try {
        const data = JSON.parse(s.stdout);
        for (const [runtime, list] of Object.entries(data.devices ?? {})) {
          const ver = /iOS-(\d+)-(\d+)/.exec(runtime);
          for (const d of list) {
            if (d.state !== 'Booted') continue;
            out.push({ id: d.udid, name: `${d.name} (Simulator)`, model: d.name, os: 'iOS Simulator', osVersion: ver ? `${ver[1]}.${ver[2]}` : '', kind: 'ios-simulator', connection: 'local', state: 'connected', capabilities: { setLocation: true, clearLocation: true, gpxReplay: false } });
          }
        }
      } catch { /* ignore */ }
    }
    return out;
  },

  async setLocation(dev, lat, lng) {
    const r = dev.kind === 'ios-simulator'
      ? await run('xcrun', ['simctl', 'location', dev.id, 'set', `${fmt(lat)},${fmt(lng)}`])
      : await run('xcrun', ['devicectl', 'device', 'simulate', 'location', 'coordinate', '-d', dev.id, '--latitude', fmt(lat), '--longitude', fmt(lng)], { timeout: 30_000 });
    if (r.code !== 0) throw new Error(explain(r));
  },

  async clearLocation(dev) {
    const r = dev.kind === 'ios-simulator'
      ? await run('xcrun', ['simctl', 'location', dev.id, 'clear'])
      : await run('xcrun', ['devicectl', 'device', 'simulate', 'location', 'clear', '-d', dev.id], { timeout: 30_000 });
    if (r.code !== 0) throw new Error(explain(r));
  },
};

function explain(r) {
  const msg = (r.stderr || r.stdout).trim().split('\n').filter(Boolean).slice(-3).join(' ').slice(0, 400);
  if (r.missing) return 'xcrun not found – install Xcode command line tools';
  if (/developer mode/i.test(msg)) return `Developer Mode required: ${msg}`;
  if (/not paired|pairing/i.test(msg)) return `Device not paired/trusted: ${msg}`;
  if (/locked/i.test(msg)) return `Unlock the device and retry: ${msg}`;
  return msg || `Command failed (exit ${r.code})`;
}
