/** Renders PNG icons + Open Graph image from the SVG brand assets using headless Chrome. */
import { chromium } from 'playwright-core';
import { readFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const icon = readFileSync(path.join(root, 'assets/branding/gpstorner-app-icon.svg'), 'utf8');
const mark = readFileSync(path.join(root, 'assets/branding/gpstorner-mark.svg'), 'utf8');
const out = path.join(root, 'assets/icons');
mkdirSync(out, { recursive: true });
const b = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const p = await b.newPage();
for (const s of [16, 32, 180, 192, 512, 1024]) {
  await p.setViewportSize({ width: s, height: s });
  await p.setContent(`<html><body style="margin:0;background:transparent">${icon.replace('<svg ', `<svg width="${s}" height="${s}" `)}</body></html>`);
  await p.screenshot({ path: path.join(out, s === 180 ? 'apple-touch-icon.png' : `icon-${s}.png`), omitBackground: true });
}
await p.setViewportSize({ width: 1200, height: 630 });
await p.setContent(`<html><body style="margin:0;width:1200px;height:630px;background:radial-gradient(ellipse at 70% 40%,#16233a,#0D0F12 60%);font-family:Inter,-apple-system,Segoe UI,sans-serif;color:#F7F8FA;display:flex;align-items:center;padding:0 90px;box-sizing:border-box">
<div style="flex:1"><div style="display:flex;align-items:center;gap:18px;font-size:34px;font-weight:650;letter-spacing:-.02em">${mark.replace('<svg ', '<svg width="64" height="64" ')}GPS<span style="color:#A1A7B3;font-weight:500;margin-left:-14px">Torner</span></div>
<div style="font-size:78px;font-weight:700;letter-spacing:-.045em;margin-top:40px;line-height:1">Explore any location.</div>
<div style="font-size:28px;color:#A1A7B3;margin-top:24px">Free GPS simulation · routes · joystick · flights</div></div>
<svg width="300" height="300" viewBox="0 0 300 300"><path d="M20 250 C80 180 120 200 160 140 S230 90 280 40" stroke="#4285FF" stroke-width="6" fill="none" stroke-linecap="round" stroke-dasharray="4 14"/><circle cx="160" cy="140" r="34" fill="#4285FF" opacity=".2"/><circle cx="160" cy="140" r="12" fill="#4285FF" stroke="#fff" stroke-width="4"/></svg>
</body></html>`);
await p.screenshot({ path: path.join(out, 'og-image.png') });
await b.close();
console.log('icons → assets/icons');
