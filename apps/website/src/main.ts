import './style.css';
import { cs } from './i18n';
import { initHero } from './hero';
import { initDemo } from './demo';

// ---- i18n ---------------------------------------------------------------
const nodes = Array.from(document.querySelectorAll<HTMLElement>('[data-i18n]'));
const en = new Map(nodes.map((n) => [n, n.textContent ?? '']));
type Lang = 'en' | 'cs';
const detect = (): Lang => {
  const saved = localStorage.getItem('gt-site-lang');
  if (saved === 'en' || saved === 'cs') return saved;
  return (navigator.languages ?? [navigator.language]).some((l) => /^(cs|sk)\b/i.test(l)) ? 'cs' : 'en';
};
export let lang: Lang = detect();
const listeners: (() => void)[] = [];
export const onLang = (f: () => void) => listeners.push(f);
function apply() {
  document.documentElement.lang = lang;
  for (const n of nodes) {
    const k = n.dataset.i18n!;
    n.textContent = lang === 'cs' && cs[k] ? cs[k] : en.get(n) ?? '';
  }
  const btn = document.getElementById('lang-toggle')!;
  btn.textContent = lang === 'cs' ? 'EN' : 'CZ';
  btn.setAttribute('aria-label', lang === 'cs' ? 'Switch to English' : 'Přepnout do češtiny');
  listeners.forEach((f) => f());
}
document.getElementById('lang-toggle')?.addEventListener('click', () => { lang = lang === 'cs' ? 'en' : 'cs'; localStorage.setItem('gt-site-lang', lang); apply(); });
apply();

// ---- nav ----------------------------------------------------------------
const nav = document.querySelector('.nav');
const onScroll = () => nav?.classList.toggle('scrolled', scrollY > 10);
addEventListener('scroll', onScroll, { passive: true }); onScroll();
const menu = document.getElementById('menu');
const links = document.getElementById('nav-links');
menu?.addEventListener('click', () => { const open = menu.getAttribute('aria-expanded') !== 'true'; menu.setAttribute('aria-expanded', String(open)); links?.classList.toggle('open', open); });
links?.addEventListener('click', (e) => { if ((e.target as HTMLElement).tagName === 'A') { menu?.setAttribute('aria-expanded', 'false'); links.classList.remove('open'); } });

const hero = document.getElementById('hero-map') as HTMLCanvasElement | null;
if (hero) initHero(hero);
const demo = document.getElementById('demo-canvas') as HTMLCanvasElement | null;
if (demo) initDemo(demo, () => lang);
