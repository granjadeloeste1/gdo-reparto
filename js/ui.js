/* ====== GDO Reparto — helpers de UI ====== */
window.GDO = window.GDO || {};
(function () {
  const esc = (s) => String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

  // Imagen embebida segura para <img src>: SOLO dataURL de imagen (como las que
  // saca la app: foto del ticket, comprobante, promos). Cualquier otra cosa (una
  // URL, "javascript:", texto con comillas) se descarta: estos campos los puede
  // haber escrito alguien de afuera y terminan dentro del HTML del panel.
  const imgSegura = (s) => (typeof s === 'string' && /^data:image\/(png|jpe?g|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(s) ? s : '');

  // crea elementos desde HTML string
  function h(html) {
    const t = document.createElement('template');
    t.innerHTML = html.trim();
    return t.content.firstElementChild;
  }

  function toast(msg, type) {
    let box = document.getElementById('toasts');
    if (!box) { box = h('<div id="toasts"></div>'); document.body.appendChild(box); }
    const t = h(`<div class="toast ${type || ''}">${esc(msg)}</div>`);
    box.appendChild(t);
    setTimeout(() => { t.style.opacity = '0'; t.style.transition = '.3s'; setTimeout(() => t.remove(), 300); }, 3200);
  }

  // modal genérico. opts: {title, bodyHTML, footHTML, onMount(node), width}
  function modal(opts) {
    const bg = h(`<div class="modal-bg"></div>`);
    const m = h(`<div class="modal" ${opts.width ? `style="max-width:${opts.width}px"` : ''}>
        <div class="modal-h"><h3>${esc(opts.title || '')}</h3><button class="x" aria-label="cerrar">&times;</button></div>
        <div class="modal-b"></div>
        ${opts.footHTML ? `<div class="modal-f">${opts.footHTML}</div>` : ''}
      </div>`);
    m.querySelector('.modal-b').innerHTML = opts.bodyHTML || '';
    bg.appendChild(m);
    document.body.appendChild(bg);
    const close = () => bg.remove();
    m.querySelector('.x').onclick = close;
    bg.addEventListener('click', (e) => { if (e.target === bg) close(); });
    if (opts.onMount) opts.onMount(m, close);
    return { node: m, close };
  }

  function confirmDlg(msg, onYes, yesLabel, yesClass) {
    modal({
      title: 'Confirmar', width: 440,
      bodyHTML: `<p style="margin:0;font-size:15px">${esc(msg)}</p>`,
      footHTML: `<button class="btn btn-ghost" data-no>Cancelar</button><button class="btn ${yesClass || 'btn-rojo'}" data-yes>${esc(yesLabel || 'Eliminar')}</button>`,
      onMount(m, close) {
        m.querySelector('[data-no]').onclick = close;
        m.querySelector('[data-yes]').onclick = () => { close(); onYes(); };
      },
    });
  }

  function fmtFecha(iso) {
    if (!iso) return '';
    const d = new Date(iso + 'T00:00:00');
    return d.toLocaleDateString('es-AR', { day: '2-digit', month: 'short' });
  }
  const DIAS_SEMANA = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
  const DIA_IDX = { domingo: 0, lunes: 1, martes: 2, miercoles: 3, 'miércoles': 3, jueves: 4, viernes: 5, sabado: 6, 'sábado': 6 };
  // Fecha ISO (YYYY-MM-DD) del PRÓXIMO día de la semana ("Jueves"). Regla: si hoy ya es
  // ese día, devuelve el de la semana que viene (nunca hoy). 'desde' opcional (Date).
  function proximoDiaFecha(nombreDia, desde) {
    const di = DIA_IDX[String(nombreDia == null ? '' : nombreDia).trim().toLowerCase()];
    if (di == null) return '';
    const b = desde ? new Date(desde) : new Date(); b.setHours(0, 0, 0, 0);
    let diff = (di - b.getDay() + 7) % 7; if (diff === 0) diff = 7;
    b.setDate(b.getDate() + diff);
    return b.getFullYear() + '-' + String(b.getMonth() + 1).padStart(2, '0') + '-' + String(b.getDate()).padStart(2, '0');
  }
  // Nombre del día de la semana de una fecha ISO ("Jueves").
  function diaSemanaDe(iso) {
    if (!iso) return '';
    return DIAS_SEMANA[new Date(iso + 'T00:00:00').getDay()] || '';
  }
  function fmtHora(min) { // minutos desde 00:00 -> "HH:MM"
    const h = Math.floor(min / 60) % 24, m = Math.round(min % 60);
    return String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0');
  }
  function fmtDur(min) {
    const hh = Math.floor(min / 60), mm = Math.round(min % 60);
    return hh ? `${hh}h ${mm}m` : `${mm} min`;
  }
  function hace(ts) {
    const s = Math.floor((Date.now() - ts) / 1000);
    if (s < 60) return 'hace instantes';
    if (s < 3600) return `hace ${Math.floor(s / 60)} min`;
    if (s < 86400) return `hace ${Math.floor(s / 3600)} h`;
    return new Date(ts).toLocaleDateString('es-AR');
  }

  /* ---------- Modalidad del pedido: envío a domicilio o retiro en sucursal ----------
     Un pedido SIN el campo `modalidad` es de ENVÍO: así se comportaban todos los
     pedidos hasta ahora, y no hay que tocar nada de lo ya cargado.
     Los de RETIRO no entran nunca al armado de rutas (no hay nada que rutear),
     pero sí figuran en el tablero, en Pedidos, en la ficha del cliente y en las
     métricas: son ventas iguales que las demás. */
  const esRetiro = (p) => !!(p && p.modalidad === 'retiro');
  const modalidadDe = (p) => (esRetiro(p) ? 'retiro' : 'envio');
  const MODALIDAD_CHIP = {
    retiro: '<span class="chip chip-retiro">🏪 Retiro en sucursal</span>',
    envio: '<span class="chip chip-envio">🚚 Envío a domicilio</span>',
  };
  const MODALIDAD_T = { retiro: 'Retiro en sucursal', envio: 'Envío a domicilio' };
  /* TIPO DE PEDIDO (tres, así se eligen en la Comanda):
       retiro   → RETIRO EN SUCURSAL   (el cliente lo pasa a buscar)
       rep_min  → DOMICILIOS           (envío a un domicilio, lista minorista)
       rep_may  → REPARTO MAYORISTA    (envío de un pedido mayorista: uno de retiro
                                        que se pasó a reparto, o cargado a mano)
     No es un campo nuevo: sale de la modalidad y de la lista del pedido, así vale
     también para todo lo que ya estaba cargado. */
  const tipoDe = (p) => (esRetiro(p) ? 'retiro' : (p && p.lista === 'minorista' ? 'rep_min' : 'rep_may'));
  const TIPOS = ['retiro', 'rep_min', 'rep_may'];
  const TIPO_T = { retiro: 'Retiro en sucursal', rep_min: 'Domicilios', rep_may: 'Reparto mayorista' };
  const TIPO_IC = { retiro: '🏪', rep_min: '🏠', rep_may: '🚚' };
  const TIPO_CHIP = {
    retiro: MODALIDAD_CHIP.retiro,
    rep_min: '<span class="chip chip-envio">🏠 Domicilios</span>',
    rep_may: '<span class="chip chip-repmay">🚚 Reparto mayorista</span>',
  };
  const modalidadChip = (p) => TIPO_CHIP[tipoDe(p)];

  /* Fecha EFECTIVA del pedido (ISO): la cargada, o la derivada del día que el
     cliente eligió en la tienda (próximo ese día). En un pedido de retiro es el
     día que el cliente dijo que pasa a buscarlo; en uno de envío, el de entrega.
     Es UN solo campo a propósito: así el orden de la lista, el CRM y las métricas
     leen siempre lo mismo y solo cambia la palabra que se muestra. */
  function fechaEfectiva(p) {
    return (p && p.fechaEntrega) || (p && p.diaEntrega ? proximoDiaFecha(p.diaEntrega) : '');
  }

  const ESTADO_CHIP = {
    pendiente: '<span class="chip chip-pend">Pendiente</span>',
    asignado: '<span class="chip chip-asig">Asignado</span>',
    en_ruta: '<span class="chip chip-ruta">En ruta</span>',
    entregado: '<span class="chip chip-entreg">✓ Entregado</span>',
    no_entregado: '<span class="chip chip-no">✕ No entregado</span>',
    salteado: '<span class="chip chip-salt">↷ Salteado</span>',
  };
  /* Chip de estado que entiende la modalidad: en un pedido de retiro, "entregado"
     se lee RETIRADO (el cliente lo pasó a buscar, no se lo llevó nadie). */
  function estadoChip(p) {
    if (!p) return '';
    if (esRetiro(p) && p.estado === 'entregado') return '<span class="chip chip-entreg">✓ Retirado</span>';
    return ESTADO_CHIP[p.estado] || esc(p.estado || '');
  }
  /* NO ENTREGADO CONFIRMADO (29-dic-2026): la oficina lo cerró a mano con "No se entregó".
     Ya se sabe que no se reprograma: sale de la pantalla y queda en "No entregados"; si el
     cliente lo quiere, hace un pedido nuevo. El que marcó el CHOFER sigue a la vista hasta que
     la oficina decida (volver a repartirlo o confirmarlo). Se lee del historial, así vale
     también para los que ya estaban cerrados de antes. */
  function noEntregaConfirmada(p) {
    if (!p || p.estado !== 'no_entregado') return false;
    const h = (p.historia || []).filter((x) => x && x.est === 'no_entregado').pop();
    return !!h && String(h.detalle || '').includes('cargado a mano');
  }
  // Pedido que todavía pide hacer algo: ni entregado ni "no entregado" confirmado.
  const activo = (p) => !!p && p.estado !== 'entregado' && !noEntregaConfirmada(p);
  const ROL_CHIP = {
    admin: '<span class="chip chip-rol">Administrador</span>',
    vendedor: '<span class="chip chip-rol vendedor">Vendedor</span>',
    repartidor: '<span class="chip chip-rol repartidor">Repartidor</span>',
    cajero: '<span class="chip chip-rol cajero">Cajero</span>',
  };

  /* ---------- Vendedor del pedido ----------
     Los pedidos que entran por el LINK DE VENDEDOR de la tienda
     (lista.granjadeloeste.com/?v=<id>&vn=<nombre>) traen `vendedorId`. Los que
     carga a mano alguien en modo vendedor también lo llevan. El nombre sale del
     usuario (si le cambian el nombre, se ve el nuevo) y si no, del que trajo el link. */
  /* De qué vendedor es un pedido: el `vendedorId` si lo tiene; si no, quien lo
     cargó a mano, siempre que sea un VENDEDOR (no admin). Así cuentan también
     los pedidos que los vendedores cargaron antes de que existiera el campo. */
  function vendedorIdDe(p) {
    if (!p) return null;
    if (p.vendedorId) return p.vendedorId;
    const u = p.creadoPor && GDO.Store && GDO.Store.user ? GDO.Store.user(p.creadoPor) : null;
    return (u && u.roles && u.roles.includes('vendedor') && !u.roles.includes('admin')) ? u.id : null;
  }
  function vendedorDe(p) {
    const id = vendedorIdDe(p);
    if (!id) return null;
    const u = GDO.Store && GDO.Store.user ? GDO.Store.user(id) : null;
    return { id, nombre: (u && u.nombre) || (p.vendedorId === id && p.vendedorNombre) || 'Vendedor' };
  }
  /* ¿El pedido entra en el filtro de vendedor `v`? '' = todos; '_sin' = los que
     no son de ningún vendedor; si no, el id del vendedor. */
  function deVendedor(p, v) {
    if (!v) return true;
    const id = vendedorIdDe(p);
    return v === '_sin' ? !id : id === v;
  }
  /* Un VENDEDOR solo ve lo suyo (sus clientes, sus ventas, sus métricas): este
     es su id cuando entra en modo vendedor; para el resto, ''. */
  function vendedorForzado() {
    const S = GDO.Store;
    if (!S || S.rolActivo() !== 'vendedor') return '';
    const u = S.current();
    return u ? u.id : '';
  }
  // Vendedores para los filtros: usuarios con el rol + los que figuran en pedidos.
  function vendedoresLista() {
    const S = GDO.Store, m = new Map();
    S.users().filter((u) => u.roles && u.roles.includes('vendedor')).forEach((u) => m.set(u.id, u.nombre));
    S.pedidos().forEach((p) => { const v = vendedorDe(p); if (v && !m.has(v.id)) m.set(v.id, v.nombre); });
    return [...m].map(([id, nombre]) => ({ id, nombre })).sort((a, b) => a.nombre.localeCompare(b.nombre));
  }
  // <select> de vendedor para las pantallas del admin.
  function selectVendedor(id, valor) {
    return `<select id="${id}" title="Ver solo lo de un vendedor"><option value="">🏷️ Todos los vendedores</option>`
      + vendedoresLista().map((v) => `<option value="${esc(v.id)}"${v.id === valor ? ' selected' : ''}>🏷️ ${esc(v.nombre)}</option>`).join('')
      + `<option value="_sin"${valor === '_sin' ? ' selected' : ''}>Sin vendedor (tienda / mostrador)</option></select>`;
  }
  const vendedorChip = (p) => {
    const v = vendedorDe(p);
    return v ? ` <span class="chip chip-rol vendedor" style="font-size:10px" title="Pedido del vendedor">🏷️ ${esc(v.nombre)}</span>` : '';
  };
  // Link de pedidos mayoristas de un vendedor (lo comparte con sus clientes).
  const linkVendedor = (u) => 'https://lista.granjadeloeste.com/?v=' + encodeURIComponent(u.id) + '&vn=' + encodeURIComponent(u.nombre || '');

  /* "PAGADO ONLINE" solo vale si lo marcó el bot al cobrar (campo `pagado`, que la
     tienda no escribe). Si lo trae escrito un pedido web sin ese campo, se muestra
     como pago sin verificar: cualquiera puede escribir las notas de un pedido. */
  function specSegura(p) {
    const s = String((p && p.especificaciones) || '');
    if (!p || p.pagado === true || p.origen !== 'tienda') return s;
    return s.replace(/(✅\s*)?PAGAD[OA]\s+ONLINE/gi, '⚠️ PAGO SIN VERIFICAR');
  }

  /* Cartel de pago para el chofer (pedido de Matías, 15-dic-2026): que vea sin
     preguntar si el cliente ya pagó o cómo paga. `pagado: true` lo pone SOLO el bot
     (👍 al comprobante en el grupo de pagos, o el cobro online); la tienda no puede
     escribirlo (firestore.rules). La forma de pago sale de `formaPago` (la elige el
     cliente en la página o se la contesta al bot cuando le manda el ticket). */
  function pagoInfo(p) {
    if (!p) return null;
    // Se cobra el total del TICKET que le mandamos al cliente (lo anota el bot al leer la foto del grupo TICKET
    // CLIENTE). Mientras no haya ticket, el estimado del pedido (pedido de Matías, 16-dic-2026).
    const ticket = Number(p.totalTicket) || 0;
    const total = ticket > 0 ? ticket : (Number(p.totalEstimado) || 0);
    const monto = total > 0 ? ' $' + Math.round(total).toLocaleString('es-AR') : '';
    const deDonde = ticket > 0 ? ' Monto del ticket' + (p.ticketNro ? ' N° ' + p.ticketNro : '') + '.' : (total > 0 ? ' Monto estimado (todavía sin ticket).' : '');
    if (p.pagado === true) {
      const medio = (p.pagoOnline && p.pagoOnline.medio) ? 'online' : (p.pago && p.pago.medio) || '';
      return { cls: 'pagado', txt: '✅ PAGADO', sub: (medio ? 'Pagó por ' + medio + '. ' : '') + 'No hay que cobrarle.' };
    }
    const f = String(p.formaPago || '').toLowerCase();
    if (/transfer/.test(f)) return { cls: 'transf', txt: '💳 TRANSFERENCIA · SIN CONFIRMAR', sub: 'Todavía no figura pagado. Si no transfirió, cobrar' + monto + '.' + deDonde };
    if (/efectivo/.test(f)) return { cls: 'efectivo', txt: '💵 COBRAR EN EFECTIVO' + monto, sub: 'Paga en efectivo al recibir.' + deDonde };
    if (/qr|mercado/.test(f)) return { cls: 'transf', txt: '📱 PAGA CON QR' + monto, sub: 'Cobrar con QR al entregar.' + deDonde };
    return { cls: 'sindato', txt: '❔ FORMA DE PAGO SIN DATO', sub: monto ? 'Total' + monto + '.' + deDonde : '' };
  }
  /* EFECTIVO PARA RENDIR (pedido de Matías, 28-dic-2026): lo que el chofer tiene que entregar al terminar la ruta.
     Suma SOLO las paradas entregadas que se cobraron en efectivo, y SIEMPRE con el total del ticket de balanza
     que se le mandó al cliente (totalTicket), nunca con el estimado del pedido. Si a una le falta el ticket no
     se inventa el monto: queda aparte en `sinTicket`. */
  function cobroMedio(p) {
    if (!p) return '';
    if (p.cobro && p.cobro.medio) return p.cobro.medio;   // lo que marcó el chofer al entregar
    if (p.pagado === true) return 'pagado';
    const f = String(p.formaPago || '').toLowerCase();
    return /efectivo/.test(f) ? 'efectivo' : /transfer|qr|mercado/.test(f) ? 'transferencia' : '';
  }
  function efectivoRuta(ruta) {
    const pr = (ruta && ruta.progreso) || {};
    const r = { total: 0, cobros: [], sinTicket: [], sinDato: [] };
    ((ruta && ruta.pedidoIds) || []).filter((id) => pr[id] === 'entregado').forEach((id) => {
      const p = GDO.Store.pedido(id);
      if (!p) return;
      const medio = cobroMedio(p);
      if (!medio) { r.sinDato.push(p); return; }
      if (medio !== 'efectivo') return;
      const t = Math.round(Number(p.totalTicket) || 0);
      if (t > 0) { r.total += t; r.cobros.push({ p, monto: t }); } else r.sinTicket.push(p);
    });
    return r;
  }
  function efectivoBox(ruta) {
    const e = efectivoRuta(ruta), $ = (n) => '$' + n.toLocaleString('es-AR');
    if (!e.cobros.length && !e.sinTicket.length && !e.sinDato.length) return '';
    const quienes = (l) => l.map((p) => esc(p.cliente || 'Sin nombre')).join(', ');
    return `<div class="pago-box efectivo"><div class="t">💵 EFECTIVO PARA RENDIR ${$(e.total)}</div>
      ${e.cobros.map((c) => `<div class="s" style="display:flex;justify-content:space-between;gap:10px"><span>${esc(c.p.cliente || 'Sin nombre')}</span><b>${$(c.monto)}</b></div>`).join('')}
      ${e.cobros.length ? '<div class="s">Según el ticket de cada cliente.</div>' : ''}
      ${e.sinTicket.length ? `<div class="s"><b>⚠️ Sin ticket, no está sumado:</b> ${quienes(e.sinTicket)}</div>` : ''}
      ${e.sinDato.length ? `<div class="s"><b>⚠️ No dice cómo pagó:</b> ${quienes(e.sinDato)}</div>` : ''}</div>`;
  }
  function pagoBox(p) {
    const i = pagoInfo(p);
    if (!i) return '';
    return `<div class="pago-box ${i.cls}"><div class="t">${esc(i.txt)}</div>${i.sub ? `<div class="s">${esc(i.sub)}</div>` : ''}</div>`;
  }

  /* Los precios de un pedido web los manda el navegador del cliente. Esto avisa
     (no bloquea) cuando un pedido PENDIENTE de la tienda trae un precio muy por
     debajo de la lista, o un total que no alcanza ni al 60 % de lo que vale por
     lista. Sin lista cargada o con un producto que no está, no opina. */
  const _dudoso = new WeakMap();
  function precioDudoso(p) {
    if (!p || p.origen !== 'tienda' || p.estado !== 'pendiente' || !GDO.Lista) return false;
    if (_dudoso.has(p)) return _dudoso.get(p);
    let mal = false;
    try {
      const L = GDO.Lista;
      let porLista = 0;
      (Array.isArray(p.items) ? p.items : []).forEach((it) => {
        const cant = Number(it && it.cantidad) || 0;
        const op = it && cant > 0 ? L.opcionPara(it.producto, p.lista) : null;
        if (!op) return;
        const r = L.renglon(op, cant);
        if (!r.precio || L.unidadDeItem(it) !== L.unidadDeItem(r)) return;
        porLista += L.montoItem(r);
        const pr = Number(it.precio) || 0;
        if (pr > 0 && !it.enCombo && pr < r.precio * 0.7) mal = true;
      });
      const total = Number(p.totalEstimado) || 0;
      if (total > 0 && porLista > 0 && total < porLista * 0.6) mal = true;
    } catch (e) { mal = false; }
    _dudoso.set(p, mal);
    return mal;
  }
  const precioChip = (p) => precioDudoso(p)
    ? ' <span class="chip chip-no" style="font-size:10px" title="Los precios o el total de este pedido web no coinciden con la lista. Revisalo antes de prepararlo.">⚠️ revisar precios</span>'
    : '';

  /* Cartel rojo de PEDIDOS REPETIDOS arriba de la pantalla (Pedidos y Producción). Aparece solo, venga el
     pedido de la página, del bot o cargado a mano. Con un toque queda solo el último, o se marca que
     son dos pedidos distintos. host = contenedor de la vista; dia = '' para todos los días que vienen. */
  function avisoRepetidos(host, dia, repintar) {
    const Store = GDO.Store;
    if (!host || !Store || !Store.repetidos) return;
    const viejo = host.querySelector('.aviso-repetidos'); if (viejo) viejo.remove();
    const hoy = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' });
    const grupos = Store.repetidos(dia || '').filter((g) => dia || g[0].fechaEntrega >= hoy);
    if (!grupos.length) return;
    const plata = (n) => '$' + Math.round(Number(n) || 0).toLocaleString('es-AR');
    const box = h('<div class="aviso-repetidos no-print" style="background:#fde4e4;border:2px solid #b32020;color:#7a1414;border-radius:10px;padding:10px 12px;margin:8px 0 12px">'
      + '<div style="font-weight:800;margin-bottom:6px">⚠️ Hay pedidos repetidos' + (dia ? ' para este día' : '') + ': se están contando todos</div>'
      + grupos.map((g, i) => '<div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;padding:6px 0;border-top:1px solid #f0bcbc">'
        + '<span style="flex:1;min-width:220px"><b>' + esc(g[g.length - 1].cliente || 'Sin nombre') + '</b> tiene ' + g.length + ' pedidos para el ' + esc(fmtFecha(g[0].fechaEntrega)) + ': '
        + g.map((p, k) => plata(p.totalEstimado) + (k === g.length - 1 ? ' (el último)' : '')).join(' · ') + '</span>'
        + '<button class="btn btn-rojo btn-sm" data-rep-ult="' + i + '">Dejar solo el último</button>'
        + '<button class="btn btn-ghost btn-sm" data-rep-dist="' + i + '">Son pedidos distintos</button></div>').join('')
      + '</div>');
    const ancla = host.querySelector('.section-title');
    if (ancla) ancla.insertAdjacentElement('afterend', box); else host.prepend(box);
    box.querySelectorAll('[data-rep-ult]').forEach((b) => { b.onclick = () => {
      const g = grupos[+b.dataset.repUlt], ult = g[g.length - 1], viejos = g.slice(0, -1);
      confirmDlg('Se ' + (viejos.length > 1 ? 'eliminan los ' + viejos.length + ' pedidos anteriores' : 'elimina el pedido anterior') + ' de ' + (ult.cliente || 'este cliente') + ' (' + viejos.map((p) => plata(p.totalEstimado)).join(', ') + ') y queda solo el último (' + plata(ult.totalEstimado) + '). No se puede deshacer.',
        () => { Store.deletePedidos(viejos.map((p) => p.id)); toast('Quedó solo el último pedido', 'ok'); if (repintar) repintar(); }, 'Dejar solo el último');
    }; });
    box.querySelectorAll('[data-rep-dist]').forEach((b) => { b.onclick = () => {
      grupos[+b.dataset.repDist].forEach((p) => Store.upsertPedido({ id: p.id, sonDistintos: true }));
      toast('Anotado: son pedidos distintos', 'ok'); if (repintar) repintar();
    }; });
  }

  /* Cartel fijo: la pantalla dejó de recibir datos. okTs = hora del último dato bueno; 0 = todo bien, se saca.
     Quién lo prende: js/data.js (sincFalla). */
  function avisoSinc(okTs) {
    let n = document.getElementById('aviso-sinc');
    if (!okTs) { if (n) n.remove(); return; }
    const t = new Date(okTs), hora = ('0' + t.getHours()).slice(-2) + ':' + ('0' + t.getMinutes()).slice(-2);
    const sinRed = navigator.onLine === false;
    if (!n) {
      n = h('<div id="aviso-sinc" class="aviso-sinc no-print" role="alert"><span></span><button type="button" class="btn btn-sm">Recargar</button></div>');
      n.querySelector('button').onclick = () => location.reload();
      document.body.prepend(n);
    }
    n.querySelector('span').textContent = (sinRed ? '📵 Sin internet.' : '⚠️ Esta pantalla dejó de recibir los pedidos.')
      + ' Lo que ves es de las ' + hora + ' y puede estar viejo.';
    n.querySelector('button').style.display = sinRed ? 'none' : '';
  }

  // Cartel del chofer cuando se corta la señal. e = { sin, faltan } o null para sacarlo.
  let _faltaban = 0;
  function avisoSenal(e) {
    let n = document.getElementById('aviso-senal');
    const f = e ? e.faltan : 0, cosas = f === 1 ? '1 pedido' : f + ' pedidos';
    if (e && !e.sin && !f && _faltaban) toast('✅ Volvió la señal: se mandó todo', 'ok');
    if (!e || !e.sin) _faltaban = f && _faltaban ? f : 0; else _faltaban = f;
    if (!e || (!e.sin && !_faltaban)) { if (n) n.remove(); return; }
    if (!n) { n = h('<div id="aviso-senal" class="aviso-senal no-print" role="status"></div>'); document.body.prepend(n); }
    n.classList.toggle('mandando', !e.sin);
    n.textContent = !e.sin ? '⏳ Volvió la señal: mandando ' + cosas + '…'
      : '📵 Sin señal. Seguí tranquilo' + (f ? ': ' + cosas + (f === 1 ? ' guardado, se manda solo' : ' guardados, se mandan solos') + ' cuando vuelva.' : ', podés marcar las entregas igual.');
  }

  GDO.UI = { esc, imgSegura, avisoSinc, avisoSenal, h, toast, avisoRepetidos, specSegura, pagoInfo, pagoBox, cobroMedio, efectivoRuta, efectivoBox, precioDudoso, precioChip, modal, confirmDlg, fmtFecha, fmtHora, fmtDur, hace, proximoDiaFecha, diaSemanaDe,
    ESTADO_CHIP, ROL_CHIP, estadoChip, noEntregaConfirmada, activo, esRetiro, modalidadDe, modalidadChip, MODALIDAD_CHIP, MODALIDAD_T, tipoDe, TIPOS, TIPO_T, TIPO_IC, TIPO_CHIP, fechaEfectiva,
    vendedorDe, vendedorIdDe, vendedorChip, linkVendedor, deVendedor, vendedorForzado, vendedoresLista, selectVendedor };
})();
