/* ====== Vistas: Rutas (listado + armador) ====== */
window.GDO = window.GDO || {}; GDO.Views = GDO.Views || {};
(function () {
  const { Store, Route } = GDO;
  const { esc, h, toast, modal, confirmDlg, fmtFecha, fmtHora, fmtDur, hace, proximoDiaFecha, diaSemanaDe, vendedorDe } = GDO.UI;
  const go = (hash) => { location.hash = hash; };
  // Dirección + localidad del pedido (si la dirección no la trae ya escrita).
  const sinAc = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const dirLoc = (p) => { const d = String(p.direccion || ''), l = String(p.localidad || '').trim(); return esc(d) + (l && !sinAc(d).includes(sinAc(l)) ? ' <b>· ' + esc(l) + '</b>' : '') + (GDO.timbreTxt(p) ? '<div class="small">🔔 ' + esc(GDO.timbreTxt(p)) + '</div>' : ''); };

  // Qué tan fresca es la hora de llegada (v = Route.llegadas). La usan el armador y el estado de la ruta.
  const gpsTxt = (v) => (!v ? '' : v.gps && Date.now() - v.gps < 15 * 60000 ? '📍 Horarios según dónde está el chofer (ubicación de ' + hace(v.gps) + ')'
    : '⚠️ El celular del chofer no manda la ubicación' + (v.gps ? ' (la última es de ' + hace(v.gps) + ')' : '') + ': los horarios son aproximados.');
  GDO.Views.gpsTxt = gpsTxt; GDO.Views.dirLoc = dirLoc;

  const ESTADO_RUTA = {
    borrador: '<span class="chip chip-pend">Borrador</span>',
    asignada: '<span class="chip chip-asig">Asignada</span>',
    aceptada: '<span class="chip chip-ruta">Aceptada</span>',
    en_curso: '<span class="chip chip-ruta">En curso</span>',
    finalizada: '<span class="chip chip-entreg">Finalizada</span>',
  };
  GDO.Views.ESTADO_RUTA = ESTADO_RUTA;

  /* ---------------- Listado de rutas ---------------- */
  GDO.Views.rutas = function (c) {
    c.innerHTML = `
      <div class="section-title"><h2>Rutas de reparto</h2></div>
      <div id="r-hoy"></div>
      <div class="toolbar">
        <select id="r-filtro">
          <option value="activas">Activas (en curso / para iniciar)</option>
          <option value="finalizada">Finalizadas</option>
          <option value="">Todas</option>
        </select>
        <div class="spacer"></div>
        <button class="btn btn-primary" id="r-new">+ Armar nueva ruta</button>
      </div>
      <div class="note">Por defecto se muestran las rutas <b>activas</b>. Las <b>finalizadas</b> quedan guardadas y las ves eligiendo “Finalizadas” o “Todas”.</div>
      <div class="panel"><div class="panel-b flush"><div id="r-tabla"></div></div></div>`;
    const box = c.querySelector('#r-tabla');
    const draw = () => {
      const f = c.querySelector('#r-filtro').value;
      // Ordenadas por fecha: la próxima a entregar arriba (igual que Pedidos).
      let list = Store.rutas().slice().sort((a, b) => {
        const fa = a.fecha || '', fb = b.fecha || '';
        if (fa && fb) return fa < fb ? -1 : (fa > fb ? 1 : 0);
        return fa ? -1 : (fb ? 1 : 0);
      });
      if (f === 'activas') list = list.filter((r) => r.estado !== 'finalizada');
      else if (f === 'finalizada') list = list.filter((r) => r.estado === 'finalizada');
      box.innerHTML = list.length ? `<table><thead><tr>
          <th>Ruta</th><th>Fecha</th><th>Repartidor</th><th>Vehículo</th><th>Paradas</th><th>Estado</th><th></th>
        </tr></thead><tbody>${list.map((r) => {
          const rep = Store.user(r.repartidorId);
          const veh = Store.vehiculos().find((v) => v.id === r.vehiculoId);
          return `<tr>
            <td><b>${esc(r.nombre)}</b></td><td class="small">${fmtFecha(r.fecha)}</td>
            <td class="small">${rep ? esc(rep.nombre) : '<span class="muted">—</span>'}</td>
            <td class="small">${veh ? esc(veh.nombre) : '<span class="muted">—</span>'}</td>
            <td>${r.pedidoIds.length}</td>
            <td>${ESTADO_RUTA[r.estado] || esc(r.estado)}${(() => {
              const pr = r.progreso || {};
              const e = r.pedidoIds.filter((id) => pr[id] === 'entregado').length;
              const n = r.pedidoIds.filter((id) => pr[id] === 'no_entregado').length;
              return (e || n) ? `<div class="small muted" style="margin-top:4px">✓ ${e} entregados${n ? ` · ✕ ${n} no` : ''} de ${r.pedidoIds.length}</div>` : '';
            })()}${(() => {
              const e = GDO.UI.efectivoRuta(r);
              return (e.total || e.sinTicket.length) ? `<div class="small" style="margin-top:4px"><b>💵 A rendir $${e.total.toLocaleString('es-AR')}</b>${e.sinTicket.length ? ` · ${e.sinTicket.length} sin ticket` : ''}</div>` : '';
            })()}</td>
            <td class="t-actions">
              <button class="btn btn-ghost btn-sm" data-open="${esc(r.id)}">${r.estado === 'borrador' ? 'Editar' : 'Ver estado'}</button>
              ${['asignada', 'aceptada', 'en_curso'].includes(r.estado) ? `<button class="btn btn-ghost btn-sm" data-fin="${esc(r.id)}" title="Cerrar/finalizar la ruta si el chofer no lo hizo">✓ Cerrar</button>` : ''}
              <button class="btn btn-ghost btn-sm" data-del="${esc(r.id)}">🗑</button>
            </td></tr>`;
        }).join('')}</tbody></table>` : `<div class="empty">No hay rutas para mostrar con este filtro.</div>`;
      box.querySelectorAll('[data-open]').forEach((b) => b.onclick = () => go('#/rutas/' + b.dataset.open));
      box.querySelectorAll('[data-fin]').forEach((b) => b.onclick = () => {
        const r = Store.ruta(b.dataset.fin); if (!r) return;
        confirmDlg(`¿Cerrar la ruta “${esc(r.nombre)}”? Las paradas sin marcar o salteadas vuelven a “pendiente” para reasignarlas; las entregadas quedan como están. Usalo si el chofer se olvidó de finalizarla.`, () => {
          Store.finalizarRuta(b.dataset.fin);
          if (r.repartidorId) Store.pushNotif(r.repartidorId, `Administración cerró la ruta "${r.nombre}".`, { tipo: 'ruta', rutaId: r.id });
          toast('Ruta cerrada', 'ok'); GDO.App.render();
        }, 'Cerrar ruta', 'btn-verde');
      });
      box.querySelectorAll('[data-del]').forEach((b) => b.onclick = () => {
        confirmDlg('¿Eliminar la ruta? Los pedidos vuelven a “pendiente”.', () => { Store.deleteRuta(b.dataset.del); toast('Ruta eliminada', 'ok'); GDO.App.render(); });
      });
    };
    c.querySelector('#r-filtro').onchange = draw;
    c.querySelector('#r-new').onclick = () => go('#/rutas/nueva');
    GDO.Views.rutaEstado.tarjetas(c.querySelector('#r-hoy'));   // cómo viene cada chofer; tocar una la abre
    draw();
  };

  /* Une lo que se está armando en pantalla con lo que cambió en la nube mientras tanto.
     Manda la pantalla en lo que se elige en el armador; manda la nube en lo demás (lo que marca
     el chofer, el estado, su posición). Los pedidos que otro sacó o sumó a la ruta se respetan. */
  const DEL_ARMADOR = ['nombre', 'fecha', 'repartidorId', 'vehiculoId', 'origen', 'destino', 'sameAsOrigin', 'choferPuedeModificar',
    'demoraDefaultMin', 'demoraPorId', 'salidaMin', 'salirAhora', 'pedidoIds', 'orden'];
  GDO.unirRuta = function (mia, base, nube) {
    Object.keys(mia).forEach((k) => { if (!DEL_ARMADOR.includes(k) && !(k in nube)) delete mia[k]; });
    Object.keys(nube).forEach((k) => { if (!DEL_ARMADOR.includes(k)) mia[k] = JSON.parse(JSON.stringify(nube[k])); });
    mia.progreso = mia.progreso || {};
    const antes = base.pedidoIds || [], ahora = nube.pedidoIds || [];
    const quitados = antes.filter((id) => !ahora.includes(id)), sumados = ahora.filter((id) => !antes.includes(id));
    mia.pedidoIds = mia.pedidoIds.filter((id) => !quitados.includes(id));
    sumados.forEach((id) => { if (!mia.pedidoIds.includes(id)) mia.pedidoIds.push(id); });
    if (JSON.stringify(base.orden || []) !== JSON.stringify(nube.orden || [])) mia.orden = (nube.orden || []).slice();
    return { quitados, sumados };
  };

  /* ---------------- Armador / editor de ruta ---------------- */
  GDO.Views.rutaEditor = function (c, rutaId) {
    const esNueva = rutaId === 'nueva';
    let ruta = esNueva ? {
      nombre: 'Ruta ' + new Date().toLocaleDateString('es-AR'),
      fecha: new Date().toISOString().slice(0, 10),
      repartidorId: '', vehiculoId: '',
      origen: { ...Store.depot() }, destino: { ...Store.depot() }, sameAsOrigin: true,
      pedidoIds: [], orden: [], estado: 'borrador',
      demoraDefaultMin: 10, salidaMin: Route.SALIDA_DEFAULT, salirAhora: true, demoraPorId: {},
      creadaPor: Store.current().id,
    } : JSON.parse(JSON.stringify(Store.ruta(rutaId)));
    if (!ruta) { c.innerHTML = '<div class="empty">Ruta no encontrada.</div>'; return; }
    ruta.demoraPorId = ruta.demoraPorId || {};
    ruta.progreso = ruta.progreso || {};
    // Estado al abrir el editor: sirve para no degradar/pisar una ruta que el
    // chofer ya aceptó o está haciendo, y para detectar paradas agregadas.
    const yaAsignada = !esNueva && ruta.estado !== 'borrador';
    let base = esNueva ? null : JSON.parse(JSON.stringify(ruta));   // la ruta como estaba en la nube la última vez que se miró
    const enMarcha = !esNueva && ['asignada', 'aceptada', 'en_curso'].includes(ruta.estado);
    const idsOriginales = new Set((ruta.pedidoIds || []).slice());
    const repOriginal = ruta.repartidorId;
    const fechaOriginal = ruta.fecha;
    // Pedidos de ESTA ruta que ya se entregaron, no se pudieron entregar o están en camino: no se
    // muestran en la lista para armar (pedido de Matias, 16-nov-2026) y no se les toca la fecha.
    const fijo = (p) => !!p && idsOriginales.has(p.id) && ['entregado', 'no_entregado', 'en_ruta'].includes(p.estado);

    const repartidores = Store.users().filter((u) => u.roles.includes('repartidor') && u.activo);
    // pedidos elegibles: pendientes + los que ya están en esta ruta
    // Elegibles: pendientes (o ya en esta ruta), TENGAN O NO ubicación. Los que
    // no tienen coords (p. ej. una dirección fuera de zona) se pueden asignar
    // igual: van al final del recorrido y el chofer los navega por la dirección.
    // IMPORTANTE: un pedido que ya pertenece a OTRA ruta NO aparece acá, así no
    // se asigna dos veces por error (rutas duplicadas). Solo vuelven a estar
    // disponibles si se elimina/edita esa ruta o se reabren con "↻ Reasignar".
    // Fecha efectiva de entrega (la cargada o la del día elegido en la tienda).
    const efFecha = (p) => (p && p.fechaEntrega) || (p && p.diaEntrega ? proximoDiaFecha(p.diaEntrega) : '');
    // RETIRO EN SUCURSAL: nunca entra al armado de rutas. Es una venta que el
    // cliente viene a buscar al local, así que no hay parada que hacer. Se ve en
    // el Tablero y en Pedidos con su cartel "🏪 Retiro en sucursal". Si un pedido
    // de retiro en realidad necesita envío, se lo pasa a envío desde el panel
    // (botón 🚚) y recién ahí aparece acá.
    // (si uno quedó dentro de esta ruta de antes, se sigue mostrando para poder destildarlo)
    const buscarElegibles = () => Store.pedidos().filter((p) => !GDO.UI.esRetiro(p) || ruta.pedidoIds.includes(p.id)).filter((p) =>
      ruta.pedidoIds.includes(p.id) ||
      (p.estado === 'pendiente' && (!p.rutaId || p.rutaId === ruta.id)) ||
      // Red de seguridad: pedido que quedó apuntando a una ruta que YA NO existe
      // (huérfano). Lo mostramos disponible para poder recuperarlo sin trucos.
      (p.rutaId && !Store.ruta(p.rutaId) && !['entregado', 'no_entregado'].includes(p.estado))
    ).sort((a, b) => {
      const fa = efFecha(a), fb = efFecha(b);
      if (fa && fb) return fa < fb ? -1 : (fa > fb ? 1 : 0);
      return fa ? -1 : (fb ? 1 : 0);
    });
    let elegibles = buscarElegibles();

    c.innerHTML = `
      <div class="section-title">
        <h2>${esNueva ? 'Armar ruta' : 'Editar ruta'}</h2>
        <button class="btn btn-ghost btn-sm" id="r-volver">← Volver</button>
      </div>
      <div class="note">Punto A y B fijados al depósito <b>Acuña 1334, Villa Tesei</b>. Podés modificarlos por cualquier inconveniente.</div>
      ${yaAsignada ? `<div class="note" style="background:#fff7e6;border-color:#f0c97a;color:#8a5a00">✏️ Estás editando una ruta <b>ya asignada</b>. Las paradas que agregues se suman al final del recorrido; al guardar, el chofer ve los cambios en su panel y puede volver a optimizar.</div>` : ''}
      <div class="panel"><div class="panel-b">
        <div class="form-grid">
          <div class="field"><label>Nombre de la ruta</label><input id="r-nom" value="${esc(ruta.nombre)}"/></div>
          <div class="field"><label>Fecha</label><input id="r-fec" type="date" value="${esc(ruta.fecha)}"/></div>
          <div class="field"><label>Repartidor (chofer)</label>
            <select id="r-rep"><option value="">— Seleccionar —</option>${repartidores.map((u) => `<option value="${esc(u.id)}"${u.id===ruta.repartidorId?' selected':''}>${esc(u.nombre)}</option>`).join('')}</select></div>
          <div class="field"><label>Vehículo</label>
            <select id="r-veh"><option value="">— Seleccionar —</option>${Store.vehiculos().map((v) => `<option value="${esc(v.id)}"${v.id===ruta.vehiculoId?' selected':''}>${esc(v.nombre)} (${esc(v.patente)})</option>`).join('')}</select></div>
          <div class="field"><label>Salida</label>
            <span class="help">⏱ <b>Automática.</b> Los horarios de llegada se calculan SIEMPRE desde la <b>hora en vivo</b> y la <b>ubicación real</b> del chofer mientras reparte — nunca desde una hora fija ni la de confirmación. Si el chofer se demora, el ETA se ajusta solo.</span></div>
          <div class="field"><label>Demora por parada (min)</label><input id="r-dem" type="number" min="0" value="${ruta.demoraDefaultMin}"/>
            <span class="help">Tiempo estimado de descarga/entrega por cliente.</span></div>
          <div class="field col-2"><label><input type="checkbox" id="r-same" ${ruta.sameAsOrigin?'checked':''} style="width:auto"/> Finalizar en el mismo punto de salida (depósito)</label></div>
          <div class="field col-2"><label><input type="checkbox" id="r-chofermod" ${ruta.choferPuedeModificar!==false?'checked':''} style="width:auto"/> Permitir que el chofer reoptimice/modifique el recorrido</label>
            <span class="help">Si lo desmarcás, el chofer sigue el recorrido tal cual lo armaste (no le aparece el botón de reoptimizar). Las marcas de entregado/no entregado/saltear siguen disponibles.</span></div>
          <div class="field"><label>Punto A — Salida</label><input id="r-orig" value="${esc(ruta.origen.nombre)}"/>
            <input id="r-orig-c" value="${ruta.origen.lat}, ${ruta.origen.lng}" class="small" style="margin-top:6px"/></div>
          <div class="field" id="r-dest-wrap"><label>Punto B — Regreso</label><input id="r-dest" value="${esc(ruta.destino.nombre)}"/>
            <input id="r-dest-c" value="${ruta.destino.lat}, ${ruta.destino.lng}" class="small" style="margin-top:6px"/></div>
        </div>
      </div></div>

      <div class="panel"><div class="panel-h"><h3>Pedidos a incluir</h3><span class="muted small" id="r-count"></span></div>
        <div class="panel-b flush"><div id="r-peds"></div></div></div>

      <div class="route-layout">
        <div class="panel"><div class="panel-h"><h3>Mapa de la ruta optimizada</h3><a class="btn btn-ghost btn-sm" id="r-navlink" target="_blank">Abrir en Google Maps ↗</a></div>
          <div class="panel-b flush"><div id="map" class="mapbox"></div></div></div>
        <div class="panel"><div class="panel-h"><h3>Orden y tiempos</h3><button class="btn btn-dark btn-sm" id="r-opt">↻ Optimizar</button></div>
          <div class="panel-b"><div id="r-sumario"></div><div class="stop-list" id="r-stops"></div></div></div>
      </div>

      <div class="toolbar" style="margin-top:18px">
        <div class="spacer"></div>
        <button class="btn btn-ghost" id="r-save">Guardar borrador</button>
        <button class="btn btn-primary" id="r-asignar">${yaAsignada ? 'Guardar y avisar al chofer' : 'Optimizar y asignar al chofer'}</button>
      </div>`;

    const $ = (s) => c.querySelector(s);
    const nowMin = () => { const d = new Date(); return d.getHours() * 60 + d.getMinutes(); };
    const iniciada = !esNueva && ['aceptada', 'en_curso', 'finalizada'].includes(ruta.estado);
    const toggleDest = () => { $('#r-dest-wrap').style.display = $('#r-same').checked ? 'none' : ''; };
    toggleDest();
    $('#r-same').onchange = toggleDest;
    $('#r-volver').onclick = () => go(yaAsignada ? '#/rutas/' + rutaId : '#/rutas');

    // lista de pedidos elegibles con checkbox
    const pedsBox = $('#r-peds');
    let filtroDia = '';   // '' = todos los días; si no, una fecha ISO (YYYY-MM-DD) o 'sin'
    // Filtro por VENDEDOR: '' = todos; '_sin' = los que no son de ningún vendedor
    // (tienda / mostrador); si no, el id del vendedor. Se combina con el día.
    let filtroVend = '';
    /* Filtro por ZONA (la localidad del pedido): '' = todas. Sirve para armar la
       ruta de Hurlingham por un lado y la de Ramos por otro. Con una zona elegida,
       tocar un día tilda solo los pedidos de esa zona. */
    let filtroZona = '';
    const zonaDe = (p) => String((p && p.localidad) || '').trim().replace(/\s+/g, ' ');
    const zonaKey = (p) => sinAc(zonaDe(p)) || '_sin';
    const pasaZona = (p) => !filtroZona || zonaKey(p) === filtroZona;
    const vendKey = (p) => { const v = vendedorDe(p); return v ? v.id : '_sin'; };
    const pasaVend = (p) => (!filtroVend || vendKey(p) === filtroVend) && pasaZona(p);
    const drawPeds = () => {
      if (!elegibles.length) { pedsBox.innerHTML = `<div class="empty">No hay pedidos pendientes.</div>`; return; }
      // Vendedores presentes en los pedidos disponibles. La fila de filtros solo
      // aparece si hay al menos un pedido de vendedor.
      const vends = []; const vv = {};
      elegibles.forEach((p) => { const v = vendedorDe(p); if (v && !vv[v.id]) { vv[v.id] = true; vends.push(v); } });
      vends.sort((a, b) => a.nombre.localeCompare(b.nombre));
      const vendBtn = (val, txt) => `<button type="button" class="btn btn-sm ${filtroVend === val ? '' : 'btn-ghost'}" data-vend="${esc(val)}">${txt}</button>`;
      const vendChips = vends.length ? `<div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:8px;align-items:center"><span class="small muted" style="margin-right:2px">🏷️ Vendedor:</span>`
        + vendBtn('', 'Todos')
        + vends.map((v) => vendBtn(v.id, esc(v.nombre))).join('')
        + vendBtn('_sin', 'Sin vendedor')
        + `</div>` : '';
      // Zonas (localidades) presentes, con cuántos pedidos tiene cada una.
      const zonas = {};
      elegibles.filter((p) => !filtroVend || vendKey(p) === filtroVend).forEach((p) => { const k = zonaKey(p); (zonas[k] = zonas[k] || { k: k, nombre: zonaDe(p) || 'Sin localidad', n: 0 }).n++; });
      const zl = Object.keys(zonas).map((k) => zonas[k]).sort((a, b) => (a.k === '_sin') - (b.k === '_sin') || a.nombre.localeCompare(b.nombre));
      const zonaBtn = (val, txt) => `<button type="button" class="btn btn-sm ${filtroZona === val ? '' : 'btn-ghost'}" data-zona="${esc(val)}">${txt}</button>`;
      const zonaChips = zl.length > 1 ? `<div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:8px;align-items:center"><span class="small muted" style="margin-right:2px">📍 Zona:</span>`
        + zonaBtn('', 'Todas')
        + zl.map((z) => zonaBtn(z.k, esc(z.nombre) + ' (' + z.n + ')')).join('')
        + `</div>` : '';
      // Días presentes en los pedidos disponibles (por fecha de entrega), del más cercano al más lejano.
      const dias = []; const vistos = {};
      elegibles.filter(pasaVend).forEach((p) => { const k = efFecha(p) || 'sin'; if (!vistos[k]) { vistos[k] = true; dias.push(efFecha(p)); } });
      dias.sort((a, b) => (a && b) ? (a < b ? -1 : (a > b ? 1 : 0)) : (a ? -1 : 1));
      const chipBtn = (val, txt) => `<button type="button" class="btn btn-sm ${filtroDia === val ? '' : 'btn-ghost'}" data-dia="${esc(val)}">${txt}</button>`;
      const chips = `<div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:10px;align-items:center">`
        + chipBtn('', 'Todos')
        + dias.map((f) => chipBtn(f || 'sin', f ? (esc(diaSemanaDe(f)) + ' ' + fmtFecha(f)) : 'Sin fecha')).join('')
        + `</div>`;
      // Con un día elegido, los TILDADOS de otro día se siguen mostrando (marcados):
      // antes quedaban ocultos dentro de la ruta y al guardar se les pisaba la fecha.
      const nFijos = elegibles.filter(fijo).length;
      const vis = elegibles.filter((p) => !fijo(p)).filter(pasaVend).filter((p) => !filtroDia || (efFecha(p) || 'sin') === filtroDia || ruta.pedidoIds.includes(p.id));
      const otroDia = (p) => { const f = efFecha(p); return filtroDia && filtroDia !== 'sin' && f && f !== filtroDia; };
      // Seleccionar / sacar TODOS los que se están viendo (con los filtros de zona, día y vendedor puestos).
      const nVisTild = vis.filter((p) => ruta.pedidoIds.includes(p.id)).length;
      const masivos = `<div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:10px;align-items:center">
        <button type="button" class="btn btn-sm btn-dark" id="r-todos"${nVisTild === vis.length ? ' disabled' : ''}>☑ Seleccionar todos (${vis.length})</button>
        <button type="button" class="btn btn-sm btn-ghost" id="r-ninguno"${nVisTild ? '' : ' disabled'}>☐ Sacar todos</button>
        <span class="small muted">Toma los ${vis.length} pedidos que se ven en la lista.</span></div>`;
      const avisoFijos = nFijos ? `<div class="help" style="margin-bottom:10px">🚚 Esta ruta ya tiene <b>${nFijos}</b> pedido${nFijos === 1 ? '' : 's'} entregado${nFijos === 1 ? '' : 's'} o en camino. No se muestran acá y no se modifican.</div>` : '';
      pedsBox.innerHTML = vendChips + zonaChips + chips + masivos + avisoFijos + `<table><thead><tr><th style="width:40px"></th><th>Cliente</th><th>Dirección</th><th>Entrega</th><th>Prioridad</th></tr></thead><tbody>
        ${vis.map((p) => { const f = efFecha(p); return `<tr>
          <td><input type="checkbox" data-pid="${esc(p.id)}" ${ruta.pedidoIds.includes(p.id)?'checked':''} style="width:auto"/></td>
          <td><b data-ver="${esc(p.id)}" style="cursor:pointer;text-decoration:underline;text-decoration-style:dotted" title="Ver detalle del pedido">${esc(p.cliente)}</b>${(() => { const v = vendedorDe(p); return v ? `<div class="small muted">🏷️ ${esc(v.nombre)}</div>` : ""; })()}</td><td class="small">${dirLoc(p)}${p.lat == null ? ' <span class="chip chip-no" style="font-size:10px">📍 sin ubicar · va al final</span>' : ''}</td>
          <td class="small">${f ? '<b>'+esc(diaSemanaDe(f))+'</b> <span class="muted">'+fmtFecha(f)+'</span>' : '<span class="muted">—</span>'}${otroDia(p) ? ' <button type="button" class="chip chip-no" data-otro="' + esc(p.id) + '" style="font-size:10px;border:0;cursor:pointer;font-family:inherit" title="Tocá para ver qué pasa y corregirlo">⚠️ otro día ›</button>' : ''}</td>
          <td>${p.prioridad==='alta'?'<span class="chip chip-no">Alta</span>':p.prioridad==='baja'?'<span class="chip chip-pend">Baja</span>':'<span class="chip chip-asig">Normal</span>'}</td>
        </tr>`; }).join('')}</tbody></table>`;
      // Chips de día: filtran la lista. El botón tilda todos los del día elegido de una.
      pedsBox.querySelectorAll('[data-dia]').forEach((b) => b.onclick = () => {
        filtroDia = b.dataset.dia;
        // Elegir un día concreto: le pone esa FECHA a la ruta y AGRUPA (tilda) todos sus pedidos.
        // Ruta que ya salió: elegir otro día solo filtra la lista. No se le cambia la fecha a la ruta.
        if (enMarcha && filtroDia && filtroDia !== 'sin' && fechaOriginal && filtroDia !== fechaOriginal) {
          toast('Esta es la ruta del ' + diaSemanaDe(fechaOriginal) + ' ' + fmtFecha(fechaOriginal) + ' y ya salió. Para armar la del ' + diaSemanaDe(filtroDia) + ' ' + fmtFecha(filtroDia) + ', creá una ruta nueva.', 'err');
        } else if (filtroDia && filtroDia !== 'sin') {
          const fec = $('#r-fec'); if (fec) fec.value = filtroDia;
          ruta.fecha = filtroDia;
          // Se destildan los de OTRO día que se habían tildado en esta edición (los
          // que ya estaban guardados en la ruta no se tocan: eso se hace a mano).
          ruta.pedidoIds = ruta.pedidoIds.filter((id) => {
            if (idsOriginales.has(id)) return true;
            const f = efFecha(Store.pedido(id));
            if (!f || f === filtroDia) return true;
            delete ruta.demoraPorId[id]; return false;
          });
          elegibles.forEach((p) => { if (efFecha(p) === filtroDia && pasaVend(p) && !ruta.pedidoIds.includes(p.id)) ruta.pedidoIds.push(p.id); });
          recompute();
        }
        drawPeds();
      });
      // Chips de vendedor: solo filtran (no tildan nada). Si el día elegido no
      // tiene pedidos de ese vendedor, se vuelve a "todos los días".
      pedsBox.querySelectorAll('[data-vend]').forEach((b) => b.onclick = () => {
        filtroVend = b.dataset.vend;
        if (filtroDia && !elegibles.some((p) => pasaVend(p) && (efFecha(p) || 'sin') === filtroDia)) filtroDia = '';
        drawPeds();
      });
      $('#r-todos').onclick = () => {
        vis.forEach((p) => { if (!ruta.pedidoIds.includes(p.id)) ruta.pedidoIds.push(p.id); });
        recompute(); drawPeds();
      };
      $('#r-ninguno').onclick = () => {
        const ver = new Set(vis.map((p) => p.id));
        ruta.pedidoIds = ruta.pedidoIds.filter((id) => { if (!ver.has(id)) return true; delete ruta.demoraPorId[id]; return false; });
        recompute(); drawPeds();
      };
      pedsBox.querySelectorAll('[data-zona]').forEach((b) => b.onclick = () => {
        filtroZona = b.dataset.zona;
        if (filtroDia && !elegibles.some((p) => pasaVend(p) && (efFecha(p) || 'sin') === filtroDia)) filtroDia = '';
        drawPeds();
      });
      pedsBox.querySelectorAll('[data-pid]').forEach((cb) => cb.onchange = () => {
        const id = cb.dataset.pid;
        if (cb.checked) { if (!ruta.pedidoIds.includes(id)) ruta.pedidoIds.push(id); }
        else { ruta.pedidoIds = ruta.pedidoIds.filter((x) => x !== id); delete ruta.demoraPorId[id]; }
        recompute();
      });
      pedsBox.querySelectorAll('[data-ver]').forEach((b) => b.onclick = () => { if (GDO.pedidoModal) GDO.pedidoModal(b.dataset.ver); });
      // Alerta "otro día": al tocarla explica qué pasa y deja corregirlo ahí mismo.
      pedsBox.querySelectorAll('[data-otro]').forEach((b) => b.onclick = () => {
        const p = Store.pedido(b.dataset.otro); if (!p) return;
        const fp = efFecha(p), suyo = diaSemanaDe(fp) + ' ' + fmtFecha(fp), deRuta = diaSemanaDe(filtroDia) + ' ' + fmtFecha(filtroDia);
        modal({
          title: 'Pedido de otro día', width: 460,
          bodyHTML: `<p style="margin:0 0 10px;font-size:15px">El pedido de <b>${esc(p.cliente)}</b> está cargado para el <b>${esc(suyo)}</b>, y la ruta que estás armando es del <b>${esc(deRuta)}</b>.</p>
            <p style="margin:0;font-size:14px" class="muted">Está tildado, así que va en esta ruta. Si lo dejás así, al guardar la ruta el sistema te avisa y lo pasa al ${esc(deRuta)}.</p>`,
          footHTML: `<button class="btn btn-ghost" data-sacar>Sacarlo de esta ruta</button><button class="btn btn-primary" data-pasar>Pasarlo al ${esc(deRuta)}</button>`,
          onMount(m, close) {
            m.querySelector('[data-sacar]').onclick = () => {
              ruta.pedidoIds = ruta.pedidoIds.filter((id) => id !== p.id); delete ruta.demoraPorId[p.id];
              close(); recompute(); drawPeds(); toast('Lo saqué de esta ruta. Sigue cargado para el ' + suyo + '.', 'ok');
            };
            m.querySelector('[data-pasar]').onclick = () => {
              const historia = (p.historia || []).concat([{ ts: Date.now(), txt: 'Pasado del ' + suyo + ' al ' + deRuta + ' al armar la ruta.' }]);
              Store.upsertPedido({ id: p.id, fechaEntrega: filtroDia, diaEntrega: diaSemanaDe(filtroDia), historia });
              close(); drawPeds(); toast('Pedido pasado al ' + deRuta, 'ok');
            };
          },
        });
      });
      $('#r-count').textContent = `${ruta.pedidoIds.length} seleccionados`;
    };

    const parseCoord = (s, fb) => { const a = s.split(',').map((x) => parseFloat(x.trim())); return (a.length===2 && !isNaN(a[0]) && !isNaN(a[1])) ? { lat: a[0], lng: a[1] } : fb; };
    const readForm = () => {
      ruta.nombre = $('#r-nom').value.trim() || ruta.nombre;
      ruta.fecha = $('#r-fec').value;
      ruta.repartidorId = $('#r-rep').value;
      ruta.vehiculoId = $('#r-veh').value;
      // Horario SIEMPRE en vivo: ya no hay hora de inicio configurable. Para la
      // previsualización usamos la hora actual; en el reparto, el ETA se calcula
      // en vivo desde la posición real del chofer (ver app del chofer y la página
      // de seguimiento del cliente).
      ruta.salirAhora = true;
      ruta.salidaMin = nowMin();
      ruta.demoraDefaultMin = Math.max(0, +$('#r-dem').value || 0);
      ruta.sameAsOrigin = $('#r-same').checked;
      ruta.choferPuedeModificar = $('#r-chofermod').checked;
      ruta.origen = { nombre: $('#r-orig').value.trim(), ...parseCoord($('#r-orig-c').value, ruta.origen) };
      ruta.destino = ruta.sameAsOrigin ? { ...ruta.origen } : { nombre: $('#r-dest').value.trim(), ...parseCoord($('#r-dest-c').value, ruta.destino) };
    };

    let calc = null, _roadToken = 0;
    const recompute = () => {
      readForm();
      const paradas = ruta.pedidoIds.map((id) => Store.pedido(id)).filter(Boolean);
      let orden;
      let ordenIds = (ruta.orden || []).filter((id) => ruta.pedidoIds.includes(id));
      const faltan = ruta.pedidoIds.filter((id) => !ordenIds.includes(id));
      if (enMarcha && ordenIds.length) {
        // Ruta ya asignada/en curso: NO reordenes lo que el chofer ya está
        // recorriendo. Mantené el orden actual y agregá las paradas nuevas al final.
        ordenIds = ordenIds.concat(faltan);
        orden = ordenIds.map((id) => Store.pedido(id)).filter(Boolean);
        ruta.orden = orden.map((p) => p.id);
      } else if (ordenIds.length === paradas.length && ordenIds.length) {
        orden = ordenIds.map((id) => Store.pedido(id)).filter(Boolean);
        ruta.orden = orden.map((p) => p.id);
      } else {
        orden = Route.optimizar(ruta.origen, paradas, ruta.destino);
        ruta.orden = orden.map((p) => p.id);
      }
      calc = Route.calcular(ruta.origen, orden, ruta.destino, ruta.demoraDefaultMin, ruta.demoraPorId, ruta.salidaMin);
      drawSumario(orden);
      Route.render('map', ruta.origen, orden, ruta.destino, { sameAsOrigin: ruta.sameAsOrigin });
      $('#r-navlink').href = Route.navLink(ruta.origen, orden, ruta.destino);
      $('#r-count').textContent = `${ruta.pedidoIds.length} seleccionados`;
      // Mejora asíncrona: trazado y tiempos reales por calle (OSRM).
      const tok = ++_roadToken;
      if (orden.length) Route.fetchRoad(ruta.origen, orden, ruta.destino).then((road) => {
        if (!road || tok !== _roadToken || !c.isConnected) return;
        calc = Route.calcular(ruta.origen, orden, ruta.destino, ruta.demoraDefaultMin, ruta.demoraPorId, ruta.salidaMin, road);
        drawSumario(orden);
        Route.render('map', ruta.origen, orden, ruta.destino, { sameAsOrigin: ruta.sameAsOrigin, geometry: road.geometry });
      });
    };

    // Con la ruta en la calle, los horarios son los del chofer (parten de dónde está), no los del plan.
    const vivo = () => (enMarcha && ruta.id ? Route.llegadas(Store.ruta(ruta.id)) : null);
    const horaMarcada = (p) => { const t = Route.horaMarcada(p); if (!t) return ''; const d = new Date(t); return fmtHora(d.getHours() * 60 + d.getMinutes()); };
    const llegadaDe = (p, i, v) => {
      const st = (ruta.progreso || {})[p.id];
      if (st === 'entregado' || st === 'no_entregado') return horaMarcada(p);
      return v ? (v.eta[p.id] != null ? fmtHora(v.eta[p.id]) : '—') : fmtHora(calc.llegada[i]);
    };
    const drawSumario = (orden) => {
      const v = vivo(), regreso = v ? v.regreso : calc.regresoMin;
      $('#r-sumario').innerHTML = `<div class="route-summary">
        <div class="it"><span class="v">${orden.length}</span><span class="l">Paradas</span></div>
        <div class="it"><span class="v">${calc.totalKm} km</span><span class="l">Distancia</span></div>
        <div class="it"><span class="v">${fmtDur(calc.totalMin)}</span><span class="l">Duración total</span></div>
        <div class="it"><span class="v" data-regreso>${fmtHora(regreso)}</span><span class="l">Regreso estimado</span></div>
      </div><div class="small" data-gps style="margin:6px 0">${gpsTxt(v)}</div>`;
      $('#r-stops').innerHTML = `
        <div class="stop depot"><div class="seq">A</div><div class="body"><div class="cli">${esc(ruta.origen.nombre)}</div><div class="dir">${v ? 'Punto de salida' : 'Salida ' + fmtHora(calc.salidaMin)}</div></div></div>
        ${orden.map((p, i) => {
          const st = ruta.progreso && ruta.progreso[p.id];
          const stChip = st === 'entregado' ? ' <span class="chip chip-entreg">✓ Entregado</span>'
            : st === 'no_entregado' ? ' <span class="chip chip-no">✕ No entregado</span>'
            : st === 'salteado' ? ' <span class="chip chip-salt">↷ Salteado</span>' : '';
          const noEnt = st === 'no_entregado' ? (p.historia || []).slice().reverse().find((e) => e.est === 'no_entregado' && e.detalle) : null;
          return `
          <div class="stop"><div class="seq">${i+1}</div>
            <div class="body"><div class="cli">${esc(p.cliente)}${stChip}${p.lat == null ? ' <span class="chip chip-no" style="font-size:10px">📍 sin ubicar</span>' : ''}</div><div class="dir">${dirLoc(p)}</div>
              ${noEnt ? `<div class="small" style="color:#c62828;margin-top:4px">Motivo: ${esc(noEnt.detalle)}</div>` : ''}
              <div style="margin-top:6px;display:flex;align-items:center;gap:6px">
                <span class="small muted">Demora:</span>
                <input type="number" min="0" data-dem="${esc(p.id)}" value="${ruta.demoraPorId[p.id]!=null?ruta.demoraPorId[p.id]:ruta.demoraDefaultMin}" style="width:70px;padding:5px 8px"/>
                <span class="small muted">min</span>
              </div></div>
            <div class="eta" data-lleg="${esc(p.id)}">${llegadaDe(p, i, v)}</div></div>`;
        }).join('')}
        <div class="stop depot"><div class="seq">B</div><div class="body"><div class="cli">${esc(ruta.destino.nombre)}</div><div class="dir">Regreso <span data-regreso>${fmtHora(regreso)}</span></div></div></div>`;
      $('#r-stops').querySelectorAll('[data-dem]').forEach((el) => el.onchange = () => {
        ruta.demoraPorId[el.dataset.dem] = Math.max(0, +el.value || 0); recompute();
      });
    };

    drawPeds();
    recompute();

    // La posición del chofer no redibuja la pantalla: solo se actualizan las horas, sin tocar lo que se está armando.
    const relojLlegadas = setInterval(() => {
      if (!pedsBox.isConnected) { clearInterval(relojLlegadas); return; }
      const v = vivo(); if (!v) return;
      c.querySelectorAll('[data-lleg]').forEach((el) => { const m = v.eta[el.dataset.lleg]; if (m != null) el.textContent = fmtHora(m); });
      c.querySelectorAll('[data-regreso]').forEach((el) => { el.textContent = fmtHora(v.regreso); });
      c.querySelectorAll('[data-gps]').forEach((el) => { el.textContent = gpsTxt(v); });
    }, 15000);

    /* Trae lo que cambió en la nube SIN perder lo elegido. Antes, con cada pedido nuevo (o cada
       marca del chofer) la pantalla se rearmaba de cero y se borraban los tildados y el chofer. */
    const ponerAlDia = () => {
      if (base) {
        const nube = Store.ruta(rutaId);
        if (!nube) return false;
        const { quitados, sumados } = GDO.unirRuta(ruta, base, nube);
        quitados.forEach((id) => { idsOriginales.delete(id); delete ruta.demoraPorId[id]; });
        sumados.forEach((id) => idsOriginales.add(id));
        base = JSON.parse(JSON.stringify(nube));
      }
      // Un pedido recién tildado que mientras tanto se canceló, pasó a retiro o lo tomó otra ruta ya no va.
      const fuera = ruta.pedidoIds.filter((id) => {
        if (idsOriginales.has(id)) return false;
        const p = Store.pedido(id);
        return !p || GDO.UI.esRetiro(p) || (p.rutaId && p.rutaId !== ruta.id && Store.ruta(p.rutaId)) || ['entregado', 'no_entregado'].includes(p.estado);
      });
      if (fuera.length) {
        ruta.pedidoIds = ruta.pedidoIds.filter((id) => !fuera.includes(id));
        fuera.forEach((id) => delete ruta.demoraPorId[id]);
        toast(fuera.length === 1 ? 'Saqué un pedido que ya no está disponible para esta ruta.' : 'Saqué ' + fuera.length + ' pedidos que ya no están disponibles para esta ruta.', '');
      }
      return true;
    };
    // Lo que se ve en el mapa y en "Orden y tiempos": si no cambió, no se vuelve a dibujar.
    const huella = () => JSON.stringify([ruta.orden, ruta.progreso, ruta.pedidoIds.map((id) => { const p = Store.pedido(id); return p ? [id, p.lat, p.lng, p.cliente, p.direccion, p.localidad] : id; })]);
    let vista = huella(), tocado = false;
    ['click', 'input', 'change'].forEach((ev) => c.addEventListener(ev, () => { tocado = true; }, true));
    // La llama app.js cuando llega un cambio. true = ya se actualizó acá, no redibujar la pantalla.
    GDO.Views.rutaEditor.alDia = () => {
      if (!tocado || !pedsBox.isConnected || !['#/rutas/' + rutaId, '#/rutas/' + rutaId + '/editar'].includes(location.hash)) return false;
      if (!ponerAlDia()) { toast('Esta ruta ya no existe: la borraron desde otro lado.', 'err'); go('#/rutas'); return true; }
      elegibles = buscarElegibles();
      drawPeds();
      const escribiendo = $('#r-stops').contains(document.activeElement);   // no sacarle el casillero de la mano
      if (!escribiendo && huella() !== vista) { recompute(); vista = huella(); }
      return true;
    };

    ['#r-nom','#r-fec','#r-rep','#r-veh','#r-dem','#r-orig','#r-orig-c','#r-dest','#r-dest-c'].forEach((s) => {
      const el = $(s); if (el) el.addEventListener('change', recompute);
    });
    $('#r-opt').onclick = () => { ruta.orden = []; recompute(); toast('Ruta optimizada', 'ok'); };

    const persist = (estado) => {
      ponerAlDia();   // no pisar lo que marcó el chofer desde que se abrió el armador
      readForm();
      if (estado) ruta.estado = estado;
      const saved = Store.upsertRuta(ruta);
      ruta.id = saved.id;
      // Pedidos QUITADOS de la ruta (estaban al abrir el editor y ya no están):
      // vuelven a "pendiente" y se desvinculan. Sin esto quedaban "asignados" a una
      // ruta que ya no los incluye → huérfanos que no se podían reasignar.
      idsOriginales.forEach((id) => {
        if (ruta.pedidoIds.includes(id)) return;
        const p = Store.pedido(id);
        if (!p || p.rutaId !== saved.id) return;   // no tocar si ya lo agarró otra ruta
        const resuelto = ['entregado', 'no_entregado'].includes(ruta.progreso[id]);
        if (!resuelto) { p.estado = 'pendiente'; p.rutaId = null; p.salteado = false; Store.upsertPedido(p); }
      });
      // Estado de los pedidos según el estado de la ruta. No pisamos los que el
      // chofer ya resolvió (entregado / no entregado).
      const estadoPed = ruta.estado === 'borrador' ? null
        : ruta.estado === 'asignada' ? 'asignado' : 'en_ruta'; // aceptada / en_curso
      ruta.pedidoIds.forEach((id) => {
        const p = Store.pedido(id); if (!p) return;
        p.rutaId = saved.id; if (!fijo(p)) p.fechaEntrega = ruta.fecha;   // lo ya entregado o en camino conserva su fecha
        const resuelto = ['entregado', 'no_entregado'].includes(ruta.progreso[id]);
        if (estadoPed && !resuelto) p.estado = estadoPed;
        Store.upsertPedido(p); // escribe a Firestore → el cliente ve "asignado" EN VIVO (antes era solo Store.save local)
      });
      Store.save();
      return saved;
    };

    // Al guardar, la fecha de la ruta se copia a cada pedido. Si alguno es de OTRO
    // día, se pregunta antes: así ningún pedido cambia de fecha sin que se vea.
    const chequearFechas = (seguir) => {
      readForm();
      const otros = ruta.pedidoIds.map((id) => Store.pedido(id))
        .filter((p) => p && !fijo(p) && efFecha(p) && ruta.fecha && efFecha(p) !== ruta.fecha);
      if (!otros.length) { seguir(); return; }
      const nombres = otros.slice(0, 6).map((p) => p.cliente + ' (' + diaSemanaDe(efFecha(p)) + ' ' + fmtFecha(efFecha(p)) + ')').join(', ') + (otros.length > 6 ? ' y ' + (otros.length - 6) + ' más' : '');
      confirmDlg(otros.length + ' pedido(s) son de otro día: ' + nombres + '. Si seguís, pasan al ' + diaSemanaDe(ruta.fecha) + ' ' + fmtFecha(ruta.fecha) + '.', seguir, 'Sí, pasarlos a esta fecha', 'btn-primary');
    };
    $('#r-save').onclick = () => chequearFechas(() => { persist('borrador'); toast('Borrador guardado', 'ok'); go('#/rutas'); });
    $('#r-asignar').onclick = () => {
      ponerAlDia();
      readForm();
      if (!ruta.repartidorId) { toast('Asigná un repartidor', 'err'); return; }
      if (!ruta.pedidoIds.length) { toast('Seleccioná al menos un pedido', 'err'); return; }
      chequearFechas(asignar);
    };
    const asignar = () => {
      // No degradamos una ruta que el chofer ya aceptó / está haciendo: queda
      // en su estado actual; si todavía no estaba asignada, pasa a "asignada".
      const yaEnCurso = ['aceptada', 'en_curso', 'finalizada'].includes(ruta.estado);
      const cambioChofer = repOriginal !== ruta.repartidorId;
      const agregados = ruta.pedidoIds.filter((id) => !idsOriginales.has(id));
      const saved = persist(yaEnCurso ? ruta.estado : 'asignada');
      // Aviso al chofer según el caso.
      if (!yaAsignada || cambioChofer) {
        Store.pushNotif(ruta.repartidorId, `Te asignaron la ruta "${ruta.nombre}" con ${ruta.pedidoIds.length} paradas.`, { tipo: 'ruta', rutaId: saved.id });
      } else if (agregados.length) {
        Store.pushNotif(ruta.repartidorId, `Se actualizó tu ruta "${ruta.nombre}": +${agregados.length} parada(s) (ahora ${ruta.pedidoIds.length}). Si querés, volvé a optimizar el recorrido.`, { tipo: 'ruta', rutaId: saved.id });
      } else {
        Store.pushNotif(ruta.repartidorId, `Se actualizó tu ruta "${ruta.nombre}".`, { tipo: 'ruta', rutaId: saved.id });
      }
      toast(yaAsignada ? 'Ruta actualizada · se avisó al chofer' : 'Ruta asignada al chofer', 'ok');
      go('#/rutas/' + saved.id);
    };
  };
})();
