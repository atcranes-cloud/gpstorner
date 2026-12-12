import { useState } from 'react';
import { Trash2, Navigation, Route, Gamepad2, Footprints, Plane, RotateCcw, CalendarClock, ShieldCheck, Keyboard, Info } from 'lucide-react';
import { useApp } from '../store/app';
import { useT, useLang } from '../i18n';
import { useSim } from '../sim/engine';
import { useBridge } from '../bridge/store';
import { useFormat, timeString } from '../lib/format';
import { Field, Group, Modal, PanelHeader, Segmented, Toggle, Empty, Stat } from '../components/ui';
import { NAV } from '../components/nav';
import { ResetButton } from '../components/BottomBar';
import { basemaps } from '@gpstorner/map-engine';

const kindIcon = { teleport: Navigation, route: Route, joystick: Gamepad2, walk: Footprints, flight: Plane, reset: RotateCcw, schedule: CalendarClock } as const;

export function HistoryPanel() {
  const t = useT();
  const lang = useLang();
  const history = useApp((s) => s.history);
  const [ask, setAsk] = useState(false);
  return (
    <div>
      <PanelHeader title={t('hist.title')} actions={history.length > 0 && <button className="btn btn-sm btn-danger" onClick={() => setAsk(true)}><Trash2 size={13} />{t('hist.clear')}</button>} />
      {history.length === 0 ? <Empty text={t('hist.empty')} /> : (
        <ul className="space-y-0.5" data-testid="history-list">
          {history.slice(0, 200).map((h) => {
            const I = kindIcon[h.kind];
            const hasPos = h.kind !== 'reset' && h.kind !== 'schedule';
            return (
              <li key={h.id}>
                <button disabled={!hasPos} className="flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left enabled:hover:bg-surface" onClick={() => { useApp.getState().setPreview({ lat: h.lat, lng: h.lng, label: h.label }); useApp.getState().flyTo(h); useApp.getState().setSection('teleport'); }}>
                  <I size={15} className="shrink-0 text-muted" />
                  <span className="min-w-0 flex-1"><span className="block truncate text-[13px]">{h.label}</span><span className="block truncate text-[11px] text-muted">{h.target}</span></span>
                  <span className="shrink-0 text-[11px] text-muted">{timeString(h.at, lang)}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      <Modal open={ask} title={t('hist.clear')} onClose={() => setAsk(false)}>
        <p className="mb-4 text-[13.5px] text-muted">{t('hist.confirmClear')}</p>
        <div className="flex justify-end gap-2"><button className="btn" onClick={() => setAsk(false)}>{t('common.cancel')}</button><button className="btn btn-danger" onClick={() => { useApp.getState().clearHistory(); setAsk(false); }}>{t('common.delete')}</button></div>
      </Modal>
    </div>
  );
}

export function SettingsPanel() {
  const t = useT();
  const lang = useLang();
  const s = useApp((x) => x.settings);
  const update = useApp((x) => x.updateSettings);
  const persistent = useApp((x) => x.persistent);
  const [wipe, setWipe] = useState(false);
  const svc = s.services;
  return (
    <div>
      <PanelHeader title={t('set.title')} />
      <div className="space-y-4">
        <Group label={t('set.language')}><Segmented ariaLabel={t('set.language')} value={s.language} onChange={(v) => update({ language: v })} options={[{ value: 'auto', label: t('set.auto') }, { value: 'cs', label: 'Čeština' }, { value: 'en', label: 'English' }]} /></Group>
        <Group label={t('set.theme')}><Segmented ariaLabel={t('set.theme')} value={s.theme} onChange={(v) => update({ theme: v })} options={[{ value: 'dark', label: t('set.dark') }, { value: 'light', label: t('set.light') }, { value: 'system', label: t('set.system') }]} /></Group>
        <Group label={t('top.mapStyle')}><Segmented ariaLabel={t('top.mapStyle')} value={s.basemap} onChange={(v) => update({ basemap: v })} options={basemaps().map((b) => ({ value: b.id, label: b.label[lang] }))} /></Group>
        <Group label={t('set.units')}><Segmented ariaLabel={t('set.units')} value={s.units} onChange={(v) => update({ units: v })} options={[{ value: 'metric', label: t('set.metric') }, { value: 'imperial', label: t('set.imperial') }]} /></Group>
        <div>
          <Toggle label={t('set.confirmTeleport')} checked={s.confirmTeleport} onChange={(v) => update({ confirmTeleport: v })} />
          <Toggle label={t('set.haptics')} checked={s.haptics} onChange={(v) => update({ haptics: v })} />
          <Toggle label={t('nav.saved')} checked={s.showSaved} onChange={(v) => update({ showSaved: v })} />
        </div>
        <div className="divider" />
        <div>
          <h3 className="mb-1 flex items-center gap-2 text-[14px] font-semibold"><ShieldCheck size={15} className="text-success" />{t('set.privacy')}</h3>
          <p className="text-[12.5px] leading-relaxed text-muted">{t('set.privacyText')}</p>
          <p className="mt-2 text-[12px] text-muted">{t('set.storage', { s: persistent ? t('set.persistent') : t('set.memory') })}</p>
        </div>
        <div>
          <div className="label">{t('set.services')}</div>
          <p className="mb-2 text-[11.5px] text-muted">{t('set.servicesHint')}</p>
          <div className="space-y-2">
            {([['photon', 'Photon (search suggestions)'], ['nominatim', 'Nominatim (search, reverse)']] as const).map(([k, l]) => (
              <Field key={k} label={l}><input className="input font-mono text-[12px]" value={svc[k]} onChange={(e) => update({ services: { ...svc, [k]: e.target.value.trim() } })} /></Field>
            ))}
            {(['car', 'foot', 'bike'] as const).map((k) => (
              <Field key={k} label={`OSRM ${k}`}><input className="input font-mono text-[12px]" value={svc.osrm[k]} onChange={(e) => update({ services: { ...svc, osrm: { ...svc.osrm, [k]: e.target.value.trim() } } })} /></Field>
            ))}
            <div className="text-[11.5px] leading-relaxed text-muted">Map tiles: OpenFreeMap (© OpenStreetMap contributors, OpenMapTiles). Satellite: Sentinel-2 cloudless by EOX (CC BY-NC-SA 4.0).</div>
          </div>
        </div>
        <button className="btn btn-danger w-full" onClick={() => setWipe(true)} data-testid="wipe"><Trash2 size={14} />{t('set.wipe')}</button>
        <div className="divider" />
        <div>
          <h3 className="mb-2 flex items-center gap-2 text-[14px] font-semibold"><Keyboard size={15} />{t('set.shortcuts')}</h3>
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 text-[12px]">
            {([['/', 'kbd.search'], ['⌘/Ctrl ⇧ R', 'kbd.reset'], ['Space', 'kbd.pause'], ['⌘/Ctrl B', 'kbd.sidebar'], ['⌘/Ctrl .', 'kbd.panel'], ['⌘/Ctrl J', 'kbd.bottom'], ['F', 'kbd.fullscreen'], ['WASD / ←↑→↓', 'kbd.move'], ['1 – 9', 'kbd.sections']] as const).map(([k, l]) => (
              <div key={k} className="contents"><dt><span className="kbd">{k}</span></dt><dd className="text-muted">{t(l)}</dd></div>
            ))}
          </dl>
        </div>
        <div className="flex items-center gap-2 text-[12px] text-muted"><Info size={13} />{t('set.version', { v: __APP_VERSION__ })}</div>
      </div>
      <Modal open={wipe} title={t('set.wipe')} onClose={() => setWipe(false)}>
        <p className="mb-4 text-[13.5px] text-muted">{t('set.wipeConfirm')}</p>
        <div className="flex justify-end gap-2"><button className="btn" onClick={() => setWipe(false)}>{t('common.cancel')}</button><button className="btn btn-danger" data-testid="wipe-confirm" onClick={async () => { await useApp.getState().wipeAll(); setWipe(false); useApp.getState().toast('success', t('set.wiped')); }}>{t('common.delete')}</button></div>
      </Modal>
    </div>
  );
}

export function DashboardPanel() {
  const t = useT();
  const lang = useLang();
  const f = useFormat();
  const sim = useSim();
  const places = useApp((s) => s.places.length);
  const routes = useApp((s) => s.routes.length);
  const schedules = useApp((s) => s.schedules.filter((x) => x.enabled).length);
  const history = useApp((s) => s.history);
  const devices = useBridge((b) => b.devices.length);
  const setSection = useApp((s) => s.setSection);
  return (
    <div>
      <PanelHeader title={t('dash.title')} />
      <div className="space-y-4">
        <div className="rounded-xl border border-accent/30 bg-accent/10 px-3.5 py-3 text-[12.5px] leading-relaxed">{t('dash.notice')}</div>
        <div className="card p-3.5">
          <div className="label">{t('dash.current')}</div>
          <div className="text-[14px] font-semibold">{t(`mode.${sim.mode}` as const)}{sim.mode !== 'idle' && ` · ${t(`status.${sim.status}` as const)}`}</div>
          <div className="mt-2 grid grid-cols-3 gap-3">
            <Stat label={t('bottom.speed')} value={f.speed(sim.speedMs)} />
            <Stat label={t('bottom.distance')} value={f.distance(sim.travelledM)} />
            <Stat label={t('bottom.duration')} value={f.duration(sim.elapsedSec)} />
          </div>
          <div className="mt-3"><ResetButton compact /></div>
        </div>
        <div>
          <div className="label">{t('dash.quick')}</div>
          <div className="grid grid-cols-3 gap-2">
            {NAV.filter((n) => ['teleport', 'routes', 'joystick', 'walk', 'flight', 'saved'].includes(n.id)).map((n) => (
              <button key={n.id} className="card flex flex-col items-center gap-1.5 py-3 text-[11.5px] font-medium text-muted transition-colors hover:text-fg" onClick={() => setSection(n.id)}><n.icon size={18} className="text-accent" />{t(n.key)}</button>
            ))}
          </div>
        </div>
        <div>
          <div className="label">{t('dash.stats')}</div>
          <div className="grid grid-cols-2 gap-2 text-[12.5px]">
            {[t('dash.places', { n: places }), t('dash.routes', { n: routes }), t('dash.schedules', { n: schedules }), t('dash.devices', { n: devices })].map((x) => <div key={x} className="card px-3 py-2">{x}</div>)}
          </div>
        </div>
        <div>
          <div className="label">{t('dash.recent')}</div>
          {history.length === 0 ? <Empty text={t('hist.empty')} /> : history.slice(0, 5).map((h) => <div key={h.id} className="flex justify-between gap-2 py-1 text-[12.5px]"><span className="truncate">{h.label}</span><span className="shrink-0 text-muted">{timeString(h.at, lang)}</span></div>)}
        </div>
      </div>
    </div>
  );
}
