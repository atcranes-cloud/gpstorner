import type { LatLng } from '@gpstorner/simulation-engine';

export interface ServiceConfig {
  osrm: { car: string; foot: string; bike: string };
  photon: string;
  nominatim: string;
}

export const DEFAULT_SERVICES: ServiceConfig = {
  // FOSSGIS-operated OSRM instances (fair use, no heavy use; self-host for production)
  osrm: { car: 'https://routing.openstreetmap.de/routed-car', foot: 'https://routing.openstreetmap.de/routed-foot', bike: 'https://routing.openstreetmap.de/routed-bike' },
  photon: 'https://photon.komoot.io',
  nominatim: 'https://nominatim.openstreetmap.org',
};

export interface RouteResult { geometry: LatLng[]; distanceM: number; durationSec: number; provider: string }

type Fetch = typeof fetch;

function safeBase(url: string): string {
  const u = new URL(url);
  if (u.protocol !== 'https:' && !(u.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(u.hostname))) throw new Error('Service URL must use HTTPS (or http://localhost)');
  return u.toString().replace(/\/$/, '');
}

/** OSRM /route request along waypoints; returns full GeoJSON geometry. */
export async function fetchOsrmRoute(profile: 'car' | 'foot' | 'bike', waypoints: LatLng[], cfg: ServiceConfig = DEFAULT_SERVICES, f: Fetch = fetch, signal?: AbortSignal): Promise<RouteResult> {
  if (waypoints.length < 2) throw new Error('At least two waypoints are required');
  if (waypoints.length > 50) throw new Error('Too many waypoints (max 50)');
  const coords = waypoints.map((p) => `${p.lng.toFixed(6)},${p.lat.toFixed(6)}`).join(';');
  const url = `${safeBase(cfg.osrm[profile])}/route/v1/driving/${coords}?overview=full&geometries=geojson&steps=false`;
  const res = await f(url, { signal });
  if (res.status === 429) throw new Error('Routing service rate limit reached – try again in a moment');
  if (!res.ok) throw new Error(`Routing service error (${res.status})`);
  const data = (await res.json()) as { code: string; message?: string; routes?: { distance: number; duration: number; geometry: { coordinates: [number, number][] } }[] };
  if (data.code !== 'Ok' || !data.routes?.length) throw new Error(data.code === 'NoRoute' ? 'No route found between these points' : `Routing failed: ${data.message ?? data.code}`);
  const r = data.routes[0]!;
  return { geometry: r.geometry.coordinates.map(([lng, lat]) => ({ lat, lng })), distanceM: r.distance, durationSec: r.duration, provider: new URL(cfg.osrm[profile]).host };
}

export interface GeocodeResult { id: string; label: string; detail: string; lat: number; lng: number; kind: string; bbox?: [number, number, number, number] }

/** Very small LRU cache (privacy: memory only, never persisted). */
class Lru<V> {
  private m = new Map<string, V>();
  constructor(private max = 100) {}
  get(k: string) { const v = this.m.get(k); if (v !== undefined) { this.m.delete(k); this.m.set(k, v); } return v; }
  set(k: string, v: V) { this.m.set(k, v); if (this.m.size > this.max) this.m.delete(this.m.keys().next().value!); }
}

const photonCache = new Lru<GeocodeResult[]>();
const nominatimCache = new Lru<GeocodeResult[]>();
let lastNominatim = 0;

