import { useCallback } from 'react';
import { en, type Dict } from './en';
import { cs } from './cs';
import { useApp } from '../store/app';

export type Lang = 'en' | 'cs';
export type TKey = keyof Dict;
const dicts: Record<Lang, Dict> = { en, cs };

export function detectLang(): Lang {
  const langs = typeof navigator !== 'undefined' ? navigator.languages ?? [navigator.language] : [];
  for (const l of langs) {
    const base = l.toLowerCase().split('-')[0];
    if (base === 'cs' || base === 'sk') return 'cs';
    if (base === 'en') return 'en';
  }
  return 'en';
}

export function translate(lang: Lang, key: TKey, vars?: Record<string, string | number>): string {
  let s = dicts[lang][key] ?? en[key] ?? key;
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.replaceAll(`{${k}}`, String(v));
  return s;
}

export function useLang(): Lang {
  const pref = useApp((s) => s.settings.language);
  return pref === 'auto' ? detectLang() : pref;
}

export function useT() {
  const lang = useLang();
  return useCallback((key: TKey, vars?: Record<string, string | number>) => translate(lang, key, vars), [lang]);
}

export { en, cs };
