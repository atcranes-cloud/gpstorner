import type { LatLng } from '../geo';
import { cleanText, sanitizePlace, type SavedPlace } from '../model';

export type ImportFormat = 'gpx' | 'kml' | 'geojson' | 'json' | 'csv';

export interface ImportResult {
  places: SavedPlace[];
  tracks: { name: string; points: LatLng[] }[];
  warnings: string[];
}

export const MAX_IMPORT_BYTES = 20 * 1024 * 1024;
const MAX_POINTS = 200_000;

export function detectFormat(fileName: string, text: string): ImportFormat | null {
  const ext = fileName.toLowerCase().split('.').pop();
  if (ext === 'gpx' || ext === 'kml' || ext === 'csv' || ext === 'geojson') return ext;
  if (ext === 'json') return /"type"\s*:\s*"(FeatureCollection|Feature)"/.test(text.slice(0, 2000)) ? 'geojson' : 'json';
  const head = text.trimStart().slice(0, 500);
  if (head.includes('<gpx')) return 'gpx';
  if (head.includes('<kml')) return 'kml';
  if (head.startsWith('{') || head.startsWith('[')) return 'json';
  return null;
}

function parseXml(text: string): Document {
  const P = (globalThis as { DOMParser?: typeof DOMParser }).DOMParser;
  if (!P) throw new Error('XML parsing requires DOMParser');
  // DOMParser never fetches external entities/DTDs → safe against XXE.
  if (/<!ENTITY/i.test(text)) throw new Error('XML entities are not allowed');
  const doc = new P().parseFromString(text, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length) throw new Error('Invalid XML');
  return doc;
}

const num = (v: string | null | undefined) => (v == null ? NaN : Number(v));
const byTag = (el: Element | Document, tag: string) => Array.from(el.getElementsByTagNameNS('*', tag)).concat(Array.from(el.getElementsByTagName(tag))).filter((v, i, a) => a.indexOf(v) === i);
const childText = (el: Element, tag: string) => byTag(el, tag)[0]?.textContent ?? '';

function validPoint(lat: number, lng: number) {
  return Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
}

export function importText(fileName: string, text: string): ImportResult {
  if (text.length > MAX_IMPORT_BYTES) throw new Error('File is too large (max 20 MB)');
  const fmt = detectFormat(fileName, text);
  if (!fmt) throw new Error('Unsupported file format');
  const res: ImportResult = { places: [], tracks: [], warnings: [] };
  let count = 0;
  const pushPlace = (p: Partial<SavedPlace> & LatLng) => {
    const s = sanitizePlace(p);
    if (s) res.places.push(s); else res.warnings.push(`Skipped invalid point "${cleanText(p.name, 40)}"`);
  };
  const pushTrack = (name: string, pts: LatLng[]) => {
    const valid = pts.filter((p) => validPoint(p.lat, p.lng));
    count += valid.length;
    if (count > MAX_POINTS) throw new Error('Too many points (max 200 000)');
    if (valid.length >= 2) res.tracks.push({ name: cleanText(name) || 'Track', points: valid });
  };

  if (fmt === 'gpx') {
    const doc = parseXml(text);
    for (const w of byTag(doc, 'wpt')) pushPlace({ lat: num(w.getAttribute('lat')), lng: num(w.getAttribute('lon')), name: childText(w, 'name') });
    for (const trk of byTag(doc, 'trk')) {
      const pts = byTag(trk, 'trkpt').map((p) => ({ lat: num(p.getAttribute('lat')), lng: num(p.getAttribute('lon')) }));
      pushTrack(childText(trk, 'name'), pts);
    }
    for (const rte of byTag(doc, 'rte')) {
      const pts = byTag(rte, 'rtept').map((p) => ({ lat: num(p.getAttribute('lat')), lng: num(p.getAttribute('lon')) }));
      pushTrack(childText(rte, 'name'), pts);
    }
  } else if (fmt === 'kml') {
    const doc = parseXml(text);
    const parseCoords = (s: string) => s.trim().split(/\s+/).map((t) => { const [lng, lat] = t.split(',').map(Number); return { lat: lat!, lng: lng! }; });
    for (const pm of byTag(doc, 'Placemark')) {
      const name = childText(pm, 'name');
      const point = byTag(pm, 'Point')[0];
      const line = byTag(pm, 'LineString')[0];
      if (point) { const c = parseCoords(childText(point, 'coordinates'))[0]; if (c) pushPlace({ ...c, name }); }
      if (line) pushTrack(name, parseCoords(childText(line, 'coordinates')));
    }
  } else if (fmt === 'geojson') {
    const gj = JSON.parse(text) as { type: string; features?: unknown[]; geometry?: unknown; properties?: Record<string, unknown> };
    const features = gj.type === 'FeatureCollection' ? (gj.features ?? []) : [gj];
    for (const f of features as { geometry?: { type: string; coordinates: unknown }; properties?: Record<string, unknown> }[]) {
      const g = f?.geometry; const props = f?.properties ?? {};
      const name = String(props.name ?? props.title ?? '');
      if (!g) continue;
      if (g.type === 'Point') { const [lng, lat] = g.coordinates as number[]; pushPlace({ lat: lat!, lng: lng!, name, color: props.color as string, icon: props.icon as string, folder: props.folder as string }); }
      else if (g.type === 'LineString') pushTrack(name, (g.coordinates as number[][]).map(([lng, lat]) => ({ lat: lat!, lng: lng! })));
      else if (g.type === 'MultiLineString') (g.coordinates as number[][][]).forEach((l, i) => pushTrack(`${name} ${i + 1}`, l.map(([lng, lat]) => ({ lat: lat!, lng: lng! }))));
      else res.warnings.push(`Unsupported geometry ${cleanText(g.type, 30)}`);
    }
  } else if (fmt === 'json') {
    const data = JSON.parse(text) as { app?: string; places?: unknown[]; routes?: { name: string; geometry: LatLng[] }[] } | unknown[];
    const places = Array.isArray(data) ? data : (data.places ?? []);
    for (const p of places as (Partial<SavedPlace> & LatLng)[]) pushPlace(p);
    if (!Array.isArray(data)) for (const r of data.routes ?? []) pushTrack(r.name, r.geometry ?? []);
  } else if (fmt === 'csv') {
    const rows = parseCsv(text);
    const header = rows[0]?.map((h) => h.trim().toLowerCase()) ?? [];
    const iLat = header.findIndex((h) => ['lat', 'latitude', 'y'].includes(h));
    const iLng = header.findIndex((h) => ['lng', 'lon', 'long', 'longitude', 'x'].includes(h));
    const iName = header.findIndex((h) => ['name', 'title', 'label'].includes(h));
    const iFolder = header.indexOf('folder');
    const iColor = header.indexOf('color');
    if (iLat < 0 || iLng < 0) throw new Error('CSV needs "lat" and "lng" (or latitude/longitude) columns');
    for (const r of rows.slice(1)) {
      if (r.length === 1 && !r[0]) continue;
      pushPlace({ lat: Number(r[iLat]), lng: Number(r[iLng]), name: iName >= 0 ? r[iName] : '', folder: iFolder >= 0 ? r[iFolder] : '', color: iColor >= 0 ? r[iColor] : undefined });
    }
  }
  if (res.places.length + res.tracks.length > 0) { /* ok */ } else res.warnings.push('No usable data found');
  return res;
}

