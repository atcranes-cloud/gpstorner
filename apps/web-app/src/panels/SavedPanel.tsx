import { useMemo, useRef, useState } from 'react';
import { MapPin, House, Briefcase, Star, Heart, Flag, Coffee, Building, Plane, Mountain, TreePine, GraduationCap, ShoppingBag, Dumbbell, Utensils, Camera, Upload, Download, Pencil, Trash2, Navigation, FolderInput, type LucideIcon } from 'lucide-react';
import { distance, exportData, importText, PLACE_COLORS, PLACE_ICONS, uid, MAX_IMPORT_BYTES, polylineLength, type ImportFormat, type SavedPlace } from '@gpstorner/simulation-engine';
import { useApp } from '../store/app';
import { useSim } from '../sim/engine';
import { useT } from '../i18n';
import { downloadText, useFormat } from '../lib/format';
import { teleportTo } from '../lib/actions';
import { Field, Modal, PanelHeader, Segmented, Toggle, Empty } from '../components/ui';

export const ICONS: Record<string, LucideIcon> = { 'map-pin': MapPin, home: House, briefcase: Briefcase, star: Star, heart: Heart, flag: Flag, coffee: Coffee, building: Building, plane: Plane, mountain: Mountain, 'tree-pine': TreePine, 'graduation-cap': GraduationCap, 'shopping-bag': ShoppingBag, dumbbell: Dumbbell, utensils: Utensils, camera: Camera };

