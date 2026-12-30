/* ====== Vistas: Administración / Vendedor ====== */
window.GDO = window.GDO || {}; GDO.Views = GDO.Views || {};
(function () {
  const { Store } = GDO;
  const { esc, h, toast, modal, confirmDlg, fmtFecha, proximoDiaFecha, diaSemanaDe, ESTADO_CHIP, ROL_CHIP,
          estadoChip, esRetiro, modalidadChip, vendedorDe, vendedorChip, linkVendedor } = GDO.UI;
  // Exponemos el detalle del pedido para poder abrirlo desde otras vistas (rutas) al tocar el pedido.
  GDO.pedidoModal = function (id, after, prefill) { return pedidoModal(id, after, prefill); };
  const go = (hash) => { location.hash = hash; };
  // Lo que ahora vive en otros archivos (admin-*.js, que se cargan después): se busca recién al usarlo.
  const pedidoModal = (...a) => GDO._adm.pedidoModal(...a);
  const ocrPedidoModal = (...a) => GDO._adm.ocrPedidoModal(...a);
  const importModal = (...a) => GDO._adm.importModal(...a);
  const retiradoModal = (...a) => GDO._adm.retiradoModal(...a);
  const cerrarManualModal = (...a) => GDO._adm.cerrarManualModal(...a);
  const modalidadModal = (...a) => GDO._adm.modalidadModal(...a);
  const asignacionModal = (...a) => GDO._adm.asignacionModal(...a);
  const podModal = (...a) => GDO._adm.podModal(...a);
  const wppModal = (...a) => GDO._adm.wppModal(...a);
  // Fecha de HOY en formato ISO, con la hora LOCAL (no UTC): con toISOString(),
  // después de las 21 hs de Argentina el "hoy" saltaba al día siguiente.
  function isoHoy(d) {
    const x = d ? new Date(d) : new Date();
    return x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0');
  }
  GDO.isoHoy = isoHoy;

  /* Franjas horarias de retiro: una hora, de 6:30 a 13:30 (la última, 12:30 a
     13:30). Son las mismas que elige el cliente en la tienda; acá sirven para
     que el mostrador pueda cargarlas o corregirlas sin escribirlas a mano. */
  const FRANJAS = (() => {
    const hhmm = (m) => Math.floor(m / 60) + ':' + String(m % 60).padStart(2, '0');
    const out = [];
    for (let m = 6 * 60 + 30; m + 60 <= 13 * 60 + 30; m += 60) out.push(hhmm(m) + ' a ' + hhmm(m + 60) + ' hs');
    return out;
  })();
  GDO.FRANJAS_RETIRO = FRANJAS;

  /* ---------------- Tablero ---------------- */
  GDO.Views.dashboard = function (c) {
    const peds = Store.pedidos();
    const cont = (e) => peds.filter((p) => p.estado === e).length;
    const rutasAct = Store.rutas().filter((r) => ['asignada', 'aceptada', 'en_curso'].includes(r.estado));
    // Aviso del CRM: cuántos clientes hay para contactar hoy. Es lo primero que
    // conviene ver al abrir la app, porque es lo único que se pierde si nadie mira.
    // El aviso cuenta SOLO lo urgente (clientes que ya compraban y algo cambió, y
    // los que recibieron su PRIMER pedido hace 2 días: se les pregunta cómo les fue).
    // Si sumáramos todas las primeras compras sin repetir, el número sería enorme
    // todos los días y dejaría de significar nada.
    let sugs = [];
    try { sugs = (GDO.CRM && Store.puedeCRM()) ? GDO.CRM.agendaPartida().hoy : []; } catch (e) { sugs = []; }
    // RETIROS EN SUCURSAL: no van a ninguna ruta, así que si no tuvieran su propio
    // lugar en el tablero no se verían hasta que alguien entre a Pedidos. Van
    // ordenados por el día que el cliente dijo que pasa (lo de hoy, primero).
    const retiros = peds.filter((p) => esRetiro(p) && GDO.UI.activo(p))
      .sort((a, b) => {
        const fa = efFechaEntrega(a), fb = efFechaEntrega(b);
        if (fa && fb) return fa < fb ? -1 : (fa > fb ? 1 : 0);
        return fa ? -1 : (fb ? 1 : 0);
      });
    const retirosHoy = retiros.filter((p) => efFechaEntrega(p) === isoHoy()).length;
    // Los que ya tenían que haber pasado y no pasaron van en su propio cuadro,
    // arriba y en rojo: hay que escribirles, no prepararles nada.
    const noRet = retiros.filter(noRetirado);
    const esperando = retiros.filter((p) => !noRetirado(p));
    c.innerHTML = `
      ${sugs.length ? `<div class="crm-aviso" id="d-crm">
        <span class="ic">📞</span>
        <div class="tx"><b>${sugs.length} cliente${sugs.length === 1 ? '' : 's'} para contactar hoy</b>
          <span>${esc(sugs.slice(0, 3).map((s) => s.ficha.nombre).join(', '))}${sugs.length > 3 ? ' y ' + (sugs.length - 3) + ' más' : ''}</span></div>
        <button class="btn btn-primary btn-sm">Ver</button>
      </div>` : ''}
      <div class="cards" style="margin-bottom:22px">
        <div class="card kpi naranja"><span class="ic">📦</span><span class="num">${peds.length}</span><span class="lbl">Pedidos totales</span></div>
        <div class="card kpi negro"><span class="ic">🕓</span><span class="num">${cont('pendiente')}</span><span class="lbl">Pendientes de asignar</span></div>
        <div class="card kpi amarillo" id="d-kpi-rutas" style="cursor:pointer" title="Ver cómo vienen las rutas"><span class="ic">🚚</span><span class="num">${rutasAct.length}</span><span class="lbl">Rutas activas</span></div>
        <div class="card kpi negro" id="d-kpi-ret" style="cursor:pointer" title="Ver los retiros en sucursal"><span class="ic">🏪</span><span class="num">${retiros.length}</span><span class="lbl">Retiros en sucursal${retirosHoy ? ' · ' + retirosHoy + ' hoy' : ''}${noRet.length ? ' · <b style="color:#E53935">' + noRet.length + ' sin retirar</b>' : ''}</span></div>
        <div class="card kpi rojo" id="d-kpi-noent" style="cursor:pointer" title="Ver los no entregados"><span class="ic">⚠️</span><span class="num">${cont('no_entregado')}</span><span class="lbl">No entregados</span></div>
      </div>
      ${noRet.length ? `<div class="panel" id="d-noret" style="border-color:#E53935">
        <div class="panel-h"><h3>⚠️ No pasaron a retirar</h3><span class="chip chip-no">${noRet.length} pedido${noRet.length === 1 ? '' : 's'}</span></div>
        <div class="panel-b flush"><div id="d-tabla-noret"></div></div>
      </div>` : ''}
      ${esperando.length ? `<div class="panel" id="d-retiros">
        <div class="panel-h"><h3>🏪 Retiro en sucursal</h3><span class="chip chip-retiro">${esperando.length} pedido${esperando.length === 1 ? '' : 's'} esperando</span></div>
        <div class="panel-b flush"><div id="d-tabla-ret"></div></div>
      </div>` : ''}
      <div class="panel">
        <div class="panel-h"><h3>Pedidos recientes</h3><button class="btn btn-primary btn-sm" id="d-new">+ Nuevo pedido</button></div>
        <div class="panel-b flush"><div id="d-tabla"></div></div>
      </div>`;
    // Solo pedidos ACTIVOS (los cerrados no ensucian el tablero; quedan guardados y se ven en Pedidos → "Entregados" / "No entregados").
    renderPedidosTabla(c.querySelector('#d-tabla'), peds.filter(GDO.UI.activo).slice(-6).reverse());
    // Los retiros van APARTE, con la fecha en la que el cliente dijo que pasa: es
    // lo que hay que tener preparado en el mostrador, no algo para rutear.
    const boxRet = c.querySelector('#d-tabla-ret');
    if (boxRet) renderRetirosTabla(boxRet, esperando.slice(0, 10));
    const boxNoRet = c.querySelector('#d-tabla-noret');
    if (boxNoRet) renderRetirosTabla(boxNoRet, noRet);
    const kpiRet = c.querySelector('#d-kpi-ret');
    if (kpiRet) kpiRet.onclick = () => {
      const t = c.querySelector('#d-noret') || c.querySelector('#d-retiros');
      if (t) t.scrollIntoView({ behavior: 'smooth', block: 'start' });
      else { go('#/pedidos'); GDO.App.render(); }
    };
    c.querySelector('#d-kpi-noent').onclick = () => { GDO._pedidosEstado = 'no_entregado'; go('#/pedidos'); };
    c.querySelector('#d-kpi-rutas').onclick = () => go('#/rutas');
    c.querySelector('#d-new').onclick = () => pedidoModal(null, () => GDO.App.render());
    const crmBox = c.querySelector('#d-crm');
    if (crmBox) crmBox.onclick = () => { go('#/clientes'); GDO.App.render(); };
  };

  /* ---- Exportar pedidos como mensajes de WhatsApp (por día de entrega) ----
     Sirve para recuperar/reenviar pedidos que no llegaron por WhatsApp. */
  function pedidoWspTexto(p) {
    const m = (n) => '$' + Number(n || 0).toLocaleString('es-AR');
    const f = efFechaEntrega(p);
    const L = [];
    const ret = esRetiro(p);
    L.push(ret ? '🏪 *PEDIDO PARA RETIRAR*' : '🛒 *NUEVO PEDIDO MINORISTA*');
    L.push('*Granja del Oeste*');
    L.push('━━━━━━━━━━━━━━');
    L.push('👤 *DATOS DEL CLIENTE*');
    L.push('• *Nombre:* ' + (p.cliente || ''));
    if (p.telefono) L.push('• *Teléfono:* ' + p.telefono);
    L.push('• *Modalidad:* ' + (ret ? 'Retiro en sucursal' : 'Envío a domicilio'));
    if (ret) {
      L.push('• *Retiro en:* Acuña 1334, Villa Tesei');
      if (f) L.push('• *Día de retiro:* ' + diaSemanaDe(f) + ' ' + fmtFecha(f));
      L.push('• *Horario:* ' + (p.ventana || 'A coordinar'));
    } else {
      if (p.zona) L.push('• *Zona:* ' + p.zona);
      if (f) L.push('• *Día de entrega:* ' + diaSemanaDe(f) + ' ' + fmtFecha(f));
      L.push('• *Dirección:* ' + (p.direccion || ''));
      if (GDO.timbreTxt(p)) L.push('• *Timbre / Dto:* ' + p.timbre);
      if (p.localidad) L.push('• *Localidad:* ' + p.localidad);
      if (p.entrecalles) L.push('• *Entre calles:* ' + p.entrecalles);
    }
    if (p.formaPago) L.push('• *Forma de pago:* ' + p.formaPago);
    L.push('━━━━━━━━━━━━━━');
    L.push('📦 *DETALLE DEL PEDIDO*');
    let sub = 0;
    (p.items || []).forEach((it, i) => {
      const cant = (it.cantidad != null) ? it.cantidad : (it.cant || 0);
      const pr = it.precio || 0, u = it.unidad || it.u || 'un';
      // montoItem: los renglones por pieza viejos traían el precio del kilo.
      const st = GDO.Lista ? GDO.Lista.montoItem(it) : cant * pr; sub += st;
      L.push('*' + (i + 1) + ') ' + (GDO.Lista ? GDO.Lista.nombreItem(it) : (it.producto || it.nombre || '')) + '*');
      L.push('    ' + cant + ' ' + u + (pr ? (' × ' + m(cant ? st / cant : pr) + ' = *' + m(st) + '*') : ''));
    });
    L.push('━━━━━━━━━━━━━━');
    if (p.descuento && p.descuento.codigo && p.descuento.monto) {
      L.push('• *Subtotal:* ' + m(p.descuento.subtotal || sub));
      L.push('• 🎟️ *Descuento ' + p.descuento.codigo + ' (' + p.descuento.pct + '%):* −' + m(p.descuento.monto));
    }
    L.push('💰 *TOTAL: ' + m(p.totalEstimado || sub) + '*');
    return L.join('\n');
  }
  function wspDelDiaModal() {
    const peds = Store.pedidos().filter(GDO.UI.activo);
    if (!peds.length) { toast('No hay pedidos pendientes.', 'error'); return; }
    const grupos = {};
    peds.forEach((p) => { const f = efFechaEntrega(p) || 'sin'; (grupos[f] = grupos[f] || []).push(p); });
    const fechas = Object.keys(grupos).filter((k) => k !== 'sin').sort();
    if (grupos['sin']) fechas.push('sin');
    const chip = (f) => `<button type="button" class="btn btn-sm btn-ghost" data-f="${esc(f)}">${f === 'sin' ? 'Sin fecha' : (esc(diaSemanaDe(f)) + ' ' + fmtFecha(f))} (${grupos[f].length})</button>`;
    modal({
      title: '📋 Pedidos en formato WhatsApp', width: 580,
      bodyHTML:
        `<div class="small muted" style="margin:0 0 8px">Elegí el día y copiá los pedidos para pegarlos en WhatsApp.</div>` +
        `<div id="wsp-dias" style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:10px">${fechas.map(chip).join('')}</div>` +
        `<textarea id="wsp-txt" readonly style="width:100%;height:300px;font-family:monospace;font-size:12px;line-height:1.4;padding:10px;border:1px solid #cfd4da;border-radius:9px"></textarea>`,
      footHTML: `<button class="btn btn-ghost" data-no>Cerrar</button><button class="btn" id="wsp-copy">📋 Copiar</button>`,
      onMount(node, close) {
        const ta = node.querySelector('#wsp-txt');
        const pintar = (f) => {
          ta.value = grupos[f].map(pedidoWspTexto).join('\n\n──────────────────────\n\n');
          node.querySelectorAll('[data-f]').forEach((b) => b.classList.toggle('btn-ghost', b.dataset.f !== f));
        };
        node.querySelectorAll('[data-f]').forEach((b) => b.onclick = () => pintar(b.dataset.f));
        if (fechas.length) pintar(fechas[0]);
        node.querySelector('[data-no]').onclick = close;
        node.querySelector('#wsp-copy').onclick = () => {
          ta.focus(); ta.select();
          const ok = () => toast('Copiado ✓ — pegalo en WhatsApp');
          try {
            if (navigator.clipboard && navigator.clipboard.writeText) {
              navigator.clipboard.writeText(ta.value).then(ok, () => { try { document.execCommand('copy'); ok(); } catch (e) { toast('Seleccioná y copiá a mano.', 'error'); } });
            } else { document.execCommand('copy'); ok(); }
          } catch (e) { toast('Seleccioná y copiá a mano.', 'error'); }
        };
      },
    });
  }

  /* ---------------- Vendedores ----------------
     Cada vendedor tiene su LINK de pedidos mayoristas (la tienda con ?v=<id>).
     Los pedidos que entran por ahí traen `vendedorId`: se ven con su chip en
     Pedidos y se pueden separar por vendedor acá y en el armado de rutas. */
  // Vendedores para los filtros: los usuarios con rol vendedor + cualquiera que
  // figure en un pedido (por si el usuario se borró o se le sacó el rol).
  function vendedoresConocidos() {
    const m = new Map();
    Store.users().filter((u) => u.roles && u.roles.includes('vendedor')).forEach((u) => m.set(u.id, u.nombre));
    Store.pedidos().forEach((p) => { const v = vendedorDe(p); if (v && !m.has(v.id)) m.set(v.id, v.nombre); });
    return [...m].map(([id, nombre]) => ({ id, nombre })).sort((a, b) => a.nombre.localeCompare(b.nombre));
  }
  function opcionesVendedor() {
    return `<option value="">Todos los vendedores</option>`
      + vendedoresConocidos().map((v) => `<option value="${esc(v.id)}">🏷️ ${esc(v.nombre)}</option>`).join('')
      + `<option value="_sin">Sin vendedor (tienda / mostrador)</option>`;
  }
  function linkVendedorHTML(u) {
    if (!u) return '';
    const url = linkVendedor(u);
    return `<div class="note" style="display:flex;flex-wrap:wrap;gap:8px;align-items:center">
      <div style="flex:1 1 260px">🔗 <b>Tu link de pedidos mayoristas</b> — mandáselo a tus clientes. Lo que pidan por acá entra con envío y a tu nombre.
        <div class="small" style="word-break:break-all;margin-top:4px"><code>${esc(url)}</code></div></div>
      <button class="btn btn-ghost btn-sm" data-vlink-copy="${esc(url)}">📋 Copiar</button>
      <a class="btn btn-ghost btn-sm" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent('Hacé tu pedido mayorista de Granja del Oeste acá: ' + url)}">💬 Compartir</a>
    </div>`;
  }
  function copiarTexto(txt) {
    const ok = () => toast('Link copiado ✓', 'ok');
    const aMano = () => {
      try {
        const ta = document.createElement('textarea'); ta.value = txt; document.body.appendChild(ta);
        ta.select(); document.execCommand('copy'); ta.remove(); ok();
      } catch (e) { toast('No se pudo copiar: ' + txt, 'error'); }
    };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(txt).then(ok, aMano);
    else aMano();
  }
  function montarLinkVendedor(c) {
    c.querySelectorAll('[data-vlink-copy]').forEach((b) => b.onclick = () => copiarTexto(b.dataset.vlinkCopy));
  }

  /* ---------------- Cerrar envíos a domicilio (21-dic-2026) ----------------
     El admin marca días en los que ya no se toman pedidos CON ENVÍO: en la tienda
     (lista minorista y suprema) ese día sale en rojo "Envíos completos: solo venta en
     sucursal mediante el retiro", y el bot no carga envíos para ese día (ofrece el
     retiro). Los pedidos que ya estaban tomados para ese día NO se tocan.
     Doc club_config/envios { dias: { 'AAAA-MM-DD': 'envíos completos' } }: lo lee
     cualquiera logueado (la tienda entra como anónimo) y lo escribe solo un admin
     (regla de club_config, ya publicada). La tienda lo lee en reglas.js
     (cargarCerrados) y el bot en src/tienda.js (actualizarPanel, cada 2 min).
     Los días que todavía están escritos a mano en gdo-tienda/reglas.js (SIN_ENVIO)
     siguen valiendo y no se ven acá. */
  function cerrarEnviosModal() {
    const fdb = (GDO.FB && GDO.FB.db) || (window.firebase && firebase.firestore && firebase.firestore());
    const ref = fdb ? fdb.collection('club_config').doc('envios') : null;
    const hoy = isoHoy();
    let dias = {};
    const lindo = (iso) => diaSemanaDe(iso) + ' ' + Number(iso.slice(8)) + '/' + Number(iso.slice(5, 7));
    const m = modal({
      title: '🚚 Cerrar envíos a domicilio', width: 480,
      bodyHTML: `
        <p style="margin:0 0 10px;font-size:14px">Elegí los días en los que ya <b>no se toman pedidos con envío</b>. En la tienda ese día va a figurar como <b style="color:#b42318">“Envíos completos: solo venta en sucursal mediante el retiro”</b> y el bot no va a cargar envíos para ese día. Los pedidos que ya están tomados quedan como están.</p>
        <div style="display:flex;gap:8px;align-items:center;margin-bottom:12px">
          <input type="date" id="ce-dia" min="${hoy}" style="flex:1"/>
          <button class="btn btn-rojo" id="ce-add">Cerrar ese día</button>
        </div>
        <div id="ce-lista" style="font-size:14px">Cargando…</div>`,
      footHTML: '<button class="btn btn-ghost" data-close>Listo</button>',
      onMount(n, close) { n.querySelector('[data-close]').onclick = close; },
    });
    const box = m.node.querySelector('#ce-lista');
    const pintar = () => {
      const ks = Object.keys(dias).filter((k) => k >= hoy).sort();
      box.innerHTML = ks.length
        ? '<b>Días cerrados para envíos:</b>' + ks.map((k) => `<div style="display:flex;align-items:center;gap:8px;padding:6px 0;border-bottom:1px solid var(--gris-bd)"><span style="flex:1">🚫 ${esc(lindo(k))}</span><button class="btn btn-ghost btn-sm" data-abrir="${esc(k)}">Volver a abrir</button></div>`).join('')
        : '<span style="color:var(--gris)">No hay días cerrados desde acá.</span>';
      box.querySelectorAll('[data-abrir]').forEach((b) => { b.onclick = () => guardar(b.dataset.abrir, false); });
    };
    const guardar = (iso, cerrar) => {
      if (!ref) { toast('Sin conexión con la base: no se pudo guardar.', 'error'); return; }
      const nuevo = {};
      Object.keys(dias).forEach((k) => { if (k >= hoy) nuevo[k] = dias[k]; }); // los días que ya pasaron se limpian solos
      if (cerrar) nuevo[iso] = 'envíos completos'; else delete nuevo[iso];
      ref.set({ dias: nuevo, ts: firebase.firestore.FieldValue.serverTimestamp() })
        .then(() => { dias = nuevo; pintar(); toast(cerrar ? '✓ ' + lindo(iso) + ': envíos cerrados.' : '✓ ' + lindo(iso) + ': envíos abiertos otra vez.', 'ok'); })
        .catch(() => toast('No se pudo guardar (¿entraste como administrador?).', 'error'));
    };
    m.node.querySelector('#ce-add').onclick = () => {
      const iso = m.node.querySelector('#ce-dia').value;
      if (!iso) { toast('Elegí el día.', 'error'); return; }
      if (iso < hoy) { toast('Ese día ya pasó.', 'error'); return; }
      if (dias[iso]) { toast('Ese día ya está cerrado.'); return; }
      confirmDlg('¿Cerrar los envíos a domicilio del ' + lindo(iso) + '? Desde ahora en la tienda va a figurar como “Envíos completos: solo venta en sucursal mediante el retiro”.', () => guardar(iso, true), 'Cerrar envíos');
    };
    if (!ref) { box.textContent = 'Sin conexión con la base.'; return; }
    ref.get().then((s) => { dias = (s.exists && s.data().dias) || {}; pintar(); })
      .catch(() => { box.textContent = 'No se pudieron leer los días cerrados.'; });
  }

  /* ---------------- Pedidos ---------------- */
  GDO.Views.pedidos = function (c) {
    const soyVend = Store.rolActivo() === 'vendedor';
    // Conjunto de ids tildados para acciones masivas (vive mientras dure la vista).
    const sel = new Set();
    c.innerHTML = `
      <div class="section-title"><h2>${soyVend ? 'Carga de pedidos' : 'Pedidos'}</h2></div>
      <div class="toolbar">
        <input type="search" id="p-q" placeholder="Buscar cliente, dirección o localidad…"/>
        <select id="p-est">
          <option value="activos">Activos (por resolver)</option>
          <option value="">Todos los estados</option>
          <option value="pendiente">Pendiente</option><option value="asignado">Asignado</option>
          <option value="en_ruta">En ruta</option><option value="entregado">Entregados</option>
          <option value="no_entregado">No entregados</option><option value="salteado">Salteado</option>
        </select>
        <select id="p-mod" title="Envío a domicilio o retiro en sucursal">
          <option value="">Reparto y retiros</option>
          <option value="envio">🚚 Todo el reparto</option>
          <option value="rep_min">🏠 Solo domicilios</option>
          <option value="rep_may">🚚 Solo reparto mayorista</option>
          <option value="retiro">🏪 Solo retiros en sucursal</option>
          <option value="noret">⚠️ No pasaron a retirar</option>
        </select>
        ${soyVend ? '' : `<select id="p-vend" title="Pedidos de cada vendedor">${opcionesVendedor()}</select>`}
        <button class="btn btn-ghost btn-sm" id="p-hoy" title="Pedidos para entregar o retirar hoy">Hoy</button>
        <button class="btn btn-ghost btn-sm" id="p-man" title="Pedidos para entregar o retirar mañana">Mañana</button>
        <div class="p-fechas" title="Buscar por día de entrega o de retiro">
          <span class="ic">📅</span>
          <input type="date" id="p-d" title="Desde"/>
          <span class="fl">→</span>
          <input type="date" id="p-h" title="Hasta"/>
          <button class="btn btn-ghost btn-sm" id="p-fclear" title="Ver todas las fechas" style="display:none">✕</button>
        </div>
        <div class="spacer"></div>
        <!-- La tienda EN VIVO es lista.granjadeloeste.com (repo gdo-tienda). La
             carpeta tienda/ de este repo es una copia vieja de julio que quedó
             congelada: abrirla mostraba precios y un formulario desactualizados. -->
        <a class="btn btn-ghost" href="https://lista.granjadeloeste.com" target="_blank" rel="noopener">🛒 Tienda online ↗</a>
        ${soyVend ? '' : '<button class="btn btn-ghost" id="p-cerrar-envios" title="Cerrar la recepción de pedidos con entrega a domicilio para un día">🚫 Cerrar envíos</button>'}
        <button class="btn btn-ghost" id="p-wsp">📋 WhatsApp del día</button>
        <button class="btn btn-ghost" id="p-ocr">📷 Desde imagen</button>
        <button class="btn btn-ghost" id="p-import">📥 Importar</button>
        <button class="btn btn-primary" id="p-new">+ Nuevo pedido</button>
      </div>
      ${soyVend ? linkVendedorHTML(Store.current()) : ''}
      <div class="note">Los pedidos hechos por los clientes en la <b>tienda online</b> entran acá automáticamente como “pendientes”. Solo resta ubicarlos en el mapa y asignarles chofer. El panel muestra los <b>pedidos activos</b>; los <b>entregados</b> (con su comprobante) y los <b>no entregados</b> que confirmaste quedan guardados: los ves eligiendo “Entregados”, “No entregados” o “Todos”.<br>Los de <b>🏪 retiro en sucursal</b> no entran al armado de rutas: se cierran acá con <b>✓</b> cuando el cliente los pasa a buscar, o se pasan a envío con <b>🚚</b> si hace falta llevárselos.</div>
      <div id="p-bulk" class="toolbar" style="display:none;align-items:center;background:var(--gris-cl);border:1px solid var(--gris-bd);border-radius:10px;padding:8px 12px;margin-bottom:10px">
        <b id="p-bulk-n">0 seleccionados</b>
        <div class="spacer"></div>
        ${soyVend ? "" : `<button class="btn btn-verde btn-sm" id="p-bulk-ok" title="Ya se entregaron: cerrarlos a mano, sin chofer">✓ Marcar entregados</button>`}
        <button class="btn btn-ghost btn-sm" id="p-bulk-clear">Quitar selección</button>
        <button class="btn btn-rojo btn-sm" id="p-bulk-del">🗑 Eliminar seleccionados</button>
      </div>
      <div class="panel"><div class="panel-b flush"><div id="p-tabla"></div></div></div>`;
    const bulk = c.querySelector('#p-bulk');
    const refreshBulk = () => {
      const n = sel.size;
      bulk.style.display = n ? 'flex' : 'none';
      if (n) c.querySelector('#p-bulk-n').textContent = n + (n === 1 ? ' pedido seleccionado' : ' pedidos seleccionados');
    };
    const draw = () => {
      const q = c.querySelector('#p-q').value.toLowerCase();
      const est = c.querySelector('#p-est').value;
      let list = Store.pedidos().slice();
      // Orden por fecha de entrega: la más cercana arriba, la más lejana abajo; los que
      // no tienen fecha quedan al fondo; a igualdad de fecha, el más nuevo primero.
      list.sort((a, b) => {
        const fa = efFechaEntrega(a), fb = efFechaEntrega(b);
        if (fa && fb) { if (fa !== fb) return fa < fb ? -1 : 1; }
        else if (fa) return -1;
        else if (fb) return 1;
        return (b.ts || 0) - (a.ts || 0);
      });
      // El vendedor ve lo que cargó él y lo que entró por SU link de la tienda.
      if (soyVend) { const yo = Store.current().id; list = list.filter((p) => p.creadoPor === yo || p.vendedorId === yo); }
      const vend = c.querySelector('#p-vend') ? c.querySelector('#p-vend').value : '';
      if (vend) list = list.filter((p) => GDO.UI.deVendedor(p, vend));
      if (q) list = list.filter((p) => (p.cliente + ' ' + p.direccion + ' ' + (p.localidad || '') + ' ' + (p.razonSocial || '') + ' ' + (p.cuit || '')).toLowerCase().includes(q));
      if (est === 'activos') list = list.filter(GDO.UI.activo);
      else if (est) list = list.filter((p) => p.estado === est);
      const mod = c.querySelector('#p-mod').value;
      if (mod === 'retiro') list = list.filter((p) => esRetiro(p));
      else if (mod === 'noret') list = list.filter(noRetirado);
      else if (mod === 'envio') list = list.filter((p) => !esRetiro(p));
      else if (mod) list = list.filter((p) => GDO.UI.tipoDe(p) === mod);
      /* Búsqueda por fecha: el día de entrega (o de retiro) del pedido. Sirve
         para contestar "¿qué entregamos el jueves pasado?" — se combina con el
         estado, así que con "Entregado" + un día quedan las entregas de ese día.
         Con una sola fecha cargada el rango queda abierto de ese lado. Un pedido
         SIN fecha no puede entrar en ninguna búsqueda por fecha. */
      const fD = c.querySelector('#p-d').value, fH = c.querySelector('#p-h').value;
      if (fD || fH) {
        list = list.filter((p) => {
          const f = efFechaEntrega(p);
          return f && (!fD || f >= fD) && (!fH || f <= fH);
        });
      }
      c.querySelector('#p-fclear').style.display = (fD || fH) ? '' : 'none';
      // Hoy / Mañana quedan marcados cuando el filtro es justo ese día.
      [['#p-hoy', 0], ['#p-man', 1]].forEach((x) => { const on = fD && fD === fH && fD === isoMas(x[1]); const b = c.querySelector(x[0]); b.classList.toggle('btn-ghost', !on); b.classList.toggle('btn-dark', !!on); });
      // Mantenemos tildado solo lo que se sigue viendo (al cambiar filtro/busqueda).
      const visibles = new Set(list.map((p) => p.id));
      [...sel].forEach((id) => { if (!visibles.has(id)) sel.delete(id); });
      renderPedidosTabla(c.querySelector('#p-tabla'), list, { sel, onSel: refreshBulk });
      refreshBulk();
    };
    // Se llega desde el cuadro "No entregados" del tablero: abre ya en esa categoría.
    if (GDO._pedidosEstado) { c.querySelector('#p-est').value = GDO._pedidosEstado; GDO._pedidosEstado = null; }
    c.querySelector('#p-q').oninput = draw;
    c.querySelector('#p-est').onchange = () => { sel.clear(); draw(); };
    c.querySelector('#p-mod').onchange = () => { sel.clear(); draw(); };
    if (c.querySelector('#p-vend')) c.querySelector('#p-vend').onchange = () => { sel.clear(); draw(); };
    montarLinkVendedor(c);
    // Calendario: al tocar el campo se abre el almanaque, y el filtro se aplica
    // solo. Si el "hasta" queda antes del "desde", se acomodan solos.
    const pD = c.querySelector('#p-d'), pH = c.querySelector('#p-h');
    function isoMas(n) { const d = new Date(); d.setDate(d.getDate() + n); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
    // Hoy / Mañana, igual que en Producción: un toque y queda solo ese día. Otro toque lo saca.
    [['#p-hoy', 0], ['#p-man', 1]].forEach((x) => { c.querySelector(x[0]).onclick = () => {
      const f = isoMas(x[1]);
      if (pD.value === f && pH.value === f) { pD.value = ''; pH.value = ''; } else { pD.value = f; pH.value = f; }
      sel.clear(); draw();
    }; });
    [pD, pH].forEach((el) => { el.onfocus = el.onclick = () => { try { el.showPicker && el.showPicker(); } catch (e) {} }; });
    pD.onchange = () => { if (pH.value && pH.value < pD.value) pH.value = pD.value; sel.clear(); draw(); };
    pH.onchange = () => { if (pD.value && pH.value < pD.value) pD.value = pH.value; sel.clear(); draw(); };
    c.querySelector('#p-fclear').onclick = () => { pD.value = ''; pH.value = ''; sel.clear(); draw(); };
    c.querySelector('#p-new').onclick = () => pedidoModal(null, draw);
    c.querySelector('#p-ocr').onclick = () => ocrPedidoModal(draw);
    c.querySelector('#p-import').onclick = () => importModal(draw);
    c.querySelector('#p-wsp').onclick = () => wspDelDiaModal();
    const pCe = c.querySelector('#p-cerrar-envios'); if (pCe) pCe.onclick = () => cerrarEnviosModal();
    c.querySelector('#p-bulk-clear').onclick = () => { sel.clear(); draw(); };
    /* Cierre EN LOTE: la entrega se hizo y quedó abierta en el sistema (una semana
       sin nadie cargándola, por ejemplo). Cada pedido se cierra con SU fecha de
       entrega pactada; el que no tenga, con la de hoy. */
    if (c.querySelector('#p-bulk-ok')) c.querySelector('#p-bulk-ok').onclick = () => {
      const ids = [...sel].filter((id) => { const p = Store.pedido(id); return p && p.estado !== 'entregado'; });
      if (!ids.length) { toast('No hay pedidos abiertos entre los seleccionados', 'err'); return; }
      confirmDlg('Vas a marcar ' + ids.length + ' pedido(s) como ENTREGADOS, con la fecha de entrega que ya tenían (los que no tengan, con la de hoy). Queda registrado que se cargaron a mano. ¿Confirmás?', () => {
        ids.forEach((id) => {
          const p = Store.pedido(id);
          Store.cerrarPedidoManual(id, { estado: 'entregado', fecha: efFechaEntrega(p) || isoHoy() });
        });
        sel.clear();
        toast(ids.length + (ids.length === 1 ? ' pedido cerrado' : ' pedidos cerrados') + ' ✓', 'ok');
        GDO.App.render();
      }, 'Marcar entregados', 'btn-verde');
    };
    c.querySelector('#p-bulk-del').onclick = () => {
      // El vendedor no borra lo que ya está en reparto (ver bloqueadoVend).
      const ids = [...sel].filter((id) => !bloqueadoVend(Store.pedido(id)));
      if (!ids.length) return;
      const enRuta = ids.filter((id) => { const p = Store.pedido(id); return p && p.rutaId; }).length;
      const aviso = enRuta
        ? `Vas a eliminar ${ids.length} pedido(s). ⚠️ ${enRuta} está(n) asignado(s) a una ruta y se quitará(n) también de ahí. Esta acción no se puede deshacer. ¿Confirmás?`
        : `Vas a eliminar ${ids.length} pedido(s). Esta acción no se puede deshacer. ¿Confirmás?`;
      confirmDlg(aviso, () => {
        const n = Store.deletePedidos(ids);
        sel.clear();
        toast(n + (n === 1 ? ' pedido eliminado' : ' pedidos eliminados'), 'ok');
        GDO.App.render();
      }, 'Eliminar');
    };
    draw();
    if (GDO.Geo) GDO.Geo.locatePending(() => { if (document.body.contains(c)) draw(); });
  };

  // Fecha de entrega EFECTIVA: la cargada, o la derivada del día elegido en la tienda
  // (próximo ese día). Permite ordenar y mostrar aunque falte la fecha exacta.
  function efFechaEntrega(p) { return GDO.UI.fechaEfectiva(p); }

  /* RETIRO QUE NO PASARON A BUSCAR: retiro en sucursal todavía abierto cuyo día
     ya pasó, o que era para hoy y el local ya cerró (13:30; damos hasta las 14).
     Los que no tienen día ("a coordinar") no cuentan: nunca se acordó cuándo. */
  function noRetirado(p) {
    if (!esRetiro(p) || p.estado === 'entregado' || p.estado === 'no_entregado') return false;
    const f = efFechaEntrega(p);
    if (!f) return false;
    const hoy = isoHoy();
    return f < hoy || (f === hoy && new Date().getHours() >= 14);
  }
  GDO.noRetirado = noRetirado;
  // "le escribiste el 24/11" — para no mandarle dos veces el mismo mensaje.
  function chipAvisoRetiro(p) {
    const a = p && p.avisoNoRetiro;
    if (!a || !a.ts) return '';
    const d = new Date(a.ts);
    return ' <span class="chip chip-asig" style="font-size:10px" title="Ya se le mandó el mensaje para reprogramar">💬 escrito ' +
      d.getDate() + '/' + (d.getMonth() + 1) + '</span>';
  }

  /* ---- REPROGRAMAR UN RETIRO que no pasaron a buscar ----
     Dos cosas en la misma ventana: (1) abrir WhatsApp con el mensaje armado
     (queda anotado que se le escribió), y (2) cuando el cliente contesta, cargar
     el día nuevo: el pedido vuelve a la lista de retiros con esa fecha. */
  function reprogramarRetiroModal(p) {
    if (!p) return;
    const f = efFechaEntrega(p);
    // "lunes 23/11": día y número, sin depender de cómo escribe el mes cada navegador.
    const cuando = f ? diaSemanaDe(f).toLowerCase() + ' ' + (+f.slice(8, 10)) + '/' + (+f.slice(5, 7)) : '';
    const tel = GDO.Wpp && GDO.Wpp.tieneTel(p.telefono);
    const ya = p.avisoNoRetiro && p.avisoNoRetiro.ts ? new Date(p.avisoNoRetiro.ts) : null;
    modal({
      title: 'Reprogramar retiro — ' + esc(p.cliente), width: 540,
      bodyHTML: `
        <div class="note">${f ? 'Tenía que pasar el <b>' + esc(diaSemanaDe(f)) + ' ' + fmtFecha(f) + '</b>' + (p.ventana ? ' (' + esc(p.ventana) + ')' : '') + ' y todavía no lo retiró.' : 'Todavía no lo retiró.'}
          ${ya ? '<br>💬 Ya se le escribió el <b>' + ya.toLocaleDateString('es-AR') + '</b>.' : ''}</div>
        <div class="sec-t" style="font-weight:700;margin:6px 0">1. Mandarle el mensaje</div>
        ${tel ? `<div class="field"><label>Mensaje (podés editarlo)</label>
          <textarea id="rr-msg" rows="6">${esc(GDO.Wpp.msg('noRetiro', p, { cuando }))}</textarea>
          <span class="help">Se abre WhatsApp con el mensaje listo; vos tocás <b>Enviar</b>.</span></div>
          <a class="btn btn-verde" id="rr-send" target="_blank" rel="noopener">💬 Abrir WhatsApp</a>`
        : '<div class="empty">Este pedido no tiene teléfono cargado. Cargalo con ✎ para poder escribirle.</div>'}
        <div class="sec-t" style="font-weight:700;margin:18px 0 6px">2. Cuando conteste: el día nuevo</div>
        <div class="form-grid">
          <div class="field"><label>¿Qué día pasa?</label><input type="date" id="rr-fec" min="${esc(isoHoy())}"/></div>
          <div class="field"><label>Horario</label>
            <input id="rr-vent" list="rr-franjas" value="${esc(p.ventana || '')}" placeholder="Vacío = a coordinar"/>
            <datalist id="rr-franjas">${FRANJAS.map((x) => `<option value="${x}"></option>`).join('')}</datalist></div>
        </div>`,
      footHTML: `<button class="btn btn-ghost" data-cancel>Cerrar</button><button class="btn btn-primary" data-ok>📅 Guardar día nuevo</button>`,
      onMount(node, close) {
        node.querySelector('[data-cancel]').onclick = close;
        const send = node.querySelector('#rr-send');
        if (send) {
          const ta = node.querySelector('#rr-msg');
          const refresh = () => { send.href = GDO.Wpp.link(p.telefono, ta.value); };
          ta.oninput = refresh; refresh();
          send.onclick = () => {
            const historia = (p.historia || []).concat([{ ts: Date.now(), est: 'aviso',
              detalle: 'Se le escribió para reprogramar el retiro', por: Store.current() ? Store.current().id : null }]);
            Store.upsertPedido({ id: p.id, avisoNoRetiro: { ts: Date.now(), por: Store.current() ? Store.current().id : null }, historia });
            toast('WhatsApp abierto · queda anotado que le escribiste', 'ok');
            setTimeout(() => { close(); GDO.App.render(); }, 300);
          };
        }
        node.querySelector('[data-ok]').onclick = () => {
          const fec = node.querySelector('#rr-fec').value;
          if (!fec) { toast('Elegí el día que pasa a retirar', 'err'); return; }
          const ventana = node.querySelector('#rr-vent').value.trim();
          const historia = (p.historia || []).concat([{ ts: Date.now(), est: 'reprogramado',
            detalle: 'Retiro reprogramado' + (f ? ' del ' + fmtFecha(f) : '') + ' al ' + fmtFecha(fec) + (ventana ? ' (' + ventana + ')' : ''),
            por: Store.current() ? Store.current().id : null }]);
          // diaEntrega en blanco: si quedara el día viejo, la fecha efectiva podría seguir apuntando al anterior.
          Store.upsertPedido({ id: p.id, fechaEntrega: fec, diaEntrega: '', ventana, avisoNoRetiro: null, historia });
          toast('Retiro pasado al ' + diaSemanaDe(fec) + ' ' + fmtFecha(fec) + ' ✓', 'ok');
          close(); GDO.App.render();
        };
      },
    });
  }
  GDO.Views.reprogramarRetiroModal = reprogramarRetiroModal;
  // Celda "Entrega": día de la semana (resaltado) + fecha, para armar rutas ordenado.
  // En un pedido de retiro es el día que el cliente dijo que pasa a buscarlo.
  function celdaEntrega(p) {
    const f = efFechaEntrega(p);
    if (!f) return '<span class="chip chip-pend" style="font-size:10px">' + (esRetiro(p) ? 'Día a coordinar' : 'A asignar') + '</span>';
    return '<b>' + esc(diaSemanaDe(f)) + '</b><div class="small muted">' + fmtFecha(f)
      + (esRetiro(p) ? ' · retira' + (p.ventana ? ' ' + esc(p.ventana) : '') : '') + '</div>';
  }
  /* Marca del código de descuento en las tablas. Si el código NO vale para ese
     pedido (vino de la tienda y ese cliente ya lo había usado, el teléfono no
     es el del dueño del código…) sale en rojo: hay que abrirlo antes de cobrar. */
  function chipDesc(p) {
    if (!p.descuento || !p.descuento.codigo) return '';
    const v = GDO.Desc ? GDO.Desc.validar(p.descuento.codigo, { telefono: p.telEscrito || p.telefono, lista: p.lista === 'minorista' ? 'minorista' : 'mayorista',
      pedidoId: p.id, creado: p.creado || p.ts, guardado: true }) : { ok: true };
    return v.ok
      ? ' <span class="chip chip-desc" style="font-size:10px" title="Código ' + esc(p.descuento.codigo) + '">🎟️ ' + esc(String(p.descuento.pct)) + '% OFF</span>'
      : ' <span class="chip chip-desc mal" style="font-size:10px" title="' + esc(v.error) + '">🎟️ Revisar código</span>';
  }

  /* Un VENDEDOR no toca un pedido que ya salió del armado: si está en una ruta
     o ya se entregó/no se entregó, lo ve pero no lo edita ni lo borra (la ruta en
     curso es del administrador y del chofer). */
  function bloqueadoVend(p) {
    return Store.rolActivo() === 'vendedor' && !!p && (!!p.rutaId || p.estado !== 'pendiente');
  }
  function renderPedidosTabla(box, list, opts) {
    if (!list.length) { box.innerHTML = `<div class="empty">No hay pedidos para mostrar.</div>`; return; }
    const sel = opts && opts.sel;            // Set de ids tildados (si la vista lo pide)
    const onSel = (opts && opts.onSel) || function () {};
    const checkable = !!sel;
    const todos = checkable && list.every((p) => sel.has(p.id));
    // tbl-cards: en el celular cada pedido es una tarjeta del ancho de la pantalla (ver styles.css).
    box.innerHTML = `<table class="tbl-cards"><thead><tr>
        ${checkable ? `<th style="width:34px"><input type="checkbox" id="p-all" ${todos ? 'checked' : ''} title="Seleccionar todos"/></th>` : ''}
        <th>Cliente</th><th>Dirección</th><th>Localidad</th><th>Entrega</th><th>Estado</th><th></th>
      </tr></thead><tbody>${list.map((p) => `
        <tr${checkable && sel.has(p.id) ? ' style="background:var(--gris-cl)"' : ''}>
          ${checkable ? `<td><input type="checkbox" data-sel="${esc(p.id)}" ${sel.has(p.id) ? 'checked' : ''}/></td>` : ''}
          <td><b data-ver="${esc(p.id)}" style="cursor:pointer;text-decoration:underline;text-decoration-style:dotted" title="Ver detalle del pedido">${esc(p.cliente)}</b>${GDO.UI.precioChip(p)}${p.prioridad === 'alta' ? ' <span class="chip chip-no" style="font-size:10px">★ alta</span>' : ''}${p.origen === 'tienda' ? ' <span class="chip chip-asig" style="font-size:10px">🛒 Tienda</span>' : ''}${chipDesc(p)}${esRetiro(p) ? ' <span class="chip chip-retiro" style="font-size:10px">🏪 Retiro en sucursal</span>' : ''}${noRetirado(p) ? ' <span class="chip chip-no" style="font-size:10px">⚠️ No pasó a retirar</span>' + chipAvisoRetiro(p) : ''}${vendedorChip(p)}${p.razonSocial || p.cuit ? `<div class="small muted">${esc(p.razonSocial || '')}${p.cuit ? ' · CUIT ' + esc(p.cuit) : ''}</div>` : ''}<div class="small muted">${esc(p.entrecalles || '')}</div></td>
          <td class="small">${esRetiro(p) ? '<span class="muted">🏪 Retira en el local</span>' : esc(p.direccion) + (p.lat == null ? ' <span class="chip chip-no" style="font-size:10px">📍 falta ubicar</span>' : '') + (GDO.Geo.sinEntrega(p.lat, p.lng, p.localidad) ? ' <span class="chip chip-no" style="font-size:10px">🚫 ' + GDO.Geo.sinEntrega(p.lat, p.lng, p.localidad) + ': no entregamos</span>' : '') + (GDO.timbreTxt(p) ? '<div class="muted">🔔 ' + esc(GDO.timbreTxt(p)) + '</div>' : '')}</td>
          <td class="small">${p.localidad ? esc(p.localidad) : '<span class="muted">—</span>'}</td>
          <td class="small">${celdaEntrega(p)}</td>
          <td>${estadoChip(p)}${asignacionInfo(p)}</td>
          <td class="t-actions">
            ${noRetirado(p) ? `<button class="btn btn-ghost btn-sm" data-reprog="${esc(p.id)}" title="No pasó a retirar: escribirle y pasarlo a otro día">🔁</button>` : ''}
            ${esRetiro(p) && p.estado === 'pendiente' ? `<button class="btn btn-ghost btn-sm" data-retirado="${esc(p.id)}" title="Marcar como retirado por el cliente">✓</button>` : ''}
            ${esRetiro(p) ? `<button class="btn btn-ghost btn-sm" data-modo="${esc(p.id)}" title="Este pedido necesita envío: pasarlo a reparto">🚚</button>` : ''}
            ${((p.estado === 'no_entregado' && !GDO.UI.noEntregaConfirmada(p)) || p.estado === 'salteado') && Store.rolActivo() !== 'vendedor' ? `<button class="btn btn-ghost btn-sm" data-reasig="${esc(p.id)}" title="Reabrir para reasignar a otra ruta">↻</button>` : ''}
            ${!esRetiro(p) && GDO.UI.activo(p) && Store.rolActivo() !== 'vendedor' ? `<button class="btn btn-ghost btn-sm" data-cerrar="${esc(p.id)}" title="Cerrarlo a mano: se entregó o no se entregó">✓</button>` : ''}
            ${!GDO.UI.activo(p) && Store.rolActivo() === 'admin' ? `<button class="btn btn-ghost btn-sm" data-reasig="${esc(p.id)}" title="Se cerró por error: volver a abrirlo">↩</button>` : ''}
            ${p.pod ? `<button class="btn btn-ghost btn-sm" data-pod="${esc(p.id)}" title="Ver comprobante de entrega">🧾</button>` : ''}
            ${GDO.Wpp && GDO.Wpp.tieneTel(p.telefono) ? `<button class="btn btn-ghost btn-sm" data-wpp="${esc(p.id)}" title="Avisar al cliente por WhatsApp">💬</button>` : ''}
            ${bloqueadoVend(p) ? `<span class="small muted" title="Ya está en reparto: solo el administrador lo puede cambiar">🔒</span>` : `<button class="btn btn-ghost btn-sm" data-edit="${esc(p.id)}">✎</button>
            <button class="btn btn-ghost btn-sm" data-del="${esc(p.id)}">🗑</button>`}
          </td>
        </tr>`).join('')}</tbody></table>`;
    if (checkable) {
      const all = box.querySelector('#p-all');
      box.querySelectorAll('[data-sel]').forEach((cb) => cb.onchange = () => {
        if (cb.checked) sel.add(cb.dataset.sel); else sel.delete(cb.dataset.sel);
        const tr = cb.closest('tr'); if (tr) tr.style.background = cb.checked ? 'var(--gris-cl)' : '';
        if (all) all.checked = list.every((p) => sel.has(p.id));
        onSel();
      });
      if (all) all.onchange = () => {
        list.forEach((p) => { if (all.checked) sel.add(p.id); else sel.delete(p.id); });
        box.querySelectorAll('[data-sel]').forEach((cb) => {
          cb.checked = all.checked;
          const tr = cb.closest('tr'); if (tr) tr.style.background = all.checked ? 'var(--gris-cl)' : '';
        });
        onSel();
      };
    }
    box.querySelectorAll('[data-reasig]').forEach((b) => b.onclick = () => {
      const p = Store.pedido(b.dataset.reasig);
      confirmDlg(`Reabrir el pedido de "${p.cliente}" para reasignarlo. Vuelve a “Pendientes” y podés incluirlo en otra ruta. ¿Confirmás?`, () => {
        Store.reasignarPedido(p.id); toast('Pedido reabierto · ya podés reasignarlo', 'ok'); GDO.App.render();
      }, 'Reabrir');
    });
    box.querySelectorAll('[data-retirado]').forEach((b) => b.onclick = () => retiradoModal(Store.pedido(b.dataset.retirado)));
    box.querySelectorAll('[data-reprog]').forEach((b) => b.onclick = () => reprogramarRetiroModal(Store.pedido(b.dataset.reprog)));
    box.querySelectorAll('[data-cerrar]').forEach((b) => b.onclick = () => cerrarManualModal(Store.pedido(b.dataset.cerrar)));
    box.querySelectorAll('[data-modo]').forEach((b) => b.onclick = () => modalidadModal(Store.pedido(b.dataset.modo)));
    box.querySelectorAll('[data-asig]').forEach((b) => b.onclick = () => asignacionModal(Store.pedido(b.dataset.asig)));
    box.querySelectorAll('[data-pod]').forEach((b) => b.onclick = () => podModal(Store.pedido(b.dataset.pod)));
    box.querySelectorAll('[data-wpp]').forEach((b) => b.onclick = () => wppModal(Store.pedido(b.dataset.wpp)));
    box.querySelectorAll('[data-edit]').forEach((b) => b.onclick = () => pedidoModal(b.dataset.edit, () => GDO.App.render()));
    box.querySelectorAll('[data-ver]').forEach((b) => b.onclick = () => pedidoModal(b.dataset.ver, () => GDO.App.render()));
    box.querySelectorAll('[data-del]').forEach((b) => b.onclick = () => {
      const p = Store.pedido(b.dataset.del);
      confirmDlg(`¿Eliminar el pedido de "${p.cliente}"?`, () => { Store.deletePedido(p.id); toast('Pedido eliminado', 'ok'); GDO.App.render(); });
    });
  }
  /* ---- Tabla de RETIROS EN SUCURSAL (tablero) ----
     Mira otra cosa que la tabla de pedidos: acá no importa la dirección ni el
     chofer, importa QUÉ hay que preparar y PARA CUÁNDO dijo el cliente que pasa. */
  function renderRetirosTabla(box, list) {
    if (!list.length) { box.innerHTML = `<div class="empty">No hay retiros pendientes.</div>`; return; }
    const hoy = isoHoy();
    const fmtM = (n) => '$' + Number(n || 0).toLocaleString('es-AR');
    // La franja horaria que eligió el cliente (o el aviso de que hay que
    // acordarla): es lo que dice a qué hora tiene que estar listo el pedido.
    const franja = (p) => p.ventana
      ? '<div class="small"><b>' + esc(p.ventana) + '</b></div>'
      : '<div class="small muted">horario a coordinar</div>';
    const cuando = (p) => {
      const f = efFechaEntrega(p);
      if (!f) return '<span class="chip chip-pend" style="font-size:10px">A coordinar</span>' + franja(p);
      const marca = f === hoy ? ' <span class="chip chip-retiro" style="font-size:10px">hoy</span>'
        : (f < hoy ? ' <span class="chip chip-no" style="font-size:10px">vencido</span>' : '');
      return '<b>' + esc(diaSemanaDe(f)) + '</b> ' + fmtFecha(f) + marca + franja(p);
    };
    box.innerHTML = `<table><thead><tr>
        <th>Cliente</th><th>Pedido</th><th>Pasa a retirar</th><th>Total</th><th></th>
      </tr></thead><tbody>${list.map((p) => `
        <tr>
          <td><b data-ver="${esc(p.id)}" style="cursor:pointer;text-decoration:underline;text-decoration-style:dotted" title="Ver detalle del pedido">${esc(p.cliente)}</b>${GDO.UI.precioChip(p)}
            ${p.origen === 'tienda' ? ' <span class="chip chip-asig" style="font-size:10px">🛒 Tienda</span>' : ''}${chipDesc(p)}${chipAvisoRetiro(p)}
            <div class="small muted">${esc(p.telefono || '')}</div></td>
          <td class="small">${esc(resumenItems(p.items)) || '<span class="muted">Sin detalle</span>'}</td>
          <td class="small">${cuando(p)}</td>
          <td class="small">${p.totalEstimado ? fmtM(p.totalEstimado) : '<span class="muted">—</span>'}</td>
          <td class="t-actions">
            ${noRetirado(p) ? `<button class="btn btn-primary btn-sm" data-reprog="${esc(p.id)}" title="Escribirle por WhatsApp y pasarlo a otro día">🔁 Reprogramar</button>` : ''}
            <button class="btn btn-verde btn-sm" data-retirado="${esc(p.id)}" title="El cliente ya lo retiró">✓ Retirado</button>
            <button class="btn btn-ghost btn-sm" data-modo="${esc(p.id)}" title="Este pedido necesita envío: pasarlo a reparto">🚚</button>
            ${GDO.Wpp && GDO.Wpp.tieneTel(p.telefono) ? `<button class="btn btn-ghost btn-sm" data-wpp="${esc(p.id)}" title="Avisar al cliente por WhatsApp">💬</button>` : ''}
            <button class="btn btn-ghost btn-sm" data-edit="${esc(p.id)}">✎</button>
          </td>
        </tr>`).join('')}</tbody></table>`;
    box.querySelectorAll('[data-retirado]').forEach((b) => b.onclick = () => retiradoModal(Store.pedido(b.dataset.retirado)));
    box.querySelectorAll('[data-reprog]').forEach((b) => b.onclick = () => reprogramarRetiroModal(Store.pedido(b.dataset.reprog)));
    box.querySelectorAll('[data-cerrar]').forEach((b) => b.onclick = () => cerrarManualModal(Store.pedido(b.dataset.cerrar)));
    box.querySelectorAll('[data-modo]').forEach((b) => b.onclick = () => modalidadModal(Store.pedido(b.dataset.modo)));
    box.querySelectorAll('[data-wpp]').forEach((b) => b.onclick = () => wppModal(Store.pedido(b.dataset.wpp)));
    box.querySelectorAll('[data-edit]').forEach((b) => b.onclick = () => pedidoModal(b.dataset.edit, () => GDO.App.render()));
    box.querySelectorAll('[data-ver]').forEach((b) => b.onclick = () => pedidoModal(b.dataset.ver, () => GDO.App.render()));
  }
  GDO.Views.renderRetirosTabla = renderRetirosTabla;

  const resumenItems = (items) => (items || []).map((i) => `${i.cantidad}× ${GDO.Lista ? GDO.Lista.nombreItem(i) : i.producto}`).join(', ');

  // Si el pedido ya forma parte de un reparto, muestra una carpeta-enlace 🗂️
  // junto al estado. Al tocarla se abre una ventana con la ruta, el chofer y
  // demás datos, en vez de llenar de texto la lista / la página de inicio.
  const asignacionInfo = (p) => {
    if (!p.rutaId) return '';
    const r = Store.ruta(p.rutaId);
    if (!r) return '';
    return ` <button class="btn btn-ghost btn-sm" data-asig="${esc(p.id)}" title="Ver ruta y chofer asignados" style="margin-left:2px">🗂️</button>`;
  };


  // Lo que usan los archivos admin-*.js (se cargan después de este).
  GDO._adm = Object.assign(GDO._adm || {}, { go, efFechaEntrega, isoHoy, FRANJAS, vendedoresConocidos, bloqueadoVend, montarLinkVendedor });
})();

/* Cartel de pedidos repetidos arriba de la pantalla de Pedidos (ver GDO.UI.avisoRepetidos). */
(function () {
  const base = GDO.Views && GDO.Views.pedidos;
  if (!base) return;
  GDO.Views.pedidos = function (c) {
    const r = base.apply(this, arguments);
    try { GDO.UI.avisoRepetidos(c, '', () => GDO.Views.pedidos(c)); } catch (e) { console.error('[repetidos]', e); }
    return r;
  };
})();
