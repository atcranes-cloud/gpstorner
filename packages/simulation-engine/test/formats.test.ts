// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { importText, exportData, parseCsv, sanitizePlace, type SavedPlace } from '../src';

const place = sanitizePlace({ lat: 50.087, lng: 14.421, name: 'Old Town <b>"Square"</b>', folder: 'Prague' })!;
const track = { name: 'Walk & talk', points: [{ lat: 50, lng: 14 }, { lat: 50.001, lng: 14.001 }] };

describe('formats round trip', () => {
  for (const fmt of ['gpx', 'kml', 'geojson', 'json'] as const) {
    it(fmt, () => {
      const { text, ext } = exportData(fmt, { places: [place], tracks: [track] });
      const r = importText(`x.${ext}`, text);
      expect(r.places).toHaveLength(1);
      expect(r.places[0]!.name).toBe(place.name);
      expect(r.places[0]!.lat).toBeCloseTo(50.087, 5);
      expect(r.tracks).toHaveLength(1);
      expect(r.tracks[0]!.points).toHaveLength(2);
    });
  }
  it('csv', () => {
    const { text } = exportData('csv', { places: [place, { ...place, name: '=HYPERLINK("x")' }], tracks: [] });
    expect(text).toContain(`"'=HYPERLINK(""x"")"`); // formula injection neutralised
    const r = importText('x.csv', text);
    expect(r.places).toHaveLength(2);
    expect(r.places[0]!.name).toBe(place.name);
  });
  it('csv with semicolons and quotes', () => {
    expect(parseCsv('a;b\r\n"x;1";"he said ""hi"""\n')).toEqual([['a', 'b'], ['x;1', 'he said "hi"']]);
  });
});

describe('import safety', () => {
  it('rejects XML entities (XXE / billion laughs)', () => {
    const evil = `<?xml version="1.0"?><!DOCTYPE gpx [<!ENTITY a "aaaa">]><gpx><wpt lat="1" lon="1"><name>&a;</name></wpt></gpx>`;
    expect(() => importText('e.gpx', evil)).toThrow(/entities/);
  });
  it('skips out-of-range coordinates', () => {
    const r = importText('x.geojson', JSON.stringify({ type: 'FeatureCollection', features: [{ type: 'Feature', properties: { name: 'bad' }, geometry: { type: 'Point', coordinates: [500, 99] } }] }));
    expect(r.places).toHaveLength(0);
    expect(r.warnings.length).toBeGreaterThan(0);
  });
  it('sanitizes icons, colors and ids', () => {
    const p = sanitizePlace({ lat: 1, lng: 1, icon: 'javascript:alert(1)', color: 'red;background:url(x)', id: '"><img>' } as Partial<SavedPlace> & { lat: number; lng: number })!;
    expect(p.icon).toBe('map-pin');
    expect(p.color).toBe('#4285FF');
    expect(p.id).toMatch(/^p_/);
  });
  it('rejects unknown formats', () => {
    expect(() => importText('x.exe', 'MZ')).toThrow();
  });
});
