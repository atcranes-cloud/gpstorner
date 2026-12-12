import { Smartphone, RefreshCw, Plug, Unplug, Usb, Wifi, Monitor, ExternalLink, CheckCircle2, XCircle, Send, Ban } from 'lucide-react';
import type { BridgeDevice, DeviceState } from '@gpstorner/shared-types';
import { useApp } from '../store/app';
import { useBridge } from '../bridge/store';
import { useT, useLang } from '../i18n';
import { Field, PanelHeader, Empty } from '../components/ui';
import { useSim } from '../sim/engine';

const stateColor: Record<DeviceState, string> = {
  connected: 'bg-accent', disconnected: 'bg-muted', connecting: 'bg-warning', 'simulation-active': 'bg-success', 'simulation-paused': 'bg-warning', 'permission-required': 'bg-warning', unsupported: 'bg-muted', error: 'bg-danger',
};

export function DevicesPanel() {
  const t = useT();
  const lang = useLang();
  const settings = useApp((s) => s.settings);
  const update = useApp((s) => s.updateSettings);
  const b = useBridge();
  const sim = useSim();
  const isHttpsPage = typeof location !== 'undefined' && location.protocol === 'https:';
  const isSafari = typeof navigator !== 'undefined' && /^((?!chrome|android|crios|fxios|edg).)*safari/i.test(navigator.userAgent);
  const bridgeHttp = settings.bridgeUrl.startsWith('http:');

  const effState = (d: BridgeDevice): DeviceState => {
    if (b.active.has(d.id) && d.state === 'connected') {
      const sink = sim.sinks.find((s) => s.id === `bridge:${d.id}`);
      if (sink && !sink.ok) return 'error';
      return sim.status === 'paused' ? 'simulation-paused' : sim.position ? 'simulation-active' : 'connected';
    }
    return d.state;
  };

  return (
    <div>
      <PanelHeader title={t('dev.title')} hint={t('dev.hint')} />
      <div className="space-y-3">
        <div className="card space-y-3 p-3.5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-[13px] font-semibold"><span className={`h-2 w-2 rounded-full ${b.status === 'connected' ? 'bg-success' : b.status === 'error' ? 'bg-danger' : b.status === 'connecting' ? 'bg-warning' : 'bg-muted'}`} />{t('dev.bridge')}{b.info && <span className="font-normal text-muted">v{b.info.version} · {b.info.platform}</span>}</div>
            {b.status === 'connected' && <button className="btn btn-ghost btn-icon btn-sm" onClick={() => void b.refresh()} aria-label={t('dev.refresh')}><RefreshCw size={14} /></button>}
          </div>
          {b.status !== 'connected' ? (
            <>
              <Field label={t('dev.bridgeUrl')}><input className="input font-mono text-[12.5px]" value={settings.bridgeUrl} onChange={(e) => update({ bridgeUrl: e.target.value.trim() })} /></Field>
              <Field label={t('dev.token')} hint={t('dev.tokenHint')}><input className="input font-mono uppercase tracking-widest" value={settings.bridgeToken} maxLength={32} autoComplete="off" onChange={(e) => update({ bridgeToken: e.target.value.trim() })} /></Field>
              <button className="btn btn-primary w-full" onClick={() => void b.connect()} disabled={b.status === 'connecting'}><Plug size={15} />{t('dev.connect')}</button>
              {b.error && <div className="text-[12px] text-danger">{t('err.bridge', { msg: b.error })}</div>}
              {isHttpsPage && bridgeHttp && isSafari && <div className="rounded-lg bg-warning/10 px-3 py-2 text-[12px] text-warning">{t('dev.mixedContent', { url: settings.bridgeUrl })}</div>}
            </>
          ) : (
            <>
              {b.info && (
                <div>
                  <div className="label">{t('dev.tools')}</div>
                  <ul className="space-y-1 text-[12px]">
                    {Object.entries(b.info.tools).map(([k, v]) => (
                      <li key={k} className="flex items-start gap-2">{v.available ? <CheckCircle2 size={13} className="mt-0.5 text-success" /> : <XCircle size={13} className="mt-0.5 text-muted" />}<span className="font-mono">{k}</span><span className="flex-1 truncate text-muted" title={v.detail}>{v.version ?? v.detail ?? ''}</span></li>
                    ))}
                  </ul>
                </div>
              )}
              <button className="btn btn-sm w-full" onClick={() => void b.disconnect()}><Unplug size={14} />{t('dev.disconnect')}</button>
            </>
          )}
        </div>

        {b.status === 'connected' && (b.devices.length === 0 ? <Empty text={t('dev.noDevices')} /> : (
          <ul className="space-y-2" data-testid="device-list">
            {b.devices.map((d) => {
              const st = effState(d);
              const on = b.active.has(d.id);
              const ConnIcon = d.connection === 'usb' ? Usb : d.connection === 'network' ? Wifi : Monitor;
              return (
                <li key={d.id} className="card p-3.5">
                  <div className="flex items-start gap-3">
                    <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-bg ring-1 ring-border"><Smartphone size={17} /></span>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[13.5px] font-semibold">{d.name}</div>
                      <div className="flex items-center gap-1.5 text-[11.5px] text-muted"><span className={`h-1.5 w-1.5 rounded-full ${stateColor[st]}`} />{t(`devstate.${st}` as const)}</div>
                    </div>
                  </div>
                  <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-1.5 text-[11.5px]">
                    <dt className="text-muted">{t('dev.model')}</dt><dd className="truncate">{d.model}</dd>
                    <dt className="text-muted">{t('dev.os')}</dt><dd>{d.os} {d.osVersion}</dd>
                    <dt className="text-muted">{t('dev.connection')}</dt><dd className="flex items-center gap-1"><ConnIcon size={12} />{d.connection}</dd>
                    <dt className="text-muted">{t('dev.capabilities')}</dt><dd>{[d.capabilities.setLocation && 'set', d.capabilities.clearLocation && 'clear', d.capabilities.gpxReplay && 'gpx'].filter(Boolean).join(' · ') || '–'}</dd>
                    <dt className="text-muted">{t('dev.lastSync')}</dt><dd>{b.lastSync ? new Date(b.lastSync).toLocaleTimeString(lang) : '–'}</dd>
                  </dl>
                  {d.detail && <div className="mt-2 rounded-lg bg-bg px-2.5 py-1.5 text-[11.5px] text-muted">{d.detail}</div>}
                  {sim.sinks.find((s) => s.id === `bridge:${d.id}`)?.error && <div className="mt-2 text-[11.5px] text-danger">{sim.sinks.find((s) => s.id === `bridge:${d.id}`)!.error}</div>}
                  <button className={`btn btn-sm mt-3 w-full ${on ? 'btn-danger' : 'btn-primary'}`} disabled={!d.capabilities.setLocation || (d.state !== 'connected' && !on)} onClick={() => void b.toggleDevice(d.id)}>
                    {on ? <><Ban size={13} />{t('dev.stopSim')}</> : <><Send size={13} />{t('dev.useForSim')}</>}
                  </button>
                </li>
              );
            })}
          </ul>
        ))}
        <a className="btn btn-sm btn-ghost w-full" href="../docs/#bridge" target="_blank" rel="noopener"><ExternalLink size={13} />{t('dev.howTo')}</a>
      </div>
    </div>
  );
}
