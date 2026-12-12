import { describe, expect, it } from 'vitest';
import { JoystickController, keysToInput, WalkAround, isInsideArea, FlightPlan, distance, searchAirports, bearing } from '../src';

const C = { lat: 50.0755, lng: 14.4378 };

describe('Joystick', () => {
  it('moves north at full deflection at max speed', () => {
    const j = new JoystickController(C, { maxSpeed: 10, accel: Infinity });
    j.setInput(0, 1);
    for (let i = 0; i < 100; i++) j.step(0.1);
    expect(distance(C, j.position)).toBeCloseTo(100, 0);
    expect(bearing(C, j.position)).toBeCloseTo(0, 1);
  });
  it('360° heading from input', () => {
    const j = new JoystickController(C, { maxSpeed: 1 });
    j.setInput(-1, 0); j.step(0.1);
    expect(j.heading).toBeCloseTo(270);
    j.setInput(1, -1); j.step(0.1);
    expect(j.heading).toBeCloseTo(135);
  });
  it('dead zone stops, auto-move continues', () => {
    const j = new JoystickController(C, { maxSpeed: 5, accel: Infinity });
    j.setInput(0.02, 0.02); j.step(1);
    expect(j.speed).toBe(0);
    j.setInput(1, 0); j.step(1); j.autoMove = true; j.release(); j.step(1);
    expect(j.speed).toBeCloseTo(5);
  });
  it('direction lock keeps heading', () => {
    const j = new JoystickController(C, { maxSpeed: 5 });
    j.setInput(1, 0); j.step(0.1); j.locked = true; j.setInput(0, 1); j.step(0.1);
    expect(j.heading).toBeCloseTo(90);
  });
  it('WASD/arrows mapping normalizes diagonals', () => {
    const v = keysToInput(new Set(['w', 'ArrowRight']));
    expect(v.x).toBeCloseTo(Math.SQRT1_2); expect(v.y).toBeCloseTo(Math.SQRT1_2);
  });
});

describe('WalkAround', () => {
  it('never leaves a circle', () => {
    const area = { kind: 'circle' as const, center: C, radiusM: 150 };
    const w = new WalkAround(area, C, { speed: 3, seed: 42 });
    for (let i = 0; i < 3000; i++) { w.step(0.5); expect(isInsideArea(w.position, area)).toBe(true); }
    expect(w.travelled).toBeGreaterThan(4000);
  });
  it('never leaves a concave (L-shaped) polygon', () => {
    const ring = [
      { lat: 50.0, lng: 14.0 }, { lat: 50.0, lng: 14.004 }, { lat: 50.001, lng: 14.004 },
      { lat: 50.001, lng: 14.001 }, { lat: 50.003, lng: 14.001 }, { lat: 50.003, lng: 14.0 },
    ];
    const area = { kind: 'polygon' as const, ring };
    const w = new WalkAround(area, null, { speed: 5, seed: 7 });
    for (let i = 0; i < 2000; i++) { w.step(0.5); expect(isInsideArea(w.position, area)).toBe(true); }
  });
  it('stops after duration', () => {
    const w = new WalkAround({ kind: 'circle', center: C, radiusM: 100 }, C, { speed: 1, durationSec: 10, seed: 1 });
    for (let i = 0; i < 30; i++) w.step(1);
    expect(w.finished).toBe(true);
    expect(w.elapsed).toBeCloseTo(10);
  });
});

describe('Flight', () => {
  const PRG = { lat: 50.1008, lng: 14.26, elevationM: 380 };
  const JFK = { lat: 40.6413, lng: -73.7781, elevationM: 4 };
  it('PRG–JFK plausible duration and phases', () => {
    const f = new FlightPlan(PRG, JFK);
    expect(f.distanceM / 1000).toBeGreaterThan(6500);
    expect(f.durationSec / 3600).toBeGreaterThan(7.5);
    expect(f.durationSec / 3600).toBeLessThan(9.5);
    expect(f.at(10).phase).toBe('takeoff');
    expect(f.at(f.durationSec / 2).phase).toBe('cruise');
    expect(f.at(f.durationSec / 2).altitudeM).toBe(11000);
    expect(f.at(f.durationSec + 1).phase).toBe('arrived');
    expect(distance(f.at(f.durationSec + 1).position, JFK)).toBeLessThan(1);
  });
  it('altitude never negative and continuous', () => {
    const f = new FlightPlan(PRG, JFK);
    let prev = f.at(0).altitudeM;
    for (let t = 0; t < f.durationSec; t += 10) {
      const a = f.at(t).altitudeM;
      expect(a).toBeGreaterThanOrEqual(0);
      expect(Math.abs(a - prev)).toBeLessThan(200);
      prev = a;
    }
  });
  it('short hop lowers cruise altitude', () => {
    const f = new FlightPlan({ lat: 50.1, lng: 14.26 }, { lat: 49.15, lng: 16.69 }); // PRG–BRQ
    expect(f.cruiseAltitudeM).toBeLessThan(11000);
    expect(f.durationSec / 60).toBeGreaterThan(20);
    expect(f.durationSec / 60).toBeLessThan(60);
  });
  it('rejects too-close airports', () => {
    expect(() => new FlightPlan({ lat: 0, lng: 0 }, { lat: 0, lng: 0.01 })).toThrow();
  });
  it('search by IATA ranks exact match first', () => {
    const list = [{ iata: 'PRG', name: 'Václav Havel Airport Prague', city: 'Prague', country: 'CZ', lat: 0, lng: 0 }, { iata: 'PRA', name: 'Paraná', city: 'Paraná', country: 'AR', lat: 0, lng: 0 }];
    expect(searchAirports(list, 'prg')[0]!.iata).toBe('PRG');
    expect(searchAirports(list, 'prague')[0]!.iata).toBe('PRG');
  });
});
