/* ====== Pedidos: importar desde Excel/CSV y cargar desde una imagen ======
   Salió de admin.js al partir los archivos grandes (mejora 3, dic-2026). El código es el mismo;
   lo que antes compartía por estar en el mismo archivo ahora se lo pide a GDO._adm. */
window.GDO = window.GDO || {}; GDO.Views = GDO.Views || {};
(function () {
  const { Store } = GDO;
  const { esc, h, toast, modal, confirmDlg, fmtFecha, proximoDiaFecha, diaSemanaDe, ESTADO_CHIP, ROL_CHIP,
          estadoChip, esRetiro, modalidadChip, vendedorDe, vendedorChip, linkVendedor } = GDO.UI;
  const { pedidoModal } = GDO._adm;

  /* ---- Importar pedidos desde Excel/CSV ---- */
  // Pegás o elegís un CSV (Excel: Guardar como CSV), la app detecta columnas
  // por su nombre, te deja revisar el mapeo y previsualizar, y da de alta todo
  // de una. Después geocodifica en segundo plano las direcciones que pueda.
  function importModal(after) {
    // Campos destino y los nombres de columna que reconocemos para cada uno.
    const CAMPOS = [
      { k: 'cliente', lbl: 'Cliente *', alias: ['cliente', 'nombre', 'comercio', 'razon social', 'razonsocial'] },
      { k: 'direccion', lbl: 'Dirección *', alias: ['direccion', 'domicilio', 'calle', 'direccion de entrega'] },
      { k: 'localidad', lbl: 'Localidad', alias: ['localidad', 'ciudad', 'barrio', 'partido'] },
      { k: 'entrecalles', lbl: 'Entre calles', alias: ['entrecalles', 'entre calles', 'referencia', 'referencias'] },
      { k: 'telefono', lbl: 'Teléfono', alias: ['telefono', 'tel', 'celular', 'whatsapp', 'cel', 'contacto'] },
      { k: 'items', lbl: 'Pedido / productos', alias: ['items', 'pedido', 'productos', 'producto', 'detalle', 'mercaderia'] },
      { k: 'prioridad', lbl: 'Prioridad', alias: ['prioridad'] },
      { k: 'ventana', lbl: 'Ventana horaria', alias: ['ventana', 'horario', 'franja'] },
      { k: 'fechaEntrega', lbl: 'Fecha de entrega', alias: ['fecha', 'fecha de entrega', 'fechaentrega', 'entrega'] },
      { k: 'especificaciones', lbl: 'Comentarios', alias: ['especificaciones', 'comentarios', 'observaciones', 'notas', 'aclaraciones'] },
    ];
    const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim();

    let filas = [], headers = [], mapeo = {};

    const m = modal({
      title: 'Importar pedidos desde Excel/CSV', width: 720,
      bodyHTML: `
        <div class="note">Exportá tu planilla como <b>CSV</b> (en Excel/Drive: “Descargar → CSV”) y elegí el archivo, o pegá las filas acá abajo. La primera fila debe tener los <b>títulos</b> de columna.</div>
        <div class="field"><label>Archivo CSV</label><input type="file" accept=".csv,text/csv,text/plain" id="imp-file"/></div>
        <div class="field"><label>…o pegar el contenido</label><textarea id="imp-text" rows="4" placeholder="cliente,direccion,telefono,pedido&#10;Kiosco Ana,Av. Vergara 1234 Hurlingham,11 5555 5555,20 huevos; 10 pollo"></textarea>
          <button class="btn btn-ghost btn-sm" id="imp-parse" style="align-self:flex-start;margin-top:6px">Analizar pegado</button></div>
        <div id="imp-conf"></div>`,
      footHTML: `<button class="btn btn-ghost" data-cancel>Cancelar</button><button class="btn btn-primary" data-save disabled>Importar</button>`,
      onMount(node, close) {
        const conf = node.querySelector('#imp-conf');
        const saveBtn = node.querySelector('[data-save]');

        const analizar = (texto) => {
          const rows = GDO.CSV.parse(texto);
          if (rows.length < 2) { toast('El CSV no tiene filas de datos (¿falta la fila de títulos?)', 'err'); return; }
          headers = rows[0].map((h) => h.trim());
          filas = rows.slice(1);
          // auto-mapeo por nombre de columna
          mapeo = {};
          CAMPOS.forEach((campo) => {
            const idx = headers.findIndex((h) => campo.alias.includes(norm(h)));
            if (idx >= 0) mapeo[campo.k] = idx;
          });
          dibujarConf();
        };

        const dibujarConf = () => {
          const opts = (sel) => `<option value="-1">(ninguna)</option>` +
            headers.map((h, i) => `<option value="${i}" ${sel === i ? 'selected' : ''}>${esc(h || ('Columna ' + (i + 1)))}</option>`).join('');
          conf.innerHTML = `
            <div class="note">Detectamos <b>${filas.length}</b> filas. Revisá qué columna va en cada campo:</div>
            <div class="form-grid">
              ${CAMPOS.map((campo) => `<div class="field"><label>${campo.lbl}</label>
                <select data-map="${campo.k}">${opts(mapeo[campo.k] == null ? -1 : mapeo[campo.k])}</select></div>`).join('')}
            </div>
            <label style="font-weight:600;margin:8px 0 4px;display:block">Vista previa (primeras 5)</label>
            <div id="imp-prev"></div>`;
          conf.querySelectorAll('[data-map]').forEach((s) => s.onchange = () => {
            const v = +s.value; mapeo[s.dataset.map] = v < 0 ? null : v; dibujarPrev();
          });
          dibujarPrev();
          saveBtn.disabled = !(mapeo.cliente != null && mapeo.direccion != null);
        };

        const val = (fila, k) => (mapeo[k] != null && fila[mapeo[k]] != null) ? String(fila[mapeo[k]]).trim() : '';
        const dibujarPrev = () => {
          const prev = conf.querySelector('#imp-prev');
          if (!prev) return;
          const muestra = filas.slice(0, 5);
          prev.innerHTML = `<table><thead><tr><th>Cliente</th><th>Dirección</th><th>Localidad</th><th>Tel</th><th>Pedido</th></tr></thead><tbody>
            ${muestra.map((f) => `<tr>
              <td class="small">${esc(val(f, 'cliente')) || '<span class="chip chip-no" style="font-size:10px">falta</span>'}</td>
              <td class="small">${esc(val(f, 'direccion')) || '<span class="chip chip-no" style="font-size:10px">falta</span>'}</td>
              <td class="small">${esc(val(f, 'localidad'))}</td>
              <td class="small">${esc(val(f, 'telefono'))}</td>
              <td class="small">${esc(val(f, 'items'))}</td>
            </tr>`).join('')}</tbody></table>`;
          saveBtn.disabled = !(mapeo.cliente != null && mapeo.direccion != null);
        };

        node.querySelector('#imp-file').onchange = (e) => {
          const f = e.target.files && e.target.files[0];
          if (!f) return;
          const fr = new FileReader();
          fr.onload = () => { node.querySelector('#imp-text').value = ''; analizar(String(fr.result || '')); };
          fr.onerror = () => toast('No se pudo leer el archivo', 'err');
          fr.readAsText(f, 'UTF-8');
        };
        node.querySelector('#imp-parse').onclick = () => {
          const t = node.querySelector('#imp-text').value;
          if (!t.trim()) { toast('Pegá el contenido del CSV primero', 'err'); return; }
          analizar(t);
        };

        node.querySelector('[data-cancel]').onclick = close;
        saveBtn.onclick = () => {
          const prioNorm = (s) => { const v = norm(s); return ['alta', 'baja', 'normal'].includes(v) ? v : 'normal'; };
          let n = 0;
          filas.forEach((f) => {
            const cli = val(f, 'cliente'), dir = val(f, 'direccion');
            if (!cli || !dir) return;
            Store.upsertPedido({
              cliente: cli, direccion: dir,
              localidad: val(f, 'localidad'), entrecalles: val(f, 'entrecalles'),
              telefono: val(f, 'telefono'), ventana: val(f, 'ventana'),
              fechaEntrega: val(f, 'fechaEntrega'), prioridad: prioNorm(val(f, 'prioridad')),
              especificaciones: val(f, 'especificaciones'),
              items: GDO.CSV.parseItems(val(f, 'items')),
              lat: null, lng: null, creadoPor: Store.current().id, origen: 'importado',
            });
            n++;
          });
          toast(n + ' pedido' + (n === 1 ? '' : 's') + ' importado' + (n === 1 ? '' : 's') + ' ✓', 'ok');
          close();
          after && after();
          // geocodifica en segundo plano lo que se pueda
          if (GDO.Geo) GDO.Geo.locatePending(() => { GDO.App && GDO.App.render && GDO.App.render(); });
        };
      },
    });
    return m;
  }
  GDO.Views.importModal = importModal;

  /* ---- Cargar pedido desde una IMAGEN (OCR) o pegando el texto ----
     Pegás la captura de un pedido (de otra app / WhatsApp) y la app extrae los
     datos de CONTACTO (nombre, dirección, localidad, entre calles, teléfono,
     forma de pago) y abre "Nuevo pedido" precargado para revisar y guardar.
     OCR 100% en el navegador con Tesseract.js (gratis, sin servidores). Si se
     puede copiar el texto, pegarlo es más exacto que la imagen. */
  let _tessLoading = null;
  function cargarTesseract() {
    if (window.Tesseract) return Promise.resolve();
    if (_tessLoading) return _tessLoading;
    _tessLoading = new Promise((res, rej) => {
      const s = document.createElement('script');
      s.src = 'https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js';
      s.onload = res; s.onerror = rej;
      document.head.appendChild(s);
    });
    return _tessLoading;
  }
  // Pasa la imagen a gris y, si el fondo es oscuro (chat dark), la invierte: el
  // OCR lee mucho mejor texto oscuro sobre claro. Devuelve un dataURL.
  function preprocesarImagen(dataUrl) {
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        try {
          const escala = Math.min(2, 1500 / Math.max(img.width, img.height)) || 1;
          const cv = document.createElement('canvas');
          cv.width = Math.round(img.width * escala); cv.height = Math.round(img.height * escala);
          const ctx = cv.getContext('2d');
          ctx.drawImage(img, 0, 0, cv.width, cv.height);
          const d = ctx.getImageData(0, 0, cv.width, cv.height); const px = d.data;
          let sum = 0, n = 0;
          for (let i = 0; i < px.length; i += 40) { sum += (px[i] + px[i + 1] + px[i + 2]) / 3; n++; }
          const inv = (sum / Math.max(n, 1)) < 115; // fondo oscuro → invertir
          for (let i = 0; i < px.length; i += 4) {
            let g = 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2];
            if (inv) g = 255 - g;
            px[i] = px[i + 1] = px[i + 2] = g;
          }
          ctx.putImageData(d, 0, 0);
          resolve(cv.toDataURL('image/png'));
        } catch (e) { resolve(dataUrl); }
      };
      img.onerror = () => resolve(dataUrl);
      img.src = dataUrl;
    });
  }
  async function ocrImagen(dataUrl, onProgress) {
    await cargarTesseract();
    const proc = await preprocesarImagen(dataUrl);
    const { data } = await Tesseract.recognize(proc, 'spa', {
      logger: (m) => { if (m.status === 'recognizing text' && onProgress) onProgress(Math.round((m.progress || 0) * 100)); },
    });
    return (data && data.text) || '';
  }

  // Extrae los datos de contacto de un texto con etiquetas (formato de las apps
  // de pedidos / WhatsApp). Busca cada etiqueta y toma el valor de la misma
  // línea (tras ':') o de la línea siguiente.
  function parsePedidoDeTexto(txt) {
    const sinac = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
    const limpiar = (s) => String(s || '').replace(/[*_#>•·]+/g, ' ').replace(/\s+/g, ' ').trim();
    const lineas = String(txt || '').split(/\r?\n/).map(limpiar).filter((l) => l.length > 0);
    const ETIQUETAS = ['nombre', 'apellido', 'direccion', 'domicilio', 'localidad', 'entrecalle', 'entre calle',
      'telefono', 'whatsapp', 'celular', 'metodo de pago', 'forma de pago', 'enviamos', 'seleccione la zona',
      'pedido', 'subtotal', 'total', 'cant. articulo', 'articulo'];
    const esEtiqueta = (ln) => { const n = sinac(ln); return ETIQUETAS.some((e) => n.includes(e)); };
    const valorTras = (i) => {
      const partes = lineas[i].split(':');
      if (partes.length > 1) { const v = limpiar(partes.slice(1).join(':')); if (v) return v; }
      for (let j = i + 1; j < lineas.length; j++) { if (esEtiqueta(lineas[j])) return ''; return lineas[j]; }
      return '';
    };
    const buscar = (claves) => {
      for (let i = 0; i < lineas.length; i++) { const n = sinac(lineas[i]); if (claves.some((c) => n.includes(c))) return valorTras(i); }
      return '';
    };
    const out = {};
    out.cliente = buscar(['nombre y apellido', 'nombre', 'apellido']);
    out.direccion = buscar(['direccion', 'domicilio']);
    out.localidad = buscar(['localidad', 'ciudad', 'partido']);
    out.entrecalles = buscar(['entrecalle', 'entre calle']);
    out.telefono = buscar(['telefono', 'whatsapp', 'celular']).replace(/[^\d]/g, '');
    const pago = sinac(buscar(['metodo de pago', 'forma de pago']));
    if (pago.indexOf('transfer') >= 0) out.formaPago = 'Transferencia previo a la entrega';
    else if (pago.indexOf('efectivo') >= 0) out.formaPago = 'Efectivo al momento de la entrega';
    else if (pago.indexOf('qr') >= 0) out.formaPago = 'QR al momento de la entrega';
    else out.formaPago = '';
    const zona = buscar(['enviamos', 'seleccione la zona']);
    if (zona) out.especificaciones = 'Zona/día: ' + zona;
    return out;
  }

  function ocrPedidoModal(after) {
    let imgData = null;
    modal({
      title: 'Cargar pedido desde imagen o texto', width: 600,
      bodyHTML: `
        <div class="note">Pegá (Ctrl+V) la captura del pedido, subí la imagen, o pegá el texto. La app lee los <b>datos de contacto</b> y abre el formulario para que los <b>revises y confirmes</b>.</div>
        <div class="field"><label>Imagen del pedido</label>
          <div id="ocr-drop" style="border:2px dashed var(--gris-bd);border-radius:10px;padding:20px;text-align:center;color:#888;cursor:pointer">Pegá la imagen acá (Ctrl+V) o tocá para elegir un archivo</div>
          <input type="file" accept="image/*" id="ocr-file" style="display:none"/>
          <img id="ocr-prev" style="display:none;max-width:100%;margin-top:10px;border-radius:8px;border:1px solid var(--gris-bd)"/>
        </div>
        <div class="field"><label>…o pegá el texto del pedido (más exacto)</label>
          <textarea id="ocr-text" rows="4" placeholder="Si podés copiar el texto del pedido, pegalo acá."></textarea></div>
        <div id="ocr-msg" class="help" style="min-height:18px"></div>`,
      footHTML: `<button class="btn btn-ghost" data-cancel>Cancelar</button><button class="btn btn-primary" data-go>Leer datos →</button>`,
      onMount(node, close) {
        const drop = node.querySelector('#ocr-drop');
        const file = node.querySelector('#ocr-file');
        const prev = node.querySelector('#ocr-prev');
        const msg = node.querySelector('#ocr-msg');
        const setImg = (url) => { imgData = url; prev.src = url; prev.style.display = 'block'; drop.textContent = '✓ Imagen lista (tocá para cambiar)'; };
        drop.onclick = () => file.click();
        file.onchange = () => { const f = file.files && file.files[0]; if (!f) return; const r = new FileReader(); r.onload = () => setImg(r.result); r.readAsDataURL(f); };
        node.addEventListener('paste', (e) => {
          const items = (e.clipboardData && e.clipboardData.items) || [];
          for (let i = 0; i < items.length; i++) {
            if (items[i].type && items[i].type.indexOf('image') === 0) {
              const f = items[i].getAsFile(); if (!f) continue;
              const r = new FileReader(); r.onload = () => setImg(r.result); r.readAsDataURL(f);
              e.preventDefault(); return;
            }
          }
        });
        node.querySelector('[data-cancel]').onclick = close;
        node.querySelector('[data-go]').onclick = async () => {
          let texto = node.querySelector('#ocr-text').value.trim();
          if (!texto && imgData) {
            const btn = node.querySelector('[data-go]'); btn.disabled = true;
            msg.textContent = 'Leyendo la imagen… (la primera vez descarga el lector, puede tardar unos segundos)';
            try { texto = await ocrImagen(imgData, (p) => { msg.textContent = 'Leyendo la imagen… ' + p + '%'; }); }
            catch (e) { msg.textContent = '⚠️ No se pudo leer la imagen. Probá pegar el texto.'; btn.disabled = false; return; }
            btn.disabled = false;
          }
          if (!texto) { msg.textContent = 'Pegá una imagen o el texto del pedido primero.'; return; }
          const datos = parsePedidoDeTexto(texto);
          if (!datos.cliente && !datos.direccion && !datos.telefono) { msg.textContent = '⚠️ No reconocí datos de contacto. Revisá la imagen o pegá el texto.'; return; }
          close();
          toast('Datos leídos · revisá y guardá', 'ok');
          pedidoModal(null, after, datos);
        };
      },
    });
  }
  GDO.Views.ocrPedidoModal = ocrPedidoModal;


  Object.assign(GDO._adm, { importModal, ocrPedidoModal });
})();
