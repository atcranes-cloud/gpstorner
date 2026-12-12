/** Geodesy helpers. Spherical Earth model (mean radius), accurate to ~0.3 % – adequate for simulation. */
export interface LatLng {
  lat: number;
  lng: number;
}

export const EARTH_RADIUS_M = 6_371_008.8;
const toRad = (d: number) => (d * Math.PI) / 180;
const toDeg = (r: number) => (r * 180) / Math.PI;

export function isValidLatLng(p: unknown): p is LatLng {
  if (!p || typeof p !== 'object') return false;
  const { lat, lng } = p as LatLng;
  return Number.isFinite(lat) && Number.isFinite(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180;
}

export function normalizeLng(lng: number): number {
  const n = ((((lng + 180) % 360) + 360) % 360) - 180;
  return n === -180 && lng > 0 ? 180 : n;
}

export function clampLat(lat: number): number {
  return Math.max(-90, Math.min(90, lat));
}

/** Great-circle distance in metres (haversine). */
export function distance(a: LatLng, b: LatLng): number {
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const s =
    Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(s)));
}

/** Initial bearing from a to b, degrees clockwise from true north, 0..360. */
export function bearing(a: LatLng, b: LatLng): number {
  const φ1 = toRad(a.lat);
  const φ2 = toRad(b.lat);
  const Δλ = toRad(b.lng - a.lng);
  const y = Math.sin(Δλ) * Math.cos(φ2);
  const x = Math.cos(φ1) * Math.sin(φ2) - Math.sin(φ1) * Math.cos(φ2) * Math.cos(Δλ);
  return (toDeg(Math.atan2(y, x)) + 360) % 360;
}

/** Point reached travelling `dist` metres from `p` on initial bearing `brg` degrees. */
export function destination(p: LatLng, brg: number, dist: number): LatLng {
  const δ = dist / EARTH_RADIUS_M;
  const θ = toRad(brg);
  const φ1 = toRad(p.lat);
  const λ1 = toRad(p.lng);
  const φ2 = Math.asin(Math.sin(φ1) * Math.cos(δ) + Math.cos(φ1) * Math.sin(δ) * Math.cos(θ));
  const λ2 = λ1 + Math.atan2(Math.sin(θ) * Math.sin(δ) * Math.cos(φ1), Math.cos(δ) - Math.sin(φ1) * Math.sin(φ2));
  return { lat: clampLat(toDeg(φ2)), lng: normalizeLng(toDeg(λ2)) };
}

/** Intermediate point at fraction f (0..1) along the great circle a→b. */
export function interpolateGreatCircle(a: LatLng, b: LatLng, f: number): LatLng {
  const φ1 = toRad(a.lat), λ1 = toRad(a.lng), φ2 = toRad(b.lat), λ2 = toRad(b.lng);
  const δ = distance(a, b) / EARTH_RADIUS_M;
  if (δ < 1e-12) return { ...a };
  const A = Math.sin((1 - f) * δ) / Math.sin(δ);
  const B = Math.sin(f * δ) / Math.sin(δ);
  const x = A * Math.cos(φ1) * Math.cos(λ1) + B * Math.cos(φ2) * Math.cos(λ2);
  const y = A * Math.cos(φ1) * Math.sin(λ1) + B * Math.cos(φ2) * Math.sin(λ2);
  const z = A * Math.sin(φ1) + B * Math.sin(φ2);
  return { lat: toDeg(Math.atan2(z, Math.sqrt(x * x + y * y))), lng: normalizeLng(toDeg(Math.atan2(y, x))) };
}

/** Densify a great circle into `segments` pieces (for drawing flight arcs). */
export function greatCirclePath(a: LatLng, b: LatLng, segments = 128): LatLng[] {
  const out: LatLng[] = [];
  for (let i = 0; i <= segments; i++) out.push(interpolateGreatCircle(a, b, i / segments));
  return out;
}

export function polylineLength(points: readonly LatLng[]): number {
  let d = 0;
  for (let i = 1; i < points.length; i++) d += distance(points[i - 1]!, points[i]!);
  return d;
}

/** Pre-computed polyline for O(log n) lookup of positions by travelled distance. */
export class MeasuredPath {
  readonly points: LatLng[];
  readonly cumulative: number[];
  readonly length: number;

  constructor(points: readonly LatLng[]) {
    if (points.length < 1) throw new Error('Path needs at least one point');
    this.points = points.map((p) => ({ lat: p.lat, lng: p.lng }));
    this.cumulative = [0];
    for (let i = 1; i < this.points.length; i++) {
      this.cumulative.push(this.cumulative[i - 1]! + distance(this.points[i - 1]!, this.points[i]!));
    }
    this.length = this.cumulative[this.cumulative.length - 1]!;
  }

