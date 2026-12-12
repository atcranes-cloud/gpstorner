import { describe, expect, it } from 'vitest';
import { bearing, destination, distance, interpolateGreatCircle, MeasuredPath, parseCoordinates, pointInPolygon, normalizeLng, formatDuration } from '../src';

const PRG = { lat: 50.0755, lng: 14.4378 };
const BRNO = { lat: 49.1951, lng: 16.6068 };
const JFK = { lat: 40.6413, lng: -73.7781 };
const LHR = { lat: 51.47, lng: -0.4543 };

describe('geo', () => {
  it('haversine: Prague–Brno ≈ 185 km', () => {
    expect(distance(PRG, BRNO) / 1000).toBeGreaterThan(183);
    expect(distance(PRG, BRNO) / 1000).toBeLessThan(187);
  });
  it('haversine: LHR–JFK ≈ 5555 km', () => {
    expect(Math.abs(distance(LHR, JFK) / 1000 - 5555)).toBeLessThan(15);
  });
  it('bearing east along equator is 90°', () => {
    expect(bearing({ lat: 0, lng: 0 }, { lat: 0, lng: 1 })).toBeCloseTo(90, 6);
  });
  it('destination round-trips with distance/bearing', () => {
    const d = destination(PRG, 37, 12_345);
    expect(distance(PRG, d)).toBeCloseTo(12_345, 3);
    expect(bearing(PRG, d)).toBeCloseTo(37, 3);
  });
  it('great circle midpoint is equidistant', () => {
    const m = interpolateGreatCircle(LHR, JFK, 0.5);
    expect(Math.abs(distance(LHR, m) - distance(m, JFK))).toBeLessThan(1);
  });
  it('normalizes longitude across antimeridian', () => {
    expect(normalizeLng(190)).toBeCloseTo(-170);
    expect(normalizeLng(-190)).toBeCloseTo(170);
    expect(destination({ lat: 0, lng: 179.99 }, 90, 5000).lng).toBeLessThan(-179);
  });
  it('MeasuredPath interpolates by distance', () => {
    const p = new MeasuredPath([PRG, BRNO]);
    const half = p.at(p.length / 2).point;
    expect(Math.abs(distance(PRG, half) - p.length / 2)).toBeLessThan(200);
  });
  it('point in polygon', () => {
    const sq = [{ lat: 0, lng: 0 }, { lat: 0, lng: 1 }, { lat: 1, lng: 1 }, { lat: 1, lng: 0 }];
    expect(pointInPolygon({ lat: 0.5, lng: 0.5 }, sq)).toBe(true);
    expect(pointInPolygon({ lat: 1.5, lng: 0.5 }, sq)).toBe(false);
  });
  it.each([
    ['50.0875, 14.4213', 50.0875, 14.4213],
    ['50.0875 14.4213', 50.0875, 14.4213],
    ['-33.8688, 151.2093', -33.8688, 151.2093],
    ['N 50.0875 E 14.4213', 50.0875, 14.4213],
    ['40.7128 S 74.006 W', -40.7128, -74.006],
    [`50°5'15"N 14°25'17"E`, 50.0875, 14.42139],
  ])('parses coordinates %s', (s, lat, lng) => {
    const p = parseCoordinates(s)!;
    expect(p.lat).toBeCloseTo(lat, 3);
    expect(p.lng).toBeCloseTo(lng, 3);
  });
  it.each(['', 'hello', '91, 0', '0, 181', '1,2,3', '<script>'])('rejects invalid coordinates %s', (s) => {
    expect(parseCoordinates(s)).toBeNull();
  });
  it('formats duration', () => {
    expect(formatDuration(65)).toBe('1:05');
    expect(formatDuration(3725)).toBe('1:02:05');
  });
});
