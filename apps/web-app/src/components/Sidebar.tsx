import { useApp } from '../store/app';
import { useT } from '../i18n';
import { Logo } from './Logo';
import { NAV } from './nav';
import { PanelLeftClose } from 'lucide-react';

export function Sidebar() {
  const t = useT();
  const section = useApp((s) => s.section);
  const setSection = useApp((s) => s.setSection);
  const toggle = useApp((s) => s.toggle);
  return (
    <nav aria-label="Main" className="flex h-full w-[224px] shrink-0 flex-col border-r border-border bg-secondary">
      <div className="flex h-14 items-center justify-between px-4">
        <a href="../" title="GPSTorner website"><Logo /></a>
        <button className="btn btn-ghost btn-icon btn-sm" onClick={() => toggle('sidebarOpen', false)} aria-label="Hide sidebar" title="Hide sidebar (⌘B)"><PanelLeftClose size={16} /></button>
      </div>
      <ul className="scroll-thin flex-1 space-y-0.5 overflow-y-auto px-2.5 py-2">
        {NAV.map((n) => {
          const active = section === n.id;
          return (
            <li key={n.id}>
              <button
                onClick={() => setSection(n.id)}
                aria-current={active ? 'page' : undefined}
                className={`group flex h-9 w-full items-center gap-3 rounded-[10px] px-2.5 text-[13.5px] font-medium transition-colors ${active ? 'bg-surface text-fg ring-1 ring-border' : 'text-muted hover:bg-surface/60 hover:text-fg'}`}
              >
                <n.icon size={17} strokeWidth={1.8} className={active ? 'text-accent' : ''} />
                <span className="flex-1 text-left">{t(n.key)}</span>
                {n.kbd && <span aria-hidden="true" className="kbd opacity-0 transition-opacity group-hover:opacity-100">{n.kbd}</span>}
              </button>
            </li>
          );
        })}
      </ul>
      <div className="border-t border-border px-4 py-3 text-[11px] leading-relaxed text-muted">
        Free · open source · local-first
      </div>
    </nav>
  );
}
