import { useEffect, useRef, useState } from 'react';
import { Play, Pause, Square, RotateCcw, ArrowLeftRight, Trash2, X, ChevronUp, ChevronDown, Save, FileDown, Loader2, Footprints, PersonStanding, Bike, Car, Navigation2, Plane, SlidersHorizontal } from 'lucide-react';
import { PROFILES, polylineLength, routeToXcodeGpx, kmhToMs, uid, greatCirclePath, type TravelMode, type LatLng } from '@gpstorner/simulation-engine';
import { fetchOsrmRoute } from '@gpstorner/routing';
import { useApp } from '../store/app';
import { engine, useSim } from '../sim/engine';
import { useT, useLang } from '../i18n';
import { downloadText, useFormat } from '../lib/format';
import { startRouteFromSaved } from '../lib/actions';
import { Field, PanelHeader, Toggle, Empty } from '../components/ui';

export const MODES: { id: TravelMode; icon: typeof Footprints }[] = [
  { id: 'walking', icon: Footprints }, { id: 'running', icon: PersonStanding }, { id: 'cycling', icon: Bike }, { id: 'driving', icon: Car },
  { id: 'direct', icon: Navigation2 }, { id: 'flying', icon: Plane }, { id: 'custom', icon: SlidersHorizontal },
];

export function SimControls() {
  const t = useT();
  const sim = useSim();
  const f = useFormat();
  if (sim.mode === 'idle' || sim.mode === 'teleport') return null;
  return (
    <div className="card space-y-3 p-3.5" data-testid="sim-controls">
      {sim.progress !== null && (
        <div>
          <div className="mb-1.5 flex justify-between text-[12px]"><span className="text-muted">{t('routes.progress')}</span><span className="tabular font-mono">{Math.round(sim.progress * 100)} %</span></div>
          <div className="h-1.5 overflow-hidden rounded-full bg-border" role="progressbar" aria-valuenow={Math.round(sim.progress * 100)} aria-valuemin={0} aria-valuemax={100}>
            <div className="h-full rounded-full bg-accent transition-[width] duration-300" style={{ width: `${sim.progress * 100}%` }} />
          </div>
        </div>
      )}
      <div className="grid grid-cols-3 gap-2 text-[12px]">
        <div><div className="text-muted">{t('routes.remaining')}</div><div className="tabular font-mono">{f.distance(sim.remainingM)}</div></div>
        <div><div className="text-muted">{t('routes.eta')}</div><div className="tabular font-mono">{sim.etaSec != null ? f.duration(sim.etaSec) : '–'}</div></div>
        <div><div className="text-muted">{t('bottom.speed')}</div><div className="tabular font-mono">{f.speed(sim.speedMs)}</div></div>
      </div>
      {sim.phase && <div className="text-[12px] text-muted">{t(`phase.${sim.phase}` as const)}{sim.lap > 0 ? ` · ${t('routes.lap', { n: sim.lap + 1 })}` : ''}</div>}
      <div className="flex flex-wrap gap-2">
        {sim.status === 'paused' ? (
          <button className="btn btn-sm btn-primary" onClick={() => engine.resume()}><Play size={14} />{t('common.resume')}</button>
        ) : sim.status === 'active' ? (
          <button className="btn btn-sm" onClick={() => engine.pause()}><Pause size={14} />{t('common.pause')}</button>
        ) : null}
        <button className="btn btn-sm" onClick={() => engine.stop()}><Square size={13} />{t('common.stop')}</button>
        {(sim.mode === 'route' || sim.mode === 'flight') && <button className="btn btn-sm" onClick={() => engine.restart()}><RotateCcw size={14} />{t('common.restart')}</button>}
        {sim.mode === 'route' && <button className="btn btn-sm" onClick={() => engine.reverse()}><ArrowLeftRight size={14} />{t('common.reverse')}</button>}
      </div>
      <TimeWarp />
    </div>
  );
}

