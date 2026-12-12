import './style.css';
// Show either the English or Czech installation guide; shared sections stay visible.
const saved = localStorage.getItem('gt-site-lang');
let lang: 'en' | 'cs' = saved === 'cs' || saved === 'en' ? saved : /^(cs|sk)\b/i.test(navigator.language) ? 'cs' : 'en';
const btn = document.getElementById('doc-lang')!;
function apply() {
  document.documentElement.lang = lang;
  document.querySelectorAll<HTMLElement>('[data-lang]').forEach((el) => { el.hidden = el.dataset.lang !== '*' && el.dataset.lang !== lang; });
  btn.textContent = lang === 'cs' ? 'EN' : 'CZ';
}
btn.addEventListener('click', () => { lang = lang === 'cs' ? 'en' : 'cs'; localStorage.setItem('gt-site-lang', lang); apply(); });
// deep links like #bridge / #native work in both languages
apply();
