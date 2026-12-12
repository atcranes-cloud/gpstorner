import { RoutePlayer, type RoutePlayerOptions } from './route-player';
import type { LatLng } from './geo';
import { exportData } from './formats';

/**
 * Build a timestamped GPX for Xcode "Simulate Location" / simctl / devicectl replay.
 * Xcode interpolates between consecutive <wpt> elements using their <time> differences,
 * so sampling the RoutePlayer every `intervalSec` reproduces our speed profile and stops.
 */
export function routeToXcodeGpx(points: readonly LatLng[], opts: RoutePlayerOptions, intervalSec = 2, start = new Date('2026-01-01T00:00:00Z'), name = 'GPSTorner route'): string {
  const player = new RoutePlayer(points, { ...opts, loop: false });
  const samples: (LatLng & { time: Date })[] = [];
  let t = 0;
  let st = player.state();
  samples.push({ ...st.position, time: new Date(start.getTime()) });
  while (st.phase !== 'finished' && t < 7 * 86400) {
    st = player.step(intervalSec);
    t += intervalSec;
    samples.push({ ...st.position, time: new Date(start.getTime() + t * 1000) });
  }
  // Xcode reads waypoints (<wpt>) with <time>.
  const esc = (s: string) => s.replace(/[<>&]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' })[c]!);
  const body = samples.map((p) => `  <wpt lat="${p.lat.toFixed(7)}" lon="${p.lng.toFixed(7)}"><time>${p.time.toISOString()}</time></wpt>`).join('\n');
  void exportData;
  return `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="GPSTorner" xmlns="http://www.topografix.com/GPX/1/1">\n  <metadata><name>${esc(name)}</name></metadata>\n${body}\n</gpx>\n`;
}

/** Single-point GPX (Xcode static location). */
export function pointToXcodeGpx(p: LatLng, name = 'GPSTorner location'): string {
  const esc = (s: string) => s.replace(/[<>&]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' })[c]!);
  return `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="GPSTorner" xmlns="http://www.topografix.com/GPX/1/1">\n  <wpt lat="${p.lat.toFixed(7)}" lon="${p.lng.toFixed(7)}"><name>${esc(name)}</name></wpt>\n</gpx>\n`;
}
