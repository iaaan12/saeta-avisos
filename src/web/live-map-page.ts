export function renderLiveMapPage(): string {
  return `<!doctype html>
<html lang="es">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no,viewport-fit=cover">
  <title>SAETA en vivo</title>
  <link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css">
  <style>
    :root {
      --bg: #0f172a;
      --card-bg: rgba(30, 41, 59, 0.92);
      --card-border: rgba(255, 255, 255, 0.1);
      --text: #f8fafc;
      --text-muted: #94a3b8;
      --accent: #38bdf8;
      --accent-glow: rgba(56, 189, 248, 0.35);
      --green: #22c55e;
      --green-glow: rgba(34, 197, 94, 0.3);
      --gold: #f59e0b;
      --route-color: #0284c7;
      --route-border: #38bdf8;
    }
    * { box-sizing: border-box; margin: 0; padding: 0; -webkit-tap-highlight-color: transparent; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;
      background: var(--bg);
      color: var(--text);
      overflow: hidden;
      height: 100vh;
      width: 100vw;
      display: flex;
      flex-direction: column;
    }

    /* Top Floating Glass Header */
    header {
      position: absolute;
      top: 12px;
      left: 12px;
      right: 12px;
      z-index: 1000;
      background: var(--card-bg);
      backdrop-filter: blur(16px);
      -webkit-backdrop-filter: blur(16px);
      border: 1px solid var(--card-border);
      border-radius: 16px;
      padding: 10px 14px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      box-shadow: 0 10px 25px -5px rgba(0,0,0,0.3);
    }
    .header-info { display: flex; flex-direction: column; gap: 2px; }
    .header-title { font-size: 16px; font-weight: 700; color: #fff; display: flex; align-items: center; gap: 6px; }
    .header-subtitle { font-size: 12px; color: var(--text-muted); }
    .live-badge {
      display: flex;
      align-items: center;
      gap: 5px;
      background: rgba(34, 197, 94, 0.15);
      border: 1px solid rgba(34, 197, 94, 0.3);
      color: var(--green);
      font-size: 11px;
      font-weight: 700;
      padding: 4px 10px;
      border-radius: 999px;
      letter-spacing: 0.5px;
    }
    .live-dot {
      width: 7px;
      height: 7px;
      background: var(--green);
      border-radius: 50%;
      box-shadow: 0 0 8px var(--green);
      animation: pulse 1.8s infinite;
    }

    /* Map Container */
    #map { flex: 1; width: 100%; height: 100%; z-index: 1; }

    /* Floating Action Controls */
    .map-controls {
      position: absolute;
      right: 14px;
      bottom: 120px;
      z-index: 1000;
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .fab-btn {
      width: 44px;
      height: 44px;
      background: var(--card-bg);
      backdrop-filter: blur(12px);
      -webkit-backdrop-filter: blur(12px);
      border: 1px solid var(--card-border);
      border-radius: 50%;
      color: #fff;
      display: grid;
      place-items: center;
      font-size: 18px;
      box-shadow: 0 6px 16px rgba(0,0,0,0.3);
      cursor: pointer;
      transition: transform 0.15s ease, background 0.2s;
    }
    .fab-btn:active { transform: scale(0.92); background: rgba(56, 189, 248, 0.2); }

    /* Bottom Transit Sheet */
    .bottom-sheet {
      position: absolute;
      bottom: 12px;
      left: 12px;
      right: 12px;
      z-index: 1000;
      background: var(--card-bg);
      backdrop-filter: blur(16px);
      -webkit-backdrop-filter: blur(16px);
      border: 1px solid var(--card-border);
      border-radius: 18px;
      padding: 10px 12px;
      box-shadow: 0 12px 30px rgba(0,0,0,0.4);
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .sheet-header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      font-size: 11px;
      color: var(--text-muted);
      padding: 0 4px;
    }
    .bus-list {
      display: flex;
      gap: 8px;
      overflow-x: auto;
      padding-bottom: 2px;
      scrollbar-width: none;
    }
    .bus-list::-webkit-scrollbar { display: none; }
    .bus-card {
      flex: 0 0 auto;
      background: rgba(255, 255, 255, 0.06);
      border: 1px solid rgba(255, 255, 255, 0.08);
      border-radius: 12px;
      padding: 7px 12px;
      display: flex;
      align-items: center;
      gap: 8px;
      cursor: pointer;
      transition: all 0.2s ease;
    }
    .bus-card:active, .bus-card.active {
      background: rgba(56, 189, 248, 0.18);
      border-color: var(--accent);
      transform: translateY(-2px);
    }
    .bus-card-badge {
      font-size: 12px;
      font-weight: 800;
      color: var(--accent);
      background: rgba(56, 189, 248, 0.15);
      padding: 3px 6px;
      border-radius: 6px;
    }
    .bus-card-eta {
      font-size: 13px;
      font-weight: 700;
      color: #fff;
    }
    .bus-card-dir {
      font-size: 11px;
      color: var(--text-muted);
    }

    /* Modern Bus Marker */
    .bus-pin {
      position: relative;
      width: 44px;
      height: 44px;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .bus-pin-body {
      width: 36px;
      height: 36px;
      background: #0284c7;
      background: linear-gradient(135deg, #38bdf8 0%, #0369a1 100%);
      border: 2.5px solid #ffffff;
      border-radius: 50%;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      box-shadow: 0 4px 14px rgba(2, 132, 199, 0.6);
      transition: transform 0.3s ease;
      color: #fff;
      font-weight: 800;
      font-size: 11px;
      z-index: 2;
    }
    .bus-pin-arrow {
      position: absolute;
      top: -4px;
      width: 0;
      height: 0;
      border-left: 5px solid transparent;
      border-right: 5px solid transparent;
      border-bottom: 7px solid #38bdf8;
      z-index: 1;
    }
    .bus-pin-eta {
      position: absolute;
      bottom: -6px;
      background: #10b981;
      color: #ffffff;
      font-size: 9px;
      font-weight: 800;
      padding: 1px 5px;
      border-radius: 999px;
      border: 1.5px solid #fff;
      box-shadow: 0 2px 6px rgba(0,0,0,0.3);
      white-space: nowrap;
      z-index: 3;
    }

    /* Stop Marker */
    .stop-dot {
      width: 10px;
      height: 10px;
      background: #94a3b8;
      border: 2px solid #ffffff;
      border-radius: 50%;
      box-shadow: 0 2px 5px rgba(0,0,0,0.3);
    }
    .user-stop-pin {
      width: 24px;
      height: 24px;
      background: var(--gold);
      border: 3px solid #ffffff;
      border-radius: 50%;
      display: grid;
      place-items: center;
      font-size: 12px;
      box-shadow: 0 0 14px rgba(245, 158, 11, 0.8);
      animation: pulse-gold 2s infinite;
    }

    /* Animations */
    @keyframes pulse {
      0%, 100% { opacity: 1; transform: scale(1); }
      50% { opacity: 0.4; transform: scale(1.3); }
    }
    @keyframes pulse-gold {
      0%, 100% { box-shadow: 0 0 10px rgba(245, 158, 11, 0.6); }
      50% { box-shadow: 0 0 22px rgba(245, 158, 11, 0.9); }
    }
    .spin { animation: spin 0.8s linear infinite; }
    @keyframes spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }

    /* Custom Leaflet Popup */
    .leaflet-popup-content-wrapper {
      background: var(--card-bg) !important;
      backdrop-filter: blur(16px);
      -webkit-backdrop-filter: blur(16px);
      border: 1px solid var(--card-border);
      color: #fff !important;
      border-radius: 14px !important;
      box-shadow: 0 12px 28px rgba(0,0,0,0.4) !important;
      padding: 4px;
    }
    .leaflet-popup-tip { background: var(--card-bg) !important; }
    .popup-title { font-size: 14px; font-weight: 700; color: var(--accent); margin-bottom: 4px; }
    .popup-row { font-size: 12px; color: var(--text-muted); margin: 2px 0; }
    .popup-row b { color: #fff; }
  </style>
</head>
<body>
  <header>
    <div class="header-info">
      <div class="header-title"><span id="title">Cargando línea…</span></div>
      <div class="header-subtitle" id="summary">Conectando con Telegram…</div>
    </div>
    <div class="live-badge"><div class="live-dot"></div> EN VIVO</div>
  </header>

  <div id="map"></div>

  <div class="map-controls">
    <button class="fab-btn" id="btn-location" title="Mi ubicación">📍</button>
    <button class="fab-btn" id="btn-fit" title="Ver todo">🗺️</button>
    <button class="fab-btn" id="refresh" title="Actualizar">🔄</button>
  </div>

  <div class="bottom-sheet">
    <div class="sheet-header">
      <span id="status">Esperando datos…</span>
      <span id="refresh-timer">⏱️ 15s</span>
    </div>
    <div class="bus-list" id="bus-list"></div>
  </div>

  <script src="https://telegram.org/js/telegram-web-app.js"></script>
  <script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
  <script>
    const tg = window.Telegram?.WebApp;
    tg?.ready();
    tg?.expand();

    const grant = new URLSearchParams(location.search).get('grant') || '';
    const map = L.map('map', { zoomControl: false }).setView([-24.788, -65.415], 13);

    // OpenStreetMap high-detail street layer
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '© OpenStreetMap',
      maxZoom: 19,
      subdomains: ['a', 'b', 'c']
    }).addTo(map);

    let busMarkers = new Map();
    let stopMarkers = [];
    let routeLayer = null;
    let userMarker = null;
    let userStopMarker = null;
    let mapData = null;
    let firstLoad = true;
    let timer = null;
    let countdownInterval = null;
    let secondsLeft = 15;
    let lastSnapshot = null;
    let loading = false;

    function snapshot(buses) {
      return new Map(buses.map(b => [String(b.interno), [b.lat, b.lng, b.orientation, b.nextStop || '', b.updatedAt || ''].join('|')]));
    }

    function changedCount(previous, current) {
      if (!previous) return null;
      let changed = 0;
      for (const [interno, val] of current) {
        if (previous.get(interno) !== val) changed++;
      }
      for (const interno of previous.keys()) {
        if (!current.has(interno)) changed++;
      }
      return changed;
    }

    function createBusIcon(bus) {
      const rot = Number.isFinite(bus.orientation) ? bus.orientation : 0;
      const etaTag = bus.etaMinutes ? '<div class="bus-pin-eta">' + bus.etaMinutes.toFixed(0) + 'm</div>' : '';
      const html = '<div class="bus-pin">' +
        '<div class="bus-pin-arrow" style="transform: rotate(' + rot + 'deg) translateY(-8px);"></div>' +
        '<div class="bus-pin-body">' + String(bus.interno).replace(/[<>&]/g, '') + '</div>' +
        etaTag +
      '</div>';
      return L.divIcon({ className: '', html, iconSize: [44, 44], iconAnchor: [22, 22] });
    }

    function renderBottomCarousel(buses) {
      const container = document.getElementById('bus-list');
      container.innerHTML = '';
      if (!buses || buses.length === 0) {
        container.innerHTML = '<div style="font-size:12px;color:var(--text-muted);padding:4px 8px;">No hay colectivos en circulación en este momento.</div>';
        return;
      }
      const sorted = [...buses].sort((a, b) => (a.etaMinutes || 999) - (b.etaMinutes || 999));
      sorted.forEach(bus => {
        const card = document.createElement('div');
        card.className = 'bus-card';
        const etaText = bus.etaMinutes ? '⏱️ ' + bus.etaMinutes.toFixed(1) + ' min' : (bus.direction || 'En ruta');
        card.innerHTML = '<span class="bus-card-badge">Int ' + String(bus.interno).replace(/[<>&]/g, '') + '</span>' +
          '<div><div class="bus-card-eta">' + etaText + '</div>' +
          (bus.nextStop ? '<div class="bus-card-dir">' + String(bus.nextStop).slice(0, 24) + '</div>' : '') + '</div>';
        card.onclick = () => {
          document.querySelectorAll('.bus-card').forEach(c => c.classList.remove('active'));
          card.classList.add('active');
          map.flyTo([bus.lat, bus.lng], 16, { animate: true, duration: 0.8 });
          const marker = busMarkers.get(String(bus.interno));
          if (marker) marker.openPopup();
        };
        container.appendChild(card);
      });
    }

    function startCountdown(duration) {
      clearInterval(countdownInterval);
      secondsLeft = duration;
      const el = document.getElementById('refresh-timer');
      if (el) el.textContent = '⏱️ ' + secondsLeft + 's';
      countdownInterval = setInterval(() => {
        secondsLeft--;
        if (secondsLeft <= 0) {
          clearInterval(countdownInterval);
        } else if (el) {
          el.textContent = '⏱️ ' + secondsLeft + 's';
        }
      }, 1000);
    }

    async function load(manual = false) {
      if (loading) return;
      loading = true;
      clearTimeout(timer);
      clearInterval(countdownInterval);

      const btn = document.getElementById('refresh');
      btn.classList.add('spin');
      document.getElementById('status').textContent = 'Consultando SAETA…';

      try {
        const response = await fetch('/api/mapa/linea?grant=' + encodeURIComponent(grant) + (manual ? '&fresh=1' : ''), {
          headers: { 'X-Telegram-Init-Data': tg?.initData || '' },
          cache: 'no-store'
        });

        if (!response.ok) {
          throw new Error(response.status === 401 || response.status === 403 ? 'Sesión vencida. Volvé al chat y abrí un mapa nuevo.' : 'No pude actualizar el mapa.');
        }

        const data = await response.json();
        mapData = data;
        const currentSnapshot = snapshot(data.buses);
        const changed = changedCount(lastSnapshot, currentSnapshot);

        document.getElementById('title').textContent = data.lineName;
        document.getElementById('summary').textContent = data.buses.length + ' colectivos activos en recorrido';

        // 1. Draw/Update Route
        if (!routeLayer && data.route && data.route.length > 1) {
          routeLayer = L.polyline(data.route, { color: '#0284c7', weight: 5, opacity: 0.85, lineJoin: 'round' }).addTo(map);
        }

        // 2. Draw Stops (once)
        if (stopMarkers.length === 0 && data.paradas) {
          data.paradas.forEach(p => {
            if (!p.isUserStop) {
              const marker = L.circleMarker([p.lat, p.lng], {
                radius: 4,
                fillColor: '#ffffff',
                color: '#0284c7',
                weight: 2,
                fillOpacity: 0.9
              }).bindPopup('<b>🚏 Parada</b><br>' + String(p.nombre).replace(/[<>&]/g, ''));
              marker.addTo(map);
              stopMarkers.push(marker);
            }
          });
        }

        // 3. User Assigned Stop
        if (data.userStop && !userStopMarker) {
          const userStopIcon = L.divIcon({ className: '', html: '<div class="user-stop-pin">📍</div>', iconSize: [24, 24], iconAnchor: [12, 12] });
          userStopMarker = L.marker([data.userStop.lat, data.userStop.lng], { icon: userStopIcon })
            .bindPopup('<b>📍 Tu Parada Asignada</b><br>' + String(data.userStop.nombre).replace(/[<>&]/g, ''))
            .addTo(map);
        }

        // 4. Update / Create Bus Markers smoothly
        const activeIds = new Set();
        data.buses.forEach(bus => {
          const id = String(bus.interno);
          activeIds.add(id);
          const icon = createBusIcon(bus);
          const popupContent = '<div class="popup-title">🚌 Interno ' + id.replace(/[<>&]/g, '') + '</div>' +
            (bus.etaMinutes ? '<div class="popup-row">Llegada a tu parada: <b>' + bus.etaMinutes.toFixed(1) + ' min</b> (' + (bus.distanceKm ? bus.distanceKm.toFixed(2) + ' km' : '') + ')</div>' : '') +
            (bus.direction ? '<div class="popup-row">Rumbo: <b>' + String(bus.direction).replace(/[<>&]/g, '') + '</b></div>' : '') +
            (bus.nextStop ? '<div class="popup-row">Próxima parada: <b>' + String(bus.nextStop).replace(/[<>&]/g, '') + '</b></div>' : '');

          if (busMarkers.has(id)) {
            const m = busMarkers.get(id);
            m.setLatLng([bus.lat, bus.lng]);
            m.setIcon(icon);
            m.setPopupContent(popupContent);
          } else {
            const m = L.marker([bus.lat, bus.lng], { icon }).bindPopup(popupContent).addTo(map);
            busMarkers.set(id, m);
          }
        });

        // Remove buses no longer active
        for (const [id, marker] of busMarkers) {
          if (!activeIds.has(id)) {
            map.removeLayer(marker);
            busMarkers.delete(id);
          }
        }

        // 5. User GPS Location Marker
        if (data.userLocation) {
          if (userMarker) {
            userMarker.setLatLng([data.userLocation.lat, data.userLocation.lng]);
          } else {
            userMarker = L.circleMarker([data.userLocation.lat, data.userLocation.lng], {
              radius: 9,
              fillColor: '#3b82f6',
              color: '#ffffff',
              weight: 3,
              fillOpacity: 1
            }).bindPopup('<b>📍 Tu Ubicación Actual</b>').addTo(map);
          }
        }

        // 6. Fit Bounds on First Load
        if (firstLoad) {
          const bounds = [];
          if (data.route?.length) bounds.push(...data.route);
          data.buses.forEach(b => bounds.push([b.lat, b.lng]));
          if (data.userLocation) bounds.push([data.userLocation.lat, data.userLocation.lng]);
          if (bounds.length) map.fitBounds(bounds, { padding: [40, 40], maxZoom: 15 });
          firstLoad = false;
        }

        renderBottomCarousel(data.buses);
        lastSnapshot = currentSnapshot;

        const refreshSec = data.refreshSeconds || 15;
        document.getElementById('status').textContent = manual
          ? (changed === 0 ? 'SAETA todavía no reportó movimientos nuevos' : changed === null ? 'Mapa actualizado' : changed + ' colectivos cambiaron de posición')
          : 'Actualizado en vivo';

        startCountdown(data.refreshSeconds || 15);
        timer = setTimeout(()=>load(false),data.refreshSeconds*1000);
      } catch (e) {
        document.getElementById('status').textContent = e.message || 'Error de conexión';
        timer = setTimeout(() => load(false), 20000);
      } finally {
        loading = false;
        btn.classList.remove('spin');
      }
    }

    // Button controls
    document.getElementById('refresh').addEventListener('click', () => load(true));
    document.getElementById('btn-location').addEventListener('click', () => {
      if (mapData?.userLocation) {
        map.flyTo([mapData.userLocation.lat, mapData.userLocation.lng], 16, { animate: true });
        if (userMarker) userMarker.openPopup();
      } else if (navigator.geolocation) {
        navigator.geolocation.getCurrentPosition(pos => {
          map.flyTo([pos.coords.latitude, pos.coords.longitude], 16, { animate: true });
        });
      }
    });
    document.getElementById('btn-fit').addEventListener('click', () => {
      const bounds = [];
      if (mapData?.route?.length) bounds.push(...mapData.route);
      mapData?.buses?.forEach(b => bounds.push([b.lat, b.lng]));
      if (bounds.length) map.fitBounds(bounds, { padding: [40, 40], maxZoom: 15 });
    });

    load(false);
  </script>
</body>
</html>`;
}
