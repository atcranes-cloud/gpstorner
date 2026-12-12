import { nextRun, type Schedule } from '@gpstorner/simulation-engine';
import { useApp } from '../store/app';
import { startRouteFromSaved, teleportTo, tr } from './actions';

/**
 * In-page scheduler. Checks every 10 s whether a schedule's run time passed since the last check.
 * Honest limitation: runs only while this page (or the desktop app) is open.
 */
let lastCheck = Date.now();
let timer: ReturnType<typeof setInterval> | null = null;

export function runSchedule(s: Schedule) {
  const app = useApp.getState();
  try {
    if (s.target.kind === 'route') {
      const target = s.target;
      const r = app.routes.find((x) => x.id === target.routeId);
      if (!r) throw new Error('Route no longer exists');
      startRouteFromSaved(r);
    } else {
      const target = s.target;
      const p = app.places.find((x) => x.id === target.placeId);
      if (!p) throw new Error('Place no longer exists');
      teleportTo(p, p.name);
    }
    app.logScheduleRun({ scheduleId: s.id, name: s.name, at: Date.now(), ok: true, message: 'Started' });
    app.addHistory({ kind: 'schedule', label: s.name, lat: 0, lng: 0, target: 'Scheduler' });
    app.toast('info', tr('sched.ran', { name: s.name }));
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    app.logScheduleRun({ scheduleId: s.id, name: s.name, at: Date.now(), ok: false, message: msg });
    app.toast('error', `${s.name}: ${msg}`);
  }
  if (s.repeat === 'once') app.upsertSchedule({ ...s, enabled: false });
}

export function startScheduler() {
  if (timer) return;
  timer = setInterval(() => {
    const now = Date.now();
    const due = useApp.getState().schedules.filter((s) => {
      const n = nextRun(s, new Date(lastCheck));
      return n && n.getTime() <= now;
    });
    lastCheck = now;
    // Conflict resolution: if several are due at once, the earliest created wins (one simulation at a time).
    if (due.length) runSchedule(due[0]!);
    for (const s of due.slice(1)) useApp.getState().logScheduleRun({ scheduleId: s.id, name: s.name, at: now, ok: false, message: 'Skipped – conflicts with another schedule' });
  }, 10_000);
}
