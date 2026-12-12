import { describe, expect, it, vi } from 'vitest';
import { fetchOsrmRoute, photonSuggest, DEFAULT_SERVICES } from '../src';

const ok = (body: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status }));

describe('OSRM client', () => {
  it('builds a correct request and parses geometry', async () => {
    const f = vi.fn(() => ok({ code: 'Ok', routes: [{ distance: 1234, duration: 100, geometry: { coordinates: [[14, 50], [14.1, 50.1]] } }] }));
    const r = await fetchOsrmRoute('foot', [{ lat: 50, lng: 14 }, { lat: 50.1, lng: 14.1 }], DEFAULT_SERVICES, f as unknown as typeof fetch);
    expect((f.mock.calls[0] as unknown as [string])[0]).toBe('https://routing.openstreetmap.de/routed-foot/route/v1/driving/14.000000,50.000000;14.100000,50.100000?overview=full&geometries=geojson&steps=false');
    expect(r.geometry).toEqual([{ lat: 50, lng: 14 }, { lat: 50.1, lng: 14.1 }]);
    expect(r.distanceM).toBe(1234);
  });
  it('reports NoRoute and rate limits clearly', async () => {
    await expect(fetchOsrmRoute('car', [{ lat: 0, lng: 0 }, { lat: 1, lng: 1 }], DEFAULT_SERVICES, (() => ok({ code: 'NoRoute' })) as unknown as typeof fetch)).rejects.toThrow('No route');
    await expect(fetchOsrmRoute('car', [{ lat: 0, lng: 0 }, { lat: 1, lng: 1 }], DEFAULT_SERVICES, (() => ok({}, 429)) as unknown as typeof fetch)).rejects.toThrow('rate limit');
  });
  it('refuses non-https custom servers', async () => {
    await expect(fetchOsrmRoute('car', [{ lat: 0, lng: 0 }, { lat: 1, lng: 1 }], { ...DEFAULT_SERVICES, osrm: { ...DEFAULT_SERVICES.osrm, car: 'http://evil.example' } }, fetch)).rejects.toThrow('HTTPS');
  });
});

describe('Photon', () => {
  it('maps features and caches', async () => {
    const f = vi.fn(() => ok({ features: [{ geometry: { coordinates: [14.42, 50.08] }, properties: { name: 'Prague', country: 'Czechia', type: 'city', osm_id: 1, osm_type: 'R' } }] }));
    const a = await photonSuggest('Prague', { lang: 'cs' }, DEFAULT_SERVICES, f as unknown as typeof fetch);
    const b = await photonSuggest('Prague', { lang: 'cs' }, DEFAULT_SERVICES, f as unknown as typeof fetch);
    expect(a[0]!.label).toBe('Prague');
    expect(a[0]!.lat).toBe(50.08);
    expect(b).toBe(a);
    expect(f).toHaveBeenCalledTimes(1);
    expect((f.mock.calls[0] as unknown as [string])[0]).toContain('lang=default');
  });
});
