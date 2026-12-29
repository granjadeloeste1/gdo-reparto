/* ====== GDO Reparto — optimización y mapa ======
   Prototipo: optimización por vecino-más-cercano (nearest neighbor) sobre
   coordenadas, distancia haversine y tiempos estimados con velocidad urbana.
   En producción se reemplaza por OpenRouteService / Google Directions con
   optimización real de waypoints y tráfico en vivo (misma firma de salida). */
window.GDO = window.GDO || {};
(function () {
  const VEL_KMH = 24;          // velocidad urbana promedio estimada
  const SALIDA_DEFAULT = 8 * 60; // 08:00 hs por defecto
  // Escapado para los popups del mapa (nombre y dirección vienen de los pedidos).
  const esc = (s) => (GDO.UI && GDO.UI.esc ? GDO.UI.esc(s) : String(s == null ? '' : s).replace(/[&<>"']/g, ''));

  function haversine(a, b) {
    const R = 6371, toR = (d) => d * Math.PI / 180;
    const dLat = toR(b.lat - a.lat), dLng = toR(b.lng - a.lng);
    const x = Math.sin(dLat / 2) ** 2 + Math.cos(toR(a.lat)) * Math.cos(toR(b.lat)) * Math.sin(dLng / 2) ** 2;
    return R * 2 * Math.atan2(Math.sqrt(x), Math.sqrt(1 - x)); // km
  }

  // Optimiza el orden de paradas para una ruta en herradura (circuito cerrado):
  // salida (origen) -> paradas -> regreso (destino, normalmente el mismo depósito).
  // Paso 1: ruta inicial por vecino más cercano. Paso 2: 2-opt, que invierte
  // tramos para deshacer los cruces; así la ruta no pasa dos veces por el mismo
  // lugar ni queda "estirada" terminando en el punto más lejano. Es la mejora
  // clásica de TSP y da la forma de herradura/lazo que se quiere.
  // paradas: [{lat,lng,...}]  origen/destino: {lat,lng}
  function vecinoMasCercano(origen, paradas) {
    const pend = paradas.slice();
    const orden = [];
    let actual = origen;
    while (pend.length) {
      let bi = 0, bd = Infinity;
      pend.forEach((p, i) => { const d = haversine(actual, p); if (d < bd) { bd = d; bi = i; } });
      const next = pend.splice(bi, 1)[0];
      orden.push(next); actual = next;
    }
    return orden;
  }

  // 2-opt sobre el circuito origen -> orden -> destino (extremos fijos).
  // Invierte el tramo [i..k] solo si acorta la distancia total. Usa el delta
  // local (las 2 aristas que cambian) en vez de recalcular todo el recorrido.
  function dosOpt(origen, orden, destino) {
    const ruta = orden.slice();
    const n = ruta.length;
    if (n < 2) return ruta;
    let mejoro = true, vueltas = 0;
    const MAX = 50; // tope de seguridad
    while (mejoro && vueltas++ < MAX) {
      mejoro = false;
      for (let i = 0; i < n - 1; i++) {
        const A = i === 0 ? origen : ruta[i - 1];
        const B = ruta[i];
        for (let k = i + 1; k < n; k++) {
          const C = ruta[k];
          const D = k === n - 1 ? destino : ruta[k + 1];
          const delta = (haversine(A, C) + haversine(B, D)) - (haversine(A, B) + haversine(C, D));
          if (delta < -1e-9) {
            let a = i, b = k;
            while (a < b) { const t = ruta[a]; ruta[a] = ruta[b]; ruta[b] = t; a++; b--; }
            mejoro = true;
            break; // B cambió; rehago el barrido desde i
          }
        }
        if (mejoro) break;
      }
    }
    return ruta;
  }

  const tieneGeo = (p) => p && p.lat != null && p.lng != null;

  // Optimiza solo las paradas CON coordenadas; las que no tienen ubicación
  // (p. ej. una dirección fuera de la zona que el geocodificador no encontró)
  // se agregan al final, en el orden en que se seleccionaron. El chofer las
  // navega igual con la dirección escrita (Google Maps la resuelve al llegar).
  function optimizar(origen, paradas, destino) {
    const con = paradas.filter(tieneGeo);
    const sin = paradas.filter((p) => !tieneGeo(p));
    let ord;
    if (con.length <= 2) ord = vecinoMasCercano(origen, con);
    else ord = dosOpt(origen, vecinoMasCercano(origen, con), destino || origen);
    return ord.concat(sin);
  }

  // Calcula tiempos acumulados. demoraPorParada en minutos (puede ser por parada).
  // Si se pasa `road` (resultado de fetchRoad con legs por tramo), usa distancias
  // y tiempos REALES por calle; si no, cae a la estimación haversine.
  // Devuelve {tramos, totalKm, totalMin, llegada[], salida[], road}
  function calcular(origen, ordenParadas, destino, demoraGlobalMin, demoraPorId, salidaMin, road) {
    const salida = salidaMin == null ? SALIDA_DEFAULT : salidaMin;
    // legs reales esperados: origen→p1, p1→p2, …, pn→destino (length = n+1)
    const useRoad = road && road.legs && road.legs.length === ordenParadas.length + 1;
    let t = salida, km = 0;
    const llegada = [], salidaArr = [];
    let prev = origen;
    ordenParadas.forEach((p, i) => {
      let d, min;
      if (useRoad) { d = road.legs[i].km; min = road.legs[i].min; }
      else { d = (tieneGeo(prev) && tieneGeo(p)) ? haversine(prev, p) : 0; min = (d / VEL_KMH) * 60; }
      km += d; t += min;
      llegada.push(t);
      const dem = (demoraPorId && demoraPorId[p.id] != null) ? demoraPorId[p.id] : demoraGlobalMin;
      t += dem;
      salidaArr.push(t);
      prev = p;
    });
    // regreso al destino
    let dv, dvmin;
    if (useRoad) { dv = road.legs[ordenParadas.length].km; dvmin = road.legs[ordenParadas.length].min; }
    else { dv = (tieneGeo(prev) && tieneGeo(destino)) ? haversine(prev, destino) : 0; dvmin = (dv / VEL_KMH) * 60; }
    km += dv; t += dvmin;
    return {
      totalKm: Math.round(km * 10) / 10,
      totalMin: Math.round(t - salida),
      regresoMin: t,
      salidaMin: salida,
      llegada, salida: salidaArr,
      road: useRoad,
    };
  }

  /* ---------- HORA DE LLEGADA EN VIVO (29-dic-2026) ----------
     La cuenta se hace UNA sola vez, en el celular del chofer (medir), y viaja con su posición en
     ruta.choferPos.eta. La oficina, el seguimiento del cliente y el bot MUESTRAN esa misma hora
     (llegadas): nadie más la calcula por su cuenta. */
  const CERCA_KM = 0.1;             // a menos de 100 m ya está en la puerta
  const GPS_VALE_MS = 15 * 60000;   // con Maps abierto el celular deja de mandar: se usa lo último un rato
  const resuelta = (st) => st === 'entregado' || st === 'no_entregado';
  // Lo que falta, en el orden en que lo va a hacer: las salteadas quedan para el final.
  function faltan(ruta) {
    const ids = (ruta.orden && ruta.orden.length ? ruta.orden : ruta.pedidoIds) || [], pr = ruta.progreso || {};
    return ids.filter((id) => !pr[id]).concat(ids.filter((id) => pr[id] && !resuelta(pr[id])));
  }
  // Minutos entre dos puntos: por calle si ya se conoce ese tramo; si no, estimado.
  const _tramos = {};
  const _kt = (a, b) => [a.lat, a.lng, b.lat, b.lng].map((n) => Number(n).toFixed(5)).join(',');
  function viajeMin(a, b) {
    if (!tieneGeo(a) || !tieneGeo(b)) return 0;
    const t = _tramos[_kt(a, b)];
    return t != null ? t : (haversine(a, b) / VEL_KMH) * 60;
  }
  /* pedidoDe(id) da el pedido. pos = {lat,lng,ts} del GPS (si no viene, sirve la última).
     google = {id, llega, ts}: la llegada a la próxima parada según Google, con tránsito.
     Devuelve lo que se guarda en ruta.choferPos: posición + hora de llegada (en ms) de cada parada que falta. */
  function medir(ruta, pedidoDe, { pos, google, ahora = Date.now() } = {}) {
    const ant = ruta.choferPos || {}, ids = faltan(ruta), prox = ids[0] || null;
    const ult = pos || (ant.lat != null ? { lat: ant.lat, lng: ant.lng, ts: ant.ts || 0 } : null);
    // La última parada que marcó (tiene ubicación y hora): vale si es más nueva que el GPS.
    let marca = null;
    ((ruta.orden && ruta.orden.length ? ruta.orden : ruta.pedidoIds) || []).forEach((id) => {
      if (!resuelta((ruta.progreso || {})[id])) return;
      const p = pedidoDe(id), ts = horaMarcada(p) || 0;
      if (tieneGeo(p) && (!marca || ts >= marca.ts)) marca = { lat: p.lat, lng: p.lng, ts };
    });
    const gps = ult && ahora - ult.ts < GPS_VALE_MS && !(marca && marca.ts > ult.ts + 30000) ? ult : null;
    let prev = gps || marca || ruta.origen || null, llego = null;
    const MIN = 60000, eta = {};
    let t = gps ? gps.ts : (marca && marca.ts) || ahora;
    ids.forEach((id, i) => {
      const p = pedidoDe(id);
      const dem = (ruta.demoraPorId && ruta.demoraPorId[id] != null ? ruta.demoraPorId[id] : ruta.demoraDefaultMin || 0) * MIN;
      if (i === 0 && gps && tieneGeo(p) && haversine(gps, p) < CERCA_KM) {
        // En la puerta: la que sigue se cuenta desde que llegó; si se demora más de lo previsto, desde ahora.
        llego = ant.prox === id && ant.llego ? ant.llego : ahora;
        eta[id] = ahora; t = Math.max(llego + dem, ahora);
      } else {
        t += viajeMin(prev, p) * MIN;
        if (i === 0) {
          if (gps && google && google.id === id && ahora - google.ts < 4 * MIN) t = google.llega;
          t = Math.max(t, ahora);
        }
        eta[id] = Math.round(t); t += dem;
      }
      if (tieneGeo(p)) prev = p;
    });
    const fin = tieneGeo(ruta.destino) ? ruta.destino : ruta.origen;
    return { lat: ult ? ult.lat : null, lng: ult ? ult.lng : null, ts: ult ? ult.ts : 0,
      prox, llego, eta, regreso: Math.round(Math.max(t + viajeMin(prev, fin) * MIN, ahora)), medido: ahora };
  }
  // Cuándo marcó el chofer la parada (la última marca).
  function horaMarcada(p) {
    const h = ((p && p.historia) || []).filter((x) => x && resuelta(x.est) && x.ts).pop();
    return h ? h.ts : null;
  }
  const _minDia = (ms) => { const d = new Date(ms); return d.getHours() * 60 + d.getMinutes(); };
  /* La hora para mostrar, en minutos del día: { eta: {id: min}, regreso, gps }. Si la primera ya
     pasó y no hay novedad, se corren todas parejo. null = el chofer todavía no salió o no hay cuenta. */
  function llegadas(ruta, ahora = Date.now()) {
    const cp = ruta && ruta.choferPos;
    if (!cp || !cp.eta || !['aceptada', 'en_curso'].includes(ruta.estado) || ahora - (cp.medido || 0) > 3 * 3600000) return null;
    const ids = faltan(ruta).filter((id) => cp.eta[id]);
    const corre = Math.max(0, ahora - (ids.length ? Math.min(...ids.map((id) => cp.eta[id])) : cp.regreso));
    const eta = {}; ids.forEach((id) => { eta[id] = _minDia(cp.eta[id] + corre); });
    return { eta, regreso: _minDia(cp.regreso + corre), gps: cp.lat != null && cp.ts ? cp.ts : null };
  }
  // ¿La cuenta guardada es de lo que falta AHORA y en este orden? (la oficina pudo sumar o mover paradas)
  function alDia(ruta) {
    const e = (ruta.choferPos || {}).eta, ids = faltan(ruta);
    return !!e && ids.every((id, i) => e[id] && (!i || e[id] >= e[ids[i - 1]]));
  }

  /* ---------- Ruteo real por calles (OSRM, gratis y sin API key) ----------
     Servidor público de demostración de OSRM. Devuelve la geometría del
     recorrido siguiendo las calles + distancia y duración reales por tramo.
     Se cachea por secuencia de coordenadas para no repetir consultas (cambiar
     una demora no vuelve a pedir el trazado). En producción se apunta a un
     OSRM propio u OpenRouteService con la misma firma. */
  const OSRM = 'https://router.project-osrm.org/route/v1/driving/';
  const _roadCache = {};
  const _sig = (pts) => pts.map((c) => c[0].toFixed(5) + ',' + c[1].toFixed(5)).join(';');

  // origen/destino: {lat,lng}; ordenParadas: [{lat,lng,...}]
  // Devuelve {geometry:[[lat,lng]...], legs:[{km,min}], totalKm, totalMin} o null.
  // IMPORTANTE: las paradas SIN coordenadas (van al final del recorrido) no se
  // pueden rutear por calle; antes, una sola parada sin ubicar hacía caer TODO
  // el cálculo a línea recta. Ahora ruteamos solo las paradas con coordenadas y
  // devolvemos los tramos ALINEADOS a la lista completa (las sin ubicar quedan
  // con tramo 0, igual que en la estimación), así el resto sigue por calle real.
  async function fetchRoad(origen, ordenParadas, destino) {
    if (!origen || !destino || !tieneGeo(origen) || !tieneGeo(destino)) return null;
    const geo = ordenParadas.filter(tieneGeo);
    const pts = [[origen.lng, origen.lat], ...geo.map((p) => [p.lng, p.lat]), [destino.lng, destino.lat]];
    if (pts.some((c) => c[0] == null || c[1] == null)) return null;
    const key = _sig(pts);
    const build = (raw) => {
      // raw: tramos OSRM = origen→geo1, …, geoN→destino (geo.length + 1)
      const legs = [];
      let gi = 0;
      ordenParadas.forEach((p) => {
        if (tieneGeo(p)) { legs.push(raw[gi] || { km: 0, min: 0 }); gi++; }
        else legs.push({ km: 0, min: 0 });
      });
      legs.push(raw[gi] || { km: 0, min: 0 }); // tramo de regreso al destino
      return legs;
    };
    if (_roadCache[key]) {
      const c = _roadCache[key];
      return { geometry: c.geometry, legs: build(c.raw), totalKm: c.totalKm, totalMin: c.totalMin };
    }
    try {
      const url = OSRM + pts.map((c) => c[0] + ',' + c[1]).join(';') + '?overview=full&geometries=geojson';
      const r = await fetch(url, { headers: { Accept: 'application/json' } });
      if (!r.ok) return null;
      const j = await r.json();
      if (!j || !j.routes || !j.routes.length) return null;
      const rt = j.routes[0];
      const raw = (rt.legs || []).map((l) => ({ km: l.distance / 1000, min: l.duration / 60 }));
      pts.slice(1).forEach((b, i) => { if (raw[i]) _tramos[_kt({ lng: pts[i][0], lat: pts[i][1] }, { lng: b[0], lat: b[1] })] = raw[i].min; });
      const geometry = (rt.geometry.coordinates || []).map((c) => [c[1], c[0]]);
      _roadCache[key] = { geometry, raw, totalKm: rt.distance / 1000, totalMin: rt.duration / 60 };
      return { geometry, legs: build(raw), totalKm: rt.distance / 1000, totalMin: rt.duration / 60 };
    } catch (e) { return null; }
  }

  /* ---------- Mapa Leaflet ---------- */
  let _map = null, _layers = [];
  function clearLayers() { _layers.forEach((l) => { try { _map.removeLayer(l); } catch (e) {} }); _layers = []; }

  function pinIcon(txt, color) {
    if (!window.L) return null;
    return L.divIcon({
      className: '', iconSize: [30, 30], iconAnchor: [15, 15],
      html: `<div style="width:28px;height:28px;border-radius:50% 50% 50% 0;transform:rotate(-45deg);background:${color};box-shadow:0 2px 6px rgba(0,0,0,.4);display:flex;align-items:center;justify-content:center">
               <span style="transform:rotate(45deg);color:#fff;font-weight:700;font-size:12px;font-family:sans-serif">${txt}</span></div>`,
    });
  }

  // Dibuja origen + paradas numeradas + destino y une con polilínea.
  function render(elId, origen, ordenParadas, destino, opts) {
    if (!window.L) return false;
    opts = opts || {};
    const el = document.getElementById(elId);
    if (!el) return false;
    // recrear si no hay mapa, o si el contenedor fue reemplazado por un re-render
    if (!_map || _map.getContainer() !== el || !document.body.contains(_map.getContainer())) {
      if (_map) { try { _map.remove(); } catch (e) {} }
      _map = L.map(el, { zoomControl: true, attributionControl: false });
      _map._gdoEl = elId;
      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19 }).addTo(_map);
    }
    clearLayers();
    const NEG = '#0f0f0f', NAR = '#F58220';
    const all = [];
    const mo = L.marker([origen.lat, origen.lng], { icon: pinIcon('A', NAR) }).addTo(_map).bindPopup('Salida: ' + esc(origen.nombre || 'Depósito'));
    _layers.push(mo); all.push([origen.lat, origen.lng]);
    ordenParadas.forEach((p, i) => {
      if (p.lat == null || p.lng == null) return; // sin ubicar: no se puede dibujar
      const m = L.marker([p.lat, p.lng], { icon: pinIcon(String(i + 1), (opts.colores && opts.colores[i]) || NEG) }).addTo(_map)
        .bindPopup(`<b>${i + 1}. ${GDO.UI.esc(p.cliente)}</b><br>${GDO.UI.esc(p.direccion)}${GDO.timbreTxt && GDO.timbreTxt(p) ? '<br>🔔 ' + GDO.UI.esc(GDO.timbreTxt(p)) : ''}`);
      _layers.push(m); all.push([p.lat, p.lng]);
    });
    if (!opts.sameAsOrigin) {
      const md = L.marker([destino.lat, destino.lng], { icon: pinIcon('B', NAR) }).addTo(_map).bindPopup('Regreso: ' + esc(destino.nombre || 'Depósito'));
      _layers.push(md);
    }
    all.push([destino.lat, destino.lng]);
    // Trazado: si tenemos la geometría real por calles (opts.geometry) la usamos;
    // si no, unimos los puntos con líneas rectas (estimación).
    const trazo = (opts.geometry && opts.geometry.length) ? opts.geometry : all;
    const line = L.polyline(trazo, { color: NAR, weight: 5, opacity: .85, lineJoin: 'round', lineCap: 'round' }).addTo(_map);
    _layers.push(line);
    _chofer = null; moverChofer(opts.chofer);
    // mantener: se actualizó lo dibujado; no se le mueve el mapa a quien lo está mirando.
    if (!opts.mantener) try { _map.fitBounds(L.latLngBounds(opts.chofer ? trazo.concat([[opts.chofer.lat, opts.chofer.lng]]) : trazo).pad(0.18)); } catch (e) {}
    setTimeout(() => { try { _map.invalidateSize(); } catch (e) {} }, 120);
    return true;
  }

  // El camioncito del chofer en el mapa (estado de la ruta): se corre solo, sin redibujar lo demás. pos = {lat,lng,txt} o null.
  let _chofer = null;
  function moverChofer(pos) {
    if (!_map || !window.L) return;
    if (!pos) { if (_chofer) { try { _map.removeLayer(_chofer); } catch (e) {} } _chofer = null; return; }
    if (!_chofer) {
      _chofer = L.marker([pos.lat, pos.lng], { zIndexOffset: 1000, icon: L.divIcon({ className: '', iconSize: [38, 38], iconAnchor: [19, 19], html: '<div class="seg-camion">🚚</div>' }) }).addTo(_map).bindPopup('');
      _layers.push(_chofer);
    }
    _chofer.setLatLng([pos.lat, pos.lng]); _chofer.setPopupContent(pos.txt || '');
  }

  // Punto para Google Maps: prioriza las COORDENADAS sobre el texto. Maps
  // siempre resuelve un lat/lng, mientras que las direcciones argentinas con
  // localidad secundaria o abreviaturas ("Bmé.", "Villa Tesei") a veces Google
  // "no las encuentra". Como los pedidos reales se geocodifican (las coords
  // salen de la propia dirección), el lat/lng apunta al lugar correcto. El texto
  // queda de respaldo solo si el pedido todavía no tiene coordenadas.
  function locParam(p) {
    if (!p) return '';
    if (p.lat != null) return `${Number(p.lat) || 0},${Number(p.lng) || 0}`;
    /* Sin coordenadas se navega por texto, y ahí la LOCALIDAD es obligatoria: "Cosquín 1587"
       o "José María Moreno 376" a secas Google los lleva a CABA (pasó el 14-nov con pedidos
       de Ituzaingó y Haedo). Va la calle sin timbre + localidad + provincia. */
    const dir = (GDO.partirTimbre ? GDO.partirTimbre(p.direccion).direccion : String(p.direccion || '').trim());
    const loc = String(p.localidad || '').trim();
    if (dir) {
      if (/argentina/i.test(dir)) return encodeURIComponent(dir);
      const conLoc = loc && dir.toLowerCase().indexOf(loc.toLowerCase()) < 0 ? dir + ', ' + loc : dir;
      return encodeURIComponent(conLoc + ', Provincia de Buenos Aires, Argentina');
    }
    const nom = String(p.nombre || '').trim();
    return nom ? encodeURIComponent(nom) : '';
  }

  // Link de navegación a TODA la ruta (vista previa para el admin).
  function navLink(origen, paradas, destino) {
    const way = paradas.map(locParam).filter(Boolean).join('|');
    return `https://www.google.com/maps/dir/?api=1&origin=${locParam(origen)}&destination=${locParam(destino)}&waypoints=${way}&travelmode=driving`;
  }

  // Link a UNA sola parada para el chofer: no pasamos origen, así Google Maps
  // usa la ubicación GPS actual del celular y navega solo a ese destino. El
  // chofer vuelve a la app (botón atrás) para confirmar y seguir con la próxima.
  function navStop(parada) {
    if (!parada) return '#';
    const dest = locParam(parada);
    return dest ? `https://www.google.com/maps/dir/?api=1&destination=${dest}&travelmode=driving` : '#';
  }

  GDO.Route = { medir, faltan, moverChofer, llegadas, alDia, horaMarcada, haversine, optimizar, calcular, fetchRoad, render, navLink, navStop, locParam, VEL_KMH, SALIDA_DEFAULT };
})();
