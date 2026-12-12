import { useEffect, useRef, useState } from 'react';
import * as maplibregl from 'maplibre-gl';
import type { GeoJSONSource, StyleSpecification } from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';

maplibregl.setWorkerUrl(workerUrl);
import { basemaps } from '@gpstorner/map-engine';
import { circlePolygon, greatCirclePath, type LatLng, type SimSnapshot } from '@gpstorner/simulation-engine';
import { LocateFixed } from 'lucide-react';
import { useApp } from '../store/app';
import { engine } from '../sim/engine';
import { loadAirports } from '../lib/airports';
import { haptic } from '../lib/format';
import { useT } from '../i18n';

const EMPTY: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] };
const line = (pts: LatLng[]): GeoJSON.Feature => ({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: pts.map((p) => [p.lng, p.lat]) } });
const poly = (pts: LatLng[]): GeoJSON.Feature => ({ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [[...pts, pts[0]!].map((p) => [p.lng, p.lat])] } });
const fc = (features: GeoJSON.Feature[]): GeoJSON.FeatureCollection => ({ type: 'FeatureCollection', features });

const OFFLINE_STYLE: StyleSpecification = { version: 8, sources: {}, layers: [{ id: 'offline-bg', type: 'background', paint: { 'background-color': '#16191e' } }] };

const PIN_SVG = `<svg viewBox="0 0 30 40" width="30" height="40"><path d="M15 1C7.3 1 1 7.1 1 14.7 1 25 15 39 15 39s14-14 14-24.3C29 7.1 22.7 1 15 1Z" fill="#4285FF" stroke="#fff" stroke-width="2"/><circle cx="15" cy="14.5" r="5" fill="#fff"/></svg>`;
const PLANE_SVG = `<svg viewBox="0 0 24 24" width="34" height="34" fill="currentColor"><path d="M21 16v-2l-8-5V3.5a1.5 1.5 0 0 0-3 0V9l-8 5v2l8-2.5V19l-2 1.5V22l3.5-1 3.5 1v-1.5L13 19v-5.5z"/></svg>`;

