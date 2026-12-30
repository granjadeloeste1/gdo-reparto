/* ====== Vista: Producción (comanda del día) ======
   Lo que hay que preparar, leído de TODOS los pedidos de un día — los que van a
   domicilio y los que el cliente pasa a buscar, que también se producen.

   Dos listas, a propósito:
   1. LA COMANDA: los productos sumados entre todos los pedidos, SIN decir de
      quién es cada cosa. Es la hoja que va al sector de producción: no necesitan
      saber a qué cliente pertenece cada kilo, necesitan el total a preparar.
   2. EL DETALLE: pedido por pedido, con cliente, horario y aclaraciones. Es la
      hoja de control para armar cada pedido una vez que la mercadería está.

   Las dos se imprimen y se bajan a Excel. Todo se calcula en el momento desde
   /pedidos: no hay ningún número guardado que pueda quedar viejo.

   OJO con las unidades: NO se suman cantidades de distinta unidad bajo el mismo
   producto (20 cajones y 5 kg de pollo no son 25 de nada). El agrupador es
   producto + unidad, y el nombre se normaliza con la misma función que el CRM
   para que "Milanesa de pollo" y "Milanesas de Pollo" sean lo mismo. */
window.GDO = window.GDO || {}; GDO.Views = GDO.Views || {};
(function () {
  const { Store } = GDO;
  const { esc, toast, confirmDlg, esRetiro, fechaEfectiva, diaSemanaDe, vendedorChip } = GDO.UI;

  const fmtM = (n) => '$' + Math.round(Number(n) || 0).toLocaleString('es-AR');
  const nUm = (n) => {
    const x = Math.round((Number(n) || 0) * 100) / 100;
    return x.toLocaleString('es-AR');
  };
  const iso = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  const hoyISO = () => iso(new Date());
  const masDias = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return iso(d); };
  /* Kilos de un renglón: los declarados, o los que se deducen de la unidad
     ("12 kg" son 12 kilos) o del peso del bulto que dice el nombre ("SUPREMA
     CONGELADA … X 12 KG" × 2 cajas = 24 kg). Un cajón de pollo no declara kilos
     —depende de las aves—, así que ahí devuelve 0 y la columna queda vacía. */
  const kgDe = (it) => (GDO.Lista ? GDO.Lista.kgDeItem(it) : (Number(it && it.kg) || 0));
  /* Unidad NORMALIZADA del renglón: "u" y "un" son la misma cosa (si no, salían
     sumas absurdas como "27 u + 1 un"), y si la unidad guardada no dice nada
     pero el nombre declara el envase ("… (1 caja)"), esa es la unidad real. */
  const uniDe = (it) => {
    const u = GDO.Lista ? GDO.Lista.unidadDeItem(it) : String((it && (it.unidad || it.u)) || '').trim();
    // "1 unidad" de algo que la lista vende por maple, bandeja o bolsa es 1 maple, 1 bandeja, 1 bolsa.
    return u === 'unidad' ? (unidadLista(nomProd(it)) || u) : u;
  };
  /* NOMBRE del producto. Lo que se pide suelto (una pieza de bondiola) tiene que
     decirlo: con el nombre de la fila ("… X CAJA DE 20 KG") la comanda mandaba a
     preparar cajas en vez de piezas. Ver GDO.Lista.nombreItem. */
  const nomDe = (it) => (GDO.Lista ? GDO.Lista.nombreItem(it) : String((it && (it.producto || it.nombre)) || '').trim());
  /* Lo que se MUESTRA como producto: el nombre tal cual está en la lista, SIN la
     presentación que le agrega el sistema a las formas sueltas (" · PAQUETE DE
     2,5 KG", " · POR KG", " · PIEZA SUELTA"). La presentación va en las columnas
     Total · Fracción · Cantidad; en el nombre solo si es parte del nombre real. */
  /* Nombre del PRODUCTO a mostrar: la fila de la lista, pero sin el envase que no
     va entre paréntesis ("BONDIOLA IMPORTADA X CAJA DE 20 KG" → "BONDIOLA
     IMPORTADA"): la caja o la pieza son la FRACCIÓN y van en su columna. Lo que
     está entre paréntesis sí queda: "(6X1KG)" dice cuánto trae cada paquete. */
  /* El mismo producto a veces llega con la cantidad pegada al nombre: la página de la suprema guarda
     "SUPREMA CONGELADA BELLO - IQF X 10 KG (1 caja)". Eso NO es otro producto: se saca el "(1 caja)"
     para que la comanda lo sume en una sola línea. (No toca "(6X1KG)", que sí describe el envase.) */
  const RE_CANT_NOMBRE = /\s*\(\s*(?:x\s*\d+|\d+\s*(cajas?|caj[oó]n(es)?|unidad(es)?|bultos?|paquetes?|maples?|bandejas?|bolsas?|piezas?))\s*\)\s*$/i;
  // La descripción de la lista, que algunos pedidos traen pegada al nombre: "(Precio x unidad (CONGELADO))".
  const RE_DESC_NOMBRE = /\s*\((precio x|pollo econ[oó]mico|trozado de)\b.*$/i;
  /* SIEMPRE con el rubro adelante (GDO.Lista.claro): en la lista los canelones figuran como "RICOTA Y
     VERDURA (BANDEJA…)", y así, sin la palabra CANELONES, en la comanda no se encontraban. */
  const nomProd = (it) => { const n = nomPelado(it); return GDO.Lista && GDO.Lista.claro ? GDO.Lista.claro(n) : n; };
  const nomPelado = (it) => filaDe(it).replace(RE_DESC_NOMBRE, '').replace(RE_CANT_NOMBRE, '').replace(/\s+X\s+CAJ(AS?|[OÓ]N(ES)?)\s+(DE\s+)?\d+(?:[.,]\d+)?\s*KGS?\.?\s*$/i, '').trim();
  const filaDe = (it) => {
    // Algunos pedidos traen la sección pegada: "TROZADO DE POLLO FRESCO › CUARTO TRASERO".
    const orig = String((it && (it.producto || it.nombre)) || '').replace(/^.*›\s*/, '').trim();
    const eq = (GDO.Lista && GDO.Lista.equivDe) ? GDO.Lista.equivDe(orig) : null;   // minorista → mayorista
    let n = eq ? eq.n : orig;
    // Si el pedido guardó el nombre de una forma suelta, volvemos a la fila de la lista.
    if (n.indexOf(' · ') >= 0) {
      const op = GDO.Lista && GDO.Lista.opcionPara ? GDO.Lista.opcionPara(n, 'mayorista') : null;
      n = (op && op.fila) ? op.fila : n.split(' · ')[0].trim();
    }
    return n;
  };
  const largo = (isoStr) => {
    if (!isoStr) return '';
    const d = new Date(isoStr + 'T00:00:00');
    const M = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
    return diaSemanaDe(isoStr) + ' ' + d.getDate() + ' de ' + M[d.getMonth()] + ' de ' + d.getFullYear();
  };

  // Estado de la pantalla (se conserva mientras no se cambie de sección).
  let dia = hoyISO();
  let incluirCerrados = false;   // sumar también lo ya entregado/retirado
  let unoPorHoja = false;        // al imprimir los pedidos para armar: uno por hoja
  /* MAYORISTA y MINORISTA van en PLANILLAS SEPARADAS (pedido del usuario): se
     preparan distinto (cajas y cajones contra bolsas de 1, 2 y 5 kg), así que cada
     una tiene su comanda, sus pedidos para armar y su impresión. 'todas' las junta. */
  /* QUÉ PEDIDOS ENTRAN (pedido del usuario, nov-2026): se tildan uno, dos o los
     tres tipos — RETIRO EN SUCURSAL, DOMICILIOS, REPARTO MAYORISTA — y la
     comanda, los pedidos para armar, el PDF y el Excel salen SOLO con lo tildado.
     Con los tres tildados sale todo junto en la misma comanda. Reemplaza a las
     planillas "Mayorista / Minorista / Ambas". Ver GDO.UI.tipoDe. */
  const { tipoDe, TIPOS, TIPO_T, TIPO_IC } = GDO.UI;
  const tiposSel = { retiro: true, rep_min: true, rep_may: true };
  const tiposOn = () => TIPOS.filter((t) => tiposSel[t]);
  const todosLosTipos = () => tiposOn().length === TIPOS.length;
  // Título de la hoja: "REPARTO MAYORISTA", "RETIRO EN SUCURSAL + DOMICILIOS"…
  const tituloTipos = () => tiposOn().map((t) => TIPO_T[t].toUpperCase()).join(' + ');
  const slugTipos = () => (todosLosTipos() ? 'todo' : tiposOn().map((t) => ({ retiro: 'retiro', rep_min: 'domicilios', rep_may: 'reparto-mayorista' })[t]).join('+'));
  let _listasPedidas = false;    // las listas de precios se piden una vez por sesión

  /* ═══════ CATEGORÍAS ═══════
     La comanda y la hoja de armado van separadas por categoría, EN EL MISMO ORDEN
     que la lista de precios (Cajones de pollo, Trozado, Elaborados…): así el que
     prepara recorre la cámara igual que la lista. La categoría sale de buscar el
     producto en la lista mayorista (y si no está, en la minorista). Lo que no está
     en ninguna (un producto cargado a mano con otro nombre) va a "OTROS". */
  const OTROS = 'OTROS PRODUCTOS';
  const sinForma = (s) => String(s || '').split(' · ')[0].trim();
  const sinParen = (s) => String(s || '').replace(/\s*\([^)]*\)\s*$/, '').trim();
  /* El nombre pelado, sin el envase ni el peso: "BOCADITOS DE ESPINACA" (así lo guarda la tienda) es
     "BOCADITOS DE ESPINACA X 5 KG" de la lista. Solo se usa para saber la CATEGORÍA. */
  const pelado = (s) => {
    const n = sinParen(sinParen(sinForma(s)).replace(/\s+(RETAIL|GRANEL)\b/gi, '').replace(/\s+X\s+\d+(?:[.,]\d+)?\s*KGS?\.?\s*$/i, ''));
    return (GDO.CRM ? GDO.CRM.prodKey(n) : n.toLowerCase()).replace(/\bde\s+/g, '');
  };
  function opcionPelada(nom) {
    const k = pelado(nom);
    if (!k || !GDO.Lista.opciones) return null;
    return GDO.Lista.opciones('mayorista').find((o) => pelado(o.nombre) === k)
      || GDO.Lista.opciones('minorista').find((o) => pelado(o.nombre) === k) || null;
  }
  const clave = (s) => (GDO.CRM ? GDO.CRM.prodKey(s) : String(s).toLowerCase());
  /* QUÉ PRODUCTO ES, para sumarlo en un solo renglón: el de la lista. "CHURRASQUITO DE POLLO" y
     "CHURRASQUITO DE POLLO (CONGELADO) X 1 KG" son el mismo. Solo si en la lista hay UNO que se llame
     así: con dos (medallón x 5 kg y x 6 kg, milanesa de suprema y de pata y muslo) no se adivina. */
  // Los productos de las dos listas: clave → { p: nombre pelado, us: en qué unidades se vende }.
  let _cat = null, _catDe = '';
  function catalogo() {
    if (!GDO.Lista || !GDO.Lista.opciones) return {};
    const ls = ['mayorista', 'minorista'].map((l) => GDO.Lista.opciones(l));
    const firma = ls.map((ops) => ops.length + ':' + ops.map((o) => (o.fila || '') + o.nombre + o.unidad).join('|')).join('#');
    if (_cat && _catDe === firma) return _cat;
    _cat = {}; _catDe = firma;
    ls.forEach((ops) => ops.forEach((o) => {
      const n = nomProd({ producto: o.fila || o.nombre }), k = clave(n);
      const x = _cat[k] || (_cat[k] = { p: pelado(n), us: [] });
      if (x.us.indexOf(o.unidad) < 0) x.us.push(o.unidad);
    }));
    return _cat;
  }
  function claveProducto(nom) {
    const k = clave(nom), deLista = catalogo();
    if (deLista[k]) return k;
    const p = pelado(nom), iguales = Object.keys(deLista).filter((x) => deLista[x].p === p);
    return iguales.length === 1 ? iguales[0] : k;
  }
  // La unidad en que se vende, solo si es una sola y no es por kilo.
  function unidadLista(nom) {
    const x = catalogo()[claveProducto(nom)];
    return x && x.us.length === 1 && x.us[0] !== 'kg' ? x.us[0] : '';
  }
  function opcionDe(nom) {
    if (!GDO.Lista || !GDO.Lista.opcionPara) return null;
    return GDO.Lista.opcionPara(nom, 'mayorista')
      || GDO.Lista.opcionPara(sinForma(nom), 'mayorista')
      || GDO.Lista.opcionPara(sinParen(sinForma(nom)), 'mayorista')
      || opcionPelada(nom);
  }
  // Orden de las categorías: el de la lista mayorista, después las de la minorista.
  function ordenCategorias() {
    const orden = {};
    let i = 0;
    const may = (GDO.Lista && GDO.Lista.opciones) ? GDO.Lista.opciones('mayorista') : [];
    const min = (GDO.Lista && GDO.Lista.opciones) ? GDO.Lista.opciones('minorista') : [];
    may.forEach((o) => { const c = o.seccion || OTROS; if (orden[c] == null) orden[c] = i++; });
    min.forEach((o) => { const c = String(o.seccion || '').split(' · ')[0] || OTROS; if (orden[c] == null) orden[c] = 1000 + i++; });
    return orden;
  }
  /* Escrito a mano y sin figura en la lista: el rubro se saca de la palabra que lo dice. "Canelones de
     carne" va con los canelones, no perdido al final en "OTROS PRODUCTOS". */
  const RUBROS = [[/CANELON/i, /CANELON/i], [/SOJA/i, /SOJA/i], [/VEGANA/i, /VEGAN/i], [/TEQUE/i, /TEQUE/i], [/^TARTA/i, /TARTA/i], [/HUEVO|MAPLE/i, /HUEVO/i],
    [/REBOZADOR|PAN RALLADO/i, /REBOZADOR/i], [/^SUPREMA.*CONGELADA/i, /SUPREMA CONGELADA/i], [/^POLLO (FRESCO|SECO)/i, /CAJONES/i], [/^PAPAS?\b/i, /PAPAS/i],
    [/MERLUZA A LA ROMANA/i, /ARTICO/i], [/MEDALL|NUGGET|PATITAS|DINOS|FORMITAS|BOCADITOS|CA[ÑN]ONCITOS/i, /GRANGYS/i], [/^(BONDIOLA|MATAMBRITO|CARRE|PECHITO)/i, /CERDO|BONDIOLA/i], [/^(HAMBURGUESA|MILANESA|ALB[OÓ]NDIGA|ARROLLADO)/i, /ELABORADOS/i]];
  function rubroPorNombre(nom) {
    const r = RUBROS.find((x) => x[0].test(nom));
    if (!r) return OTROS;
    return Object.keys(ordenCategorias()).find((c) => r[1].test(c)) || OTROS;
  }
  function categoriaDe(it) {
    const op = opcionDe(nomDe(it)) || opcionDe(nomProd(it));
    if (!op) return rubroPorNombre(nomProd(it));
    const s = String(op.seccion || '').trim();
    // En la minorista la sección es "Categoría · Subcategoría": va la categoría.
    return (op.lista === 'minorista' ? s.split(' · ')[0] : s) || OTROS;
  }
  const posCat = (orden, cat) => (cat === OTROS ? 99999 : (orden[cat] != null ? orden[cat] : 50000));

  /* Pedidos de ese día. Se van los "no entregados" (el cliente no se los llevó)
     y, salvo que se pida, también los ya cerrados: si la comanda se imprime a
     media mañana, lo que ya salió no hay que volver a producirlo. */
  // Localidad para agrupar la hoja de armado: sin tildes ni aclaraciones entre paréntesis,
  // "El Palomar" = "Palomar". r = 0 el resto, 1 Villa Tesei, 2 Hurlingham, 3 William Morris.
  function locNombre(p) {
    return String(p.localidad || '').replace(/\([^)]*\)?/g, ' ').replace(/\s+/g, ' ').trim();
  }
  function locOrden(p) {
    const k = locNombre(p).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/^el\s+/, '').trim();
    let r = 0;
    if (/tesei/.test(k)) r = 1;
    else if (/morris/.test(k)) r = 3;
    else if (/hurlingham/.test(k)) r = 2;
    return { r: r, k: k || 'zzz' };
  }
  function pedidosDelDia(todosTipos) {
    return (Store.pedidos() || []).filter((p) => {
      if (fechaEfectiva(p) !== dia) return false;
      if (p.estado === 'no_entregado') return false;
      if (!incluirCerrados && p.estado === 'entregado') return false;
      if (!todosTipos && !tiposSel[tipoDe(p)]) return false;
      return true;
    }).sort((a, b) => {
      /* Primero los retiros (el cliente los viene a buscar y hay hora). Los envíos van
         AGRUPADOS POR LOCALIDAD, uno atrás del otro (pedido de Matías, 20-nov-2026), y
         Villa Tesei, Hurlingham y William Morris al final, en ese orden. */
      const ra = esRetiro(a) ? 0 : 1, rb = esRetiro(b) ? 0 : 1;
      if (ra !== rb) return ra - rb;
      if (ra) {
        const la = locOrden(a), lb = locOrden(b);
        if (la.r !== lb.r) return la.r - lb.r;
        if (la.k !== lb.k) return la.k.localeCompare(lb.k, 'es');
      }
      const va = a.ventana || 'zz', vb = b.ventana || 'zz';
      if (va !== vb) return va < vb ? -1 : 1;
      return String(a.cliente || '').localeCompare(String(b.cliente || ''));
    });
  }

  /* LA COMANDA: los productos sumados entre todos los pedidos.
     UNA fila por producto, pero las cantidades se suman POR UNIDAD: 20 cajones y
     5 kg de pollo no son "25" de nada. Si un producto viene en dos unidades, la
     fila muestra las dos ("2 cajones + 15 kg"), que es lo que hay que preparar. */
  /* TOTAL · FRACCIÓN · CANTIDAD de un renglón. "Milanesa de pollo: 10 kg en
     fracciones de 2 kg, 5 unidades" no es lo mismo que "10 kg en una bolsa": el
     que prepara necesita las tres cosas.
       - La fracción la dice el pedido si la guardó (`fraccionKg`, y `bultos`),
         o se deduce del envase (una caja "X 10 KG", un paquete de 2,5 kg).
       - Lo que se pide por kilo sin fracción (a granel) solo tiene total.
       - Lo que no tiene peso (un cajón de pollo, una tarta) se cuenta en su
         unidad: total = cantidad, y la fracción es el envase. */
  /* REGLA DE LOS PARÉNTESIS DEL NOMBRE (pedido del usuario):
     "(6X1KG)" o "(6 X 2,5 KG)" en el nombre = la caja trae 6 PAQUETES de 1 kg
     (o de 2,5 kg). La fracción es el PAQUETE, y como su peso ya lo dice el nombre,
     en la columna Fracción va solo "paquete". 3 kg de un producto "(6X1KG)" son
     3 paquetes. Lo mismo con unidades: "(10X8 UNI)" = paquetes de 8 unidades. */
  const RE_PACK = /\(\s*(\d+)\s*X\s*(\d+(?:[.,]\d+)?)\s*(KGS?|KILOS?|UNI\w*|U)\s*\)/i;
  const r2 = (n) => Math.round(n * 100) / 100;
  function partesDe(it) {
    const cant = Number(it.cantidad != null ? it.cantidad : it.cant) || 0;
    const uni = uniDe(it);
    const fila = filaDe(it);
    const fk = Number(it.fraccionKg) || 0;
    // 1) El pedido guardó la fracción (lo que se elige en la tienda): manda.
    if (fk) {
      const total = uni === 'kg' ? cant : cant * fk;
      return { total: total, totUni: 'kg', frac: nUm(fk) + ' kg', fk: fk, cant: Number(it.bultos) || (uni === 'kg' ? r2(cant / fk) : cant) };
    }
    // 2) El nombre trae "(N X F KG)" / "(N X F UNI)": la fracción es el paquete.
    const m = RE_PACK.exec(fila);
    if (m) {
      const n = parseInt(m[1], 10) || 1;
      const f = parseFloat(m[2].replace(',', '.')) || 0;
      const enKg = /^K/i.test(m[3]);
      const tu = enKg ? 'kg' : 'unidad';
      if (f) {
        if (uni === 'kg' && enKg) return { total: cant, totUni: 'kg', frac: 'paquete', fk: f, cant: r2(cant / f) };
        if (uni === 'caja' || uni === 'cajón') return { total: r2(cant * n * f), totUni: tu, frac: unidadTxt(uni, 1), fk: n * f, cant: cant };
        if (uni !== 'kg') return { total: r2(cant * f), totUni: tu, frac: 'paquete', fk: f, cant: cant };
      }
    }
    // 3) Por kilo, sin fracción conocida: solo el total.
    if (uni === 'kg') return { total: cant, totUni: 'kg', frac: '', fk: 0, cant: null };
    // 4) Bulto con peso. Si el peso YA está en el nombre que se muestra ("SUPREMA
    //    CONGELADA … X 10 KG"), la fracción es solo el envase; si no (la pieza de
    //    bondiola, o la caja que se sacó del nombre), se aclara el peso.
    const env = unidadTxt(uni, 1);
    const kg = kgDe(it);
    if (kg && cant) {
      const fkg = Math.round(kg / cant * 1000) / 1000;
      /* "Ya está en el nombre" = el nombre dice ESE peso. Antes se miraba si el pedido traía los kilos
         guardados, y la misma caja salía en dos renglones: "caja de 10 kg" (cargada en el panel, que
         guarda los kilos) y "caja" (pedida en la página, que no los guarda). */
      const mN = /(\d+(?:[.,]\d+)?)\s*KGS?\b/i.exec(nomProd(it));
      const enNombre = !!mN && Math.abs(parseFloat(mN[1].replace(',', '.')) - fkg) < 0.001;
      return { total: r2(kg), totUni: 'kg', frac: enNombre ? env : env + ' de ' + nUm(fkg) + ' kg', fk: fkg, cant: cant };
    }
    return { total: cant, totUni: uni, frac: env, fk: 0, cant: cant };
  }
  const totalTxt = (x) => nUm(x.total) + ' ' + (x.totUni === 'kg' ? 'kg' : unidadTxt(x.totUni, x.total));
  /* PRESENTACIONES DE LA LISTA MINORISTA. Ahí cada producto por kilo viene en
     bolsas fijas, que son las filas de la hoja: alitas en bolsas de 3 kg, la
     milanesa de suprema en 1, 2 y 5 kg. El pedido guarda el total (alitas 6 kg) y
     con esas bolsas se sabe la fracción: 3 kg × 2. Si hay varias bolsas posibles
     se usan las más grandes que entran (7 kg = 5 kg × 1 + 2 kg × 1); lo que no
     llega a una bolsa queda suelto. Solo para pedidos MINORISTAS: en la mayorista
     los "5 / 60 / 100 kg" son escalones de precio, no bolsas. */
  function bolsasMinorista(it) {
    if (!GDO.Lista || !GDO.Lista.opcionPara) return [];
    const op = GDO.Lista.opcionPara(String(it.producto || it.nombre || ''), 'minorista');
    if (!op || op.lista !== 'minorista' || op.unidad !== 'kg' || !op.tiers) return [];
    return op.tiers.map((t) => Number(t.min) || 0).filter((m) => m > 0)
      .filter((m, i, a) => a.indexOf(m) === i).sort((a, b) => b - a);
  }
  // Una o más "partes" (renglones) por ítem del pedido.
  function partesLista(it, p) {
    const x = partesDe(it);
    if (!(p && p.lista === 'minorista') || x.totUni !== 'kg' || x.fk || x.cant != null) return [x];
    const bolsas = bolsasMinorista(it);
    if (!bolsas.length) return [x];
    let resto = x.total;
    const out = [];
    bolsas.forEach((m) => {
      const n = Math.floor(resto / m + 1e-9);
      if (n > 0) { out.push({ total: r2(n * m), totUni: 'kg', frac: nUm(m) + ' kg', fk: m, cant: n }); resto = r2(resto - n * m); }
    });
    if (resto > 0.001) out.push({ total: resto, totUni: 'kg', frac: '', fk: 0, cant: null });
    return out.length ? out : [x];
  }
  const fracTxt = (x) => x.frac || '—';
  const cantNum = (x) => (x.cant == null ? '—' : nUm(x.cant));
  /* Renglón de la COMANDA: un producto, con sus presentaciones una debajo de la otra
     ("5 kg × 2" y "1 kg × 1"). Lo que va sin fracción dice "a granel" y cuánto. */
  const totalFila = (r) => r.totales.map(totalTxt).join(' + ');
  const fracsFila = (r) => (r.partes.length === 1 ? [fracTxt(r.partes[0])] : r.partes.map((x) => x.frac || 'a granel'));
  const cantsFila = (r) => (r.partes.length === 1 ? [cantNum(r.partes[0])] : r.partes.map((x) => (x.cant == null ? totalTxt(x) : nUm(x.cant))));

  const SIN_NOMBRE = 'PRODUCTO SIN NOMBRE (mirar los pedidos uno por uno)';
  function consolidar(list) {
    const g = {}, claves = {};
    list.forEach((p) => {
      (p.items || []).forEach((it) => {
        const nom = nomProd(it) || SIN_NOMBRE;                  // nada se saltea: si no tiene nombre, se avisa
        const uni = uniDe(it);
        const cant = Number(it.cantidad != null ? it.cantidad : it.cant) || 0;
        /* UNA FILA POR PRODUCTO, sin repetidos (pedido de Matías, 24-dic-2026). Las presentaciones
           (5 bolsas de 2 kg y 3 de 1 kg) no se mezclan: van adentro de la fila, en r.partes. */
        const k = claves[nom] || (claves[nom] = claveProducto(nom));
        const r = g[k] || (g[k] = { nombre: nom, cat: categoriaDe(it), totales: [], partes: [], kg: 0, pedidos: 0, _peds: [], preps: {}, notas: [] });
        if (nom.length < r.nombre.length) r.nombre = nom;      // la escritura más corta: sin el peso de la caja
        if (r._peds.indexOf(p) < 0) { r._peds.push(p); r.pedidos++; }
        r.kg += kgDe(it);
        partesLista(it, p).forEach((x) => {
          let t = r.totales.find((y) => y.totUni === x.totUni);
          if (!t) r.totales.push(t = { total: 0, totUni: x.totUni });
          t.total = r2(t.total + x.total);
          let f = r.partes.find((y) => y.totUni === x.totUni && y.fk === x.fk && y.frac === x.frac && (y.cant == null) === (x.cant == null));
          if (!f) r.partes.push(f = { total: 0, totUni: x.totUni, frac: x.frac, fk: x.fk, cant: x.cant == null ? null : 0 });
          f.total = r2(f.total + x.total);
          if (x.cant != null) f.cant = r2(f.cant + x.cant);
        });
        /* CÓMO PREPARARLO. Es lo que convierte la comanda en una orden de
           trabajo: no alcanza con "10 kg de suprema", hace falta saber que 3 van
           fileteados y 4 enteros. Se suma por preparación Y por unidad, porque
           tampoco acá se pueden mezclar kilos con cajones. */
        const prep = String(it.preparacion || '').trim();
        if (prep) {
          const k2 = prep + '|' + uni;
          const pr = r.preps[k2] || (r.preps[k2] = { prep: prep, unidad: uni, cant: 0 });
          pr.cant += cant;
        }
        // Las aclaraciones libres van con SU cantidad, para que producción sepa
        // sobre cuánto aplica. Sin nombre de cliente: eso está en el detalle.
        const nota = String(it.nota || '').trim();
        if (nota) r.notas.push({ texto: nota, cant: cant, unidad: uni });
      });
    });
    const orden = ordenCategorias();
    return Object.keys(g).map((k) => g[k]).map((r) => { delete r._peds; r.partes.sort((a, b) => b.fk - a.fk); return r; }).sort((a, b) =>
      (posCat(orden, a.cat) - posCat(orden, b.cat)) || a.nombre.localeCompare(b.nombre, 'es'));
  }
  /* CONTROL: vuelve a contar los pedidos uno por uno, por otro camino, y lo compara con la comanda.
     Devuelve lo que no coincide (vacío = la comanda tiene todo). Pedido de Matías, 29-dic-2026. */
  function controlar(list, com) {
    const mal = [], suma = {}, enCom = {};
    list.forEach((p) => {
      if (!(p.items || []).length) mal.push('Hay un pedido sin productos cargados: ' + (p.cliente || 'sin nombre'));
      (p.items || []).forEach((it) => {
        const nom = nomProd(it) || SIN_NOMBRE, k = claveProducto(nom);
        const s = suma[k] || (suma[k] = { nom: nom, t: {} });
        partesLista(it, p).forEach((x) => { s.t[x.totUni] = (s.t[x.totUni] || 0) + x.total; });
      });
    });
    com.forEach((r) => { const e = enCom[claveProducto(r.nombre)] = {}; r.totales.forEach((t) => { e[t.totUni] = t.total; }); });
    Object.keys(suma).forEach((k) => {
      const e = enCom[k];
      if (suma[k].nom === SIN_NOMBRE) mal.push('Hay un producto sin nombre en un pedido');
      if (!e) { mal.push('Falta en la comanda: ' + suma[k].nom); return; }
      Object.keys(suma[k].t).forEach((u) => { if (Math.abs((e[u] || 0) - suma[k].t[u]) > 0.02) mal.push('No coincide la cantidad de ' + suma[k].nom); });
    });
    return mal;
  }
  // Lo que ese día existe pero NO está en esta comanda, para que no sea una sorpresa.
  function afuera() {
    const todos = (Store.pedidos() || []).filter((p) => fechaEfectiva(p) === dia && p.estado !== 'no_entregado');
    const out = [];
    const cerr = incluirCerrados ? 0 : todos.filter((p) => p.estado === 'entregado' && tiposSel[tipoDe(p)]).length;
    if (cerr) out.push(cerr + (cerr === 1 ? ' pedido ya entregado o retirado' : ' pedidos ya entregados o retirados'));
    TIPOS.filter((t) => !tiposSel[t]).forEach((t) => { const n = todos.filter((p) => tipoDe(p) === t).length; if (n) out.push(n + ' de ' + TIPO_T[t].toLowerCase() + ' (sin tildar)'); });
    return out;
  }
  const ahoraTxt = () => { const d = new Date(), z = (n) => String(n).padStart(2, '0'); return z(d.getDate()) + '/' + z(d.getMonth() + 1) + ' a las ' + z(d.getHours()) + ':' + z(d.getMinutes()); };

  // Filas ya ordenadas → grupos { cat, filas } en el mismo orden.
  function porCategoria(filas, catDe) {
    const out = [];
    filas.forEach((f) => {
      const cat = catDe(f);
      const ult = out[out.length - 1];
      if (ult && ult.cat === cat) ult.filas.push(f); else out.push({ cat: cat, filas: [f] });
    });
    return out;
  }

  // "cajón"→"cajones", "caja"→"cajas", "kg"→"kg". El plural sale de la misma
  // tabla de unidades que usa la lista de precios.
  const unidadTxt = (uni, cant) => (GDO.Lista ? GDO.Lista.etiqueta(uni, cant)
    : (uni || (Number(cant) === 1 ? 'unidad' : 'unidades')));

  /* Desglose de cortes de un producto, ordenado de mayor a menor: es la orden de
     trabajo real. Se muestra siempre que haya al menos una preparación elegida
     (si TODO va de una sola forma, igual conviene decirlo). */
  function prepsHTML(r) {
    const ps = Object.keys(r.preps).map((k) => r.preps[k]).sort((a, b) => b.cant - a.cant);
    if (!ps.length) return '';
    return '<ul class="pr-preps">' + ps.map((x) =>
      '<li><span class="pr-tick-mini"></span>' + esc(x.prep) + ' <b>' + nUm(x.cant) + ' ' + esc(unidadTxt(x.unidad, x.cant)) + '</b></li>'
    ).join('') + '</ul>';
  }
  // Aclaraciones de los clientes, con la cantidad sobre la que aplican y SIN
  // decir de quién son (eso está en la hoja de detalle).
  function notasHTML(r) {
    if (!r.notas.length) return '';
    return '<div class="pr-notas">⚠️ ' + r.notas.map((n) =>
      '<span>' + esc(n.texto) + ' <b>(' + nUm(n.cant) + ' ' + esc(unidadTxt(n.unidad, n.cant)) + ')</b></span>'
    ).join(' · ') + '</div>';
  }


  /* Hoja de ARMADO de un pedido: lo que lleva, por categoría, con un espacio a la
     derecha de cada producto para anotar a mano el peso REAL de la balanza (lo
     que se pidió en kilos casi nunca pesa exacto: 5 kg de suprema son 5,12). */
  /* Precio unitario que eligió el cliente, tal como le salió al hacer el pedido:
     "$9.400 kg", "$80.000 caja". Vacío si el ítem no tiene precio (lo que va dentro de un combo). */
  function precioTxt(it) {
    const n = Number(it.precio) || 0;
    if (!(n > 0)) return '';
    const u = String(it.unidad || 'kg').trim().toLowerCase();
    const uu = /^(kg|kilos?)$/.test(u) ? 'kg' : /^(u|un|unid|unidad|unidades)$/.test(u) ? 'c/u' : u;
    return '$' + Math.round(n).toLocaleString('es-AR') + ' ' + uu;
  }
  /* Teléfono del cliente como link a su chat de WhatsApp: se puede tocar en la pantalla y
     también en el PDF (html2pdf deja los <a> como links). En la COMPUTADORA va directo a
     web.whatsapp.com (la sesión abierta en Chrome): wa.me abría la app de escritorio, que tiene OTRO
     número (pedido de Matias, 5-dic-2026). En el celular sigue wa.me, que abre la app. */
  function telHTML(p) {
    if (!p.telefono) return '';
    const W = GDO.Wpp;
    const t = W && W.tieneTel(p.telefono) ? W.tel(p.telefono) : '';
    if (!t) return '<span class="pr-ped-tel">📞 ' + esc(p.telefono) + '</span>';
    return '<a class="pr-ped-tel pr-ped-wa" href="' + (W.link ? W.link(p.telefono, '') : 'https://wa.me/' + t) + '" target="_blank" rel="noopener" title="Abrir su chat de WhatsApp">💬 ' + esc(p.telefono) + '</a>';
  }
  function hojaPedido(p, orden) {
    const items = (p.items || []).map((it, i) => ({ it: it, i: i, cat: categoriaDe(it) }))
      .sort((a, b) => (posCat(orden, a.cat) - posCat(orden, b.cat)) || (a.i - b.i));
    const grupos = porCategoria(items, (x) => x.cat);
    const tp = tipoDe(p);
    const donde = esRetiro(p)
      ? '🏪 <b>RETIRO EN SUCURSAL</b>' + (p.ventana ? ' · ' + esc(p.ventana) : ' · horario a coordinar')
      : TIPO_IC[tp] + ' <b>' + esc(TIPO_T[tp].toUpperCase()) + '</b> · ' + esc(p.direccion || '') + (p.localidad ? ', ' + esc(p.localidad) : '') + (p.entrecalles ? ' <span class="muted">(' + esc(p.entrecalles) + ')</span>' : '') + (GDO.timbreTxt(p) ? ' · 🔔 ' + esc(GDO.timbreTxt(p)) : '') + (p.ventana ? ' · ' + esc(p.ventana) : '');
    return `
      <div class="pr-ped">
        <div class="pr-ped-h">
          <div class="pr-ped-cli"><b>${esc(p.cliente)}</b>${esRetiro(p) ? ' <span class="chip chip-retiro" style="font-size:10px">' + (p.lista === 'minorista' ? 'Lista minorista' : 'Lista mayorista') + '</span>' : ''}${vendedorChip(p)}${p.prioridad === 'alta' ? ' <span class="chip chip-no" style="font-size:10px">★ alta</span>' : ''}
            ${!esRetiro(p) && locNombre(p) ? '<span class="pr-ped-loc">📍 ' + esc(locNombre(p).toUpperCase()) + '</span>' : ''}
            ${telHTML(p)}</div>
          <div class="pr-ped-donde">${donde}</div>
        </div>
        ${items.length ? `<table class="pr-arm"><thead><tr>
            <th style="width:26px"></th><th>Producto</th><th>Total</th><th>Fracción</th><th>Cantidad</th><th>Precio</th><th class="pr-bal-h">Peso real (balanza)</th>
          </tr></thead><tbody>${grupos.map((g) => `
            <tr class="pr-cat"><td colspan="7">${esc(g.cat)}</td></tr>
            ${g.filas.map((x) => {
              const it = x.it;
              const prep = String(it.preparacion || '').trim();
              const nota = String(it.nota || '').trim();
              return partesLista(it, p).map((pt, i) => `<tr>
                <td class="pr-tick"></td>
                <td><b>${esc(nomProd(it))}</b>${i === 0 && prep ? '<div class="pr-prep">✂️ ' + esc(prep) + '</div>' : ''}${i === 0 && nota ? '<div class="pr-nota">📝 ' + esc(nota) + '</div>' : ''}</td>
                <td class="pr-cant">${esc(totalTxt(pt))}</td>
                <td class="pr-frac">${esc(fracTxt(pt))}</td>
                <td class="pr-cant">${esc(cantNum(pt))}</td>
                <td class="pr-precio">${i === 0 ? esc(precioTxt(it)) : ''}</td>
                <td class="pr-bal"><span class="pr-linea"></span> kg</td>
              </tr>`).join('');
            }).join('')}`).join('')}</tbody></table>`
          : '<div class="muted small" style="padding:8px 0">Sin detalle de productos</div>'}
        ${p.especificaciones ? '<div class="pr-esp">📝 ' + esc(GDO.UI.specSegura(p)) + '</div>' : ''}
        <div class="pr-firma"><span>Armó: <span class="pr-linea"></span></span><span>Bultos: <span class="pr-linea corta"></span></span><span>Controló: <span class="pr-linea"></span></span></div>
      </div>`;
  }

  /* ─────────────────────────── pantalla ─────────────────────────── */
  GDO.Views.produccion = function (c) {
    // Solo administración, igual que Métricas: acá está todo lo que se vende en
    // el día junto, cliente por cliente.
    if (Store.rolActivo() !== 'admin') {
      c.innerHTML = '<div class="empty">Esta sección es solo para la administración.</div>';
      return;
    }
    /* Las listas de precios dicen a qué CATEGORÍA pertenece cada producto. Se piden
       una vez por sesión y, cuando llegan, se vuelve a pintar ordenado. */
    if (GDO.Lista && !_listasPedidas) {
      _listasPedidas = true;
      Promise.all([GDO.Lista.cargar('mayorista'), GDO.Lista.cargar('minorista')])
        .then(() => { if (document.body.contains(c)) GDO.Views.produccion(c); })
        .catch(() => {});
    }
    const delDia = pedidosDelDia(true);
    const nTipo = {};
    TIPOS.forEach((t) => { nTipo[t] = delDia.filter((p) => tipoDe(p) === t).length; });
    const list = pedidosDelDia();
    const com = consolidar(list);
    const orden = ordenCategorias();
    const gruposCom = porCategoria(com, (r) => r.cat);
    const mal = controlar(list, com), fuera = afuera();
    const nRet = list.filter((p) => esRetiro(p)).length;
    const kgTot = com.reduce((a, r) => a + r.kg, 0);
    const total = list.reduce((a, p) => a + (GDO.CRM ? GDO.CRM.montoDe(p) : 0), 0);

    c.innerHTML = `
      <div class="section-title"><h2>Producción</h2></div>

      <div class="toolbar no-print">
        <div class="p-fechas" title="Día a producir">
          <span class="ic">📅</span>
          <input type="date" id="pr-dia" value="${esc(dia)}"/>
        </div>
        <button class="btn btn-ghost btn-sm" id="pr-hoy">Hoy</button>
        <button class="btn btn-ghost btn-sm" id="pr-man">Mañana</button>
        <label class="pr-check"><input type="checkbox" id="pr-cerr" ${incluirCerrados ? 'checked' : ''}/> Incluir lo ya entregado / retirado</label>
        <div class="spacer"></div>
        <button class="btn btn-ghost" id="pr-xls" title="Comanda y pedidos para armar, en dos hojas">📊 Excel comanda</button>
        <button class="btn btn-ghost" id="pr-xls-ped" title="Una tabla con los pedidos uno por uno, lista para cargar en eNvuelta">📊 Excel pedidos</button>
        <button class="btn btn-ghost" data-pdf="com">📄 PDF comanda</button>
        <button class="btn btn-ghost" data-pdf="ped">📄 PDF pedidos para armar</button>
      </div>
      <div class="pr-tipos no-print">
        <b>¿Qué pedidos entran?</b>
        ${TIPOS.map((t) => `<label class="pr-tipo${tiposSel[t] ? ' on' : ''}"><input type="checkbox" data-tipo="${t}" ${tiposSel[t] ? 'checked' : ''}/> ${TIPO_IC[t]} ${esc(TIPO_T[t].toUpperCase())} <span class="crm-badge sec">${nTipo[t]}</span></label>`).join('')}
        ${todosLosTipos() ? '<span class="small muted">Están los tres: sale todo junto.</span>' : '<button class="btn btn-ghost btn-sm" id="pr-tipos-todos">Marcar los tres</button>'}
      </div>
      <div class="toolbar no-print pr-imprimir">
        <b>🖨 Imprimir:</b>
        <button class="btn btn-primary btn-sm" data-imp="com">Comanda</button>
        <button class="btn btn-primary btn-sm" data-imp="ped">Pedidos para armar</button>
        <button class="btn btn-ghost btn-sm" data-imp="todo">Las dos cosas</button>
        <label class="pr-check"><input type="checkbox" id="pr-una" ${unoPorHoja ? 'checked' : ''}/> Un pedido por hoja</label>
      </div>

      ${!tiposOn().length ? `<div class="empty">Tildá arriba qué pedidos querés ver: retiro en sucursal, domicilios o reparto mayorista.</div>` : !list.length ? `<div class="empty">No hay pedidos de ${esc(tiposOn().map((t) => TIPO_T[t].toLowerCase()).join(' ni de '))} para el ${esc(largo(dia))}.</div>` : `
      <div class="cards no-print" style="margin-bottom:18px">
        <div class="card kpi naranja"><span class="ic">📦</span><span class="num">${list.length}</span><span class="lbl">Pedidos del día${nRet ? ' · ' + nRet + ' de retiro' : ''}</span></div>
        <div class="card kpi negro"><span class="ic">🧾</span><span class="num">${com.length}</span><span class="lbl">Productos distintos</span></div>
        <div class="card kpi amarillo"><span class="ic">⚖️</span><span class="num">${kgTot ? nUm(kgTot) + ' kg' : '—'}</span><span class="lbl">Kilos declarados</span></div>
        <div class="card kpi negro"><span class="ic">💰</span><span class="num">${total ? fmtM(total) : '—'}</span><span class="lbl">Valor del día</span></div>
      </div>

      <div class="pr-bloque-com">
        <div class="solo-print pr-hoja">
          <div class="pr-hoja-h">
            <img src="assets/logo-horizontal-color.svg" alt="Granja del Oeste"/>
            <div><b>Comanda de producción · ${esc(tituloTipos())}</b><span>${esc(largo(dia))} · ${list.length} pedidos · armada el ${esc(ahoraTxt())}</span></div>
          </div>
        </div>
        ${mal.length ? `<div class="pr-aviso mal">⛔ <b>Revisar antes de preparar:</b> ${mal.map(esc).join(' · ')}</div>` : ''}
        ${fuera.length ? `<div class="pr-aviso">⚠️ <b>No están sumados acá:</b> ${esc(fuera.join(' · '))}</div>` : ''}
        <div class="pr-indice"><b>En esta comanda hay ${com.length} productos:</b> ${gruposCom.map((g) => `<span>${esc(g.cat)} <b>${g.filas.length}</b></span>`).join('')}</div>
        <div class="panel">
          <div class="panel-h">
            <h3>🍗 Hay que preparar</h3>
            <span class="small muted no-print">Sumado entre los ${list.length} pedidos del día · por categoría, como la lista de precios</span>
          </div>
          <div class="panel-b flush">
            <table class="pr-com"><thead><tr>
              <th style="width:34px"></th><th>Producto</th><th>Total</th><th>Fracción</th><th>Cantidad</th><th class="no-print">En pedidos</th>
            </tr></thead><tbody>${gruposCom.map((g) => `
              <tr class="pr-cat"><td colspan="6">${esc(g.cat)}</td></tr>
              ${g.filas.map((r) => `
              <tr>
                <td class="pr-tick"></td>
                <td>
                  <b>${esc(r.nombre)}</b>
                  ${prepsHTML(r)}
                  ${notasHTML(r)}
                </td>
                <td class="pr-cant">${esc(totalFila(r))}</td>
                <td class="pr-frac">${fracsFila(r).map((x) => `<div class="pr-pres">${esc(x)}</div>`).join('')}</td>
                <td class="pr-cant">${cantsFila(r).map((x) => `<div class="pr-pres">${esc(x)}</div>`).join('')}</td>
                <td class="small muted no-print">${r.pedidos}</td>
              </tr>`).join('')}`).join('')}</tbody></table>
            <div class="help no-print" style="padding:10px 18px;line-height:1.6">
              Cada producto sale <b>una sola vez</b>, con el total. Si se pidió en varias presentaciones, van una debajo
              de la otra en Fracción y Cantidad. <b>Kg</b> es el peso que informa el pedido, cuando lo trae.
            </div>
          </div>
        </div>
      </div>

      <div class="pr-bloque-ped pr-salto${unoPorHoja ? ' pr-una' : ''}">
        <div class="solo-print pr-hoja">
          <div class="pr-hoja-h">
            <img src="assets/logo-horizontal-color.svg" alt="Granja del Oeste"/>
            <div><b>Pedidos para armar · ${esc(tituloTipos())}</b><span>${esc(largo(dia))} · ${list.length} pedidos · anotá el peso real al lado de cada producto</span></div>
          </div>
        </div>
        <div class="panel-h no-print" style="background:#fff;border:1px solid var(--gris-bd);border-radius:var(--radio) var(--radio) 0 0">
          <h3>📋 Pedidos para armar</h3>
          <span class="small muted">Uno por uno, con lugar para anotar el peso real de la balanza</span>
        </div>
        <!-- Entre pedido y pedido va una línea de corte: estas hojas se recortan y
             cada parte se pega en su pedido. -->
        <div class="pr-peds">${list.map((p) => hojaPedido(p, orden)).join(`<div class="pr-corte"><span>✂</span></div>`)}</div>
      </div>`}`;

    const repintar = () => GDO.Views.produccion(c);
    const inD = c.querySelector('#pr-dia');
    inD.onfocus = inD.onclick = () => { try { inD.showPicker && inD.showPicker(); } catch (e) {} };
    inD.onchange = () => { if (!inD.value) { inD.value = dia; return; } dia = inD.value; repintar(); };
    c.querySelector('#pr-hoy').onclick = () => { dia = hoyISO(); repintar(); };
    // Pedidos repetidos de este día: la comanda los estaría sumando a todos.
    try { GDO.UI.avisoRepetidos(c, dia, repintar); } catch (e) { console.error('[repetidos]', e); }
    c.querySelector('#pr-man').onclick = () => { dia = masDias(1); repintar(); };
    c.querySelector('#pr-cerr').onchange = (e) => { incluirCerrados = e.target.checked; repintar(); };
    c.querySelector('#pr-una').onchange = (e) => { unoPorHoja = e.target.checked; repintar(); };
    c.querySelectorAll('[data-tipo]').forEach((b) => b.onchange = () => { tiposSel[b.dataset.tipo] = b.checked; repintar(); });
    const bTodos = c.querySelector('#pr-tipos-todos');
    if (bTodos) bTodos.onclick = () => { TIPOS.forEach((t) => { tiposSel[t] = true; }); repintar(); };
    /* Qué se imprime: la comanda, los pedidos para armar o todo. Se marca en el
       <body> y el CSS de impresión esconde lo que no va. */
    c.querySelectorAll('[data-imp]').forEach((b) => b.onclick = () => {
      if (!list.length) { toast('No hay pedidos para imprimir en ese día', 'err'); return; }
      document.body.setAttribute('data-pr', b.dataset.imp);
      const limpiar = () => { document.body.removeAttribute('data-pr'); window.removeEventListener('afterprint', limpiar); };
      window.addEventListener('afterprint', limpiar);
      window.print();
    });
    c.querySelector('#pr-xls').onclick = () => bajarExcel(com, list);
    c.querySelector('#pr-xls-ped').onclick = () => bajarExcelPedidos(list);
    c.querySelectorAll('[data-pdf]').forEach((b) => b.onclick = () => bajarPDF(b.dataset.pdf, c));
  };

  /* ─────────────────────────── exportar ───────────────────────────
     EXCEL de verdad (.xlsx con formato: categorías en naranja, encabezados,
     anchos de columna) y PDF igual a la hoja impresa. Antes era un CSV: se abría
     en Excel como texto pelado y se veía mal. Las librerías se bajan de la CDN
     recién cuando se toca el botón, así el panel no carga peso de más. */
  const LIB_XLSX = 'https://cdn.jsdelivr.net/npm/xlsx-js-style@1.2.0/dist/xlsx.bundle.js';
  const LIB_PDF = 'https://cdnjs.cloudflare.com/ajax/libs/html2pdf.js/0.10.1/html2pdf.bundle.min.js';
  const _libs = {};
  function cargarLib(url, global) {
    if (window[global]) return Promise.resolve(window[global]);
    if (!_libs[url]) {
      _libs[url] = new Promise((ok, mal) => {
        const s = document.createElement('script');
        s.src = url; s.async = true;
        s.onload = () => (window[global] ? ok(window[global]) : mal(new Error('lib')));
        s.onerror = () => { delete _libs[url]; mal(new Error('red')); };
        document.head.appendChild(s);
      });
    }
    return _libs[url];
  }
  const nombreArchivo = (qué, ext) => 'gdo-' + qué + '-' + slugTipos() + '-' + dia + '.' + ext;
  const prepsTxt = (r) => Object.keys(r.preps).map((k) => r.preps[k]).sort((a, b) => b.cant - a.cant)
    .map((x) => x.prep + ' ' + nUm(x.cant) + ' ' + unidadTxt(x.unidad, x.cant)).join(' · ');
  const notasTxt = (r) => r.notas.map((n) => n.texto + ' (' + nUm(n.cant) + ' ' + unidadTxt(n.unidad, n.cant) + ')').join(' · ');

  function bajarExcel(com, list) {
    if (!list.length) { toast('No hay pedidos ese día', 'err'); return; }
    toast('Armando el Excel…', '');
    cargarLib(LIB_XLSX, 'XLSX').then((X) => {
      const NAR = 'F58220', NEG = '111111';
      const borde = { style: 'thin', color: { rgb: 'D9D9D9' } };
      const st = {
        titulo: { font: { bold: true, sz: 15 } },
        sub: { font: { italic: true, color: { rgb: '555555' } } },
        head: { font: { bold: true, color: { rgb: 'FFFFFF' } }, fill: { fgColor: { rgb: NEG } }, alignment: { vertical: 'center', wrapText: true } },
        cat: { font: { bold: true, color: { rgb: 'FFFFFF' } }, fill: { fgColor: { rgb: NAR } } },
        cli: { font: { bold: true, sz: 12 }, fill: { fgColor: { rgb: 'FFF1E3' } } },
        info: { font: { color: { rgb: '444444' } }, fill: { fgColor: { rgb: 'FFF8F0' } }, alignment: { wrapText: true } },
        txt: { border: { bottom: borde }, alignment: { vertical: 'top', wrapText: true } },
        num: { font: { bold: true }, border: { bottom: borde }, alignment: { horizontal: 'center', vertical: 'top', wrapText: true } },
        peso: { border: { bottom: { style: 'medium', color: { rgb: '333333' } } } },
      };
      function hoja(filas, anchos) {
        const ws = X.utils.aoa_to_sheet(filas.map((f) => f.v));
        ws['!cols'] = anchos.map((w) => ({ wch: w }));
        ws['!merges'] = [];
        filas.forEach((f, r) => {
          f.v.forEach((_, c) => {
            const ref = X.utils.encode_cell({ r: r, c: c });
            if (!ws[ref]) ws[ref] = { t: 's', v: '' };
            const s = (f.estilos && f.estilos[c]) || f.estilo;
            if (s) ws[ref].s = s;
          });
          if (f.unir) ws['!merges'].push({ s: { r: r, c: 0 }, e: { r: r, c: anchos.length - 1 } });
        });
        return ws;
      }
      const titulo = (t) => ({ v: [t], estilo: st.titulo, unir: true });
      const subt = (t) => ({ v: [t], estilo: st.sub, unir: true });
      const vacia = { v: [''] };

      // Hoja 1: COMANDA
      const f1 = [titulo('COMANDA DE PRODUCCIÓN · ' + tituloTipos()), subt(largo(dia) + ' · ' + list.length + ' pedidos · armada el ' + ahoraTxt()),
        subt([controlar(list, com).length ? 'REVISAR: ' + controlar(list, com).join(' · ') : '', afuera().length ? 'NO ESTÁN SUMADOS ACÁ: ' + afuera().join(' · ') : ''].filter(Boolean).join(' — ')),
        { v: ['Producto', 'Total', 'Fracción', 'Cantidad', 'Preparación / aclaraciones', 'En pedidos'], estilo: st.head }];
      porCategoria(com, (r) => r.cat).forEach((g) => {
        f1.push({ v: [g.cat, '', '', '', '', ''], estilo: st.cat, unir: true });
        g.filas.forEach((r) => {
          const extra = [prepsTxt(r), notasTxt(r)].filter(Boolean).join(' — ');
          f1.push({ v: [r.nombre, totalFila(r), fracsFila(r).join('\n'), r.partes.length === 1 && r.partes[0].cant != null ? r.partes[0].cant : cantsFila(r).join('\n'), extra, r.pedidos],
            estilos: [st.txt, st.num, st.num, st.num, st.txt, st.num] });
        });
      });

      // Hoja 2: PEDIDOS PARA ARMAR (uno debajo del otro, con la columna para el peso)
      const orden = ordenCategorias();
      const f2 = [titulo('PEDIDOS PARA ARMAR · ' + tituloTipos()), subt(largo(dia) + ' · anotá el peso real de la balanza en cada producto'), vacia];
      list.forEach((p) => {
        const donde = esRetiro(p)
          ? 'RETIRO EN SUCURSAL' + (p.ventana ? ' · ' + p.ventana : ' · horario a coordinar')
          : TIPO_T[tipoDe(p)].toUpperCase() + ' · ' + (p.direccion || '') + (p.localidad ? ', ' + p.localidad : '') + (GDO.timbreTxt(p) ? ' · ' + GDO.timbreTxt(p) : '') + (p.ventana ? ' · ' + p.ventana : '');
        const v = GDO.UI.vendedorDe ? GDO.UI.vendedorDe(p) : null;
        f2.push({ v: [p.cliente + (p.telefono ? '   ·   ' + p.telefono : '') + (v ? '   ·   Vendedor: ' + v.nombre : ''), '', '', '', '', ''], estilo: st.cli, unir: true });
        f2.push({ v: [donde + (p.especificaciones ? '   ·   ' + p.especificaciones : ''), '', '', '', '', ''], estilo: st.info, unir: true });
        f2.push({ v: ['Producto', 'Total', 'Fracción', 'Cantidad', 'Peso real (kg)', 'Aclaración'], estilo: st.head });
        const items = (p.items || []).map((it, i) => ({ it: it, i: i, cat: categoriaDe(it) }))
          .sort((a, b) => (posCat(orden, a.cat) - posCat(orden, b.cat)) || (a.i - b.i));
        porCategoria(items, (x) => x.cat).forEach((g) => {
          f2.push({ v: [g.cat, '', '', '', '', ''], estilo: st.cat, unir: true });
          g.filas.forEach((x) => {
            const it = x.it;
            const acl = [String(it.preparacion || '').trim(), String(it.nota || '').trim()].filter(Boolean).join(' — ');
            partesLista(it, p).forEach((pt, i) => {
              f2.push({ v: [nomProd(it), totalTxt(pt), fracTxt(pt), pt.cant == null ? '—' : pt.cant, '', i === 0 ? acl : ''],
                estilos: [st.txt, st.num, st.num, st.num, st.peso, st.txt] });
            });
          });
        });
        f2.push(vacia);
      });

      const wb = X.utils.book_new();
      X.utils.book_append_sheet(wb, hoja(f1, [52, 14, 20, 11, 42, 11]), 'Comanda');
      X.utils.book_append_sheet(wb, hoja(f2, [52, 14, 20, 11, 18, 36]), 'Pedidos para armar');
      X.writeFile(wb, nombreArchivo('produccion', 'xlsx'));
      toast('Excel descargado ✓', 'ok');
    }).catch(() => toast('No se pudo armar el Excel (¿sin internet?)', 'err'));
  }

  /* EXCEL DE PEDIDOS, UNO POR UNO (pedido de Matías, 29-dic-2026): para cargarlos en eNvuelta.
     Una tabla común, con los títulos en la primera fila: un renglón por producto, y el número y el
     cliente repetidos en cada renglón para saber de quién es. El total va solo en el primero: si se
     repitiera, al sumar la columna daría de más. El número es el del pedido en Rutas y no cambia: si
     se baja y se carga de nuevo, el pedido se actualiza y no se duplica.
     Cantidad y unidad van siempre juntas: lo que se pesa, en kilos; el resto, en su envase. */
  const COLS_PEDIDOS = [['Número de pedido', 24], ['Cliente', 28], ['Teléfono', 17], ['Forma de entrega', 20], ['Fecha de entrega', 16], ['Horario', 14], ['Dirección', 34], ['Localidad', 20], ['Indicaciones', 30],
    ['Producto', 46], ['Presentación', 26], ['Cantidad', 10], ['Unidad', 10], ['Total', 12], ['Pagado', 9], ['Medio de pago', 16], ['Notas', 40]];
  // Lo que ya va en su propia columna no se repite en las notas.
  const RE_NOTA_REPETIDA = /^(mayorista|minorista|retiro en sucursal|env[ií]o a domicilio|d[ií]a de (retiro|entrega)|total\b|localidad:|zona:)/i;
  function filasPedidos(list) {
    const filas = [];
    list.forEach((p) => {
      const ret = esRetiro(p), f = fechaEfectiva(p) || '', cobro = (p.cobro && p.cobro.medio) || '';
      const forma = String((cobro !== 'no' && cobro) || p.formaPago || (p.pago && p.pago.medio) || '');
      const medio = /efectivo/i.test(forma) ? 'Efectivo' : /transfer/i.test(forma) ? 'Transferencia' : /qr|mercado/i.test(forma) ? 'QR' : '';
      const notas = GDO.UI.specSegura(p).split(' · ').map((x) => x.trim()).filter((x) => x && !RE_NOTA_REPETIDA.test(x)).join(' · ');
      const total = Math.round(Number(p.totalTicket) || Number(p.totalEstimado) || 0);   // el del ticket de balanza, si ya está
      const cab = [p.id, p.cliente || 'Sin nombre', p.telefono || '', ret ? 'Retiro en sucursal' : 'Envío a domicilio', f.split('-').reverse().join('/'), p.ventana || '',
        ret ? '' : (p.direccion || ''), ret ? '' : (p.localidad || ''), ret ? (p.ventana ? 'Retira: ' + p.ventana : '') : [GDO.timbreTxt(p), p.entrecalles ? 'Entre ' + p.entrecalles : ''].filter(Boolean).join(' · ')];
      const cola = [total || '', p.pagado === true || (cobro && cobro !== 'no') ? 'Sí' : 'No', medio, notas];
      const prods = [];
      (p.items || []).forEach((it) => {
        const nom = nomProd(it);
        if (!nom) return;
        const acl = [String(it.preparacion || '').trim(), String(it.nota || '').trim()];
        partesLista(it, p).forEach((x) => {
          if (!(x.total > 0)) return;
          const pres = x.cant != null && x.frac && x.totUni === 'kg' ? nUm(x.cant) + ' × ' + x.frac : '';
          prods.push([nom, [pres].concat(acl).filter(Boolean).join(' · '), r2(x.total), x.totUni || 'unidad']);
        });
      });
      (prods.length ? prods : [['', '', '', '']]).forEach((x, i) => filas.push(cab.concat(x, i ? ['', '', '', ''] : cola)));
    });
    return filas;
  }
  function bajarExcelPedidos(list) {
    if (!list.length) { toast('No hay pedidos ese día', 'err'); return; }
    toast('Armando el Excel…', '');
    cargarLib(LIB_XLSX, 'XLSX').then((X) => {
      const ws = X.utils.aoa_to_sheet([COLS_PEDIDOS.map((c) => c[0])].concat(filasPedidos(list)));
      ws['!cols'] = COLS_PEDIDOS.map((c) => ({ wch: c[1] }));
      ws['!autofilter'] = { ref: ws['!ref'] };
      COLS_PEDIDOS.forEach((_, i) => { ws[X.utils.encode_cell({ r: 0, c: i })].s = { font: { bold: true, color: { rgb: 'FFFFFF' } }, fill: { fgColor: { rgb: '111111' } } }; });
      const wb = X.utils.book_new();
      X.utils.book_append_sheet(wb, ws, 'Pedidos');
      X.writeFile(wb, nombreArchivo('pedidos', 'xlsx'));
      toast('Excel de pedidos descargado ✓', 'ok');
    }).catch(() => toast('No se pudo armar el Excel (¿sin internet?)', 'err'));
  }

  /* PDF: la MISMA hoja que se imprime (logo, categorías, líneas para el peso),
     armada aparte con los estilos de impresión y pasada a PDF. */
  /* Nombre del PDF como lo quiere Matias: "Comanda general - 13-11-2026",
     "Pedidos por domicilio - 13-11-2026" (el de pedido por pedido). */
  function nombrePDF(qué) {
    const f = /^\d{4}-\d{2}-\d{2}$/.test(dia) ? dia.slice(8) + '-' + dia.slice(5, 7) + '-' + dia.slice(0, 4) : dia;
    return (qué === 'com' ? 'Comanda general' : qué === 'ped' ? 'Pedidos por domicilio' : 'Comanda y pedidos') + ' - ' + f + '.pdf';
  }
  /* Carpeta "Comandas GDO": el navegador no deja elegir carpeta al descargar, pero Chrome y
     Edge sí dejan que la página escriba en una carpeta que el usuario le autorizó. La primera
     vez se elige DÓNDE va (ej. Documentos) y ahí se crea "Comandas GDO"; queda recordada en
     este navegador. Si no se puede (celular, otro navegador, se canceló), baja a Descargas. */
  const CARPETA = 'Comandas GDO';
  function carpetaDB(modo, valor) {
    return new Promise((ok) => {
      try {
        const rq = indexedDB.open('gdo-carpetas', 1);
        rq.onupgradeneeded = () => rq.result.createObjectStore('k');
        rq.onerror = () => ok(null);
        rq.onsuccess = () => {
          try {
            const tx = rq.result.transaction('k', modo === 'leer' ? 'readonly' : 'readwrite');
            const st = tx.objectStore('k');
            if (modo === 'leer') { const g = st.get('comandas'); g.onsuccess = () => ok(g.result || null); g.onerror = () => ok(null); }
            else { st.put(valor, 'comandas'); tx.oncomplete = () => ok(true); tx.onerror = () => ok(null); }
          } catch (e) { ok(null); }
        };
      } catch (e) { ok(null); }
    });
  }
  // Se llama apenas se toca el botón (el permiso solo se puede pedir con un clic reciente).
  /* v135: ya NO se abre sola la ventana para elegir carpeta. Si esa ventana quedaba abierta o
     tapada, el PDF nunca bajaba (ni avisaba). Ahora: si la carpeta ya está elegida y con permiso
     se usa; si no, el PDF baja a Descargas como cualquier archivo. Nunca espera más de 6 s. */
  function carpetaComandas() {
    if (!window.showDirectoryPicker) return Promise.resolve(null);
    const buscar = (async () => {
      try {
        const dir = await carpetaDB('leer');
        if (!dir) return null;
        const perm = { mode: 'readwrite' };
        if ((await dir.queryPermission(perm)) === 'granted' || (await dir.requestPermission(perm)) === 'granted') return dir;
        return null;
      } catch (e) { return null; }
    })();
    return Promise.race([buscar, new Promise((ok) => setTimeout(() => ok(null), 6000))]);
  }
  async function guardarPDF(blob, nombre, dir) {
    if (dir) {
      try {
        const fh = await dir.getFileHandle(nombre, { create: true });
        const w = await fh.createWritable();
        await w.write(blob); await w.close();
        toast('Guardado en "' + CARPETA + '" ✓', 'ok');
        return;
      } catch (e) { /* cae a la descarga normal */ }
    }
    /* EN EL CELULAR (v136): la app instalada no deja "bajar" un archivo armado en el momento
       (en iPhone directamente no hace nada). Lo que sí funciona siempre es el menú del teléfono:
       Guardar en Archivos / Imprimir / mandar por WhatsApp. Ese menú solo se abre con un toque,
       así que cuando el PDF está listo se muestra un cartel con el botón. */
    const archivo = (() => { try { return new File([blob], nombre, { type: 'application/pdf' }); } catch (e) { return null; } })();
    const enCelu = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Macintosh/.test(navigator.userAgent));
    const url = URL.createObjectURL(blob);
    const bajar = () => {
      const a = document.createElement('a');
      a.href = url; a.download = nombre;
      document.body.appendChild(a); a.click(); a.remove();
      toast('PDF descargado ✓ · está en la carpeta Descargas', 'ok');
    };
    if (enCelu && GDO.UI.modal) {
      const puedeCompartir = !!(archivo && navigator.canShare && navigator.canShare({ files: [archivo] }));
      GDO.UI.modal({
        title: 'PDF listo ✓', width: 420,
        bodyHTML: '<p style="margin:0 0 6px;font-size:15px"><b>' + esc(nombre) + '</b></p>'
          + '<p class="small muted" style="margin:0">' + (puedeCompartir
            ? 'Tocá <b>Guardar o compartir</b> y elegí qué hacer: guardarlo en el teléfono, imprimirlo o mandarlo por WhatsApp.'
            : 'Tocá <b>Descargar</b>: queda en la carpeta Descargas del teléfono.') + '</p>',
        footHTML: (puedeCompartir ? '<button class="btn btn-primary" data-comp>📤 Guardar o compartir</button>' : '')
          + '<button class="btn ' + (puedeCompartir ? 'btn-ghost' : 'btn-primary') + '" data-baj>⬇ Descargar</button>'
          + '<a class="btn btn-ghost" data-ver target="_blank" rel="noopener" href="' + url + '">👁 Abrir</a>',
        onMount(m) {
          const comp = m.querySelector('[data-comp]');
          if (comp) comp.onclick = () => navigator.share({ files: [archivo], title: nombre }).catch(() => {});
          m.querySelector('[data-baj]').onclick = bajar;
        },
      });
      return;
    }
    bajar();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }
  function bajarPDF(qué, c) {
    const bloques = qué === 'com' ? ['.pr-bloque-com'] : qué === 'ped' ? ['.pr-bloque-ped'] : ['.pr-bloque-com', '.pr-bloque-ped'];
    const nodos = bloques.map((s) => c.querySelector(s)).filter(Boolean);
    if (!nodos.length) { toast('No hay pedidos ese día', 'err'); return; }
    const carpeta = carpetaComandas();
    toast('Armando el PDF…', '');
    cargarLib(LIB_PDF, 'html2pdf').then((h2p) => {
      const cont = document.createElement('div');
      cont.className = 'pr-pdf' + (unoPorHoja ? ' pr-una' : '');
      nodos.forEach((n, i) => {
        const cl = n.cloneNode(true);
        cl.classList.remove('pr-salto');
        if (i > 0) cl.classList.add('pr-pdf-salto');
        // El logo es un SVG sin medidas propias: sin ancho y alto fijos no se dibuja.
        // Lo pasamos a PNG dibujándolo en un lienzo (html2canvas no dibuja ese SVG).
        cl.querySelectorAll('img').forEach((im) => {
          const orig = c.querySelector('img[src="' + im.getAttribute('src') + '"]');
          const r = (orig && orig.naturalWidth && orig.naturalHeight) ? orig.naturalWidth / orig.naturalHeight : 3.2;
          const h = 40, w = Math.round(40 * r);
          im.height = h; im.width = w;
          try {
            if (orig && orig.complete) {
              const cv = document.createElement('canvas');
              cv.width = w * 3; cv.height = h * 3;
              cv.getContext('2d').drawImage(orig, 0, 0, cv.width, cv.height);
              im.src = cv.toDataURL('image/png');
            }
          } catch (e) { /* si no se puede, va sin logo */ }
        });
        cont.appendChild(cl);
      });
      // Fuera de pantalla, pero en el flujo normal: si el contenedor mismo fuera
      // "fixed", la copia que arma la librería queda con alto 0 y el PDF sale en blanco.
      const holder = document.createElement('div');
      holder.className = 'pr-pdf-holder';
      holder.appendChild(cont);
      document.body.appendChild(holder);
      return pdfPorHojas(h2p, cont, holder, unoPorHoja)
        .then((blob) => { holder.remove(); return carpeta.then((dir) => guardarPDF(blob, nombrePDF(qué), dir)); })
        .catch((e) => { holder.remove(); console.error('[pdf]', e); toast('No se pudo armar el PDF' + (e && e.message ? ' (' + e.message + ')' : ''), 'err'); });
    }).catch(() => toast('No se pudo armar el PDF (¿sin internet?)', 'err'));
  }

  /* NINGÚN PEDIDO PARTIDO ENTRE DOS HOJAS (v136). Estas hojas se recortan y cada parte se pega
     en su pedido: un pedido cortado al medio no sirve.
     Antes se sacaba UNA foto larga de todo y la librería la cortaba cada 275 mm; en el celular
     las medidas no coincidían y los pedidos salían partidos. Ahora cada hoja A4 se arma POR
     SEPARADO con piezas enteras (un pedido, una fila de la comanda) y se le saca su propia foto:
     no hay nada que cortar. Si una hoja quedara más alta que el A4 (un pedido larguísimo), se
     achica hasta entrar: sale más chico, nunca cortado. */
  async function pdfPorHojas(h2p, cont, holder, unaPorHoja) {
    const mm = 96 / 25.4, ANCHO = 190, ALTO = 275;           // área útil del A4, en mm
    const altoPx = ALTO * mm - 4 - 56;                       // 56 = el renglón "Hoja 1 de 2" y el "sigue en la hoja 2"
    const alto = (el) => el.getBoundingClientRect().height;
    // 1) Piezas que no se parten, en orden. { el, h, tabla?, nuevaHoja?, corte? }
    const piezas = [];
    Array.from(cont.children).forEach((bloque, bi) => {
      let primera = bi > 0;                                    // cada bloque arranca en hoja nueva
      const poner = (el, extra) => {
        if (!alto(el)) return;
        piezas.push(Object.assign({ el: el, h: alto(el), nuevaHoja: primera }, extra || {}));
        primera = false;
      };
      (function bajar(nodo) {
        Array.from(nodo.children).forEach((el) => {
          if (el.classList.contains('pr-peds')) {
            Array.from(el.children).forEach((x) => poner(x, x.classList.contains('pr-corte') ? { corte: true } : { pedido: true }));
          } else if (el.tagName === 'TABLE' && el.tBodies.length) {
            const cab = el.tHead ? alto(el.tHead) : 0;
            Array.from(el.tBodies[0].rows).forEach((tr) => poner(tr, { tabla: el, cab: cab, cat: tr.classList.contains('pr-cat') }));
          } else if (el.querySelector && el.querySelector('.pr-peds, table.pr-com')) bajar(el);
          else poner(el);
        });
      })(bloque);
    });
    // 2) Se reparten en hojas sin pasarse del alto.
    const hojas = [];
    let hoja = null, usado = 0;
    const abrir = () => { hoja = []; hojas.push(hoja); usado = 0; };
    let rubro = null;                                          // el último título de categoría puesto
    const pide = (p) => { const ant = hoja && hoja[hoja.length - 1]; return p.h + (p.tabla && !(ant && ant.tabla === p.tabla) ? p.cab : 0) + (p.pedido ? 12 : 0); };
    piezas.forEach((p, i) => {
      // Un título de categoría no queda solo al pie: se lleva con su primer producto.
      const necesita = pide(p) + (p.cat && piezas[i + 1] ? piezas[i + 1].h : 0);
      const sola = unaPorHoja && p.pedido && hoja && hoja.some((x) => x.pedido);
      if (p.corte) {                                           // la tijera va solo ENTRE dos pedidos de la misma hoja
        const sig = piezas[i + 1];
        if (!hoja || !sig || unaPorHoja || usado + p.h + sig.h + 12 > altoPx) return;
      }
      if (!hoja || p.nuevaHoja || sola || (usado + necesita > altoPx && hoja.length)) {
        const mitad = hoja && p.tabla && !p.cat && rubro && rubro.tabla === p.tabla;
        abrir();
        if (mitad) { const c2 = Object.assign({}, rubro, { sigue: true }); usado += pide(c2); hoja.push(c2); }   // la hoja nueva dice de qué rubro viene
      }
      usado += pide(p); hoja.push(p);
      if (p.cat) rubro = p;
    });
    // 3) Cada hoja se arma en su propio contenedor (mismo ancho y estilos) y se fotografía.
    const worker0 = h2p().set({ margin: 10, jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' }, html2canvas: { scale: 1, backgroundColor: '#ffffff' } });
    const semilla = document.createElement('div');
    semilla.style.cssText = 'width:10px;height:10px;background:#fff';
    holder.appendChild(semilla);
    const pdf = await worker0.from(semilla).toPdf().get('pdf');   // de acá sale el documento; su hoja inicial se borra al final
    semilla.remove();
    for (let n = 0; n < hojas.length; n++) {
      const pag = document.createElement('div');
      pag.className = cont.className;
      let tablaAct = null, cuerpo = null, lista = null;
      const N = hojas.length;
      const tira = (cls, txt) => { const d = document.createElement('div'); d.className = cls; d.textContent = txt; pag.appendChild(d); };
      if (N > 1) tira('pr-pag', 'Hoja ' + (n + 1) + ' de ' + N);
      hojas[n].forEach((p) => {
        if (p.tabla) {
          if (tablaAct !== p.tabla) {
            const t = p.tabla.cloneNode(false);
            if (p.tabla.tHead) t.appendChild(p.tabla.tHead.cloneNode(true));
            cuerpo = document.createElement('tbody'); t.appendChild(cuerpo);
            pag.appendChild(t); tablaAct = p.tabla; lista = null;
          }
          const fila = p.el.cloneNode(true);
          if (p.sigue) fila.cells[0].textContent += ' (sigue)';
          cuerpo.appendChild(fila);
        } else if (p.pedido || p.corte) {
          if (!lista) { lista = document.createElement('div'); lista.className = 'pr-peds'; pag.appendChild(lista); tablaAct = null; }
          lista.appendChild(p.el.cloneNode(true));
        } else { pag.appendChild(p.el.cloneNode(true)); tablaAct = null; lista = null; }
      });
      if (n < N - 1) tira('pr-sigue', '➜ SIGUE EN LA HOJA ' + (n + 2) + ' DE ' + N);
      holder.appendChild(pag);
      const canvas = await h2p().set({ margin: 10, pagebreak: { mode: [] }, jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' },
        html2canvas: { scale: 2, useCORS: true, backgroundColor: '#ffffff' } }).from(pag).toCanvas().get('canvas');
      pag.remove();
      let w = ANCHO, hmm = canvas.height / canvas.width * ANCHO;
      if (hmm > ALTO) { w = ANCHO * ALTO / hmm; hmm = ALTO; }   // más alta que el A4: se achica, no se corta
      pdf.addPage('a4', 'portrait');
      pdf.addImage(canvas.toDataURL('image/jpeg', 0.94), 'JPEG', 10 + (ANCHO - w) / 2, 10, w, hmm);
    }
    if (hojas.length) pdf.deletePage(1);
    return pdf.output('blob');
  }
  GDO._pdfPorHojas = pdfPorHojas;   // para poder probarlo aparte
  // Lo que usan las pruebas automáticas (test/comanda.test.js). No lo usa ninguna pantalla.
  GDO._comanda = { consolidar, controlar, afuera, partesDe, partesLista, nomProd, categoriaDe, locOrden, filasPedidos, COLS_PEDIDOS };
})();
