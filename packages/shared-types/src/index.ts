/** Shared domain types – re-exported from the engine so every app uses one definition. */
export type { LatLng, SavedPlace, SavedRoute, Waypoint, HistoryEntry, Schedule, TravelMode, SimSnapshot, SimFix, SimMode, SimStatus, Airport } from '@gpstorner/simulation-engine';

/** Bridge (local helper) wire protocol – see apps/bridge/README.md */
export type DeviceKind = 'ios-device' | 'ios-simulator' | 'android-device' | 'android-emulator';
export type DeviceState = 'connected' | 'disconnected' | 'connecting' | 'simulation-active' | 'simulation-paused' | 'permission-required' | 'unsupported' | 'error';
export interface BridgeDevice {
  id: string;
  name: string;
  model: string;
  os: string;
  osVersion: string;
  kind: DeviceKind;
  connection: 'usb' | 'network' | 'local' | 'unknown';
  state: DeviceState;
  capabilities: { setLocation: boolean; clearLocation: boolean; gpxReplay: boolean };
  /** human readable reason when state is permission-required / unsupported / error */
  detail?: string;
  simulated?: { lat: number; lng: number; at: number } | null;
  lastSync?: number | null;
  /** which bridge backend controls it: ios (Xcode) | ios-helper (no Xcode) | android */
  driver?: string;
}
export interface BridgeInfo { name: 'gpstorner-bridge'; version: string; platform: string; tools: Record<string, { available: boolean; version?: string; detail?: string }> }
