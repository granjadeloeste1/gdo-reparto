/* ====== Vistas: CLIENTES (CRM) ======
   Dos pantallas en una:
   · "Para hacer hoy" → la agenda de contacto. Lo que el motor de js/crm.js
     detectó solo: a quién llamar, por qué, y qué ofrecerle. Con el mensaje de
     WhatsApp ya escrito.
   · "Todos los clientes" → el listado + la ficha de cada uno (historial, ritmo
     de compra, productos, notas y recordatorios).
   Nada de esto se carga a mano: sale de los pedidos que ya existen. */
window.GDO = window.GDO || {}; GDO.Views = GDO.Views || {};
(function () {
  const { Store } = GDO;
  const { esc, h, toast, modal, confirmDlg, fmtFecha, ESTADO_CHIP } = GDO.UI;
  const CRM = () => GDO.CRM;

  const fmtM = (n) => '$' + Number(n || 0).toLocaleString('es-AR');
  const fmtD = (ts) => (ts ? new Date(ts).toLocaleDateString('es-AR', { day: '2-digit', month: 'short', year: '2-digit' }) : '—');
  const hoyISO = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
  const enDias = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };

  // Estado de la pantalla (vive mientras no se cambie de sección).
  let tab = 'hoy';
  let filtro = '';
  let filtroTipo = '';
  let filtroGrupo = '';   // el grupo elegido tocando una de las tarjetas de arriba
  let buscaQ = '';        // buscador de arriba (vale en todas las pestañas)
  let verTodoRec = false; // "Ya contactados": ver todos
  let filtroVend = '';    // ADMIN: ver solo los clientes de un vendedor ('' = todos)
  /* ORDEN A ELECCIÓN (pedido de Matías, 21-dic-2026), como en el sistema de gestión:
     · "Para hacer hoy" y "Primeras compras": un botón con flechita, el que compró antes
       primero ⬆ o el último que compró primero ⬇.
     · "Todos los clientes": se toca el título de la columna; otra vez, lo da vuelta. */
  let ordCol = 'ultima', ordAsc = false;   // la tabla arranca como siempre: última compra, la más nueva arriba
  const btnOrden = () => `<button class="btn btn-ghost btn-sm" data-orden title="Cambiar el orden de la lista">${
    CRM().orden() === 'viejo' ? '⬆ Primero el que compró antes' : '⬇ Primero el último que compró'}</button>`;
  const wireOrden = (box, cont) => { const b = box.querySelector('[data-orden]');
    if (b) b.onclick = () => { CRM().setOrden(CRM().orden() === 'viejo' ? 'nuevo' : 'viejo'); recargar(cont); }; };
  // Alcance de vendedor: el vendedor ve siempre solo lo suyo (lo fuerza el CRM);
  // el admin, lo que elija en el filtro.
  const alc = () => ({ vendedor: GDO.UI.vendedorForzado() ? '' : filtroVend });

  /* Los grupos de las tarjetas de arriba. Tocar una abre "Todos los clientes"
     filtrado por ese grupo, y el número de la tarjeta sale de ESTE mismo
     criterio: la lista siempre tiene exactamente los clientes que dice. */
  const GRUPOS = {
    compras: { t: 'Clientes con compras', f: (f) => f.nCompras > 0 },
    repiten: { t: 'Repiten (2 compras o más)', f: (f) => f.nCompras >= 2 },
    unavez: { t: 'Compraron una sola vez', f: (f) => f.nCompras === 1 },
    dormidos: { t: 'Se están yendo', f: (f) => f.nCompras > 0 && GDO.CRM.dormido(f) },
  };

  /* ─────────────────────────── pantalla ─────────────────────────── */

  GDO.Views.clientes = function (c) {
    const soyVend = !!GDO.UI.vendedorForzado();
    const fichas = CRM().fichas(alc());
    const part = CRM().agendaPartida(fichas);   // { hoy, luego } — una tarjeta por cliente
    const sugs = part.hoy;
    const huerfanos = CRM().sinFecha(alc());    // pedidos que no se pueden ubicar en el tiempo
    const dobles = CRM().posiblesDuplicados(fichas);  // fichas que serían el mismo cliente
    // Clientes nuevos (primera compra en los últimos 30 días) con su seguimiento.
    // El número naranja son los que FALTA ESCRIBIRLES. Antes contaba también a los que ya se les escribió y
    // faltaba anotar la respuesta: uno mandaba mensajes y el número no bajaba nunca (Matías, 21-dic-2026).
    // Esos se ven adentro de la pestaña, en la etiqueta «sin anotar la respuesta».
    const nuevos = CRM().primerasCompras(fichas);
    const nuevosPend = nuevos.filter((x) => x.seg.estado === 'toca').length;

    // Todo lo hablado con todos los clientes, del más nuevo al más viejo. Es la
    // vista que responde "¿qué hizo el vendedor esta semana?" sin preguntarle.
    const cts = [];
    fichas.forEach((f) => (f.contactos || []).forEach((ct) => cts.push({ ct: ct, f: f })));
    cts.sort((a, b) => b.ct.ts - a.ct.ts);
    const totalCts = cts.length;

    // Los indicadores cuentan la historia del negocio, no el estado de la app:
    // cuántos repiten (la base real), cuántos vinieron una sola vez (la
    // oportunidad más grande) y cuántos se están yendo (lo que se pierde hoy).
    // Cada tarjeta es un botón: lleva a la lista de esos clientes.
    const cuantos = (k) => fichas.filter(GRUPOS[k].f).length;
    const kpi = (k, color, ic) => `<div class="card kpi ${color}${tab === 'lista' && filtroGrupo === k ? ' crm-kpi-on' : ''}" data-grupo="${k}" title="Ver la lista de estos clientes">
        <span class="ic">${ic}</span><span class="num">${cuantos(k)}</span><span class="lbl">${GRUPOS[k].t}</span></div>`;

    c.innerHTML = `
      ${soyVend
        ? '<div class="note">📇 Acá ves <b>solo tus clientes</b>: los que te compraron por tu link o los pedidos cargados a tu nombre, con el historial de <b>tus</b> ventas.</div>'
        : `<div class="toolbar" style="margin-bottom:12px">${GDO.UI.selectVendedor('crm-vend', filtroVend)}
            ${filtroVend ? '<span class="small muted">Clientes y compras de ese vendedor solamente.</span>' : ''}</div>`}
      <div class="cards" style="margin-bottom:20px">
        ${kpi('compras', 'naranja', '📇')}
        ${kpi('repiten', 'negro', '🔁')}
        ${kpi('unavez', 'amarillo', '🌱')}
        ${kpi('dormidos', 'rojo', '😴')}
      </div>

      ${dobles.length ? `<div class="note" id="crm-dobles" style="cursor:pointer;background:#eef4ff;border-color:#c3d6f5;color:#1e3d78">
        🔍 Hay <b>${dobles.length} cliente${dobles.length === 1 ? '' : 's'} que podría${dobles.length === 1 ? '' : 'n'} estar cargado${dobles.length === 1 ? '' : 's'} dos veces</b> (mismo nombre o misma dirección, con teléfonos distintos).
        Si son el mismo, al unirlos se le junta el historial y recién ahí se ve que repitió. <b>Tocá acá para revisarlos.</b>
      </div>` : ''}

      ${huerfanos.length ? `<div class="note" id="crm-huerf" style="cursor:pointer">
        ⚠️ Hay <b>${huerfanos.length} pedido${huerfanos.length === 1 ? '' : 's'} entregado${huerfanos.length === 1 ? '' : 's'} sin fecha</b> (figuran como entregados pero no quedó registrado cuándo).
        No cuentan para el historial ni para el ritmo de compra. <b>Tocá acá para verlos y completarlos.</b>
      </div>` : ''}

      <div class="toolbar" style="margin-bottom:12px">
        <input type="search" id="crm-q" placeholder="🔎 Buscar un cliente por nombre, teléfono o dirección…" value="${esc(buscaQ)}" style="flex:1 1 100%;width:100%;max-width:none;min-width:240px;font-size:16px"/>
      </div>
      <div id="crm-res"></div>

      <div class="crm-tabs">
        <button class="crm-tab ${tab === 'hoy' ? 'on' : ''}" data-tab="hoy">📞 Para hacer hoy${sugs.length ? ' <span class="crm-badge">' + sugs.length + '</span>' : ''}</button>
        <button class="crm-tab ${tab === 'nuevos' ? 'on' : ''}" data-tab="nuevos">🆕 Primeras compras${nuevosPend ? ' <span class="crm-badge">' + nuevosPend + '</span>' : (nuevos.length ? ' <span class="crm-badge sec">' + nuevos.length + '</span>' : '')}</button>
        <button class="crm-tab ${tab === 'lista' ? 'on' : ''}" data-tab="lista">📇 Todos los clientes <span class="crm-badge sec">${fichas.length}</span></button>
        <button class="crm-tab ${tab === 'contactos' ? 'on' : ''}" data-tab="contactos">📋 Qué se habló${totalCts ? ' <span class="crm-badge sec">' + totalCts + '</span>' : ''}</button>
      </div>
      <div id="crm-body"></div>`;

    c.querySelectorAll('[data-tab]').forEach((b) => b.onclick = () => { tab = b.dataset.tab; GDO.Views.clientes(c); });
    const sv = c.querySelector('#crm-vend');
    if (sv) sv.onchange = () => { filtroVend = sv.value; GDO.Views.clientes(c); };
    // Tocar una tarjeta: la lista de ese grupo. Tocar la misma otra vez: todos.
    c.querySelectorAll('[data-grupo]').forEach((el) => el.onclick = () => {
      const g = el.dataset.grupo;
      filtroGrupo = (tab === 'lista' && filtroGrupo === g) ? '' : g;
      tab = 'lista';
      GDO.Views.clientes(c);
    });
    const hb = c.querySelector('#crm-huerf');
    if (hb) hb.onclick = () => sinFechaModal(huerfanos, () => GDO.Views.clientes(c));
    const db = c.querySelector('#crm-dobles');
    if (db) db.onclick = () => duplicadosModal(dobles, () => GDO.Views.clientes(c));

    const body = c.querySelector('#crm-body');
    /* BUSCADOR (pedido de Matias, 20-nov-2026): escribir el nombre y tener al cliente a mano, esté
       en la pestaña que esté: también el que ya contactaste y salió de "Para hacer hoy". */
    const res = c.querySelector('#crm-res'), tabsEl = c.querySelector('.crm-tabs');
    const drawRes = () => {
      const q = CRM().norm(buscaQ), qDig = String(buscaQ || '').replace(/\D/g, '');
      const buscando = q.length >= 2 || qDig.length >= 3;
      body.style.display = buscando ? 'none' : '';
      tabsEl.style.display = buscando ? 'none' : '';
      if (!buscando) { res.innerHTML = ''; return; }
      const list = fichas.filter((f) => (q.length >= 2 && CRM().norm(f.nombre + ' ' + (f.alias || []).join(' ') + ' ' + f.direccion + ' ' + f.localidad).indexOf(q) >= 0)
        || (qDig.length >= 3 && (f.telefonos || []).concat([f.telefono]).some((t) => String(t || '').replace(/\D/g, '').indexOf(qDig) >= 0)));
      const vis = list.slice(0, 15);
      res.innerHTML = '<div class="crm-sec"><h3>🔎 ' + list.length + ' cliente' + (list.length === 1 ? '' : 's') + ' con “' + esc(buscaQ) + '”</h3></div>'
        + (vis.length ? '<div class="crm-sugs" style="margin-bottom:20px">' + vis.map((f, i) => tarjetaCliente(f, i)).join('') + '</div>'
          + (list.length > vis.length ? '<div class="help" style="margin-bottom:20px">Hay ' + (list.length - vis.length) + ' más: escribí algo más del nombre para achicar.</div>' : '')
          : '<div class="panel"><div class="panel-b"><div class="empty">No hay ningún cliente con ese nombre, teléfono o dirección.</div></div></div>');
      wireClientes(res, vis, c);
    };
    const inpQ = c.querySelector('#crm-q');
    inpQ.oninput = () => { buscaQ = inpQ.value; drawRes(); };
    drawRes();
    if (tab === 'hoy') renderAgenda(body, part, c, fichas);
    else if (tab === 'nuevos') renderNuevos(body, nuevos, c);
    else if (tab === 'contactos') renderContactos(body, cts, c);
    else renderLista(body, fichas, c);
  };

  const recargar = (cont) => GDO.Views.clientes(cont);

  /* Tarjeta de UN cliente con todo a mano: escribirle (o volver a escribirle), anotar qué contestó,
     abrir la ficha y "No volver a contactar". La usan el buscador y "Ya contactados". */
  function tarjetaCliente(f, i) {
    const tel = f.telefono && GDO.Wpp.tieneTel(f.telefono);
    const ct = (f.contactos || [])[0] || null;
    const R = CRM().RESULTADOS;
    const esp = ct && ct.resultado === 'enviado';
    return `
      <div class="crm-sug prio-${f.pausado ? 'baja' : (esp ? 'media' : 'baja')}" data-cli="${i}">
        <div class="crm-sug-ic">${f.pausado ? '🚫' : (esp ? '💬' : '👤')}</div>
        <div class="crm-sug-tx">
          <div class="crm-sug-h">
            <b>${esc(f.nombre)}</b>
            <span class="chip ${f.tipoChip}">${esc(f.tipoLabel)}</span>
            ${f.socio ? '<span class="chip chip-socio">⭐ Socio</span>' : ''}
            ${f.pausado ? '<span class="chip crm-r-mal">🚫 No contactar</span>' : ''}
          </div>
          <div class="crm-sug-m">${tel ? '📱 ' + esc(f.telefono) : '<b style="color:#c0392b">📵 Sin teléfono válido' + (f.telefono ? ' (' + esc(f.telefono) + ')' : '') + '</b>'}${f.direccion ? ' · ' + esc(f.direccion) + (f.localidad ? ', ' + esc(f.localidad) : '') : ''}</div>
          <div class="crm-sug-m">${f.nCompras ? f.nCompras + ' compra' + (f.nCompras === 1 ? '' : 's') + ' · última ' + fmtD(f.ultima) : (f.enCurso && f.enCurso.length ? 'Primer pedido en curso' : 'Sin compras entregadas')}</div>
          ${ct ? `<div class="crm-sug-mas">Último contacto: ${fmtD(ct.ts)} · ${esc((R[ct.resultado] || {}).t || ct.resultado)}${ct.porNombre ? ' · por ' + esc(String(ct.porNombre).split(' ')[0]) : ''}${ct.nota ? ' — “' + esc(ct.nota.slice(0, 90)) + '”' : ''}</div>` : ''}
        </div>
        <div class="crm-sug-ac">
          <button class="btn btn-verde btn-sm" data-wsp>${tel ? (ct ? '💬 Volver a escribirle' : '💬 WhatsApp') : '📵 Corregir teléfono'}</button>
          <button class="btn ${esp ? 'btn-primary' : 'btn-ghost'} btn-sm" data-ct>✍️ ${esp ? 'Anotar qué contestó' : 'Anotar contacto'}</button>
          <button class="btn btn-ghost btn-sm" data-ficha>Ver ficha</button>
          ${f.pausado ? '<button class="btn btn-ghost btn-sm" data-sic>↩️ Volver a contactar</button>' : '<button class="btn btn-ghost btn-sm" data-noc>🚫 No volver a contactar</button>'}
        </div>
      </div>`;
  }
  function wireClientes(box, lista, cont) {
    box.querySelectorAll('[data-cli]').forEach((el) => {
      const f = lista[+el.dataset.cli];
      const q = (sel) => el.querySelector(sel);
      const seg = CRM().seguimiento(f);
      // Cliente nuevo al que todavía no se le preguntó: sale el mensaje de la primera compra.
      const sug = seg && !f.pausado && (seg.estado === 'toca' || seg.estado === 'escrito') ? CRM().sugPrimera(f, seg)
        : { ficha: f, tipo: 'manual', titulo: 'Mensaje', motivo: 'Contacto directo', msg: 'Hola ' + (CRM().nombrePila(f) || f.nombre.split(' ')[0] || '') + '! ' };
      q('[data-wsp]').onclick = () => mensajeModal(sug, () => recargar(cont));
      q('[data-ct]').onclick = () => contactoModal(f, sug.tipo === 'primera' ? sug : null, () => recargar(cont));
      q('[data-ficha]').onclick = () => fichaModal(f.id, () => recargar(cont));
      const bn = q('[data-noc]'); if (bn) bn.onclick = () => noContactar(f, () => recargar(cont));
      const bs = q('[data-sic]'); if (bs) bs.onclick = () => { CRM().guardar(f, { pausado: false }); toast('Listo: vuelve a aparecer en el seguimiento', 'ok'); recargar(cont); };
    });
  }
  /* NO VOLVER A CONTACTAR (pedido de Matias, 20-nov-2026): el cliente sale de "Para hacer hoy" y de
     "Primeras compras" y no vuelve a aparecer. Sigue en "Todos los clientes" y en el buscador, con la
     marca 🚫, y desde ahí se puede deshacer. */
  function noContactar(f, after) {
    confirmDlg('¿No volver a contactar a ' + f.nombre + '? No te va a aparecer más en el seguimiento. Lo seguís encontrando con el buscador y lo podés deshacer cuando quieras.', () => {
      CRM().guardar(f, { pausado: true, snooze: {}, recordatorio: null });
      toast('Listo: no te lo vuelvo a sugerir', 'ok');
      after && after();
    });
  }

  /* ─────────────────────── "Para hacer hoy" ─────────────────────── */

  let verTodoHoy = false, verTodoLuego = false;
  const TOPE = 10;   // una agenda de más de 10 llamados no se hace: no se mira

  function renderAgenda(box, part, cont, fichas) {
    const hoy = part.hoy, luego = part.luego;
    const todas = hoy.concat(luego);
    /* YA CONTACTADOS (pedido de Matias, 20-nov-2026): al tocar WhatsApp el cliente salía de la lista y
       no había forma de volver a él (para reenviar si el número estaba mal, o anotar qué contestó).
       Acá quedan los de los últimos 7 días, primero los que todavía no tienen la respuesta anotada. */
    const DESDE = Date.now() - 7 * 86400000;
    const rec = (fichas || []).filter((f) => !f.pausado && f.contactos && f.contactos[0] && f.contactos[0].ts >= DESDE)
      .sort((a, b) => ((a.contactos[0].resultado === 'enviado' ? 0 : 1) - (b.contactos[0].resultado === 'enviado' ? 0 : 1)) || (b.contactos[0].ts - a.contactos[0].ts));
    const recVis = verTodoRec ? rec : rec.slice(0, TOPE);
    const sinResp = rec.filter((f) => f.contactos[0].resultado === 'enviado').length;
    const recHTML = rec.length ? `
      <div class="crm-sec" style="margin-top:24px">
        <h3>✅ Ya contactados · últimos 7 días · ${rec.length}</h3>
        <p>Los que ya les escribiste siguen acá: podés <b>volver a escribirles</b> (y corregir el teléfono si estaba mal) o <b>anotar qué contestaron</b>.${sinResp ? ' Hay <b>' + sinResp + '</b> sin la respuesta anotada.' : ''}</p>
      </div>
      <div class="crm-sugs" id="crm-rec">${recVis.map((f, i) => tarjetaCliente(f, i)).join('')}</div>
      ${rec.length > TOPE ? `<button class="btn btn-ghost btn-block" data-masrec style="margin-top:10px">${verTodoRec ? 'Mostrar solo los ' + TOPE + ' primeros' : 'Ver los ' + (rec.length - TOPE) + ' restantes'}</button>` : ''}` : '';
    const wireRec = () => {
      const rb = box.querySelector('#crm-rec'); if (rb) wireClientes(rb, recVis, cont);
      const mb = box.querySelector('[data-masrec]'); if (mb) mb.onclick = () => { verTodoRec = !verTodoRec; recargar(cont); };
    };

    if (!todas.length) {
      box.innerHTML = `<div class="panel"><div class="panel-b">
        <div class="empty" style="padding:44px 20px">
          <div style="font-size:38px;margin-bottom:8px">✅</div>
          <b style="display:block;font-size:16px;color:var(--negro);margin-bottom:6px">No hay nada pendiente</b>
          Ningún cliente está atrasado con su pedido y no quedan recordatorios para hoy.<br>
          A medida que se carguen pedidos, acá van a aparecer solos los avisos.
        </div></div></div>` + recHTML;
      wireRec();
      return;
    }

    const hoyVis = verTodoHoy ? hoy : hoy.slice(0, TOPE);
    const luegoVis = verTodoLuego ? luego : luego.slice(0, TOPE);

    box.innerHTML = `
      <div class="note">Esta lista se arma <b>sola</b> con los pedidos ya cargados: ritmo de compra de cada cliente, qué dejó de llevar y qué nunca probó. Tocá <b>WhatsApp</b> y el mensaje ya sale escrito (podés editarlo antes de enviar).</div>
      <div style="display:flex;justify-content:flex-end;margin-bottom:8px">${btnOrden()}</div>

      <div class="crm-sec">
        <h3>📞 Hoy${hoy.length ? ' · ' + hoy.length : ''}</h3>
        <p>Clientes que <b>ya te venían comprando</b> y algo cambió, y los que <b>recibieron su primer pedido</b> hace ${CRM().PRIMERA_DESDE} días (para preguntarles cómo les fue). Es lo que se pierde si nadie llama.</p>
      </div>
      ${hoy.length
        ? `<div class="crm-sugs">${hoyVis.map((s, i) => tarjeta(s, i, 'h')).join('')}</div>
           ${hoy.length > TOPE ? `<button class="btn btn-ghost btn-block" data-mas="hoy" style="margin-bottom:20px">${verTodoHoy ? 'Mostrar solo los ' + TOPE + ' primeros' : 'Ver los ' + (hoy.length - TOPE) + ' restantes'}</button>` : ''}`
        : `<div class="panel"><div class="panel-b"><div class="empty" style="padding:26px 20px">
             <b style="color:var(--negro)">Nada urgente hoy</b><br>Ningún cliente que compra seguido está atrasado.
           </div></div></div>`}

      ${luego.length ? `
      <div class="crm-sec">
        <h3>🌱 Para cuando tengas un rato · ${luego.length}</h3>
        <p>Sobre todo <b>primeras compras que nunca repitieron</b>. Vale mucho recuperarlas, pero es una tanda para hacer de a poco — no algo de hoy.</p>
      </div>
      <div class="crm-sugs">${luegoVis.map((s, i) => tarjeta(s, i, 'l')).join('')}</div>
      ${luego.length > TOPE ? `<button class="btn btn-ghost btn-block" data-mas="luego">${verTodoLuego ? 'Mostrar solo los ' + TOPE + ' primeros' : 'Ver los ' + (luego.length - TOPE) + ' restantes'}</button>` : ''}
      ` : ''}` + recHTML;
    wireRec();
    wireOrden(box, cont);

    box.querySelectorAll('[data-mas]').forEach((b) => b.onclick = () => {
      if (b.dataset.mas === 'hoy') verTodoHoy = !verTodoHoy; else verTodoLuego = !verTodoLuego;
      recargar(cont);
    });

    box.querySelectorAll('[data-sug]').forEach((el) => {
      const ref = el.dataset.sug;
      const s = (ref[0] === 'h' ? hoyVis : luegoVis)[+ref.slice(1)];
      const q = (sel) => el.querySelector(sel);
      const bw = q('[data-wsp]'); if (bw) bw.onclick = () => mensajeModal(s, () => recargar(cont));
      const bo = q('[data-ok]'); if (bo) bo.onclick = () => contactoModal(s.ficha, s, () => recargar(cont));
      const bp = q('[data-snz]'); if (bp) bp.onclick = () => posponerModal(s, () => recargar(cont));
      const bf = q('[data-ficha]'); if (bf) bf.onclick = () => fichaModal(s.ficha.id, () => recargar(cont));
      const bd = q('[data-desc]'); if (bd) bd.onclick = () => GDO.Views.ofrecerDescuento(s.ficha, () => recargar(cont), s);
      const bn = q('[data-noc]'); if (bn) bn.onclick = () => noContactar(s.ficha, () => recargar(cont));
    });
  }

  // Qué ofrecerle: lo del motivo principal más lo que aporten los otros avisos
  // del mismo cliente (sin repetir), para que el llamado sea uno solo.
  function ofertaDe(s) {
    const vistos = {};
    const add = (txt) => String(txt || '').split(',').map((x) => x.trim()).filter(Boolean)
      .forEach((x) => { if (!vistos[x.toLowerCase()]) vistos[x.toLowerCase()] = x; });
    add(s.oferta);
    (s.otras || []).forEach((o) => add(o.oferta));
    return Object.keys(vistos).map((k) => vistos[k]).slice(0, 4).join(', ');
  }

  function tarjeta(s, i, pref) {
    const f = s.ficha;
    const tel = f.telefono && GDO.Wpp.tieneTel(f.telefono);
    return `
      <div class="crm-sug prio-${s.prio >= 90 ? 'alta' : (s.prio >= 65 ? 'media' : 'baja')}" data-sug="${(pref || '') + i}">
        <div class="crm-sug-ic">${s.ic}</div>
        <div class="crm-sug-tx">
          <div class="crm-sug-h">
            <b>${esc(f.nombre)}</b>
            <span class="chip ${f.tipoChip}">${esc(f.tipoLabel)}</span>
            ${f.socio ? '<span class="chip chip-socio">⭐ Socio</span>' : ''}
          </div>
          <div class="crm-sug-t">${esc(s.titulo)}</div>
          <div class="crm-sug-m">${esc(s.motivo)}</div>
          ${(s.otras && s.otras.length) ? `<div class="crm-sug-mas">${s.otras.map((o) => o.ic + ' ' + esc(o.titulo)).join(' · ')}</div>` : ''}
          ${ofertaDe(s) ? `<div class="crm-sug-o"><b>Ofrecele:</b> ${esc(ofertaDe(s))}</div>` : ''}
        </div>
        <div class="crm-sug-ac">
          <button class="btn btn-verde btn-sm" data-wsp>${tel ? '💬 WhatsApp' : '📵 Corregir teléfono'}</button>
          ${(s.tipo === 'dormido' || (s.otras || []).some((o) => o.tipo === 'dormido')) && GDO.Views.ofrecerDescuento
            ? '<button class="btn btn-primary btn-sm" data-desc>🎁 Ofrecer descuento</button>' : ''}
          <button class="btn btn-ghost btn-sm" data-ok>✓ Ya lo contacté…</button>
          <button class="btn btn-ghost btn-sm" data-snz>🕓 Más adelante</button>
          <button class="btn btn-ghost btn-sm" data-ficha>Ver ficha</button>
          <button class="btn btn-ghost btn-sm" data-noc>🚫 No volver a contactar</button>
        </div>
      </div>`;
  }

  /* Mensaje de WhatsApp: se abre editable. Igual que en pedidos, la app NO envía
     nada sola — abre WhatsApp con el texto puesto y la persona toca Enviar. */
  function mensajeModal(s, after) {
    const f = s.ficha;
    modal({
      title: 'Escribirle a ' + f.nombre, width: 540,
      bodyHTML: `
        <div class="note" style="margin-bottom:12px">${esc(s.titulo)} — ${esc(s.motivo)}</div>
        <div class="field"><label>Teléfono al que sale (si está mal, corregilo acá: queda guardado en la ficha)</label>
          <input id="m-tel" inputmode="tel" value="${esc(f.telefono || '')}" placeholder="11 5555-5555"/>
          <span class="help" id="m-telh"></span></div>
        <div class="field"><label>Mensaje (podés editarlo)</label>
          <textarea id="m-msg" rows="7">${esc(s.msg)}</textarea></div>
        <div class="help">Se abre WhatsApp con el mensaje listo. Vos tocás <b>Enviar</b> allá. Al salir queda anotado que lo contactaste; el cliente pasa a <b>“Ya contactados”</b> (abajo de “Para hacer hoy”), donde podés volver a escribirle o anotar qué contestó.</div>`,
      footHTML: `<button class="btn btn-ghost" data-cancel>Cancelar</button><a class="btn btn-verde" data-send target="_blank">💬 Abrir WhatsApp</a>`,
      onMount(node, close) {
        const ta = node.querySelector('#m-msg');
        const send = node.querySelector('[data-send]');
        const it = node.querySelector('#m-tel'), th = node.querySelector('#m-telh');
        const telOk = () => GDO.Wpp.tieneTel(it.value.trim());
        const refresh = () => {
          const ok = telOk();
          if (ok) send.href = GDO.Wpp.link(it.value.trim(), ta.value); else send.removeAttribute('href');
          send.style.opacity = ok ? '' : '.45';
          th.innerHTML = ok ? (it.value.trim() !== String(f.telefono || '').trim() ? '✅ Se guarda este número en la ficha al abrir WhatsApp.' : '')
            : '<b style="color:#c0392b">Ese número no parece completo: tiene que tener el código de área y el número (ej. 11 5555-5555).</b>';
        };
        ta.oninput = refresh; it.oninput = refresh; refresh();
        node.querySelector('[data-cancel]').onclick = close;
        // Abrir WhatsApp ya deja registrado el contacto (canal WhatsApp, "mensaje
        // enviado"). Lo que contestó se agrega después desde la ficha, cuando se
        // sepa: obligar a completar un formulario acá frenaría el envío.
        send.onclick = (ev) => {
          if (!telOk()) { ev.preventDefault(); toast('Corregí el teléfono antes de abrir WhatsApp', 'err'); it.focus(); return; }
          // Teléfono corregido: queda en la ficha (marcarContactado guarda la ficha entera con este número).
          const nuevoTel = it.value.trim();
          if (nuevoTel !== String(f.telefono || '').trim()) f.telefono = nuevoTel;
          CRM().marcarContactado(f, s.tipo, 'whatsapp');
          toast(s.tipo === 'primera'
            ? 'Queda registrado · cuando te conteste, anotá qué te dijo en "Primeras compras"'
            : 'Mensaje enviado · queda registrado en la ficha', 'ok');
          setTimeout(() => { close(); after && after(); }, 400);
        };
      },
    });
  }

  function posponerModal(s, after) {
    modal({
      title: 'Recordármelo más adelante', width: 420,
      bodyHTML: `
        <p style="margin:0 0 12px;font-size:15px">${esc(s.ficha.nombre)} — ${esc(s.titulo)}</p>
        <div class="field"><label>Volver a avisarme en</label>
          <select id="p-dias">
            <option value="3">3 días</option>
            <option value="7" selected>1 semana</option>
            <option value="15">15 días</option>
            <option value="30">1 mes</option>
          </select></div>`,
      footHTML: `<button class="btn btn-ghost" data-cancel>Cancelar</button><button class="btn btn-primary" data-ok>Posponer</button>`,
      onMount(node, close) {
        node.querySelector('[data-cancel]').onclick = close;
        node.querySelector('[data-ok]').onclick = () => {
          CRM().posponer(s.ficha, s.tipo, +node.querySelector('#p-dias').value);
          close(); toast('Listo, te aviso más adelante', 'ok'); after && after();
        };
      },
    });
  }

  /* ─────────────────────── "Qué se habló" ───────────────────────
     Todo lo registrado con todos los clientes, del más nuevo al más viejo, con
     quién lo hizo. Es la vista para el dueño: sin esto, saber qué hizo un
     vendedor implica preguntarle. Se puede filtrar por persona. */
  let filtroPor = '';
  let filtroRes = '';

  function renderContactos(box, cts, cont) {
    if (!cts.length) {
      box.innerHTML = `<div class="panel"><div class="panel-b"><div class="empty" style="padding:40px 20px">
        <div style="font-size:34px;margin-bottom:8px">📋</div>
        <b style="display:block;font-size:16px;color:var(--negro);margin-bottom:6px">Todavía no hay contactos registrados</b>
        Cada vez que alguien toque <b>WhatsApp</b> o <b>Ya lo contacté…</b> en la lista de hoy, va a quedar acá:
        con quién habló, por dónde, en qué quedaron y qué dijo el cliente.
      </div></div></div>`;
      return;
    }
    const R = CRM().RESULTADOS, T = CRM().TEMAS;
    const personas = [];
    cts.forEach((x) => { const n = x.ct.porNombre || '—'; if (personas.indexOf(n) < 0) personas.push(n); });

    box.innerHTML = `
      <div class="toolbar">
        <select id="ct-por" style="max-width:240px">
          <option value="">Todo el equipo</option>
          ${personas.map((n) => `<option value="${esc(n)}"${filtroPor === n ? ' selected' : ''}>${esc(n)}</option>`).join('')}
        </select>
        <select id="ct-resf" style="max-width:260px">
          <option value="">Todos los resultados</option>
          <option value="problema"${filtroRes === 'problema' ? ' selected' : ''}>⚠️ Críticas y problemas</option>
          ${Object.keys(R).filter((k) => k !== 'problema').map((k) => `<option value="${k}"${filtroRes === k ? ' selected' : ''}>${esc(R[k].t)}</option>`).join('')}
        </select>
        <div class="spacer"></div>
        <span class="help" id="ct-n"></span>
      </div>
      <div id="ct-temas"></div>
      <div class="panel"><div class="panel-b"><div id="ct-lista"></div></div></div>`;

    const draw = () => {
      const list = cts.filter((x) => (!filtroPor || (x.ct.porNombre || '—') === filtroPor)
        && (!filtroRes || x.ct.resultado === filtroRes)).slice(0, 200);
      box.querySelector('#ct-n').textContent = list.length + ' de ' + cts.length;
      // Con las críticas a la vista, cuántas hay de cada tema: tres quejas de la
      // entrega son un problema del reparto, no tres clientes enojados.
      const cnt = {};
      if (filtroRes === 'problema') list.forEach((x) => { const k = x.ct.tema || 'otro'; cnt[k] = (cnt[k] || 0) + 1; });
      box.querySelector('#ct-temas').innerHTML = Object.keys(cnt).length
        ? '<div class="crm-prods" style="margin-bottom:12px">' + Object.keys(cnt).sort((a, b) => cnt[b] - cnt[a])
          .map((k) => `<span class="chip crm-r-mal">${esc(T[k] || k)} <b>×${cnt[k]}</b></span>`).join('') + '</div>'
        : '';
      box.querySelector('#ct-lista').innerHTML = list.length
        ? '<div class="crm-cts">' + list.map((x) => `<div data-ficha="${esc(x.f.id)}" style="cursor:pointer">${lineaContacto(x.ct, x.f.nombre)}</div>`).join('') + '</div>'
        : '<div class="empty">No hay contactos con ese filtro.</div>';
      box.querySelectorAll('[data-ficha]').forEach((el) => el.onclick = () => fichaModal(el.dataset.ficha, () => recargar(cont)));
    };
    draw();
    box.querySelector('#ct-por').onchange = (e) => { filtroPor = e.target.value; draw(); };
    box.querySelector('#ct-resf').onchange = (e) => { filtroRes = e.target.value; draw(); };
  }

  /* ─────────────────────── "Primeras compras" ───────────────────────
     Los clientes que compraron por primera vez en los últimos 30 días y en qué
     quedó cada uno: si ya se le preguntó cómo le fue, qué contestó, si tuvo una
     crítica o si ya volvió a comprar. A los 2 días de recibido el pedido, la
     app lo pone sola en "Para hacer hoy". */
  const SEG = {
    toca: { t: 'Toca preguntarle cómo le fue', chip: 'crm-r-neu', ic: '📞' },
    escrito: { t: 'Falta anotar qué contestó', chip: 'crm-r-esp', ic: '💬' },
    critica: { t: 'Tuvo una crítica', chip: 'crm-r-mal', ic: '⚠️' },
    curso: { t: 'Su primer pedido todavía no se entregó', chip: 'crm-r-esp', ic: '📦' },
    espera: { t: 'Recién lo recibió', chip: 'crm-r-esp', ic: '⏳' },
    hablado: { t: 'Ya se habló con él', chip: 'crm-r-esp', ic: '✓' },
    gusto: { t: 'Le gustó', chip: 'crm-r-ok', ic: '😀' },
    volvio: { t: 'Ya volvió a comprar', chip: 'crm-r-ok', ic: '🔁' },
  };

  function renderNuevos(box, nuevos, cont) {
    if (!nuevos.length) {
      box.innerHTML = `<div class="panel"><div class="panel-b"><div class="empty" style="padding:40px 20px">
        <div style="font-size:34px;margin-bottom:8px">🆕</div>
        <b style="display:block;font-size:16px;color:var(--negro);margin-bottom:6px">No hay clientes nuevos en los últimos ${CRM().NUEVO_DIAS} días</b>
        Cuando alguien compre por primera vez va a aparecer acá, y a los ${CRM().PRIMERA_DESDE} días de recibir el pedido la app te avisa para preguntarle cómo le fue.
      </div></div></div>`;
      return;
    }
    const cuenta = (e) => nuevos.filter((x) => x.seg.estado === e).length;
    const volvieron = nuevos.filter((x) => x.seg.volvio).length;
    const n = nuevos.length;

    box.innerHTML = `
      <div class="note">Clientes que compraron <b>por primera vez</b> en los últimos ${CRM().NUEVO_DIAS} días. A los <b>${CRM().PRIMERA_DESDE} días de recibir el pedido</b> la app te lo pone en “Para hacer hoy” para preguntarle cómo le fue. Lo que conteste —y si tuvo alguna crítica— anotalo con <b>✍️ Anotar cómo le fue</b>.</div>
      <div class="crm-prods" style="margin-bottom:16px">
        <span class="chip crm-t-none">🆕 ${n} cliente${n === 1 ? '' : 's'} nuevo${n === 1 ? '' : 's'}</span>
        ${cuenta('toca') ? `<span class="chip crm-r-neu">📞 ${cuenta('toca')} para preguntar</span>` : ''}
        ${cuenta('escrito') ? `<span class="chip crm-r-esp">💬 ${cuenta('escrito')} sin anotar la respuesta</span>` : ''}
        ${cuenta('gusto') ? `<span class="chip crm-r-ok">😀 ${cuenta('gusto')} le gustó</span>` : ''}
        ${cuenta('critica') ? `<span class="chip crm-r-mal">⚠️ ${cuenta('critica')} con crítica</span>` : ''}
        ${volvieron ? `<span class="chip crm-r-ok">🔁 ${volvieron} ya volvi${volvieron === 1 ? 'ó' : 'eron'} a comprar</span>` : ''}
      </div>
      <div style="display:flex;justify-content:flex-end;margin-bottom:8px">${btnOrden()}</div>
      <div class="crm-sugs">${nuevos.map((x, i) => tarjetaNuevo(x, i)).join('')}</div>`;
    wireOrden(box, cont);

    box.querySelectorAll('[data-nv]').forEach((el) => {
      const x = nuevos[+el.dataset.nv];
      const q = (sel) => el.querySelector(sel);
      const bw = q('[data-wsp]'); if (bw) bw.onclick = () => mensajeModal(CRM().sugPrimera(x.ficha, x.seg), () => recargar(cont));
      const bc = q('[data-ct]'); if (bc) bc.onclick = () => contactoModal(x.ficha, CRM().sugPrimera(x.ficha, x.seg), () => recargar(cont));
      const bf = q('[data-ficha]'); if (bf) bf.onclick = () => fichaModal(x.ficha.id, () => recargar(cont));
      const bn = q('[data-noc]'); if (bn) bn.onclick = () => noContactar(x.ficha, () => recargar(cont));
    });
  }

  function tarjetaNuevo(x, i) {
    const f = x.ficha, s = x.seg;
    const e = SEG[s.estado] || SEG.hablado;
    const R = CRM().RESULTADOS, T = CRM().TEMAS;
    const tel = f.telefono && GDO.Wpp.tieneTel(f.telefono);
    const p = s.primera;

    // El estado, con el dato concreto de cada caso.
    let det = e.t;
    if (s.estado === 'hablado' && s.contacto) det = (R[s.contacto.resultado] || {}).t || e.t;
    if (s.estado === 'escrito' && s.contacto) det = 'Le escribiste el ' + fmtD(s.contacto.ts) + ' · falta anotar qué contestó';
    if (s.estado === 'espera') {
      det = 'Lo recibió ' + (s.dias === 0 ? 'hoy' : 'ayer') + ' · le preguntás el '
        + CRM().DIAS[new Date(s.ts + CRM().PRIMERA_DESDE * 86400000).getDay()];
    }

    const prods = p ? (p.items || []).map((it) => (GDO.Lista ? GDO.Lista.nombreItem(it) : (it.producto || it.nombre || '')))
      .filter(Boolean).slice(0, 3).join(', ') : '';
    const op = s.opinion;
    const mal = op && op.resultado === 'problema';
    const tema = mal && op.tema ? '<b>' + esc(T[op.tema] || '') + '</b>' : '';

    return `
      <div class="crm-sug prio-${s.estado === 'toca' || s.estado === 'critica' ? 'media' : 'baja'}" data-nv="${i}">
        <div class="crm-sug-ic">${e.ic}</div>
        <div class="crm-sug-tx">
          <div class="crm-sug-h">
            <b>${esc(f.nombre)}</b>
            <span class="chip ${e.chip}">${esc(det)}</span>
            ${s.volvio && s.estado !== 'volvio' ? '<span class="chip crm-r-ok">🔁 Ya volvió</span>' : ''}
          </div>
          <div class="crm-sug-m">Primera compra: <b>${s.ts ? fmtD(s.ts) : 'en curso'}</b> · ${p && GDO.UI.esRetiro(p) ? '🏪 retiro' : '🚚 envío'}${prods ? ' · ' + esc(prods) : ''}</div>
          ${op && op.nota ? `<div class="crm-op ${mal ? 'mal' : 'ok'}">${tema ? tema + ': ' : ''}“${esc(op.nota)}”</div>`
            : (tema ? `<div class="crm-op mal">${tema}</div>` : '')}
        </div>
        <div class="crm-sug-ac">
          ${s.ts ? `<button class="btn ${s.estado === 'toca' ? 'btn-verde' : 'btn-ghost'} btn-sm" data-wsp>${!tel ? '📵 Corregir teléfono' : (s.estado === 'toca' ? '💬 Preguntarle por WhatsApp' : '💬 Volver a escribirle')}</button>` : ''}
          ${s.ts ? `<button class="btn ${s.estado === 'escrito' ? 'btn-primary' : 'btn-ghost'} btn-sm" data-ct>✍️ ${s.estado === 'escrito' ? 'Anotar qué contestó' : 'Anotar cómo le fue'}</button>` : ''}
          <button class="btn btn-ghost btn-sm" data-ficha>Ver ficha</button>
          <button class="btn btn-ghost btn-sm" data-noc>🚫 No volver a contactar</button>
        </div>
      </div>`;
  }

  /* ───────────────────── "Todos los clientes" ───────────────────── */

  function renderLista(box, fichas, cont) {
    box.innerHTML = `
      <div class="toolbar">
        <input type="search" id="cl-q" placeholder="Buscar por nombre, teléfono o dirección…" value="${esc(filtro)}"/>
        <select id="cl-grupo" style="max-width:230px">
          <option value="">Todos los clientes</option>
          ${Object.keys(GRUPOS).map((k) => `<option value="${k}"${filtroGrupo === k ? ' selected' : ''}>${GRUPOS[k].t}</option>`).join('')}
        </select>
        <select id="cl-tipo" style="max-width:200px">
          <option value="">Todos los tipos</option>
          <option value="revendedor">Revendedor</option>
          <option value="volumen">Consumidor volumen</option>
          <option value="plumanegra">Pluma Negra</option>
          <option value="_sin">Sin clasificar</option>
        </select>
        <div class="spacer"></div>
        <span class="help" id="cl-n"></span>
      </div>
      <div class="panel"><div class="panel-b flush"><div id="cl-tabla"></div></div></div>`;

    const sel = box.querySelector('#cl-tipo');
    sel.value = filtroTipo;

    const draw = () => {
      const q = CRM().norm(filtro);
      const qDig = String(filtro || '').replace(/\D/g, '');
      const list = fichas.filter((f) => {
        if (filtroGrupo && !GRUPOS[filtroGrupo].f(f)) return false;
        if (filtroTipo === '_sin' && f.tipo) return false;
        if (filtroTipo && filtroTipo !== '_sin' && f.tipo !== filtroTipo) return false;
        if (!q) return true;
        const texto = CRM().norm(f.nombre + ' ' + f.direccion + ' ' + f.localidad);
        if (texto.indexOf(q) >= 0) return true;
        // Buscar por teléfono: comparamos solo dígitos, así da igual cómo esté escrito.
        return qDig.length >= 3 && String(f.telefono || '').replace(/\D/g, '').indexOf(qDig) >= 0;
      });
      const val = { nombre: (f) => CRM().norm(f.nombre), compras: (f) => f.nCompras || 0, ritmo: (f) => f.ritmo,
        ultima: (f) => f.ultima, total: (f) => f.total || 0 }[ordCol];
      list.sort((a, b) => {
        const x = val(a), y = val(b);
        if (x == null || y == null) return (x == null ? 1 : 0) - (y == null ? 1 : 0);   // sin dato: al final
        const c = typeof x === 'string' ? x.localeCompare(y, 'es') : x - y;
        return ordAsc ? c : -c;
      });
      const th = (col, txt) => `<th data-ord="${col}" style="cursor:pointer;user-select:none;white-space:nowrap" title="Ordenar por esta columna">${txt} ${
        ordCol === col ? (ordAsc ? '▲' : '▼') : '<span style="opacity:.3">↕</span>'}</th>`;
      box.querySelector('#cl-n').textContent = list.length + ' de ' + fichas.length;
      box.querySelector('#cl-tabla').innerHTML = list.length ? `<table><thead><tr>
          ${th('nombre', 'Cliente')}<th>Tipo</th>${th('compras', 'Compras')}${th('ritmo', 'Ritmo')}${th('ultima', 'Última')}${th('total', 'Total')}<th></th>
        </tr></thead><tbody>
        ${list.map((f) => {
          const alerta = CRM().dormido(f);
          return `<tr data-f="${esc(f.id)}" style="cursor:pointer">
            <td><b>${esc(f.nombre)}</b>${f.socio ? ' ⭐' : ''}${f.pausado ? ' <span title="No volver a contactar">🚫</span>' : ''}<div class="small">${esc(f.direccion || 'Sin dirección')}</div></td>
            <td><span class="chip ${f.tipoChip}">${esc(f.tipoLabel)}</span></td>
            <td>${f.nCompras}</td>
            <td>${f.ritmo != null ? 'cada ' + f.ritmo + ' d' : '<span class="help">—</span>'}</td>
            <td class="${alerta ? 'crm-alerta' : ''}">${fmtD(f.ultima)}${f.diasDesde != null ? '<div class="small">hace ' + f.diasDesde + ' d</div>' : ''}</td>
            <td>${f.total ? fmtM(f.total) : '<span class="help">—</span>'}</td>
            <td style="text-align:right"><button class="btn btn-ghost btn-sm" data-ver="${esc(f.id)}">Ficha</button></td>
          </tr>`;
        }).join('')}
        </tbody></table>` : '<div class="empty">No hay clientes que coincidan con la búsqueda.</div>';

      box.querySelectorAll('[data-f]').forEach((tr) => tr.onclick = () => fichaModal(tr.dataset.f, () => recargar(cont)));
      // Tocar una columna ordena por ella; tocarla de nuevo da vuelta el orden. El nombre arranca
      // A-Z; las demás, de mayor a menor (la última compra más nueva, el que más compró).
      box.querySelectorAll('[data-ord]').forEach((h) => h.onclick = () => {
        if (ordCol === h.dataset.ord) ordAsc = !ordAsc; else { ordCol = h.dataset.ord; ordAsc = ordCol === 'nombre'; }
        draw();
      });
    };
    draw();

    const inp = box.querySelector('#cl-q');
    inp.oninput = () => { filtro = inp.value; draw(); };
    sel.onchange = () => { filtroTipo = sel.value; draw(); };
    // Cambiar el grupo acá también marca (o desmarca) la tarjeta de arriba.
    box.querySelector('#cl-grupo').onchange = (e) => { filtroGrupo = e.target.value; recargar(cont); };
  }

  /* ───────────────────────────── ficha ───────────────────────────── */

  // Con un filtro de vendedor puesto, las fichas se arman solo con esos pedidos
  // (y su id puede cambiar): se busca primero ahí y, si no, entre todas.
  function buscarFicha(id) {
    return CRM().fichas(alc()).filter((f) => f.id === id)[0]
      || (GDO.UI.vendedorForzado() ? null : CRM().fichas().filter((f) => f.id === id)[0]) || null;
  }

  // Códigos personales que el cliente tiene y todavía no usó: para acordarse de
  // mencionárselo (y no mandarle otro).
  function codigosSinUsar(f) {
    if (!GDO.Desc || !f.telefono) return '';
    const t8 = CRM().telKey(f.telefono);
    const suyos = GDO.Desc.todos().filter((d) => d.tipo === 'personal' && d.tel8 === t8 && GDO.Desc.estado(d) === 'activo');
    return suyos.map((d) => `<div class="note" style="margin-top:14px">🎟️ Tiene el código <b>${esc(d.id)}</b> (${esc(d.pct)}% de descuento) sin usar · ${esc(GDO.Desc.textoVence(d))}.</div>`).join('');
  }

  function fichaModal(id, after) {
    const f = buscarFicha(id);
    if (!f) { toast('No se encontró el cliente', 'err'); return; }
    const compras = f._compras.slice().reverse();
    const tel = f.telefono && GDO.Wpp.tieneTel(f.telefono);

    modal({
      title: f.nombre, width: 720,
      bodyHTML: `
        <div class="crm-ficha-kpi">
          <div><span class="n">${f.nCompras}</span><span class="l">compras entregadas</span></div>
          <div><span class="n">${f.ritmo != null ? f.ritmo + ' d' : '—'}</span><span class="l">cada</span></div>
          <div><span class="n">${f.diasDesde != null ? f.diasDesde + ' d' : '—'}</span><span class="l">desde la última</span></div>
          <div><span class="n">${f.ticket ? fmtM(f.ticket) : '—'}</span><span class="l">pedido promedio</span></div>
          <div><span class="n">${f.total ? fmtM(f.total) : '—'}</span><span class="l">total comprado</span></div>
        </div>

        ${codigosSinUsar(f)}

        ${f.nCompras ? `<div class="crm-bloque">
          <h4>Cómo recibe los pedidos</h4>
          <div class="crm-prods">
            <span class="chip chip-envio">🚚 Envío a domicilio <b>×${f.nEnvios}</b></span>
            <span class="chip chip-retiro">🏪 Retiro en sucursal <b>×${f.nRetiros}</b></span>
          </div>
          ${f.diaRetiroHabitual != null ? `<div class="help" style="margin-top:8px">Suele pasar a retirar los <b>${esc(GDO.CRM.DIAS[f.diaRetiroHabitual])}</b>: ese es el día para tenerle el pedido listo.</div>` : ''}
          ${f.nRetiros && f.ultimoRetiro ? `<div class="help" style="margin-top:4px">Último retiro: <b>${fmtD(f.ultimoRetiro)}</b>.</div>` : ''}
        </div>` : ''}

        <div class="form-grid" style="margin-top:16px">
          <div class="field"><label>Tipo de cliente</label>
            <select id="fi-tipo">
              <option value=""${!f.tipo ? ' selected' : ''}>Sin clasificar</option>
              <option value="revendedor"${f.tipo === 'revendedor' ? ' selected' : ''}>Revendedor</option>
              <option value="volumen"${f.tipo === 'volumen' ? ' selected' : ''}>Consumidor volumen</option>
              <option value="plumanegra"${f.tipo === 'plumanegra' ? ' selected' : ''}>Pluma Negra</option>
            </select>
            <span class="help">Sirve para saber qué ofrecerle: la app compara a cada cliente con los del mismo tipo.</span></div>
          <div class="field"><label>Teléfono</label><input id="fi-tel" value="${esc(f.telefono)}" placeholder="11 5555-5555"/></div>
          <div class="field col-2"><label>Dirección</label><input id="fi-dir" value="${esc(f.direccion)}" placeholder="Calle 1234, Localidad"/></div>

          <div class="field"><label>🔔 Recordarme contactarlo el</label>
            <input id="fi-rfec" type="date" value="${esc(f.recordatorio ? f.recordatorio.fecha : '')}"/>
            <div style="display:flex;gap:6px;margin-top:6px;flex-wrap:wrap">
              <button class="btn btn-ghost btn-sm" data-rec="0" type="button">Hoy</button>
              <button class="btn btn-ghost btn-sm" data-rec="7" type="button">En 1 semana</button>
              <button class="btn btn-ghost btn-sm" data-rec="30" type="button">En 1 mes</button>
            </div></div>
          <div class="field"><label>Motivo del recordatorio</label>
            <input id="fi-rmot" value="${esc(f.recordatorio ? (f.recordatorio.motivo || '') : '')}" placeholder="Ej: pasarle precio de 50 kg de milanesa"/></div>

          <div class="field col-2"><label>Notas del cliente</label>
            <textarea id="fi-notas" rows="3" placeholder="Lo que conviene recordar: quién atiende, cómo paga, qué le importa, acuerdos…">${esc(f.notas)}</textarea></div>

          <div class="field col-2">
            <label style="display:flex;align-items:center;gap:8px;font-weight:600">
              <input type="checkbox" id="fi-pausa" ${f.pausado ? 'checked' : ''} style="width:auto;margin:0"/>
              🚫 No volver a contactar a este cliente
            </label>
            <span class="help">Para clientes que ya no compran o que atiende otra persona. Sigue apareciendo en la lista, pero no en “Para hacer hoy”.</span></div>
        </div>

        ${(f.alias.length > 1 || f.telefonos.length > 1 || f.direcciones.length > 1) ? `
        <div class="crm-bloque">
          <h4>Cómo se unificó</h4>
          <div class="help" style="margin-bottom:8px">Esta ficha junta <b>${f.pedidos.length} pedidos</b> que estaban cargados con datos distintos. La app los reconoció por el teléfono, la dirección o el nombre.</div>
          ${f.alias.length > 1 ? `<div class="crm-union"><b>Nombres:</b> ${f.alias.map((x) => '<span>' + esc(x) + '</span>').join('')}</div>` : ''}
          ${f.telefonos.length > 1 ? `<div class="crm-union"><b>Teléfonos:</b> ${f.telefonos.map((x) => '<span>' + esc(x) + '</span>').join('')}</div>` : ''}
          ${f.direcciones.length > 1 ? `<div class="crm-union"><b>Direcciones:</b> ${f.direcciones.map((x) => '<span>' + esc(x) + '</span>').join('')}</div>` : ''}
        </div>` : ''}

        ${f.productos.length ? `
        <div class="crm-bloque">
          <h4>Qué compra</h4>
          <div class="crm-prods">${f.productos.slice(0, 12).map((p) => `
            <span class="crm-prod${f.habituales.indexOf(p) >= 0 ? ' hab' : ''}" title="En ${p.n} de sus ${f.nCompras} compras">${esc(p.nombre)} <b>×${p.n}</b></span>`).join('')}</div>
          <div class="help" style="margin-top:8px">En <b>naranja</b>, lo que lleva siempre: eso es lo que hay que ofrecerle sin preguntar.</div>
        </div>` : ''}

        <div class="crm-bloque">
          <h4>Contactos (${f.contactos.length})</h4>
          ${f.contactos.length
            ? '<div class="crm-cts">' + f.contactos.slice(0, 25).map((ct) => lineaContacto(ct)).join('') + '</div>'
            : '<div class="help">Todavía no se registró ningún contacto con este cliente.</div>'}
          <button class="btn btn-ghost btn-sm" data-ct style="margin-top:10px">+ Registrar un contacto</button>
        </div>

        ${f.enCurso.length ? `<div class="crm-bloque">
          <h4>En curso (${f.enCurso.length})</h4>
          <div class="help" style="margin-bottom:8px">Todavía <b>no cuentan como compra</b>: entran al historial cuando se entregan o se retiran.</div>
          <table class="crm-hist"><tbody>${f.enCurso.map((p) => `
            <tr data-ped="${esc(p.id)}" style="cursor:pointer">
              <td style="white-space:nowrap">${p.fechaEntrega ? fmtFecha(p.fechaEntrega) : 'A asignar'}<div class="small muted">${GDO.UI.esRetiro(p) ? '🏪 retiro' : '🚚 envío'}</div></td>
              <td>${esc((p.items || []).map((i) => (i.cantidad || 1) + ' ' + (GDO.Lista ? GDO.Lista.nombreItem(i) : (i.producto || i.nombre || ''))).join(', ')) || '<span class="help">Sin detalle</span>'}</td>
              <td style="white-space:nowrap;text-align:right">${GDO.CRM.montoDe(p) ? fmtM(GDO.CRM.montoDe(p)) : ''}</td>
              <td>${GDO.UI.estadoChip(p)}</td>
            </tr>`).join('')}</tbody></table>
        </div>` : ''}

        <div class="crm-bloque">
          <h4>Compras entregadas (${compras.length})</h4>
          ${compras.length ? `<table class="crm-hist"><tbody>${compras.slice(0, 30).map((c) => `
            <tr data-ped="${esc(c.p.id)}" style="cursor:pointer">
              <td style="white-space:nowrap">${fmtD(c.ts)}<div class="small muted">${GDO.UI.esRetiro(c.p) ? '🏪 retiro' : '🚚 envío'}</div></td>
              <td>${esc((c.p.items || []).map((i) => (i.cantidad || 1) + ' ' + (GDO.Lista ? GDO.Lista.nombreItem(i) : (i.producto || i.nombre || ''))).join(', ')) || '<span class="help">Sin detalle</span>'}</td>
              <td style="white-space:nowrap;text-align:right">${GDO.CRM.montoDe(c.p) ? fmtM(GDO.CRM.montoDe(c.p)) : ''}</td>
              <td>${GDO.UI.estadoChip(c.p)}</td>
            </tr>`).join('')}</tbody></table>` : '<div class="empty">Todavía no tiene compras entregadas.</div>'}
        </div>`,
      footHTML: `
        ${tel ? '<button class="btn btn-verde" data-wsp>💬 WhatsApp</button>' : ''}
        ${GDO.Views.ofrecerDescuento ? '<button class="btn btn-primary" data-desc>🎁 Descuento</button>' : ''}
        <button class="btn btn-dark" data-nuevo>+ Nuevo pedido</button>
        <button class="btn btn-ghost" data-unir title="Si el mismo cliente quedó dividido en dos fichas">🔗 Unir</button>
        <div class="spacer" style="flex:1"></div>
        <button class="btn btn-ghost" data-cancel>Cerrar</button>
        <button class="btn btn-primary" data-save>Guardar</button>`,
      onMount(node, close) {
        node.querySelectorAll('[data-rec]').forEach((b) => b.onclick = () => {
          node.querySelector('#fi-rfec').value = +b.dataset.rec === 0 ? hoyISO() : enDias(+b.dataset.rec);
        });
        node.querySelectorAll('[data-ped]').forEach((tr) => tr.onclick = () => {
          close(); GDO.pedidoModal(tr.dataset.ped, () => { after && after(); });
        });

        const bw = node.querySelector('[data-wsp]');
        if (bw) bw.onclick = () => {
          close();
          mensajeModal({ ficha: f, tipo: 'manual', titulo: 'Mensaje', motivo: 'Contacto directo desde la ficha', msg: 'Hola ' + (f.nombre.split(' ')[0] || '') + '! ' }, after);
        };

        node.querySelector('[data-nuevo]').onclick = () => {
          close();
          GDO.pedidoModal(null, () => { after && after(); }, {
            cliente: f.nombre, direccion: f.direccion, localidad: f.localidad,
            entrecalles: f.entrecalles, telefono: f.telefono,
            especificaciones: f.notas || '',
          });
        };

        node.querySelector('[data-unir]').onclick = () => { close(); unirModal(f, after); };
        const bdz = node.querySelector('[data-desc]');
        if (bdz) bdz.onclick = () => { close(); GDO.Views.ofrecerDescuento(f, after); };
        node.querySelector('[data-ct]').onclick = () => { close(); contactoModal(f, null, after); };

        node.querySelector('[data-cancel]').onclick = close;
        node.querySelector('[data-save]').onclick = () => {
          const rfec = node.querySelector('#fi-rfec').value;
          const rmot = node.querySelector('#fi-rmot').value.trim();
          CRM().guardar(f, {
            tipo: node.querySelector('#fi-tipo').value,
            telefono: node.querySelector('#fi-tel').value.trim(),
            direccion: node.querySelector('#fi-dir').value.trim(),
            notas: node.querySelector('#fi-notas').value.trim(),
            pausado: node.querySelector('#fi-pausa').checked,
            recordatorio: rfec ? { fecha: rfec, motivo: rmot } : null,
          });
          toast('Ficha guardada', 'ok');
          close(); after && after();
        };
      },
    });
  }
  GDO.Views.fichaClienteModal = fichaModal;

  /* REGISTRAR CONTACTO. Lo importante acá es que sea corto: dos listas y un
     campo de texto. Si registrar lleva más de 15 segundos, nadie registra nada
     y el CRM se vuelve mentira. Queda guardado quién habló, por dónde, en qué
     quedó y si hay que volver a llamarlo. */
  function contactoModal(f, sug, after) {
    const C = CRM().CANALES, R = CRM().RESULTADOS, T = CRM().TEMAS;
    const canalPorDefecto = (f.telefono && GDO.Wpp.tieneTel(f.telefono)) ? 'whatsapp' : 'llamada';
    // Después de la PRIMERA compra lo que se anota es la opinión: qué le pareció
    // y, si tuvo una crítica, sobre qué fue.
    const opinion = !!(sug && sug.tipo === 'primera');
    modal({
      title: opinion ? '¿Cómo le fue a ' + f.nombre + '?' : 'Contacto con ' + f.nombre, width: 520,
      bodyHTML: `
        ${opinion ? `<div class="note" style="margin-bottom:14px">${esc(sug.motivo)}</div>`
          : (sug && sug.titulo ? `<div class="note" style="margin-bottom:14px">Lo tenías en la lista por: <b>${esc(sug.titulo)}</b> — ${esc(sug.motivo)}</div>` : '')}
        <div class="form-grid">
          <div class="field"><label>¿Por dónde lo contactaste?</label>
            <select id="ct-canal">${Object.keys(C).map((k) => `<option value="${k}"${k === canalPorDefecto ? ' selected' : ''}>${C[k]}</option>`).join('')}</select></div>
          <div class="field"><label>${opinion ? '¿Qué le pareció el pedido?' : '¿En qué quedaron?'}</label>
            <select id="ct-res">${Object.keys(R).map((k) => `<option value="${k}"${k === (opinion ? 'gusto' : 'pide') ? ' selected' : ''}>${esc(R[k].t)}</option>`).join('')}</select></div>
          <div class="field col-2" id="ct-tema-box"><label>¿Sobre qué fue la crítica?</label>
            <select id="ct-tema">${Object.keys(T).map((k) => `<option value="${k}">${esc(T[k])}</option>`).join('')}</select></div>
          <div class="field col-2"><label>¿Qué te dijo?</label>
            <textarea id="ct-nota" rows="3" placeholder="${opinion
              ? 'Ej: le encantó la suprema · el pollo vino con mucha agua · el pedido llegó tarde'
              : 'Ej: está con stock hasta el jueves · pidió precio por 20 kg · se quejó de que la milanesa vino chica'}"></textarea></div>
          <div class="field"><label>¿Hay que volver a contactarlo?</label>
            <input id="ct-prox" type="date" value=""/>
            <div style="display:flex;gap:6px;margin-top:6px;flex-wrap:wrap">
              <button class="btn btn-ghost btn-sm" data-prox="3" type="button">En 3 días</button>
              <button class="btn btn-ghost btn-sm" data-prox="7" type="button">En 1 semana</button>
              <button class="btn btn-ghost btn-sm" data-prox="" type="button">No hace falta</button>
            </div></div>
          <div class="field"><label>¿Para qué? (opcional)</label>
            <input id="ct-motivo" placeholder="Ej: pasarle el precio de la milanesa"/></div>
        </div>
        <div class="help" id="ct-aviso" style="margin-top:10px"></div>`,
      footHTML: `<button class="btn btn-ghost" data-cancel>Cancelar</button><button class="btn btn-primary" data-save>Guardar contacto</button>`,
      onMount(node, close) {
        const res = node.querySelector('#ct-res');
        const aviso = node.querySelector('#ct-aviso');
        const temaBox = node.querySelector('#ct-tema-box');
        const refresh = () => {
          temaBox.style.display = res.value === 'problema' ? '' : 'none';
          aviso.innerHTML = res.value === 'nocompra'
            ? '⚠️ Al guardar, este cliente <b>deja de aparecer</b> en la lista de contactos. Se puede volver a activar desde su ficha.'
            : (res.value === 'problema'
              ? '⚠️ Queda anotada como <b>crítica</b>. Las ves todas juntas en <b>Qué se habló</b> → “Críticas y problemas”.'
              : 'Si no ponés fecha, la app lo vuelve a proponer sola cuando le toque el próximo pedido.');
        };
        res.onchange = refresh; refresh();
        node.querySelectorAll('[data-prox]').forEach((b) => b.onclick = () => {
          node.querySelector('#ct-prox').value = b.dataset.prox ? enDias(+b.dataset.prox) : '';
        });
        node.querySelector('[data-cancel]').onclick = close;
        node.querySelector('[data-save]').onclick = () => {
          CRM().registrarContacto(f, {
            canal: node.querySelector('#ct-canal').value,
            resultado: res.value,
            tema: res.value === 'problema' ? node.querySelector('#ct-tema').value : '',
            nota: node.querySelector('#ct-nota').value.trim(),
            proximo: node.querySelector('#ct-prox').value,
            motivoProximo: node.querySelector('#ct-motivo').value.trim(),
            motivoAviso: sug ? sug.titulo : '',
          }, sug ? sug.tipo : 'manual');
          toast('Contacto registrado ✓', 'ok');
          close(); after && after();
        };
      },
    });
  }

  // Una línea del historial de contactos (se usa en la ficha y en la pestaña Contactos).
  function lineaContacto(ct, nombreCliente) {
    const C = CRM().CANALES, R = CRM().RESULTADOS;
    const r = R[ct.resultado] || { t: ct.resultado, chip: 'crm-r-neu' };
    return `<div class="crm-ct">
      <div class="crm-ct-h">
        ${nombreCliente ? '<b>' + esc(nombreCliente) + '</b> · ' : ''}
        <span class="crm-ct-f">${fmtD(ct.ts)}</span>
        <span class="chip ${r.chip}">${esc(r.t)}</span>
        ${ct.resultado === 'problema' && ct.tema ? '<span class="crm-ct-c">sobre: ' + esc(CRM().TEMAS[ct.tema] || ct.tema) + '</span>' : ''}
        <span class="crm-ct-c">${C[ct.canal] || esc(ct.canal)}</span>
        ${ct.porNombre ? '<span class="crm-ct-p">por ' + esc(String(ct.porNombre).split(' ')[0]) + '</span>' : ''}
      </div>
      ${ct.nota ? '<div class="crm-ct-n">' + esc(ct.nota) + '</div>' : ''}
    </div>`;
  }

  /* Posibles duplicados: pares de fichas que serían el mismo cliente. La app NO los
     une sola (unir mal es peor que no unir), pero los muestra lado a lado para
     decidir en un toque. Es la causa más común de "este cliente volvió a comprar y
     me aparece con una sola compra". */
  function duplicadosModal(pares, after) {
    const fila = (p, i) => `
      <div class="crm-dup" data-par="${i}">
        <div class="crm-dup-m">${esc(p.motivo)}</div>
        <div class="crm-dup-c">
          <div class="crm-dup-f">
            <b>${esc(p.a.nombre)}</b>
            <span>${p.a.nCompras} compra${p.a.nCompras === 1 ? '' : 's'}${p.a.ultima ? ' · última ' + fmtD(p.a.ultima) : ''}</span>
            <span>${esc(p.a.telefono || 'sin teléfono')}</span>
            <span>${esc(p.a.direccion || 'sin dirección')}</span>
          </div>
          <div class="crm-dup-x">+</div>
          <div class="crm-dup-f">
            <b>${esc(p.b.nombre)}</b>
            <span>${p.b.nCompras} compra${p.b.nCompras === 1 ? '' : 's'}${p.b.ultima ? ' · última ' + fmtD(p.b.ultima) : ''}</span>
            <span>${esc(p.b.telefono || 'sin teléfono')}</span>
            <span>${esc(p.b.direccion || 'sin dirección')}</span>
          </div>
        </div>
        <div class="crm-dup-a">
          <button class="btn btn-primary btn-sm" data-unir>🔗 Es el mismo · unir</button>
          <button class="btn btn-ghost btn-sm" data-no>Son distintos</button>
        </div>
      </div>`;

    modal({
      title: '¿Son el mismo cliente?', width: 660,
      bodyHTML: `
        <div class="note">La app une sola a los clientes cuando comparten teléfono, dirección o nombre, pero <b>nunca junta dos teléfonos distintos</b> — si no, mezclaría vecinos del mismo edificio. Estos quedaron separados por eso. Miralos y decidí vos.</div>
        <div id="dup-lista">${pares.map(fila).join('')}</div>`,
      footHTML: `<button class="btn btn-ghost" data-cancel>Cerrar</button>`,
      onMount(node, close) {
        node.querySelector('[data-cancel]').onclick = close;
        node.querySelectorAll('[data-par]').forEach((el) => {
          const p = pares[+el.dataset.par];
          el.querySelector('[data-unir]').onclick = () => {
            CRM().unir(p.a, p.b);
            el.innerHTML = '<div class="crm-dup-ok">✓ Unidos: <b>' + esc(p.a.nombre) + '</b> — ahora tiene ' + (p.a.nCompras + p.b.nCompras) + ' compras</div>';
            toast('Fichas unidas ✓', 'ok');
            after && after();
          };
          // "Son distintos": queda GUARDADO en la ficha, si no la app volvía a
          // proponer el mismo par cada vez que se abría la pantalla.
          el.querySelector('[data-no]').onclick = () => {
            CRM().rechazarUnion(p.a, p.b);
            el.innerHTML = '<div class="crm-dup-ok">✓ Anotado: son clientes distintos. No te lo vuelve a proponer.</div>';
            after && after();
          };
        });
      },
    });
  }

  /* Pedidos sin fecha: los lista para poder completarlos de a uno (abre el pedido)
     o de una vez con "Usar la fecha de hoy" (para los que ya se entregaron y nadie
     registró cuándo). Sin fecha, un pedido no puede entrar en el historial. */
  function sinFechaModal(lista, after) {
    modal({
      title: lista.length + ' pedido' + (lista.length === 1 ? '' : 's') + ' sin fecha', width: 620,
      bodyHTML: `
        <div class="note">Estos pedidos figuran como <b>entregados</b> pero no tienen fecha de entrega ni quedó registrado cuándo se entregaron, así que la app no los puede sumar al historial del cliente.<br>
        Tocá uno para abrirlo y ponerle la fecha, o usá el botón de abajo si no importa el día exacto.</div>
        <div class="crm-unir-lista">${lista.map((p) => `
          <button class="crm-unir-item" data-ped="${esc(p.id)}">
            <b>${esc(p.cliente || 'Sin nombre')}</b>
            <span>${esc(p.direccion || 'sin dirección')} · ${esc((p.items || []).map((i) => (i.cantidad || 1) + ' ' + (GDO.Lista ? GDO.Lista.nombreItem(i) : (i.producto || i.nombre || ''))).join(', ') || 'sin detalle')}</span>
          </button>`).join('')}</div>`,
      footHTML: `<button class="btn btn-ghost" data-cancel>Cerrar</button><button class="btn btn-primary" data-todos>Ponerles la fecha de hoy</button>`,
      onMount(node, close) {
        node.querySelectorAll('[data-ped]').forEach((b) => b.onclick = () => {
          close(); GDO.pedidoModal(b.dataset.ped, () => { after && after(); });
        });
        node.querySelector('[data-cancel]').onclick = close;
        node.querySelector('[data-todos]').onclick = () => {
          confirmDlg(
            'Se le va a poner la fecha de HOY a los ' + lista.length + ' pedidos. Es una fecha aproximada: sirve para que entren al historial, pero el ritmo de compra de esos clientes va a quedar distorsionado. ¿Seguimos?',
            () => {
              const hoy = hoyISO();
              lista.forEach((p) => Store.upsertPedido({ id: p.id, fechaEntrega: hoy }));
              close(); toast(lista.length + ' pedidos fechados ✓', 'ok'); after && after();
            }, 'Poner fecha de hoy', 'btn-primary');
        };
      },
    });
  }

  /* Unir dos fichas a mano. La app une sola cuando dos pedidos comparten teléfono,
     dirección o nombre, pero nunca junta dos teléfonos distintos (para no mezclar
     dos vecinos del mismo edificio). Cuando SÍ es la misma persona con dos números
     —se cambió de celular, tiene el del local y el personal— se une desde acá. */
  function unirModal(f, after) {
    const otras = CRM().fichas().filter((x) => x.id !== f.id);
    modal({
      title: 'Unir ' + f.nombre + ' con otra ficha', width: 560,
      bodyHTML: `
        <div class="note">Elegí la ficha que en realidad es <b>el mismo cliente</b>. Se juntan los dos historiales en uno solo y la unión queda guardada para siempre (aunque tengan teléfonos distintos).</div>
        <div class="field"><input type="search" id="un-q" placeholder="Buscar por nombre, teléfono o dirección…"/></div>
        <div id="un-lista" class="crm-unir-lista"></div>`,
      footHTML: `<button class="btn btn-ghost" data-cancel>Cancelar</button>`,
      onMount(node, close) {
        const lista = node.querySelector('#un-lista');
        const draw = (q) => {
          const nq = CRM().norm(q || '');
          const dig = String(q || '').replace(/\D/g, '');
          const vis = otras.filter((x) => {
            if (!nq) return true;
            if (CRM().norm(x.nombre + ' ' + x.direccion).indexOf(nq) >= 0) return true;
            return dig.length >= 3 && String(x.telefono || '').replace(/\D/g, '').indexOf(dig) >= 0;
          }).slice(0, 40);
          lista.innerHTML = vis.length ? vis.map((x) => `
            <button class="crm-unir-item" data-id="${esc(x.id)}">
              <b>${esc(x.nombre)}</b>
              <span>${x.nCompras} compra${x.nCompras === 1 ? '' : 's'} · ${esc(x.telefono || 'sin teléfono')} · ${esc(x.direccion || 'sin dirección')}</span>
            </button>`).join('') : '<div class="empty">No hay otras fichas que coincidan.</div>';
          lista.querySelectorAll('[data-id]').forEach((b) => b.onclick = () => {
            const otra = otras.filter((x) => x.id === b.dataset.id)[0];
            confirmDlg(
              '¿Unir "' + f.nombre + '" con "' + otra.nombre + '"? Van a quedar como un solo cliente, con los ' + (f.nCompras + otra.nCompras) + ' pedidos juntos.',
              () => { CRM().unir(f, otra); close(); toast('Fichas unidas ✓', 'ok'); after && after(); },
              'Unir', 'btn-primary');
          });
        };
        draw('');
        node.querySelector('#un-q').oninput = (e) => draw(e.target.value);
        node.querySelector('[data-cancel]').onclick = close;
      },
    });
  }
})();