/** Photon explicitly allows search-as-you-type. Languages supported: default, en, de, fr, it. */
export async function photonSuggest(q: string, opts: { lang?: string; near?: LatLng; limit?: number } = {}, cfg: ServiceConfig = DEFAULT_SERVICES, f: Fetch = fetch, signal?: AbortSignal): Promise<GeocodeResult[]> {
  const query = q.trim().slice(0, 200);
  if (query.length < 2) return [];
  const lang = ['en', 'de', 'fr', 'it'].includes(opts.lang ?? '') ? opts.lang! : 'default';
  const key = `${lang}|${query}|${opts.near ? `${opts.near.lat.toFixed(1)},${opts.near.lng.toFixed(1)}` : ''}`;
  const hit = photonCache.get(key);
  if (hit) return hit;
  const params = new URLSearchParams({ q: query, limit: String(opts.limit ?? 6), lang });
  if (opts.near) { params.set('lat', opts.near.lat.toFixed(3)); params.set('lon', opts.near.lng.toFixed(3)); }
  const res = await f(`${safeBase(cfg.photon)}/api/?${params}`, { signal });
  if (!res.ok) throw new Error(`Search service error (${res.status})`);
  const data = (await res.json()) as { features: { geometry: { coordinates: [number, number] }; properties: Record<string, string | number | number[] | undefined> }[] };
  const out = data.features.map((ft, i) => {
    const p = ft.properties;
    const name = String(p.name ?? p.street ?? p.city ?? '');
    const street = p.street ? `${p.street}${p.housenumber ? ' ' + p.housenumber : ''}` : '';
    const detail = [street !== name ? street : '', p.city !== name ? p.city : '', p.state, p.country].filter(Boolean).join(', ');
    const ext = p.extent as number[] | undefined;
    return { id: `photon-${p.osm_type ?? ''}${p.osm_id ?? i}`, label: name || detail, detail, lat: ft.geometry.coordinates[1], lng: ft.geometry.coordinates[0], kind: String(p.type ?? p.osm_value ?? 'place'), bbox: ext && ext.length === 4 ? [ext[0]!, ext[3]!, ext[2]!, ext[1]!] as [number, number, number, number] : undefined };
  });
  photonCache.set(key, out);
  return out;
}

/** Nominatim search – only on explicit submit (usage policy forbids autocomplete), max 1 req/s. */
export async function nominatimSearch(q: string, opts: { lang?: string; limit?: number } = {}, cfg: ServiceConfig = DEFAULT_SERVICES, f: Fetch = fetch): Promise<GeocodeResult[]> {
  const query = q.trim().slice(0, 200);
  if (!query) return [];
  const key = `${opts.lang}|${query}`;
  const hit = nominatimCache.get(key);
  if (hit) return hit;
  const wait = lastNominatim + 1100 - Date.now();
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  lastNominatim = Date.now();
  const params = new URLSearchParams({ q: query, format: 'jsonv2', limit: String(opts.limit ?? 8), addressdetails: '0' });
  if (opts.lang) params.set('accept-language', opts.lang);
  const res = await f(`${safeBase(cfg.nominatim)}/search?${params}`);
  if (res.status === 429) throw new Error('Search rate limit reached – wait a moment');
  if (!res.ok) throw new Error(`Search service error (${res.status})`);
  const data = (await res.json()) as { place_id: number; display_name: string; name?: string; lat: string; lon: string; type: string; boundingbox?: string[] }[];
  const out = data.map((d) => {
    const bb = d.boundingbox?.map(Number);
    return { id: `nom-${d.place_id}`, label: d.name || d.display_name.split(',')[0]!, detail: d.display_name, lat: Number(d.lat), lng: Number(d.lon), kind: d.type, bbox: bb && bb.length === 4 ? [bb[2]!, bb[0]!, bb[3]!, bb[1]!] as [number, number, number, number] : undefined };
  });
  nominatimCache.set(key, out);
  return out;
}

export async function reverseGeocode(p: LatLng, lang: string | undefined, cfg: ServiceConfig = DEFAULT_SERVICES, f: Fetch = fetch): Promise<string | null> {
  const params = new URLSearchParams({ lat: p.lat.toFixed(6), lon: p.lng.toFixed(6), format: 'jsonv2', zoom: '16' });
  if (lang) params.set('accept-language', lang);
  const wait = lastNominatim + 1100 - Date.now();
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  lastNominatim = Date.now();
  const res = await f(`${safeBase(cfg.nominatim)}/reverse?${params}`);
  if (!res.ok) return null;
  const d = (await res.json()) as { display_name?: string };
  return d.display_name ?? null;
}
