/* ====== GDO Reparto — motor de la LISTA DE PRECIOS ======
   La lista de precios deja de vivir en la planilla: se carga en la pantalla "Precios" de Rutas.
   Este archivo es SOLO cuentas (no toca la pantalla ni la base): recibe la lista tal como se
   guarda y devuelve
     · los precios calculados de cada producto (costo → escalones), y
     · las DOS listas publicadas, con la MISMA forma que hoy arma el programa de la planilla
       (mayorista: categorías → tablas → filas; minorista: renglones sueltos por presentación).
   Las páginas de pedido y el bot leen esa forma: mientras salga idéntica, no cambian en nada.

   CÓMO SE ASEGURA QUE SALGA IDÉNTICA: la lista se vuelve a armar como filas de planilla
   (A producto · B costo · C..F escalones · G minorista · H precio a mano · I presentación ·
   J descripción) y sobre esas filas corren `buildSections` y `buildMinDesdeMostrador_`, que
   son COPIA de las del programa de la planilla (Codigo.gs, v17 del 25-sep-2026). Si hay que
   cambiar una regla de redondeo o el recargo minorista, se cambia ACÁ y en ningún otro lado.

   FORMA DE LA LISTA GUARDADA
     { recargo: 0.10,
       cats: [ { id, titulo, marca: ['$ X KG','$ X KG','$ X KG',''], oculta,
                 tablas: [ { id, a: 'Precios x KG', b: 'Precio', cols: ['100 KG','20 kg','5 KG - MINIMO',''], oculta,
                             filas: [ { id, nombre, costo: '2400', esc: ['3000','E-200','3500',''],
                                        min: true, mano: '4700', pres: '1 kg', desc: '…',
                                        oculta: false, sinStock: false } ] } ] } ] }
   `costo`, cada escalón y `mano` son TEXTO: un número ("3000") o una cuenta ("B/0.75",
   "B+5000", "(E/0.9)/6", "5800*10", "@f22.C" = el escalón C del producto f22). Las letras
   son las columnas de la misma fila, como en la planilla.

   MARGEN DE LA TABLA: cada tabla puede tener `margen: ['40','30','20','']`, un % por columna.
   El escalón que vale "%" usa ese margen (la misma cuenta que "Margen %": costo ÷ (1 − margen)).
   Así el margen de toda una línea se cambia en un solo lugar. */
