import { distance, kmhToMs, PROFILES, speedForDuration, type LatLng, type SavedRoute, formatCoordinate } from '@gpstorner/simulation-engine';
import { engine } from '../sim/engine';
import { useApp } from '../store/app';
import { useBridge } from '../bridge/store';
import { translate, detectLang, type Lang } from '../i18n';

const lang = (): Lang => { const l = useApp.getState().settings.language; return l === 'auto' ? detectLang() : l; };
export const tr = (k: Parameters<typeof translate>[1], v?: Record<string, string | number>) => translate(lang(), k, v);

export function envLabel(): string {
  const n = useBridge.getState().active.size;
  return n > 0 ? tr('env.devices', { n }) : tr('env.inApp');
}

export function teleportTo(p: LatLng, label?: string) {
  engine.teleport(p);
  const app = useApp.getState();
  app.addHistory({ kind: 'teleport', label: label ?? formatCoordinate(p, 5), lat: p.lat, lng: p.lng, target: envLabel() });
  app.toast('success', tr('teleport.moved', { coords: formatCoordinate(p, 5) }));
}

export function startRouteFromSaved(r: Pick<SavedRoute, 'geometry' | 'waypoints' | 'speedKmh' | 'loop' | 'roundTrip' | 'mode' | 'name'>, opts: { totalMin?: number } = {}) {
  const geometry = r.geometry.length >= 2 ? r.geometry : r.waypoints;
  // Map waypoint dwell times to distances along geometry (nearest vertex)
  const stops = r.waypoints.slice(1, -1).map((w) => {
    let best = 0, bestD = Infinity, acc = 0;
    for (let i = 0; i < geometry.length; i++) {
      if (i > 0) acc += distance(geometry[i - 1]!, geometry[i]!);
      const d = distance(geometry[i]!, w);
      if (d < bestD) { bestD = d; best = acc; }
    }
    return { atDistance: best, dwellSec: w.dwellSec ?? 0 };
  }).filter((s) => s.dwellSec > 0);
  let speed = kmhToMs(r.speedKmh);
  if (opts.totalMin && opts.totalMin > 0) {
    const len = geometry.reduce((s, p, i) => (i ? s + distance(geometry[i - 1]!, p) : 0), 0);
    speed = speedForDuration(len, opts.totalMin * 60, stops.reduce((s, x) => s + x.dwellSec, 0));
  }
  engine.startRoute(geometry, { speed, accel: PROFILES[r.mode].accel, stops, loop: r.loop, roundTrip: r.roundTrip });
  const first = geometry[0]!;
  useApp.getState().addHistory({ kind: 'route', label: r.name, lat: first.lat, lng: first.lng, target: envLabel() });
}

export async function resetLocation(): Promise<void> {
  const app = useApp.getState();
  // iPhone without Xcode: the first clear may need to reopen the developer channel (up to ~1 min)
  const report = await engine.reset(120_000);
  // also clear every device the Bridge still has on a simulated location (e.g. after an app reload)
  const client = useBridge.getState().client;
  if (client) {
    try {
      const r = await client.stopAll(120_000);
      for (const x of r.results.filter((y) => !y.ok)) report.results.push({ id: `bridge:${x.id}`, label: x.id, ok: false, error: x.error ?? 'error' });
      report.ok = report.ok && r.ok;
    } catch { /* bridge offline – the per-device results above still apply */ }
  }
  app.addHistory({ kind: 'reset', label: 'Reset Location', lat: 0, lng: 0, target: envLabel() });
  // verify device state after clearing
  await useBridge.getState().refresh();
  if (report.ok) app.toast('success', tr('reset.done'));
  else app.toast('error', `${tr('reset.partial', { n: report.results.filter((r) => !r.ok).length })}: ${report.results.filter((r) => !r.ok).map((r) => `${r.label} – ${r.error}`).join('; ')}`);
}

/** Emergency stop: halt all motion immediately, clear every device the Bridge knows about (short timeouts). */
export async function emergencyStop(): Promise<void> {
  const app = useApp.getState();
  const report = await engine.reset(3000);
  const client = useBridge.getState().client;
  let bridgeOk = true;
  if (client) { try { bridgeOk = (await client.stopAll()).ok; } catch { bridgeOk = false; } }
  app.addHistory({ kind: 'reset', label: tr('bottom.emergency'), lat: 0, lng: 0, target: envLabel() });
  if (report.ok && bridgeOk) app.toast('success', tr('reset.done'));
  else app.toast('error', tr('reset.partial', { n: report.results.filter((r) => !r.ok).length + (bridgeOk ? 0 : 1) }));
  await useBridge.getState().refresh();
}
