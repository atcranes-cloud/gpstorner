import { useEffect, useState, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Map as MapIcon, Route, Bookmark, Smartphone, Settings as SettingsIcon, Ellipsis, X, ChevronDown } from 'lucide-react';
import { useApp, type Section } from './store/app';
import { useT } from './i18n';
import { MapView } from './components/MapView';
import { Sidebar } from './components/Sidebar';
import { TopBar } from './components/TopBar';
import { BottomBar } from './components/BottomBar';
import { JoystickPad } from './components/JoystickPad';
import { Toasts } from './components/ui';
import { NAV } from './components/nav';
import { TeleportPanel } from './panels/TeleportPanel';
import { RoutesPanel } from './panels/RoutesPanel';
import { JoystickPanel, WalkPanel, FlightPanel } from './panels/MotionPanels';
import { SavedPanel } from './panels/SavedPanel';
import { SchedulesPanel } from './panels/SchedulesPanel';
import { DevicesPanel } from './panels/DevicesPanel';
import { HistoryPanel, SettingsPanel, DashboardPanel } from './panels/OtherPanels';
import { engine, useSim } from './sim/engine';
import { resetLocation } from './lib/actions';

function PanelContent({ section }: { section: Section }) {
  switch (section) {
    case 'dashboard': return <DashboardPanel />;
    case 'map': case 'teleport': return <TeleportPanel />;
    case 'routes': return <RoutesPanel />;
    case 'joystick': return <JoystickPanel />;
    case 'walk': return <WalkPanel />;
    case 'flight': return <FlightPanel />;
    case 'saved': return <SavedPanel />;
    case 'schedules': return <SchedulesPanel />;
    case 'devices': return <DevicesPanel />;
    case 'history': return <HistoryPanel />;
    case 'settings': return <SettingsPanel />;
  }
}

function useMedia(q: string) {
  const [m, setM] = useState(() => typeof matchMedia !== 'undefined' && matchMedia(q).matches);
  useEffect(() => { const mq = matchMedia(q); const h = () => setM(mq.matches); mq.addEventListener('change', h); return () => mq.removeEventListener('change', h); }, [q]);
  return m;
}

function useTheme() {
  const theme = useApp((s) => s.settings.theme);
  const sysDark = useMedia('(prefers-color-scheme: dark)');
  useEffect(() => {
    const eff = theme === 'system' ? (sysDark ? 'dark' : 'light') : theme;
    document.documentElement.dataset.theme = eff;
    document.querySelector('meta[name=theme-color]')?.setAttribute('content', eff === 'dark' ? '#0D0F12' : '#F5F6F8');
  }, [theme, sysDark]);
}

function useShortcuts() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      const typing = el?.closest?.('input, textarea, select, [contenteditable]');
      const mod = e.metaKey || e.ctrlKey;
      const st = useApp.getState();
      if (mod && e.shiftKey && e.key.toLowerCase() === 'r') { e.preventDefault(); void resetLocation(); return; }
      if (mod && e.key.toLowerCase() === 'b') { e.preventDefault(); st.toggle('sidebarOpen'); return; }
      if (mod && e.key === '.') { e.preventDefault(); st.toggle('panelOpen'); return; }
      if (mod && e.key.toLowerCase() === 'j') { e.preventDefault(); st.toggle('bottomOpen'); return; }
      if (typing || mod || e.altKey) return;
      if (e.key === '/') { e.preventDefault(); document.getElementById('gt-search')?.focus(); }
      else if (e.key === ' ' && engine.snapshot().mode !== 'idle') { e.preventDefault(); const s = engine.snapshot(); if (s.status === 'paused') engine.resume(); else engine.pause(); }
      else if ((e.key === 'f' || e.key === 'F') && engine.snapshot().mode !== 'joystick') { if (document.fullscreenElement) void document.exitFullscreen(); else void document.documentElement.requestFullscreen?.().catch(() => undefined); }
      else if (/^[1-9]$/.test(e.key) && engine.snapshot().mode !== 'joystick') { const n = NAV.find((x) => x.kbd === e.key); if (n) st.setSection(n.id); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}

