import { seededRandom } from '@gpstorner/simulation-engine';

/** Atmospheric animated "night map": procedural streets, city lights and a navigation route. */
export function initHero(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext('2d')!;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let w = 0, h = 0, dpr = 1;
  let streets: [number, number, number, number, number][] = [];
  let lights: [number, number, number, number][] = [];
  let route: [number, number][] = [];
  let routeLen = 0;

  function build() {
    dpr = Math.min(devicePixelRatio || 1, 2);
    w = canvas.clientWidth; h = canvas.clientHeight;
    canvas.width = w * dpr; canvas.height = h * dpr;
    const rnd = seededRandom(7);
    streets = [];
    const step = 70;
    for (let x = -step; x < w + step; x += step * (0.6 + rnd())) streets.push([x, -20, x + (rnd() - 0.5) * 160, h + 20, rnd() < 0.18 ? 2.2 : 1]);
    for (let y = -step; y < h + step; y += step * (0.6 + rnd())) streets.push([-20, y, w + 20, y + (rnd() - 0.5) * 140, rnd() < 0.18 ? 2.2 : 1]);
    lights = Array.from({ length: Math.round((w * h) / 2600) }, () => [rnd() * w, rnd() * h, rnd() * 1.6 + 0.3, rnd()]);
    // route: smooth polyline across the lower third
    route = [];
    const pts = 7;
    for (let i = 0; i <= pts; i++) route.push([w * (0.08 + (0.84 * i) / pts), h * (0.72 - Math.sin(i * 0.9) * 0.12 - (i / pts) * 0.25)]);
    routeLen = 0;
    for (let i = 1; i < route.length; i++) routeLen += Math.hypot(route[i]![0] - route[i - 1]![0], route[i]![1] - route[i - 1]![1]);
  }

  function pointAt(d: number): [number, number] {
    let acc = 0;
    for (let i = 1; i < route.length; i++) {
      const a = route[i - 1]!, b = route[i]!;
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (acc + l >= d) { const f = (d - acc) / l; return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]; }
      acc += l;
    }
    return route[route.length - 1]!;
  }

  function draw(t: number) {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#0D0F12'; ctx.fillRect(0, 0, w, h);
    for (const [x1, y1, x2, y2, wd] of streets) {
      ctx.strokeStyle = wd > 1 ? 'rgba(66,133,255,0.09)' : 'rgba(161,167,179,0.06)';
      ctx.lineWidth = wd; ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
    }
    for (const [x, y, r, p] of lights) {
      const a = 0.25 + 0.35 * (reduce ? 0.5 : (Math.sin(t / 1400 + p * 12) + 1) / 2);
      ctx.fillStyle = `rgba(255, 214, 150, ${a * 0.55})`;
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
    }
    // route
    const prog = reduce ? 0.62 : ((t / 14000) % 1);
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.strokeStyle = 'rgba(66,133,255,0.18)'; ctx.lineWidth = 5;
    ctx.beginPath(); route.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.stroke();
    ctx.strokeStyle = '#4285FF'; ctx.lineWidth = 3;
    ctx.setLineDash([routeLen * prog, routeLen]); ctx.beginPath(); route.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.stroke(); ctx.setLineDash([]);
    const [px, py] = pointAt(routeLen * prog);
    const g = ctx.createRadialGradient(px, py, 0, px, py, 30); g.addColorStop(0, 'rgba(66,133,255,.45)'); g.addColorStop(1, 'rgba(66,133,255,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(px, py, 30, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#4285FF'; ctx.strokeStyle = '#fff'; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.arc(px, py, 6.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    if (!reduce && visible) requestAnimationFrame(draw);
  }
  let visible = true;
  new IntersectionObserver(([e]) => { const was = visible; visible = !!e?.isIntersecting; if (visible && !was) requestAnimationFrame(draw); }).observe(canvas);
  build();
  requestAnimationFrame(draw);
  let rt: ReturnType<typeof setTimeout>;
  addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(() => { build(); if (reduce) requestAnimationFrame(draw); }, 150); });
}
