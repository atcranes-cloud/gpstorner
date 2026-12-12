import { useMemo, useState } from 'react';
import { Plus, Trash2, Play, AlertTriangle, CheckCircle2, XCircle } from 'lucide-react';
import { findConflicts, nextRun, runsBetween, uid, isValidTimeZone, polylineLength, type Schedule } from '@gpstorner/simulation-engine';
import { useApp } from '../store/app';
import { useT, useLang } from '../i18n';
import { Field, Modal, PanelHeader, Toggle, Empty } from '../components/ui';
import { runSchedule } from '../lib/scheduler-runner';

const localTz = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
const ZONES: string[] = (() => { try { return (Intl as unknown as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf?.('timeZone') ?? []; } catch { return []; } })();

export function SchedulesPanel() {
  const t = useT();
  const lang = useLang();
  const schedules = useApp((s) => s.schedules);
  const routes = useApp((s) => s.routes);
  const places = useApp((s) => s.places);
  const log = useApp((s) => s.scheduleLog);
  const [edit, setEdit] = useState<Schedule | null>(null);
  const now = new Date();
  const conflicts = useMemo(() => findConflicts(schedules, new Date()), [schedules]);
  const dayNames = t('sched.days').split(',');
  const fmt = (d: Date) => d.toLocaleString(lang, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

  const week = useMemo(() => {
    const start = new Date(); start.setHours(0, 0, 0, 0);
    return Array.from({ length: 7 }, (_, i) => {
      const from = new Date(start.getTime() + i * 86400000), to = new Date(from.getTime() + 86400000);
      return { day: from, runs: schedules.flatMap((s) => runsBetween(s, from, to).map((at) => ({ s, at }))).sort((a, b) => a.at.getTime() - b.at.getTime()) };
    });
  }, [schedules]);

  const newSchedule = (): Schedule | null => {
    const r = routes[0], p = places[0];
    if (!r && !p) return null;
    return { id: uid('s_'), name: '', enabled: true, time: '08:00', repeat: 'daily', days: [1, 2, 3, 4, 5], timeZone: localTz(), target: r ? { kind: 'route', routeId: r.id } : { kind: 'teleport', placeId: p!.id }, durationSec: 3600 };
  };

  return (
    <div>
      <PanelHeader title={t('sched.title')} hint={t('sched.hint')} actions={<button className="btn btn-sm btn-primary" disabled={!routes.length && !places.length} onClick={() => setEdit(newSchedule())} title={!routes.length && !places.length ? t('sched.needTarget') : ''}><Plus size={14} />{t('sched.new')}</button>} />
      <div className="mb-3 flex items-center gap-2 text-[12px] text-success"><span className="h-2 w-2 animate-pulse rounded-full bg-success" />{t('sched.engineActive')}</div>
      {!routes.length && !places.length && <div className="mb-3 text-[12.5px] text-muted">{t('sched.needTarget')}</div>}
      {schedules.length === 0 ? <Empty text={t('common.none')} /> : (
        <ul className="space-y-2">
          {schedules.map((s) => {
            const n = nextRun(s, now);
            const c = conflicts.find((x) => x.a === s.id || x.b === s.id);
            const other = c ? schedules.find((x) => x.id === (c.a === s.id ? c.b : c.a)) : null;
            return (
              <li key={s.id} className="card p-3">
                <div className="flex items-center gap-2">
                  <button className="min-w-0 flex-1 text-left" onClick={() => setEdit(s)}>
                    <div className="truncate text-[13.5px] font-medium">{s.name || '—'}</div>
                    <div className="text-[11.5px] text-muted">{s.time} · {s.repeat === 'once' ? `${t('sched.once')} ${s.date ?? ''}` : s.repeat === 'daily' ? t('sched.daily') : (s.days ?? []).map((d) => dayNames[d]).join(' ')} · {s.timeZone}</div>
                  </button>
                  <button className="btn btn-ghost btn-icon btn-sm" onClick={() => runSchedule(s)} aria-label={t('common.start')} title={t('common.start')}><Play size={14} /></button>
                  <button role="switch" aria-checked={s.enabled} aria-label={t('sched.enabled')} onClick={() => useApp.getState().upsertSchedule({ ...s, enabled: !s.enabled })} className={`relative h-[20px] w-[34px] rounded-full ${s.enabled ? 'bg-success' : 'bg-border'}`}><span className={`absolute left-0 top-[2px] h-4 w-4 rounded-full bg-white transition-transform ${s.enabled ? 'translate-x-[16px]' : 'translate-x-[2px]'}`} /></button>
                </div>
                <div className="mt-1.5 text-[11.5px]">{n ? <span className="text-fg">{t('sched.next', { time: fmt(n) })}</span> : <span className="text-muted">{t('sched.noNext')}</span>}</div>
                {c && other && <div className="mt-1 flex items-center gap-1.5 text-[11.5px] text-warning"><AlertTriangle size={12} />{t('sched.conflict', { other: other.name || '—', time: fmt(c.at) })}</div>}
              </li>
            );
          })}
        </ul>
      )}

      <div className="label mt-5">{t('sched.calendar')}</div>
      <div className="grid grid-cols-7 gap-1" data-testid="calendar">
        {week.map((d) => (
          <div key={d.day.toISOString()} className="min-h-[64px] rounded-lg border border-border bg-bg p-1">
            <div className="text-center text-[10px] text-muted">{dayNames[d.day.getDay()]} {d.day.getDate()}</div>
            {d.runs.slice(0, 3).map((r) => <div key={r.s.id + r.at.toISOString()} className="mt-0.5 truncate rounded bg-accent/15 px-1 text-[9.5px] text-accent" title={r.s.name}>{r.at.toLocaleTimeString(lang, { hour: '2-digit', minute: '2-digit' })}</div>)}
            {d.runs.length > 3 && <div className="text-center text-[9px] text-muted">+{d.runs.length - 3}</div>}
          </div>
        ))}
      </div>

      <div className="label mt-5">{t('sched.log')}</div>
      {log.length === 0 ? <Empty text={t('common.none')} /> : (
        <ul className="space-y-1">{log.slice(0, 20).map((r) => (
          <li key={r.id} className="flex items-center gap-2 text-[12px]">{r.ok ? <CheckCircle2 size={13} className="text-success" /> : <XCircle size={13} className="text-danger" />}<span className="flex-1 truncate">{r.name} – {r.message}</span><span className="text-muted">{new Date(r.at).toLocaleString(lang, { dateStyle: 'short', timeStyle: 'short' })}</span></li>
        ))}</ul>
      )}

      <ScheduleEditor value={edit} onClose={() => setEdit(null)} />
    </div>
  );
}

function ScheduleEditor({ value, onClose }: { value: Schedule | null; onClose: () => void }) {
  const t = useT();
  const routes = useApp((s) => s.routes);
  const places = useApp((s) => s.places);
  const [s, setS] = useState<Schedule | null>(null);
  if (value && (!s || s.id !== value.id)) setS(value);
  if (!value && s) setS(null);
  const dayNames = t('sched.days').split(',');
  const valid = s && /^([01]\d|2[0-3]):[0-5]\d$/.test(s.time) && isValidTimeZone(s.timeZone) && (s.repeat !== 'once' || !!s.date) && (s.repeat !== 'weekly' || (s.days?.length ?? 0) > 0);
  return (
    <Modal open={!!value} title={t('sched.new')} onClose={onClose}>
      {s && (
        <div className="space-y-3">
          <Field label={t('sched.name')}><input className="input" maxLength={80} value={s.name} onChange={(e) => setS({ ...s, name: e.target.value })} /></Field>
          <Field label={t('sched.what')}>
            <select className="input" value={`${s.target.kind}:${s.target.kind === 'route' ? s.target.routeId : s.target.placeId}`} onChange={(e) => { const [k, id] = e.target.value.split(':'); const r = routes.find((x) => x.id === id); setS({ ...s, target: k === 'route' ? { kind: 'route', routeId: id! } : { kind: 'teleport', placeId: id! }, durationSec: r ? Math.round(polylineLength(r.geometry) / (r.speedKmh / 3.6)) : 60 }); }}>
              {routes.length > 0 && <optgroup label={t('sched.route')}>{routes.map((r) => <option key={r.id} value={`route:${r.id}`}>{r.name}</option>)}</optgroup>}
              {places.length > 0 && <optgroup label={t('sched.place')}>{places.map((p) => <option key={p.id} value={`teleport:${p.id}`}>{p.name}</option>)}</optgroup>}
            </select>
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label={t('sched.time')}><input type="time" className="input" value={s.time} onChange={(e) => setS({ ...s, time: e.target.value })} /></Field>
            <Field label={t('sched.repeat')}>
              <select className="input" value={s.repeat} onChange={(e) => setS({ ...s, repeat: e.target.value as Schedule['repeat'] })}>
                <option value="once">{t('sched.once')}</option><option value="daily">{t('sched.daily')}</option><option value="weekly">{t('sched.weekly')}</option>
              </select>
            </Field>
          </div>
          {s.repeat === 'once' && <Field label={t('sched.date')}><input type="date" className="input" value={s.date ?? ''} onChange={(e) => setS({ ...s, date: e.target.value })} /></Field>}
          {s.repeat === 'weekly' && (
            <div className="flex gap-1">{[1, 2, 3, 4, 5, 6, 0].map((d) => { const on = s.days?.includes(d); return <button key={d} aria-pressed={on} className={`btn btn-sm flex-1 !px-0 ${on ? '!border-accent text-accent' : ''}`} onClick={() => setS({ ...s, days: on ? s.days!.filter((x) => x !== d) : [...(s.days ?? []), d] })}>{dayNames[d]}</button>; })}</div>
          )}
          <Field label={t('sched.tz')}>
            <input className="input" list="gt-tz" value={s.timeZone} onChange={(e) => setS({ ...s, timeZone: e.target.value })} aria-invalid={!isValidTimeZone(s.timeZone)} />
            <datalist id="gt-tz">{ZONES.map((z) => <option key={z} value={z} />)}</datalist>
          </Field>
          <Toggle label={t('sched.enabled')} checked={s.enabled} onChange={(v) => setS({ ...s, enabled: v })} />
          <div className="flex justify-between gap-2 pt-1">
            <button className="btn btn-danger" onClick={() => { useApp.getState().removeSchedule(s.id); onClose(); }}><Trash2 size={14} /></button>
            <div className="flex gap-2"><button className="btn" onClick={onClose}>{t('common.cancel')}</button><button className="btn btn-primary" disabled={!valid} onClick={() => { useApp.getState().upsertSchedule({ ...s, name: s.name.trim() || s.time }); onClose(); }}>{t('common.save')}</button></div>
          </div>
        </div>
      )}
    </Modal>
  );
}