export function SavedPanel() {
  const t = useT();
  const f = useFormat();
  const sim = useSim();
  const places = useApp((s) => s.places);
  const routes = useApp((s) => s.routes);
  const [tab, setTab] = useState<'places' | 'routes'>('places');
  const [q, setQ] = useState('');
  const [folder, setFolder] = useState('');
  const [sort, setSort] = useState<'name' | 'date' | 'distance'>('date');
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [editing, setEditing] = useState<SavedPlace | null>(null);
  const [bulkFolder, setBulkFolder] = useState<string | null>(null);
  const [fmt, setFmt] = useState<ImportFormat>('gpx');
  const fileRef = useRef<HTMLInputElement>(null);

  const folders = useMemo(() => [...new Set(places.map((p) => p.folder).filter(Boolean))].sort(), [places]);
  const list = useMemo(() => {
    const qq = q.trim().toLowerCase();
    const l = places.filter((p) => (!folder || p.folder === folder) && (!qq || p.name.toLowerCase().includes(qq) || p.folder.toLowerCase().includes(qq)));
    const ref = sim.position;
    return l.sort((a, b) => (Number(b.favorite) - Number(a.favorite)) || (sort === 'name' ? a.name.localeCompare(b.name) : sort === 'distance' && ref ? distance(ref, a) - distance(ref, b) : b.createdAt - a.createdAt));
  }, [places, q, folder, sort, sim.position]);

  async function onImport(file: File) {
    const app = useApp.getState();
    try {
      if (file.size > MAX_IMPORT_BYTES) throw new Error('File is too large (max 20 MB)');
      const r = importText(file.name, await file.text());
      r.places.forEach((p) => app.upsertPlace({ ...p, id: uid('p_') }));
      r.tracks.forEach((tr) => app.upsertRoute({ id: uid('r_'), name: tr.name, mode: 'custom', waypoints: [tr.points[0]!, tr.points[tr.points.length - 1]!], geometry: tr.points, speedKmh: 30, loop: false, roundTrip: false, favorite: false, folder: '', createdAt: Date.now() }));
      app.toast('success', t('saved.importDone', { p: r.places.length, t: r.tracks.length }));
      if (r.warnings.length) app.toast('info', t('saved.importWarn', { n: r.warnings.length, first: r.warnings[0]! }));
    } catch (e) { app.toast('error', t('err.import', { msg: (e as Error).message })); }
  }

  function onExport() {
    const chosen = sel.size ? places.filter((p) => sel.has(p.id)) : places;
    const out = exportData(fmt, { places: chosen, tracks: fmt === 'csv' ? [] : routes.map((r) => ({ name: r.name, points: r.geometry })) });
    downloadText(`gpstorner-export.${out.ext}`, out.text, out.mime);
  }

  const toggleSel = (id: string) => { const n = new Set(sel); if (n.has(id)) n.delete(id); else n.add(id); setSel(n); };

  return (
    <div>
      <PanelHeader title={t('saved.title')} />
      <div className="space-y-3">
        <Segmented ariaLabel="View" value={tab} onChange={setTab} options={[{ value: 'places', label: `${t('saved.places')} (${places.length})` }, { value: 'routes', label: `${t('saved.routes')} (${routes.length})` }]} />
        <div className="flex gap-2">
          <input ref={fileRef} type="file" className="hidden" accept=".gpx,.kml,.geojson,.json,.csv,application/gpx+xml,application/json,text/csv" onChange={(e) => { const fl = e.target.files?.[0]; if (fl) void onImport(fl); e.target.value = ''; }} data-testid="import-input" />
          <button className="btn btn-sm flex-1" onClick={() => fileRef.current?.click()} title={t('saved.formats')}><Upload size={14} />{t('common.import')}</button>
          <select className="input !h-[30px] !w-[92px] text-[12px]" value={fmt} onChange={(e) => setFmt(e.target.value as ImportFormat)} aria-label="Export format">
            {(['gpx', 'kml', 'geojson', 'json', 'csv'] as const).map((x) => <option key={x} value={x}>{x.toUpperCase()}</option>)}
          </select>
          <button className="btn btn-sm flex-1" onClick={onExport} data-testid="export-btn"><Download size={14} />{t('common.export')}</button>
        </div>

        {tab === 'places' ? (
          <>
            <input className="input" placeholder={t('saved.search')} value={q} onChange={(e) => setQ(e.target.value)} />
            <div className="flex gap-2">
              <select className="input !h-8 text-[12.5px]" value={folder} onChange={(e) => setFolder(e.target.value)} aria-label={t('common.folder')}>
                <option value="">{t('common.all')}</option>
                {folders.map((x) => <option key={x} value={x}>{x}</option>)}
              </select>
              <select className="input !h-8 text-[12.5px]" value={sort} onChange={(e) => setSort(e.target.value as typeof sort)} aria-label={t('common.sort')}>
                <option value="date">{t('saved.sortDate')}</option><option value="name">{t('saved.sortName')}</option><option value="distance">{t('saved.sortDistance')}</option>
              </select>
            </div>
            {sel.size > 0 && (
              <div className="flex items-center gap-2 rounded-lg bg-accent/10 px-2.5 py-1.5 text-[12px]">
                <span className="flex-1">{t('common.selected', { n: sel.size })}</span>
                <button className="btn btn-sm" onClick={() => setBulkFolder('')}><FolderInput size={13} />{t('saved.bulkFolder')}</button>
                <button className="btn btn-sm btn-danger" onClick={() => { useApp.getState().removePlaces([...sel]); setSel(new Set()); }}><Trash2 size={13} /></button>
              </div>
            )}
            {list.length === 0 ? <Empty text={t('common.none')} /> : (
              <ul className="space-y-1" data-testid="places-list">
                {list.map((p) => {
                  const Icon = ICONS[p.icon] ?? MapPin;
                  return (
                    <li key={p.id} className="group flex items-center gap-2.5 rounded-lg px-1.5 py-1.5 hover:bg-surface">
                      <input type="checkbox" className="accent-[#4285FF]" checked={sel.has(p.id)} onChange={() => toggleSel(p.id)} aria-label={p.name} />
                      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg" style={{ background: `${p.color}22`, color: p.color }}><Icon size={15} /></span>
                      <button className="min-w-0 flex-1 text-left" onClick={() => { useApp.getState().setPreview({ lat: p.lat, lng: p.lng, label: p.name }); useApp.getState().flyTo(p); }}>
                        <div className="truncate text-[13px]">{p.favorite && <Star size={11} className="mr-1 inline fill-warning text-warning" />}{p.name}</div>
                        <div className="truncate text-[11px] text-muted">{p.folder ? `${p.folder} · ` : ''}{sim.position ? f.distance(distance(sim.position, p)) : `${p.lat.toFixed(4)}, ${p.lng.toFixed(4)}`}</div>
                      </button>
                      <button className="btn btn-ghost btn-icon btn-sm" onClick={() => teleportTo(p, p.name)} aria-label={t('saved.teleport')} title={t('saved.teleport')}><Navigation size={14} /></button>
                      <button className="btn btn-ghost btn-icon btn-sm" onClick={() => setEditing(p)} aria-label={t('common.edit')}><Pencil size={13} /></button>
                    </li>
                  );
                })}
              </ul>
            )}
          </>
        ) : (
          routes.length === 0 ? <Empty text={t('common.none')} /> : (
            <ul className="space-y-1">
              {routes.map((r) => (
                <li key={r.id} className="flex items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-surface">
                  <button className={`${r.favorite ? 'text-warning' : 'text-muted'}`} onClick={() => useApp.getState().upsertRoute({ ...r, favorite: !r.favorite })} aria-label={t('common.favorite')} aria-pressed={r.favorite}><Star size={14} className={r.favorite ? 'fill-warning' : ''} /></button>
                  <button className="min-w-0 flex-1 text-left" onClick={() => { useApp.getState().setDraft({ waypoints: r.waypoints, geometry: r.geometry, provider: null }); useApp.getState().setSection('routes'); if (r.geometry[0]) useApp.getState().flyTo(r.geometry[0], 13); }}>
                    <div className="truncate text-[13px]">{r.name}</div>
                    <div className="text-[11px] text-muted">{t(`travel.${r.mode}` as const)} · {f.distance(polylineLength(r.geometry))}</div>
                  </button>
                  <button className="btn btn-ghost btn-icon btn-sm hover:!text-danger" onClick={() => useApp.getState().removeRoutes([r.id])} aria-label={t('common.delete')}><Trash2 size={14} /></button>
                </li>
              ))}
            </ul>
          )
        )}
      </div>

      <PlaceEditor place={editing} onClose={() => setEditing(null)} folders={folders} />
      <Modal open={bulkFolder !== null} title={t('saved.bulkFolder')} onClose={() => setBulkFolder(null)}>
        <input className="input mb-3" list="gt-folders" placeholder={t('saved.newFolder')} value={bulkFolder ?? ''} maxLength={60} onChange={(e) => setBulkFolder(e.target.value)} />
        <datalist id="gt-folders">{folders.map((x) => <option key={x} value={x} />)}</datalist>
        <div className="flex justify-end gap-2"><button className="btn" onClick={() => setBulkFolder(null)}>{t('common.cancel')}</button><button className="btn btn-primary" onClick={() => { useApp.getState().updatePlaces([...sel], { folder: (bulkFolder ?? '').trim().slice(0, 60) }); setBulkFolder(null); setSel(new Set()); }}>{t('common.save')}</button></div>
      </Modal>
    </div>
  );
}

