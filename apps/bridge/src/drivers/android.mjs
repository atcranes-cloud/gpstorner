import { run, fmt } from '../exec.mjs';

export const ANDROID_PKG = 'cz.gpstorner.android';
const RECEIVER = `${ANDROID_PKG}/.bridge.BridgeCommandReceiver`;

/**
 * Android support via the official Android SDK platform tools (adb):
 *  - Emulators: `adb -s emulator-NNNN emu geo fix <lng> <lat>` (console command, longitude first)
 *  - Physical devices: the GPSTorner Android app must be installed and selected in
 *    Developer options → "Select mock location app". The Bridge sends explicit broadcasts that the
 *    app's mock provider applies via LocationManager test providers.
 */
export const androidDriver = {
  name: 'android',
  async tools() {
    const r = await run(process.env.ADB ?? 'adb', ['version']);
    return { adb: { available: r.code === 0, version: r.stdout.split('\n')[0]?.trim() || undefined, detail: r.code ? 'Install Android SDK Platform-Tools and add adb to PATH' : undefined } };
  },
  async list() {
    const adb = process.env.ADB ?? 'adb';
    const r = await run(adb, ['devices', '-l']);
    if (r.code !== 0) return [];
    const out = [];
    for (const line of r.stdout.split('\n').slice(1)) {
      const m = /^(\S+)\s+(device|unauthorized|offline)\b(.*)$/.exec(line.trim());
      if (!m) continue;
      const [, serial, status, rest] = m;
      if (!/^[\w.:\-]+$/.test(serial)) continue;
      const emulator = serial.startsWith('emulator-');
      const model = /model:(\S+)/.exec(rest)?.[1]?.replace(/_/g, ' ') ?? 'Android device';
      const base = { id: serial, name: model, model, os: 'Android', osVersion: '', kind: emulator ? 'android-emulator' : 'android-device', connection: emulator ? 'local' : /:\d+$/.test(serial) ? 'network' : 'usb', capabilities: { setLocation: true, clearLocation: true, gpxReplay: false } };
      if (status === 'unauthorized') { out.push({ ...base, state: 'permission-required', detail: 'Accept the "Allow USB debugging" prompt on the device.' }); continue; }
      if (status === 'offline') { out.push({ ...base, state: 'disconnected', detail: 'Device offline – reconnect the cable.' }); continue; }
      const ver = await run(adb, ['-s', serial, 'shell', 'getprop', 'ro.build.version.release']);
      base.osVersion = ver.stdout.trim();
      if (emulator) { out.push({ ...base, state: 'connected' }); continue; }
      const pkg = await run(adb, ['-s', serial, 'shell', 'pm', 'path', ANDROID_PKG]);
      if (!pkg.stdout.includes('package:')) { out.push({ ...base, state: 'unsupported', detail: 'Install the GPSTorner Android app (GPSTorner-Android.apk) to control this device.', capabilities: { setLocation: false, clearLocation: false, gpxReplay: false } }); continue; }
      const op = await run(adb, ['-s', serial, 'shell', 'appops', 'get', ANDROID_PKG, 'android:mock_location']);
      if (!/allow/i.test(op.stdout)) { out.push({ ...base, state: 'permission-required', detail: 'Developer options → Select mock location app → GPSTorner.' }); continue; }
      out.push({ ...base, state: 'connected' });
    }
    return out;
  },
  async setLocation(dev, lat, lng) {
    const adb = process.env.ADB ?? 'adb';
    const r = dev.kind === 'android-emulator'
      ? await run(adb, ['-s', dev.id, 'emu', 'geo', 'fix', fmt(lng), fmt(lat)])
      : await run(adb, ['-s', dev.id, 'shell', 'am', 'broadcast', '-n', RECEIVER, '-a', `${ANDROID_PKG}.SET_LOCATION`, '--es', 'lat', fmt(lat), '--es', 'lng', fmt(lng)]);
    if (r.code !== 0 || /KO|error/i.test(r.stdout + r.stderr)) throw new Error((r.stderr || r.stdout).trim().slice(0, 300) || 'adb command failed');
  },
  async clearLocation(dev) {
    const adb = process.env.ADB ?? 'adb';
    if (dev.kind === 'android-emulator') return; // emulator keeps last fix; there is no "real" GPS to restore
    const r = await run(adb, ['-s', dev.id, 'shell', 'am', 'broadcast', '-n', RECEIVER, '-a', `${ANDROID_PKG}.CLEAR_LOCATION`]);
    if (r.code !== 0) throw new Error((r.stderr || r.stdout).trim().slice(0, 300) || 'adb command failed');
  },
};
