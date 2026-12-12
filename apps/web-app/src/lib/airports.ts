import type { Airport } from '@gpstorner/simulation-engine';

let cache: Promise<Airport[]> | null = null;
/** Lazy-loads the bundled OurAirports subset (public domain), ~4k airports with IATA codes. */
export function loadAirports(): Promise<Airport[]> {
  if (!cache) {
    cache = fetch(`${import.meta.env.BASE_URL}data/airports.json`)
      .then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json() as Promise<[string, string, string, string, string, number, number, number][]>; })
      .then((rows) => rows.map(([iata, icao, name, city, country, lat, lng, elevationM]) => ({ iata, icao, name, city, country, lat, lng, elevationM })))
      .catch((e) => { cache = null; throw e; });
  }
  return cache;
}
