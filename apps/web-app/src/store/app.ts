import { create } from 'zustand';
import { createKV, KEYS } from '@gpstorner/storage';
import { DEFAULT_SERVICES, type ServiceConfig } from '@gpstorner/routing';
import { uid, type HistoryEntry, type SavedPlace, type SavedRoute, type Schedule, type LatLng } from '@gpstorner/simulation-engine';

export type Section = 'dashboard' | 'map' | 'teleport' | 'routes' | 'joystick' | 'walk' | 'flight' | 'saved' | 'schedules' | 'devices' | 'history' | 'settings';
export type Basemap = 'dark' | 'light' | 'satellite';

export interface Settings {
  language: 'auto' | 'en' | 'cs';
  theme: 'dark' | 'light' | 'system';
  basemap: Basemap;
  units: 'metric' | 'imperial';
  confirmTeleport: boolean;
  services: ServiceConfig;
  bridgeUrl: string;
  bridgeToken: string;
  haptics: boolean;
  showSaved: boolean;
}

export interface ScheduleRun { id: string; scheduleId: string; name: string; at: number; ok: boolean; message: string }
export interface SearchHistoryItem { label: string; lat: number; lng: number; at: number }
export interface Toast { id: string; kind: 'info' | 'success' | 'error'; text: string }

const defaultSettings: Settings = {
  language: 'auto',
  theme: 'dark',
  basemap: 'dark',
  units: 'metric',
  confirmTeleport: false,
  services: DEFAULT_SERVICES,
  // The local build (BASE=/) is served by the Bridge itself → same origin.
  bridgeUrl: (import.meta.env?.VITE_BRIDGE_URL as string | undefined) ?? (typeof location !== 'undefined' && import.meta.env.BASE_URL === '/' && /^(127\.0\.0\.1|localhost)$/.test(location.hostname) && location.port !== '5173' ? location.origin : 'http://127.0.0.1:7420'),
  bridgeToken: '',
  haptics: true,
  showSaved: true,
};

interface UiState {
  section: Section;
  sidebarOpen: boolean;
  panelOpen: boolean;
  bottomOpen: boolean;
  /** preview target for teleport */
  preview: (LatLng & { label?: string }) | null;
  /** waypoints being edited in route mode */
  draftRoute: { waypoints: (LatLng & { dwellSec?: number; name?: string })[]; geometry: LatLng[] | null; provider: string | null; loading: boolean; error: string | null };
  walkArea: { kind: 'circle'; center: LatLng | null; radiusM: number } | { kind: 'polygon'; ring: LatLng[] };
  flight: { from: string | null; to: string | null };
  mapCenterRequest: { center: LatLng; zoom?: number; bbox?: [number, number, number, number]; nonce: number } | null;
  toasts: Toast[];
}

interface DataState {
  loaded: boolean;
  persistent: boolean;
  settings: Settings;
  places: SavedPlace[];
  routes: SavedRoute[];
  history: HistoryEntry[];
  schedules: Schedule[];
  scheduleLog: ScheduleRun[];
  searchHistory: SearchHistoryItem[];
}

interface Actions {
  load(): Promise<void>;
  setSection(s: Section): void;
  toggle(k: 'sidebarOpen' | 'panelOpen' | 'bottomOpen', v?: boolean): void;
  setPreview(p: UiState['preview']): void;
  setDraft(d: Partial<UiState['draftRoute']>): void;
  setWalkArea(a: UiState['walkArea']): void;
  setFlight(f: Partial<UiState['flight']>): void;
  flyTo(center: LatLng, zoom?: number, bbox?: [number, number, number, number]): void;
  updateSettings(p: Partial<Settings>): void;
  upsertPlace(p: SavedPlace): void;
  removePlaces(ids: string[]): void;
  updatePlaces(ids: string[], patch: Partial<SavedPlace>): void;
  upsertRoute(r: SavedRoute): void;
  removeRoutes(ids: string[]): void;
  addHistory(h: Omit<HistoryEntry, 'id' | 'at'>): void;
  clearHistory(): void;
  upsertSchedule(s: Schedule): void;
  removeSchedule(id: string): void;
  logScheduleRun(r: Omit<ScheduleRun, 'id'>): void;
  addSearch(i: Omit<SearchHistoryItem, 'at'>): void;
  clearSearch(): void;
  toast(kind: Toast['kind'], text: string): void;
  dismissToast(id: string): void;
  wipeAll(): Promise<void>;
}

export type AppState = UiState & DataState & Actions;

export const kv = createKV();

function persist<K extends keyof DataState>(key: string, value: DataState[K]) {
  kv.set(key, value).catch((e) => console.warn('[GPSTorner] storage write failed', e));
}

