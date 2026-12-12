import { LayoutDashboard, Map, Navigation, Route, Gamepad2, Footprints, Plane, Bookmark, CalendarClock, Smartphone, History, Settings, type LucideIcon } from 'lucide-react';
import type { Section } from '../store/app';
import type { TKey } from '../i18n';

export const NAV: { id: Section; icon: LucideIcon; key: TKey; kbd?: string }[] = [
  { id: 'dashboard', icon: LayoutDashboard, key: 'nav.dashboard', kbd: '1' },
  { id: 'map', icon: Map, key: 'nav.map', kbd: '2' },
  { id: 'teleport', icon: Navigation, key: 'nav.teleport', kbd: '3' },
  { id: 'routes', icon: Route, key: 'nav.routes', kbd: '4' },
  { id: 'joystick', icon: Gamepad2, key: 'nav.joystick', kbd: '5' },
  { id: 'walk', icon: Footprints, key: 'nav.walk', kbd: '6' },
  { id: 'flight', icon: Plane, key: 'nav.flight', kbd: '7' },
  { id: 'saved', icon: Bookmark, key: 'nav.saved', kbd: '8' },
  { id: 'schedules', icon: CalendarClock, key: 'nav.schedules', kbd: '9' },
  { id: 'devices', icon: Smartphone, key: 'nav.devices' },
  { id: 'history', icon: History, key: 'nav.history' },
  { id: 'settings', icon: Settings, key: 'nav.settings' },
];