function addOverlayLayers(map: maplibregl.Map) {
  const src = (id: string) => { if (!map.getSource(id)) map.addSource(id, { type: 'geojson', data: EMPTY }); };
  ['gt-walk', 'gt-route', 'gt-active', 'gt-trail', 'gt-flight'].forEach(src);
  const add = (l: maplibregl.LayerSpecification) => { if (!map.getLayer(l.id)) map.addLayer(l); };
  add({ id: 'gt-walk-fill', type: 'fill', source: 'gt-walk', paint: { 'fill-color': '#4285FF', 'fill-opacity': 0.1 } });
  add({ id: 'gt-walk-line', type: 'line', source: 'gt-walk', paint: { 'line-color': '#4285FF', 'line-width': 2, 'line-dasharray': [2, 2] } });
  add({ id: 'gt-flight-line', type: 'line', source: 'gt-flight', paint: { 'line-color': '#A1A7B3', 'line-width': 2, 'line-dasharray': [1, 2] } });
  add({ id: 'gt-route-casing', type: 'line', source: 'gt-route', layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': '#0D0F12', 'line-width': 7, 'line-opacity': 0.5 } });
  add({ id: 'gt-route-line', type: 'line', source: 'gt-route', layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': '#4285FF', 'line-width': 4, 'line-opacity': 0.55 } });
  add({ id: 'gt-active-line', type: 'line', source: 'gt-active', layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': '#4285FF', 'line-width': 4 } });
  add({ id: 'gt-trail-line', type: 'line', source: 'gt-trail', layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': '#30D158', 'line-width': 3, 'line-opacity': 0.9 } });
}

export function MapView() {
  const t = useT();
  const el = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const simMarker = useRef<maplibregl.Marker | null>(null);
  const previewMarker = useRef<maplibregl.Marker | null>(null);
  const wpMarkers = useRef<maplibregl.Marker[]>([]);
  const placeMarkers = useRef<maplibregl.Marker[]>([]);
  const [ready, setReady] = useState(0);
  const [follow, setFollow] = useState(true);
  const followRef = useRef(follow);
  followRef.current = follow;

  const basemap = useApp((s) => s.settings.basemap);
  const section = useApp((s) => s.section);
  const preview = useApp((s) => s.preview);
  const draft = useApp((s) => s.draftRoute);
  const walkArea = useApp((s) => s.walkArea);
  const flight = useApp((s) => s.flight);
  const places = useApp((s) => s.places);
  const showSaved = useApp((s) => s.settings.showSaved);
  const centerReq = useApp((s) => s.mapCenterRequest);

  // init
  useEffect(() => {
    if (!el.current) return;
    const def = basemaps(import.meta.env).find((b) => b.id === useApp.getState().settings.basemap)!;
    const map = new maplibregl.Map({
      container: el.current,
      style: def.style as string | StyleSpecification,
      center: [14.4205, 50.0875],
      zoom: 12,
      attributionControl: { compact: true },
      dragRotate: true,
      pitchWithRotate: true,
      maxPitch: 70,
    });
    mapRef.current = map;
    map.addControl(new maplibregl.NavigationControl({ visualizePitch: true, showCompass: true }), 'bottom-right');
    map.addControl(new maplibregl.ScaleControl({ unit: useApp.getState().settings.units === 'imperial' ? 'imperial' : 'metric' }), 'bottom-left');
    map.addControl(new maplibregl.FullscreenControl({ container: document.documentElement }), 'bottom-right');
    let styleErrorShown = false;
    map.on('error', (e) => {
      const msg = String((e as unknown as { error?: { message?: string } }).error?.message ?? '');
      if (!styleErrorShown && /style|Failed to fetch|NetworkError|load/i.test(msg) && !map.isStyleLoaded()) {
        styleErrorShown = true;
        useApp.getState().toast('error', t('err.mapStyle'));
        // Keep the app usable offline: plain background so routes, areas and markers still render.
        map.setStyle(OFFLINE_STYLE);
      }
    });
    map.on('style.load', () => { addOverlayLayers(map); setReady((n) => n + 1); });
    map.on('dragstart', () => setFollow(false));

    // sim marker
    const m = document.createElement('div');
    m.className = 'sim-marker';
    m.setAttribute('aria-label', 'Simulated location');
    m.innerHTML = '<div class="pulse"></div><div class="cone"></div><div class="dot"></div>';
    simMarker.current = new maplibregl.Marker({ element: m, rotationAlignment: 'map' });

    const unsub = engine.subscribe((s: SimSnapshot) => {
      const mk = simMarker.current!;
      if (!s.position) { mk.remove(); return; }
      mk.setLngLat([s.position.lng, s.position.lat]);
      if (!mk.getElement().isConnected) mk.addTo(map);
      const isFlight = s.mode === 'flight';
      const elx = mk.getElement();
      if (isFlight && !elx.classList.contains('plane-marker')) { elx.className = 'plane-marker'; elx.innerHTML = PLANE_SVG; }
      if (!isFlight && elx.classList.contains('plane-marker')) { elx.className = 'sim-marker'; elx.innerHTML = '<div class="pulse"></div><div class="cone"></div><div class="dot"></div>'; }
      if (isFlight) mk.setRotation(s.bearing);
      else {
        const cone = elx.querySelector<HTMLElement>('.cone');
        if (cone) { cone.style.transform = `rotate(${s.bearing}deg)`; cone.style.display = s.speedMs > 0.05 ? '' : 'none'; }
      }
      const tr = map.getSource('gt-trail') as GeoJSONSource | undefined;
      tr?.setData(s.trail.length > 1 ? fc([line([...s.trail, s.position])]) : EMPTY);
      if (followRef.current && s.status === 'active' && s.mode !== 'teleport') {
        const c = map.getCenter();
        const px = map.project([s.position.lng, s.position.lat]);
        const w = map.getContainer().clientWidth, h = map.getContainer().clientHeight;
        if (px.x < w * 0.25 || px.x > w * 0.75 || px.y < h * 0.25 || px.y > h * 0.75 || Math.abs(c.lat - s.position.lat) > 30) map.easeTo({ center: [s.position.lng, s.position.lat], duration: 600 });
      }
    });
    // active route line
    const unsub2 = engine.subscribe((s) => {
      const src = map.getSource('gt-active') as GeoJSONSource | undefined;
      const rp = engine.routePlayer;
      if (s.mode === 'route' && rp) src?.setData(fc([line(rp.points)]));
      else src?.setData(EMPTY);
    });

    // click / long-press / context menu
    const handlePick = (ll: maplibregl.LngLat) => {
      const p = { lat: ll.lat, lng: ((ll.lng + 540) % 360) - 180 };
      const st = useApp.getState();
      haptic();
      switch (st.section) {
        case 'routes': st.setDraft({ waypoints: [...st.draftRoute.waypoints, p], geometry: null, provider: null }); break;
        case 'walk': {
          const a = st.walkArea;
          if (a.kind === 'circle') st.setWalkArea({ ...a, center: p });
          else st.setWalkArea({ kind: 'polygon', ring: [...a.ring, p] });
          break;
        }
        case 'joystick': if (engine.snapshot().mode !== 'joystick') st.setPreview(p); break;
        case 'flight': break;
        default:
          st.setPreview(p);
          if (st.section !== 'teleport') st.setSection('teleport');
      }
    };
    map.on('click', (e) => handlePick(e.lngLat));
    map.on('contextmenu', (e) => { e.preventDefault(); handlePick(e.lngLat); });
    let pressTimer: ReturnType<typeof setTimeout> | null = null;
    let pressStart: { x: number; y: number } | null = null;
    map.on('touchstart', (e) => {
      if (e.originalEvent.touches.length !== 1) return;
      const tp = e.originalEvent.touches[0]!;
      pressStart = { x: tp.clientX, y: tp.clientY };
      const ll = e.lngLat;
      pressTimer = setTimeout(() => { haptic(20); const st = useApp.getState(); st.setPreview({ lat: ll.lat, lng: ll.lng }); st.setSection('teleport'); }, 550);
    });
    const cancel = (e?: maplibregl.MapTouchEvent) => {
      if (e && pressStart && e.originalEvent.touches[0]) {
        const tp = e.originalEvent.touches[0];
        if (Math.hypot(tp.clientX - pressStart.x, tp.clientY - pressStart.y) < 8) return;
      }
      if (pressTimer) clearTimeout(pressTimer);
      pressTimer = null;
    };
    map.on('touchmove', cancel);
    map.on('touchend', () => cancel());
    (window as unknown as { __gtMap?: maplibregl.Map }).__gtMap = map; // for e2e tests
    return () => { unsub(); unsub2(); map.remove(); mapRef.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // basemap switch
  const firstStyle = useRef(true);
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (firstStyle.current) { firstStyle.current = false; return; }
    const def = basemaps(import.meta.env).find((b) => b.id === basemap)!;
    map.setStyle(def.style as string | StyleSpecification);
  }, [basemap]);

  // preview marker
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (!preview) { previewMarker.current?.remove(); previewMarker.current = null; return; }
    if (!previewMarker.current) {
      const d = document.createElement('div');
      d.className = 'preview-marker';
      d.innerHTML = PIN_SVG;
      d.setAttribute('aria-label', 'Teleport target (draggable)');
      previewMarker.current = new maplibregl.Marker({ element: d, draggable: true, anchor: 'bottom' }).setLngLat([preview.lng, preview.lat]).addTo(map);
      previewMarker.current.on('dragend', () => {
        const ll = previewMarker.current!.getLngLat();
        useApp.getState().setPreview({ lat: ll.lat, lng: ll.lng });
      });
    } else previewMarker.current.setLngLat([preview.lng, preview.lat]);
  }, [preview]);

  // draft route + waypoints
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    (map.getSource('gt-route') as GeoJSONSource | undefined)?.setData(
      draft.geometry && draft.geometry.length > 1 ? fc([line(draft.geometry)]) : draft.waypoints.length > 1 ? fc([line(draft.waypoints)]) : EMPTY,
    );
    wpMarkers.current.forEach((m) => m.remove());
    wpMarkers.current = [];
    if (section !== 'routes') return;
    draft.waypoints.forEach((w, i) => {
      const d = document.createElement('div');
      d.className = 'wp-marker';
      d.textContent = i === 0 ? 'A' : i === draft.waypoints.length - 1 ? 'B' : String(i);
      const mk = new maplibregl.Marker({ element: d, draggable: true }).setLngLat([w.lng, w.lat]).addTo(map);
      mk.on('dragend', () => {
        const ll = mk.getLngLat();
        const st = useApp.getState();
        const wps = st.draftRoute.waypoints.map((x, j) => (j === i ? { ...x, lat: ll.lat, lng: ll.lng } : x));
        st.setDraft({ waypoints: wps, geometry: null, provider: null });
      });
      wpMarkers.current.push(mk);
    });
  }, [draft, section, ready]);

  // walk area
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    const src = map.getSource('gt-walk') as GeoJSONSource | undefined;
    if (walkArea.kind === 'circle' && walkArea.center) src?.setData(fc([poly(circlePolygon(walkArea.center, walkArea.radiusM).slice(0, -1))]));
    else if (walkArea.kind === 'polygon' && walkArea.ring.length >= 2) src?.setData(fc([walkArea.ring.length >= 3 ? poly(walkArea.ring) : line(walkArea.ring)]));
    else src?.setData(EMPTY);
  }, [walkArea, ready]);

  // flight arc
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    const src = map.getSource('gt-flight') as GeoJSONSource | undefined;
    if (!flight.from || !flight.to) { src?.setData(EMPTY); return; }
    let cancelled = false;
    void loadAirports().then((list) => {
      if (cancelled) return;
      const a = list.find((x) => x.iata === flight.from), b = list.find((x) => x.iata === flight.to);
      if (!a || !b) return;
      const path = greatCirclePath(a, b, 256);
      // split at antimeridian
      const segs: LatLng[][] = [[]];
      path.forEach((p, i) => { if (i && Math.abs(p.lng - path[i - 1]!.lng) > 180) segs.push([]); segs[segs.length - 1]!.push(p); });
      src?.setData(fc(segs.filter((s) => s.length > 1).map(line)));
      const bounds = new maplibregl.LngLatBounds();
      path.forEach((p) => bounds.extend([p.lng, p.lat]));
      map.fitBounds(bounds, { padding: 80, maxZoom: 8, duration: 800 });
    });
    return () => { cancelled = true; };
  }, [flight, ready]);

  // saved places markers
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    placeMarkers.current.forEach((m) => m.remove());
    placeMarkers.current = [];
    if (!showSaved) return;
    for (const p of places.slice(0, 500)) {
      const d = document.createElement('button');
      d.className = 'place-marker';
      d.style.background = p.color;
      d.title = p.name; // text only – never innerHTML with user data
      d.setAttribute('aria-label', p.name);
      d.addEventListener('click', (e) => { e.stopPropagation(); const st = useApp.getState(); st.setPreview({ lat: p.lat, lng: p.lng, label: p.name }); st.setSection('teleport'); });
      placeMarkers.current.push(new maplibregl.Marker({ element: d }).setLngLat([p.lng, p.lat]).addTo(map));
    }
  }, [places, showSaved]);

  // fly-to requests
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !centerReq) return;
    if (centerReq.bbox) map.fitBounds([[centerReq.bbox[0], centerReq.bbox[1]], [centerReq.bbox[2], centerReq.bbox[3]]], { padding: 60, maxZoom: 16, duration: 900 });
    else map.flyTo({ center: [centerReq.center.lng, centerReq.center.lat], zoom: centerReq.zoom ?? Math.max(map.getZoom(), 14), duration: 900 });
  }, [centerReq]);

  return (
    <div className="absolute inset-0">
      <div ref={el} className="h-full w-full" data-testid="map" />
      <button
        className={`gt-follow btn btn-icon panel absolute right-[10px] bottom-[250px] z-10 ${follow ? 'text-accent' : ''}`}
        title="Follow simulated location"
        aria-pressed={follow}
        onClick={() => {
          setFollow(true);
          const s = engine.snapshot();
          if (s.position) mapRef.current?.easeTo({ center: [s.position.lng, s.position.lat], zoom: Math.max(mapRef.current.getZoom(), 14) });
        }}
      >
        <LocateFixed size={17} />
      </button>
    </div>
  );
}