function PlaceEditor({ place, onClose, folders }: { place: SavedPlace | null; onClose: () => void; folders: string[] }) {
  const t = useT();
  const [d, setD] = useState<SavedPlace | null>(null);
  if (place && (!d || d.id !== place.id)) setD(place);
  if (!place && d) setD(null);
  return (
    <Modal open={!!place} title={t('common.edit')} onClose={onClose}>
      {d && (
        <div className="space-y-3">
          <Field label={t('common.name')}><input className="input" value={d.name} maxLength={200} onChange={(e) => setD({ ...d, name: e.target.value })} /></Field>
          <Field label={t('common.folder')}><input className="input" list="gt-folders-e" value={d.folder} maxLength={60} onChange={(e) => setD({ ...d, folder: e.target.value })} /><datalist id="gt-folders-e">{folders.map((x) => <option key={x} value={x} />)}</datalist></Field>
          <div>
            <div className="label">{t('saved.icon')}</div>
            <div className="grid grid-cols-8 gap-1.5">
              {PLACE_ICONS.map((ic) => { const I = ICONS[ic]!; return <button key={ic} className={`flex h-8 items-center justify-center rounded-lg border ${d.icon === ic ? 'border-accent text-accent' : 'border-border text-muted'}`} onClick={() => setD({ ...d, icon: ic })} aria-label={ic} aria-pressed={d.icon === ic}><I size={15} /></button>; })}
            </div>
          </div>
          <div>
            <div className="label">{t('saved.color')}</div>
            <div className="flex gap-2">{PLACE_COLORS.map((c) => <button key={c} className={`h-7 w-7 rounded-full ring-offset-2 ring-offset-secondary ${d.color === c ? 'ring-2 ring-fg' : ''}`} style={{ background: c }} onClick={() => setD({ ...d, color: c })} aria-label={c} aria-pressed={d.color === c} />)}</div>
          </div>
          <Toggle label={t('common.favorite')} checked={d.favorite} onChange={(v) => setD({ ...d, favorite: v })} />
          <div className="flex justify-between gap-2 pt-1">
            <button className="btn btn-danger" onClick={() => { useApp.getState().removePlaces([d.id]); onClose(); }}><Trash2 size={14} />{t('common.delete')}</button>
            <div className="flex gap-2"><button className="btn" onClick={onClose}>{t('common.cancel')}</button><button className="btn btn-primary" onClick={() => { useApp.getState().upsertPlace({ ...d, name: d.name.trim().slice(0, 200) || d.name, folder: d.folder.trim() }); onClose(); }}>{t('common.save')}</button></div>
          </div>
        </div>
      )}
    </Modal>
  );
}
