import { MeasuredPath, type LatLng } from './geo';

export interface RouteStop {
  /** distance along the (forward) path in metres where the stop is located */
  atDistance: number;
  /** dwell time in seconds */
  dwellSec: number;
}

export interface RoutePlayerOptions {
  /** target cruise speed m/s */
  speed: number;
  /** acceleration/deceleration m/s²; Infinity = instant */
  accel?: number;
  stops?: RouteStop[];
  /** after reaching the end go back to the start (ping-pong once per lap) */
  roundTrip?: boolean;
  /** repeat forever */
  loop?: boolean;
  /** start from the end */
  reverse?: boolean;
}

export type RoutePhase = 'moving' | 'dwelling' | 'finished';

export interface RouteState {
  position: LatLng;
  bearing: number;
  /** current speed m/s */
  speed: number;
  phase: RoutePhase;
  /** distance travelled in the current leg (m) */
  legDistance: number;
  /** total distance travelled since start incl. previous laps (m) */
  totalTravelled: number;
  /** remaining distance in current lap (m) */
  remaining: number;
  /** remaining seconds estimate for the current lap */
  etaSec: number;
  /** progress of current lap 0..1 */
  progress: number;
  lap: number;
  direction: 1 | -1;
  dwellLeftSec: number;
}

/**
 * Deterministic, time-stepped route playback with a trapezoidal speed profile:
 * accelerates up to cruise speed, and brakes in time to stop at every stop / route end
 * (v_allowed = √(2·a·d)). Call `step(dt)` from any clock (rAF, setInterval, tests).
 */
export class RoutePlayer {
  private path: MeasuredPath;
  private opts: Required<Omit<RoutePlayerOptions, 'stops'>> & { stops: RouteStop[] };
  private d = 0; // distance along forward path
  private dir: 1 | -1 = 1;
  private v = 0;
  private dwellLeft = 0;
  private servedStops = new Set<number>();
  private totalTravelled = 0;
  private lap = 0;
  private phase: RoutePhase = 'moving';
  private legsInLap = 1;
  private legIndex = 0;

  constructor(points: readonly LatLng[], options: RoutePlayerOptions) {
    this.path = new MeasuredPath(points);
    this.opts = {
      speed: Math.max(0.01, options.speed),
      accel: options.accel ?? 1,
      stops: [...(options.stops ?? [])].filter((s) => s.atDistance > 0 && s.atDistance < this.path.length).sort((a, b) => a.atDistance - b.atDistance),
      roundTrip: options.roundTrip ?? false,
      loop: options.loop ?? false,
      reverse: options.reverse ?? false,
    };
    this.legsInLap = this.opts.roundTrip ? 2 : 1;
    this.resetPosition();
  }

  get length() { return this.path.length; }
  get points() { return this.path.points; }

  private resetPosition() {
    this.dir = this.opts.reverse ? -1 : 1;
    this.d = this.opts.reverse ? this.path.length : 0;
    this.v = 0;
    this.dwellLeft = 0;
    this.servedStops.clear();
    this.legIndex = 0;
    this.phase = this.path.length === 0 ? 'finished' : 'moving';
  }

  restart() {
    this.resetPosition();
    this.totalTravelled = 0;
    this.lap = 0;
  }

  /** Reverse direction of travel immediately (keeps position). */
  reverseDirection() {
    this.dir = this.dir === 1 ? -1 : 1;
    this.v = 0;
    this.servedStops.clear();
    if (this.phase === 'finished') this.phase = 'moving';
  }

  setSpeed(ms: number) { this.opts.speed = Math.max(0.01, ms); }
  setLoop(loop: boolean) { this.opts.loop = loop; }

  /** Distance to next brake point (stop or end of leg) in travel direction. */
  private nextBrakePoint(): { dist: number; stopIdx: number | null } {
    const end = this.dir === 1 ? this.path.length : 0;
    let best = Math.abs(end - this.d);
    let idx: number | null = null;
    this.opts.stops.forEach((s, i) => {
      if (this.servedStops.has(i)) return;
      const delta = (s.atDistance - this.d) * this.dir;
      if (delta >= -1e-6 && delta < best) { best = Math.max(0, delta); idx = i; }
    });
    return { dist: best, stopIdx: idx };
  }

