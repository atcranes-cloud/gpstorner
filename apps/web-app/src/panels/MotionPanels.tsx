import { useEffect, useMemo, useState } from 'react';
import { Gamepad2, Footprints, Plane, Trash2, Loader2, Circle, Hexagon, Undo2 } from 'lucide-react';
import { FlightPlan, kmhToMs, searchAirports, type Airport } from '@gpstorner/simulation-engine';
import { useApp } from '../store/app';
import { engine, useSim } from '../sim/engine';
import { useT } from '../i18n';
import { useFormat } from '../lib/format';
import { envLabel } from '../lib/actions';
import { loadAirports } from '../lib/airports';
import { Field, PanelHeader, Segmented, Toggle } from '../components/ui';
import { SimControls, TimeWarp } from './RoutesPanel';

export function JoystickPanel() {
  const t = useT();
  const sim = useSim();
  const f = useFormat();
  const preview = useApp((s) => s.preview);
  const [speed, setSpeed] = useState(5);
  const [sens, setSens] = useState(1);
  const [lock, setLock] = useState(false);
  const [auto, setAuto] = useState(false);
  const jc = engine.joystickController;
  useEffect(() => { if (jc) { jc.opts.maxSpeed = kmhToMs(speed); jc.opts.sensitivity = sens; jc.locked = lock; jc.autoMove = auto; } }, [jc, speed, sens, lock, auto]);
  const start = sim.position ?? preview;
  const active = sim.mode === 'joystick';
  return (
    <div>
      <PanelHeader title={t('joy.title')} hint={t('joy.hint')} />
      <div className="space-y-4">
        <Field label={`${t('joy.speed')}: ${speed}`}><input type="range" min={1} max={300} value={speed} onChange={(e) => setSpeed(Number(e.target.value))} aria-label={t('joy.speed')} /></Field>
        <Field label={`${t('joy.sensitivity')}: ${sens.toFixed(1)}`}><input type="range" min={0.3} max={3} step={0.1} value={sens} onChange={(e) => setSens(Number(e.target.value))} aria-label={t('joy.sensitivity')} /></Field>
        <div>
          <Toggle label={t('joy.lock')} checked={lock} onChange={setLock} />
          <Toggle label={t('joy.auto')} checked={auto} onChange={setAuto} />
        </div>
        {!start && <div className="rounded-lg bg-warning/10 px-3 py-2 text-[12px] text-warning">{t('joy.needPosition')}</div>}
        {!active ? (
          <button className="btn btn-primary btn-lg w-full" disabled={!start} data-testid="start-joystick" onClick={() => {
            engine.startJoystick({ maxSpeed: kmhToMs(speed), sensitivity: sens }, start!);
            const j = engine.joystickController!; j.locked = lock; j.autoMove = auto;
            useApp.getState().addHistory({ kind: 'joystick', label: t('joy.title'), lat: start!.lat, lng: start!.lng, target: envLabel() });
          }}><Gamepad2 size={16} />{t('joy.start')}</button>
        ) : (
          <div className="card grid grid-cols-2 gap-3 p-3.5 text-[12px]">
            <div><div className="text-muted">{t('joy.heading')}</div><div className="font-mono tabular">{Math.round(sim.bearing)}°</div></div>
            <div><div className="text-muted">{t('bottom.speed')}</div><div className="font-mono tabular">{f.speed(sim.speedMs)}</div></div>
          </div>
        )}
        {active && <SimControls />}
        <button className="btn btn-sm btn-ghost" onClick={() => { localStorage.removeItem('gt-joy-pos'); location.reload(); }}>{t('joy.resetPos')}</button>
      </div>
    </div>
  );
}

