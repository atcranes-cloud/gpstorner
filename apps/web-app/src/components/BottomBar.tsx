import { useState } from 'react';
import { RotateCcw, OctagonX, Pause, Play, PanelBottomClose, PanelBottomOpen } from 'lucide-react';
import { useSim, engine } from '../sim/engine';
import { useApp } from '../store/app';
import { useT } from '../i18n';
import { useFormat } from '../lib/format';
import { resetLocation, emergencyStop } from '../lib/actions';
import { Stat } from './ui';
import { useBridge } from '../bridge/store';

export function useStatusText() {
  const t = useT();
  const s = useSim();
  if (s.mode === 'idle') return { text: t('mode.idle'), color: 'bg-muted' };
  const mode = t(`mode.${s.mode}` as const);
  if (s.status === 'paused') return { text: `${mode} · ${t('status.paused')}`, color: 'bg-warning' };
  if (s.status === 'finished') return { text: `${mode} · ${t('status.finished')}`, color: 'bg-accent' };
  return { text: `${mode} · ${t('status.active')}`, color: 'bg-success' };
}

export function ResetButton({ compact = false }: { compact?: boolean }) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  return (
    <button
      className={`btn btn-danger ${compact ? 'btn-sm' : ''}`}
      disabled={busy}
      onClick={async () => { setBusy(true); try { await resetLocation(); } finally { setBusy(false); } }}
      title={`${t('bottom.reset')} (⌘⇧R)`}
      data-testid="reset-location"
    >
      <RotateCcw size={15} className={busy ? 'animate-spin' : ''} />
      {busy ? t('reset.verifying') : t('bottom.reset')}
    </button>
  );
}

export function BottomBar({ mobile }: { mobile: boolean }) {
  const t = useT();
  const s = useSim();
  const f = useFormat();
  const open = useApp((x) => x.bottomOpen);
  const toggle = useApp((x) => x.toggle);
  const status = useStatusText();
  const bridgeActive = useBridge((b) => b.active.size);
  const canPause = s.mode !== 'idle' && s.mode !== 'teleport' && s.status !== 'finished';

  if (!open) {
    return (
      <button className="btn panel btn-icon absolute bottom-3 left-1/2 z-20 -translate-x-1/2 rounded-xl" onClick={() => toggle('bottomOpen', true)} aria-label="Show status bar"><PanelBottomOpen size={16} /></button>
    );
  }
  return (
    <div className={`panel pointer-events-auto z-20 flex items-center gap-4 rounded-2xl px-4 py-2.5 ${mobile ? 'flex-wrap gap-y-2' : ''}`} data-testid="bottom-bar">
      <div className={`flex min-w-[130px] items-center gap-2.5 ${mobile ? 'flex-1' : 'max-w-[190px]'}`}>
        <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${status.color} ${s.status === 'active' && s.mode !== 'idle' ? 'animate-pulse' : ''}`} />
        <div className="min-w-0">
          <div className="truncate text-[13px] font-semibold" data-testid="sim-status">{status.text}</div>
          <div className="truncate text-[11px] text-muted">{bridgeActive ? t('env.devices', { n: bridgeActive }) : t('env.inApp')}</div>
        </div>
      </div>
      {!mobile && <div className="h-8 w-px bg-border" />}
      <div className={`grid gap-4 ${mobile ? 'order-last basis-full grid-cols-3 border-t border-border pt-2' : 'flex-1 grid-cols-5'}`}>
        <Stat label={t('bottom.lat')} value={<span data-testid="sim-lat">{f.coord(s.position?.lat)}</span>} />
        <Stat label={t('bottom.lng')} value={<span data-testid="sim-lng">{f.coord(s.position?.lng)}</span>} />
        <Stat label={t('bottom.speed')} value={<span data-testid="sim-speed">{f.speed(s.speedMs)}</span>} />
        {!mobile && <Stat label={t('bottom.distance')} value={f.distance(s.travelledM)} />}
        {!mobile && <Stat label={t('bottom.duration')} value={f.duration(s.elapsedSec)} />}
      </div>
      <div className="flex items-center gap-2">
        {canPause && (
          <button className="btn btn-icon" onClick={() => (s.status === 'paused' ? engine.resume() : engine.pause())} aria-label={s.status === 'paused' ? t('common.resume') : t('common.pause')} title={`${s.status === 'paused' ? t('common.resume') : t('common.pause')} (Space)`}>
            {s.status === 'paused' ? <Play size={15} /> : <Pause size={15} />}
          </button>
        )}
        <ResetButton compact={mobile} />
        {!mobile && (
          <button className="btn btn-ghost btn-icon" onClick={() => void emergencyStop()} title={t('bottom.emergency')} data-testid="emergency-stop" aria-label={t('bottom.emergency')}><OctagonX size={16} /></button>
        )}
        {!mobile && <button className="btn btn-ghost btn-icon" onClick={() => toggle('bottomOpen', false)} aria-label="Hide status bar"><PanelBottomClose size={16} /></button>}
      </div>
    </div>
  );
}
