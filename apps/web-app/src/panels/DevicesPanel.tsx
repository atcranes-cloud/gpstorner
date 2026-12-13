import { useEffect, useState } from 'react';
import { Smartphone, RefreshCw, Plug, Unplug, Usb, Wifi, Monitor, ExternalLink, CheckCircle2, XCircle, Send, Ban, AlertTriangle, Stethoscope, Copy } from 'lucide-react';
import type { BridgeDiagnostics, IosHelperStatus } from '../bridge/client';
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
  const [diag, setDiag] = useState<BridgeDiagnostics | null>(null);
  const [diagState, setDiagState] = useState<'idle' | 'running' | 'error' | 'copied'>('idle');
  const [diagError, setDiagError] = useState<string | null>(null);
  const tools = b.info?.tools ?? {};
  const onMac = !!b.info && /^(macos|darwin)/i.test(b.info.platform);
  const helperTool = tools['ios-helper'];
  const helperReady = helperTool?.available === true;
  const missingXcode = onMac && !helperReady && (tools.xcode?.available === false || tools.devicectl?.available === false || tools.xcrun?.available === false);
  const offerHelper = !!helperTool && !helperReady && (missingXcode || !onMac);
  const [helper, setHelper] = useState<IosHelperStatus | null>(null);
  const [revealMsg, setRevealMsg] = useState<Record<string, string>>({});
  useEffect(() => {
    if (!helper?.installing || !b.client) return;
    const iv = setInterval(() => {
      void b.client?.iosHelper().then((st) => {
        setHelper(st);
        if (!st.installing) { clearInterval(iv); if (st.installed) void b.connect(); }
      }).catch(() => undefined);
    }, 2000);
    return () => clearInterval(iv);
  }, [helper?.installing, b]);
  const installHelper = async () => {
    if (!b.client) return;
    try { const r = await b.client.installIosHelper(); setHelper(r.status); }
    catch (e) { setHelper({ installed: false, installing: false, step: null, error: e instanceof Error ? e.message : String(e), version: null, dir: '' }); }
  };
  const reveal = async (id: string) => {
    if (!b.client) return;
    try { await b.client.revealDeveloperMode(id); setRevealMsg((m) => ({ ...m, [id]: t('dev.revealDone') })); }
    catch (e) { setRevealMsg((m) => ({ ...m, [id]: e instanceof Error ? e.message : String(e) })); }
  };

  const openTarget = (target: 'xcode' | 'platform-tools') => {
    const fallback = target === 'xcode' ? 'https://apps.apple.com/app/xcode/id497799835' : 'https://developer.android.com/tools/releases/platform-tools';
    if (b.client) void b.client.open(target).catch(() => window.open(fallback, '_blank', 'noopener'));
    else window.open(fallback, '_blank', 'noopener');
  };
  const runDiag = async () => {
    if (!b.client) return;
    setDiagState('running'); setDiagError(null);
    try { setDiag(await b.client.diagnostics()); setDiagState('idle'); }
    catch (e) { setDiagState('error'); setDiagError(e instanceof Error && /404|Not found/i.test(e.message) ? t('dev.diagUnavailable') : String(e instanceof Error ? e.message : e)); }
  };
  const report = diag ? [`GPSTorner ${diag.version} · ${diag.platform} · devices: ${diag.devicesFound}`, ...diag.devices.map((d) => `- ${d.name} [${d.kind}] ${d.state}${d.detail ? ` – ${d.detail}` : ''}`), '', ...diag.checks.map((c) => `## ${c.label}\n$ ${c.command}\nexit ${c.exit}${c.missing ? ' (not found)' : ''}\n${c.stdout}${c.stderr ? `\n[stderr] ${c.stderr}` : ''}`), '', ...Object.entries(diag.drivers ?? {}).map(([k, v]) => `## driver ${k}\n${JSON.stringify(v, null, 2)}`), '', `PATH=${diag.path}`].join('\n') : '';
  const copyReport = async () => { try { await navigator.clipboard.writeText(report); setDiagState('copied'); setTimeout(() => setDiagState('idle'), 1500); } catch { /* clipboard unavailable */ } };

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

        {b.status === 'connected' && offerHelper && (
          <div className="card space-y-2 border-accent/40 p-3.5" data-testid="ios-helper">
            <div className="flex items-center gap-2 text-[13px] font-semibold"><Smartphone size={15} className="text-accent" />{t('dev.helperTitle')}</div>
            <p className="text-[12px] leading-relaxed text-muted">{t('dev.helperText')}</p>
            <button className="btn btn-primary btn-sm w-full" onClick={() => void installHelper()} disabled={!!helper?.installing}>
              {helper?.installing ? <><RefreshCw size={13} className="animate-spin" />{helper.step ?? t('dev.helperInstalling')}</> : <>{t('dev.helperInstall')}</>}
            </button>
            {helper?.error && <div className="text-[11.5px] text-danger">{helper.error}</div>}
            <p className="text-[11px] text-muted">{t('dev.helperLicense')}</p>
          </div>
        )}
        {b.status === 'connected' && helperReady && helper?.installed && <div className="rounded-lg bg-success/10 px-3 py-2 text-[12px] text-success" data-testid="ios-helper-done">{t('dev.helperDone')}</div>}

        {b.status === 'connected' && missingXcode && (
          <div className="card space-y-2 border-warning/40 p-3.5" data-testid="xcode-missing">
            <div className="flex items-center gap-2 text-[13px] font-semibold text-warning"><AlertTriangle size={15} />{t('dev.xcodeTitle')}</div>
            <p className="text-[12px] leading-relaxed text-muted">{offerHelper ? t('dev.orXcode') : t('dev.xcodeText')}</p>
            <button className={`btn btn-sm w-full ${offerHelper ? '' : 'btn-primary'}`} onClick={() => openTarget('xcode')}><ExternalLink size={13} />{t('dev.xcodeBtn')}</button>
          </div>
        )}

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
                  {d.driver === 'ios-helper' && d.state === 'permission-required' && /developer mode/i.test(d.detail ?? '') && (
                    <button className="btn btn-sm mt-2 w-full" onClick={() => void reveal(d.id)}>{t('dev.revealDevMode')}</button>
                  )}
                  {revealMsg[d.id] && <div className="mt-2 text-[11.5px] text-muted">{revealMsg[d.id]}</div>}
                  {d.driver === 'ios-helper' && d.state === 'connected' && !on && <div className="mt-2 text-[11px] text-muted">{t('dev.firstSetSlow')}</div>}
                  {sim.sinks.find((s) => s.id === `bridge:${d.id}`)?.error && <div className="mt-2 text-[11.5px] text-danger">{sim.sinks.find((s) => s.id === `bridge:${d.id}`)!.error}</div>}
                  <button className={`btn btn-sm mt-3 w-full ${on ? 'btn-danger' : 'btn-primary'}`} disabled={!d.capabilities.setLocation || (d.state !== 'connected' && !on)} onClick={() => void b.toggleDevice(d.id)}>
                    {on ? <><Ban size={13} />{t('dev.stopSim')}</> : <><Send size={13} />{t('dev.useForSim')}</>}
                  </button>
                </li>
              );
            })}
          </ul>
        ))}
        {b.status === 'connected' && (
          <div className="card space-y-2 p-3.5" data-testid="diagnostics">
            <div className="flex items-center gap-2 text-[13px] font-semibold"><Stethoscope size={14} />{t('dev.diag')}</div>
            <p className="text-[11.5px] text-muted">{t('dev.diagHint')}</p>
            <div className="flex gap-2">
              <button className="btn btn-sm flex-1" onClick={() => void runDiag()} disabled={diagState === 'running'}>{diagState === 'running' ? t('dev.diagRunning') : t('dev.diagRun')}</button>
              {diag && <button className="btn btn-sm" onClick={() => void copyReport()}><Copy size={13} />{diagState === 'copied' ? t('dev.diagCopied') : t('dev.diagCopy')}</button>}
            </div>
            {diagError && <div className="text-[11.5px] text-danger">{diagError}</div>}
            {diag && (
              <div className="space-y-2">
                {diag.checks.map((c) => (
                  <details key={c.label} className="rounded-lg bg-bg px-2.5 py-1.5 text-[11.5px]" open={c.exit !== 0}>
                    <summary className="flex cursor-pointer items-center gap-1.5">{c.exit === 0 ? <CheckCircle2 size={12} className="text-success" /> : <XCircle size={12} className="text-danger" />}<span>{c.label}</span></summary>
                    {c.command && <div className="mt-1 font-mono text-muted">$ {c.command}</div>}
                    <pre className="mt-1 max-h-48 overflow-auto whitespace-pre-wrap break-all font-mono text-[11px]">{(c.missing ? 'not found\n' : '') + (c.stdout || '') + (c.stderr ? `\n${c.stderr}` : '')}</pre>
                  </details>
                ))}
              </div>
            )}
          </div>
        )}
        <a className="btn btn-sm btn-ghost w-full" href="../docs/#bridge" target="_blank" rel="noopener"><ExternalLink size={13} />{t('dev.howTo')}</a>
      </div>
    </div>
  );
}
