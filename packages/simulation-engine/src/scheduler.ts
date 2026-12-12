/** Scheduling helpers. All schedules are evaluated in their own IANA time zone. */
export interface Schedule {
  id: string;
  name: string;
  enabled: boolean;
  /** "HH:MM" local time in `timeZone` */
  time: string;
  /** 'once' uses `date`; 'daily'; 'weekly' uses `days` (0 = Sunday … 6 = Saturday) */
  repeat: 'once' | 'daily' | 'weekly';
  date?: string; // YYYY-MM-DD for 'once'
  days?: number[];
  timeZone: string;
  /** what to run */
  target: { kind: 'route'; routeId: string } | { kind: 'teleport'; placeId: string };
  /** expected run time in seconds, used for conflict detection */
  durationSec: number;
}

interface ZonedParts { year: number; month: number; day: number; hour: number; minute: number; second: number; weekday: number }

const WEEKDAYS: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

export function zonedParts(date: Date, timeZone: string): ZonedParts {
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', weekday: 'short',
  });
  const p: Record<string, string> = {};
  for (const part of fmt.formatToParts(date)) p[part.type] = part.value;
  return { year: +p.year!, month: +p.month!, day: +p.day!, hour: +p.hour!, minute: +p.minute!, second: +p.second!, weekday: WEEKDAYS[p.weekday!] ?? 0 };
}

/** Convert a wall-clock time in a time zone to a UTC Date (handles DST by iteration). */
export function zonedToUtc(year: number, month: number, day: number, hour: number, minute: number, timeZone: string): Date {
  let guess = Date.UTC(year, month - 1, day, hour, minute);
  for (let i = 0; i < 3; i++) {
    const p = zonedParts(new Date(guess), timeZone);
    const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute);
    const diff = Date.UTC(year, month - 1, day, hour, minute) - asUtc;
    if (diff === 0) break;
    guess += diff;
  }
  return new Date(guess);
}

export function isValidTimeZone(tz: string): boolean {
  try { new Intl.DateTimeFormat('en-US', { timeZone: tz }); return true; } catch { return false; }
}

export function parseHHMM(s: string): { h: number; m: number } | null {
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(s);
  return m ? { h: +m[1]!, m: +m[2]! } : null;
}

/** Next run strictly after `from`, or null if none (disabled / past one-off). */
export function nextRun(s: Schedule, from: Date): Date | null {
  if (!s.enabled) return null;
  const hm = parseHHMM(s.time);
  if (!hm || !isValidTimeZone(s.timeZone)) return null;
  if (s.repeat === 'once') {
    if (!s.date) return null;
    const [y, mo, d] = s.date.split('-').map(Number);
    const at = zonedToUtc(y!, mo!, d!, hm.h, hm.m, s.timeZone);
    return at > from ? at : null;
  }
  const start = zonedParts(from, s.timeZone);
  for (let i = 0; i < 8; i++) {
    const base = new Date(Date.UTC(start.year, start.month - 1, start.day + i));
    const weekday = base.getUTCDay();
    if (s.repeat === 'weekly' && !(s.days ?? []).includes(weekday)) continue;
    const at = zonedToUtc(base.getUTCFullYear(), base.getUTCMonth() + 1, base.getUTCDate(), hm.h, hm.m, s.timeZone);
    if (at > from) return at;
  }
  return null;
}

/** All runs in [from, to). */
export function runsBetween(s: Schedule, from: Date, to: Date, max = 500): Date[] {
  const out: Date[] = [];
  let cursor = new Date(from.getTime() - 1);
  while (out.length < max) {
    const n = nextRun(s, cursor);
    if (!n || n >= to) break;
    out.push(n);
    cursor = n;
  }
  return out;
}

export interface Conflict { a: string; b: string; at: Date }

/** Detect overlapping run windows between enabled schedules within the next `days` days. */
export function findConflicts(schedules: readonly Schedule[], from: Date, days = 7): Conflict[] {
  const to = new Date(from.getTime() + days * 86_400_000);
  const windows = schedules.filter((s) => s.enabled).flatMap((s) => runsBetween(s, from, to).map((t) => ({ id: s.id, start: t.getTime(), end: t.getTime() + Math.max(60, s.durationSec) * 1000 })));
  windows.sort((x, y) => x.start - y.start);
  const out: Conflict[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < windows.length; i++) {
    for (let j = i + 1; j < windows.length && windows[j]!.start < windows[i]!.end; j++) {
      const a = windows[i]!, b = windows[j]!;
      if (a.id === b.id) continue;
      const key = [a.id, b.id].sort().join('|') + b.start;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ a: a.id, b: b.id, at: new Date(b.start) });
    }
  }
  return out;
}
