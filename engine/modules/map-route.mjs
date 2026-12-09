// Reels Studio v3.2 — Real 3D OpenStreetMap Route Video Engine (MapLibre GL JS BSD-3 + Clean Offline Vector Fallback)
// MIT License · 0 npm runtime deps · 0 watermark · 0 paywall

import fs from 'node:fs';
import path from 'node:path';
import { ERROR_CODES, ReelsStudioError } from '../core/errors.mjs';
import { REPO_ROOT, VERSION, ZERO_PAYWALL, ZERO_WATERMARK } from '../core/kernel.mjs';
import { ensureDirSafe, guardNotOverwriteSource, publishStagedFile, withSafeTempDir } from '../core/paths.mjs';

const VENDOR_DIR = path.join(REPO_ROOT, 'engine', 'web', 'vendor');

const MAP_THEMES = Object.freeze({
  'dark-gold': {
    label: 'BĐS Đêm Kiến Trúc · Tuyến Vàng Neon (OpenFreeMap 3D)',
    bg: '#050C1D',
    panelBg: 'rgba(9, 18, 38, 0.88)',
    border: 'rgba(250, 204, 21, 0.45)',
    accent: '#FACC15',
    accent2: '#38BDF8',
    text: '#F8FAFC',
    muted: '#CBD5E1',
    styleUrl: 'https://tiles.openfreemap.org/styles/liberty',
    darkPaint: {
      bg: '#071124',
      water: '#0C2A57',
      park: '#0A2233',
      road: '#24416E',
      building: '#162B4E',
      label: '#DCE8FF',
    },
  },
  'light-editorial': {
    label: 'Du Lịch & Bản Tin · Giấy Sáng Biên Tập (OpenFreeMap 3D)',
    bg: '#F4F1EA',
    panelBg: 'rgba(255, 253, 248, 0.94)',
    border: 'rgba(15, 23, 42, 0.22)',
    accent: '#1D4ED8',
    accent2: '#EA580C',
    text: '#0F172A',
    muted: '#475569',
    styleUrl: 'https://tiles.openfreemap.org/styles/liberty',
    darkPaint: null,
  },
  'satellite-cyan': {
    label: 'Hạ Tầng & Quy Hoạch · Xanh Cyan Radar (OpenFreeMap 3D)',
    bg: '#04121F',
    panelBg: 'rgba(6, 20, 36, 0.88)',
    border: 'rgba(34, 211, 238, 0.45)',
    accent: '#22D3EE',
    accent2: '#4ADE80',
    text: '#F8FAFC',
    muted: '#94A3B8',
    styleUrl: 'https://tiles.openfreemap.org/styles/liberty',
    darkPaint: {
      bg: '#04121F',
      water: '#083344',
      park: '#062629',
      road: '#164E63',
      building: '#0E3A4D',
      label: '#CFFAFE',
    },
  },
});

export function haversineKm(lat1, lng1, lat2, lng2) {
  const R = 6371.0;
  const toRad = (deg) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function parseStopsSpec(rawStops) {
  if (Array.isArray(rawStops)) {
    return rawStops.map((s, idx) => {
      const lat = Number(s.lat);
      const lng = Number(s.lng ?? s.lon);
      if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
        throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Invalid stop[${idx}] coordinates: ${JSON.stringify(s)}`);
      }
      return {
        name: String(s.name || `Điểm ${idx + 1}`).trim(),
        sub: String(s.sub || '').trim(),
        lat,
        lng,
      };
    });
  }

  const raw = String(rawStops || '').trim();
  if (!raw) {
    throw new ReelsStudioError(
      ERROR_CODES.INPUT_INVALID,
      '--stops "Tên 1,lat,lng;Tên 2,lat,lng" (or --stops-json <file.json>) is required',
    );
  }
  const parts = raw.split(';').map((p) => p.trim()).filter(Boolean);
  if (parts.length < 2) {
    throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, 'At least 2 stops are required to draw a route');
  }
  return parts.map((p, idx) => {
    const segs = p.split(',').map((x) => x.trim());
    if (segs.length < 3) {
      throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Invalid stop "${p}" (expected "Name,lat,lng[,subtitle]")`);
    }
    const name = segs[0] || `Điểm ${idx + 1}`;
    const lat = Number.parseFloat(segs[1]);
    const lng = Number.parseFloat(segs[2]);
    const sub = segs.slice(3).join(', ');
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
      throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, `Invalid coordinates in stop "${p}"`);
    }
    return { name, sub, lat, lng };
  });
}

