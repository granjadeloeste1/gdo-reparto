/* ====== Pedidos: ventanas de acción (asignación, retirado, cierre, modalidad, comprobante, WhatsApp) ======
   Salió de admin.js al partir los archivos grandes (mejora 3, dic-2026). El código es el mismo;
   lo que antes compartía por estar en el mismo archivo ahora se lo pide a GDO._adm. */
window.GDO = window.GDO || {}; GDO.Views = GDO.Views || {};
(function () {
  const { Store } = GDO;
  const { esc, h, toast, modal, confirmDlg, fmtFecha, proximoDiaFecha, diaSemanaDe, ESTADO_CHIP, ROL_CHIP,
          estadoChip, esRetiro, modalidadChip, vendedorDe, vendedorChip, linkVendedor } = GDO.UI;
  const { go, efFechaEntrega, isoHoy, FRANJAS } = GDO._adm;

  // Ventana con el detalle de la asignación del pedido (ruta, chofer, vehículo,
  // posición en el recorrido, estado). Botón para abrir la ruta directamente.
  function asignacionModal(p) {
    const r = p && p.rutaId ? Store.ruta(p.rutaId) : null;
    if (!r) { toast('Este pedido no está asignado a ninguna ruta', 'err'); return; }
    const rep = r.repartidorId ? Store.user(r.repartidorId) : null;
    const veh = r.vehiculoId ? Store.vehiculos().find((v) => v.id === r.vehiculoId) : null;
    const orden = (r.orden && r.orden.length ? r.orden : r.pedidoIds) || [];
    const pos = orden.indexOf(p.id);
    const estRuta = (GDO.Views.ESTADO_RUTA && GDO.Views.ESTADO_RUTA[r.estado]) || r.estado;
    const fila = (lbl, val) => `<div style="display:flex;justify-content:space-between;gap:12px;padding:8px 0;border-bottom:1px solid #f0f0f0"><span class="muted small">${lbl}</span><span style="text-align:right">${val}</span></div>`;
    modal({
      title: 'Asignación — ' + esc(p.cliente), width: 460,
      bodyHTML: `
        ${fila('Ruta', `<b>${esc(r.nombre)}</b>`)}
        ${fila('Estado de la ruta', estRuta)}
        ${fila('Fecha', r.fecha ? fmtFecha(r.fecha) : '—')}
        ${fila('Chofer', rep ? `<b>${esc(rep.nombre)}</b>${rep.telefono ? '<br><span class="small muted">' + esc(rep.telefono) + '</span>' : ''}` : '<span class="muted">Sin asignar</span>')}
        ${fila('Vehículo', veh ? esc(veh.nombre) + (veh.patente ? ' (' + esc(veh.patente) + ')' : '') : '<span class="muted">—</span>')}
        ${fila('Posición en el recorrido', pos >= 0 ? `Parada ${pos + 1} de ${orden.length}` : `${orden.length} paradas`)}
        ${fila('Estado del pedido', ESTADO_CHIP[p.estado] || p.estado)}`,
      footHTML: `<button class="btn btn-ghost" data-cancel>Cerrar</button><button class="btn btn-primary" data-open>Abrir la ruta ↗</button>`,
      onMount(node, close) {
        node.querySelector('[data-cancel]').onclick = close;
        node.querySelector('[data-open]').onclick = () => { close(); go('#/rutas/' + r.id); };
      },
    });
  }
  GDO.Views.asignacionModal = asignacionModal;

  /* ---- VER el pedido: el cliente y todo lo que lleva, en una pantalla ----
     Se abre al tocar un pedido en el tablero, en Pedidos y en las rutas. Para cambiarlo: "Modificar". */
  function verPedidoModal(id, after) {
    const p = Store.pedido(id);
    if (!p) return;
    const m$ = (n) => '$' + Math.round(Number(n) || 0).toLocaleString('es-AR');
    const f = efFechaEntrega(p), ret = esRetiro(p), items = p.items || [];
    let sub = 0;
    const filas = items.map((it) => {
      const st = GDO.Lista ? GDO.Lista.montoItem(it) : (it.cantidad || 0) * (it.precio || 0); sub += st;
      return `<div class="vp-it"><b>${esc(it.cantidad != null ? it.cantidad : '')} ${esc(it.unidad || '')}</b><span>${esc(GDO.Lista ? GDO.Lista.nombreItem(it) : it.producto)}</span><span class="vp-p">${st ? m$(st) : ''}</span></div>`;
    }).join('');
    const notas = p.especificaciones ? GDO.UI.specSegura(p) : '', total = p.totalEstimado || sub;
    modal({
      title: esc(p.cliente || 'Sin nombre'), width: 520,
      bodyHTML: `<div class="vp-dat">
          <div>${ret ? '🏪 Retira en el local' : '🚚 ' + (GDO.Views.dirLoc(p) || 'Sin dirección')}${f ? ' · <b>' + esc(diaSemanaDe(f)) + ' ' + fmtFecha(f) + '</b>' : ''}${p.ventana ? ' · ' + esc(p.ventana) : ''}</div>
          ${p.telefono ? '<div>📱 ' + esc(p.telefono) + '</div>' : ''}
          <div>${estadoChip(p)}</div></div>
        <div class="vp-its">${filas || '<div class="empty">Este pedido no tiene productos cargados.</div>'}</div>
        ${p.descuento && p.descuento.monto ? '<div class="vp-tot"><span>🎟️ Descuento</span><span>−' + m$(p.descuento.monto) + '</span></div>' : ''}
        ${total ? '<div class="vp-tot"><b>Total estimado</b><b>' + m$(total) + '</b></div>' : ''}
        ${notas ? '<div class="note" style="margin:12px 0 0">📝 ' + esc(notas) + '</div>' : ''}`,
      footHTML: `<button class="btn btn-ghost" data-mod>✎ Modificar</button><button class="btn btn-primary" data-cancel>Cerrar</button>`,
      onMount(node, close) {
        node.querySelector('[data-cancel]').onclick = close;
        node.querySelector('[data-mod]').onclick = () => { close(); GDO.pedidoModal(p.id, after || (() => GDO.App.render())); };
      },
    });
  }
  GDO.Views.verPedidoModal = verPedidoModal;

  /* ---- Cerrar un pedido de RETIRO: el cliente lo pasó a buscar ----
     Es el equivalente al "Entregado" del chofer, pero lo hace el mostrador: en
     un retiro no hay ruta ni celular del repartidor que lo marque. Queda como
     'entregado' para que cuente como venta en el CRM y en las métricas. */
  function retiradoModal(p) {
    if (!p) return;
    const f = efFechaEntrega(p);
    modal({
      title: 'Retiro en sucursal — ' + esc(p.cliente), width: 460,
      bodyHTML: `
        <div class="note">Confirmá que <b>${esc(p.cliente)}</b> pasó por el local y se llevó el pedido.
        ${f ? ' Había quedado para el <b>' + esc(diaSemanaDe(f)) + ' ' + fmtFecha(f) + '</b>.' : ''}</div>
        <div class="field"><label>¿Quién lo retiró? (opcional)</label>
          <input id="rt-quien" placeholder="Nombre de quien pasó a buscarlo"/>
          <span class="help">Queda registrado en el historial del pedido.</span></div>`,
      footHTML: `<button class="btn btn-ghost" data-cancel>Cancelar</button><button class="btn btn-verde" data-ok>✓ Sí, ya lo retiró</button>`,
      onMount(node, close) {
        node.querySelector('[data-cancel]').onclick = close;
        node.querySelector('[data-ok]').onclick = () => {
          Store.marcarRetirado(p.id, node.querySelector('#rt-quien').value.trim());
          toast('Pedido marcado como retirado ✓', 'ok');
          close(); GDO.App.render();
        };
      },
    });
  }
  GDO.Views.retiradoModal = retiradoModal;

  /* ---- CERRAR UN PEDIDO A MANO (sin chofer) ----
     La entrega se hizo pero en el sistema quedó abierta: el chofer no la marcó,
     o esa semana no hay nadie cargándola. El administrador la cierra desde acá,
     con la fecha REAL de la entrega, y queda asentado en el historial que se
     cargó a mano y quién lo hizo. Sirve igual para dar por no entregado. */
  function cerrarManualModal(p) {
    if (!p) return;
    const hoy = isoHoy();
    const f = efFechaEntrega(p) || hoy;
    const retiro = esRetiro(p);
    modal({
      title: 'Cerrar el pedido a mano — ' + esc(p.cliente), width: 480,
      bodyHTML: `
        <div class="note">Para pedidos que <b>ya se resolvieron</b> pero quedaron abiertos en el sistema (el chofer no los marcó, o se entregaron sin cargarlos). No hace falta chofer ni ruta.</div>
        <div class="form-grid">
          <div class="field col-2"><label>¿Qué pasó?</label>
            <div class="modsel" id="cm-est">
              <button type="button" data-est="entregado" class="on">✓ ${retiro ? 'Lo retiró el cliente' : 'Se entregó'}</button>
              <button type="button" data-est="no_entregado">✕ No se entregó</button>
            </div>
            <span class="help" id="cm-aviso" style="display:none">Sale de la pantalla y pasa a <b>No entregados</b>: no se reprograma. Si el cliente lo quiere más adelante, hace un pedido nuevo. Si lo recibe otro día, no lo cierres acá: cambiale la fecha.</span></div>
          <div class="field"><label>¿Qué día?</label><input type="date" id="cm-fec" value="${esc(f)}" max="${esc(hoy)}"/>
            <span class="help">La fecha real. Es la que cuenta en Métricas y en la ficha del cliente.</span></div>
          <div class="field"><label>${retiro ? '¿Quién lo retiró?' : '¿Quién recibió?'} / motivo</label>
            <input id="cm-det" placeholder="Opcional"/>
            <span class="help">Queda en el historial del pedido.</span></div>
        </div>`,
      footHTML: `<button class="btn btn-ghost" data-cancel>Cancelar</button><button class="btn btn-verde" data-ok>Guardar</button>`,
      onMount(node, close) {
        let est = 'entregado';
        node.querySelectorAll('#cm-est [data-est]').forEach((b) => b.onclick = () => {
          est = b.dataset.est;
          node.querySelectorAll('#cm-est [data-est]').forEach((x) => x.classList.toggle('on', x === b));
          node.querySelector('#cm-aviso').style.display = est === 'no_entregado' ? '' : 'none';
          node.querySelector('[data-ok]').className = 'btn ' + (est === 'entregado' ? 'btn-verde' : 'btn-rojo');
        });
        node.querySelector('[data-cancel]').onclick = close;
        node.querySelector('[data-ok]').onclick = () => {
          Store.cerrarPedidoManual(p.id, { estado: est, fecha: node.querySelector('#cm-fec').value || f, detalle: node.querySelector('#cm-det').value.trim() });
          toast(est === 'entregado' ? 'Pedido cerrado como entregado ✓' : 'Listo: pasó a No entregados', est === 'entregado' ? 'ok' : '');
          close(); GDO.App.render();
        };
      },
    });
  }
  GDO.Views.cerrarManualModal = cerrarManualModal;

  /* ---- Pasar un pedido de RETIRO a ENVÍO (y al revés) ----
     Pasa seguido: el cliente pidió para retirar y después no puede venir, o el
     pedido se hizo grande y conviene llevárselo. Al pasar a envío, el pedido
     entra al armado de rutas como cualquier otro (por eso pide dirección y la
     ubica en el mapa). Al pasar a retiro, se lo saca de la ruta en la que esté. */
  function modalidadModal(p, after) {
    if (!p) return;
    const aEnvio = esRetiro(p);
    const f = efFechaEntrega(p);
    modal({
      title: aEnvio ? 'Pasar a reparto' : 'Pasar a retiro en sucursal', width: 560,
      bodyHTML: aEnvio ? `
        <div class="note">El pedido de <b>${esc(p.cliente)}</b> está como <b>🏪 retiro en sucursal</b>.
          Al pasarlo a reparto queda como <b>${p.lista === 'minorista' ? '🏠 DOMICILIOS' : '🚚 REPARTO MAYORISTA'}</b> y entra en la lista de pedidos para armar la ruta.</div>
        <div class="form-grid">
          <div class="field col-2"><label>Dirección de entrega *</label>
            <input id="md-dir" autocomplete="off" value="${esc(p.direccion || '')}" placeholder="Calle 1234, Localidad"/></div>
          <div class="field col-2"><label>Timbre / Dto / piso <span class="muted">(opcional)</span></label><input id="md-tim" maxlength="60" value="${esc(p.timbre || '')}" placeholder="Ej: timbre 2, dto B"/></div>
          <div class="field"><label>Localidad</label><input id="md-loc" value="${esc(p.localidad || '')}"/></div>
          <div class="field"><label>Entre calles</label><input id="md-ec" value="${esc(p.entrecalles || '')}" placeholder="Calle A y Calle B"/></div>
          <div class="field"><label>Fecha de entrega</label><input id="md-fec" type="date" value="${esc(f)}"/></div>
          <div class="field"><label>Ventana horaria</label><input id="md-vent" value="${esc(p.ventana || '')}" placeholder="Ej: 8 a 11 hs"/></div>
          <div class="field col-2"><label>Ubicación (coordenadas o link de Google Maps)</label>
            <input id="md-coord" value="${p.lat != null ? esc(p.lat + ', ' + p.lng) : ''}" placeholder="Se completa sola con la dirección"/>
            <span class="help">Si no la encuentra, pegá acá el link o las coordenadas de Google Maps.</span></div>
        </div>` : `
        <div class="note">El pedido de <b>${esc(p.cliente)}</b> pasa a <b>🏪 retiro en sucursal</b>: sale del armado de rutas
          ${p.rutaId ? '<b>y se quita de la ruta en la que está</b>' : ''}. La dirección se conserva por si más adelante vuelve a ser un envío.</div>
        <div class="form-grid">
          <div class="field"><label>¿Qué día pasa a retirar?</label>
            <input id="md-fec" type="date" value="${esc(f)}"/>
            <span class="help">Acuña 1334, Villa Tesei · Lun a Sáb de 6:00 a 13:30. Podés dejarlo vacío si todavía no lo definió.</span></div>
          <div class="field"><label>Horario de retiro</label>
            <input id="md-vent" list="md-franjas" value="${esc(p.ventana || '')}" placeholder="Ej: 9:30 a 10:30 hs"/>
            <datalist id="md-franjas">${FRANJAS.map((x) => `<option value="${x}"></option>`).join('')}</datalist>
            <span class="help">Vacío = a coordinar.</span></div>
        </div>`,
      footHTML: `<button class="btn btn-ghost" data-cancel>Cancelar</button><button class="btn btn-primary" data-ok>${aEnvio ? '🚚 Pasar a reparto' : '🏪 Pasar a retiro'}</button>`,
      onMount(node, close) {
        node.querySelector('[data-cancel]').onclick = close;
        if (aEnvio && GDO.Geo && GDO.Geo.attachAutocomplete) {
          GDO.Geo.attachAutocomplete(node.querySelector('#md-dir'), (it) => {
            if (it.lat != null) node.querySelector('#md-coord').value = it.lat.toFixed(6) + ', ' + it.lng.toFixed(6);
            if (it.localidad) node.querySelector('#md-loc').value = it.localidad;
          }, { provincia: 'Buenos Aires', departamento: 'Hurlingham' });
        }
        node.querySelector('[data-ok]').onclick = async () => {
          const fec = node.querySelector('#md-fec').value;
          if (!aEnvio) {
            Store.setModalidad(p.id, 'retiro', { fechaEntrega: fec, diaEntrega: '',
              ventana: node.querySelector('#md-vent').value.trim() });
            toast('Pedido pasado a retiro en sucursal', 'ok');
            close(); (after || (() => GDO.App.render()))(); return;
          }
          const dir = node.querySelector('#md-dir').value.trim();
          if (!dir) { toast('Para enviarlo hace falta la dirección', 'err'); return; }
          let coord = null;
          const cv = node.querySelector('#md-coord').value.trim();
          if (cv && GDO.Geo && GDO.Geo.parseLatLng) coord = GDO.Geo.parseLatLng(cv);
          if (!coord && cv) {
            const cm = cv.split(',').map((x) => parseFloat(x.trim()));
            if (cm.length === 2 && !isNaN(cm[0]) && !isNaN(cm[1])) coord = { lat: cm[0], lng: cm[1] };
          }
          const btn = node.querySelector('[data-ok]');
          if (!coord && GDO.Geo) {
            const prev = btn.textContent;
            btn.disabled = true; btn.textContent = 'Ubicando…';
            const g = await GDO.Geo.geocode(dir, node.querySelector('#md-ec').value.trim(), node.querySelector('#md-loc').value.trim());
            btn.disabled = false; btn.textContent = prev;
            if (g) coord = { lat: g.lat, lng: g.lng };
            else toast('No se pudo ubicar la dirección: el pedido pasa igual, ubicalo con 📍', 'err');
          }
          Store.setModalidad(p.id, 'envio', {
            direccion: dir, timbre: node.querySelector('#md-tim').value.trim(),
            localidad: node.querySelector('#md-loc').value.trim(),
            entrecalles: node.querySelector('#md-ec').value.trim(),
            ventana: node.querySelector('#md-vent').value.trim(),
            fechaEntrega: fec, diaEntrega: '',
            lat: coord ? coord.lat : null, lng: coord ? coord.lng : null,
          });
          toast('Pedido pasado a ' + (p.lista === 'minorista' ? 'domicilios' : 'reparto mayorista') + ' ✓ ya podés incluirlo en una ruta', 'ok');
          close(); (after || (() => GDO.App.render()))();
        };
      },
    });
  }
  GDO.Views.modalidadModal = modalidadModal;

  /* ---- Ver comprobante de entrega (foto + firma) ---- */
  function podModal(p) {
    if (!p || !p.pod) { toast('Este pedido no tiene comprobante', 'err'); return; }
    // Solo imágenes guardadas por la app (data:image/...): nunca una dirección externa.
    const img = (s) => (typeof s === 'string' && /^data:image\/(?!svg)[a-z0-9.+-]+;base64,[A-Za-z0-9+/=]+$/i.test(s)) ? s : '';
    const pod = Object.assign({}, p.pod, { foto: img(p.pod.foto), firma: img(p.pod.firma) });
    const fecha = pod.ts ? new Date(pod.ts).toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'short' }) : '';
    modal({
      title: 'Comprobante — ' + esc(p.cliente), width: 480,
      bodyHTML: `
        ${fecha ? `<div class="note">Entregado el <b>${esc(fecha)}</b>${pod.receptor ? ' · recibió <b>' + esc(pod.receptor) + '</b>' : ''}.</div>` : ''}
        ${pod.foto ? `<div class="field"><label>Foto</label><img src="${pod.foto}" style="max-width:100%;border-radius:10px;border:1px solid #e3e3e3"/></div>` : ''}
        ${pod.firma ? `<div class="field"><label>Firma</label><img src="${pod.firma}" style="max-width:100%;border-radius:10px;border:1px solid #e3e3e3;background:#fff"/></div>` : ''}
        ${!pod.foto && !pod.firma ? '<div class="empty">Sin foto ni firma. Solo se registró la confirmación de entrega.</div>' : ''}`,
      footHTML: `<button class="btn btn-primary" data-cancel>Cerrar</button>`,
      onMount(node, close) { node.querySelector('[data-cancel]').onclick = close; },
    });
  }
  GDO.Views.podModal = podModal;

  /* ---- Avisar al cliente por WhatsApp ---- */
  // Abre wa.me con un mensaje armado. El operador elige el momento (salió,
  // está cerca, entregado, reprogramar) y revisa/edita el texto antes de enviar.
  function wppModal(p) {
    if (!p) return;
    if (!GDO.Wpp.tieneTel(p.telefono)) { toast('Este pedido no tiene teléfono cargado', 'err'); return; }
    const link = GDO.Wpp.seguimientoUrl(p.id);
    const plantillas = {
      salio: GDO.Wpp.msg('salio', p, { link }),
      cerca: GDO.Wpp.msg('cerca', p, { link }),
      entregado: GDO.Wpp.msg('entregado', p),
      reprogramar: GDO.Wpp.msg('reprogramar', p),
    };
    modal({
      title: 'Avisar a ' + esc(p.cliente) + ' por WhatsApp', width: 520,
      bodyHTML: `
        <div class="field"><label>Tipo de aviso</label>
          <select id="w-tipo">
            <option value="salio">🚚 Tu pedido salió</option>
            <option value="cerca">📍 Está por llegar</option>
            <option value="entregado">✅ Pedido entregado</option>
            <option value="reprogramar">🔁 Reprogramar entrega</option>
          </select></div>
        <div class="field"><label>Mensaje (podés editarlo)</label>
          <textarea id="w-msg" rows="6">${esc(plantillas.salio)}</textarea></div>
        <div class="note">Se abre WhatsApp con el mensaje listo. Vos tocás <b>Enviar</b> en WhatsApp.</div>`,
      footHTML: `<button class="btn btn-ghost" data-cancel>Cancelar</button><a class="btn btn-verde" data-send target="_blank">💬 Abrir WhatsApp</a>`,
      onMount(node, close) {
        const sel = node.querySelector('#w-tipo');
        const ta = node.querySelector('#w-msg');
        const send = node.querySelector('[data-send]');
        const refresh = () => { send.href = GDO.Wpp.link(p.telefono, ta.value); };
        sel.onchange = () => { ta.value = plantillas[sel.value]; refresh(); };
        ta.oninput = refresh;
        refresh();
        node.querySelector('[data-cancel]').onclick = close;
        // NOTA: el "En camino" del seguimiento lo enciende SOLO el chofer con su botón
        // "Avisar al cliente (está por llegar)" — es el único momento en tiempo real en
        // que sabemos que va hacia ese cliente. Desde el admin NO se marca en camino.
        send.onclick = () => { toast('WhatsApp abierto con el mensaje', 'ok'); setTimeout(close, 300); };
      },
    });
  }
  GDO.Views.wppModal = wppModal;


  Object.assign(GDO._adm, { retiradoModal, cerrarManualModal, modalidadModal, asignacionModal, podModal, wppModal });
})();
