import { distance, type LatLng } from './geo';
import { RoutePlayer, type RoutePlayerOptions } from './route-player';
import { JoystickController, type JoystickOptions } from './joystick';
import { WalkAround, type WalkArea, type WalkAroundOptions } from './walk-around';
import { FlightPlan, type FlightPhase } from './flight';

export type SimMode = 'idle' | 'teleport' | 'route' | 'joystick' | 'walk' | 'flight';
export type SimStatus = 'idle' | 'active' | 'paused' | 'finished';

export interface SimFix extends LatLng {
  bearing: number;
  speedMs: number;
  altitudeM?: number;
  timestamp: number;
}

/**
 * Output of the simulation. "In-app" sink only updates the GPSTorner map.
 * Device sinks (via the local Bridge) push to Xcode/devicectl/simctl/adb.
 */
export interface LocationSink {
  readonly id: string;
  readonly label: string;
  push(fix: SimFix): Promise<void>;
  clear(): Promise<void>;
}

export interface SinkStatus { id: string; label: string; ok: boolean; lastPushAt: number | null; error: string | null }

export interface SimSnapshot {
  mode: SimMode;
  status: SimStatus;
  position: LatLng | null;
  bearing: number;
  speedMs: number;
  altitudeM: number | null;
  travelledM: number;
  totalM: number | null;
  remainingM: number | null;
  etaSec: number | null;
  progress: number | null;
  elapsedSec: number;
  startedAt: number | null;
  phase: FlightPhase | 'dwelling' | 'moving' | null;
  trail: LatLng[];
  lap: number;
  sinks: SinkStatus[];
}

export interface ResetReport { ok: boolean; results: { id: string; label: string; ok: boolean; error?: string }[]; at: number }

type Listener = (s: SimSnapshot) => void;

export interface EngineOptions {
  /** minimal interval between sink pushes during motion (ms) */
  sinkIntervalMs?: number;
  now?: () => number;
  /** playback speed multiplier (time warp) */
  timeScale?: number;
}

/** Central simulation state machine. UI-agnostic; drive it with `tick(dtSec)`. */
export class SimulationEngine {
  private mode: SimMode = 'idle';
  private status: SimStatus = 'idle';
  private position: LatLng | null = null;
  private bearing = 0;
  private speed = 0;
  private altitude: number | null = null;
  private travelled = 0;
  private elapsed = 0;
  private startedAt: number | null = null;
  private trail: LatLng[] = [];
  private route: RoutePlayer | null = null;
  private joystick: JoystickController | null = null;
  private walk: WalkAround | null = null;
  private flight: FlightPlan | null = null;
  private flightT = 0;
  private sinks = new Map<string, { sink: LocationSink; status: SinkStatus; inflight: boolean }>();
  private lastSinkPush = 0;
  private listeners = new Set<Listener>();
  private extra: Partial<SimSnapshot> = {};
  private opts: Required<EngineOptions>;