export function computeRouteMetrics(stops, speedKmh = 32) {
  const safeSpeed = Math.max(4, Math.min(300, Number(speedKmh) || 32));
  let totalKm = 0;
  const enriched = stops.map((s, idx) => {
    let legKm = 0;
    if (idx > 0) {
      legKm = haversineKm(stops[idx - 1].lat, stops[idx - 1].lng, s.lat, s.lng) * 1.18; // urban road factor
      totalKm += legKm;
    }
    return {
      ...s,
      leg_km: Number(legKm.toFixed(2)),
      cum_km: Number(totalKm.toFixed(2)),
      cum_min: Math.max(1, Math.round((totalKm / safeSpeed) * 60)),
    };
  });
  return {
    stops: enriched,
    total_km: Number(totalKm.toFixed(2)),
    total_min: Math.max(1, Math.round((totalKm / safeSpeed) * 60)),
    speed_kmh: safeSpeed,
  };
}

function escapeHtml(s) {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function buildMapRouteHtml({
  title,
  kicker,
  footer,
  metrics,
  duration,
  themeId,
  pitch,
  offlineOnly,
}) {
  const theme = MAP_THEMES[themeId] || MAP_THEMES['dark-gold'];
  const safeTitle = escapeHtml(title || `${metrics.stops[0].name} → ${metrics.stops[metrics.stops.length - 1].name}`);
  const safeKicker = escapeHtml(kicker || 'BẢN ĐỒ TUYẾN 3D · OPENSTREETMAP');
  const safeFooter = escapeHtml(footer || `Reels Studio v${VERSION} · MapLibre GL + OSM · 0 Watermark`);
  const payloadJson = JSON.stringify({
    stops: metrics.stops,
    totalKm: metrics.total_km,
    totalMin: metrics.total_min,
    duration,
    pitch,
    offlineOnly: Boolean(offlineOnly),
    theme,
  });

  return `<!doctype html>
<html lang="vi">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=1080,height=1920,initial-scale=1" />
  <title>${safeTitle}</title>
  <link rel="stylesheet" href="./maplibre-gl.css" />
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html, body {
      width: 1080px; height: 1920px; overflow: hidden;
      background: ${theme.bg}; color: ${theme.text};
      font-family: -apple-system, BlinkMacSystemFont, "Helvetica Neue", "Inter", sans-serif;
    }
    #stage { position: relative; width: 1080px; height: 1920px; overflow: hidden; }
    #map { position: absolute; inset: 0; width: 1080px; height: 1920px; z-index: 1; }
    #fallback-svg { position: absolute; inset: 0; width: 1080px; height: 1920px; z-index: 2; pointer-events: none; }
    .maplibregl-ctrl-bottom-left, .maplibregl-ctrl-bottom-right { display: none !important; }
    #vignette {
      position: absolute; inset: 0; z-index: 5; pointer-events: none;
      background: linear-gradient(180deg, rgba(5,12,29,0.72) 0%, rgba(5,12,29,0.08) 32%, rgba(5,12,29,0.08) 64%, rgba(5,12,29,0.82) 100%);
    }
    /* Top HUD inside 9:16 Safe Zone */
    #top-hud { position: absolute; top: 190px; left: 64px; right: 150px; z-index: 20; }
    .kicker {
      display: inline-block; padding: 8px 20px; border-radius: 999px;
      background: ${theme.panelBg}; border: 1.5px solid ${theme.border};
      color: ${theme.accent}; font-size: 21px; font-weight: 800;
      letter-spacing: 0.13em; text-transform: uppercase; margin-bottom: 14px;
    }
    #stop-meta { font-size: 23px; font-weight: 800; color: ${theme.accent2}; letter-spacing: 0.08em; text-transform: uppercase; margin-bottom: 6px; }
    #stop-title {
      font-family: Georgia, "Times New Roman", serif; font-style: italic;
      font-size: 62px; line-height: 1.08; font-weight: 700;
      text-shadow: 0 8px 28px rgba(0,0,0,0.45);
    }
    #stop-sub { font-size: 26px; font-weight: 600; color: ${theme.muted}; margin-top: 8px; }
    #telemetry { position: absolute; top: 490px; left: 64px; display: flex; gap: 16px; z-index: 20; }
    .stat-box {
      background: ${theme.panelBg}; border: 1.5px solid ${theme.border};
      border-radius: 18px; padding: 15px 24px; min-width: 210px;
      backdrop-filter: blur(12px);
    }
    .stat-val { font-size: 40px; font-weight: 900; color: ${theme.accent}; font-variant-numeric: tabular-nums; line-height: 1.05; }
    .stat-lbl { font-size: 17px; font-weight: 700; color: ${theme.muted}; letter-spacing: 0.08em; text-transform: uppercase; margin-top: 5px; }
    #bottom-card {
      position: absolute; left: 64px; right: 150px; bottom: 430px; z-index: 22;
      background: ${theme.panelBg}; border: 2px solid ${theme.border};
      border-radius: 26px; padding: 24px 30px; backdrop-filter: blur(14px);
      box-shadow: 0 24px 60px rgba(0,0,0,0.42);
    }
    .badge {
      display: inline-block; background: ${theme.accent}; color: #0F172A;
      font-size: 19px; font-weight: 900; letter-spacing: 0.08em; text-transform: uppercase;
      padding: 5px 15px; border-radius: 999px; margin-bottom: 12px;
    }
    #card-text { font-size: 32px; line-height: 1.32; font-weight: 700; }
    #card-foot { margin-top: 12px; font-size: 19px; color: ${theme.accent2}; font-weight: 600; }
  </style>
</head>
<body>
  <div id="stage">
    <div id="map"></div>
    <svg id="fallback-svg" viewBox="0 0 1080 1920" fill="none"></svg>
    <div id="vignette"></div>

    <div id="top-hud">
      <div class="kicker">${safeKicker}</div>
      <div id="stop-meta">01 / ${String(metrics.stops.length).padStart(2, '0')} · XUẤT PHÁT</div>
      <h1 id="stop-title">${escapeHtml(metrics.stops[0].name)}</h1>
      <div id="stop-sub">${escapeHtml(metrics.stops[0].sub || safeTitle)}</div>
    </div>

    <div id="telemetry">
      <div class="stat-box">
        <div class="stat-val" id="km-val">0,0 KM</div>
        <div class="stat-lbl">QUÃNG ĐƯỜNG</div>
      </div>
      <div class="stat-box">
        <div class="stat-val" id="min-val">≈ 1 PHÚT</div>
        <div class="stat-lbl">DI CHUYỂN</div>
      </div>
    </div>

    <div id="bottom-card">
      <div class="badge" id="card-badge">MỐC 01</div>
      <div id="card-text">${safeTitle}</div>
      <div id="card-foot">${safeFooter}</div>
    </div>
  </div>

  <script src="./maplibre-gl.js"></script>
  <script>
    const DATA = ${payloadJson.replace(/</g, '\\u003c').replace(/>/g, '\\u003e')};
    window.DURATION = DATA.duration;
    window.ready = false;

    const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
    const smooth = (t, a, b) => {
      const x = clamp((t - a) / Math.max(1e-5, b - a), 0, 1);
      return x * x * x * (x * (x * 6 - 15) + 10);
    };

    const stops = DATA.stops;
    const coords = stops.map((s) => [s.lng, s.lat]);

    // Interpolate dense polyline along stops
    function buildDenseCoords(pts, stepsPerSeg = 40) {
      const out = [];
      for (let i = 0; i < pts.length - 1; i++) {
        const [x0, y0] = pts[i];
        const [x1, y1] = pts[i + 1];
        for (let k = 0; k < stepsPerSeg; k++) {
          const f = k / stepsPerSeg;
          out.push([x0 + (x1 - x0) * f, y0 + (y1 - y0) * f]);
        }
      }
      out.push(pts[pts.length - 1]);
      return out;
    }
    const dense = buildDenseCoords(coords, 48);

    const avgLng = coords.reduce((a, c) => a + c[0], 0) / coords.length;
    const avgLat = coords.reduce((a, c) => a + c[1], 0) / coords.length;
    const spanLng = Math.max(0.008, Math.max(...coords.map((c) => c[0])) - Math.min(...coords.map((c) => c[0])));
    const spanLat = Math.max(0.008, Math.max(...coords.map((c) => c[1])) - Math.min(...coords.map((c) => c[1])));
    const baseZoom = clamp(13.8 - Math.log2(Math.max(spanLng, spanLat) / 0.015), 9.2, 15.6);

    const stopMeta = document.getElementById('stop-meta');
    const stopTitle = document.getElementById('stop-title');
    const stopSub = document.getElementById('stop-sub');
    const kmVal = document.getElementById('km-val');
    const minVal = document.getElementById('min-val');
    const cardBadge = document.getElementById('card-badge');
    const cardText = document.getElementById('card-text');
    const fallbackSvg = document.getElementById('fallback-svg');

    let map = null;
    let mapReady = false;

    function renderFallbackSvg(prog) {
      const minLng = Math.min(...coords.map((c) => c[0])) - spanLng * 0.25;
      const maxLng = Math.max(...coords.map((c) => c[0])) + spanLng * 0.25;
      const minLat = Math.min(...coords.map((c) => c[1])) - spanLat * 0.25;
      const maxLat = Math.max(...coords.map((c) => c[1])) + spanLat * 0.25;
      const proj = ([lng, lat]) => [
        150 + ((lng - minLng) / Math.max(1e-5, maxLng - minLng)) * 780,
        1260 - ((lat - minLat) / Math.max(1e-5, maxLat - minLat)) * 560,
      ];
      const allPts = dense.map(proj);
      const cut = Math.max(2, Math.round(allPts.length * prog));
      const activePts = allPts.slice(0, cut);
      const dFull = allPts.map((p, i) => (i === 0 ? 'M' : 'L') + p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join(' ');
      const dAct = activePts.map((p, i) => (i === 0 ? 'M' : 'L') + p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join(' ');
      const head = activePts[activePts.length - 1];
      const escXml = (v) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
      const pins = stops.map((s) => {
        const [px, py] = proj([s.lng, s.lat]);
        return '<g transform="translate(' + px.toFixed(1) + ',' + py.toFixed(1) + ')">' +
          '<circle r="16" fill="' + DATA.theme.accent + '" stroke="#fff" stroke-width="4"/>' +
          '<rect x="-110" y="-66" width="220" height="40" rx="12" fill="rgba(9,18,38,0.9)" stroke="' + DATA.theme.accent + '" stroke-width="2"/>' +
          '<text x="0" y="-39" fill="#fff" font-size="20" font-weight="800" text-anchor="middle">' + escXml(s.name.slice(0, 18)) + '</text>' +
          '</g>';
      }).join('');
      fallbackSvg.innerHTML =
        '<defs><pattern id="g" width="54" height="54" patternUnits="userSpaceOnUse"><path d="M54 0L0 0 0 54" fill="none" stroke="rgba(148,163,184,0.14)" stroke-width="1.2"/></pattern></defs>' +
        '<rect width="1080" height="1920" fill="' + DATA.theme.bg + '"/><rect width="1080" height="1920" fill="url(#g)"/>' +
        '<path d="' + dFull + '" stroke="rgba(250,204,21,0.22)" stroke-width="12" stroke-linecap="round"/>' +
        '<path d="' + dAct + '" stroke="' + DATA.theme.accent + '" stroke-width="12" stroke-linecap="round"/>' +
        pins +
        '<circle cx="' + head[0].toFixed(1) + '" cy="' + head[1].toFixed(1) + '" r="18" fill="#fff"/>';
    }

    function updateHud(prog) {
      const km = DATA.totalKm * prog;
      const mins = Math.max(1, Math.round(DATA.totalMin * prog));
      kmVal.textContent = km.toFixed(1).replace('.', ',') + ' KM';
      minVal.textContent = '≈ ' + mins + ' PHÚT';

      const idx = Math.min(stops.length - 1, Math.floor(prog * stops.length));
      const st = stops[idx];
      stopMeta.textContent = String(idx + 1).padStart(2, '0') + ' / ' + String(stops.length).padStart(2, '0') + (idx === 0 ? ' · XUẤT PHÁT' : idx === stops.length - 1 ? ' · ĐÍCH ĐẾN' : ' · ĐIỂM QUA');
      stopTitle.textContent = st.name;
      stopSub.textContent = st.sub || ('Tọa độ ' + st.lat.toFixed(4) + ', ' + st.lng.toFixed(4));
      cardBadge.textContent = 'MỐC ' + String(idx + 1).padStart(2, '0') + ' · ' + st.cum_km.toFixed(1).replace('.', ',') + ' KM';
      cardText.textContent = st.sub || ('Kết nối ' + stops[0].name + ' đến ' + st.name + ' chỉ khoảng ' + st.cum_min + ' phút.');
    }

    function updateMap(prog) {
      if (!mapReady || !map) {
        renderFallbackSvg(prog);
        return;
      }
      fallbackSvg.innerHTML = '';
      const cut = Math.max(2, Math.round(dense.length * prog));
      const subCoords = dense.slice(0, cut);
      const head = subCoords[subCoords.length - 1];
      const srcAct = map.getSource('route-active');
      if (srcAct) {
        srcAct.setData({ type: 'Feature', geometry: { type: 'LineString', coordinates: subCoords } });
      }
      const srcHead = map.getSource('route-head');
      if (srcHead) {
        srcHead.setData({ type: 'Feature', geometry: { type: 'Point', coordinates: head } });
      }
      const bearing = -18 + prog * 42;
      const zoom = baseZoom + 0.65 * Math.sin(Math.PI * prog);
      map.jumpTo({
        center: [
          avgLng * 0.45 + head[0] * 0.55,
          avgLat * 0.45 + head[1] * 0.55,
        ],
        zoom,
        pitch: DATA.pitch,
        bearing,
      });
    }

    window.seek = function seek(t) {
      const time = clamp(Number(t) || 0, 0, window.DURATION);
      const prog = smooth(time, 0.35, Math.max(1.0, window.DURATION - 1.2));
      updateHud(prog);
      updateMap(prog);
    };

    if (!DATA.offlineOnly && typeof maplibregl !== 'undefined') {
      try {
        map = new maplibregl.Map({
          container: 'map',
          interactive: false,
          attributionControl: false,
          preserveDrawingBuffer: true,
          center: [avgLng, avgLat],
          zoom: baseZoom,
          pitch: DATA.pitch,
          bearing: -18,
          style: DATA.theme.styleUrl,
        });
        map.on('load', () => {
          // Restyle OpenFreeMap Liberty 3D vector layers cleanly into architectural dark mode when requested
          if (DATA.theme.darkPaint) {
            const dp = DATA.theme.darkPaint;
            for (const layer of (map.getStyle().layers || [])) {
              const id = String(layer.id || '').toLowerCase();
              try {
                if (layer.type === 'background') {
                  map.setPaintProperty(layer.id, 'background-color', dp.bg);
                } else if (layer.type === 'fill') {
                  if (id.includes('water')) map.setPaintProperty(layer.id, 'fill-color', dp.water);
                  else if (id.includes('park') || id.includes('grass') || id.includes('wood') || id.includes('landcover') || id.includes('green')) map.setPaintProperty(layer.id, 'fill-color', dp.park);
                  else if (id.includes('building')) map.setPaintProperty(layer.id, 'fill-color', dp.building);
                  else map.setPaintProperty(layer.id, 'fill-color', dp.bg);
                } else if (layer.type === 'fill-extrusion') {
                  map.setPaintProperty(layer.id, 'fill-extrusion-color', dp.building);
                  map.setPaintProperty(layer.id, 'fill-extrusion-opacity', 0.86);
                } else if (layer.type === 'line') {
                  if (id.includes('water') || id.includes('river')) map.setPaintProperty(layer.id, 'line-color', dp.water);
                  else map.setPaintProperty(layer.id, 'line-color', dp.road);
                } else if (layer.type === 'symbol') {
                  map.setPaintProperty(layer.id, 'text-color', dp.label);
                  map.setPaintProperty(layer.id, 'text-halo-color', dp.bg);
                  map.setPaintProperty(layer.id, 'text-halo-width', 1.6);
                }
              } catch {}
            }
          }

          map.addSource('route-ghost', { type: 'geojson', data: { type: 'Feature', geometry: { type: 'LineString', coordinates: dense } } });
          map.addLayer({ id: 'route-ghost-line', type: 'line', source: 'route-ghost', paint: { 'line-color': DATA.theme.accent, 'line-opacity': 0.25, 'line-width': 10 } });

          map.addSource('route-active', { type: 'geojson', data: { type: 'Feature', geometry: { type: 'LineString', coordinates: dense.slice(0, 2) } } });
          map.addLayer({ id: 'route-glow', type: 'line', source: 'route-active', paint: { 'line-color': DATA.theme.accent, 'line-opacity': 0.55, 'line-width': 20, 'line-blur': 8 } });
          map.addLayer({ id: 'route-core', type: 'line', source: 'route-active', paint: { 'line-color': '#FFFFFF', 'line-width': 6 } });

          map.addSource('stops', {
            type: 'geojson',
            data: {
              type: 'FeatureCollection',
              features: stops.map((s) => ({ type: 'Feature', properties: { name: s.name }, geometry: { type: 'Point', coordinates: [s.lng, s.lat] } })),
            },
          });
          map.addLayer({ id: 'stops-outer', type: 'circle', source: 'stops', paint: { 'circle-radius': 18, 'circle-color': DATA.theme.accent2, 'circle-opacity': 0.35 } });
          map.addLayer({ id: 'stops-dot', type: 'circle', source: 'stops', paint: { 'circle-radius': 9, 'circle-color': DATA.theme.accent, 'circle-stroke-color': '#FFFFFF', 'circle-stroke-width': 3 } });

          map.addSource('route-head', { type: 'geojson', data: { type: 'Feature', geometry: { type: 'Point', coordinates: dense[0] } } });
          map.addLayer({ id: 'route-head-glow', type: 'circle', source: 'route-head', paint: { 'circle-radius': 24, 'circle-color': DATA.theme.accent, 'circle-opacity': 0.45, 'circle-blur': 0.6 } });
          map.addLayer({ id: 'route-head-dot', type: 'circle', source: 'route-head', paint: { 'circle-radius': 11, 'circle-color': '#FFFFFF', 'circle-stroke-color': DATA.theme.accent, 'circle-stroke-width': 4 } });

          mapReady = true;
          window.seek(0);
          setTimeout(() => { window.ready = true; }, 1600);
        });
        map.on('error', () => {
          if (!window.ready) {
            mapReady = false;
            window.seek(0);
            window.ready = true;
          }
        });
        setTimeout(() => {
          if (!window.ready) {
            window.seek(0);
            window.ready = true;
          }
        }, 6500);
      } catch {
        window.seek(0);
        window.ready = true;
      }
    } else {
      window.seek(0);
      window.ready = true;
    }
  </script>
</body>
</html>
`;
}

export default {
  name: 'map-route',
  version: '3.2.0',
  provides: ['map-route'],
  needs: ['scenes'],

  register(api) {
    api.registerService('map-route', {
      MAP_THEMES,
      parseStopsSpec,
      computeRouteMetrics,
      buildMapRouteHtml,
      haversineKm,
    });

    api.registerCommand({
      name: 'map-route',
      summary: 'Generate real 3D OpenStreetMap route animation (MapLibre GL JS BSD-3) & optional 30fps WebGL MP4',
      usage: 'reels-studio map-route --stops "Name1,lat,lng;Name2,lat,lng" --out-dir <dir> [--title "..."] [--theme dark-gold|light-editorial|satellite-cyan] [--duration 16] [--pitch 52] [--speed-kmh 32] [--offline-only] [--render --out <file.mp4>]',
      async run({ flags, run }) {
        const outDirArg = flags['out-dir'] || (flags.out ? path.dirname(String(flags.out)) : '');
        if (!outDirArg) {
          throw new ReelsStudioError(ERROR_CODES.INPUT_INVALID, '--out-dir <dir> (or --out <file.mp4>) is required');
        }
        let stopsRaw = flags.stops;
        const sources = [];
        if (flags['stops-json']) {
          const absJson = path.resolve(String(flags['stops-json']));
          if (!fs.existsSync(absJson)) {
            throw new ReelsStudioError(ERROR_CODES.SOURCE_INVALID, `Stops JSON not found: ${flags['stops-json']}`);
          }
          sources.push(absJson);
          stopsRaw = JSON.parse(fs.readFileSync(absJson, 'utf8'));
        }
        const stops = parseStopsSpec(stopsRaw);
        const speedKmh = Number.parseFloat(String(flags['speed-kmh'] ?? 32));
        const duration = Math.max(4, Math.min(90, Number.parseFloat(String(flags.duration ?? 16))));
        const pitch = Math.max(0, Math.min(68, Number.parseFloat(String(flags.pitch ?? 52))));
        const themeId = String(flags.theme || 'dark-gold').toLowerCase();
        if (!MAP_THEMES[themeId]) {
          throw new ReelsStudioError(
            ERROR_CODES.INPUT_INVALID,
            `Unknown --theme "${themeId}" (valid: ${Object.keys(MAP_THEMES).join(', ')})`,
          );
        }
        const metrics = computeRouteMetrics(stops, speedKmh);
        const absDir = path.resolve(String(outDirArg));
        ensureDirSafe(absDir);

        const htmlPath = path.join(absDir, 'index.html');
        const metaPath = path.join(absDir, 'route-meta.json');
        guardNotOverwriteSource(htmlPath, sources);

        const html = buildMapRouteHtml({
          title: flags.title ? String(flags.title) : '',
          kicker: flags.kicker ? String(flags.kicker) : '',
          footer: flags.footer ? String(flags.footer) : '',
          metrics,
          duration,
          themeId,
          pitch,
          offlineOnly: Boolean(flags['offline-only']),
        });

        await withSafeTempDir('reels-studio-maproute', async (tmpDir) => {
          const tmpHtml = path.join(tmpDir, 'index.html');
          const tmpMeta = path.join(tmpDir, 'route-meta.json');
          fs.writeFileSync(tmpHtml, html, 'utf8');
          fs.writeFileSync(tmpMeta, `${JSON.stringify({ version: VERSION, theme: themeId, duration, pitch, ...metrics }, null, 2)}\n`, 'utf8');
          publishStagedFile(tmpHtml, htmlPath, { sources });
          publishStagedFile(tmpMeta, metaPath, { sources });
        });

        // Copy bundled MapLibre GL JS + CSS next to index.html so scene is self-contained
        for (const vf of ['maplibre-gl.js', 'maplibre-gl.css']) {
          const src = path.join(VENDOR_DIR, vf);
          const dst = path.join(absDir, vf);
          if (fs.existsSync(src) && !fs.existsSync(dst)) {
            fs.copyFileSync(src, dst);
          }
        }

        let rendered = null;
        if (flags.render || flags.out) {
          const mp4Out = path.resolve(String(flags.out || path.join(absDir, 'map-route-3d.mp4')));
          guardNotOverwriteSource(mp4Out, sources);
          rendered = await run('motion-render', [htmlPath], {
            out: mp4Out,
            fps: String(flags.fps || 30),
            duration: String(duration),
            webgl: true,
          });
        }

        return {
          html: htmlPath,
          meta: metaPath,
          theme: themeId,
          stops_count: metrics.stops.length,
          total_km: metrics.total_km,
          total_min: metrics.total_min,
          duration,
          pitch,
          rendered: rendered ? { out: rendered.out, width: rendered.width, height: rendered.height, fps: rendered.fps } : null,
          zero_watermark: ZERO_WATERMARK,
          zero_paywall: ZERO_PAYWALL,
        };
      },
    });

    api.registerMcpTool({
      name: 'reels_map_route',
      description: 'Generate a real 3D OpenStreetMap route animation (MapLibre GL JS) from coordinates and optionally render MP4.',
      inputSchema: {
        type: 'object',
        required: ['stops', 'out_dir'],
        properties: {
          stops: { type: 'string', description: 'Semicolon-separated "Name,lat,lng[,sub]" list (at least 2 stops)' },
          out_dir: { type: 'string' },
          title: { type: 'string' },
          theme: { type: 'string', description: 'dark-gold | light-editorial | satellite-cyan' },
          duration: { type: 'number' },
          pitch: { type: 'number' },
          'speed-kmh': { type: 'number' },
          'offline-only': { type: 'boolean' },
          render: { type: 'boolean' },
          out: { type: 'string' },
        },
      },
      async handler(args) {
        return api.kernel.runCommand('map-route', [], {
          stops: args.stops,
          'out-dir': args.out_dir,
          title: args.title,
          theme: args.theme,
          duration: args.duration,
          pitch: args.pitch,
          'speed-kmh': args['speed-kmh'],
          'offline-only': args['offline-only'],
          render: args.render,
          out: args.out,
        });
      },
    });
  },
};
