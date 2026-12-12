import { useEffect, useRef, useState } from 'react';
import { Search, MapPin, Clock, Crosshair, X, Loader2 } from 'lucide-react';
import { parseCoordinates, formatCoordinate } from '@gpstorner/simulation-engine';
import { photonSuggest, nominatimSearch, type GeocodeResult } from '@gpstorner/routing';
import { useApp } from '../store/app';
import { useLang, useT } from '../i18n';
import { engine } from '../sim/engine';

type Item = { key: string; label: string; detail: string; lat: number; lng: number; icon: 'pin' | 'recent' | 'coords'; bbox?: [number, number, number, number] };

export function SearchBox({ inputId = 'gt-search' }: { inputId?: string }) {
  const t = useT();
  const lang = useLang();
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<Item[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [active, setActive] = useState(0);
  const abort = useRef<AbortController | null>(null);
  const services = useApp((s) => s.settings.services);
  const history = useApp((s) => s.searchHistory);
  const boxRef = useRef<HTMLDivElement>(null);
  const navigated = useRef(false);

  useEffect(() => {
    const onDoc = (e: MouseEvent) => { if (!boxRef.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, []);

  useEffect(() => {
    setError(null);
    const query = q.trim();
    if (!query) { setItems(history.map((h, i) => ({ key: `h${i}`, label: h.label, detail: formatCoordinate(h, 4), lat: h.lat, lng: h.lng, icon: 'recent' }))); setLoading(false); return; }
    const c = parseCoordinates(query);
    if (c) { setItems([{ key: 'c', label: formatCoordinate(c, 6), detail: t('search.coords'), ...c, icon: 'coords' }]); setLoading(false); return; }
    if (query.length < 3) { setItems([]); return; }
    setLoading(true);
    const timer = setTimeout(async () => {
      abort.current?.abort();
      const ac = new AbortController();
      abort.current = ac;
      try {
        const pos = engine.snapshot().position ?? undefined;
        const res = await photonSuggest(query, { lang, near: pos }, services, fetch, ac.signal);
        setItems(res.map(toItem));
      } catch (e) {
        if ((e as Error).name !== 'AbortError') setError((e as Error).message);
      } finally { if (!ac.signal.aborted) setLoading(false); }
    }, 300);
    return () => clearTimeout(timer);
  }, [q, history, services, lang, t]);

  const toItem = (r: GeocodeResult): Item => ({ key: r.id, label: r.label, detail: r.detail, lat: r.lat, lng: r.lng, icon: 'pin', bbox: r.bbox });

  async function fullSearch() {
    const query = q.trim();
    if (!query || parseCoordinates(query)) { if (items[0]) choose(items[0]); return; }
    setLoading(true); setError(null);
    try {
      const res = await nominatimSearch(query, { lang }, services);
      setItems(res.map(toItem));
      setOpen(true);
    } catch (e) { setError((e as Error).message); } finally { setLoading(false); }
  }

  function choose(it: Item) {
    const st = useApp.getState();
    const p = { lat: it.lat, lng: it.lng };
    st.addSearch({ label: it.label, ...p });
    if (st.section === 'routes') st.setDraft({ waypoints: [...st.draftRoute.waypoints, { ...p, name: it.label }], geometry: null, provider: null });
    else { st.setPreview({ ...p, label: it.label }); if (st.section !== 'teleport') st.setSection('teleport'); }
    st.flyTo(p, 15, it.icon === 'pin' && it.bbox && Math.abs(it.bbox[2] - it.bbox[0]) > 0.02 ? it.bbox : undefined);
    setOpen(false);
    setQ('');
    (document.activeElement as HTMLElement | null)?.blur();
  }

  return (
    <div ref={boxRef} className="relative w-full max-w-[520px]">
      <div className="panel flex h-10 items-center gap-2 rounded-xl px-3">
        {loading ? <Loader2 size={16} className="animate-spin text-muted" /> : <Search size={16} className="text-muted" />}
        <input
          id={inputId}
          role="combobox"
          aria-expanded={open}
          aria-controls={`${inputId}-list`}
          aria-autocomplete="list"
          aria-label={t('common.search')}
          className="h-full flex-1 bg-transparent text-[14px] outline-none placeholder:text-muted/80"
          placeholder={t('top.searchPlaceholder')}
          value={q}
          maxLength={200}
          onFocus={() => setOpen(true)}
          onChange={(e) => { navigated.current = false; setQ(e.target.value); setOpen(true); setActive(0); }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') { e.preventDefault(); navigated.current = true; setActive((a) => Math.min(a + 1, items.length - 1)); }
            else if (e.key === 'ArrowUp') { e.preventDefault(); navigated.current = true; setActive((a) => Math.max(a - 1, 0)); }
            else if (e.key === 'Enter') { e.preventDefault(); const it = items[active]; if (it && (it.icon !== 'pin' || navigated.current)) choose(it); else void fullSearch(); }
            else if (e.key === 'Escape') { setOpen(false); (e.target as HTMLInputElement).blur(); }
          }}
        />
        {q ? <button className="text-muted hover:text-fg" onClick={() => setQ('')} aria-label={t('common.clear')}><X size={15} /></button> : <span className="kbd hidden md:inline">/</span>}
      </div>
      {open && (items.length > 0 || error || (q.trim().length >= 3 && !loading)) && (
        <div id={`${inputId}-list`} role="listbox" className="panel absolute left-0 right-0 top-12 z-50 max-h-[60vh] overflow-y-auto rounded-xl p-1.5">
          {!q.trim() && items.length > 0 && <div className="px-2.5 pb-1 pt-1.5 text-[11px] font-medium uppercase tracking-wider text-muted">{t('search.recent')}</div>}
          {items.map((it, i) => (
            <button key={it.key} role="option" aria-selected={i === active} onMouseEnter={() => setActive(i)} onClick={() => choose(it)} className={`flex w-full items-start gap-3 rounded-lg px-2.5 py-2 text-left ${i === active ? 'bg-surface' : ''}`}>
              <span className="mt-0.5 text-muted">{it.icon === 'recent' ? <Clock size={15} /> : it.icon === 'coords' ? <Crosshair size={15} /> : <MapPin size={15} />}</span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13.5px] font-medium">{it.label}</span>
                <span className="block truncate text-[12px] text-muted">{it.detail}</span>
              </span>
            </button>
          ))}
          {error && <div className="px-3 py-2 text-[12.5px] text-danger">{t('search.error', { msg: error })}</div>}
          {q.trim().length >= 3 && !loading && items.length === 0 && !error && <div className="px-3 py-2 text-[12.5px] text-muted">{t('search.noResults')} · {t('search.pressEnter')}</div>}
          {q.trim().length >= 3 && items.length > 0 && items[0]!.icon === 'pin' && <div className="px-3 pb-1 pt-1.5 text-[11px] text-muted">{t('search.pressEnter')} · Photon / Nominatim · © OpenStreetMap</div>}
          {!q.trim() && history.length > 0 && <button className="mt-1 w-full rounded-lg px-2.5 py-1.5 text-left text-[12px] text-muted hover:text-fg" onClick={() => useApp.getState().clearSearch()}>{t('search.clearHistory')}</button>}
        </div>
      )}
    </div>
  );
}
