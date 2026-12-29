/* ====== Vista: Estado de la ruta (pedido de Matías, 29-dic-2026) ======
   Lo que se ve al abrir una ruta: qué falta con su hora de llegada, qué se entregó, y cómo pagó o qué
   hay que cobrar. Es SOLO para mirar; para agregar, quitar o modificar está el botón "Editar" (el
   armador, rutas.js). Las horas son las que calcula el celular del chofer (Route.llegadas), las mismas
   que ven él, el cliente y el bot. */
window.GDO = window.GDO || {}; GDO.Views = GDO.Views || {};
(function () {
  const { Store, Route } = GDO;
  const { esc, fmtFecha, fmtHora, pagoInfo, cobroMedio, efectivoRuta } = GDO.UI;
  const CHIP = { pagado: 'chip-entreg', efectivo: 'chip-pend', transf: 'chip-asig', sindato: 'chip-no' };

  // Lo entregado: cómo pagó. Lo que falta: si ya está pago o qué hay que cobrarle (lo mismo que ve el chofer).
  function pagoDe(p, st) {
    if (st !== 'entregado') { const i = pagoInfo(p); return { txt: i.txt, cls: CHIP[i.cls] }; }
    const medio = cobroMedio(p), t = Math.round(Number(p.totalTicket) || 0), monto = t > 0 ? ' $' + t.toLocaleString('es-AR') : '';
    if (medio === 'no') return { txt: '⚠️ NO PAGÓ' + monto, cls: 'chip-no' };
    if (p.pagado === true) return { txt: '✅ PAGADO' + (medio === 'transferencia' ? ' · transferencia' : medio === 'efectivo' ? ' · efectivo' : '') + monto, cls: 'chip-entreg' };
    if (medio === 'efectivo') return { txt: '💵 Pagó en efectivo' + monto, cls: 'chip-entreg' };
    if (medio === 'transferencia') return { txt: '💳 Transferencia · sin confirmar' + monto, cls: 'chip-asig' };
    return { txt: '❔ No dice cómo pagó', cls: 'chip-no' };
  }
  const REFRESCO_MS = 15000;

  // Las que están en la calle o por salir (de hoy o atrasadas) y las que terminaron hoy.
  function rutasDelDia(hoy) {
    const peso = { en_curso: 0, aceptada: 0, asignada: 1, finalizada: 2 };
    return Store.rutas().filter((r) => ['aceptada', 'en_curso'].includes(r.estado)
        || (r.estado === 'asignada' && (!r.fecha || r.fecha <= hoy)) || (r.estado === 'finalizada' && r.fecha === hoy))
      .sort((a, b) => peso[a.estado] - peso[b.estado] || String(b.fecha || '').localeCompare(String(a.fecha || '')) || String(a.nombre).localeCompare(String(b.nombre)));
  }

  // Todo lo que se muestra de una ruta, ya ordenado. `num` es el lugar en el recorrido (el mismo del mapa).
  function resumen(r, ahora = Date.now()) {
    const ids = (r.orden && r.orden.length ? r.orden : r.pedidoIds) || [], pr = r.progreso || {};
    const v = Route.llegadas(r, ahora);
    const una = (id) => { const p = Store.pedido(id) || { id, cliente: 'Pedido borrado' }; return { id, p, num: ids.indexOf(id) + 1, st: pr[id] || '' }; };
    const marcadas = (st) => ids.filter((id) => pr[id] === st).map(una).map((x) => Object.assign(x, { ts: Route.horaMarcada(x.p) || 0 })).sort((a, b) => b.ts - a.ts);
    const falta = Route.faltan(r).map(una).map((x) => Object.assign(x, { eta: v && v.eta[x.id] != null ? v.eta[x.id] : null }));
    const rep = Store.user(r.repartidorId);
    return { ruta: r, chofer: rep ? rep.nombre : 'Sin chofer', total: ids.length, falta, entregados: marcadas('entregado'), noEntregados: marcadas('no_entregado'),
      vivo: v, regreso: v ? v.regreso : null, enCalle: ['aceptada', 'en_curso'].includes(r.estado) };
  }

  const hhmm = (ts) => { const d = new Date(ts); return fmtHora(d.getHours() * 60 + d.getMinutes()); };
  const poner = (el, html) => { if (el._html !== html) { el.innerHTML = html; el._html = html; return true; } return false; };
  // Se repite cada tanto mientras la pantalla siga abierta (la posición del chofer no la redibuja).
  const cadaTanto = (el, fn) => { const reloj = setInterval(() => { if (!el.isConnected) return clearInterval(reloj); if (!document.hidden && !GDO.tocando()) fn(); }, REFRESCO_MS); };

  // Una tarjeta por chofer. Tocarla abre el estado de esa ruta.
  const tarjeta = (s, sel) => {
    const r = s.ruta, hechas = s.entregados.length + s.noEntregados.length, prox = s.falta[0];
    const estado = r.estado === 'finalizada' ? '🏁 Terminó la ruta' : !s.enCalle ? '🕓 Todavía no salió'
      : prox ? `Va a <b>${esc(prox.p.cliente)}</b>${prox.eta != null ? ` · llega <b>${fmtHora(prox.eta)}</b>` : ''}` : `✅ Terminó las entregas${s.regreso != null ? ` · vuelve <b>${fmtHora(s.regreso)}</b>` : ''}`;
    return `<button type="button" class="seg-card${sel ? ' on' : ''}" data-ruta="${esc(r.id)}"${sel ? ' aria-current="true"' : ''}>
      <span class="seg-ch">🚚 ${esc(s.chofer)}</span>
      <span class="seg-num"><b>${hechas}</b> de ${s.total}</span>
      <span class="seg-bar"><i style="width:${s.total ? Math.round(hechas / s.total * 100) : 0}%"></i></span>
      <span class="seg-est">${estado}</span></button>`;
  };
  function tarjetas(box, sel) {
    const pintar = () => {
      const l = rutasDelDia(GDO.isoHoy()), r = sel && Store.ruta(sel);
      if (r && !l.includes(r)) l.unshift(r);   // una terminada de otro día, abierta desde "Finalizadas"
      if (poner(box, l.length ? `<div class="seg-rutas">${l.map((x) => tarjeta(resumen(x), x.id === sel)).join('')}</div>` : ''))
        box.querySelectorAll('[data-ruta]').forEach((b) => b.onclick = () => { if (b.dataset.ruta !== sel) location.hash = '#/rutas/' + b.dataset.ruta; });
    };
    pintar();
    if (!sel) cadaTanto(box, pintar);
    return pintar;
  }

  GDO.Views.rutaEstado = function (c, rutaId) {
    c.innerHTML = `<div class="toolbar"><button class="btn btn-ghost btn-sm" id="seg-volver">← Todas las rutas</button><div class="spacer"></div>
        <button class="btn btn-primary" id="seg-editar">✏️ Editar ruta</button></div>
      <div id="seg-rutas"></div>
      <div id="seg-det"><div id="seg-info"></div><div class="route-layout"><div id="seg-listas"></div><div class="panel seg-mapa"><div id="seg-map" class="mapbox"></div></div></div></div>`;
    const det = c.querySelector('#seg-det');
    c.querySelector('#seg-volver').onclick = () => { location.hash = '#/rutas'; };
    c.querySelector('#seg-editar').onclick = () => { location.hash = '#/rutas/' + rutaId + '/editar'; };
    if (!Store.ruta(rutaId)) { det.innerHTML = '<div class="empty">Ruta no encontrada.</div>'; c.querySelector('#seg-editar').remove(); return; }
    const pintarTarjetas = tarjetas(c.querySelector('#seg-rutas'), rutaId);
    let mapaDe = '', camino = { firma: '', geometry: null };

    const pago = (x) => { const g = pagoDe(x.p, x.st); return `<span class="chip ${g.cls} seg-pago">${esc(g.txt)}</span>`; };
    const parada = (x, der, extra) => `<div class="stop seg-stop" data-ver="${esc(x.id)}" role="button" tabindex="0">
      <div class="seq ${x.st === 'entregado' ? 'ok' : x.st === 'no_entregado' ? 'no' : ''}">${x.num}</div>
      <div class="body"><div class="cli">${esc(x.p.cliente || 'Sin nombre')}${x.st === 'salteado' ? ' <span class="chip chip-salt">↷ Salteado</span>' : ''}</div>
        <div class="dir">${GDO.Views.dirLoc(x.p)}</div>${x.st === 'no_entregado' ? '' : pago(x)}${extra || ''}</div>
      <div class="eta">${der}</div></div>`;
    const bloque = (tit, lista, vacio) => (lista.length || vacio) ? `<div class="panel"><div class="panel-h"><h3>${tit} (${lista.length})</h3></div><div class="stop-list">${lista.join('') || `<div class="empty">${vacio}</div>`}</div></div>` : '';

    const detalle = (s) => {
      const r = s.ruta, ef = efectivoRuta(r), fin = r.estado === 'finalizada';
      const falta = s.falta.map((x) => parada(x, fin ? 'Quedó sin hacer' : x.eta != null ? `<span class="seg-h">${fmtHora(x.eta)}</span>` : s.vivo ? 'calculando…' : '—'));
      const ent = s.entregados.map((x) => parada(x, x.ts ? hhmm(x.ts) : '—'));
      const no = s.noEntregados.map((x) => { const e = (x.p.historia || []).filter((h) => h && h.est === 'no_entregado' && h.detalle).pop(); return parada(x, x.ts ? hhmm(x.ts) : '—', e ? `<div class="small" style="color:#b32020">Motivo: ${esc(e.detalle)}</div>` : ''); });
      const aviso = !s.enCalle ? (fin ? '' : '🕓 El chofer todavía no aceptó la ruta. Las horas de llegada aparecen cuando sale.')
        : s.vivo ? GDO.Views.gpsTxt(s.vivo) : '⚠️ Todavía no llegó la hora calculada por el celular del chofer.';
      return { txt: `<div class="seg-info"><b>${esc(r.nombre)}</b> · ${fmtFecha(r.fecha)}${s.enCalle && s.regreso != null ? ` · Vuelve al depósito <b>${fmtHora(s.regreso)}</b>` : ''}${ef.total || ef.sinTicket.length ? ` · 💵 A rendir <b>$${ef.total.toLocaleString('es-AR')}</b>${ef.sinTicket.length ? ` (${ef.sinTicket.length} sin ticket)` : ''}` : ''}${aviso ? `<div class="small">${aviso}</div>` : ''}</div>`,
        listas: bloque(fin ? '↩️ Quedó sin hacer' : '🚚 Falta entregar', falta, fin ? '' : 'No queda nada por entregar.') + bloque('✕ No entregado', no) + bloque('✅ Entregado', ent, 'Todavía no entregó ninguno.') };
    };

    function mapa(s) {
      const r = s.ruta, todas = s.falta.concat(s.entregados, s.noEntregados).sort((a, b) => a.num - b.num);
      const cp = s.enCalle && r.choferPos && r.choferPos.lat != null ? { lat: r.choferPos.lat, lng: r.choferPos.lng, txt: esc(s.chofer) + ' · ' + GDO.UI.hace(r.choferPos.ts) } : null;
      const orden = todas.map((x) => x.p), color = { entregado: '#1d7a44', no_entregado: '#b32020' };
      const firma = JSON.stringify([r.id, todas.map((x) => [x.id, x.p.lat, x.p.lng])]);
      const dibujar = (mantener) => {
        const ok = Route.render('seg-map', r.origen, orden, r.destino, { sameAsOrigin: r.sameAsOrigin, geometry: camino.firma === firma ? camino.geometry : null, colores: todas.map((x) => color[x.st]), chofer: cp, mantener });
        if (!ok) { const m = det.querySelector('#seg-map'); if (m) m.innerHTML = '<div class="empty">El mapa no está disponible sin internet.</div>'; }
      };
      const dibujo = JSON.stringify([firma, todas.map((x) => x.st)]);
      if (dibujo === mapaDe) { Route.moverChofer(cp); return; }
      const mismaRuta = mapaDe.includes(JSON.stringify(firma)); mapaDe = dibujo;
      dibujar(mismaRuta);
      if (camino.firma !== firma) Route.fetchRoad(r.origen, orden, r.destino).then((road) => {
        if (!road || !det.isConnected || mapaDe !== dibujo) return;
        camino = { firma, geometry: road.geometry }; dibujar(true);
      });
    }

    const pintar = () => {
      const r = Store.ruta(rutaId);
      if (!r) return;
      const s = resumen(r), d = detalle(s), listas = det.querySelector('#seg-listas');
      pintarTarjetas();
      poner(det.querySelector('#seg-info'), d.txt);
      if (poner(listas, d.listas)) listas.querySelectorAll('[data-ver]').forEach((b) => {
        b.onclick = () => { if (Store.pedido(b.dataset.ver)) GDO.pedidoModal(b.dataset.ver, () => GDO.App.render()); };
        b.onkeydown = (e) => { if (e.key === 'Enter') b.onclick(); };
      });
      mapa(s);
    };
    pintar();
    cadaTanto(c, pintar);
    // La llama app.js cuando llega un cambio: se actualiza en el lugar, sin mover el mapa ni la pantalla.
    // Si la ruta se borró, false: se redibuja entera y avisa que no está.
    GDO.Views.rutaEstado.alDia = () => { if (!c.isConnected || location.hash !== '#/rutas/' + rutaId || !Store.ruta(rutaId) || Store.ruta(rutaId).estado === 'borrador') return false; pintar(); return true; };
  };
  GDO.Views.rutaEstado.tarjetas = tarjetas;
  GDO.Views.rutaEstado.pagoDe = pagoDe;
  GDO.Views.rutaEstado.resumen = resumen;
  GDO.Views.rutaEstado.rutasDelDia = rutasDelDia;
})();