  constructor(options: EngineOptions = {}) {
    this.opts = { sinkIntervalMs: 1000, now: () => Date.now(), timeScale: 1, ...options };
  }

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    fn(this.snapshot());
    return () => this.listeners.delete(fn);
  }

  setTimeScale(s: number) { this.opts.timeScale = Math.max(0.1, Math.min(100, s)); }
  get timeScale() { return this.opts.timeScale; }

  addSink(sink: LocationSink) {
    this.sinks.set(sink.id, { sink, inflight: false, status: { id: sink.id, label: sink.label, ok: true, lastPushAt: null, error: null } });
    if (this.position && this.mode !== 'idle') this.pushSinks(true);
    this.emit();
  }

  async removeSink(id: string, clear = true) {
    const s = this.sinks.get(id);
    this.sinks.delete(id);
    if (s && clear) await s.sink.clear().catch(() => undefined);
    this.emit();
  }

  hasSink(id: string) { return this.sinks.has(id); }

  private begin(mode: SimMode, start: LatLng | null) {
    this.mode = mode;
    this.status = 'active';
    this.elapsed = 0;
    this.travelled = 0;
    this.startedAt = this.opts.now();
    this.trail = start ? [{ ...start }] : [];
    this.altitude = null;
    this.route = null; this.joystick = null; this.walk = null; this.flight = null; this.flightT = 0;
    this.extra = {};
  }

  /** Teleport: instant move. Keeps any position-based mode (joystick) in sync. */
  teleport(p: LatLng) {
    this.begin('teleport', p);
    this.position = { ...p };
    this.speed = 0;
    this.pushSinks(true);
    this.emit();
  }

  startRoute(points: LatLng[], options: RoutePlayerOptions) {
    if (points.length < 2) throw new Error('Route needs at least two points');
    this.begin('route', points[0]!);
    this.route = new RoutePlayer(points, options);
    const st = this.route.state();
    this.position = st.position;
    this.bearing = st.bearing;
    this.pushSinks(true);
    this.emit();
  }

  startJoystick(options: JoystickOptions, start?: LatLng) {
    const from = start ?? this.position;
    if (!from) throw new Error('Set a start position first');
    this.begin('joystick', from);
    this.joystick = new JoystickController(from, options);
    this.position = { ...from };
    this.pushSinks(true);
    this.emit();
  }

  get joystickController() { return this.joystick; }
  get routePlayer() { return this.route; }

  startWalk(area: WalkArea, options: WalkAroundOptions) {
    this.begin('walk', null);
    this.walk = new WalkAround(area, this.position, options);
    this.position = { ...this.walk.position };
    this.trail = [{ ...this.position }];
    this.pushSinks(true);
    this.emit();
  }

  startFlight(plan: FlightPlan) {
    this.begin('flight', plan.from);
    this.flight = plan;
    const st = plan.at(0);
    this.position = st.position; this.altitude = st.altitudeM; this.bearing = st.bearing;
    this.pushSinks(true);
    this.emit();
  }

  pause() { if (this.status === 'active' && this.mode !== 'teleport') { this.status = 'paused'; this.speed = 0; this.emit(); } }
  resume() { if (this.status === 'paused') { this.status = 'active'; this.emit(); } }

  /** Stop motion but keep the last simulated position on sinks. */
  stop() {
    if (this.mode === 'idle') return;
    this.route = null; this.joystick = null; this.walk = null; this.flight = null;
    this.mode = this.position ? 'teleport' : 'idle';
    this.status = this.position ? 'active' : 'idle';
    this.speed = 0;
    this.emit();
  }

  restart() {
    if (this.route) { this.route.restart(); this.travelled = 0; this.elapsed = 0; this.trail = []; this.status = 'active'; }
    if (this.flight) { this.flightT = 0; this.elapsed = 0; this.trail = []; this.status = 'active'; }
    this.emit();
  }

  reverse() { this.route?.reverseDirection(); this.emit(); }

  /**
   * Reset Location: stop everything, clear every device sink (end developer simulation),
   * verify results and report per-target outcome.
   */
  async reset(timeoutMs = 10_000): Promise<ResetReport> {
    this.route = null; this.joystick = null; this.walk = null; this.flight = null;
    this.mode = 'idle'; this.status = 'idle'; this.position = null; this.speed = 0; this.trail = []; this.startedAt = null; this.altitude = null;
    const results = await Promise.all([...this.sinks.values()].map(async ({ sink, status }) => {
      try {
        await withTimeout(sink.clear(), timeoutMs);
        status.ok = true; status.error = null;
        return { id: sink.id, label: sink.label, ok: true };
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        status.ok = false; status.error = msg;
        return { id: sink.id, label: sink.label, ok: false, error: msg };
      }
    }));
    this.emit();
    return { ok: results.every((r) => r.ok), results, at: this.opts.now() };
  }

  tick(realDt: number) {
    if (this.status !== 'active' || this.mode === 'idle' || this.mode === 'teleport') return;
    const dt = Math.min(realDt, 1) * this.opts.timeScale;
    this.elapsed += dt;
    const prev = this.position;
    if (this.route) {
      const st = this.route.step(dt);
      this.position = st.position; this.bearing = st.bearing; this.speed = st.speed; this.travelled = st.totalTravelled;
      this.extra = { totalM: this.route.length, remainingM: st.remaining, etaSec: st.etaSec / this.opts.timeScale, progress: st.progress, phase: st.phase === 'finished' ? null : st.phase, lap: st.lap };
      if (st.phase === 'finished') { this.status = 'finished'; this.speed = 0; }
    } else if (this.joystick) {
      const st = this.joystick.step(dt);
      this.position = st.position; this.bearing = st.heading; this.speed = st.speed; this.travelled = this.joystick.travelled;
    } else if (this.walk) {
      const st = this.walk.step(dt);
      this.position = st.position; this.bearing = st.heading; this.speed = st.speed; this.travelled = st.travelled;
      if (st.finished) { this.status = 'finished'; this.speed = 0; }
      this.extra = { etaSec: this.walk.opts.durationSec ? Math.max(0, this.walk.opts.durationSec - st.elapsed) / this.opts.timeScale : null, progress: this.walk.opts.durationSec ? st.elapsed / this.walk.opts.durationSec : null };
    } else if (this.flight) {
      this.flightT += dt;
      const st = this.flight.at(this.flightT);
      this.position = st.position; this.bearing = st.bearing; this.speed = st.speedMs; this.altitude = st.altitudeM; this.travelled = st.distanceDone;
      this.extra = { totalM: this.flight.distanceM, remainingM: this.flight.distanceM - st.distanceDone, etaSec: st.remainingSec / this.opts.timeScale, progress: st.progress, phase: st.phase };
      if (st.phase === 'arrived') { this.status = 'finished'; this.speed = 0; }
    }
    if (this.position && prev && distance(prev, this.position) > 0.5) {
      const last = this.trail[this.trail.length - 1];
      if (!last || distance(last, this.position) > 2) this.trail.push({ ...this.position });
      if (this.trail.length > 10_000) this.trail.splice(0, 1000);
    }
    this.pushSinks(this.status === 'finished');
    this.emit();
  }

  private pushSinks(force: boolean) {
    if (!this.position) return;
    const now = this.opts.now();
    if (!force && now - this.lastSinkPush < this.opts.sinkIntervalMs) return;
    this.lastSinkPush = now;
    const fix: SimFix = { ...this.position, bearing: this.bearing, speedMs: this.speed, altitudeM: this.altitude ?? undefined, timestamp: now };
    for (const entry of this.sinks.values()) {
      if (entry.inflight && !force) continue; // drop frames for slow devices instead of queueing
      entry.inflight = true;
      entry.sink.push(fix).then(
        () => { entry.status.ok = true; entry.status.error = null; entry.status.lastPushAt = this.opts.now(); },
        (e: unknown) => { entry.status.ok = false; entry.status.error = e instanceof Error ? e.message : String(e); },
      ).finally(() => { entry.inflight = false; this.emit(); });
    }
  }

  snapshot(): SimSnapshot {
    return {
      mode: this.mode,
      status: this.status,
      position: this.position ? { ...this.position } : null,
      bearing: this.bearing,
      speedMs: this.speed,
      altitudeM: this.altitude,
      travelledM: this.travelled,
      totalM: null, remainingM: null, etaSec: null, progress: null, phase: null, lap: 0,
      ...this.extra,
      elapsedSec: this.elapsed,
      startedAt: this.startedAt,
      trail: this.trail,
      sinks: [...this.sinks.values()].map((s) => ({ ...s.status })),
    };
  }

  private emit() {
    const s = this.snapshot();
    for (const l of this.listeners) l(s);
  }
}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`Timed out after ${ms} ms`)), ms);
    p.then((v) => { clearTimeout(t); resolve(v); }, (e) => { clearTimeout(t); reject(e); });
  });
}
