import { Moon, Sun, Satellite, PanelLeft, PanelRight, Smartphone, MonitorSmartphone } from 'lucide-react';
import { useApp, type Basemap } from '../store/app';
import { useBridge } from '../bridge/store';
import { useT } from '../i18n';
import { SearchBox } from './SearchBox';
import { Segmented } from './ui';
import { LogoMark } from './Logo';

export function TopBar({ mobile }: { mobile: boolean }) {
  const t = useT();
  const basemap = useApp((s) => s.settings.basemap);
  const update = useApp((s) => s.updateSettings);
  const sidebarOpen = useApp((s) => s.sidebarOpen);
  const toggle = useApp((s) => s.toggle);
  const setSection = useApp((s) => s.setSection);
  const bridge = useBridge();
  const activeCount = bridge.active.size;
  const statusColor = bridge.status === 'connected' ? (activeCount ? 'bg-success' : 'bg-accent') : bridge.status === 'error' ? 'bg-danger' : bridge.status === 'connecting' ? 'bg-warning' : 'bg-muted';
  return (
    <div className="pointer-events-none absolute left-0 right-0 top-0 z-20 flex items-start gap-2 p-3 pt-[max(12px,env(safe-area-inset-top))]">
      {!mobile && !sidebarOpen && (
        <button className="btn panel btn-icon pointer-events-auto h-10 w-10 rounded-xl" onClick={() => toggle('sidebarOpen', true)} aria-label="Show sidebar"><PanelLeft size={17} /></button>
      )}
      {mobile && <div className="panel pointer-events-auto flex h-10 w-10 shrink-0 items-center justify-center rounded-xl"><LogoMark size={24} /></div>}
      <div className="pointer-events-auto min-w-0 flex-1"><SearchBox /></div>
      <div className="pointer-events-auto flex items-center gap-2">
        <button
          onClick={() => setSection('devices')}
          className="panel flex h-10 items-center gap-2 rounded-xl px-3 text-[13px] font-medium"
          title={activeCount ? t('env.devices', { n: activeCount }) : t('env.inAppHint')}
          aria-label={t('nav.devices')}
        >
          <span className={`h-2 w-2 rounded-full ${statusColor}`} />
          {activeCount ? <Smartphone size={15} /> : <MonitorSmartphone size={15} />}
          {!mobile && <span className="max-w-[160px] truncate">{activeCount ? t('env.devices', { n: activeCount }) : t('top.inAppOnly')}</span>}
        </button>
        {!mobile && (
          <div className="panel rounded-xl p-[3px]">
            <Segmented<Basemap>
              ariaLabel={t('top.mapStyle')}
              value={basemap}
              onChange={(v) => update({ basemap: v })}
              options={[
                { value: 'dark', label: <Moon size={14} />, title: 'Dark map' },
                { value: 'light', label: <Sun size={14} />, title: 'Light map' },
                { value: 'satellite', label: <Satellite size={14} />, title: 'Satellite (Sentinel-2)' },
              ]}
            />
          </div>
        )}
        {!mobile && <PanelToggle />}
      </div>
    </div>
  );
}

function PanelToggle() {
  const open = useApp((s) => s.panelOpen);
  const toggle = useApp((s) => s.toggle);
  return (
    <button className={`btn panel btn-icon h-10 w-10 rounded-xl ${open ? 'text-accent' : ''}`} onClick={() => toggle('panelOpen')} aria-pressed={open} aria-label="Toggle right panel" title="Toggle panel (⌘.)">
      <PanelRight size={17} />
    </button>
  );
}