export function TimeWarp() {
  const t = useT();
  const [v, setV] = useState(engine.timeScale);
  const opts = [1, 2, 5, 10, 50];
  return (
    <div>
      <div className="label">{t('routes.timeWarp')}</div>
      <div className="flex gap-1">
        {opts.map((o) => (
          <button key={o} className={`btn btn-sm flex-1 ${v === o ? '!border-accent text-accent' : ''}`} onClick={() => { engine.setTimeScale(o); setV(o); }} aria-pressed={v === o}>{o}×</button>
        ))}
      </div>
    </div>
  );
}

export function RoutesPanel() {
  const t = useT();
  const lang = useLang();
  const f = useFormat();
  const draft = useApp((s) => s.draftRoute);
  const setDraft = useApp((s) => s.setDraft);
  const services = useApp((s) => s.settings.services);
  const routes = useApp((s) => s.routes);
  const [mode, setMode] = useState<TravelMode>('walking');
  const [speed, setSpeed] = useState(PROFILES.walking.speedKmh);
  const [totalMin, setTotalMin] = useState<number | ''>('');
  const [loop, setLoop] = useState(false);
  const [roundTrip, setRoundTrip] = useState(false);
  const [startAt, setStartAt] = useState('');
  const [name, setName] = useState('');
  const pending = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [scheduled, setScheduled] = useState<number | null>(null);

  useEffect(() => () => { if (pending.current) clearTimeout(pending.current); }, []);

  // compute geometry when waypoints/mode change
  useEffect(() => {
    const wps = draft.waypoints;
    if (wps.length < 2 || draft.geometry) return;
    const prof = PROFILES[mode].routing;
    if (!prof) {
      const geo: LatLng[] = [];
      for (let i = 1; i < wps.length; i++) {
        const seg = greatCirclePath(wps[i - 1]!, wps[i]!, 32);
        geo.push(...(i === 1 ? seg : seg.slice(1)));
      }
      setDraft({ geometry: geo, provider: null, error: null, loading: false });
      return;
    }
    const ac = new AbortController();
    setDraft({ loading: true, error: null });
    const tm = setTimeout(() => {
      fetchOsrmRoute(prof, wps, services, fetch, ac.signal)
        .then((r) => setDraft({ geometry: r.geometry, provider: r.provider, loading: false }))
        .catch((e: Error) => {
          if (e.name === 'AbortError') return;
          useApp.getState().toast('error', t('err.routing', { msg: e.message }));
          setDraft({ geometry: [...wps], provider: null, loading: false, error: e.message });
        });
    }, 350);
    return () => { clearTimeout(tm); ac.abort(); };
  }, [draft.waypoints, draft.geometry, mode, services, setDraft, t]);

  const changeMode = (m: TravelMode) => { setMode(m); setSpeed(PROFILES[m].speedKmh); setDraft({ geometry: null }); };
  const wps = draft.waypoints;
  const length = draft.geometry ? polylineLength(draft.geometry) : wps.length > 1 ? polylineLength(wps) : 0;
  const dwellTotal = wps.slice(1, -1).reduce((s, w) => s + (w.dwellSec ?? 0), 0);
  const estSec = totalMin ? Number(totalMin) * 60 : length / kmhToMs(speed) + dwellTotal;
  const ready = wps.length >= 2 && !!draft.geometry && !draft.loading;

  const routeObj = () => ({ name: name.trim() || `${t(`travel.${mode}` as const)} · ${f.distance(length)}`, geometry: draft.geometry ?? wps, waypoints: wps, speedKmh: speed, loop, roundTrip, mode });

  const start = () => {
    if (!ready) return;
    const r = routeObj();
    const go = () => { startRouteFromSaved(r, { totalMin: totalMin ? Number(totalMin) : undefined }); setScheduled(null); };
    if (pending.current) clearTimeout(pending.current);
    if (startAt) {
      const at = new Date(startAt).getTime();
      if (at > Date.now()) { pending.current = setTimeout(go, at - Date.now()); setScheduled(at); return; }
    }
    go();
  };

  const move = (i: number, d: -1 | 1) => {
    const j = i + d;
    if (j < 0 || j >= wps.length) return;
    const n = [...wps];
    [n[i], n[j]] = [n[j]!, n[i]!];
    setDraft({ waypoints: n, geometry: null });
  };

  return (
    <div>
      <PanelHeader title={t('routes.title')} hint={t('routes.hint')} />
      <div className="space-y-4">
        <div>
          <div className="label">{t('routes.mode')}</div>
          <div className="grid grid-cols-4 gap-1.5" role="radiogroup" aria-label={t('routes.mode')}>
            {MODES.map((m) => (
              <button key={m.id} role="radio" aria-checked={mode === m.id} onClick={() => changeMode(m.id)} className={`flex flex-col items-center gap-1 rounded-xl border px-1 py-2 text-[11px] font-medium transition-colors ${mode === m.id ? 'border-accent bg-accent/10 text-fg' : 'border-border text-muted hover:text-fg'}`}>
                <m.icon size={16} />{t(`travel.${m.id}` as const)}
              </button>
            ))}
          </div>
        </div>

        <div>
          <div className="label flex justify-between"><span>{t('routes.points')} ({wps.length})</span>{wps.length > 0 && <button className="text-[11px] text-muted hover:text-danger" onClick={() => setDraft({ waypoints: [], geometry: null, provider: null })}>{t('routes.clear')}</button>}</div>
          {wps.length === 0 ? <Empty text={t('routes.hint')} /> : (
            <ol className="space-y-1.5" data-testid="waypoints">
              {wps.map((w, i) => {
                const isStop = i > 0 && i < wps.length - 1;
                return (
                  <li key={i} className="flex items-center gap-2 rounded-lg border border-border bg-bg px-2 py-1.5">
                    <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px] font-bold ${i === 0 || i === wps.length - 1 ? 'bg-accent text-white' : 'bg-surface ring-1 ring-border'}`}>{i === 0 ? 'A' : i === wps.length - 1 ? 'B' : i}</span>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[12.5px]">{w.name ?? (i === 0 ? t('routes.start') : i === wps.length - 1 ? t('routes.end') : t('routes.stop', { n: i }))}</div>
                      <div className="truncate font-mono text-[10.5px] text-muted">{w.lat.toFixed(5)}, {w.lng.toFixed(5)}</div>
                    </div>
                    {isStop && <input type="number" min={0} max={86400} className="input !h-7 !w-16 !px-1.5 text-[12px]" title={t('routes.dwell')} aria-label={t('routes.dwell')} value={w.dwellSec ?? 0} onChange={(e) => setDraft({ waypoints: wps.map((x, j) => (j === i ? { ...x, dwellSec: Math.max(0, Math.min(86400, Number(e.target.value) || 0)) } : x)) })} />}
                    <div className="flex flex-col">
                      <button className="text-muted hover:text-fg disabled:opacity-30" disabled={i === 0} onClick={() => move(i, -1)} aria-label="Move up"><ChevronUp size={13} /></button>
                      <button className="text-muted hover:text-fg disabled:opacity-30" disabled={i === wps.length - 1} onClick={() => move(i, 1)} aria-label="Move down"><ChevronDown size={13} /></button>
                    </div>
                    <button className="text-muted hover:text-danger" onClick={() => setDraft({ waypoints: wps.filter((_, j) => j !== i), geometry: null })} aria-label={t('common.delete')}><X size={14} /></button>
                  </li>
                );
              })}
            </ol>
          )}
          {wps.length >= 2 && (
            <div className="mt-2 flex items-center gap-2 text-[12px] text-muted">
              {draft.loading ? <><Loader2 size={13} className="animate-spin" />{t('routes.calc')}</> : <>{t('routes.length')}: <span className="font-mono text-fg">{f.distance(length)}</span> · ~{f.duration(estSec)} · {draft.provider ? t('routes.provider', { p: draft.provider }) : t('routes.straight')}</>}
            </div>
          )}
        </div>

        <div className="grid grid-cols-2 gap-3">
          <Field label={t('routes.speed')}><input type="number" min={0.5} max={2000} step={0.5} className="input" value={speed} onChange={(e) => setSpeed(Math.max(0.5, Math.min(2000, Number(e.target.value) || 0.5)))} data-testid="route-speed" /></Field>
          <Field label={t('routes.totalTime')} hint={t('routes.totalTimeHint')}><input type="number" min={0} className="input" value={totalMin} onChange={(e) => setTotalMin(e.target.value === '' ? '' : Math.max(0, Number(e.target.value)))} /></Field>
        </div>
        <div className="-my-1">
          <Toggle label={t('routes.loop')} checked={loop} onChange={setLoop} />
          <Toggle label={t('routes.roundTrip')} checked={roundTrip} onChange={setRoundTrip} />
        </div>
        <Field label={t('routes.startAt')}>
          <input type="datetime-local" className="input" value={startAt} onChange={(e) => setStartAt(e.target.value)} />
        </Field>
        {scheduled && <div className="rounded-lg bg-accent/10 px-3 py-2 text-[12px] text-accent">{t('routes.scheduledFor', { time: new Date(scheduled).toLocaleString(lang) })} <button className="ml-2 underline" onClick={() => { if (pending.current) clearTimeout(pending.current); setScheduled(null); }}>{t('common.cancel')}</button></div>}

        <button className="btn btn-primary btn-lg w-full" disabled={!ready} onClick={start} data-testid="start-route"><Play size={16} />{wps.length < 2 ? t('routes.needTwo') : t('routes.startRoute')}</button>
        <SimControls />

        <div className="flex gap-2">
          <input className="input" placeholder={t('common.name')} value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
          <button className="btn shrink-0" disabled={!ready} onClick={() => { const r = routeObj(); useApp.getState().upsertRoute({ id: uid('r_'), ...r, favorite: false, folder: '', createdAt: Date.now() }); useApp.getState().toast('success', `${t('common.save')}: ${r.name}`); }} title={t('routes.save')}><Save size={15} /></button>
          <button className="btn shrink-0" disabled={!ready} onClick={() => downloadText('gpstorner-route.gpx', routeToXcodeGpx(draft.geometry!, { speed: kmhToMs(speed), accel: PROFILES[mode].accel, roundTrip, stops: [] }, 2, new Date(), routeObj().name), 'application/gpx+xml')} title={t('routes.exportXcode')}><FileDown size={15} /></button>
        </div>

        <div>
          <div className="label">{t('routes.saved')}</div>
          {routes.length === 0 ? <Empty text={t('common.none')} /> : (
            <ul className="space-y-1">
              {routes.slice(0, 20).map((r) => (
                <li key={r.id} className="flex items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-surface">
                  <button className="min-w-0 flex-1 text-left" onClick={() => { setMode(r.mode); setSpeed(r.speedKmh); setLoop(r.loop); setRoundTrip(r.roundTrip); setName(r.name); setDraft({ waypoints: r.waypoints, geometry: r.geometry, provider: null }); if (r.geometry[0]) useApp.getState().flyTo(r.geometry[0], 13); }}>
                    <div className="truncate text-[13px]">{r.name}</div>
                    <div className="text-[11px] text-muted">{t(`travel.${r.mode}` as const)} · {f.distance(polylineLength(r.geometry))}</div>
                  </button>
                  <button className="btn btn-ghost btn-icon btn-sm" onClick={() => startRouteFromSaved(r)} aria-label={t('common.start')}><Play size={14} /></button>
                  <button className="btn btn-ghost btn-icon btn-sm hover:!text-danger" onClick={() => useApp.getState().removeRoutes([r.id])} aria-label={t('common.delete')}><Trash2 size={14} /></button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