(function (root) {
  const COLS = ['C', 'D', 'E', 'F'];

  /* ---------- Cuentas: un evaluador chico de expresiones ---------- */
  function tokens(s) {
    const out = [], re = /\s*(?:(\d+(?:\.\d+)?)|(@[A-Za-z0-9_]+\.[A-H])|([A-Za-z_]+)|(.))/y;
    let m; re.lastIndex = 0;
    while (re.lastIndex < s.length && (m = re.exec(s))) {
      if (m[1] != null) out.push({ t: 'n', v: parseFloat(m[1]) });
      else if (m[2] != null) out.push({ t: 'x', v: m[2] });
      else if (m[3] != null) out.push({ t: 'w', v: m[3].toUpperCase() });
      else if (m[4] != null && m[4].trim()) out.push({ t: 'o', v: m[4] });
    }
    return out;
  }
  // Evalúa `expr`. `ref(letra)` da el valor de otra columna de la fila; `ext('@id.COL')` el de otra fila.
  function calcular(expr, ref, ext) {
    const tk = tokens(String(expr || '').replace(/^[=+\s]+/, ''));
    let i = 0;
    const ver = () => tk[i], es = (v) => tk[i] && tk[i].t === 'o' && tk[i].v === v;
    function atom() {
      const t = tk[i++];
      if (!t) throw new Error('cuenta incompleta');
      if (t.t === 'n') return t.v;
      if (t.t === 'x') return num(ext(t.v));
      if (t.t === 'o' && t.v === '(') { const v = suma(); if (!es(')')) throw new Error('falta )'); i++; return v; }
      if (t.t === 'w') {
        if (es('(')) {
          i++; const a = [];
          if (!es(')')) { a.push(suma()); while (es(',') || es(';')) { i++; a.push(suma()); } }
          if (!es(')')) throw new Error('falta )'); i++;
          if (t.v === 'CEILING' || t.v === 'MULTIPLO.SUPERIOR') { const m = a[1] || 1; return Math.ceil(Math.round(a[0] * 1e6) / 1e6 / m) * m; }
          if (t.v === 'ROUND' || t.v === 'REDONDEAR') { const p = Math.pow(10, a[1] || 0); return Math.round(a[0] * p) / p; }
          throw new Error('no conozco ' + t.v);
        }
        if (/^[A-H]$/.test(t.v)) return num(ref(t.v));
        throw new Error('no entiendo "' + t.v + '"');
      }
      throw new Error('no entiendo "' + t.v + '"');
    }
    function signo() { if (es('-')) { i++; return -signo(); } if (es('+')) { i++; return signo(); } return atom(); }
    function prod() { let v = signo(); while (es('*') || es('/')) { const o = tk[i++].v, d = signo(); v = o === '*' ? v * d : v / d; } return v; }
    function suma() { let v = prod(); while (es('+') || es('-')) { const o = tk[i++].v, d = prod(); v = o === '+' ? v + d : v - d; } return v; }
    const v = suma();
    if (ver()) throw new Error('sobra "' + ver().v + '"');
    if (typeof v !== 'number' || !isFinite(v)) throw new Error('la cuenta no da un número');
    return v;
  }
  function num(v) { if (v === '' || v == null) return 0; if (typeof v !== 'number') throw new Error('no es un número'); return v; }

  // Lo que el usuario escribe ("6.106,67*6", "$ 4.700", "25%") → texto guardado ("6106.67*6", "4700").
  function normalizar(txt) {
    let s = String(txt == null ? '' : txt).trim().replace(/^[=+]+/, '').replace(/\$/g, '').trim();
    if (!s) return '';
    // Número suelto con formato argentino: puntos de miles, coma decimal.
    if (/^-?[\d.]+(,\d+)?$/.test(s) && !/^\d+\.\d{1,2}$/.test(s)) return s.replace(/\./g, '').replace(',', '.');
    if (/^-?\d+\.\d{1,2}$/.test(s)) return s;
    return s.replace(/(\d)\.(\d{3})(?!\d)/g, '$1$2').replace(/(\d),(\d)/g, '$1.$2').replace(/\s+/g, '').toUpperCase().replace(/@([A-Z0-9_]+)\.([A-H])/g, (m, a, b) => '@' + a.toLowerCase() + '.' + b);
  }

  /* Cómo se le muestra una cuenta a quien carga precios:
       "B/0.75" → margen 25 % · "B+5000" → costo + $5.000 · "3000" → a mano · el resto → cuenta especial. */
  function leerCuenta(expr) {
    const s = String(expr || '').replace(/\s+/g, '');
    if (!s) return { tipo: 'vacio' };
    if (s === '%') return { tipo: 'tabla' };                 // usa el margen que tiene la tabla en esa columna
    if (/^-?\d+(\.\d+)?$/.test(s)) return { tipo: 'mano', valor: parseFloat(s) };
    let m = s.match(/^B\/(0?\.\d+)$/);
    if (m) return { tipo: 'margen', pct: Math.round((1 - parseFloat(m[1])) * 1000) / 10 };
    m = s.match(/^B\+(\d+(\.\d+)?)$/);
    if (m) return { tipo: 'suma', valor: parseFloat(m[1]) };
    return { tipo: 'especial', cuenta: s };
  }
  function armarCuenta(c) {
    if (!c || c.tipo === 'vacio') return '';
    if (c.tipo === 'mano') return String(c.valor);
    if (c.tipo === 'tabla') return '%';
    if (c.tipo === 'margen') { const k = Math.round((1 - c.pct / 100) * 1000) / 1000; if (!(k > 0 && k < 1)) throw new Error('el margen va entre 1 y 99 %'); return 'B/' + k; }
    if (c.tipo === 'suma') return 'B+' + c.valor;
    return String(c.cuenta || '');
  }

  // El margen (%) que la tabla tiene cargado en la columna i, o null si no tiene.
  function margenTabla(t, i) {
    const tx = String(((t && t.margen) || [])[i] == null ? '' : t.margen[i]).trim();
    if (!tx) return null;
    const n = parseFloat(tx);
    return isFinite(n) ? n : null;
  }

  /* ---------- Precios de cada producto ---------- */
  function cadaFila(lista, fn) {
    (lista.cats || []).forEach((c) => (c.tablas || []).forEach((t) => (t.filas || []).forEach((f) => fn(f, t, c))));
  }
  // Devuelve { id: { B, C, D, E, F, H, errores: {col: 'motivo'} } } con los valores calculados (número o '').
  function calcularLista(lista) {
    const porId = {}, tablaDe = {}, out = {}, enCurso = {};
    cadaFila(lista, (f, t) => { porId[f.id] = f; tablaDe[f.id] = t; });
    const texto = (f, col) => {
      const tx = (col === 'B' ? f.costo : col === 'H' ? f.mano : (f.esc || [])[COLS.indexOf(col)]) || '';
      if (String(tx).trim() !== '%') return tx;
      const pct = margenTabla(tablaDe[f.id], COLS.indexOf(col));
      if (pct == null) throw new Error('la tabla no tiene margen en esa columna');
      return armarCuenta({ tipo: 'margen', pct: pct });
    };
    function valor(id, col) {
      const f = porId[id];
      if (!f) throw new Error('no existe el producto ' + id);
      const o = out[id] || (out[id] = { errores: {} });
      if (col in o) return o[col];
      const k = id + '.' + col;
      if (enCurso[k]) throw new Error('la cuenta se llama a sí misma');
      if (!String((col === 'B' ? f.costo : col === 'H' ? f.mano : (f.esc || [])[COLS.indexOf(col)]) || '').trim()) return (o[col] = '');
      enCurso[k] = true;
      try {
        const tx = String(texto(f, col)).trim();
        // Si la celda de la que depende no cierra, esta tampoco (no se la toma como cero).
        const dep = (i2, c2) => { const x = valor(i2, c2); if (out[i2].errores[c2]) throw new Error('depende de una cuenta que no cierra'); return x; };
        o[col] = calcular(tx, (letra) => dep(id, letra), (x) => { const m = x.match(/^@(.+)\.([A-H])$/); return dep(m[1], m[2]); });
      } catch (e) { o[col] = ''; o.errores[col] = e.message; }
      delete enCurso[k];
      return o[col];
    }
    Object.keys(porId).forEach((id) => ['B', 'C', 'D', 'E', 'F', 'H'].forEach((c) => { try { valor(id, c); } catch (e) { out[id].errores[c] = e.message; out[id][c] = ''; } }));
    return out;
  }

  /* ---------- La lista como filas de planilla ---------- */
  const ENC_MIN = ['MINORISTA', 'PRECIO MINORISTA (a mano)', 'PRESENTACIÓN MINORISTA', 'DESCRIPCIÓN'];
  function filasHoja(lista) {
    const val = calcularLista(lista), filas = [];
    (lista.cats || []).forEach((c) => {
      const m = c.marca || [];
      filas.push({ cel: [c.titulo || '', '', m[0] || '', m[1] || '', m[2] || '', m[3] || '', '', '', '', ''], oculta: !!c.oculta });
      (c.tablas || []).forEach((t) => {
        const k = t.cols || [], oc = !!(c.oculta || t.oculta);
        filas.push({ cel: [t.a || '', t.b || '', k[0] || '', k[1] || '', k[2] || '', k[3] || ''].concat(ENC_MIN), oculta: oc });
        (t.filas || []).forEach((f) => {
          const v = val[f.id] || {};
          filas.push({
            id: f.id,
            cel: [f.nombre || '', v.B === undefined ? '' : v.B, v.C, v.D, v.E, v.F, !!f.min, v.H, f.pres || '', f.desc || ''].map((x) => (x === undefined ? '' : x)),
            oculta: !!(oc || f.oculta || f.sinStock),
          });
        });
      });
    });
    return filas;
  }

  /* ---------- COPIA del programa de la planilla (Codigo.gs): no "mejorar" ---------- */
  const COL_MIN = 6, COL_MANO = 7, COL_PRES = 8, COL_DESC = 9;
  function norm_(s) { return String(s == null ? '' : s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim(); }
  function toNum_(v) {
    if (typeof v === 'number') return Math.round(v);
    if (v == null) return 0;
    const s = String(v).replace(/[^0-9.,-]/g, '').replace(/\./g, '').replace(/,/g, '');
    const n = parseInt(s, 10);
    return isNaN(n) ? 0 : n;
  }
  function roundPrice(value, mode) {
    if (typeof value !== 'number' || isNaN(value) || value === 0) return null;
    if (mode === 0) return Math.round(value);
    return Math.ceil(Math.round(value * 100) / 100 / mode) * mode;
  }
  function esEncabezadoMay_(row) {
    const c0 = String(row[0] || '').trim();
    const nn = row.filter((c) => c !== null && c !== '' && String(c).trim() !== '');
    const colsAreText = row.slice(1).every((c) => c === null || c === '' || typeof c === 'string');
    return c0 === 'Producto' || (!!c0 && nn.length > 1 && colsAreText);
  }
  function buildSections(rows) {
    const sections = []; let sec = null, tbl = null;
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      const c0 = String(row[0] || '').trim();
      const nn = row.filter((c) => c !== null && c !== '' && String(c).trim() !== '');
      if (!c0 && nn.length === 0) continue;
      if (c0.indexOf('LISTA DE PRECIOS') >= 0 || c0.indexOf('Actualizada') >= 0) continue;
      if (c0 && row.slice(1).some((c) => typeof c === 'string' && c.indexOf('$') >= 0)) {
        sec = { title: c0, tables: [] }; sections.push(sec); tbl = null; continue;
      }
      if (c0 && String(row[1]) === 'SURTIDAS') {
        sec = { title: c0, tables: [] }; sections.push(sec); tbl = null; continue;
      }
      if (c0 && nn.length === 1 && isNaN(parseFloat(c0))) {
        if (i + 1 < rows.length && esEncabezadoMay_(rows[i + 1])) {
          sec = { title: c0, tables: [] }; sections.push(sec); tbl = null;
        }
        continue;
      }
      if (esEncabezadoMay_(row)) {
        const generico = /^(precio|producto)/i.test(c0);
        if (!sec) { sec = { title: '', tables: [] }; sections.push(sec); }
        if (!tbl || tbl.rows.length > 0) { tbl = { brand: null, sub: null, headers: [], rows: [] }; sec.tables.push(tbl); }
        tbl.headers = row.map((h) => (h !== null ? String(h) : ''));
        tbl.sub = generico ? null : c0;
        if (!generico) {
          const hayKg = tbl.headers.slice(1).some((h) => /\bkg\b/i.test(h));
          tbl.headers[0] = hayKg ? 'PRECIOS X KILO' : 'PRECIOS X UNIDAD';
        }
        continue;
      }
      if (c0 && isNaN(parseFloat(c0)) && row.slice(1).some((c) => typeof c === 'number' && c > 0)) {
        if (!sec) { sec = { title: '', tables: [] }; sections.push(sec); }
        if (!tbl) { tbl = { brand: null, sub: null, headers: [], rows: [] }; sec.tables.push(tbl); }
        const priceRow = { p: c0, v: [] };
        if (row.d) priceRow.d = row.d;
        for (let ci = 1; ci < row.length; ci++) priceRow.v.push(roundPrice(row[ci], 100));
        tbl.rows.push(priceRow);
      }
    }
    sections.forEach((s) => { s.tables = s.tables.filter((t) => t.rows.length > 0); });
    return sections.filter((s) => s.tables.length > 0);
  }
  function buildMinDesdeMostrador_(all, hidden, rec, origen) {
    function txt(v) { return String(v == null ? '' : v).trim(); }
    function esNum(v) { return typeof v === 'number' || /^\s*\$?\s*[\d.,]+\s*$/.test(txt(v)); }
    function vacia(row) { return !row.slice(0, 6).some((c) => txt(c) !== ''); }
    function esEnc(row) {
      if (!txt(row[0])) return false;
      let hay = false;
      for (let c = 2; c <= 5; c++) { const t = txt(row[c]); if (!t) continue; if (esNum(row[c])) return false; hay = true; }
      return hay;
    }
    function kgDe(s) {
      const t = norm_(s);
      if (!/\bkg\b/.test(t) || /caja|paquete|bolsa|bandeja/.test(t)) return null;
      const m = t.match(/(\d+(?:[.,]\d+)?)\s*kg/);
      return m ? parseFloat(m[1].replace(',', '.')) : 1;
    }
    function kgPres(s) {
      const m = txt(s).match(/^(\d+(?:[.,]\d+)?)?\s*kg$/i);
      return m ? (m[1] ? parseFloat(m[1].replace(',', '.')) : 1) : null;
    }
    function bonito(lab) {
      let t = txt(lab).toLowerCase().replace(/\s+/g, ' ');
      if (t === 'x 1' || t === 'x unidad') return 'Unidad';
      if (/caj[oó]n/.test(t)) return '1 cajón';
      if (/caja/.test(t)) return '1 caja';
      t = t.replace(/^x\s+(1\s+)?/, '1 ');
      return t || 'Unidad';
    }
    function limpiaCat(s) { return txt(s).replace(/\s*\(.*?\)\s*$/, '').replace(/\s+X\s+(KG|KILO|UNIDAD)$/i, ''); }
    function redondea(v, m) { return Math.ceil(Math.round(v * 100) / 100 / m) * m; }

    const DESC = 0.05, out = [];
    let cat = '', catRaw = '', sub = '', cols = null;
    for (let r = 0; r < all.length; r++) {
      if (hidden[r]) continue;
      const row = all[r], c0 = txt(row[0]);
      if (vacia(row) && !txt(row[COL_MANO])) continue;
      if (c0.indexOf('LISTA DE PRECIOS') >= 0 || c0.indexOf('Actualizada') >= 0) continue;
      const conSigno = row.slice(2, 6).some((c) => txt(c).indexOf('$') >= 0 && !esNum(c));
      const soloA = c0 && row.slice(1, 6).every((c) => !txt(c)) && !txt(row[COL_MANO]);
      if (c0 && (conSigno || soloA)) {
        let sig = r + 1;
        while (sig < all.length && (hidden[sig] || vacia(all[sig]))) sig++;
        if (conSigno || (sig < all.length && esEnc(all[sig]))) { catRaw = c0; cat = limpiaCat(c0); sub = cat; cols = null; continue; }
      }
      if (esEnc(row)) {
        sub = /^(precio|producto)/i.test(c0) ? cat : c0;
        cols = {};
        for (let c = 2; c <= 5; c++) cols[c] = txt(row[c]);
        continue;
      }
      if (!c0 || row[COL_MIN] !== true) continue;
      const desc = txt(row[COL_DESC]), pres = txt(row[COL_PRES]), mano = toNum_(row[COL_MANO]);
      const troz = norm_(catRaw).indexOf('trozado') >= 0, elab = norm_(catRaw).indexOf('elaborado') >= 0;
      const agrupa = mano > 0;
      const push = (variedad, precio) => {
        let nombre = c0; const i = c0.indexOf(' - ');
        if (agrupa && i > 0 && !/^\d+(?:[.,]\d+)?\s*kg$/i.test(variedad)) { nombre = c0.slice(0, i).trim(); variedad = c0.slice(i + 3).trim(); }
        out.push({ cat: cat, sub: sub, nombre: nombre, desc: desc, variedad: variedad, precio: precio });
        if (origen) origen.push(r);            // agregado: de qué fila salió (no cambia lo publicado)
      };
      if (mano) {
        const kgm = kgPres(pres);
        push(kgm ? kgm + ' kg' : (pres || 'Unidad'), mano);
        continue;
      }
      let ult = -1;
      for (let k = 5; k >= 2; k--) if (typeof row[k] === 'number' && row[k] > 0) { ult = k; break; }
      if (ult < 0) continue;
      // Esta regla NO está en la copia guardada del programa de la planilla, pero la planilla publicada
      // la cumple (bondiola: presentación "Caja de 25 kg" → precio de la columna "1 CAJA", no el de la pieza):
      // si la presentación nombra una forma y hay una columna de esa forma, el precio sale de esa columna.
      const forma = (norm_(pres).match(/caj[o]n|caja|paquete|bolsa|bandeja|pieza|maple/) || [])[0];
      if (forma && cols && norm_(cols[ult]).indexOf(forma) < 0) {
        for (let k = ult - 1; k >= 2; k--) if (typeof row[k] === 'number' && row[k] > 0 && norm_(cols[k]).indexOf(forma) >= 0) { ult = k; break; }
      }
      const base = roundPrice(row[ult], 100);
      const lab = cols ? cols[ult] : '';
      const kgLab = kgDe(lab);
      if (troz && kgLab) {
        let v = base;
        [5, 3, 1].forEach((kg) => { v = v * (1 + rec); push(kg + ' kg', redondea(v, 100)); });
      } else if (elab && kgLab) {
        let e = base * (1 + rec);
        push('1 kg', redondea(e, 500));
        e = e * (1 - DESC); push('2 kg', redondea(e, 500));
        e = e * (1 - DESC); push('5 kg', redondea(e, 500));
      } else if (kgLab || kgPres(pres)) {
        push('1 kg', redondea(base * (1 + rec), 500));
      } else {
        push(pres || bonito(lab), redondea(base * (1 + rec), 500));
      }
    }
    return out;
  }
  /* ---------- fin de la copia ---------- */

  // La lista MAYORISTA publicada (misma forma que la de la planilla).
  function feedMayorista(lista) {
    const rows = [];
    filasHoja(lista).forEach((f) => {
      if (f.oculta) return;
      const c = f.cel, pub = [c[0], c[2], c[3], c[4], c[5]];           // sin B: el costo nunca se publica
      if (!pub.some((x) => x !== null && x !== '')) return;
      pub.d = String(c[COL_DESC] == null ? '' : c[COL_DESC]).trim();
      rows.push(pub);
    });
    return buildSections(rows);
  }
  // Los renglones de la lista MINORISTA publicada.
  function feedMinorista(lista) {
    const fs = filasHoja(lista), hidden = {};
    fs.forEach((f, i) => { if (f.oculta) hidden[i] = true; });
    const rec = typeof lista.recargo === 'number' && lista.recargo > 0 ? lista.recargo : 0.10;
    return buildMinDesdeMostrador_(fs.map((f) => f.cel), hidden, rec);
  }

  // Qué ve el cliente minorista de cada producto: { id: [ { variedad, precio } ] }.
  function minoristaPorProducto(lista) {
    const fs = filasHoja(lista), hidden = {}, origen = [], out = {};
    fs.forEach((f, i) => { if (f.oculta) hidden[i] = true; });
    const rec = typeof lista.recargo === 'number' && lista.recargo > 0 ? lista.recargo : 0.10;
    buildMinDesdeMostrador_(fs.map((f) => f.cel), hidden, rec, origen).forEach((p, i) => {
      const id = fs[origen[i]].id; if (!id) return;
      (out[id] || (out[id] = [])).push({ variedad: p.variedad, precio: p.precio });
    });
    return out;
  }
  // Los precios mayoristas tal como se publican (redondeados para arriba a $100): { id: [C, D, E, F] }.
  function mayoristaPorProducto(lista) {
    const val = calcularLista(lista), out = {};
    Object.keys(val).forEach((id) => { out[id] = COLS.map((c) => roundPrice(val[id][c], 100)); });
    return out;
  }
  // Problemas que impiden guardar. Vacío = se puede guardar.
  function validar(lista) {
    const prob = [], ids = {}, val = calcularLista(lista);
    if (!lista || !Array.isArray(lista.cats)) return ['La lista está vacía o rota'];
    lista.cats.forEach((c) => {
      if (!String(c.titulo || '').trim()) prob.push('Hay una categoría sin nombre');
      (c.tablas || []).forEach((t) => [0, 1, 2, 3].forEach((i) => {
        const tx = String((t.margen || [])[i] == null ? '' : t.margen[i]).trim(), p = margenTabla(t, i);
        if (tx && !(p >= 1 && p <= 99)) prob.push((t.a || c.titulo) + ': el margen va entre 1 y 99 %');
      }));
      (c.tablas || []).forEach((t) => (t.filas || []).forEach((f) => {
        const n = String(f.nombre || '').trim();
        if (!n) prob.push('Hay un producto sin nombre en ' + c.titulo);
        if (!f.id || ids[f.id]) prob.push('Producto repetido por dentro: ' + n);
        ids[f.id] = true;
        const e = (val[f.id] || {}).errores || {};
        Object.keys(e).forEach((col) => prob.push(n + ': la cuenta ' + (col === 'B' ? 'del costo' : col === 'H' ? 'del precio minorista' : 'del escalón ' + (COLS.indexOf(col) + 1)) + ' no cierra (' + e[col] + ')'));
        ['B', 'C', 'D', 'E', 'F', 'H'].forEach((col) => { const v = (val[f.id] || {})[col]; if (typeof v === 'number' && v < 0) prob.push(n + ': da un precio negativo'); });
      }));
    });
    return prob;
  }
  // Quién usa el precio de este producto en su cuenta (para no borrar algo de lo que otro depende).
  function usadoPor(lista, id) {
    const out = [];
    cadaFila(lista, (f) => { if (f.id !== id && [f.costo, f.mano].concat(f.esc || []).some((t) => String(t || '').indexOf('@' + id + '.') >= 0)) out.push(f.nombre); });
    return out;
  }

  /* ---------- Comparar dos listas publicadas (la de Rutas contra la de la planilla) ---------- */
  // Devuelve un array de diferencias en palabras; vacío = idénticas.
  function compararMayorista(a, b) {
    const dif = [], plano = (L) => { const m = new Map(); (L || []).forEach((s) => s.tables.forEach((t) => t.rows.forEach((r) => m.set([s.title, t.sub || '', r.p].join(' › '), { v: r.v, d: r.d || '', h: t.headers })))); return m; };
    const A = plano(a), B = plano(b);
    A.forEach((x, k) => {
      const y = B.get(k);
      if (!y) return dif.push('Solo en Rutas: ' + k);
      if (JSON.stringify(x.v) !== JSON.stringify(y.v)) dif.push(k + ': precios ' + JSON.stringify(x.v) + ' en Rutas y ' + JSON.stringify(y.v) + ' en la planilla');
      if (x.d !== y.d) dif.push(k + ': cambia la descripción');
      if (JSON.stringify(x.h.map((h) => h.trim())) !== JSON.stringify(y.h.map((h) => h.trim()))) dif.push(k + ': cambian los títulos de las columnas');
    });
    B.forEach((y, k) => { if (!A.has(k)) dif.push('Solo en la planilla: ' + k); });
    if (!dif.length && JSON.stringify([...A.keys()]) !== JSON.stringify([...B.keys()])) dif.push('Los productos son los mismos pero cambia el orden');
    return dif;
  }
  function compararMinorista(a, b) {
    const dif = [], clave = (p) => [p.cat, p.sub, p.nombre, p.variedad].join(' › ');
    const A = new Map((a || []).map((p) => [clave(p), p])), B = new Map((b || []).map((p) => [clave(p), p]));
    A.forEach((x, k) => {
      const y = B.get(k);
      if (!y) return dif.push('Solo en Rutas: ' + k);
      if (x.precio !== y.precio) dif.push(k + ': $' + x.precio + ' en Rutas y $' + y.precio + ' en la planilla');
      if ((x.desc || '') !== (y.desc || '')) dif.push(k + ': cambia la descripción');
    });
    B.forEach((y, k) => { if (!A.has(k)) dif.push('Solo en la planilla: ' + k); });
    if (!dif.length && JSON.stringify((a || []).map(clave)) !== JSON.stringify((b || []).map(clave))) dif.push('Los productos son los mismos pero cambia el orden');
    return dif;
  }

  const api = { COLS, margenTabla, calcular, normalizar, leerCuenta, armarCuenta, cadaFila, calcularLista, filasHoja, feedMayorista, feedMinorista, minoristaPorProducto, mayoristaPorProducto, validar, usadoPor, compararMayorista, compararMinorista, roundPrice };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) { root.GDO = root.GDO || {}; root.GDO.Precios = api; }
})(typeof window !== 'undefined' ? window : null);