export function App() {
  const t = useT();
  const mobile = useMedia('(max-width: 820px)');
  const section = useApp((s) => s.section);
  const sidebarOpen = useApp((s) => s.sidebarOpen);
  const panelOpen = useApp((s) => s.panelOpen);
  const lang = useApp((s) => s.settings.language);
  const sim = useSim();
  useTheme();
  useShortcuts();
  useEffect(() => { document.documentElement.lang = lang === 'auto' ? (navigator.language.startsWith('cs') ? 'cs' : 'en') : lang; }, [lang]);
  const showJoystick = section === 'joystick' || sim.mode === 'joystick';

  if (mobile) return <MobileApp showJoystick={showJoystick} />;

  return (
    <div className="flex h-full w-full overflow-hidden">
      <AnimatePresence initial={false}>
        {sidebarOpen && (
          <motion.div key="sb" initial={{ width: 0, opacity: 0 }} animate={{ width: 224, opacity: 1 }} exit={{ width: 0, opacity: 0 }} transition={{ duration: 0.2, ease: 'easeOut' }} className="h-full overflow-hidden">
            <Sidebar />
          </motion.div>
        )}
      </AnimatePresence>
      <main className="relative min-w-0 flex-1" data-panel={panelOpen ? 'open' : 'closed'}>
        <MapView />
        <TopBar mobile={false} />
        {showJoystick && <JoystickPad defaultPos={{ x: 24, y: window.innerHeight - 300 }} />}
        <div className="pointer-events-none absolute bottom-3 left-3 right-3 z-20 flex justify-center" style={{ right: panelOpen ? 372 : 12 }}>
          <div className="pointer-events-auto w-full max-w-[980px]"><BottomBar mobile={false} /></div>
        </div>
        <AnimatePresence>
          {panelOpen && (
            <motion.aside key="panel" aria-label={t(NAV.find((n) => n.id === section)!.key)} initial={{ x: 380, opacity: 0 }} animate={{ x: 0, opacity: 1 }} exit={{ x: 380, opacity: 0 }} transition={{ type: 'spring', stiffness: 380, damping: 38 }} className="panel scroll-thin absolute bottom-3 right-3 top-[64px] z-20 w-[348px] overflow-y-auto rounded-2xl p-4" data-testid="right-panel">
              <PanelContent section={section} />
            </motion.aside>
          )}
        </AnimatePresence>
      </main>
      <Toasts />
    </div>
  );
}

const MOBILE_TABS: { id: Section; icon: typeof MapIcon; key: Parameters<ReturnType<typeof useT>>[0] }[] = [
  { id: 'teleport', icon: MapIcon, key: 'nav.map' },
  { id: 'routes', icon: Route, key: 'nav.routes' },
  { id: 'saved', icon: Bookmark, key: 'nav.savedShort' },
  { id: 'devices', icon: Smartphone, key: 'nav.devices' },
  { id: 'settings', icon: SettingsIcon, key: 'nav.settings' },
];

