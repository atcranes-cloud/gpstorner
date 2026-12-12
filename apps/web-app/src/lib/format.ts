import { formatDuration } from '@gpstorner/simulation-engine';
import { useApp } from '../store/app';

export function useFormat() {
  const units = useApp((s) => s.settings.units);
  const imperial = units === 'imperial';
  return {
    distance(m: number | null | undefined) {
      if (m == null || !Number.isFinite(m)) return '–';
      if (imperial) { const mi = m / 1609.344; return mi < 0.1 ? `${Math.round(m * 3.28084)} ft` : `${mi.toFixed(mi < 10 ? 2 : 1)} mi`; }
      return m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(m < 10_000 ? 2 : 1)} km`;
    },
    speed(ms: number | null | undefined) {
      if (ms == null || !Number.isFinite(ms)) return '–';
      return imperial ? `${(ms * 2.236936).toFixed(1)} mph` : `${(ms * 3.6).toFixed(1)} km/h`;
    },
    altitude(m: number | null | undefined) {
      if (m == null) return '–';
      return imperial ? `${Math.round(m * 3.28084).toLocaleString()} ft` : `${Math.round(m).toLocaleString()} m`;
    },
    duration: formatDuration,
    coord: (v: number | undefined | null) => (v == null ? '–' : v.toFixed(6)),
  };
}

export function haptic(ms = 10) {
  if (useApp.getState().settings.haptics && typeof navigator !== 'undefined' && 'vibrate' in navigator) {
    try { navigator.vibrate(ms); } catch { /* unsupported (e.g. iOS Safari) */ }
  }
}

export function downloadText(name: string, text: string, mime: string) {
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = name; a.rel = 'noopener';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function copyText(text: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(text); return true; } catch {
    const ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta); ta.select();
    const ok = document.execCommand('copy'); ta.remove(); return ok;
  }
}

export function timeString(ts: number, lang: string) {
  return new Date(ts).toLocaleString(lang === 'cs' ? 'cs-CZ' : 'en-GB', { dateStyle: 'medium', timeStyle: 'short' });
}
