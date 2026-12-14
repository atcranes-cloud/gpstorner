import type { BridgeDevice, BridgeInfo } from '@gpstorner/shared-types';
import type { LocationSink, SimFix } from '@gpstorner/simulation-engine';

export interface BridgeDiagnostics {
  version: string; platform: string; path: string; devicesFound: number;
  devices: { name: string; kind: string; state: string; detail?: string }[];
  drivers?: Record<string, unknown>;
  checks: { label: string; command: string; exit: number; missing: boolean; stdout: string; stderr: string }[];
}

export interface IosHelperStatus { installed: boolean; installing: boolean; step: string | null; error: string | null; version: string | null; dir: string }

export class BridgeError extends Error {
  constructor(message: string, readonly status?: number) { super(message); }
}

/** HTTP client for the local GPSTorner Bridge (apps/bridge). */
export class BridgeClient {
  constructor(readonly baseUrl: string, private token: string) {}

  private async req<T>(path: string, init: RequestInit = {}): Promise<T> {
    let res: Response;
    try {
      res = await fetch(this.baseUrl.replace(/\/$/, '') + path, {
        ...init,
        headers: { 'Content-Type': 'application/json', 'X-GPSTorner-Token': this.token, ...(init.headers ?? {}) },
        signal: init.signal ?? AbortSignal.timeout(15_000),
      });
    } catch (e) {
      throw new BridgeError(e instanceof Error && e.name === 'TimeoutError' ? 'Bridge did not respond (timeout)' : 'Bridge unreachable – is it running?');
    }
    const body = (await res.json().catch(() => ({}))) as { error?: string } & T;
    if (!res.ok) throw new BridgeError(body.error ?? `HTTP ${res.status}`, res.status);
    return body;
  }

  ping() { return this.req<{ name: string; version: string }>('/api/ping'); }
  info() { return this.req<BridgeInfo>('/api/info'); }
  devices() { return this.req<{ devices: BridgeDevice[] }>('/api/devices').then((r) => r.devices); }
  setLocation(id: string, lat: number, lng: number) { return this.req<{ ok: true; verified: boolean }>(`/api/devices/${encodeURIComponent(id)}/location`, { method: 'POST', body: JSON.stringify({ lat, lng }), signal: AbortSignal.timeout(200_000) }); }
  stopAll(timeoutMs = 5000) { return this.req<{ ok: boolean; results: { id: string; ok: boolean; error?: string }[] }>('/api/stop-all', { method: 'POST', signal: AbortSignal.timeout(timeoutMs) }); }
  diagnostics() { return this.req<BridgeDiagnostics>('/api/diagnostics', { signal: AbortSignal.timeout(120_000) }); }
  /** Ask the bridge to open one of a fixed set of pages (App Store Xcode, Android tools, docs). */
  open(target: 'xcode' | 'platform-tools' | 'docs') { return this.req<{ ok: boolean; url: string }>('/api/open', { method: 'POST', body: JSON.stringify({ target }) }); }
  iosHelper() { return this.req<IosHelperStatus>('/api/ios-helper'); }
  installIosHelper() { return this.req<{ started: boolean; status: IosHelperStatus }>('/api/ios-helper/install', { method: 'POST' }); }
  revealDeveloperMode(id: string) { return this.req<{ ok: true }>(`/api/devices/${encodeURIComponent(id)}/reveal-developer-mode`, { method: 'POST', signal: AbortSignal.timeout(60_000) }); }
  clearLocation(id: string) { return this.req<{ ok: true }>(`/api/devices/${encodeURIComponent(id)}/location`, { method: 'DELETE', signal: AbortSignal.timeout(120_000) }); }
}

/** Engine sink that forwards fixes to one device through the Bridge. */
export class BridgeSink implements LocationSink {
  readonly id: string;
  constructor(private client: BridgeClient, readonly device: BridgeDevice) {
    this.id = `bridge:${device.id}`;
  }
  get label() { return this.device.name; }
  async push(fix: SimFix) { await this.client.setLocation(this.device.id, fix.lat, fix.lng); }
  async clear() { await this.client.clearLocation(this.device.id); }
}