/** RFC 4180 CSV parser (quotes, escaped quotes, CRLF). */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], field = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (q) {
      if (c === '"') { if (text[i + 1] === '"') { field += '"'; i++; } else q = false; }
      else field += c;
    } else if (c === '"') q = true;
    else if (c === ',' || c === ';') { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(field); rows.push(row); row = []; field = ''; }
    else field += c;
  }
  if (field || row.length) { row.push(field); rows.push(row); }
  return rows;
}

const xmlEsc = (s: string) => s.replace(/[<>&'"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' })[c]!);
const csvEsc = (s: string) => (/[",;\n\r]/.test(s) || /^[=+\-@]/.test(s) ? `"${(/^[=+\-@]/.test(s) ? "'" : '') + s.replace(/"/g, '""')}"` : s);

export interface ExportData {
  places: SavedPlace[];
  tracks: { name: string; points: (LatLng & { time?: Date })[] }[];
}

export function exportData(fmt: ImportFormat, data: ExportData): { text: string; mime: string; ext: string } {
  switch (fmt) {
    case 'gpx': {
      const wpts = data.places.map((p) => `  <wpt lat="${p.lat}" lon="${p.lng}"><name>${xmlEsc(p.name)}</name></wpt>`).join('\n');
      const trks = data.tracks.map((t) => `  <trk><name>${xmlEsc(t.name)}</name><trkseg>\n${t.points.map((p) => `    <trkpt lat="${p.lat.toFixed(7)}" lon="${p.lng.toFixed(7)}">${p.time ? `<time>${p.time.toISOString()}</time>` : ''}</trkpt>`).join('\n')}\n  </trkseg></trk>`).join('\n');
      return { text: `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="GPSTorner" xmlns="http://www.topografix.com/GPX/1/1">\n${wpts}\n${trks}\n</gpx>\n`, mime: 'application/gpx+xml', ext: 'gpx' };
    }
    case 'kml': {
      const pms = data.places.map((p) => `    <Placemark><name>${xmlEsc(p.name)}</name><Point><coordinates>${p.lng},${p.lat},0</coordinates></Point></Placemark>`);
      const lines = data.tracks.map((t) => `    <Placemark><name>${xmlEsc(t.name)}</name><LineString><coordinates>${t.points.map((p) => `${p.lng},${p.lat},0`).join(' ')}</coordinates></LineString></Placemark>`);
      return { text: `<?xml version="1.0" encoding="UTF-8"?>\n<kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>GPSTorner export</name>\n${[...pms, ...lines].join('\n')}\n</Document></kml>\n`, mime: 'application/vnd.google-earth.kml+xml', ext: 'kml' };
    }
    case 'geojson': {
      const features = [
        ...data.places.map((p) => ({ type: 'Feature', properties: { name: p.name, color: p.color, icon: p.icon, folder: p.folder, favorite: p.favorite }, geometry: { type: 'Point', coordinates: [p.lng, p.lat] } })),
        ...data.tracks.map((t) => ({ type: 'Feature', properties: { name: t.name }, geometry: { type: 'LineString', coordinates: t.points.map((p) => [p.lng, p.lat]) } })),
      ];
      return { text: JSON.stringify({ type: 'FeatureCollection', features }, null, 2), mime: 'application/geo+json', ext: 'geojson' };
    }
    case 'json':
      return { text: JSON.stringify({ app: 'GPSTorner', version: 1, exportedAt: new Date().toISOString(), places: data.places, routes: data.tracks.map((t) => ({ name: t.name, geometry: t.points.map((p) => ({ lat: p.lat, lng: p.lng })) })) }, null, 2), mime: 'application/json', ext: 'json' };
    case 'csv': {
      const rows = [['name', 'lat', 'lng', 'folder', 'color', 'icon', 'favorite'], ...data.places.map((p) => [p.name, String(p.lat), String(p.lng), p.folder, p.color, p.icon, String(p.favorite)])];
      return { text: rows.map((r) => r.map(csvEsc).join(',')).join('\r\n') + '\r\n', mime: 'text/csv', ext: 'csv' };
    }
  }
}
