import { useSyncExternalStore } from 'react';
import { SimulationEngine, type SimSnapshot } from '@gpstorner/simulation-engine';

/** Single engine instance for the whole app, driven by requestAnimationFrame (and a timer fallback when hidden). */
export const engine = new SimulationEngine({ sinkIntervalMs: 1000 });

let snapshot: SimSnapshot = engine.snapshot();
const listeners = new Set<() => void>();
engine.subscribe((s) => { snapshot = s; listeners.forEach((l) => l()); });

export function useSim(): SimSnapshot {
  return useSyncExternalStore((cb) => { listeners.add(cb); return () => listeners.delete(cb); }, () => snapshot, () => snapshot);
}

let last = 0;
let running = false;
function frame(t: number) {
  if (!running) return;
  const dt = last ? (t - last) / 1000 : 0;
  last = t;
  if (dt > 0) engine.tick(dt);
  requestAnimationFrame(frame);
}
let lastTimer = 0;
export function startDriver() {
  if (running) return;
  running = true;
  requestAnimationFrame(frame);
  // rAF stops in background tabs; keep simulation time consistent with a coarse timer.
  setInterval(() => {
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
      const now = performance.now();
      const dt = lastTimer ? (now - lastTimer) / 1000 : 1;
      lastTimer = now;
      last = 0;
      engine.tick(Math.min(dt, 1));
    } else lastTimer = 0;
  }, 1000);
}
