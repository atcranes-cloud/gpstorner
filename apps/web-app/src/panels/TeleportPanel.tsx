import { useEffect, useState } from 'react';
import { Copy, Check, Navigation, Bookmark, Clock } from 'lucide-react';
import { distance, formatCoordinate, parseCoordinates, sanitizePlace } from '@gpstorner/simulation-engine';
import { useApp } from '../store/app';
import { useSim } from '../sim/engine';
import { useT, useLang } from '../i18n';
import { copyText, useFormat, timeString } from '../lib/format';
import { teleportTo, envLabel } from '../lib/actions';
import { Field, Modal, PanelHeader, Toggle, Empty } from '../components/ui';

export function TeleportPanel() {
  const t = useT();
  const lang = useLang();
  const f = useFormat();
  const sim = useSim();
  const preview = useApp((s) => s.preview);
  const setPreview = useApp((s) => s.setPreview);
  const history = useApp((s) => s.history);
  const confirm = useApp((s) => s.settings.confirmTeleport);
  const update = useApp((s) => s.updateSettings);
  const upsertPlace = useApp((s) => s.upsertPlace);
  const flyTo = useApp((s) => s.flyTo);
  const [coordText, setCoordText] = useState('');
  const [coordErr, setCoordErr] = useState(false);
  const [copied, setCopied] = useState(false);
  const [asking, setAsking] = useState(false);

  useEffect(() => { if (preview) setCoordText(formatCoordinate(preview, 6)); }, [preview]);

  const dist = preview && sim.position ? distance(sim.position, preview) : null;
  const recent = history.filter((h) => h.kind === 'teleport').slice(0, 6);

  const doMove = () => { if (!preview) return; teleportTo(preview, preview.label); setAsking(false); };

  return (
    <div>
      <PanelHeader title={t('teleport.title')} hint={t('teleport.hint')} />
      <div className="space-y-3">
        <Field label={t('teleport.coordsLabel')}>
          <div className="flex gap-2">
            <input
              className={`input font-mono ${coordErr ? '!border-danger' : ''}`}
              value={coordText}
              placeholder={t('teleport.coordsPlaceholder')}
              aria-invalid={coordErr}
              onChange={(e) => { setCoordText(e.target.value); setCoordErr(false); }}
              onKeyDown={(e) => { if (e.key === 'Enter') { const p = parseCoordinates(coordText); if (!p) setCoordErr(true); else { setPreview(p); flyTo(p, 15); } } }}
              onBlur={() => { if (!coordText.trim()) return; const p = parseCoordinates(coordText); if (!p) setCoordErr(true); else if (!preview || distance(p, preview) > 0.05) { setPreview(p); flyTo(p); } }}
              data-testid="coord-input"
            />
            <button className="btn btn-icon shrink-0" disabled={!preview} onClick={async () => { if (preview && (await copyText(formatCoordinate(preview, 6)))) { setCopied(true); setTimeout(() => setCopied(false), 1500); } }} aria-label={t('common.copy')} title={t('common.copy')}>
              {copied ? <Check size={15} className="text-success" /> : <Copy size={15} />}
            </button>
          </div>
          {coordErr && <span className="mt-1 block text-[12px] text-danger">{t('teleport.invalid')}</span>}
        </Field>

        <div className="card p-3.5">
          <div className="label !mb-1">{t('teleport.target')}</div>
          {preview ? (
            <>
              {preview.label && <div className="truncate text-[14px] font-medium">{preview.label}</div>}
              <div className="font-mono text-[13px] tabular" data-testid="preview-coords">{formatCoordinate(preview, 6)}</div>
              {dist !== null && <div className="mt-1 text-[12px] text-muted">{t('teleport.distance')}: <span className="text-fg">{f.distance(dist)}</span></div>}
            </>
          ) : <div className="text-[13px] text-muted">{t('teleport.noTarget')}</div>}
        </div>

        <button className="btn btn-primary btn-lg w-full" disabled={!preview} onClick={() => (confirm ? setAsking(true) : doMove())} data-testid="move-here">
          <Navigation size={16} /> {t('teleport.moveHere')}
        </button>
        <div className="flex gap-2">
          <button className="btn btn-sm flex-1" disabled={!preview} onClick={() => { if (!preview) return; const p = sanitizePlace({ ...preview, name: preview.label }); if (p) { upsertPlace(p); useApp.getState().toast('success', `${t('common.save')}: ${p.name}`); } }}>
            <Bookmark size={14} /> {t('teleport.save')}
          </button>
        </div>
        <Toggle label={t('teleport.confirmAsk')} checked={confirm} onChange={(v) => update({ confirmTeleport: v })} />

        {sim.mode !== 'idle' && sim.position && (
          <div className="card space-y-1 p-3.5 text-[12.5px]" data-testid="sim-state-card">
            <div className="flex items-center gap-2 font-semibold"><span className="h-2 w-2 rounded-full bg-success" />{t(`mode.${sim.mode}` as const)} · {t(`status.${sim.status}` as const)}</div>
            <div className="font-mono tabular">{formatCoordinate(sim.position, 6)}</div>
            {sim.startedAt && <div className="text-muted">{t('teleport.active', { time: timeString(sim.startedAt, lang) })}</div>}
            <div className="text-muted">{t('teleport.environment')}: <span className="text-fg">{envLabel()}</span></div>
            {useApp.getState().section === 'teleport' && <div className="pt-1 text-[11.5px] leading-snug text-muted">{t('env.inAppHint')}</div>}
          </div>
        )}

        <div>
          <div className="label mt-2">{t('teleport.recent')}</div>
          {recent.length === 0 ? <Empty text={t('common.none')} /> : (
            <ul className="space-y-1">
              {recent.map((h) => (
                <li key={h.id}>
                  <button className="flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left hover:bg-surface" onClick={() => { setPreview({ lat: h.lat, lng: h.lng, label: h.label }); flyTo(h); }}>
                    <Clock size={14} className="shrink-0 text-muted" />
                    <span className="min-w-0 flex-1 truncate text-[13px]">{h.label}</span>
                    <span className="shrink-0 text-[11px] text-muted">{new Date(h.at).toLocaleTimeString(lang, { hour: '2-digit', minute: '2-digit' })}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
      <Modal open={asking} title={t('teleport.confirmTitle')} onClose={() => setAsking(false)}>
        <p className="mb-4 text-[13.5px] text-muted">{preview && t('teleport.confirmBody', { dist: dist !== null ? f.distance(dist) : '–', coords: formatCoordinate(preview, 5) })}</p>
        <div className="flex justify-end gap-2">
          <button className="btn" onClick={() => setAsking(false)}>{t('common.cancel')}</button>
          <button className="btn btn-primary" onClick={doMove}>{t('teleport.moveHere')}</button>
        </div>
      </Modal>
    </div>
  );
}
