import { RoutePlayer, PROFILES, kmhToMs, seededRandom, formatDuration, type LatLng, type TravelMode } from '@gpstorner/simulation-engine';

/**
 * Website demo: the real RoutePlayer on a stylised map. Canvas pixels map to a ~3 × 2 km area
 * around Prague's Old Town, so speeds, distances and ETA are physically meaningful.
 */
export function initDemo(canvas: HTMLCanvasElement, lang: () => 'en' | 'cs') {
  const ctx = canvas.getContext('2d')!;
  const ORIGIN = { lat: 50.095, lng: 14.40 };
  const SPAN = { lat: 0.018, lng: 0.042 };
  let w = 0, h = 0, dpr = 1;
  let points: LatLng[] = [];
  let player: RoutePlayer | null = null;
  let paused = false;
  let mode: TravelMode = 'walking';
  let trail: LatLng[] = [];
  const $ = (id: string) => document.getElementById(id)!;
  const toXY = (p: LatLng): [number, number] => [((p.lng - ORIGIN.lng) / SPAN.lng) * w, ((ORIGIN.lat - p.lat) / SPAN.lat) * h];
  const toLL = (x: number, y: number): LatLng => ({ lat: ORIGIN.lat - (y / h) * SPAN.lat, lng: ORIGIN.lng + (x / w) * SPAN.lng });

  let blocks: [number, number, number, number][] = [];
  function build() {
    dpr = Math.min(devicePixelRatio || 1, 2);
    w = canvas.clientWidth; h = canvas.clientHeight;
    canvas.width = w * dpr; canvas.height = h * dpr;
    const rnd = seededRandom(3);
    blocks = [];
    for (let x = 8; x < w; x += 46 + rnd() * 30) for (let y = 8; y < h; y += 40 + rnd() * 26) blocks.push([x, y, 30 + rnd() * 18, 24 + rnd() * 14]);
  }

  const t = (en: string, cz: string) => (lang() === 'cs' ? cz : en);
  function updateUi() {
    const st = player?.state();
    $('d-speed').textContent = `${((st?.speed ?? 0) * 3.6).toFixed(1)} km/h`;
    const d = st?.totalTravelled ?? 0;
    $('d-dist').textContent = d < 1000 ? `${Math.round(d)} m` : `${(d / 1000).toFixed(2)} km`;
    $('d-eta').textContent = st && st.phase !== 'finished' ? formatDuration(st.etaSec / warp()) : '–';
    ($('d-bar') as HTMLElement).style.width = `${Math.round((st?.progress ?? 0) * 100)}%`;
    $('d-hint').textContent = points.length < 2 ? t('Add at least two points.', 'Přidejte alespoň dva body.') : st?.phase === 'finished' ? t('Arrived.', 'V cíli.') : player ? (paused ? t('Paused.', 'Pozastaveno.') : t('Simulating…', 'Simuluji…')) : t('Ready – press Start.', 'Připraveno – stiskněte Spustit.');
    $('d-pause').textContent = paused ? t('Resume', 'Pokračovat') : t('Pause', 'Pauza');
  }
  const warp = () => Number(($('d-warp') as HTMLSelectElement).value) || 1;

  function draw() {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#14171B'; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#1B1F25';
    for (const [x, y, bw, bh] of blocks) { ctx.beginPath(); ctx.roundRect(x, y, bw, bh, 4); ctx.fill(); }
    ctx.strokeStyle = '#1B2D44'; ctx.lineWidth = 22; ctx.beginPath(); ctx.moveTo(w * 0.62, -10); ctx.bezierCurveTo(w * 0.5, h * 0.3, w * 0.7, h * 0.6, w * 0.55, h + 10); ctx.stroke();
    if (points.length > 1) {
      ctx.strokeStyle = 'rgba(66,133,255,.45)'; ctx.lineWidth = 4; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      ctx.beginPath(); points.forEach((p, i) => { const [x, y] = toXY(p); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }); ctx.stroke();
    }
    if (trail.length > 1) {
      ctx.strokeStyle = '#30D158'; ctx.lineWidth = 3;
      ctx.beginPath(); trail.forEach((p, i) => { const [x, y] = toXY(p); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }); ctx.stroke();
    }
    points.forEach((p, i) => {
      const [x, y] = toXY(p);
      ctx.fillStyle = '#fff'; ctx.strokeStyle = '#4285FF'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(x, y, 9, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#0D0F12'; ctx.font = '700 10px Inter, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(i === 0 ? 'A' : i === points.length - 1 ? 'B' : String(i), x, y + 0.5);
    });
    const st = player?.state();
    if (st) {
      const [x, y] = toXY(st.position);
      ctx.fillStyle = 'rgba(66,133,255,.22)'; ctx.beginPath(); ctx.arc(x, y, 18, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#4285FF'; ctx.strokeStyle = '#fff'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(x, y, 7, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }
  }

  let last = 0;
  function loop(ts: number) {
    const dt = last ? Math.min(0.25, (ts - last) / 1000) : 0;
    last = ts;
    if (player && !paused) {
      const st = player.step(dt * warp());
      const lastT = trail[trail.length - 1];
      if (!lastT || Math.abs(lastT.lat - st.position.lat) + Math.abs(lastT.lng - st.position.lng) > 0.00002) trail.push(st.position);
    }
    draw(); updateUi();
    requestAnimationFrame(loop);
  }

  canvas.addEventListener('click', (e) => {
    const r = canvas.getBoundingClientRect();
    points.push(toLL(e.clientX - r.left, e.clientY - r.top));
    player = null; trail = []; paused = false;
  });
  $('d-start').addEventListener('click', () => {
    if (points.length < 2) return;
    player = new RoutePlayer(points, { speed: kmhToMs(PROFILES[mode].speedKmh), accel: PROFILES[mode].accel });
    trail = []; paused = false;
  });
  $('d-pause').addEventListener('click', () => { if (player) paused = !paused; });
  $('d-clear').addEventListener('click', () => { points = []; player = null; trail = []; paused = false; });
  document.querySelectorAll<HTMLButtonElement>('.seg [data-mode]').forEach((b) => b.addEventListener('click', () => {
    mode = b.dataset.mode as TravelMode;
    document.querySelectorAll('.seg [data-mode]').forEach((x) => x.setAttribute('aria-checked', String(x === b)));
    if (player) player.setSpeed(kmhToMs(PROFILES[mode].speedKmh));
  }));
  // sensible default route so the demo is alive on first view
  build();
  points = [toLL(w * 0.12, h * 0.75), toLL(w * 0.4, h * 0.42), toLL(w * 0.85, h * 0.25)];
  addEventListener('resize', build);
  requestAnimationFrame(loop);
}
