/**
 * Assembles the Netlify site into ./dist:
 *   /            website (apps/website/dist)
 *   /app/        web app (apps/web-app/dist, base /app/)
 *   /downloads/  GPSTorner-Bridge.zip (bridge + local web-app build)
 * plus _headers, _redirects, robots.txt, sitemap.xml.  Then zips dist → releases/GPSTorner-Netlify.zip.
 */
import { cpSync, rmSync, mkdirSync, writeFileSync, readFileSync, existsSync, readdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'dist');
const SITE = (process.env.SITE_URL ?? process.env.URL ?? '').replace(/\/$/, '');
rmSync(dist, { recursive: true, force: true });
mkdirSync(dist, { recursive: true });
cpSync(path.join(root, 'apps/website/dist'), dist, { recursive: true });
cpSync(path.join(root, 'apps/web-app/dist'), path.join(dist, 'app'), { recursive: true });

// Bridge download
const stage = path.join(root, 'releases/.stage/GPSTorner');
rmSync(path.join(root, 'releases/.stage'), { recursive: true, force: true });
mkdirSync(stage, { recursive: true });
// Layout: GPSTorner/{launchers, NAVOD.txt, app/{src, public, package.json, README.md, LICENSE}}
for (const f of ['package.json', 'README.md', 'src']) cpSync(path.join(root, 'apps/bridge', f), path.join(stage, 'app', f), { recursive: true });
cpSync(path.join(root, 'apps/web-app/dist-local'), path.join(stage, 'app/public'), { recursive: true });
cpSync(path.join(root, 'LICENSE'), path.join(stage, 'app/LICENSE'));
cpSync(path.join(root, 'apps/bridge/launchers'), stage, { recursive: true });
mkdirSync(path.join(dist, 'downloads'), { recursive: true });
execFileSync('zip', ['-qrX', path.join(dist, 'downloads/GPSTorner-Bridge.zip'), 'GPSTorner'], { cwd: path.join(root, 'releases/.stage') });
cpSync(path.join(dist, 'downloads/GPSTorner-Bridge.zip'), path.join(root, 'releases/GPSTorner-Bridge.zip'));
rmSync(path.join(root, 'releases/.stage'), { recursive: true, force: true });

// Linux desktop package – only linked if it was really built (pnpm --filter @gpstorner/desktop build)
const debDir = path.join(root, 'apps/desktop/target/release/bundle/deb');
const deb = existsSync(debDir) ? readdirSync(debDir).find((f) => f.endsWith('.deb')) : null;
const indexPath = path.join(dist, 'index.html');
if (deb) {
  cpSync(path.join(debDir, deb), path.join(dist, 'downloads', deb));
  cpSync(path.join(debDir, deb), path.join(root, 'releases', deb));
  writeFileSync(indexPath, readFileSync(indexPath, 'utf8').replace(/href="\/downloads\/GPSTorner_[^"]+\.deb"/, `href="/downloads/${deb}"`));
} else {
  console.warn('No desktop .deb built – removing the Linux download button');
  writeFileSync(indexPath, readFileSync(indexPath, 'utf8').replace(/\s*<a [^>]*data-requires="linux-deb"[^>]*>[^<]*<\/a>/, ''));
}

// Netlify file-based config (works with Netlify Drop) – derived from netlify.toml
const toml = readFileSync(path.join(root, 'netlify.toml'), 'utf8');
const csp = /Content-Security-Policy = "([^"]+)"/.exec(toml)[1];
writeFileSync(path.join(dist, '_headers'), `/*
  Content-Security-Policy: ${csp}
  X-Content-Type-Options: nosniff
  X-Frame-Options: DENY
  Referrer-Policy: strict-origin-when-cross-origin
  Permissions-Policy: geolocation=(self), camera=(), microphone=(), payment=(), usb=()
  Cross-Origin-Opener-Policy: same-origin
  Strict-Transport-Security: max-age=31536000; includeSubDomains
/assets/*
  Cache-Control: public, max-age=31536000, immutable
/app/assets/*
  Cache-Control: public, max-age=31536000, immutable
/downloads/*
  Content-Disposition: attachment
`);
writeFileSync(path.join(dist, '_redirects'), '/app/*  /app/index.html  200\n');
writeFileSync(path.join(dist, 'robots.txt'), `User-agent: *\nAllow: /\n${SITE ? `Sitemap: ${SITE}/sitemap.xml\n` : ''}`);
const base = SITE || 'https://gpstorner.netlify.app';
writeFileSync(path.join(dist, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url><loc>${base}/</loc><changefreq>monthly</changefreq><priority>1.0</priority></url>
  <url><loc>${base}/docs/</loc><changefreq>monthly</changefreq><priority>0.8</priority></url>
  <url><loc>${base}/app/</loc><changefreq>monthly</changefreq><priority>0.9</priority></url>
</urlset>
`);
// absolute OG image when the site URL is known
if (SITE) {
  const idx = path.join(dist, 'index.html');
  writeFileSync(idx, readFileSync(idx, 'utf8').replace('content="/og-image.png"', `content="${SITE}/og-image.png"`).replace('<meta name="theme-color"', `<link rel="canonical" href="${SITE}/" />\n  <meta name="theme-color"`));
}
mkdirSync(path.join(root, 'releases'), { recursive: true });
rmSync(path.join(root, 'releases/GPSTorner-Netlify.zip'), { force: true });
execFileSync('zip', ['-qr', path.join(root, 'releases/GPSTorner-Netlify.zip'), '.'], { cwd: dist });
console.log(`dist assembled${SITE ? ` for ${SITE}` : ' (set SITE_URL for absolute sitemap/canonical)'} → releases/GPSTorner-Netlify.zip`);
if (!existsSync(path.join(dist, 'app/index.html'))) throw new Error('web app missing');
