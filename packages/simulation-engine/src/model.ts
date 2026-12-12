import type { LatLng } from './geo';
import type { TravelMode } from './profiles';

export interface SavedPlace {
  id: string;
  name: string;
  lat: number;
  lng: number;
  /** lucide icon name from a fixed allow-list */
  icon: string;
  color: string;
  folder: string;
  favorite: boolean;
  note?: string;
  createdAt: number;
}

export interface Waypoint extends LatLng {
  name?: string;
  /** dwell time at this waypoint (s) */
  dwellSec?: number;
}

export interface SavedRoute {
  id: string;
  name: string;
  mode: TravelMode;
  waypoints: Waypoint[];
  /** densified geometry (road-snapped or straight) */
  geometry: LatLng[];
  speedKmh: number;
  loop: boolean;
  roundTrip: boolean;
  favorite: boolean;
  folder: string;
  createdAt: number;
}

export interface HistoryEntry {
  id: string;
  kind: 'teleport' | 'route' | 'joystick' | 'walk' | 'flight' | 'reset' | 'schedule';
  label: string;
  lat: number;
  lng: number;
  at: number;
  target: string; // environment, e.g. "In-app" or device name
}

export const PLACE_ICONS = ['map-pin', 'home', 'briefcase', 'star', 'heart', 'flag', 'coffee', 'building', 'plane', 'mountain', 'tree-pine', 'graduation-cap', 'shopping-bag', 'dumbbell', 'utensils', 'camera'] as const;
export const PLACE_COLORS = ['#4285FF', '#30D158', '#FF453A', '#FF9F0A', '#BF5AF2', '#64D2FF', '#FFD60A', '#A1A7B3'] as const;

export function uid(prefix = ''): string {
  const c = globalThis.crypto;
  if (c?.randomUUID) return prefix + c.randomUUID();
  return prefix + Math.random().toString(36).slice(2) + Date.now().toString(36);
}

/** Sanitize free text coming from imports / user input (length + control chars). Rendering is always text-only (no innerHTML). */
export function cleanText(s: unknown, max = 200): string {
  if (typeof s !== 'string') return '';
  // eslint-disable-next-line no-control-regex
  return s.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);
}

export function sanitizePlace(raw: Partial<SavedPlace> & LatLng): SavedPlace | null {
  const lat = Number(raw.lat), lng = Number(raw.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  return {
    id: typeof raw.id === 'string' && /^[\w-]{1,64}$/.test(raw.id) ? raw.id : uid('p_'),
    name: cleanText(raw.name) || `${lat.toFixed(5)}, ${lng.toFixed(5)}`,
    lat, lng,
    icon: (PLACE_ICONS as readonly string[]).includes(raw.icon ?? '') ? raw.icon! : 'map-pin',
    color: /^#[0-9a-fA-F]{6}$/.test(raw.color ?? '') ? raw.color! : PLACE_COLORS[0],
    folder: cleanText(raw.folder, 60),
    favorite: Boolean(raw.favorite),
    note: cleanText(raw.note, 1000) || undefined,
    createdAt: Number.isFinite(raw.createdAt) ? Number(raw.createdAt) : Date.now(),
  };
}
