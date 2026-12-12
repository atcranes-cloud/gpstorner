import { describe, expect, it } from 'vitest';
import { RoutePlayer, destination, distance, kmhToMs, speedForDuration, routeToXcodeGpx } from '../src';

const A = { lat: 50.0755, lng: 14.4378 };
const B = destination(A, 90, 1000); // 1 km east

function run(p: RoutePlayer, maxSec: number, dt = 0.1) {
  let t = 0, st = p.state();
  while (st.phase !== 'finished' && t < maxSec) { st = p.step(dt); t += dt; }
  return { st, t };
}

describe('RoutePlayer', () => {
  it('walks 1 km at 5 km/h in ≈ 720 s (+accel)', () => {
    const p = new RoutePlayer([A, B], { speed: kmhToMs(5), accel: 0.5 });
    const { st, t } = run(p, 2000);
    expect(st.phase).toBe('finished');
    expect(t).toBeGreaterThan(719);
    expect(t).toBeLessThan(730);
    expect(distance(st.position, B)).toBeLessThan(0.5);
  });
  it('never exceeds cruise speed and accelerates smoothly', () => {
    const p = new RoutePlayer([A, B], { speed: 10, accel: 1 });
    let max = 0, prev = 0, maxJump = 0;
    for (let i = 0; i < 300; i++) { const s = p.step(0.1); max = Math.max(max, s.speed); maxJump = Math.max(maxJump, Math.abs(s.speed - prev)); prev = s.speed; }
    expect(max).toBeLessThanOrEqual(10 + 1e-9);
    expect(maxJump).toBeLessThanOrEqual(0.4 + 1e-9);
  });
  it('dwells at stops', () => {
    const p = new RoutePlayer([A, B], { speed: 10, accel: Infinity, stops: [{ atDistance: 500, dwellSec: 30 }] });
    const { t } = run(p, 1000);
    expect(t).toBeGreaterThan(129);
    expect(t).toBeLessThan(132);
  });
  it('reports remaining distance and progress', () => {
    const p = new RoutePlayer([A, B], { speed: 10, accel: Infinity });
    const s = p.step(50);
    expect(s.progress).toBeCloseTo(0.5, 2);
    expect(s.remaining).toBeCloseTo(500, -1);
    expect(s.etaSec).toBeCloseTo(50, 0);
  });
  it('round trip returns to start', () => {
    const p = new RoutePlayer([A, B], { speed: 10, accel: Infinity, roundTrip: true });
    const { st, t } = run(p, 1000);
    expect(t).toBeCloseTo(200, 0);
    expect(distance(st.position, A)).toBeLessThan(0.5);
  });
  it('loop keeps going', () => {
    const p = new RoutePlayer([A, B], { speed: 10, accel: Infinity, loop: true });
    const s = p.step(350);
    expect(s.phase).toBe('moving');
    expect(s.lap).toBe(3);
  });
  it('reverse option starts at the end', () => {
    const p = new RoutePlayer([A, B], { speed: 10, accel: Infinity, reverse: true });
    expect(distance(p.state().position, B)).toBeLessThan(0.5);
    const { st } = run(p, 1000);
    expect(distance(st.position, A)).toBeLessThan(0.5);
  });
  it('reverseDirection mid-way heads back', () => {
    const p = new RoutePlayer([A, B], { speed: 10, accel: Infinity });
    p.step(30);
    p.reverseDirection();
    const { st } = run(p, 1000);
    expect(distance(st.position, A)).toBeLessThan(0.5);
  });
  it('speedForDuration', () => {
    expect(speedForDuration(1000, 200, 100)).toBe(10);
    expect(() => speedForDuration(1000, 50, 100)).toThrow();
  });
  it('xcode gpx has timed waypoints', () => {
    const gpx = routeToXcodeGpx([A, B], { speed: 10, accel: Infinity }, 10);
    const n = (gpx.match(/<wpt /g) ?? []).length;
    expect(n).toBe(11);
    expect(gpx).toContain('<time>2026-01-01T00:01:40.000Z</time>');
  });
});