  step(dt: number): RouteState {
    let remainingDt = Math.max(0, dt);
    let guard = 0;
    const maxIter = Math.ceil(remainingDt / 0.1) * 2 + 1000;
    while (remainingDt > 1e-9 && this.phase !== 'finished' && guard++ < maxIter) {
      if (this.phase === 'dwelling') {
        const use = Math.min(this.dwellLeft, remainingDt);
        this.dwellLeft -= use;
        remainingDt -= use;
        if (this.dwellLeft <= 1e-9) this.phase = 'moving';
        continue;
      }
      const { dist, stopIdx } = this.nextBrakePoint();
      const a = this.opts.accel;
      // sub-step for accurate integration
      const h = Number.isFinite(this.opts.accel) ? Math.min(remainingDt, 0.1) : remainingDt;
      const vAllowed = Number.isFinite(a) ? Math.sqrt(2 * a * dist) : this.opts.speed;
      let target = Math.min(this.opts.speed, vAllowed);
      if (Number.isFinite(a)) {
        if (this.v < target) this.v = Math.min(target, this.v + a * h);
        else this.v = Math.max(target, this.v - a * h * 4); // brake harder if over limit
      } else this.v = target;
      // ensure we never stall just before a brake point
      if (this.v < 0.05 && dist > 1e-6) this.v = Math.min(0.05 + (Number.isFinite(a) ? a * h : 0), this.opts.speed);
      let move = this.v * h;
      if (move >= dist - 1e-6) {
        move = dist;
        const usedT = this.v > 0 ? dist / this.v : h;
        this.d += move * this.dir;
        this.totalTravelled += move;
        remainingDt -= Math.min(h, usedT);
        if (stopIdx !== null) {
          this.servedStops.add(stopIdx);
          this.v = 0;
          const dwell = this.opts.stops[stopIdx]!.dwellSec;
          if (dwell > 0) { this.phase = 'dwelling'; this.dwellLeft = dwell; }
        } else {
          this.endOfLeg();
        }
        continue;
      }
      this.d += move * this.dir;
      this.totalTravelled += move;
      remainingDt -= h;
    }
    return this.state();
  }

  private endOfLeg() {
    this.v = 0;
    this.legIndex++;
    if (this.opts.roundTrip && this.legIndex < this.legsInLap) {
      this.dir = this.dir === 1 ? -1 : 1;
      this.servedStops.clear();
      return;
    }
    this.lap++;
    if (this.opts.loop) {
      const keepDir = this.dir;
      this.legIndex = 0;
      this.servedStops.clear();
      if (this.opts.roundTrip) {
        this.dir = keepDir === 1 ? -1 : 1; // we are back at origin; go out again
      } else {
        this.d = this.dir === 1 ? 0 : this.path.length; // jump back to start
      }
      return;
    }
    this.phase = 'finished';
  }

  state(): RouteState {
    const { point, bearing } = this.path.at(this.d);
    const lapLen = this.path.length * this.legsInLap;
    const legDone = this.dir === 1 ? this.d : this.path.length - this.d;
    const doneInLap = this.legIndex * this.path.length + legDone;
    const remaining = Math.max(0, lapLen - doneInLap);
    const pendingDwell = this.opts.stops.reduce((s, st, i) => s + (this.servedStops.has(i) ? 0 : st.dwellSec), 0) + this.dwellLeft;
    return {
      position: point,
      bearing: this.dir === 1 ? bearing : (bearing + 180) % 360,
      speed: this.phase === 'moving' ? this.v : 0,
      phase: this.phase,
      legDistance: legDone,
      totalTravelled: this.totalTravelled,
      remaining,
      etaSec: this.phase === 'finished' ? 0 : remaining / this.opts.speed + pendingDwell,
      progress: lapLen > 0 ? Math.min(1, doneInLap / lapLen) : 1,
      lap: this.lap,
      direction: this.dir,
      dwellLeftSec: this.dwellLeft,
    };
  }

  /** Estimated duration of one lap in seconds incl. stops and accel losses. */
  estimateLapSec(): number {
    const stops = this.opts.stops.length * this.legsInLap;
    const dwell = this.opts.stops.reduce((s, st) => s + st.dwellSec, 0) * this.legsInLap;
    const a = this.opts.accel, v = this.opts.speed;
    const accelPenalty = Number.isFinite(a) ? (v / a) * (stops + this.legsInLap) : 0; // each stop: v/(2a) accel + v/(2a) brake
    return (this.path.length * this.legsInLap) / v + dwell + accelPenalty;
  }
}

/** Compute the cruise speed needed to finish a route in `totalSec` (ignoring accel). */
export function speedForDuration(lengthM: number, totalSec: number, dwellSec = 0): number {
  const moving = totalSec - dwellSec;
  if (moving <= 0) throw new Error('Duration too short for the configured stops');
  return lengthM / moving;
}