export const useApp = create<AppState>()((set, get) => ({
  section: 'teleport',
  sidebarOpen: true,
  panelOpen: true,
  bottomOpen: true,
  preview: null,
  draftRoute: { waypoints: [], geometry: null, provider: null, loading: false, error: null },
  walkArea: { kind: 'circle', center: null, radiusM: 200 },
  flight: { from: null, to: null },
  mapCenterRequest: null,
  toasts: [],
  loaded: false,
  persistent: kv.persistent,
  settings: defaultSettings,
  places: [],
  routes: [],
  history: [],
  schedules: [],
  scheduleLog: [],
  searchHistory: [],

  async load() {
    const [settings, places, routes, history, schedules, scheduleLog, searchHistory] = await Promise.all([
      kv.get<Partial<Settings>>(KEYS.settings), kv.get<SavedPlace[]>(KEYS.places), kv.get<SavedRoute[]>(KEYS.routes), kv.get<HistoryEntry[]>(KEYS.history),
      kv.get<Schedule[]>(KEYS.schedules), kv.get<ScheduleRun[]>(KEYS.scheduleLog), kv.get<SearchHistoryItem[]>(KEYS.searchHistory),
    ]).catch(() => [undefined, undefined, undefined, undefined, undefined, undefined, undefined] as const);
    set({
      loaded: true,
      settings: { ...defaultSettings, ...(settings ?? {}), services: { ...DEFAULT_SERVICES, ...(settings?.services ?? {}), osrm: { ...DEFAULT_SERVICES.osrm, ...(settings?.services?.osrm ?? {}) } } },
      places: places ?? [], routes: routes ?? [], history: history ?? [], schedules: schedules ?? [], scheduleLog: scheduleLog ?? [], searchHistory: searchHistory ?? [],
    });
  },
  setSection(section) {
    set({ section, panelOpen: section === 'map' ? get().panelOpen : true });
  },
  toggle(k, v) { set({ [k]: v ?? !get()[k] } as Partial<UiState>); },
  setPreview(preview) { set({ preview }); },
  setDraft(d) { set({ draftRoute: { ...get().draftRoute, ...d } }); },
  setWalkArea(walkArea) { set({ walkArea }); },
  setFlight(f) { set({ flight: { ...get().flight, ...f } }); },
  flyTo(center, zoom, bbox) { set({ mapCenterRequest: { center, zoom, bbox, nonce: Math.random() } }); },
  updateSettings(p) { const settings = { ...get().settings, ...p }; set({ settings }); persist(KEYS.settings, settings); },
  upsertPlace(p) { const places = [p, ...get().places.filter((x) => x.id !== p.id)]; set({ places }); persist(KEYS.places, places); },
  removePlaces(ids) { const s = new Set(ids); const places = get().places.filter((x) => !s.has(x.id)); set({ places }); persist(KEYS.places, places); },
  updatePlaces(ids, patch) { const s = new Set(ids); const places = get().places.map((x) => (s.has(x.id) ? { ...x, ...patch, id: x.id } : x)); set({ places }); persist(KEYS.places, places); },
  upsertRoute(r) { const routes = [r, ...get().routes.filter((x) => x.id !== r.id)]; set({ routes }); persist(KEYS.routes, routes); },
  removeRoutes(ids) { const s = new Set(ids); const routes = get().routes.filter((x) => !s.has(x.id)); set({ routes }); persist(KEYS.routes, routes); },
  addHistory(h) { const history = [{ ...h, id: uid('h_'), at: Date.now() }, ...get().history].slice(0, 500); set({ history }); persist(KEYS.history, history); },
  clearHistory() { set({ history: [] }); persist(KEYS.history, []); },
  upsertSchedule(s) { const schedules = [...get().schedules.filter((x) => x.id !== s.id), s]; set({ schedules }); persist(KEYS.schedules, schedules); },
  removeSchedule(id) { const schedules = get().schedules.filter((x) => x.id !== id); set({ schedules }); persist(KEYS.schedules, schedules); },
  logScheduleRun(r) { const scheduleLog = [{ ...r, id: uid('r_') }, ...get().scheduleLog].slice(0, 200); set({ scheduleLog }); persist(KEYS.scheduleLog, scheduleLog); },
  addSearch(i) {
    const searchHistory = [{ ...i, at: Date.now() }, ...get().searchHistory.filter((x) => x.label !== i.label)].slice(0, 15);
    set({ searchHistory }); persist(KEYS.searchHistory, searchHistory);
  },
  clearSearch() { set({ searchHistory: [] }); persist(KEYS.searchHistory, []); },
  toast(kind, text) {
    const id = uid('t_');
    set({ toasts: [...get().toasts.slice(-3), { id, kind, text }] });
    setTimeout(() => get().dismissToast(id), kind === 'error' ? 7000 : 3500);
  },
  dismissToast(id) { set({ toasts: get().toasts.filter((t) => t.id !== id) }); },
  async wipeAll() {
    await kv.clear();
    try { localStorage.clear(); sessionStorage.clear(); } catch { /* ignore */ }
    set({ settings: defaultSettings, places: [], routes: [], history: [], schedules: [], scheduleLog: [], searchHistory: [], preview: null });
  },
}));