export function WalkPanel() {
  const t = useT();
  const sim = useSim();
  const area = useApp((s) => s.walkArea);
  const setArea = useApp((s) => s.setWalkArea);
  const [speed, setSpeed] = useState(5);
  const [minutes, setMinutes] = useState(0);
  const valid = area.kind === 'circle' ? !!area.center : area.ring.length >= 3;
  return (
    <div>
      <PanelHeader title={t('walk.title')} hint={t('walk.hint')} />
      <div className="space-y-4">
        <Segmented
          ariaLabel={t('walk.shape')}
          value={area.kind}
          onChange={(k) => setArea(k === 'circle' ? { kind: 'circle', center: null, radiusM: 200 } : { kind: 'polygon', ring: [] })}
          options={[{ value: 'circle', label: <><Circle size={13} />{t('walk.circle')}</> }, { value: 'polygon', label: <><Hexagon size={13} />{t('walk.polygon')}</> }]}
        />
        {area.kind === 'circle' ? (
          <>
            <div className="text-[12.5px] text-muted">{area.center ? `${area.center.lat.toFixed(5)}, ${area.center.lng.toFixed(5)}` : t('walk.center')}</div>
            <Field label={`${t('walk.radius')}: ${area.radiusM}`}><input type="range" min={20} max={5000} step={10} value={area.radiusM} onChange={(e) => setArea({ ...area, radiusM: Number(e.target.value) })} aria-label={t('walk.radius')} /></Field>
          </>
        ) : (
          <div className="flex items-center justify-between text-[12.5px] text-muted">
            <span>{t('walk.polyHint')} {t('walk.vertices', { n: area.ring.length })}</span>
            <button className="btn btn-ghost btn-icon btn-sm" disabled={!area.ring.length} onClick={() => setArea({ kind: 'polygon', ring: area.ring.slice(0, -1) })} aria-label="Undo"><Undo2 size={14} /></button>
          </div>
        )}
        <div className="grid grid-cols-2 gap-3">
          <Field label={t('walk.speed')}><input type="number" className="input" min={0.5} max={200} step={0.5} value={speed} onChange={(e) => setSpeed(Math.max(0.5, Number(e.target.value) || 0.5))} /></Field>
          <Field label={t('walk.duration')}><input type="number" className="input" min={0} max={1440} value={minutes} onChange={(e) => setMinutes(Math.max(0, Number(e.target.value) || 0))} /></Field>
        </div>
        <button className="btn btn-primary btn-lg w-full" disabled={!valid} data-testid="start-walk" onClick={() => {
          const a = area.kind === 'circle' ? { kind: 'circle' as const, center: area.center!, radiusM: area.radiusM } : { kind: 'polygon' as const, ring: area.ring };
          engine.startWalk(a, { speed: kmhToMs(speed), durationSec: minutes > 0 ? minutes * 60 : undefined, pauseAtWaypointSec: 2 });
          const p = engine.snapshot().position!;
          useApp.getState().addHistory({ kind: 'walk', label: t('walk.title'), lat: p.lat, lng: p.lng, target: envLabel() });
        }}><Footprints size={16} />{valid ? t('walk.start') : t('walk.needArea')}</button>
        {sim.mode === 'walk' && <SimControls />}
        <button className="btn btn-sm w-full" onClick={() => setArea(area.kind === 'circle' ? { kind: 'circle', center: null, radiusM: area.radiusM } : { kind: 'polygon', ring: [] })}><Trash2 size={14} />{t('walk.clear')}</button>
      </div>
    </div>
  );
}

