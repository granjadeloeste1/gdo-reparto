/* ====== GDO Reparto — LISTA DE PRECIOS ======
   La lista de precios se carga acá en vez de en la planilla. Solo administrador.

   DÓNDE SE GUARDA: Firestore, `meta/lista_precios` = { lista, actualizado, por }. La forma de
   `lista` y todas las cuentas están en js/precios.js (GDO.Precios): esta pantalla NO calcula
   precios, solo muestra y edita. La versión anterior al primer cambio de cada visita queda en
   `meta/lista_precios_anterior`.

   ETAPA 1 (dic-2026): las páginas de pedido y el bot TODAVÍA leen la planilla. Lo que se
   cambia acá no llega al cliente hasta el cambio de la etapa 2.

   MARGEN POR LÍNEA: arriba de cada cantidad de una tabla va el % de margen de esa columna
   (`tabla.margen`). Los productos cuyo escalón vale "%" lo siguen: se cambia el número y se
   mueve toda la línea. Un producto puede salirse con su propio margen, precio fijo o cuenta. */
window.GDO = window.GDO || {}; GDO.Views = GDO.Views || {};
(function () {
  const { esc, toast, modal, confirmDlg } = GDO.UI;
  const P = GDO.Precios;
  const db = () => (GDO.FB && GDO.FB.enabled && GDO.FB.db) ? GDO.FB.db : null;
  const DOC = 'lista_precios';
  const plata = (n) => (typeof n === 'number' && n) ? '$' + Math.round(n).toLocaleString('es-AR') : '—';
  const numTxt = (n) => (typeof n === 'number') ? String(Math.round(n * 100) / 100).replace('.', ',') : '';

  let lista = null, base = 0, original = '', respaldado = false;
  let abiertas = {}, busca = '', cont = null;

  GDO.Views.precios = function (c) {
    cont = c;
    c.innerHTML = `
      <div class="section-title"><h2>Lista de precios</h2></div>
      <div class="note">Acá se cargan las categorías, los productos, los costos y los precios. En cada tabla, arriba de
        cada cantidad, va el <b>% de margen</b> de esa columna: se cambia ahí y se mueve toda la línea.
        <b>Por ahora la página de pedidos y el bot siguen leyendo la planilla</b>: lo que cambies acá todavía no lo ve el cliente.</div>
      <div class="toolbar">
        <input type="search" id="px-q" placeholder="Buscar producto…" value="${esc(busca)}"/>
        <div class="spacer"></div>
        <button class="btn btn-primary" id="px-cat">+ Categoría</button>
      </div>
      <div id="px-body"><div class="empty">Cargando…</div></div>`;
    c.querySelector('#px-q').oninput = (e) => { busca = e.target.value; dibujar(); };
    c.querySelector('#px-cat').onclick = () => lista && catModal(null);
    cargar();
  };

  function cargar() {
    const fdb = db(), body = cont.querySelector('#px-body');
    if (!fdb) { body.innerHTML = '<div class="empty">Sin conexión. La lista de precios se edita con internet.</div>'; return; }
    fdb.collection('meta').doc(DOC).get({ source: 'server' }).then((d) => {
      if (!d.exists || !d.data().lista) {
        lista = null;
        body.innerHTML = '<div class="panel"><div class="panel-b"><div class="empty">Todavía no está cargada la lista en Rutas.<br><br>'
          + '<label class="btn btn-ghost">Cargar desde un archivo de copia<input type="file" id="px-file" accept=".json,application/json" style="display:none"/></label></div></div></div>';
        body.querySelector('#px-file').onchange = (e) => desdeArchivo(e.target.files && e.target.files[0]);
        return;
      }
      lista = d.data().lista; base = d.data().actualizado || 0; original = JSON.stringify(lista); respaldado = false;
      dibujar();
    }).catch((e) => {
      console.warn('[GDO] precios', e && e.code);
      body.innerHTML = '<div class="empty">No se pudo leer la lista de precios. Revisá la conexión y volvé a entrar.</div>';
    });
  }

  /* La lista entera desde un archivo de copia (el que baja "Descargar copia"). Solo cuando Rutas
     todavía no tiene lista: nunca pisa una que ya está cargada. */
  function desdeArchivo(file) {
    if (!file) return;
    const r = new FileReader();
    r.onload = () => {
      let l; try { l = JSON.parse(r.result); } catch (e) { toast('Ese archivo no es una copia de la lista', 'err'); return; }
      if (l && l.lista) l = l.lista;
      const prob = (l && Array.isArray(l.cats) && l.cats.length) ? P.validar(l) : ['Ese archivo no es una copia de la lista'];
      if (prob.length) { toast(prob[0], 'err'); return; }
      lista = l; base = 0; original = JSON.stringify(l); respaldado = true;
      guardar('Lista cargada ✓');
    };
    r.readAsText(file);
  }
  function descargar() {
    const a = document.createElement('a'), d = new Date();
    a.href = URL.createObjectURL(new Blob([JSON.stringify({ lista: lista, actualizado: base })], { type: 'application/json' }));
    a.download = 'lista-precios-' + d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0') + '.json';
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }

  /* Guarda TODA la lista. Si algo no cierra (una cuenta rota, un producto sin nombre) no guarda.
     Si otra persona la cambió mientras tanto, tampoco: se vuelve a leer. */
  function guardar(msg) {
    const prob = P.validar(lista);
    if (prob.length) { toast('No se guardó: ' + prob[0], 'err'); cargar(); return Promise.resolve(false); }
    const fdb = db();
    if (!fdb) { toast('Sin conexión: no se guardó', 'err'); cargar(); return Promise.resolve(false); }
    const ref = fdb.collection('meta').doc(DOC), ahora = Date.now();
    const por = (GDO.FB && GDO.FB.uid) || null;
    const antes = respaldado ? Promise.resolve()
      : fdb.collection('meta').doc(DOC + '_anterior').set({ lista: JSON.parse(original), actualizado: base, guardadoEn: ahora, por: por });
    return antes.then(() => fdb.runTransaction((tx) => tx.get(ref).then((d) => {
      if (((d.exists && d.data().actualizado) || 0) !== base) { const e = new Error('cambio'); e.code = 'cambio'; throw e; }
      tx.set(ref, { lista: lista, actualizado: ahora, por: por });
    }))).then(() => {
      base = ahora; respaldado = true;
      toast(msg || 'Guardado ✓', 'ok'); dibujar(); return true;
    }).catch((e) => {
      toast(e && e.code === 'cambio' ? 'Otra persona cambió la lista recién. La volví a cargar: repetí el cambio.' : 'No se pudo guardar. Revisá la conexión.', 'err');
      cargar(); return false;
    });
  }

  /* ---------- Dibujo ---------- */
  function dibujar() {
    const body = cont && cont.querySelector('#px-body');
    if (!body || !lista) return;
    const may = P.mayoristaPorProducto(lista), min = P.minoristaPorProducto(lista), val = P.calcularLista(lista);
    const q = busca.trim().toLowerCase();
    let total = 0, publicados = 0;
    const html = lista.cats.map((c) => {
      let n = 0, hay = false;
      const tablas = c.tablas.map((t) => {
        const filas = t.filas.filter((f) => !q || f.nombre.toLowerCase().indexOf(q) >= 0);
        n += t.filas.length;
        t.filas.forEach((f) => { total++; if (!(c.oculta || t.oculta || f.oculta || f.sinStock)) publicados++; });
        if (q && !filas.length) return '';
        hay = true;
        return `<div class="px-tabla ${t.oculta ? 'off' : ''}">
          <div class="px-th">
            <b>${esc(t.a || 'Tabla')}</b>
            <span class="spacer"></span>
            <button class="btn btn-ghost btn-sm" data-tab-ed="${esc(t.id)}">✎ Tabla</button>
            <button class="btn btn-ghost btn-sm" data-nuevo="${esc(t.id)}">+ Producto</button>
          </div>
          <div class="px-mgs"><span class="px-mgt">Margen sobre el costo</span>${t.cols.map((x, i) => String(x).trim() ? `<label class="px-mg"><i>${esc(String(x).trim())}</i>
            <span><input data-mg="${esc(t.id)}" data-i="${i}" inputmode="decimal" placeholder="—" value="${esc(numTxt(P.margenTabla(t, i)))}"/> %</span></label>` : '').join('')}</div>
          ${filas.map((f) => filaHTML(f, t, may[f.id] || [], min[f.id] || [], val[f.id] || {})).join('') || '<div class="empty" style="padding:14px">Sin productos.</div>'}
        </div>`;
      }).join('');
      if (q && !hay) return '';
      const abierta = q ? true : !!abiertas[c.id];
      return `<div class="panel px-cat ${c.oculta ? 'off' : ''}">
        <div class="panel-h px-ch" data-abrir="${esc(c.id)}">
          <h3>${abierta ? '▾' : '▸'} ${esc(c.titulo)} <span class="help">${n} producto${n === 1 ? '' : 's'}</span></h3>
          <span class="px-acc">
            <button class="btn btn-sm ${c.oculta ? 'btn-ghost' : 'btn-verde'}" data-cat-on="${esc(c.id)}">${c.oculta ? 'Oculta' : 'Visible'}</button>
            <button class="btn btn-ghost btn-sm" data-cat-ed="${esc(c.id)}">✎</button>
          </span>
        </div>
        ${abierta ? `<div class="panel-b flush">${tablas || '<div class="empty">Sin tablas.</div>'}
          <div style="padding:10px 14px"><button class="btn btn-ghost btn-sm" data-tab-nueva="${esc(c.id)}">+ Tabla en ${esc(c.titulo)}</button></div></div>` : ''}
      </div>`;
    }).join('');
    body.innerHTML = `<div class="help" style="margin-bottom:10px">${publicados} de ${total} productos publicados</div>` + (html || '<div class="empty">Ningún producto con ese nombre.</div>')
      + '<div style="text-align:right;margin:4px 0 10px"><button class="btn btn-ghost btn-sm" id="px-bak">⬇ Descargar copia de la lista</button></div>';
    body.querySelector('#px-bak').onclick = descargar;

    const on = (sel, fn) => body.querySelectorAll(sel).forEach((b) => b.onclick = (e) => { e.stopPropagation(); fn(b); });
    on('[data-abrir]', (b) => { abiertas[b.dataset.abrir] = !abiertas[b.dataset.abrir]; dibujar(); });
    on('[data-cat-on]', (b) => { const c = cat(b.dataset.catOn); c.oculta = !c.oculta; guardar(c.oculta ? c.titulo + ': oculta' : c.titulo + ': visible ✓'); });
    on('[data-cat-ed]', (b) => catModal(cat(b.dataset.catEd)));
    on('[data-tab-ed]', (b) => tablaModal(tabla(b.dataset.tabEd).t, tabla(b.dataset.tabEd).c));
    on('[data-tab-nueva]', (b) => tablaModal(null, cat(b.dataset.tabNueva)));
    on('[data-nuevo]', (b) => prodModal(null, tabla(b.dataset.nuevo).t));
    body.querySelectorAll('[data-mg]').forEach((inp) => { inp.onchange = () => margenLinea(tabla(inp.dataset.mg).t, +inp.dataset.i, inp); });
    on('[data-ed]', (b) => { const x = fila(b.dataset.ed); prodModal(x.f, x.t); });
    on('[data-sw]', (b) => {
      const f = fila(b.dataset.id).f, k = b.dataset.sw;
      f[k] = !f[k];
      const tx = { oculta: f.oculta ? 'oculto' : 'visible ✓', min: f.min ? 'va a la lista minorista ✓' : 'fuera de la lista minorista', sinStock: f.sinStock ? 'SIN STOCK (no se publica)' : 'con stock ✓' }[k];
      guardar(f.nombre + ': ' + tx);
    });
  }

  function filaHTML(f, t, may, min, v) {
    const off = f.oculta || f.sinStock;
    return `<div class="px-row ${off ? 'off' : ''}">
      <div class="px-nom" data-ed="${esc(f.id)}">
        <b>${esc(f.nombre)}</b>
        <span class="help">${[typeof v.B === 'number' && v.B ? 'Costo ' + plata(v.B) : '', f.min ? 'Minorista: ' + (min.length ? min.map((m) => esc(m.variedad) + ' ' + plata(m.precio)).join(' · ') : (off ? 'no se publica' : 'sin precio')) : ''].filter(Boolean).join(' · ')}</span>
      </div>
      <div class="px-precios">${t.cols.map((lab, i) => (typeof may[i] === 'number' && may[i]) ? `<span><i>${esc(String(lab).trim() || '—')}</i>${plata(may[i])}</span>` : '').join('')}</div>
      <div class="px-sw">
        <button class="btn btn-sm ${f.oculta ? 'btn-ghost' : 'btn-verde'}" data-sw="oculta" data-id="${esc(f.id)}">${f.oculta ? 'Oculto' : 'Visible'}</button>
        <button class="btn btn-sm ${f.min ? 'btn-verde' : 'btn-ghost'}" data-sw="min" data-id="${esc(f.id)}">${f.min ? 'Minorista' : 'Solo mayor.'}</button>
        <button class="btn btn-sm ${f.sinStock ? 'btn-rojo' : 'btn-ghost'}" data-sw="sinStock" data-id="${esc(f.id)}">${f.sinStock ? 'Sin stock' : 'Con stock'}</button>
      </div>
    </div>`;
  }

  const cat = (id) => lista.cats.filter((c) => c.id === id)[0];
  function tabla(id) { let r = null; lista.cats.forEach((c) => c.tablas.forEach((t) => { if (t.id === id) r = { t, c }; })); return r; }
  function fila(id) { let r = null; P.cadaFila(lista, (f, t, c) => { if (f.id === id) r = { f, t, c }; }); return r; }
  const nuevoId = (p) => p + Date.now().toString(36) + Math.floor(Math.random() * 1296).toString(36);
  function mover(arr, x, d) { const i = arr.indexOf(x), j = i + d; if (i < 0 || j < 0 || j >= arr.length) return false; arr[i] = arr[j]; arr[j] = x; return true; }

  /* ---------- Margen de toda una línea (una columna de una tabla) ---------- */
  function margenLinea(t, i, inp) {
    const lab = String(t.cols[i] || '').trim(), antes = P.margenTabla(t, i);
    const tx = P.normalizar(String(inp.value).replace('%', ''));
    inp.value = numTxt(antes);                       // hasta que se confirme, sigue mostrando el que está guardado
    const tipo = (f) => P.leerCuenta(f.esc[i]).tipo;
    const poner = (v) => { t.margen = [0, 1, 2, 3].map((k) => (k === i ? v : String((t.margen || [])[k] == null ? '' : t.margen[k]))); };
    if (!tx) {
      if (antes == null) return;
      confirmDlg('¿Sacar el margen de “' + lab + '” en ' + t.a + '? Los precios no cambian: cada producto queda con ese ' + numTxt(antes) + ' % como margen propio.', () => {
        t.filas.forEach((f) => { if (tipo(f) === 'tabla') f.esc[i] = P.armarCuenta({ tipo: 'margen', pct: antes }); });
        poner(''); guardar(t.a + ' · ' + lab + ': sin margen de línea');
      }, 'Sacar el margen');
      return;
    }
    const n = parseFloat(tx);
    if (!(n >= 1 && n <= 99)) { toast('El margen va entre 1 y 99 %', 'err'); return; }
    if (n === antes) return;
    // Lo siguen los productos con costo que hoy tienen margen, costo + $ o precio fijo. No se tocan:
    // los que no se venden en esa cantidad, los que no tienen costo y los de cuenta especial.
    const conCosto = (f) => !!String(f.costo || '').trim();
    const van = t.filas.filter((f) => conCosto(f) && ['tabla', 'margen', 'suma', 'mano'].indexOf(tipo(f)) >= 0);
    const esp = t.filas.filter((f) => tipo(f) === 'especial').length;
    const sinCosto = t.filas.filter((f) => !conCosto(f) && tipo(f) !== 'vacio' && tipo(f) !== 'especial').length;
    confirmDlg('Margen de ' + numTxt(n) + ' % en “' + lab + '” para ' + t.a + ': se recalcula el precio de ' + van.length + ' producto' + (van.length === 1 ? '' : 's') + '.'
      + (esp ? ' ' + esp + ' con cuenta especial no se toca' + (esp === 1 ? '' : 'n') + '.' : '')
      + (sinCosto ? ' ' + sinCosto + ' sin costo cargado no se toca' + (sinCosto === 1 ? '' : 'n') + '.' : ''), () => {
      van.forEach((f) => { f.esc[i] = '%'; });
      poner(String(n)); guardar(t.a + ' · ' + lab + ': margen ' + numTxt(n) + ' % ✓');
    }, 'Aplicar', 'btn-primary');
  }

  /* ---------- Producto ---------- */
  const TIPOS = [['vacio', 'Sin precio'], ['margen', 'Margen %'], ['suma', 'Costo + $'], ['mano', 'Precio fijo'], ['especial', 'Cuenta especial']];
  // Texto de la cuenta, con el nombre del producto en vez de su código interno.
  function cuentaLegible(tx) {
    return String(tx || '').replace(/@([A-Za-z0-9_]+)\.([A-H])/g, (m, id, col) => { const x = fila(id); return x ? '[' + x.f.nombre + ' · ' + (col === 'B' ? 'costo' : col === 'H' ? 'minorista' : 'escalón ' + (P.COLS.indexOf(col) + 1)) + ']' : m; });
  }
  function prodModal(f, t) {
    const nuevo = !f;
    if (nuevo) {
      // Arranca con los mismos márgenes que el último producto de la tabla (los precios fijos, vacíos).
      const ult = t.filas[t.filas.length - 1];
      f = { id: nuevoId('p'), nombre: '', costo: '', esc: [0, 1, 2, 3].map((i) => { if (P.margenTabla(t, i) != null) return '%'; const k = ult ? P.leerCuenta(ult.esc[i]) : { tipo: 'vacio' }; return (k.tipo === 'margen' || k.tipo === 'suma') ? ult.esc[i] : ''; }), min: false, mano: '', pres: '', desc: '', oculta: false, sinStock: false };
    }
    const ini = f.esc.map((e) => P.leerCuenta(e));
    const valIni = (k) => k.tipo === 'margen' ? numTxt(k.pct) : (k.tipo === 'suma' || k.tipo === 'mano') ? numTxt(k.valor) : k.tipo === 'especial' ? k.cuenta : '';
    const costoEsCuenta = P.leerCuenta(f.costo).tipo === 'especial';
    const manoK = P.leerCuenta(f.mano);
    modal({
      title: nuevo ? 'Producto nuevo' : 'Editar producto', width: 620,
      bodyHTML: `
        <div class="form-grid">
          <div class="field col-2"><label>Nombre (como sale en la lista)</label><input id="pp-nom" value="${esc(f.nombre)}"/></div>
          <div class="field col-2"><label>Costo</label><input id="pp-costo" inputmode="decimal" value="${esc(costoEsCuenta ? f.costo : numTxt(P.leerCuenta(f.costo).valor))}"/>
            <span class="help" id="pp-costo-h"></span></div>
        </div>
        <h4 class="px-h4">Precio mayorista según la cantidad</h4>
        <div class="px-esc">${[0, 1, 2, 3].map((i) => `
          <div class="px-er" ${(!String(t.cols[i] || '').trim() && ini[i].tipo === 'vacio') ? 'style="display:none"' : ''}>
            <b>${esc(String(t.cols[i] || '').trim() || 'Columna ' + (i + 1))}</b>
            <select data-tipo="${i}">${TIPOS.concat((P.margenTabla(t, i) != null || ini[i].tipo === 'tabla') ? [['tabla', 'Margen de la línea' + (P.margenTabla(t, i) != null ? ' (' + numTxt(P.margenTabla(t, i)) + ' %)' : '')]] : []).map((x) => `<option value="${x[0]}" ${ini[i].tipo === x[0] ? 'selected' : ''}>${x[1]}</option>`).join('')}</select>
            <input data-val="${i}" value="${esc(valIni(ini[i]))}" ${ini[i].tipo === 'especial' ? '' : 'inputmode="decimal"'}/>
            <span class="px-res" data-res="${i}"></span>
          </div>`).join('')}</div>
        <span class="help">Margen 25 % = costo ÷ 0,75. Lo que se publica se redondea para arriba a $100. En “Cuenta especial” las letras son:
          B costo, C D E F los cuatro precios de este producto.</span>
        <h4 class="px-h4">Lista minorista</h4>
        <div class="form-grid">
          <div class="field col-2"><label style="display:flex;align-items:center;gap:8px;font-weight:600"><input type="checkbox" id="pp-min" ${f.min ? 'checked' : ''} style="width:auto;margin:0"/> Va a la lista minorista</label></div>
          <div class="field"><label>Precio minorista a mano (opcional)</label><input id="pp-mano" value="${esc(manoK.tipo === 'especial' ? f.mano : numTxt(manoK.valor))}"/>
            <span class="help">Vacío = se calcula solo desde el último precio mayorista.</span></div>
          <div class="field"><label>Presentación (opcional)</label><input id="pp-pres" value="${esc(f.pres)}" placeholder="1 kg · 1 caja · 1 Paquete"/></div>
          <div class="field col-2"><label>Descripción</label><input id="pp-desc" value="${esc(f.desc)}"/></div>
          <div class="field col-2"><span class="help" id="pp-min-h"></span></div>
        </div>`,
      footHTML: `${nuevo ? '' : '<button class="btn btn-ghost" data-up title="Subir">↑</button><button class="btn btn-ghost" data-down title="Bajar">↓</button><button class="btn btn-ghost" data-del>🗑 Borrar</button>'}
        <span class="spacer"></span><button class="btn btn-ghost" data-cancel>Cancelar</button><button class="btn btn-primary" data-save>Guardar</button>`,
      onMount(m, close) {
        const $ = (s) => m.querySelector(s);
        // Lee el formulario → el producto como se guardaría. Lo que no se tocó queda EXACTAMENTE como estaba.
        function leer() {
          const g = Object.assign({}, f, { nombre: $('#pp-nom').value.trim().replace(/\s+/g, ' '), min: $('#pp-min').checked, pres: $('#pp-pres').value.trim(), desc: $('#pp-desc').value.trim() });
          const costoTx = $('#pp-costo').value.trim();
          g.costo = (costoEsCuenta && costoTx === f.costo) ? f.costo : (!costoEsCuenta && costoTx === numTxt(P.leerCuenta(f.costo).valor)) ? f.costo : P.normalizar(costoTx);
          const manoTx = $('#pp-mano').value.trim();
          g.mano = (manoTx === (manoK.tipo === 'especial' ? f.mano : numTxt(manoK.valor))) ? f.mano : P.normalizar(manoTx);
          g.esc = [0, 1, 2, 3].map((i) => {
            const tipo = m.querySelector(`[data-tipo="${i}"]`).value, tx = m.querySelector(`[data-val="${i}"]`).value.trim();
            if (tipo === ini[i].tipo && tx === valIni(ini[i])) return f.esc[i];
            if (tipo === 'vacio') return '';
            if (tipo === 'tabla') return '%';
            if (tipo === 'especial') return P.normalizar(tx);
            const n = parseFloat(P.normalizar(tx));
            if (!isFinite(n)) throw new Error('Falta el número en ' + (String(t.cols[i] || '').trim() || 'la columna ' + (i + 1)));
            return P.armarCuenta(tipo === 'margen' ? { tipo, pct: n } : { tipo, valor: n });
          });
          return g;
        }
        // La lista como quedaría con este producto cambiado (sin tocar la de verdad).
        function probar(g) {
          const copia = JSON.parse(JSON.stringify(lista));
          const tt = (function () { let r = null; copia.cats.forEach((c) => c.tablas.forEach((x) => { if (x.id === t.id) r = x; })); return r; })();
          const i = tt.filas.findIndex((x) => x.id === g.id);
          if (i >= 0) tt.filas[i] = g; else tt.filas.push(g);
          return copia;
        }
        function vista() {
          let g, copia;
          try { g = leer(); copia = probar(g); } catch (e) { $('#pp-min-h').textContent = e.message; return null; }
          const v = P.calcularLista(copia)[g.id], may = P.mayoristaPorProducto(copia)[g.id], mi = P.minoristaPorProducto(copia)[g.id] || [];
          $('#pp-costo-h').innerHTML = v.errores.B ? '<span style="color:var(--rojo)">' + esc(v.errores.B) + '</span>' : (P.leerCuenta(g.costo).tipo === 'especial' ? 'Cuenta: ' + esc(cuentaLegible(g.costo)) + ' = <b>' + plata(v.B) + '</b>' : '');
          [0, 1, 2, 3].forEach((i) => {
            const col = P.COLS[i], el = m.querySelector(`[data-res="${i}"]`), tipo = m.querySelector(`[data-tipo="${i}"]`).value;
            m.querySelector(`[data-val="${i}"]`).style.visibility = (tipo === 'vacio' || tipo === 'tabla') ? 'hidden' : '';
            el.innerHTML = v.errores[col] ? '<span style="color:var(--rojo)">' + esc(v.errores[col]) + '</span>' : (may[i] ? '<b>' + plata(may[i]) + '</b>' : '—');
            el.title = tipo === 'especial' ? cuentaLegible(g.esc[i]) : '';
          });
          $('#pp-min-h').innerHTML = v.errores.H ? '<span style="color:var(--rojo)">Precio minorista: ' + esc(v.errores.H) + '</span>'
            : !g.min ? 'No sale en la lista minorista.'
              : (g.oculta || g.sinStock) ? 'Está oculto o sin stock: no se publica.'
                : mi.length ? 'El cliente minorista ve: <b>' + mi.map((x) => esc(x.variedad) + ' ' + plata(x.precio)).join(' · ') + '</b>' : 'Tildado, pero sin precio para publicar.';
          return copia;
        }
        m.querySelectorAll('input,select').forEach((el) => { el.oninput = vista; el.onchange = vista; });
        vista();
        $('[data-cancel]').onclick = close;
        $('[data-save]').onclick = () => {
          let g; try { g = leer(); } catch (e) { toast(e.message, 'err'); return; }
          if (!g.nombre) { toast('Falta el nombre', 'err'); return; }
          const prob = P.validar(probar(g));
          if (prob.length) { toast(prob[0], 'err'); return; }
          const i = t.filas.findIndex((x) => x.id === g.id);
          if (i >= 0) t.filas[i] = g; else t.filas.push(g);
          close(); guardar(g.nombre + ': guardado ✓');
        };
        if (!nuevo) {
          $('[data-up]').onclick = () => { if (mover(t.filas, f, -1)) { close(); guardar('Orden cambiado ✓'); } };
          $('[data-down]').onclick = () => { if (mover(t.filas, f, 1)) { close(); guardar('Orden cambiado ✓'); } };
          $('[data-del]').onclick = () => {
            const usan = P.usadoPor(lista, f.id);
            if (usan.length) { toast('No se puede borrar: lo usa la cuenta de ' + usan[0], 'err'); return; }
            confirmDlg('¿Borrar "' + f.nombre + '" de la lista? Si solo falta por un tiempo, conviene “Sin stock”.', () => { t.filas.splice(t.filas.indexOf(f), 1); close(); guardar('Producto borrado'); });
          };
        }
      },
    });
  }

  /* ---------- Categoría y tabla ---------- */
  function catModal(c) {
    const nueva = !c;
    if (nueva) c = { id: nuevoId('c'), titulo: '', marca: ['', '', '', ''], oculta: false, tablas: [] };
    modal({
      title: nueva ? 'Categoría nueva' : 'Editar categoría', width: 520,
      bodyHTML: `<div class="form-grid">
          <div class="field col-2"><label>Nombre</label><input id="pc-tit" value="${esc(c.titulo)}"/></div>
          ${[0, 1, 2, 3].map((i) => `<div class="field"><label>Unidad de la columna ${i + 1}</label><input data-m="${i}" value="${esc(c.marca[i] || '')}" placeholder="$ X KG"/></div>`).join('')}
          <div class="field col-2"><span class="help">La unidad es la franja naranja de la lista (“$ X KG”, “$ X CAJA”). Puede ir vacía.</span></div>
        </div>`,
      footHTML: `${nueva ? '' : '<button class="btn btn-ghost" data-up>↑</button><button class="btn btn-ghost" data-down>↓</button><button class="btn btn-ghost" data-del>🗑 Borrar</button>'}
        <span class="spacer"></span><button class="btn btn-ghost" data-cancel>Cancelar</button><button class="btn btn-primary" data-save>Guardar</button>`,
      onMount(m, close) {
        m.querySelector('[data-cancel]').onclick = close;
        m.querySelector('[data-save]').onclick = () => {
          const tit = m.querySelector('#pc-tit').value.trim();
          if (!tit) { toast('Falta el nombre', 'err'); return; }
          c.titulo = tit; c.marca = [0, 1, 2, 3].map((i) => m.querySelector(`[data-m="${i}"]`).value.trim());
          if (nueva) { c.tablas.push({ id: nuevoId('t'), a: 'Precios', b: 'Precio', cols: ['', '', '', ''], oculta: false, filas: [] }); lista.cats.push(c); abiertas[c.id] = true; }
          close(); guardar(tit + ': guardada ✓');
        };
        if (!nueva) {
          m.querySelector('[data-up]').onclick = () => { if (mover(lista.cats, c, -1)) { close(); guardar('Orden cambiado ✓'); } };
          m.querySelector('[data-down]').onclick = () => { if (mover(lista.cats, c, 1)) { close(); guardar('Orden cambiado ✓'); } };
          m.querySelector('[data-del]').onclick = () => {
            if (c.tablas.some((t) => t.filas.length)) { toast('Primero hay que borrar o mover sus productos. Para sacarla de la lista, usá “Oculta”.', 'err'); return; }
            confirmDlg('¿Borrar la categoría "' + c.titulo + '"?', () => { lista.cats.splice(lista.cats.indexOf(c), 1); close(); guardar('Categoría borrada'); });
          };
        }
      },
    });
  }
  function tablaModal(t, c) {
    const nueva = !t;
    if (nueva) t = { id: nuevoId('t'), a: '', b: 'Precio', cols: ['', '', '', ''], oculta: false, filas: [] };
    modal({
      title: nueva ? 'Tabla nueva en ' + c.titulo : 'Editar tabla', width: 520,
      bodyHTML: `<div class="form-grid">
          <div class="field col-2"><label>Nombre de la tabla</label><input id="pt-a" value="${esc(t.a)}" placeholder="Precios x KG · MILANESAS · HAMBURGUESAS"/>
            <span class="help">Si empieza con “Precios” o “Producto” no se muestra como subtítulo.</span></div>
          ${[0, 1, 2, 3].map((i) => `<div class="field"><label>Cantidad de la columna ${i + 1}</label><input data-c="${i}" value="${esc(String(t.cols[i] || '').trim())}" placeholder="100 KG · 5 CAJAS · X KG"/></div>`).join('')}
          <div class="field col-2"><label style="display:flex;align-items:center;gap:8px;font-weight:600"><input type="checkbox" id="pt-oc" ${t.oculta ? 'checked' : ''} style="width:auto;margin:0"/> Ocultar toda la tabla</label></div>
        </div>`,
      footHTML: `${nueva ? '' : '<button class="btn btn-ghost" data-up>↑</button><button class="btn btn-ghost" data-down>↓</button><button class="btn btn-ghost" data-del>🗑 Borrar</button>'}
        <span class="spacer"></span><button class="btn btn-ghost" data-cancel>Cancelar</button><button class="btn btn-primary" data-save>Guardar</button>`,
      onMount(m, close) {
        m.querySelector('[data-cancel]').onclick = close;
        m.querySelector('[data-save]').onclick = () => {
          const a = m.querySelector('#pt-a').value.trim();
          if (!a) { toast('Falta el nombre de la tabla', 'err'); return; }
          const cols = [0, 1, 2, 3].map((i) => { const x = m.querySelector(`[data-c="${i}"]`).value.trim(); return x === String(t.cols[i] || '').trim() ? t.cols[i] : x; });
          if (!cols.some((x) => String(x).trim())) { toast('Poné al menos una cantidad (por ejemplo “X KG”)', 'err'); return; }
          if (cols.some((x) => /^\s*\$?\s*[\d.,]+\s*$/.test(String(x)))) { toast('La cantidad no puede ser solo un número: escribí “5 KG”, “X 1”…', 'err'); return; }
          t.a = a; t.cols = cols; t.oculta = m.querySelector('#pt-oc').checked;
          if (nueva) c.tablas.push(t);
          close(); guardar(a + ': guardada ✓');
        };
        if (!nueva) {
          m.querySelector('[data-up]').onclick = () => { if (mover(c.tablas, t, -1)) { close(); guardar('Orden cambiado ✓'); } };
          m.querySelector('[data-down]').onclick = () => { if (mover(c.tablas, t, 1)) { close(); guardar('Orden cambiado ✓'); } };
          m.querySelector('[data-del]').onclick = () => {
            if (t.filas.length) { toast('Primero hay que borrar sus productos. Para sacarla de la lista, tildá “Ocultar”.', 'err'); return; }
            confirmDlg('¿Borrar la tabla "' + t.a + '"?', () => { c.tablas.splice(c.tablas.indexOf(t), 1); close(); guardar('Tabla borrada'); });
          };
        }
      },
    });
  }
})();
