/**
 * Map source configuration. All sources are free & keyless; each lists its licence/attribution
 * and is shown to users in Settings → Privacy & data providers.
 */
export interface BasemapDef {
  id: 'light' | 'dark' | 'satellite';
  label: { en: string; cs: string };
  /** MapLibre style URL or inline style */
  style: string | Record<string, unknown>;
  attribution: string;
  provider: string;
}

const SATELLITE_STYLE = {
  version: 8,
  glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
  sources: {
    s2: {
      type: 'raster',
      tiles: ['https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2020_3857/default/g/{z}/{y}/{x}.jpg'],
      tileSize: 256,
      maxzoom: 15,
      attribution: '<a href="https://s2maps.eu" target="_blank" rel="noopener">Sentinel-2 cloudless – s2maps.eu</a> by EOX IT Services GmbH (contains modified Copernicus Sentinel data 2020)',
    },
  },
  layers: [{ id: 's2', type: 'raster', source: 's2' }],
};

export function basemaps(env: Record<string, string | undefined> = {}): BasemapDef[] {
  return [
    { id: 'dark', label: { en: 'Dark', cs: 'Tmavá' }, style: env.VITE_MAP_STYLE_DARK || 'https://tiles.openfreemap.org/styles/dark', attribution: '© OpenStreetMap contributors, OpenFreeMap, OpenMapTiles', provider: 'OpenFreeMap' },
    { id: 'light', label: { en: 'Light', cs: 'Světlá' }, style: env.VITE_MAP_STYLE_LIGHT || 'https://tiles.openfreemap.org/styles/liberty', attribution: '© OpenStreetMap contributors, OpenFreeMap, OpenMapTiles', provider: 'OpenFreeMap' },
    { id: 'satellite', label: { en: 'Satellite', cs: 'Satelitní' }, style: SATELLITE_STYLE, attribution: 'Sentinel-2 cloudless 2020 © EOX (CC BY-NC-SA 4.0)', provider: 'EOX s2maps' },
  ];
}

/** Hosts the web app is allowed to contact – used to build the Content-Security-Policy. */
export const CONNECT_HOSTS = [
  'https://tiles.openfreemap.org',
  'https://tiles.maps.eox.at',
  'https://photon.komoot.io',
  'https://nominatim.openstreetmap.org',
  'https://routing.openstreetmap.de',
  'http://127.0.0.1:7420',
  'http://localhost:7420',
  'ws://127.0.0.1:7420',
];