function AirportPicker({ label, value, onChange, airports }: { label: string; value: string | null; onChange: (iata: string) => void; airports: Airport[] }) {
  const t = useT();
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const sel = airports.find((a) => a.iata === value);
  const results = useMemo(() => searchAirports(airports, q, 8), [airports, q]);
  return (
    <Field label={label}>
      <div className="relative">
        <input className="input" placeholder={t('flight.searchAirport')} value={open ? q : sel ? `${sel.iata} · ${sel.city || sel.name}` : q} onFocus={() => { setOpen(true); setQ(''); }} onBlur={() => setTimeout(() => setOpen(false), 150)} onChange={(e) => setQ(e.target.value)} />
        {open && results.length > 0 && (
          <ul className="panel absolute left-0 right-0 top-10 z-40 max-h-64 overflow-y-auto rounded-xl p-1" role="listbox">
            {results.map((a) => (
              <li key={a.iata}><button role="option" aria-selected={a.iata === value} className="flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left hover:bg-surface" onMouseDown={(e) => e.preventDefault()} onClick={() => { onChange(a.iata); setOpen(false); }}>
                <span className="w-9 font-mono text-[12px] font-semibold text-accent">{a.iata}</span>
                <span className="min-w-0 flex-1"><span className="block truncate text-[12.5px]">{a.name}</span><span className="block truncate text-[11px] text-muted">{[a.city, a.country].filter(Boolean).join(', ')}</span></span>
              </button></li>
            ))}
          </ul>
        )}
      </div>
    </Field>
  );
}

export function FlightPanel() {
  const t = useT();
  const f = useFormat();
  const sim = useSim();
  const flight = useApp((s) => s.flight);
  const setFlight = useApp((s) => s.setFlight);
  const [airports, setAirports] = useState<Airport[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { loadAirports().then(setAirports, (e: Error) => setErr(e.message)); }, []);
  const plan = useMemo(() => {
    if (!airports || !flight.from || !flight.to || flight.from === flight.to) return null;
    const a = airports.find((x) => x.iata === flight.from), b = airports.find((x) => x.iata === flight.to);
    if (!a || !b) return null;
    try { return new FlightPlan(a, b); } catch (e) { return e as Error; }
  }, [airports, flight]);
  return (
    <div>
      <PanelHeader title={t('flight.title')} hint={t('flight.dataNote')} />
      {!airports ? <div className="flex items-center gap-2 text-[13px] text-muted">{err ? <span className="text-danger">{err}</span> : <><Loader2 size={14} className="animate-spin" />{t('flight.loading')}</>}</div> : (
        <div className="space-y-3">
          <AirportPicker label={t('flight.from')} value={flight.from} onChange={(v) => setFlight({ from: v })} airports={airports} />
          <AirportPicker label={t('flight.to')} value={flight.to} onChange={(v) => setFlight({ to: v })} airports={airports} />
          {plan instanceof Error && <div className="text-[12.5px] text-danger">{plan.message}</div>}
          {plan && !(plan instanceof Error) && (
            <div className="card grid grid-cols-3 gap-3 p-3.5 text-[12px]" data-testid="flight-plan">
              <div><div className="text-muted">{t('flight.distance')}</div><div className="font-mono tabular">{f.distance(plan.distanceM)}</div></div>
              <div><div className="text-muted">{t('flight.duration')}</div><div className="font-mono tabular">{f.duration(plan.durationSec)}</div></div>
              <div><div className="text-muted">{t('flight.cruise')}</div><div className="font-mono tabular">{f.altitude(plan.cruiseAltitudeM)}</div></div>
            </div>
          )}
          <button className="btn btn-primary btn-lg w-full" disabled={!plan || plan instanceof Error} data-testid="start-flight" onClick={() => {
            if (!plan || plan instanceof Error) return;
            engine.startFlight(plan);
            useApp.getState().addHistory({ kind: 'flight', label: `${flight.from} → ${flight.to}`, lat: plan.from.lat, lng: plan.from.lng, target: envLabel() });
          }}><Plane size={16} />{t('flight.start')}</button>
          {sim.mode === 'flight' && (
            <div className="card grid grid-cols-2 gap-3 p-3.5 text-[12px]">
              <div><div className="text-muted">{t('flight.altitude')}</div><div className="font-mono tabular">{f.altitude(sim.altitudeM)}</div></div>
              <div><div className="text-muted">{t('flight.phase')}</div><div>{sim.phase ? t(`phase.${sim.phase}` as const) : '–'}</div></div>
            </div>
          )}
          {sim.mode === 'flight' ? <SimControls /> : <TimeWarp />}
        </div>
      )}
    </div>
  );
}