  /** Index of the segment containing distance d. */
  segmentAt(d: number): number {
    let lo = 0, hi = this.cumulative.length - 1;
    if (d <= 0) return 0;
    if (d >= this.length) return Math.max(0, hi - 1);
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (this.cumulative[mid]! <= d) lo = mid;
      else hi = mid;
    }
    return lo;
  }

  at(d: number): { point: LatLng; bearing: number; segment: number } {
    if (this.points.length === 1) return { point: { ...this.points[0]! }, bearing: 0, segment: 0 };
    const clamped = Math.max(0, Math.min(this.length, d));
    const i = this.segmentAt(clamped);
    const a = this.points[i]!, b = this.points[i + 1] ?? a;
    const segLen = this.cumulative[i + 1]! - this.cumulative[i]!;
    const f = segLen > 0 ? (clamped - this.cumulative[i]!) / segLen : 0;
    // Segments are short (road geometry) – linear interpolation in lat/lng is accurate enough,
    // but long segments (direct / flight) use the great circle.
    const point = segLen > 50_000 ? interpolateGreatCircle(a, b, f) : { lat: a.lat + (b.lat - a.lat) * f, lng: a.lng + (b.lng - a.lng) * f };
    return { point, bearing: segLen > 0 ? bearing(a, b) : 0, segment: i };
  }

  /** Distance along the path of the vertex at `index`. */
  distanceOfVertex(index: number): number {
    return this.cumulative[Math.max(0, Math.min(index, this.cumulative.length - 1))]!;
  }

  reversed(): MeasuredPath {
    return new MeasuredPath([...this.points].reverse());
  }
}

/** Ray casting point-in-polygon (polygon as ring of LatLng, closed or open). */
export function pointInPolygon(p: LatLng, ring: readonly LatLng[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i]!, b = ring[j]!;
    const intersect = a.lat > p.lat !== b.lat > p.lat && p.lng < ((b.lng - a.lng) * (p.lat - a.lat)) / (b.lat - a.lat) + a.lng;
    if (intersect) inside = !inside;
  }
  return inside;
}

/** Circle approximated as a polygon (for drawing). */
export function circlePolygon(center: LatLng, radiusM: number, steps = 72): LatLng[] {
  const out: LatLng[] = [];
  for (let i = 0; i <= steps; i++) out.push(destination(center, (i * 360) / steps, radiusM));
  return out;
}

export function formatCoordinate(p: LatLng, digits = 6): string {
  return `${p.lat.toFixed(digits)}, ${p.lng.toFixed(digits)}`;
}

/**
 * Parse user-entered coordinates. Supports:
 *  "50.0875, 14.4213" · "50.0875 14.4213" · "50°5'15\"N 14°25'17\"E" · "N 50.0875 E 14.4213"
 * Returns null for invalid / out-of-range input.
 */
export function parseCoordinates(input: string): LatLng | null {
  const s = input.trim().replace(/[,;]\s*/g, ' ').replace(/\s+/g, ' ');
  if (!s || s.length > 100) return null;
  const dms = /(\d{1,3})[°\s]\s*(\d{1,2}(?:\.\d+)?)?['′\s]?\s*(\d{1,2}(?:\.\d+)?)?["″]?\s*([NSEW])/gi;
  const parts: number[] = [];
  const hemis: string[] = [];
  let m: RegExpExecArray | null;
  if (/[°'′"″]/.test(s)) {
    while ((m = dms.exec(s))) {
      const deg = Number(m[1]) + Number(m[2] ?? 0) / 60 + Number(m[3] ?? 0) / 3600;
      parts.push(deg);
      hemis.push(m[4]!.toUpperCase());
    }
    if (parts.length === 2) {
      let lat = NaN, lng = NaN;
      hemis.forEach((h, i) => {
        const v = parts[i]!;
        if (h === 'N') lat = v; else if (h === 'S') lat = -v; else if (h === 'E') lng = v; else if (h === 'W') lng = -v;
      });
      const p = { lat, lng };
      return isValidLatLng(p) ? p : null;
    }
    return null;
  }
  const tokens = s.split(' ');
  const nums: number[] = [];
  let latSign = 1, lngSign = 1, expectLat = true;
  for (const t of tokens) {
    const up = t.toUpperCase();
    if (up === 'N' || up === 'S') { if (up === 'S') latSign = -1; expectLat = true; continue; }
    if (up === 'E' || up === 'W') { if (up === 'W') lngSign = -1; expectLat = false; continue; }
    const hm = /^([NSEW])?(-?\d+(?:\.\d+)?)([NSEW])?$/i.exec(t);
    if (!hm) return null;
    const h = (hm[1] ?? hm[3] ?? '').toUpperCase();
    if (h === 'S') latSign = -1;
    if (h === 'W') lngSign = -1;
    nums.push(Number(hm[2]));
    void expectLat;
  }
  if (nums.length !== 2) return null;
  const p = { lat: nums[0]! * latSign, lng: nums[1]! * lngSign };
  return isValidLatLng(p) ? p : null;
}

/** Format metres for display. */
export function formatDistance(m: number, locale = 'en'): string {
  if (!Number.isFinite(m)) return '–';
  if (m < 1000) return `${Math.round(m)} m`;
  return `${(m / 1000).toLocaleString(locale, { maximumFractionDigits: m < 10_000 ? 2 : 1 })} km`;
}

export function formatDuration(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '–';
  const s = Math.round(sec);
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}` : `${m}:${String(r).padStart(2, '0')}`;
}
