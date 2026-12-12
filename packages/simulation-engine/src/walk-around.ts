import { bearing, destination, distance, pointInPolygon, type LatLng } from './geo';

export type WalkArea =
  | { kind: 'circle'; center: LatLng; radiusM: number }
  | { kind: 'polygon'; ring: LatLng[] };

export function isInsideArea(p: LatLng, area: WalkArea): boolean {
  return area.kind === 'circle' ? distance(area.center, p) <= area.radiusM + 1e-6 : pointInPolygon(p, area.ring);
}

/** Mulberry32 – tiny seeded PRNG so walks are reproducible in tests. */
export function seededRandom(seed: number): () => number {
  let t = seed >>> 0;
  return () => {
    t = (t + 0x6d2b79f5) >>> 0;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

function areaBounds(area: WalkArea) {
  if (area.kind === 'circle') {
    const n = destination(area.center, 0, area.radiusM), s = destination(area.center, 180, area.radiusM);
    const e = destination(area.center, 90, area.radiusM), w = destination(area.center, 270, area.radiusM);
    return { minLat: s.lat, maxLat: n.lat, minLng: w.lng, maxLng: e.lng };
  }
  const lats = area.ring.map((p) => p.lat), lngs = area.ring.map((p) => p.lng);
  return { minLat: Math.min(...lats), maxLat: Math.max(...lats), minLng: Math.min(...lngs), maxLng: Math.max(...lngs) };
}

export function randomPointInArea(area: WalkArea, rnd: () => number): LatLng {
  if (area.kind === 'circle') {
    const r = area.radiusM * Math.sqrt(rnd()) * 0.98;
    return destination(area.center, rnd() * 360, r);
  }
  const b = areaBounds(area);
  for (let i = 0; i < 1000; i++) {
    const p = { lat: b.minLat + (b.maxLat - b.minLat) * rnd(), lng: b.minLng + (b.maxLng - b.minLng) * rnd() };
    if (pointInPolygon(p, area.ring)) return p;
  }
  throw new Error('Polygon too thin to sample');
}

/** Whether the straight segment a→b stays in the area (sampled every ~2 m). */
export function segmentInside(a: LatLng, b: LatLng, area: WalkArea): boolean {
  const d = distance(a, b);
  const n = Math.max(2, Math.ceil(d / 2));
  for (let i = 0; i <= n; i++) {
    const f = i / n;
    if (!isInsideArea({ lat: a.lat + (b.lat - a.lat) * f, lng: a.lng + (b.lng - a.lng) * f }, area)) return false;
  }
  return true;
}

export interface WalkAroundOptions {
  speed: number; // m/s
  durationSec?: number; // undefined = unlimited
  pauseAtWaypointSec?: number;
  seed?: number;
}

/**
 * Random walk confined to a circle or polygon. Picks random waypoints whose straight connection
 * stays inside the area (important for concave polygons), so the position never leaves it.
 */
export class WalkAround {
  position: LatLng;
  heading = 0;
  elapsed = 0;
  travelled = 0;
  trail: LatLng[] = [];
  private target: LatLng;
  private rnd: () => number;
  private waitLeft = 0;
  finished = false;

  constructor(readonly area: WalkArea, start: LatLng | null, readonly opts: WalkAroundOptions) {
    this.rnd = seededRandom(opts.seed ?? Date.now());
    this.position = start && isInsideArea(start, area) ? { ...start } : randomPointInArea(area, this.rnd);
    this.trail.push({ ...this.position });
    this.target = this.pickTarget();
  }

  private pickTarget(): LatLng {
    for (let i = 0; i < 200; i++) {
      const p = randomPointInArea(this.area, this.rnd);
      if (segmentInside(this.position, p, this.area)) return p;
    }
    return { ...this.position };
  }

  step(dt: number) {
    if (this.finished) return this.snapshot();
    if (this.opts.durationSec !== undefined && this.elapsed + dt >= this.opts.durationSec) {
      dt = Math.max(0, this.opts.durationSec - this.elapsed);
      this.finished = true;
    }
    this.elapsed += dt;
    let budget = dt;
    let guard = 0;
    while (budget > 1e-9 && guard++ < 100) {
      if (this.waitLeft > 0) {
        const w = Math.min(this.waitLeft, budget);
        this.waitLeft -= w; budget -= w; continue;
      }
      const d = distance(this.position, this.target);
      const can = this.opts.speed * budget;
      if (can >= d) {
        this.position = { ...this.target };
        this.travelled += d;
        budget -= this.opts.speed > 0 ? d / this.opts.speed : budget;
        this.trail.push({ ...this.position });
        this.target = this.pickTarget();
        this.waitLeft = this.opts.pauseAtWaypointSec ?? 0;
      } else {
        this.heading = bearing(this.position, this.target);
        const f = can / d;
        this.position = { lat: this.position.lat + (this.target.lat - this.position.lat) * f, lng: this.position.lng + (this.target.lng - this.position.lng) * f };
        this.travelled += can;
        budget = 0;
      }
    }
    const last = this.trail[this.trail.length - 1]!;
    if (distance(last, this.position) > 3) this.trail.push({ ...this.position });
    if (this.trail.length > 5000) this.trail.splice(0, this.trail.length - 5000);
    return this.snapshot();
  }

  snapshot() {
    return { position: this.position, heading: this.heading, speed: this.finished || this.waitLeft > 0 ? 0 : this.opts.speed, elapsed: this.elapsed, travelled: this.travelled, finished: this.finished };
  }
}
