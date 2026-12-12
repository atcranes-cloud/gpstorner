import { bearing, distance, interpolateGreatCircle, type LatLng } from './geo';

export interface Airport {
  iata: string;
  icao?: string;
  name: string;
  city?: string;
  country: string;
  lat: number;
  lng: number;
  elevationM?: number;
}

export type FlightPhase = 'boarding' | 'takeoff' | 'climb' | 'cruise' | 'descent' | 'landing' | 'arrived';

export interface FlightPlanOptions {
  cruiseSpeedKmh?: number; // default 850
  cruiseAltitudeM?: number; // default 11 000
  /** speed multiplier for real-time playback (1 = real time) */
}

export interface FlightSegment {
  phase: FlightPhase;
  startSec: number;
  endSec: number;
  startDist: number;
  endDist: number;
  startAlt: number;
  endAlt: number;
}

/**
 * Simple but physically plausible flight model along the great circle:
 *  takeoff roll (0→280 km/h over ~2 km), climb at ~450 km/h ground speed & 12 m/s,
 *  cruise, descent at ~500 km/h & 9 m/s, final approach & landing roll.
 * Short hops automatically lower the cruise altitude so climb + descent fit.
 */
export class FlightPlan {
  readonly distanceM: number;
  readonly segments: FlightSegment[];
  readonly durationSec: number;
  readonly cruiseAltitudeM: number;
  readonly initialBearing: number;

  constructor(readonly from: LatLng & { elevationM?: number }, readonly to: LatLng & { elevationM?: number }, opts: FlightPlanOptions = {}) {
    const D = distance(from, to);
    if (D < 5_000) throw new Error('Airports are too close for a flight simulation (< 5 km)');
    this.distanceM = D;
    this.initialBearing = bearing(from, to);
    const cruiseV = (opts.cruiseSpeedKmh ?? 850) / 3.6;
    const elevA = from.elevationM ?? 0, elevB = to.elevationM ?? 0;
    const roll = 2_000, rollV = 280 / 3.6 / 2; // avg roll speed
    const climbV = 450 / 3.6, climbRate = 12;
    const descV = 500 / 3.6, descRate = 9;
    const approach = 15_000, approachV = 270 / 3.6, landRoll = 1_500, landV = 130 / 3.6 / 2;
    const approachAlt = 900;
    const air = D - roll - landRoll - approach;
    let cruiseAlt = opts.cruiseAltitudeM ?? 11_000;
    const horiz = (alt: number) => ((alt - elevA) / climbRate) * climbV + ((alt - approachAlt - elevB) / descRate) * descV;
    while (cruiseAlt > 1500 && horiz(cruiseAlt) > air * 0.9) cruiseAlt -= 250;
    cruiseAlt = Math.max(cruiseAlt, 1500);
    this.cruiseAltitudeM = cruiseAlt;
    const climbDist = Math.min(air * 0.45, ((cruiseAlt - elevA) / climbRate) * climbV);
    const descDist = Math.min(air * 0.45, ((cruiseAlt - approachAlt - elevB) / descRate) * descV);
    const cruiseDist = Math.max(0, air - climbDist - descDist);

    const segs: FlightSegment[] = [];
    let t = 0, d = 0;
    const push = (phase: FlightPhase, dist: number, v: number, a0: number, a1: number) => {
      const dur = dist / v;
      segs.push({ phase, startSec: t, endSec: t + dur, startDist: d, endDist: d + dist, startAlt: a0, endAlt: a1 });
      t += dur; d += dist;
    };
    push('takeoff', roll, rollV, elevA, elevA);
    push('climb', climbDist, climbV, elevA, cruiseAlt);
    push('cruise', cruiseDist, cruiseV, cruiseAlt, cruiseAlt);
    push('descent', descDist, descV, cruiseAlt, elevB + approachAlt);
    push('landing', approach + landRoll, (approach * approachV + landRoll * landV) / (approach + landRoll) , elevB + approachAlt, elevB);
    // Fix last segment end distance to exactly D (float drift)
    segs[segs.length - 1]!.endDist = D;
    this.segments = segs;
    this.durationSec = t;
  }

  /** State at t seconds after departure. */
  at(tSec: number): { position: LatLng; altitudeM: number; speedMs: number; phase: FlightPhase; progress: number; distanceDone: number; bearing: number; remainingSec: number } {
    const t = Math.max(0, tSec);
    if (t >= this.durationSec) {
      return { position: { lat: this.to.lat, lng: this.to.lng }, altitudeM: this.to.elevationM ?? 0, speedMs: 0, phase: 'arrived', progress: 1, distanceDone: this.distanceM, bearing: bearing(this.from, this.to), remainingSec: 0 };
    }
    const seg = this.segments.find((s) => t >= s.startSec && t < s.endSec) ?? this.segments[this.segments.length - 1]!;
    const f = (t - seg.startSec) / (seg.endSec - seg.startSec);
    const dist = seg.startDist + (seg.endDist - seg.startDist) * f;
    let alt = seg.startAlt + (seg.endAlt - seg.startAlt) * f;
    if (seg.phase === 'landing') {
      // glide slope to threshold then roll at field elevation
      const glide = 15_000 / (seg.endDist - seg.startDist);
      alt = f < glide ? seg.startAlt + (seg.endAlt - seg.startAlt) * (f / glide) : seg.endAlt;
    }
    const position = interpolateGreatCircle(this.from, this.to, dist / this.distanceM);
    const ahead = interpolateGreatCircle(this.from, this.to, Math.min(1, dist / this.distanceM + 1e-4));
    return {
      position,
      altitudeM: alt,
      speedMs: (seg.endDist - seg.startDist) / (seg.endSec - seg.startSec),
      phase: seg.phase,
      progress: dist / this.distanceM,
      distanceDone: dist,
      bearing: bearing(position, ahead),
      remainingSec: this.durationSec - t,
    };
  }
}

export function searchAirports(list: readonly Airport[], query: string, limit = 12): Airport[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const scored: { a: Airport; s: number }[] = [];
  for (const a of list) {
    let s = 0;
    if (a.iata.toLowerCase() === q) s = 100;
    else if (a.icao?.toLowerCase() === q) s = 90;
    else if (a.iata.toLowerCase().startsWith(q)) s = 60;
    else if (a.city?.toLowerCase().startsWith(q)) s = 50;
    else if (a.name.toLowerCase().includes(q)) s = 40;
    else if (a.city?.toLowerCase().includes(q)) s = 30;
    if (s) scored.push({ a, s });
  }
  return scored.sort((x, y) => y.s - x.s || x.a.name.localeCompare(y.a.name)).slice(0, limit).map((x) => x.a);
}
