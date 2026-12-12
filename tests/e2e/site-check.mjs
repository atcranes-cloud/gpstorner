import { chromium } from 'playwright-core';
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
const root = '/home/user/GPSTorner/dist';
const types = {'.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.json':'application/json','.ico':'image/x-icon','.webmanifest':'application/manifest+json','.zip':'application/zip'};
const srv = http.createServer((q,r)=>{let p=decodeURIComponent(q.url.split('?')[0]); let f=path.join(root,p); if(fs.existsSync(f)&&fs.statSync(f).isDirectory()) f=path.join(f,'index.html'); if(!fs.existsSync(f)){ if(p.startsWith('/app')) f=path.join(root,'app/index.html'); else {r.writeHead(404);return r.end();}} r.writeHead(200,{'content-type':types[path.extname(f)]||'application/octet-stream'}); fs.createReadStream(f).pipe(r);}).listen(7499);
const b = await chromium.launch({executablePath:'/usr/bin/google-chrome'});
const out=[];
for (const vp of [[390,844],[1440,900]]) for (const page of ['/','/docs/']) {
  const p = await b.newPage({viewport:{width:vp[0],height:vp[1]}});
  const errs=[]; p.on('console',m=>m.type()==='error'&&errs.push(m.text())); p.on('pageerror',e=>errs.push(e.message));
  await p.route(/^https?:\/\/(?!127\.0\.0\.1)/, r=>r.abort());
  await p.goto('http://127.0.0.1:7499'+page); await p.waitForTimeout(1200);
  const overflow = await p.evaluate(()=>document.documentElement.scrollWidth>window.innerWidth);
  const links = await p.evaluate(()=>[...document.querySelectorAll('a[href^="/"]')].map(a=>a.getAttribute('href')));
  const bad=[]; for (const l of new Set(links)) { const res = await fetch('http://127.0.0.1:7499'+l.split('#')[0]); if(res.status!==200) bad.push(l+':'+res.status); }
  await p.screenshot({path:`/home/user/GPSTorner/test-results/site-${page==='/'?'home':'docs'}-${vp[0]}.png`, fullPage:false});
  out.push({page,vp:vp.join('x'),errs,overflow,badLinks:bad});
  await p.close();
}
// language toggle
const p = await b.newPage(); await p.goto('http://127.0.0.1:7499/'); 
const t = await p.evaluate(()=>document.documentElement.lang); out.push({lang:t});
console.log(JSON.stringify(out,null,1)); await b.close(); srv.close();