function MobileApp({ showJoystick }: { showJoystick: boolean }) {
  const t = useT();
  const section = useApp((s) => s.section);
  const setSection = useApp((s) => s.setSection);
  const [sheet, setSheet] = useState<'peek' | 'half' | 'full'>('peek');
  const [more, setMore] = useState(false);
  const heights = { peek: 250, half: Math.round(window.innerHeight * 0.52), full: Math.round(window.innerHeight * 0.86) };
  const activeTab = MOBILE_TABS.some((x) => x.id === section) ? section : (section === 'map' ? 'teleport' : 'more');
  return (
    <div className="gt-mobile relative h-full w-full overflow-hidden">
      <MapView />
      <TopBar mobile />
      {showJoystick && <JoystickPad defaultPos={{ x: window.innerWidth - 170, y: 120 }} />}
      <motion.section
        aria-label="Panel"
        className="panel absolute inset-x-0 z-30 flex flex-col rounded-t-[22px] border-b-0"
        style={{ bottom: 0, paddingBottom: 'calc(64px + env(safe-area-inset-bottom))' }}
        animate={{ height: heights[sheet] }}
        transition={{ type: 'spring', stiffness: 400, damping: 40 }}
        drag="y"
        dragConstraints={{ top: 0, bottom: 0 }}
        dragElastic={0.15}
        onDragEnd={(_, info) => {
          const order = ['peek', 'half', 'full'] as const;
          const i = order.indexOf(sheet);
          if (info.offset.y < -40 || info.velocity.y < -400) setSheet(order[Math.min(2, i + 1)]!);
          else if (info.offset.y > 40 || info.velocity.y > 400) setSheet(order[Math.max(0, i - 1)]!);
        }}
        data-testid="bottom-sheet"
      >
        <button className="mx-auto mt-2 h-1.5 w-10 shrink-0 rounded-full bg-border" aria-label="Expand panel" onClick={() => setSheet(sheet === 'full' ? 'peek' : sheet === 'peek' ? 'half' : 'full')} />
        <div className="px-3 pt-2"><BottomBar mobile /></div>
        <div className="scroll-thin mt-3 flex-1 overflow-y-auto px-4 pb-4" onPointerDownCapture={(e) => e.stopPropagation()}>
          <PanelContent section={section} />
        </div>
      </motion.section>
      <nav aria-label="Main" className="absolute inset-x-0 bottom-0 z-40 flex border-t border-border bg-secondary/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl">
        {MOBILE_TABS.map((tab) => (
          <button key={tab.id} aria-current={activeTab === tab.id ? 'page' : undefined} onClick={() => { setSection(tab.id); if (sheet === 'peek') setSheet('half'); }} className={`flex h-16 flex-1 flex-col items-center justify-center gap-1 text-[10.5px] font-medium ${activeTab === tab.id ? 'text-accent' : 'text-muted'}`}>
            <tab.icon size={21} strokeWidth={1.8} />{t(tab.key)}
          </button>
        ))}
        <button aria-current={activeTab === 'more' ? 'page' : undefined} onClick={() => setMore(true)} className={`flex h-16 flex-1 flex-col items-center justify-center gap-1 text-[10.5px] font-medium ${activeTab === 'more' ? 'text-accent' : 'text-muted'}`}><Ellipsis size={21} />{t('mobile.more')}</button>
      </nav>
      <AnimatePresence>
        {more && (
          <motion.div className="absolute inset-0 z-50 flex items-end bg-black/40" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setMore(false)}>
            <motion.div className="panel w-full rounded-t-[22px] p-4 pb-[calc(16px+env(safe-area-inset-bottom))]" initial={{ y: 300 }} animate={{ y: 0 }} exit={{ y: 300 }} onClick={(e) => e.stopPropagation()}>
              <div className="mb-3 flex items-center justify-between"><span className="text-[15px] font-semibold">{t('mobile.more')}</span><button className="btn btn-ghost btn-icon btn-sm" onClick={() => setMore(false)} aria-label={t('common.close')}><X size={16} /></button></div>
              <div className="grid grid-cols-3 gap-2">
                {NAV.filter((n) => !MOBILE_TABS.some((m) => m.id === n.id) && n.id !== 'map').map((n) => (
                  <button key={n.id} className="card flex flex-col items-center gap-1.5 py-3.5 text-[12px] font-medium" onClick={() => { setSection(n.id); setMore(false); setSheet('half'); }}><n.icon size={19} className="text-accent" />{t(n.key)}</button>
                ))}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
      <Toasts />
      <span className="sr-only"><ChevronDown /></span>
    </div>
  );
}

export function Boot({ children }: { children: ReactNode }) {
  const loaded = useApp((s) => s.loaded);
  if (!loaded) return <div className="flex h-full items-center justify-center text-muted">Loading…</div>;
  return <>{children}</>;
}
