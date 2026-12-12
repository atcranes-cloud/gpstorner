import { describe, expect, it, vi } from 'vitest';
import { nextRun, findConflicts, zonedToUtc, SimulationEngine, destination, type Schedule, type LocationSink } from '../src';

const base: Schedule = { id: 'a', name: 'A', enabled: true, time: '08:30', repeat: 'daily', timeZone: 'Europe/Prague', target: { kind: 'route', routeId: 'r' }, durationSec: 3600 };

describe('scheduler', () => {
  it('daily next run in Prague winter time (UTC+1)', () => {
    const n = nextRun(base, new Date('2026-12-12T10:00:00Z'))!;
    expect(n.toISOString()).toBe('2026-12-13T07:30:00.000Z');
  });
  it('handles DST (summer UTC+2)', () => {
    const n = nextRun(base, new Date('2026-07-01T00:00:00Z'))!;
    expect(n.toISOString()).toBe('2026-07-01T06:30:00.000Z');
  });
  it('weekly on selected days', () => {
    const s: Schedule = { ...base, repeat: 'weekly', days: [1] }; // Mondays
    const n = nextRun(s, new Date('2026-12-12T10:00:00Z'))!; // Saturday
    expect(n.toISOString()).toBe('2026-12-14T07:30:00.000Z');
  });
  it('once in the past → null; disabled → null', () => {
    expect(nextRun({ ...base, repeat: 'once', date: '2026-01-01' }, new Date('2026-12-12T00:00:00Z'))).toBeNull();
    expect(nextRun({ ...base, enabled: false }, new Date())).toBeNull();
  });
  it('different time zone', () => {
    const n = nextRun({ ...base, timeZone: 'America/New_York' }, new Date('2026-12-12T10:00:00Z'))!;
    expect(n.toISOString()).toBe('2026-12-12T13:30:00.000Z');
  });
  it('zonedToUtc', () => {
    expect(zonedToUtc(2026, 3, 29, 12, 0, 'Europe/Prague').toISOString()).toBe('2026-03-29T10:00:00.000Z');
  });
  it('detects overlapping schedules', () => {
    const b: Schedule = { ...base, id: 'b', time: '09:00' };
    const c: Schedule = { ...base, id: 'c', time: '12:00' };
    const conflicts = findConflicts([base, b, c], new Date('2026-12-12T00:00:00Z'), 2);
    expect(conflicts.length).toBe(2);
    expect(conflicts.every((x) => [x.a, x.b].sort().join() === 'a,b')).toBe(true);
  });
});

describe('SimulationEngine', () => {
  const A = { lat: 50, lng: 14 };
  const mkSink = (fail = false) => {
    const pushes: unknown[] = [];
    const sink: LocationSink & { pushes: unknown[]; cleared: number } = {
      id: 's', label: 'Test device', pushes, cleared: 0,
      push: async (f) => { if (fail) throw new Error('Device disconnected'); pushes.push(f); },
      clear: async () => { if (fail) throw new Error('Device disconnected'); sink.cleared++; },
    };
    return sink;
  };
  it('teleport pushes immediately to sinks', async () => {
    const e = new SimulationEngine();
    const s = mkSink();
    e.addSink(s);
    e.teleport(A);
    await Promise.resolve();
    expect(s.pushes.length).toBe(1);
    expect(e.snapshot().mode).toBe('teleport');
  });
  it('route runs, pauses, resumes, finishes', () => {
    let now = 0;
    const e = new SimulationEngine({ now: () => now });
    e.startRoute([A, destination(A, 0, 100)], { speed: 10, accel: Infinity });
    e.tick(1); now += 1000;
    expect(e.snapshot().travelledM).toBeCloseTo(10);
    e.pause(); e.tick(1);
    expect(e.snapshot().travelledM).toBeCloseTo(10);
    e.resume();
    for (let i = 0; i < 20; i++) { e.tick(1); now += 1000; }
    expect(e.snapshot().status).toBe('finished');
  });
  it('time scale speeds up playback', () => {
    const e = new SimulationEngine({ timeScale: 10 });
    e.startRoute([A, destination(A, 0, 1000)], { speed: 10, accel: Infinity });
    e.tick(1);
    expect(e.snapshot().travelledM).toBeCloseTo(100);
  });
  it('reset clears sinks and reports errors truthfully', async () => {
    const e = new SimulationEngine();
    const ok = mkSink();
    const bad = { ...mkSink(true), id: 'bad', label: 'Broken' };
    e.addSink(ok); e.addSink(bad);
    e.teleport(A);
    const r = await e.reset();
    expect(r.ok).toBe(false);
    expect(r.results.find((x) => x.id === 's')!.ok).toBe(true);
    expect(r.results.find((x) => x.id === 'bad')!.error).toBe('Device disconnected');
    expect(ok.cleared).toBe(1);
    expect(e.snapshot().mode).toBe('idle');
    expect(e.snapshot().position).toBeNull();
  });
  it('reset times out on hung device', async () => {
    vi.useFakeTimers();
    const e = new SimulationEngine();
    e.addSink({ id: 'h', label: 'Hung', push: async () => {}, clear: () => new Promise(() => {}) });
    const p = e.reset(500);
    await vi.advanceTimersByTimeAsync(600);
    const r = await p;
    expect(r.results[0]!.error).toMatch(/Timed out/);
    vi.useRealTimers();
  });
  it('sink push throttled during motion', async () => {
    let now = 0;
    const e = new SimulationEngine({ now: () => now, sinkIntervalMs: 1000 });
    const s = mkSink();
    e.addSink(s);
    e.startRoute([A, destination(A, 0, 1000)], { speed: 1, accel: Infinity });
    for (let i = 0; i < 50; i++) { now += 100; e.tick(0.1); await Promise.resolve(); await Promise.resolve(); }
    expect(s.pushes.length).toBeGreaterThanOrEqual(5);
    expect(s.pushes.length).toBeLessThanOrEqual(7);
  });
});
