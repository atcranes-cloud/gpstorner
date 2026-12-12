import { create } from 'zustand';
import type { BridgeDevice, BridgeInfo } from '@gpstorner/shared-types';
import { BridgeClient, BridgeSink } from './client';
import { engine } from '../sim/engine';
import { useApp } from '../store/app';

interface BridgeState {
  status: 'disconnected' | 'connecting' | 'connected' | 'error';
  error: string | null;
  info: BridgeInfo | null;
  devices: BridgeDevice[];
  active: Set<string>;
  lastSync: number | null;
  client: BridgeClient | null;
  connect(): Promise<void>;
  disconnect(): Promise<void>;
  refresh(): Promise<void>;
  toggleDevice(id: string): Promise<void>;
}

let poll: ReturnType<typeof setInterval> | null = null;

export const useBridge = create<BridgeState>()((set, get) => ({
  status: 'disconnected', error: null, info: null, devices: [], active: new Set(), lastSync: null, client: null,
  async connect() {
    const { bridgeUrl, bridgeToken } = useApp.getState().settings;
    set({ status: 'connecting', error: null });
    try {
      const client = new BridgeClient(bridgeUrl, bridgeToken.trim());
      const info = await client.info();
      set({ client, info, status: 'connected' });
      await get().refresh();
      if (poll) clearInterval(poll);
      poll = setInterval(() => void get().refresh(), 5000);
    } catch (e) {
      set({ status: 'error', error: e instanceof Error ? e.message : String(e), client: null });
    }
  },
  async disconnect() {
    if (poll) clearInterval(poll);
    poll = null;
    for (const id of get().active) await engine.removeSink(`bridge:${id}`, true);
    set({ status: 'disconnected', client: null, devices: [], active: new Set(), info: null });
  },
  async refresh() {
    const c = get().client;
    if (!c) return;
    try {
      const devices = await c.devices();
      // A device that vanished must not stay "active" – remove its sink without pretending it was cleared.
      const ids = new Set(devices.filter((d) => d.state !== 'disconnected').map((d) => d.id));
      const active = new Set([...get().active].filter((id) => ids.has(id)));
      for (const id of get().active) if (!active.has(id)) await engine.removeSink(`bridge:${id}`, false);
      set({ devices, active, lastSync: Date.now(), status: 'connected', error: null });
    } catch (e) {
      set({ status: 'error', error: e instanceof Error ? e.message : String(e) });
    }
  },
  async toggleDevice(id) {
    const { client, devices, active } = get();
    const d = devices.find((x) => x.id === id);
    if (!client || !d) return;
    const next = new Set(active);
    if (active.has(id)) {
      next.delete(id);
      await engine.removeSink(`bridge:${id}`, true);
    } else {
      next.add(id);
      engine.addSink(new BridgeSink(client, d));
    }
    set({ active: next });
  },
}));
