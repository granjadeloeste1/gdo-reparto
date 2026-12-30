/* ====== Pedidos: el formulario de pedido (nuevo / editar) ======
   Salió de admin.js al partir los archivos grandes (mejora 3, dic-2026). El código es el mismo;
   lo que antes compartía por estar en el mismo archivo ahora se lo pide a GDO._adm. */
window.GDO = window.GDO || {}; GDO.Views = GDO.Views || {};
(function () {
  const { Store } = GDO;
  const { esc, h, toast, modal, confirmDlg, fmtFecha, proximoDiaFecha, diaSemanaDe, ESTADO_CHIP, ROL_CHIP,
          estadoChip, esRetiro, modalidadChip, vendedorDe, vendedorChip, linkVendedor } = GDO.UI;
  const { vendedoresConocidos, efFechaEntrega, FRANJAS, bloqueadoVend } = GDO._adm;

  /* ---- Buscador de cliente dentro del formulario de pedido ----
     Al escribir el nombre (o el teléfono) muestra los clientes que ya existen.
     Al elegir uno completa nombre, dirección, entre calles, localidad y teléfono
     con los datos EXACTOS de las compras anteriores. Eso es lo que mantiene el
     historial de cada cliente en una sola ficha en vez de partirlo en varias. */
  function montarBuscadorCliente(node) {
    const inp = node.querySelector('#f-cli');
    const box = node.querySelector('#f-cli-sug');
    const info = node.querySelector('#f-cli-info');
    if (!inp || !box || !GDO.CRM) return;

    let fichas = null;                       // se calcula una sola vez, al primer tecleo
    const cerrar = () => { box.innerHTML = ''; box.classList.remove('on'); };

    const completar = (f) => {
      inp.value = f.nombre;
      const set = (sel, v) => { const el = node.querySelector(sel); if (el && v && !el.value) el.value = v; };
      set('#f-dir', f.direccion); set('#f-loc', f.localidad);
      set('#f-ec', f.entrecalles); set('#f-tel', f.telefono);
      info.innerHTML = '✓ Cliente conocido · <b>' + f.nCompras + ' compra' + (f.nCompras === 1 ? '' : 's') + '</b>'
        + (f.ritmo != null ? ' · compra cada ' + f.ritmo + ' días' : '')
        + (f.habituales && f.habituales.length ? ' · suele llevar: ' + esc(GDO.CRM.listaProd(f.habituales)) : '');
      info.style.color = '#1d7a44';
      cerrar();
    };

    const buscar = () => {
      const q = GDO.CRM.norm(inp.value);
      const dig = inp.value.replace(/\D/g, '');
      info.innerHTML = ''; info.style.color = '';
      if (q.length < 2 && dig.length < 3) { cerrar(); return; }
      if (!fichas) fichas = GDO.CRM.fichas().filter((f) => f.pedidos.length);
      const hit = fichas.filter((f) => {
        if (dig.length >= 3 && String(f.telefono || '').replace(/\D/g, '').indexOf(dig) >= 0) return true;
        if (q.length < 2) return false;
        return (f.alias || [f.nombre]).some((n) => GDO.CRM.norm(n).indexOf(q) >= 0);
      }).slice(0, 6);
      if (!hit.length) { cerrar(); return; }
      box.innerHTML = hit.map((f, i) => `
        <button type="button" class="crm-ac-i" data-i="${i}">
          <b>${esc(f.nombre)}</b>
          <span>${f.nCompras} compra${f.nCompras === 1 ? '' : 's'} · ${esc(f.telefono || 'sin teléfono')} · ${esc(f.direccion || 'sin dirección')}</span>
        </button>`).join('');
      box.classList.add('on');
      box.querySelectorAll('[data-i]').forEach((b) => b.onclick = () => completar(hit[+b.dataset.i]));
    };

    inp.addEventListener('input', buscar);
    inp.addEventListener('focus', buscar);
    inp.addEventListener('blur', () => setTimeout(cerrar, 180));  // deja llegar el click
    const tel = node.querySelector('#f-tel');
    if (tel) tel.addEventListener('blur', () => {
      // Si cargaron el teléfono primero, avisamos si ese número ya es de alguien.
      const d = tel.value.replace(/\D/g, '');
      if (d.length < 6 || inp.value.trim()) return;
      if (!fichas) fichas = GDO.CRM.fichas().filter((f) => f.pedidos.length);
      const f = fichas.filter((x) => String(x.telefono || '').replace(/\D/g, '').indexOf(d) >= 0)[0];
      if (f) completar(f);
    });
  }

  /* ---- Buscador de producto contra la LISTA DE PRECIOS ----
     Al elegir una opción se completan nombre exacto, unidad, precio del escalón
     y kilos (si se vende por pieza). La opción queda guardada en el renglón
     (`_op`) para poder recalcular el precio cuando cambie la cantidad; `_op` NO
     se guarda en el pedido (se saca antes de grabar). */
  function montarBuscadorProducto(inp, box, items, redraw, onTotal, lista) {
    const i = +inp.dataset.itProd;
    const sug = box.querySelector('[data-it-sug="' + i + '"]');
    if (!sug || !GDO.Lista) return;
    const cerrar = () => { sug.innerHTML = ''; sug.classList.remove('on'); };

    const pintar = (lista) => {
      if (!lista.length) { cerrar(); return; }
      sug.innerHTML = lista.map((o, k) => {
        const esc2 = esc(o.nombre + (o.marca ? ' (' + o.marca + ')' : ''));
        const desde = o.tiers && o.tiers.length ? '$' + Number(o.tiers[o.tiers.length - 1].price).toLocaleString('es-AR') : '';
        return `<div class="crm-ac-it" data-k="${k}">
          <b>${esc2}</b>
          <span>por ${esc(o.unidad)}${o.kgPor ? ' de ' + o.kgPor + ' kg' : ''} · ${esc(o.seccion)}${desde ? ' · desde ' + desde : ''}</span>
        </div>`;
      }).join('');
      sug.classList.add('on');
      sug.querySelectorAll('[data-k]').forEach((el) => el.onmousedown = (ev) => {
        ev.preventDefault();
        const o = lista[+el.dataset.k];
        const it = items[i];
        // El mínimo de la lista manda (el trozado se vende por 5 kg).
        if (o.min && (Number(it.cantidad) || 0) < o.min) it.cantidad = o.min;
        const r = GDO.Lista.renglon(o, it.cantidad || 1);
        it.producto = r.producto; it.unidad = r.unidad; it.precio = r.precio; it.kg = r.kg; it.precioKg = r.precioKg;
        it._op = o;
        cerrar();
        redraw(); if (onTotal) onTotal();
      });
    };

    inp.oninput = () => {
      const it = items[i];
      it.producto = inp.value;
      it._op = null;                      // se escribió a mano: ya no es el de la lista
      const q = inp.value.trim();
      if (q.length < 2) { cerrar(); return; }
      const res = GDO.Lista.buscar(q, 8, lista());
      if (!res.length) { GDO.Lista.cargar(lista(), () => pintar(GDO.Lista.buscar(q, 8, lista()))); cerrar(); return; }
      pintar(res);
    };
    inp.onblur = () => setTimeout(cerrar, 150);
  }

  /* ---- Modal cargar / editar pedido ---- */
  function pedidoModal(id, after, prefill) {
    const p = id ? Store.pedido(id) : null;
    // Valores pre-cargados (p. ej. extraídos de una imagen) para un pedido NUEVO.
    const pf = (!p && prefill) ? prefill : {};
    const items = p ? JSON.parse(JSON.stringify(p.items || [])) : [{ producto: '', cantidad: 1 }];
    // Modalidad: envío a domicilio (lo de siempre) o retiro en sucursal. Un pedido
    // ya cargado sin el campo es de envío.
    let modIni = (p ? p.modalidad : pf.modalidad) === 'retiro' ? 'retiro' : 'envio';
    /* De qué LISTA es el pedido. Cambia dos cosas: en qué catálogo se buscan los
       productos (son listas distintas, con precios distintos) y si se cobra el
       trabajo de preparación, que es solo de la mayorista. Los pedidos que entran
       por la tienda ya lo traen (`lista`); los que se cargan a mano arrancan en
       mayorista, que es de donde viene la mayoría. */
    let listaIni = (p ? p.lista : pf.lista) === 'minorista' ? 'minorista' : 'mayorista';
    const m = modal({
      title: p ? 'Editar pedido' : 'Nuevo pedido', width: 680,
      bodyHTML: `
        <div class="form-grid">
          <div class="field col-2" style="position:relative"><label>Cliente *</label>
            <input id="f-cli" autocomplete="off" value="${esc(p ? p.cliente : (pf.cliente || ''))}" placeholder="Nombre del cliente / comercio — empezá a escribir y te lo busca"/>
            <div id="f-cli-sug" class="crm-ac"></div>
            <span class="help" id="f-cli-info"></span></div>
          ${p && (p.razonSocial || p.cuit || p.email || p.contacto) ? `<div class="field col-2"><div class="note" style="margin:0;font-size:12.5px">🏢 <b>Datos del negocio</b>${p.fantasia ? ' · ' + esc(p.fantasia) : ''}<br>
            ${p.razonSocial ? 'Razón social: <b>' + esc(p.razonSocial) + '</b> · ' : ''}${p.cuit ? 'CUIT: <b>' + esc(p.cuit) + '</b> · ' : ''}${p.email ? 'Mail: <a href="mailto:' + esc(p.email) + '">' + esc(p.email) + '</a> · ' : ''}${p.contacto ? 'Contacto: <b>' + esc(p.contacto) + '</b>' : ''}</div></div>` : ''}
          <div class="field col-2"><label>🏷️ Vendedor</label>${(() => {
            const soyV = Store.rolActivo() === 'vendedor';
            const actual = p ? (p.vendedorId || '') : (soyV ? Store.current().id : '');
            const vs = vendedoresConocidos();
            if (actual && !vs.some((v) => v.id === actual)) vs.push({ id: actual, nombre: (p && p.vendedorNombre) || 'Vendedor' });
            return `<select id="f-vend"${soyV ? ' disabled' : ''}><option value="">— Sin vendedor —</option>${vs.map((v) => `<option value="${esc(v.id)}"${v.id === actual ? ' selected' : ''}>${esc(v.nombre)}</option>`).join('')}</select>`;
          })()}
            <span class="help">Sirve para separar los pedidos y las rutas por vendedor.</span></div>
          <div class="field col-2"><label>¿Cómo lo recibe el cliente?</label>
            <div class="modsel" id="f-mod">
              <button type="button" data-mod="envio"${modIni === 'envio' ? ' class="on"' : ''}>🚚 Reparto (se lo llevamos)</button>
              <button type="button" data-mod="retiro"${modIni === 'retiro' ? ' class="on"' : ''}>🏪 Retiro en sucursal</button>
            </div>
            <span class="help" id="f-mod-help"></span></div>
          <div class="field col-2" id="f-w-dir"><label id="f-lbl-dir">Dirección de entrega *</label><input id="f-dir" value="${esc(p ? p.direccion : (pf.direccion || ''))}" placeholder="Calle 1234, Localidad"/></div>
          <div class="field col-2" id="f-w-tim"><label>Timbre / Dto / piso <span class="muted">(opcional)</span></label><input id="f-tim" maxlength="60" value="${esc(p ? (p.timbre || '') : '')}" placeholder="Ej: timbre 2, dto B, fondo"/>
            <span class="help">Va aparte de la dirección para que el mapa la encuentre. El chofer lo ve en un renglón propio.</span></div>
          <div class="field" id="f-w-loc"><label>Localidad</label><input id="f-loc" value="${esc(p ? (p.localidad || '') : (pf.localidad || ''))}" placeholder="Se completa al elegir la dirección"/></div>
          <div class="field" id="f-w-ec"><label>Entre calles</label><input id="f-ec" value="${esc(p ? p.entrecalles : (pf.entrecalles || ''))}" placeholder="Calle A y Calle B"/></div>
          <div class="field"><label>Teléfono *</label><input id="f-tel" inputmode="tel" value="${esc(p ? p.telefono : (pf.telefono || ''))}" placeholder="11 5555-5555"${p && p.telWsp ? ' readonly style="background:#f3efe9;color:#6b6259"' : ''}/>
            <span class="help">${p && p.telWsp ? '🔒 Es el WhatsApp desde el que hizo el pedido: queda fijo.' : 'El WhatsApp desde el que nos escribió, con la característica. Si es de otro país, con + adelante.'}</span></div>
          <div class="field"><label id="f-lbl-fec">Fecha de entrega</label><input id="f-fec" type="date" value="${esc(p ? efFechaEntrega(p) : '')}"/>
            <span class="help" id="f-help-fec">${p && p.diaEntrega ? 'El cliente eligió <b>' + esc(p.diaEntrega) + '</b> · agendada al próximo. ' : ''}Podés cambiarla a mano.</span></div>
          <div class="field" id="f-w-vent"><label id="f-lbl-vent">Ventana horaria</label>
            <input id="f-vent" list="f-franjas" value="${esc(p ? p.ventana : '')}" placeholder="Ej: 8 a 11 hs"/>
            <datalist id="f-franjas">${FRANJAS.map((f) => `<option value="${f}"></option>`).join('')}</datalist></div>
          <div class="field"><label>Prioridad</label>
            <select id="f-prio">
              <option value="baja"${p&&p.prioridad==='baja'?' selected':''}>Baja</option>
              <option value="normal"${!p||p.prioridad==='normal'?' selected':''}>Normal</option>
              <option value="alta"${p&&p.prioridad==='alta'?' selected':''}>Alta</option>
            </select></div>
          <div class="field"><label>Forma de pago</label>
            <select id="f-pago">
              <option value=""${!(p?p.formaPago:pf.formaPago)?' selected':''}>— Sin especificar —</option>
              <option value="Efectivo al momento de la entrega"${(p?p.formaPago:pf.formaPago)==='Efectivo al momento de la entrega'?' selected':''}>Efectivo al momento de la entrega</option>
              <option value="Transferencia previo a la entrega"${(p?p.formaPago:pf.formaPago)==='Transferencia previo a la entrega'?' selected':''}>Transferencia previo a la entrega</option>
              <option value="QR al momento de la entrega"${(p?p.formaPago:pf.formaPago)==='QR al momento de la entrega'?' selected':''}>QR al momento de la entrega</option>
            </select></div>
          <div class="field"><label>⭐ Puntos GDO (al entregar)</label>
            <input id="f-pts" type="number" min="0" inputmode="numeric" value="${esc(p && p.puntos ? p.puntos : (pf.puntos || ''))}" placeholder="Ej: 12000"/>
            ${(p && p.clienteUid) ? '<span class="help" style="color:#1e8449">🛒 Pedido de un <b>socio del GDO CLUB</b> logueado' + (p.totalEstimado ? ' · el cliente declaró un total de $' + Number(p.totalEstimado).toLocaleString('es-AR') + ' (⚠️ dato del navegador del cliente: verificá el monto REAL antes de cargar los puntos)' : '') + '. Al entregar se le acreditan estos puntos automáticamente (sin escanear).</span>' : '<span class="help">Puntos que suma el socio del Club al confirmar la entrega (el cliente escanea el QR en la puerta). Vacío = no suma.</span>'}</div>
          <div class="field" id="f-w-coord"><label>Ubicación (coordenadas o link de Google Maps)</label>
            <input id="f-coord" value="${p && p.lat != null ? esc(p.lat + ', ' + p.lng) : ''}" placeholder="Se completa sola con la dirección"/>
            <button class="btn btn-dark btn-sm" id="f-geo" type="button" style="margin-top:6px;white-space:nowrap">📍 Usar mi ubicación actual</button>
            <span class="help">Se ubica sola desde la dirección al guardar. Si no la encuentra (o querés el punto exacto): abrí <b>Google Maps</b>, mantené apretado / clic derecho en el lugar, copiá el <b>link</b> o las <b>coordenadas</b> y pegalas acá. También podés tocar “Usar mi ubicación actual” si estás en la puerta.</span></div>
          <div class="field col-2"><label>¿Con qué lista de precios?</label>
            <div class="modsel" id="f-lista">
              <button type="button" data-lista="mayorista"${listaIni === 'mayorista' ? ' class="on"' : ''}>🏪 Mayorista</button>
              <button type="button" data-lista="minorista"${listaIni === 'minorista' ? ' class="on"' : ''}>🏠 Minorista</button>
            </div>
            <span class="help" id="f-lista-help"></span></div>
          <div class="field col-2"><label>Pedido (productos)</label>
            <div id="f-items"></div>
            <datalist id="f-unidades">${(GDO.Lista ? GDO.Lista.UNIDADES : ['kg', 'unidad']).map((u) => `<option value="${u}"></option>`).join('')}</datalist>
            <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-top:6px">
              <button class="btn btn-ghost btn-sm" id="f-additem">+ Agregar producto</button>
              <span class="help" id="f-items-total"></span>
            </div>
            <span class="help" id="f-lista-estado">Escribí el producto y elegilo de la <b>lista de precios</b>: así vienen la unidad (kg, cajón, caja…) y el precio del escalón que corresponde.</span></div>
          <div class="field col-2"><label>🎟️ Código de descuento</label>
            <div id="f-desc"></div></div>
          <div class="field col-2"><label>Comentarios / especificaciones de entrega</label>
            <textarea id="f-esp" placeholder="Aclaraciones para el repartidor: a quién entregar, accesos, formas de pago, demoras habituales…">${esc(p ? GDO.UI.specSegura(p) : (pf.especificaciones || ''))}</textarea></div>
        </div>`,
      footHTML: bloqueadoVend(p)
        ? `<span class="small muted" style="margin-right:auto">🔒 Ya está en reparto: solo el administrador lo puede cambiar.</span><button class="btn btn-primary" data-cancel>Cerrar</button>`
        : `<button class="btn btn-ghost" data-cancel>Cancelar</button><button class="btn btn-primary" data-save>${p ? 'Guardar cambios' : 'Crear pedido'}</button>`,
      onMount(node, close) {
        /* BUSCADOR DE CLIENTE. Es la pieza que evita que el mismo cliente se
           cargue dos veces con el nombre escrito distinto o con otro teléfono:
           si lo elegís de la lista, el pedido queda con exactamente los mismos
           datos que los anteriores y el historial se junta solo. Además avisa
           "ya compró N veces", que es información útil al tomar el pedido. */
        montarBuscadorCliente(node);

        /* MODALIDAD. Un retiro no tiene ruta ni ventana horaria ni punto en el
           mapa: lo único que hace falta saber es QUÉ DÍA pasa el cliente a
           buscarlo. Por eso el formulario cambia de forma según lo que se elija,
           en vez de pedir siempre todo. */
        let mod = modIni;
        const pintarModo = () => {
          node.querySelectorAll('#f-mod [data-mod]').forEach((b) => b.classList.toggle('on', b.dataset.mod === mod));
          const ret = mod === 'retiro';
          // En un retiro no hay recorrido que armar (fuera el mapa), pero SÍ
          // importa la hora: es cuándo tiene que estar listo el pedido.
          const coord = node.querySelector('#f-w-coord'); if (coord) coord.style.display = ret ? 'none' : '';
          const wTim = node.querySelector('#f-w-tim'); if (wTim) wTim.style.display = ret ? 'none' : '';
          node.querySelector('#f-lbl-vent').textContent = ret ? 'Horario de retiro' : 'Ventana horaria';
          node.querySelector('#f-vent').placeholder = ret ? 'Ej: 9:30 a 10:30 hs' : 'Ej: 8 a 11 hs';
          node.querySelector('#f-lbl-dir').innerHTML = ret ? 'Dirección del cliente <span class="muted">(opcional)</span>' : 'Dirección de entrega *';
          node.querySelector('#f-dir').placeholder = ret ? 'Sirve para la ficha del cliente' : 'Calle 1234, Localidad';
          node.querySelector('#f-lbl-fec').textContent = ret ? '¿Qué día pasa a retirar?' : 'Fecha de entrega';
          node.querySelector('#f-help-fec').innerHTML = ret
            ? 'Acuña 1334, Villa Tesei · Lun a Sáb de 6:00 a 13:30. Si todavía no lo definió, dejalo vacío.'
            : ((p && p.diaEntrega) ? 'El cliente eligió <b>' + esc(p.diaEntrega) + '</b> · agendada al próximo. Podés cambiarla a mano.' : 'Podés cambiarla a mano.');
          node.querySelector('#f-mod-help').innerHTML = ret
            ? '🏪 No entra al armado de rutas: el cliente lo pasa a buscar por el local.'
            : '🚚 Entra en la lista de pedidos para armar la ruta del día. Con lista <b>mayorista</b> queda como REPARTO MAYORISTA; con lista <b>minorista</b>, como DOMICILIOS.';
        };
        node.querySelectorAll('#f-mod [data-mod]').forEach((b) => b.onclick = () => { mod = b.dataset.mod; pintarModo(); });
        pintarModo();

        /* RENGLONES DEL PEDIDO. Cada uno lleva producto, CANTIDAD y UNIDAD.
           La unidad no se adivina: sale de la lista de precios (un cajón de
           pollo se pide por cajón, la suprema fresca por kg, la congelada por
           caja de 12 kg). Al elegir el producto del buscador vienen pegados el
           nombre exacto, la unidad, el precio del escalón que corresponde a esa
           cantidad y, si se vende por pieza, los kilos. Si el producto no está
           en la lista se puede escribir a mano y elegir la unidad igual: lo que
           NO puede pasar es que quede una cantidad sin unidad, porque después en
           la comanda nadie sabe si son 20 cajones o 20 kilos. */
        /* LISTA DE PRECIOS. Al cambiarla se busca en el otro catálogo y se
           recalculan los precios (el trabajo de preparación solo lo cobra la
           mayorista). Los productos ya elegidos NO se tocan: si el operador se
           equivocó de lista, borra el renglón y lo vuelve a elegir. */
        let lista = listaIni;
        const pintarLista = () => {
          node.querySelectorAll('#f-lista [data-lista]').forEach((b) => b.classList.toggle('on', b.dataset.lista === lista));
          node.querySelector('#f-lista-help').innerHTML = lista === 'minorista'
            ? '🏠 Precios de mostrador. El corte va <b>sin cargo</b>.'
            : '🏪 Precios por mayor. La preparación (fileteado, en cubos, trozado) suma <b>$' + (GDO.Lista ? GDO.Lista.RECARGO_KG : 500) + ' el kilo</b>.';
        };
        node.querySelectorAll('#f-lista [data-lista]').forEach((b) => b.onclick = () => {
          lista = b.dataset.lista;
          pintarLista();
          if (GDO.Lista) GDO.Lista.cargar(lista);
          drawItems();
          // Pasar a mayorista invalida un código "solo venta minorista": se revisa.
          pintarDesc(); pintarTotal();
        });
        pintarLista();

        /* CÓDIGO DE DESCUENTO (la lógica está en js/descuentos.js). Lo carga el
           cliente en la tienda antes de mandar el pedido o, si no, quien toma el
           pedido acá. Se valida contra el TELÉFONO y la LISTA del pedido: uno
           de campaña vale una vez por cliente, uno personal solo para su dueño, y
           los "solo venta minorista" no valen en la mayorista. Un pedido que YA traía el
           código se juzga con la fecha en que se hizo, no con la de hoy. */
        const pedCreado = p ? (p.creado || p.ts || Date.now()) : Date.now();
        var desc = (p && p.descuento && p.descuento.codigo)
          ? { codigo: p.descuento.codigo, pct: p.descuento.pct, guardado: true } : null;
        const descBox = node.querySelector('#f-desc');
        const ctxDesc = () => ({ telefono: (p && p.telEscrito) || node.querySelector('#f-tel').value, lista: lista,
          pedidoId: p ? p.id : null, creado: pedCreado, guardado: !!(desc && desc.guardado) });
        const validarDesc = () => (desc && GDO.Desc ? GDO.Desc.validar(desc.codigo, ctxDesc()) : null);
        // El % que se aplica: el que quedó guardado en el pedido (si después se
        // edita el código, el pedido no cambia) o, si es nuevo, el del código.
        const pctDesc = (v) => ((desc && desc.guardado && desc.pct) ? desc.pct : (v && v.d ? v.d.pct : 0));
        function pintarDesc() {
          if (!descBox) return;
          if (!GDO.Desc) { descBox.innerHTML = '<span class="help">Los códigos de descuento no están disponibles.</span>'; return; }
          if (desc) {
            const v = validarDesc();
            const ok = !!(v && v.ok);
            const quien = ok ? (v.d.tipo === 'personal' ? '👤 Código personal de ' + (v.d.clienteNombre || 'este cliente') : '📣 ' + (v.d.nombre || 'Campaña')) : '';
            descBox.innerHTML = `<div class="desc-ok${ok ? (GDO.Desc.colorDe(v.d) === 'negro' ? ' negro' : '') : ' mal'}">
                <div class="desc-pct">${ok ? esc(String(pctDesc(v))) + '%' : '!'}</div>
                <div class="desc-tx"><b>${esc(desc.codigo)}</b><span>${esc(ok ? quien : (v ? v.error : ''))}</span></div>
                <button class="btn btn-ghost btn-sm" type="button" id="f-desc-x">Quitar</button>
              </div>`;
            descBox.querySelector('#f-desc-x').onclick = () => { desc = null; pintarDesc(); pintarTotal(); };
            return;
          }
          descBox.innerHTML = `<div class="desc-in">
              <input id="f-desc-cod" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="¿El cliente tiene un código? Ej: VOLVE10"/>
              <button class="btn btn-dark" type="button" id="f-desc-ap">Aplicar</button>
            </div>
            <div class="desc-msg" id="f-desc-msg"></div>
            <div class="desc-sug" id="f-desc-sug"></div>`;
          const inp = descBox.querySelector('#f-desc-cod');
          const aplicarCod = (cod) => {
            desc = { codigo: GDO.Desc.normCodigo(cod) };
            const v = validarDesc();
            if (!v.ok) {
              desc = null;
              const m = descBox.querySelector('#f-desc-msg');
              m.textContent = '⚠️ ' + v.error; m.className = 'desc-msg err';
              return;
            }
            pintarDesc(); pintarTotal();
            toast('Código ' + v.d.id + ' aplicado: ' + v.d.pct + '% de descuento', 'ok');
          };
          descBox.querySelector('#f-desc-ap').onclick = () => aplicarCod(inp.value);
          inp.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); aplicarCod(inp.value); } };
          // Si ESTE cliente tiene un código personal sin usar, se ofrece a mano.
          // Las campañas no se sugieren: se aplican solo si el cliente las pide.
          const pintarSug = () => {
            const box = descBox.querySelector('#f-desc-sug');
            if (!box) return;
            const suyos = GDO.Desc.todos().filter((d) => d.tipo === 'personal' && GDO.Desc.estado(d) === 'activo'
              && GDO.Desc.validar(d.id, ctxDesc()).ok);
            box.innerHTML = suyos.length ? '<span class="help">🎁 Este cliente tiene un código sin usar:</span>'
              + suyos.map((d) => `<button type="button" class="pers" data-cod="${esc(d.id)}">🎟️ ${esc(d.id)} · ${d.pct}%</button>`).join('') : '';
            box.querySelectorAll('[data-cod]').forEach((b) => b.onclick = () => aplicarCod(b.dataset.cod));
          };
          descBox._sug = pintarSug;
          inp.onfocus = pintarSug;
          pintarSug();
        }
        // El teléfono decide si el código vale (uso por cliente, dueño del personal).
        node.querySelector('#f-tel').addEventListener('input', () => {
          if (desc) { pintarDesc(); pintarTotal(); } else if (descBox && descBox._sug) descBox._sug();
        });
        pintarDesc();

        const itemsBox = node.querySelector('#f-items');
        const fmtP = (n) => '$' + Number(n || 0).toLocaleString('es-AR');
        const totalItems = () => items.reduce((a, it) => a + (GDO.Lista ? GDO.Lista.montoItem(it) : (Number(it.cantidad) || 0) * (Number(it.precio) || 0)), 0);
        const pintarTotal = () => {
          const t = node.querySelector('#f-items-total');
          const tot = totalItems();
          const v = validarDesc();
          if (tot && v && v.ok) {
            const a = GDO.Desc.aplicar(tot, { pct: pctDesc(v) });
            t.innerHTML = 'Subtotal ' + fmtP(a.subtotal) + ' · <span class="desc-menos">🎟️ −' + fmtP(a.monto) + ' (' + a.pct + '%)</span> · Total del pedido: <b>' + fmtP(a.total) + '</b>';
          } else {
            t.innerHTML = tot ? 'Total del pedido: <b>' + fmtP(tot) + '</b> <span class="muted">(con los precios de la lista)</span>' : '';
          }
        };
        const drawItems = () => {
          itemsBox.innerHTML = items.map((it, i) => `
            <div class="it-row" data-it-row="${i}">
              <div class="it-prod">
                <input data-it-prod="${i}" autocomplete="off" placeholder="Producto — escribí y elegí de la lista" value="${esc(it.producto)}"/>
                <div class="crm-ac" data-it-sug="${i}"></div>
              </div>
              <input data-it-cant="${i}" type="number" min="0" step="any" value="${esc(it.cantidad)}" title="Cantidad"/>
              <input data-it-uni="${i}" list="f-unidades" placeholder="unidad" value="${esc(it.unidad || '')}" title="Unidad (kg, cajón, caja…)"/>
              <input data-it-pre="${i}" type="number" min="0" step="any" value="${esc(it.precio || '')}" placeholder="$ c/u" title="Precio por unidad"/>
              <button class="btn btn-ghost btn-sm" data-it-del="${i}" title="Quitar">✕</button>
            </div>
            ${prepFila(it, i)}
            <div class="it-nota"><input data-it-nota="${i}" value="${esc(it.nota || '')}" maxlength="120" placeholder="📝 Aclaración para este producto (opcional)"/></div>
            <div class="it-sub" data-it-sub="${i}">${subItem(it)}</div>`).join('');

          itemsBox.querySelectorAll('[data-it-cant]').forEach((el) => el.oninput = () => {
            const i = +el.dataset.itCant, it = items[i];
            it.cantidad = el.value === '' ? '' : +el.value;
            recalcPrecios();
            refrescarSub(i); pintarTotal();
          });
          itemsBox.querySelectorAll('[data-it-uni]').forEach((el) => el.oninput = () => {
            items[+el.dataset.itUni].unidad = el.value.trim();
            refrescarSub(+el.dataset.itUni);
          });
          itemsBox.querySelectorAll('[data-it-pre]').forEach((el) => el.oninput = () => {
            items[+el.dataset.itPre].precio = el.value === '' ? 0 : +el.value;
            refrescarSub(+el.dataset.itPre); pintarTotal();
          });
          itemsBox.querySelectorAll('[data-it-del]').forEach((el) => el.onclick = () => {
            items.splice(+el.dataset.itDel, 1);
            if (!items.length) items.push({ producto: '', cantidad: 1 });
            drawItems(); pintarTotal();
          });
          itemsBox.querySelectorAll('[data-it-nota]').forEach((el) => el.oninput = () => {
            items[+el.dataset.itNota].nota = el.value;
          });
          // Cómo lo quiere cortado. Cambiarlo NO redibuja todo: solo se marca el
          // botón elegido, así no se pierde lo que se estaba tipeando al lado.
          itemsBox.querySelectorAll('[data-it-prep]').forEach((el) => el.onclick = () => {
            const i = +el.dataset.itPrep;
            items[i].preparacion = el.dataset.op;
            itemsBox.querySelectorAll('[data-it-prep="' + i + '"]').forEach((b) => b.classList.toggle('on', b === el));
            // Cambiar el corte cambia el precio: el trabajo se cobra aparte.
            recalcPrecios(); pintarTotal();
          });
          /* "➕ otro corte": duplica el renglón para que el mismo producto vaya
             con dos preparaciones (3 kg fileteados + 2 en cubos). Se copia el
             producto, la unidad y el PRECIO —que es el del escalón del total, no
             el de cada pedacito— y se deja la cantidad en 0 para completarla. */
          itemsBox.querySelectorAll('[data-it-partir]').forEach((el) => el.onclick = () => {
            const i = +el.dataset.itPartir, o = items[i];
            const d = GDO.Lista ? GDO.Lista.prepDe(o.producto) : null;
            const usados = items.filter((x) => x.producto === o.producto).map((x) => x.preparacion);
            const libre = d ? (d.opciones.find((x) => usados.indexOf(x) < 0) || d.opciones[0]) : '';
            items.splice(i + 1, 0, { producto: o.producto, cantidad: 0, unidad: o.unidad,
              precio: o.precio, preparacion: libre, nota: '', _op: o._op });
            drawItems(); recalcPrecios(); pintarTotal();
          });
          // `lista` va como función: el buscador tiene que leer la lista ACTUAL,
          // no la que estaba cuando se dibujó el renglón.
          itemsBox.querySelectorAll('[data-it-prod]').forEach((el) => montarBuscadorProducto(el, itemsBox, items, drawItems, pintarTotal, () => lista));
          pintarTotal();
        };
        /* Opciones de corte del producto (suprema, cuarto trasero). Son las
           MISMAS que ve el cliente en la tienda: el que toma un pedido por
           teléfono tiene que poder ofrecer exactamente lo mismo. */
        function prepFila(it, i) {
          const d = GDO.Lista ? GDO.Lista.prepDe(it.producto) : null;
          if (!d) return '';
          const sel = it.preparacion || d.opciones[0];
          if (!it.preparacion) it.preparacion = sel;
          // El "+$500" solo aparece en la mayorista: en la minorista el corte va
          // sin cargo (el precio de mostrador ya lo incluye).
          const rec = GDO.Lista.RECARGO_KG;
          const cobra = (o) => !!GDO.Lista.prepRecargo(it.producto, o, lista);
          return `<div class="it-preps"><span class="lbl">✂️ ${esc(d.titulo)}</span>${
            d.opciones.map((o) => `<button type="button" class="prepb${o === sel ? ' on' : ''}" data-it-prep="${i}" data-op="${esc(o)}" title="${cobra(o) ? 'Preparación: +$' + rec + ' por kg' : 'Sin cargo'}">${esc(o)}${cobra(o) ? ' <b>+$' + rec + '</b>' : ''}</button>`).join('')
          }<button type="button" class="btn btn-ghost btn-sm" data-it-partir="${i}" title="El cliente quiere una parte de cada forma">➕ otro corte</button></div>`;
        }
        /* Precios de todos los renglones que vinieron de la lista. El ESCALÓN se
           busca con el TOTAL DEL PRODUCTO, no con el de cada renglón: si un
           cliente pide 60 kg de suprema repartidos en 40 fileteados y 20 enteros,
           esos 60 kg pagan el escalón de 60 — repartir el pedido en dos cortes no
           puede salir más caro que pedirlo todo de una forma. */
        function recalcPrecios() {
          if (!GDO.Lista) return;
          const totales = {};
          items.forEach((x) => {
            if (!x._op) return;
            const k = x._op.nombre;
            totales[k] = (totales[k] || 0) + (Number(x.cantidad) || 0);
          });
          items.forEach((x, i) => {
            if (!x._op) return;
            const tot = totales[x._op.nombre] || 0;
            const r = GDO.Lista.renglon(x._op, Number(x.cantidad) || 0);
            x.kg = r.kg;
            // El trabajo de preparación (fileteado, en cubos, trozado) se cobra
            // $500 el kilo, igual que en la lista mayorista. El producto tal cual
            // no paga nada.
            // Por pieza la planilla cotiza el KILO; el renglón lleva el de la pieza.
            const pu = GDO.Lista.precioPorEscalon(x._op.tiers, x._op.kgPor ? tot * x._op.kgPor : tot);
            x.precio = (x._op.kgPor ? pu * x._op.kgPor : pu)
              + GDO.Lista.prepRecargo(x.producto, x.preparacion, lista);
            x.precioKg = x._op.kgPor ? pu : undefined;
            const pe = itemsBox.querySelector('[data-it-pre="' + i + '"]');
            if (pe) pe.value = x.precio || '';
            refrescarSub(i);
          });
        }
        function subItem(it) {
          const c = Number(it.cantidad) || 0;
          const uni = GDO.Lista ? GDO.Lista.etiqueta(it.unidad, c) : (it.unidad || 'unidades');
          const partes = [];
          if (c) partes.push('<b>' + c + ' ' + esc(uni) + '</b>');
          if (it.preparacion) partes.push('✂️ ' + esc(it.preparacion));
          // Los kilos solo aportan si la unidad NO es el kilo (ahí ya se dijeron).
          if (it.kg && String(it.unidad).toLowerCase() !== 'kg') partes.push(esc(it.kg) + ' kg');
          if (it.precio) {
            const st = GDO.Lista ? GDO.Lista.montoItem(it) : c * it.precio;
            partes.push(fmtP(c ? st / c : it.precio) + ' c/' + esc(it.unidad || 'un') + ' = <b>' + fmtP(st) + '</b>');
          }
          return partes.join(' · ');
        }
        function refrescarSub(i) {
          const s = itemsBox.querySelector('[data-it-sub="' + i + '"]');
          if (s) s.innerHTML = subItem(items[i]);
        }
        drawItems();
        node.querySelector('#f-additem').onclick = () => { items.push({ producto: '', cantidad: 1 }); drawItems(); };
        // Traemos la lista de precios (usa la copia guardada al instante y se
        // refresca por atrás). No bloquea nada: si no hay internet ni copia, el
        // producto se escribe a mano y la unidad se elige de la lista fija.
        if (GDO.Lista) GDO.Lista.cargar(lista);
        node.querySelector('[data-cancel]').onclick = close;

        // Acepta "lat, lng" o un link de Google Maps pegado (saca las coords).
        const coordFromInput = () => {
          const v = node.querySelector('#f-coord').value;
          if (GDO.Geo && GDO.Geo.parseLatLng) {
            const r = GDO.Geo.parseLatLng(v);
            if (r) return r;
            if (GDO.Geo.esLinkCorto && GDO.Geo.esLinkCorto(v)) { toast('Ese es un link corto de Google Maps. Abrilo, copiá el link largo (el de la barra de direcciones) o las coordenadas, y pegalo.', 'err'); return null; }
          }
          const cm = v.split(',').map((x) => parseFloat(x.trim()));
          if (cm.length === 2 && !isNaN(cm[0]) && !isNaN(cm[1])) return { lat: cm[0], lng: cm[1] };
          return null;
        };
        // ¿Las coordenadas las puso una PERSONA (GPS o pegadas)? Entonces mandan y el
        // re-chequeo automático de ubicaciones (geo.js) no las toca. Las que completa el
        // buscador de direcciones no cuentan como "a mano".
        let coordManual = !!(p && p.geoManual);
        node.querySelector('#f-coord').addEventListener('input', () => { coordManual = true; });

        // Tomar la ubicación GPS del dispositivo (ideal cuando el vendedor está
        // parado en la puerta del cliente: fija el punto exacto de entrega).
        node.querySelector('#f-geo').onclick = () => {
          const btn = node.querySelector('#f-geo');
          if (!navigator.geolocation) { toast('Este dispositivo no permite ubicación', 'err'); return; }
          const prev = btn.textContent;
          btn.disabled = true; btn.textContent = 'Ubicando…';
          navigator.geolocation.getCurrentPosition(
            (pos) => {
              btn.disabled = false; btn.textContent = prev;
              node.querySelector('#f-coord').value = pos.coords.latitude.toFixed(6) + ', ' + pos.coords.longitude.toFixed(6);
              coordManual = true;
              toast('Ubicación actual fijada ✓', 'ok');
            },
            (err) => {
              btn.disabled = false; btn.textContent = prev;
              toast(err && err.code === 1
                ? 'Permiso de ubicación denegado. Activalo para usar tu ubicación.'
                : 'No se pudo obtener tu ubicación. Probá de nuevo o cargá la dirección.', 'err');
            },
            { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
          );
        };

        if (GDO.Geo && GDO.Geo.attachAutocomplete) {
          GDO.Geo.attachAutocomplete(node.querySelector('#f-dir'), (it) => {
            if (it.lat != null) { node.querySelector('#f-coord').value = it.lat.toFixed(6) + ', ' + it.lng.toFixed(6); coordManual = false; }
            if (it.localidad) node.querySelector('#f-loc').value = it.localidad;
          }, { provincia: 'Buenos Aires', departamento: 'Hurlingham' });
        }

        // Pedido bloqueado para el vendedor: no hay botón de guardar.
        if (node.querySelector('[data-save]')) node.querySelector('[data-save]').onclick = async () => {
          const cli = node.querySelector('#f-cli').value.trim();
          const dir = node.querySelector('#f-dir').value.trim();
          const esRet = mod === 'retiro';
          if (!cli) { toast('Completá el nombre del cliente', 'err'); return; }
          if (!esRet && !dir) { toast('Completá la dirección de entrega', 'err'); return; }
          // TELÉFONO OBLIGATORIO (regla de Matias, 24-nov-2026): sin él no se le puede avisar, preguntar
          // si retiró ni reprogramar. Si no lo dio, va el número desde el que escribió por WhatsApp.
          // Un pedido viejo ya cerrado se puede corregir aunque no lo tenga.
          // Y con el formato que usan los avisos: característica y número, o + si es de otro país (30-dic-2026). El que no se tocó, queda como está.
          const telEl = node.querySelector('#f-tel');
          const telNuevo = !p || telEl.value.trim() !== String(p.telefono || '').trim();
          const telLimpio = GDO.Wpp.normalizar(telEl.value);
          if (telNuevo && telLimpio) telEl.value = telLimpio;
          const telOk = telNuevo ? !!telLimpio : telEl.value.replace(/\D/g, '').length >= 8;
          if (!telOk && !(p && ['entregado', 'no_entregado'].includes(p.estado))) {
            toast(telEl.value.trim() ? 'Revisá el teléfono: característica y número, sin el 15 (ej: 11 5000 1099 o 220 412 1136). Si es de otro país, empezá con + y el código.' : 'Falta el teléfono: poné el número desde el que nos escribió por WhatsApp.', 'err');
            node.querySelector('#f-tel').focus(); return;
          }
          // El código de descuento tiene que valer para ESTE pedido (teléfono y
          // modalidad incluidos). Si no vale, se dice por qué y no se guarda.
          const vDesc = validarDesc();
          if (vDesc && !vDesc.ok) { toast(vDesc.error + ' Quitá el código para guardar el pedido.', 'err'); return; }
          let coord = esRet ? null : coordFromInput();
          // Si se EDITÓ la dirección pero las coordenadas siguen siendo las de antes
          // (el cliente/vendedor tipeó otra dirección sin elegir una sugerencia del
          // autocompletado, o no esperó a que cargue), las coords viejas quedarían
          // pegadas a la dirección nueva y la ruta seguiría apuntando al lugar viejo.
          // En ese caso forzamos re-geocodificar. Si el usuario fijó coords a mano
          // (GPS o pegadas), NO coinciden con las viejas y se respetan.
          if (p && coord && p.lat != null && p.lng != null
              && dir.toLowerCase() !== String(p.direccion || '').toLowerCase()
              && Math.abs(coord.lat - p.lat) < 1e-6 && Math.abs(coord.lng - p.lng) < 1e-6) {
            coord = null; coordManual = false;
            node.querySelector('#f-coord').value = '';
          }
          // En un retiro no hace falta ubicar nada en el mapa: no hay recorrido.
          if (!coord && !esRet && GDO.Geo) {
            const btn = node.querySelector('[data-save]');
            const prev = btn.textContent;
            btn.disabled = true; btn.textContent = 'Ubicando…';
            coordManual = false;
            const g = await GDO.Geo.geocode(dir, node.querySelector('#f-ec').value.trim(), node.querySelector('#f-loc').value.trim());
            btn.disabled = false; btn.textContent = prev;
            if (g) { coord = { lat: g.lat, lng: g.lng }; if (g.localidad && !node.querySelector('#f-loc').value.trim()) node.querySelector('#f-loc').value = g.localidad; }
            else toast('No se pudo ubicar la dirección. El pedido se guarda, ubicalo luego con 📍.', 'err');
          }
          /* Renglones a guardar. Se saca `_op` (la opción de la lista, que solo
             servía para recalcular el precio mientras se editaba) y se guardan
             cantidad, UNIDAD, precio y kilos. La unidad es la que después deja
             que la comanda diga "20 cajones" y no un "20" a secas. */
          const clean = items.filter((i) => String(i.producto || '').trim()).map((i) => {
            const it = { producto: String(i.producto).trim(), cantidad: Number(i.cantidad) || 0 };
            if (i.unidad) it.unidad = String(i.unidad).trim();
            if (i.precio) it.precio = Number(i.precio) || 0;
            if (i.kg) it.kg = Number(i.kg) || 0;
            if (i.precioKg) it.precioKg = Number(i.precioKg) || 0;
            if (i.preparacion) it.preparacion = String(i.preparacion).trim();
            if (i.nota) it.nota = String(i.nota).trim();
            return it;
          });
          // Total del pedido con los precios de la lista: es lo que hace que
          // este pedido cuente en la facturación de Métricas (antes, un pedido
          // cargado a mano quedaba sin precio y no sumaba).
          const totalCalc = clean.reduce((a, i) => a + (GDO.Lista ? GDO.Lista.montoItem(i) : (i.cantidad || 0) * (i.precio || 0)), 0);
          // Con código: se guarda qué se descontó y el total pasa a ser lo que se
          // COBRA. Sin precios cargados no hay de qué descontar, pero el código
          // queda registrado igual (así cuenta como usado).
          let descuento = null;
          let totalFinal = totalCalc || (p ? p.totalEstimado : 0) || 0;
          if (vDesc && vDesc.ok) {
            const base = totalCalc || (p && p.descuento ? p.descuento.subtotal : 0) || 0;
            descuento = GDO.Desc.resumenPedido(Object.assign({}, vDesc.d, { pct: pctDesc(vDesc) }), base);
            if (base) totalFinal = base - descuento.monto;
          }
          const data = {
            id: p ? p.id : undefined, cliente: cli, direccion: dir, timbre: node.querySelector('#f-tim').value.trim(),
            localidad: node.querySelector('#f-loc').value.trim(),
            entrecalles: node.querySelector('#f-ec').value.trim(),
            telefono: node.querySelector('#f-tel').value.trim(),
            fechaEntrega: node.querySelector('#f-fec').value,
            ventana: node.querySelector('#f-vent').value.trim(),
            prioridad: node.querySelector('#f-prio').value,
            formaPago: node.querySelector('#f-pago').value,
            puntos: parseInt(node.querySelector('#f-pts').value, 10) || 0,
            especificaciones: node.querySelector('#f-esp').value.trim(),
            items: clean, lat: coord ? coord.lat : null, lng: coord ? coord.lng : null,
            geoManual: !!(coord && coordManual),
            modalidad: mod,
            lista: lista,
            // Solo lo pisamos si hay precios cargados: si el pedido se anotó sin
            // precios, no borramos un total que hubiera declarado el cliente.
            totalEstimado: totalFinal,
            descuento: descuento,
            creadoPor: p ? p.creadoPor : Store.current().id,
          };
          // Vendedor del pedido (para separar pedidos y rutas por vendedor).
          const fv = node.querySelector('#f-vend');
          if (fv) {
            const vid = fv.value || null;
            const vu = vid ? Store.user(vid) : null;
            data.vendedorId = vid;
            data.vendedorNombre = vid ? ((vu && vu.nombre) || (p && p.vendedorNombre) || '') : '';
          }
          // Si un pedido que YA estaba en una ruta pasa a retiro, hay que sacarlo
          // de esa ruta (si no, queda una parada fantasma). Eso lo sabe hacer
          // setModalidad, así que en ese caso guardamos por ahí.
          if (p && esRetiro(p) !== esRet) {
            delete data.id;
            Store.setModalidad(p.id, mod, data);
          } else {
            Store.upsertPedido(data);
          }
          toast(p ? 'Pedido actualizado' : 'Pedido creado', 'ok');
          close(); after && after();
        };
      },
    });
    return m;
  }
  GDO.Views.pedidoModal = pedidoModal;


  Object.assign(GDO._adm, { pedidoModal });
})();
