/** Renders docs/*.md into apps/website/docs/index.html (bilingual, single page). */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { marked } from 'marked';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const md = (p) => readFileSync(path.join(root, p), 'utf8');
// "{#id}" heading suffix → id attribute
const render = (src) => marked.parse(src.replace(/^(#+ .*?)\s*\{#([\w-]+)\}\s*$/gm, (_, h, id) => `${h} <a id="${id}"></a>`));

const sections = [
  { id: 'install-en', lang: 'en', title: 'Installation', html: render(md('docs/installation/INSTALL.en.md')) },
  { id: 'install-cs', lang: 'cs', title: 'Instalace', html: render(md('docs/installation/INSTALL.cs.md')) },
  { id: 'compatibility', lang: '*', title: 'Compatibility', html: render(md('docs/compatibility/COMPATIBILITY.md')) },
  { id: 'limitations', lang: '*', title: 'Limitations', html: render(md('docs/LIMITATIONS.md')) },
  { id: 'troubleshooting', lang: '*', title: 'Troubleshooting', html: render(md('docs/troubleshooting/TROUBLESHOOTING.md')) },
  { id: 'privacy-sec', lang: '*', title: 'Privacy', html: render(md('docs/PRIVACY.md')) },
  { id: 'licenses', lang: '*', title: 'Licences', html: render(md('THIRD_PARTY_LICENSES.md')) },
];

const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>GPSTorner – Documentation</title>
  <meta name="description" content="GPSTorner installation guide (English & Czech), compatibility, limitations, troubleshooting, privacy and licences." />
  <link rel="icon" href="/favicon.svg" type="image/svg+xml" />
  <meta name="theme-color" content="#0D0F12" />
</head>
<body>
  <header class="nav scrolled"><div class="wrap nav-inner">
    <a href="/" class="brand"><svg width="26" height="26" viewBox="0 0 64 64" aria-hidden="true"><path d="M32 5C20.1 5 10.5 14.4 10.5 26.1 10.5 41.6 32 59 32 59S53.5 41.6 53.5 26.1C53.5 14.4 43.9 5 32 5Z" fill="#4285FF"/><path d="M20.5 18.5H28.6L32 12.5L35.4 18.5H43.5V25H35.6V39.5L32 45.5L28.4 39.5V25H20.5Z" fill="#F7F8FA"/></svg><span>GPS<span class="muted">Torner</span> <span class="muted">Docs</span></span></a>
    <div class="nav-actions"><button class="lang" id="doc-lang">CZ</button><a class="btn btn-primary btn-sm" href="/app/">Open GPSTorner</a></div>
  </div></header>
  <main class="wrap doc" id="main">
    <nav aria-label="Documentation">
${sections.map((s) => `      <a href="#${s.id}" data-lang="${s.lang}">${s.title}</a>`).join('\n')}
    </nav>
    <div>
${sections.map((s) => `      <article id="${s.id}" data-lang="${s.lang}">${s.html}</article>`).join('\n')}
    </div>
  </main>
  <script type="module" src="/src/docs.ts"></script>
</body>
</html>
`;
mkdirSync(path.join(root, 'apps/website/docs'), { recursive: true });
writeFileSync(path.join(root, 'apps/website/docs/index.html'), html);
console.log('docs → apps/website/docs/index.html');
