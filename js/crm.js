/* ====== GDO Reparto — CRM: fichas de cliente, ritmo de compra y sugerencias ======

   IDEA CENTRAL: hasta ahora el "cliente" era un TEXTO adentro de cada pedido
   (js/views/admin.js → Store.upsertPedido({cliente:'...'})), así que el mismo
   comercio escrito de tres formas eran tres clientes distintos, y no se podía
   preguntar "¿cuánto me compró?" ni "¿hace cuánto no viene?".

   Acá el cliente pasa a ser una FICHA. Dos capas:

   1) La ficha CALCULADA: sale sola de los pedidos que ya existen. No hay que
      migrar ni cargar nada: agrupamos los pedidos por TELÉFONO (o por nombre
      normalizado si no hay teléfono) y de ahí salen historial, ritmo de compra,
      productos habituales y plata. Es de solo lectura y siempre está al día.
      Solo cuentan como compra los pedidos ENTREGADOS (o retirados en el local),
      con la fecha de la entrega.

   2) La ficha GUARDADA (colección `crm_clientes` de Firestore): SOLO lo que una
      persona agrega a mano y la app no puede adivinar — tipo de cliente, notas,
      recordatorios, "ya lo contacté". Se crea recién cuando tocás algo. El campo
      `claves` permite unir duplicados (dos formas de escribir el mismo cliente).

   El resultado que le importa al negocio está en `sugerencias()`: la lista de
   "a quién contactar hoy y qué ofrecerle", ordenada por urgencia, con el mensaje
   de WhatsApp ya escrito.

   REGLA GDO: los mensajes NUNCA inventan un precio. Cuando hace falta hablar de
   plata, mandan a la lista viva (lista.granjadeloeste.com). */
window.GDO = window.GDO || {};
(function () {
  const DIA = 86400000;
  const LISTA_URL = 'lista.granjadeloeste.com';

  /* ═════════════════ normalización ═════════════════ */

  function norm(s) {
    return String(s == null ? '' : s).toLowerCase()
      .normalize("NFD").replace(new RegExp("[\u0300-\u036f]", "g"), "")
      .replace(/[^a-z0-9]+/g, ' ').trim();
  }

  // Últimos 8 dígitos: iguala "11 3580-0164", "+54 9 11 3580 0164" y "35800164".
  function telKey(t) {
    const d = String(t == null ? '' : t).replace(/\D/g, '');
    return d.length >= 8 ? d.slice(-8) : '';
  }

  // Dirección normalizada HASTA LA ALTURA, que es lo único estable:
  // "Av. Pres. Juan D. Perón 6871, Villa Udaondo, Ituzaingó" → "pres juan peron 6871".
  // Sin altura no sirve como dato para unificar (media Hurlingham vive en "la calle 13").
  const CALLE_PREF = ['av', 'avda', 'avenida', 'calle', 'ruta', 'pasaje', 'pje', 'psje',
    'bv', 'blvd', 'boulevard', 'diagonal', 'diag', 'colectora'];
  function dirKey(d) {
    // Sin el timbre / dto que la tienda pega a la dirección ("García Silva 434 - Timbre 6").
    const s = norm(String(d == null ? '' : d).split(',')[0].replace(/\s+-\s+(timbre|tbre|dto|dpto|depto|departamento|piso|casa|ph|fondo|local|lote|uf)(?![a-z]).*$/i, ''));
    if (!s || !/\d/.test(s)) return '';
    let partes = s.split(' ').filter(Boolean);
    while (partes.length > 1 && CALLE_PREF.indexOf(partes[0]) >= 0) partes.shift();
    // Fuera las iniciales sueltas ("Juan D. Perón" a veces se escribe sin la D).
    partes = partes.filter((w) => w.length > 1 || /\d/.test(w));
    return partes.length >= 2 ? partes.join(' ') : '';
  }

  // Nombres que no identifican a nadie: no sirven para unificar.
  const NOMBRE_GENERICO = ['cliente', 'consumidor final', 'sin nombre', 'particular',
    'vecino', 'mostrador', 'varios', 'contado', 'sin datos'];
  function nomKey(n) {
    const s = norm(n);
    return (s.length >= 3 && NOMBRE_GENERICO.indexOf(s) < 0) ? s : '';
  }

  // Los tres datos con los que se reconoce a un cliente. Cualquiera de los tres
  // alcanza para unificar dos pedidos (ver agrupar()).
  function senales(p) {
    const out = [];
    const t = telKey(p && p.telefono); if (t) out.push('t:' + t);
    const d = dirKey(p && p.direccion); if (d) out.push('d:' + d);
    const n = nomKey(p && p.cliente); if (n) out.push('n:' + n);
    return out;
  }

  // Producto normalizado, para poder comparar "Milanesas de pollo" con
  // "milanesa de pollo" (saca acentos, mayúsculas y el plural simple).
  function prodKey(s) {
    return norm(s).split(' ')
      .map((w) => (w.length > 4 && w.slice(-1) === 's' ? w.slice(0, -1) : w))
      .join(' ');
  }

  /* ═════════════════ lecturas del pedido ═════════════════ */

  /* Fecha REAL de la compra, por orden de confianza:
       1. la entrega confirmada por el chofer,
       2. la fecha de entrega pactada,
       3. el primer movimiento que tenga el pedido,
       4. el alta del pedido.
     Sin fecha no hay ritmo de compra posible, así que ese pedido no cuenta como
     compra. Pasa con pedidos VIEJOS que se cargaron sin fecha de entrega y nunca
     se despacharon: antes de agosto 2026 el pedido no guardaba fecha de alta.
     Se los lista en la pantalla de Clientes para poder completarlos. */
  function fechaDe(p) {
    const hist = p.historia || [];
    for (let i = hist.length - 1; i >= 0; i--) {
      if (hist[i] && hist[i].est === 'entregado' && hist[i].ts) return hist[i].ts;
    }
    const f = p.fechaEntrega || (p.diaEntrega && GDO.UI ? GDO.UI.proximoDiaFecha(p.diaEntrega) : '');
    if (f) { const t = Date.parse(f + 'T12:00:00'); if (!isNaN(t)) return t; }
    if (hist[0] && hist[0].ts) return hist[0].ts;
    // `ts` es el alta que escribe la tienda online (equivale a `creado`).
    return p.creado || p.ts || null;
  }

  // Pedidos ENTREGADOS que la app no puede ubicar en el tiempo: no suman al
  // historial ni al ritmo de compra. Solo importan los entregados: un pedido que
  // todavía no se entregó no es una venta para el CRM (ver calcular()).
  function sinFecha(opts) {
    return pedidosDe(alcance(opts)).filter((p) => p.estado === 'entregado' && !fechaDe(p));
  }

  // Plata del pedido. Si el cliente declaró un total lo usamos; si no, sumamos
  // los items. Puede dar 0 (pedidos viejos sin precios): eso NO es un error, solo
  // significa que ese pedido no aporta al ranking por monto.
  function montoDe(p) {
    if (p.totalEstimado) return Number(p.totalEstimado) || 0;
    return (p.items || []).reduce((a, it) => {
      if (GDO.Lista) return a + GDO.Lista.montoItem(it);   // sabe de los renglones por pieza
      const c = (it.cantidad != null ? it.cantidad : it.cant) || 0;
      return a + c * (Number(it.precio) || 0);
    }, 0);
  }

  const mediana = (arr) => {
    if (!arr.length) return null;
    const a = arr.slice().sort((x, y) => x - y);
    const m = Math.floor(a.length / 2);
    return a.length % 2 ? a[m] : Math.round((a[m - 1] + a[m]) / 2);
  };

  const TIPOS = {
    revendedor: { t: 'Revendedor', chip: 'crm-t-rev' },
    volumen: { t: 'Consumidor volumen', chip: 'crm-t-vol' },
    plumanegra: { t: 'Pluma Negra', chip: 'crm-t-pn' },
    '': { t: 'Sin clasificar', chip: 'crm-t-none' },
  };

  // Por dónde se lo contactó y en qué quedó. Son listas cortas a propósito: si
  // registrar un contacto lleva más de 15 segundos, nadie lo registra.
  const CANALES = {
    whatsapp: '💬 WhatsApp',
    llamada: '📞 Llamada',
    local: '🏪 Vino al local',
    visita: '🚚 En la entrega',
    instagram: '📷 Instagram',
    otro: '· Otro',
  };
  const RESULTADOS = {
    enviado: { t: 'Mensaje enviado, sin respuesta todavía', chip: 'crm-r-esp' },
    pidio: { t: 'Hizo el pedido', chip: 'crm-r-ok' },
    pide: { t: 'Va a pedir más adelante', chip: 'crm-r-ok' },
    nocontesta: { t: 'No contestó', chip: 'crm-r-esp' },
    nonecesita: { t: 'No necesita por ahora', chip: 'crm-r-neu' },
    // Los dos de la OPINIÓN, que es lo que se pregunta después de la primera
    // compra. "problema" es la crítica: se filtra aparte en "Qué se habló".
    gusto: { t: 'Le gustó, todo bien', chip: 'crm-r-ok' },
    problema: { t: 'Tuvo una crítica o un problema', chip: 'crm-r-mal' },
    nocompra: { t: 'Ya no nos compra', chip: 'crm-r-mal' },
  };

  // Sobre qué fue la crítica. Sirve para ver juntas las quejas del mismo tema:
  // tres críticas de "entrega" son un problema del reparto, no tres clientes.
  const TEMAS = {
    producto: '🐔 Producto / calidad',
    cantidad: '⚖️ Peso o cantidad',
    entrega: '🚚 Entrega / horario',
    atencion: '🙋 Atención',
    precio: '💲 Precio',
    otro: '· Otro',
  };

  /* ═════════════════ armado de fichas ═════════════════ */

  /* Agrupa los pedidos en clientes.

     Une por CUALQUIERA de los tres datos — teléfono, dirección con altura o
     nombre — porque el mismo cliente aparece escrito de mil formas y a veces
     sin teléfono. Encadena: si el pedido A y el B comparten teléfono, y el B y
     el C comparten dirección, los tres son el mismo cliente.

     LA REGLA QUE FRENA TODO: nunca une dos pedidos con TELÉFONOS DISTINTOS.
     Eso es lo que evita que dos vecinos del mismo edificio (misma dirección sin
     depto) o dos "Juan" queden mezclados en una sola ficha. Si los dos tienen
     teléfono y no es el mismo, son dos clientes, compartan lo que compartan.

     Excepción: si una persona los unió a mano desde la ficha, el documento
     guardado lleva los dos teléfonos en `claves` y ahí sí quedan juntos. */
  function agrupar(pedidos, docs) {
    const grupos = [];        // { sen:{señal:1}, tels:{tel:1}, peds:[], doc }
    const padre = [];
    const idx = {};           // señal -> índice de grupo (resolver con raiz())
    const raiz = (i) => { while (padre[i] !== i) { padre[i] = padre[padre[i]]; i = padre[i]; } return i; };

    function nuevo(doc) {
      const i = grupos.length;
      grupos.push({ sen: {}, tels: {}, peds: [], doc: doc || null });
      padre.push(i);
      return i;
    }
    function marcar(i, sens, tel) {
      sens.forEach((s) => { grupos[i].sen[s] = 1; if (idx[s] == null) idx[s] = i; });
      if (tel) grupos[i].tels[tel] = 1;
    }
    // ¿Este teléfono contradice a los que ya tiene el grupo?
    function chocaTel(i, tel) {
      const ts = Object.keys(grupos[i].tels);
      if (!tel || !ts.length) return false;
      return ts.indexOf(tel) < 0;
    }
    function chocanGrupos(a, b) {
      const ta = Object.keys(grupos[a].tels), tb = Object.keys(grupos[b].tels);
      if (!ta.length || !tb.length) return false;
      return !ta.some((t) => tb.indexOf(t) >= 0);
    }
    function fundir(a, b) {   // b entra en a
      padre[b] = a;
      grupos[b].peds.forEach((p) => grupos[a].peds.push(p));
      Object.keys(grupos[b].sen).forEach((s) => { grupos[a].sen[s] = 1; });
      Object.keys(grupos[b].tels).forEach((t) => { grupos[a].tels[t] = 1; });
      if (!grupos[a].doc && grupos[b].doc) grupos[a].doc = grupos[b].doc;
      grupos[b].peds = []; grupos[b].sen = {}; grupos[b].tels = {};
    }

    // 1) Primero las fichas guardadas: sus `claves` ya declararon qué datos son
    //    de este cliente (incluidas las uniones hechas a mano).
    (docs || []).forEach((d) => {
      const i = nuevo(d);
      const sens = (d.claves || []).slice();
      senales({ cliente: d.nombre, telefono: d.telefono, direccion: d.direccion })
        .forEach((s) => { if (sens.indexOf(s) < 0) sens.push(s); });
      sens.forEach((s) => {
        grupos[i].sen[s] = 1;
        if (idx[s] == null) idx[s] = i;
        if (s.indexOf('t:') === 0) grupos[i].tels[s.slice(2)] = 1;
      });
    });

    // 2) Después los pedidos, encadenando por los datos que compartan.
    (pedidos || []).forEach((p) => {
      const sens = senales(p);
      if (!sens.length) return;
      const tel = telKey(p.telefono);

      const cand = [];
      sens.forEach((s) => {
        const g = idx[s];
        if (g == null) return;
        const r = raiz(g);
        if (cand.indexOf(r) < 0) cand.push(r);
      });
      const ok = cand.filter((g) => {
        if (!chocaTel(g, tel)) return true;
        // Teléfonos distintos: normalmente son dos clientes. La ÚNICA excepción es
        // que coincidan además el nombre Y la dirección con altura — dos personas
        // distintas, con el mismo nombre, en la misma puerta, no existen. Pasa
        // seguido: el mismo cliente pidió una vez con el celular y otra con el fijo.
        const comp = sens.filter((s) => grupos[g].sen[s]);
        return comp.some((s) => s.indexOf('n:') === 0) && comp.some((s) => s.indexOf('d:') === 0);
      });

      let dest;
      if (!ok.length) dest = nuevo(null);
      else {
        dest = ok[0];
        for (let k = 1; k < ok.length; k++) {
          const r = raiz(ok[k]);
          if (r !== dest && !chocanGrupos(dest, r)) fundir(dest, r);
        }
      }
      grupos[dest].peds.push(p);
      marcar(dest, sens, tel);
    });

    return grupos.filter((g, i) => raiz(i) === i && (g.peds.length || g.doc));
  }

  // Arma la ficha visible a partir de un grupo: los datos de contacto salen de lo
  // guardado a mano y, si no hay, del pedido MÁS NUEVO (es el dato más fresco).
  function armar(g) {
    const doc = g.doc || null;
    const peds = g.peds.slice().sort((a, b) => (fechaDe(a) || 0) - (fechaDe(b) || 0));
    const ult = peds[peds.length - 1] || null;
    const alias = [], tels = [], dirs = [];
    peds.forEach((p) => {
      if (p.cliente && alias.indexOf(p.cliente) < 0) alias.push(p.cliente);
      if (p.telefono && tels.indexOf(p.telefono) < 0) tels.push(p.telefono);
      if (p.direccion && dirs.indexOf(p.direccion) < 0) dirs.push(p.direccion);
    });
    const claves = Object.keys(g.sen).sort();
    return {
      // El id de una ficha sin documento guardado es su JUEGO COMPLETO de señales,
      // no la primera: dos vecinos de la misma dirección comparten la señal `d:` y
      // con una sola quedaban con el mismo id (se pisaban en la agenda y al abrir
      // la ficha). Dos grupos nunca pueden tener el mismo juego completo — si lo
      // tuvieran, agrupar() ya los habría fusionado.
      id: doc ? doc.id : ('g:' + claves.join('|')),
      docId: doc ? doc.id : null,
      claves: claves,
      nombre: (doc && doc.nombre) || (ult && ult.cliente) || alias[0] || 'Sin nombre',
      telefono: (doc && doc.telefono) || (ult && ult.telefono) || tels[tels.length - 1] || '',
      direccion: (doc && doc.direccion) || (ult && ult.direccion) || dirs[dirs.length - 1] || '',
      localidad: (doc && doc.localidad) || (ult && ult.localidad) || '',
      entrecalles: (doc && doc.entrecalles) || (ult && ult.entrecalles) || '',
      tipo: (doc && doc.tipo) || '',
      notas: (doc && doc.notas) || '',
      recordatorio: (doc && doc.recordatorio) || null,
      snooze: (doc && doc.snooze) || {},
      ultimoContactoTs: (doc && doc.ultimoContactoTs) || null,
      pausado: !!(doc && doc.pausado),
      contactos: (doc && doc.contactos) || [],
      // Fichas que una persona ya revisó y confirmó que NO son este cliente.
      // Sin esto, la app volvía a proponer para siempre los mismos duplicados.
      noUnir: (doc && doc.noUnir) || [],
      socio: peds.some((p) => !!p.clienteUid),
      alias: alias, telefonos: tels, direcciones: dirs,
      pedidos: peds,
    };
  }

  // Devuelve TODAS las fichas, calculadas desde los pedidos y mezcladas con lo
  // guardado a mano. Ordenadas por última compra (lo más reciente primero).
  /* ALCANCE POR VENDEDOR: un vendedor ve SOLO sus clientes, armados SOLO con sus
     pedidos (vendedorForzado, no se puede saltear). El admin puede pedir lo de un
     vendedor con opts.vendedor (el filtro de la pantalla Clientes). Con alcance,
     las fichas guardadas que no tienen ningún pedido de ese vendedor no salen. */
  function alcance(opts) {
    const UI = GDO.UI;
    return (UI && UI.vendedorForzado && UI.vendedorForzado()) || (opts && opts.vendedor) || '';
  }
  function pedidosDe(v) {
    const todos = GDO.Store.pedidos() || [];
    return v ? todos.filter((p) => GDO.UI.deVendedor(p, v)) : todos;
  }
  function fichas(opts) {
    const Store = GDO.Store;
    const v = alcance(opts);
    const docs = (Store.crmClientes && Store.crmClientes()) || [];
    let out = agrupar(pedidosDe(v), docs).map((g) => calcular(armar(g)));
    if (v) out = out.filter((f) => f.pedidos.length);
    out.sort((a, b) => (b.ultima || 0) - (a.ultima || 0));
    return out;
  }

  // Calcula sobre el grupo las métricas que después usan las sugerencias.
  function calcular(g) {
    const hoy = Date.now();

    /* REGLA DEL NEGOCIO: para el CRM una venta existe recién cuando se ENTREGÓ
       (o se retiró en el local, que también deja el pedido en 'entregado'). Un
       pedido pendiente, asignado o en ruta todavía no es una compra aunque su
       fecha de entrega ya haya pasado: puede no haberse entregado nunca. La
       fecha de la compra es la de la ENTREGA (fechaDe usa la del chofer o el
       mostrador antes que la pactada). Si el chofer corrige una entrega, el
       pedido vuelve a 'en_ruta' y deja de contar solo. */
    const compras = g.pedidos
      .filter((p) => p.estado === 'entregado')
      .map((p) => ({ p: p, ts: fechaDe(p) }))
      .filter((x) => x.ts)
      // Entregado pero con una fecha pactada futura (se adelantó la entrega y
      // nadie la registró): la entrega fue hoy o antes, nunca en el futuro.
      .map((x) => (x.ts > hoy ? { p: x.p, ts: hoy } : x))
      .sort((a, b) => a.ts - b.ts);

    // Pedidos en curso: ya están pedidos pero todavía no cuentan como compra.
    // Si tiene uno, NO hay que recordarle que pida. La ficha los muestra aparte.
    g.enCurso = g.pedidos.filter((p) => ['pendiente', 'asignado', 'en_ruta'].indexOf(p.estado) >= 0);
    g.tienePendiente = g.enCurso.length > 0;

    g.nCompras = compras.length;
    g.primera = compras.length ? compras[0].ts : null;
    g.ultima = compras.length ? compras[compras.length - 1].ts : null;
    g.diasDesde = g.ultima ? Math.floor((hoy - g.ultima) / DIA) : null;
    g.ultimoPedido = compras.length ? compras[compras.length - 1].p : null;

    // RITMO: mediana de días entre compras. Mediana y no promedio para que una
    // sola compra rara (vacaciones, un pedido enorme) no deforme el número.
    const gaps = [];
    for (let i = 1; i < compras.length; i++) gaps.push(Math.round((compras[i].ts - compras[i - 1].ts) / DIA));
    g.ritmo = gaps.length >= 2 ? mediana(gaps) : (gaps.length === 1 ? gaps[0] : null);
    if (g.ritmo != null && g.ritmo < 1) g.ritmo = 1;

    // Día de la semana en el que suele comprar (si repite en la mitad o más).
    g.diaHabitual = null;
    if (compras.length >= 3) {
      const cont = {};
      const ult = compras.slice(-8);
      ult.forEach((c) => { const d = new Date(c.ts).getDay(); cont[d] = (cont[d] || 0) + 1; });
      let mejor = null;
      Object.keys(cont).forEach((d) => { if (mejor === null || cont[d] > cont[mejor]) mejor = d; });
      if (mejor !== null && cont[mejor] / ult.length >= 0.5) g.diaHabitual = Number(mejor);
    }

    /* CÓMO RECIBE LOS PEDIDOS: cuántos se le llevaron a domicilio y cuántos pasó
       a buscar por el local. Sirve para dos cosas concretas: saber a quién hay
       que rutearle (y a quién no) y, en el que retira, QUÉ DÍA suele venir —
       ese es el día en el que conviene tenerle la mercadería lista y el mejor
       momento para ofrecerle algo. */
    const retiros = compras.filter((c) => c.p.modalidad === 'retiro');
    g.nRetiros = retiros.length;
    g.nEnvios = compras.length - g.nRetiros;
    g.modalidadHabitual = !compras.length ? '' : (g.nRetiros > g.nEnvios ? 'retiro' : (g.nEnvios > g.nRetiros ? 'envio' : 'mixto'));
    g.ultimoRetiro = retiros.length ? retiros[retiros.length - 1].ts : null;
    // Día de la semana en el que suele pasar a retirar (si repite en la mitad o más).
    g.diaRetiroHabitual = null;
    if (retiros.length >= 2) {
      const cr = {};
      retiros.slice(-8).forEach((c) => { const d = new Date(c.ts).getDay(); cr[d] = (cr[d] || 0) + 1; });
      let mej = null;
      Object.keys(cr).forEach((d) => { if (mej === null || cr[d] > cr[mej]) mej = d; });
      if (mej !== null && cr[mej] / Math.min(retiros.length, 8) >= 0.5) g.diaRetiroHabitual = Number(mej);
    }

    // Plata
    g.total = compras.reduce((a, c) => a + montoDe(c.p), 0);
    const conMonto = compras.filter((c) => montoDe(c.p) > 0);
    g.ticket = conMonto.length ? Math.round(g.total / conMonto.length) : 0;

    // PRODUCTOS: cuántas veces compró cada uno y cuándo fue la última.
    const prods = {};
    compras.forEach((c) => {
      const vistos = {};
      (c.p.items || []).forEach((it) => {
        const nom = GDO.Lista ? GDO.Lista.nombreItem(it) : String(it.producto || it.nombre || '').trim();
        const k = prodKey(nom);
        if (!k || vistos[k]) return;      // una sola vez por pedido
        vistos[k] = 1;
        const r = prods[k] || (prods[k] = { key: k, nombre: nom, n: 0, ultima: null });
        r.n++; r.ultima = c.ts; r.nombre = nom;   // nos quedamos con la escritura más nueva
      });
    });
    g.productos = Object.keys(prods).map((k) => prods[k]).sort((a, b) => b.n - a.n);

    // HABITUALES: los que aparecen en la mitad o más de sus compras. Son los que
    // "siempre lleva", y por lo tanto los que hay que ofrecerle sin pensar.
    g.habituales = compras.length >= 2
      ? g.productos.filter((x) => x.n >= Math.max(2, Math.ceil(compras.length * 0.5)))
      : g.productos.slice(0, 3);
    if (!g.habituales.length) g.habituales = g.productos.slice(0, 2);

    g.tipoLabel = (TIPOS[g.tipo] || TIPOS['']).t;
    g.tipoChip = (TIPOS[g.tipo] || TIPOS['']).chip;
    g._compras = compras;
    return g;
  }

  /* ═════════════════ el motor de sugerencias ═════════════════ */

  const HOY0 = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d.getTime(); };
  const dormido = (f) => f.ritmo != null && f.diasDesde != null && f.diasDesde > Math.max(21, f.ritmo * 2.5);

  // Días de CALENDARIO desde una fecha: lo que se entregó ayer a la tarde es
  // "hace 1 día" aunque hayan pasado 18 horas. Es como cuenta una persona.
  const diasCal = (ts) => { const d = new Date(ts); d.setHours(0, 0, 0, 0); return Math.round((HOY0() - d.getTime()) / DIA); };

  /* ═════════════════ la primera compra ═════════════════
     El cliente nuevo es el que más se pierde sin que nadie se entere (de 53
     clientes, solo ~5 repiten). A los 2 días de RECIBIR el primer pedido —ni
     antes, que todavía no lo probó, ni un mes después, que ya se olvidó— se le
     pregunta cómo le fue. Si tuvo una crítica, queda anotada con su tema. */
  const PRIMERA_DESDE = 2;    // días después de recibido
  const PRIMERA_HASTA = 11;   // desde el día 12 lo toma "compró una sola vez"
  const NUEVO_DIAS = 30;      // cuánto tiempo se lo sigue viendo como cliente nuevo

  /* En qué quedó el seguimiento de la primera compra:
       curso   · su primer pedido todavía no se entregó
       espera  · lo recibió hace menos de 2 días (todavía no se pregunta)
       toca    · hay que preguntarle cómo le fue
       escrito · se le escribió y falta anotar qué contestó
       hablado · se habló, pero sin opinión (no contestó, va a pedir…)
       gusto   · le gustó
       critica · tuvo una crítica
       volvio  · ya volvió a comprar (y nadie anotó su opinión)
     Vale cualquier contacto desde que recibió el pedido: si alguien ya habló
     con él, no se le vuelve a preguntar. Devuelve null si no es cliente nuevo. */
  function seguimiento(f) {
    const primera = (f._compras || [])[0] || null;
    const enCurso = (f.enCurso || [])[0] || null;
    if (!primera && !enCurso) return null;
    const cts = primera ? (f.contactos || []).filter((ct) => ct.ts >= primera.ts) : [];   // del más nuevo al más viejo
    const s = {
      primera: primera ? primera.p : enCurso,
      ts: primera ? primera.ts : null,
      dias: primera ? diasCal(primera.ts) : null,
      volvio: f.nCompras >= 2,
      contacto: cts[0] || null,
      opinion: cts.filter((ct) => ct.resultado === 'gusto' || ct.resultado === 'problema')[0] || null,
    };
    if (s.opinion) s.estado = s.opinion.resultado === 'problema' ? 'critica' : 'gusto';
    else if (cts.length) s.estado = cts[0].resultado === 'enviado' ? 'escrito' : 'hablado';
    else if (s.volvio) s.estado = 'volvio';
    else if (!primera) s.estado = 'curso';     // las compras ya son solo pedidos entregados
    else if (s.dias < PRIMERA_DESDE) s.estado = 'espera';
    else s.estado = 'toca';
    return s;
  }

  // La tarjeta "preguntale cómo le fue". Sin nada para ofrecer a propósito: es
  // un llamado para escuchar, no para vender.
  function sugPrimera(f, seg) {
    const s = seg || seguimiento(f);
    const ret = !!(s && s.primera && s.primera.modalidad === 'retiro');
    const d = s && s.dias != null ? s.dias : 0;
    return {
      // `ficha` va SIEMPRE: la pestaña "Primeras compras" le pasa este objeto
      // directo al mensaje de WhatsApp, que lee s.ficha (sin esto no se abría).
      ficha: f, clienteId: f.id, id: f.id + ':primera',
      tipo: 'primera', grupo: 'hoy', prio: 85, ic: '🆕',
      titulo: 'Primera compra: preguntale cómo le fue',
      motivo: (ret ? 'Retiró' : 'Recibió') + ' su primer pedido hace ' + d + ' día' + (d === 1 ? '' : 's') +
        '. Es el momento de saber qué le pareció y si tuvo alguna crítica.',
      oferta: '', msg: msgPrimera(f, s),
    };
  }

  /* Los clientes NUEVOS: primera compra en los últimos 30 días (o el primer
     pedido todavía en curso), cada uno con su seguimiento. Primero lo que pide
     una acción: preguntarle, o anotar qué contestó. */
  /* SENTIDO DEL ORDEN (pedido de Matías, 21-dic-2026): 'viejo' = el que compró antes va primero;
     'nuevo' = el último que compró va primero. Lo cambia la flechita de la pantalla y vale para
     "Para hacer hoy" y "Primeras compras". Sin fecha, siempre al final. */
  let sentido = 'viejo';
  const setOrden = (x) => { sentido = x === 'nuevo' ? 'nuevo' : 'viejo'; };
  const orden = () => sentido;
  const porFecha = (x, y) => (!x && !y ? 0 : !x ? 1 : !y ? -1 : (sentido === 'nuevo' ? y - x : x - y));

  const ORDEN_SEG = { toca: 0, escrito: 1, critica: 2, curso: 3, espera: 4, hablado: 5, gusto: 6, volvio: 7 };
  function primerasCompras(lista) {
    const out = [];
    (lista || fichas()).forEach((f) => {
      if (f.pausado) return;
      const s = seguimiento(f);
      if (!s) return;
      if (s.ts == null && f.nCompras > 0) return;     // compró antes: no es nuevo
      if (s.dias != null && s.dias > NUEVO_DIAS) return;
      out.push({ ficha: f, seg: s });
    });
    // Dentro de cada estado, el que recibió su pedido ANTES va primero (pedido de Matías, 21-dic-2026):
    // antes iba arriba el último entregado y los más viejos quedaban sin contactar.
    out.sort((a, b) => (ORDEN_SEG[a.seg.estado] - ORDEN_SEG[b.seg.estado]) || porFecha(a.seg.ts, b.seg.ts));
    return out;
  }

  // ¿Está pospuesta esta sugerencia para este cliente?
  function silenciada(f, tipo) {
    const s = f.snooze || {};
    const h = s[tipo] || s.todo;
    return !!(h && h > Date.now());
  }

  /* Devuelve la lista de "qué hacer hoy", ordenada por urgencia. Cada ítem:
     {id, clienteId, ficha, tipo, prio, ic, titulo, motivo, oferta, msg}   */
  function sugerencias(lista) {
    const fs = lista || fichas();
    const hoy = HOY0();
    const out = [];

    // Para el cross-sell: qué compra la gente del MISMO tipo de cliente. Si el
    // 40% de los revendedores lleva hamburguesa y este no la lleva nunca, ahí
    // hay una venta que hoy se pierde sin que nadie se entere.
    const porTipo = {};
    fs.forEach((f) => {
      if (f.nCompras < 2) return;
      const t = f.tipo || '_';
      const r = porTipo[t] || (porTipo[t] = { n: 0, prod: {} });
      r.n++;
      f.productos.forEach((p) => {
        const e = r.prod[p.key] || (r.prod[p.key] = { n: 0, nombre: p.nombre });
        e.n++;
      });
    });

    fs.forEach((f) => {
      if (f.pausado) return;
      const push = (o) => {
        if (silenciada(f, o.tipo)) return;
        out.push(Object.assign({ clienteId: f.id, ficha: f, id: f.id + ':' + o.tipo }, o));
      };

      /* 1 · RECORDATORIO puesto a mano — siempre primero, es un compromiso. */
      if (f.recordatorio && f.recordatorio.fecha) {
        const t = Date.parse(f.recordatorio.fecha + 'T00:00:00');
        if (!isNaN(t) && t <= hoy) {
          push({
            tipo: 'recordatorio', grupo: 'hoy', prio: 100, ic: '🔔',
            titulo: 'Recordatorio para hoy',
            motivo: f.recordatorio.motivo || 'Tenías anotado contactarlo.',
            oferta: '', msg: msgRecordatorio(f),
          });
        }
      }

      if (f.tienePendiente) return;    // ya tiene un pedido en curso: no molestar

      /* 1b · PRIMERA COMPRA — a los 2 días de recibirla, preguntar cómo le fue. */
      if (f.nCompras === 1) {
        const seg = seguimiento(f);
        if (seg && seg.estado === 'toca' && seg.dias <= PRIMERA_HASTA) push(sugPrimera(f, seg));
      }

      /* 2 · CLIENTE DORMIDO — el que se está yendo sin avisar. */
      if (dormido(f)) {
        push({
          tipo: 'dormido', grupo: 'hoy', prio: 92, ic: '😴',
          titulo: 'Se está yendo',
          motivo: 'Compraba cada ' + f.ritmo + ' días y hace ' + f.diasDesde + ' que no pide.',
          oferta: listaProd(f.habituales), msg: msgDormido(f),
        });
      } else if (f.ritmo != null && f.diasDesde != null && f.diasDesde >= Math.round(f.ritmo * 1.15)) {
        /* 3 · LE TOCA PEDIDO — el recordatorio de rutina, el que más plata hace. */
        push({
          tipo: 'toca', grupo: 'hoy', prio: 78, ic: '🔁',
          titulo: 'Le toca pedido',
          motivo: 'Compra cada ' + f.ritmo + ' días · el último fue hace ' + f.diasDesde + '.',
          oferta: listaProd(f.habituales), msg: msgToca(f),
        });
      }

      /* 4 · PRIMERA COMPRA SIN SEGUNDA — la venta más fácil de recuperar. */
      if (f.nCompras === 1 && f.diasDesde >= 12 && f.diasDesde <= 90) {
        push({
          tipo: 'sin_segunda', grupo: 'seguimiento', prio: 55, ic: '🌱',
          titulo: 'Compró una sola vez',
          motivo: 'Primera y única compra hace ' + f.diasDesde + ' días. Nunca volvió.',
          oferta: listaProd(f.productos.slice(0, 2)), msg: msgSinSegunda(f),
        });
      }

      /* 5 · DEJÓ DE LLEVAR algo que siempre llevaba. */
      if (f.nCompras >= 4 && !dormido(f)) {
        const enUlt2 = {};
        f._compras.slice(-2).forEach((c) => (c.p.items || []).forEach((it) => {
          enUlt2[prodKey(GDO.Lista ? GDO.Lista.nombreItem(it) : (it.producto || it.nombre || ''))] = 1;
        }));
        const cayo = f.habituales.filter((h) => !enUlt2[h.key]);
        if (cayo.length) {
          push({
            tipo: 'dejo', grupo: 'hoy', prio: 68, ic: '📉',
            titulo: 'Dejó de llevar ' + cayo[0].nombre,
            motivo: 'Lo llevaba en ' + cayo[0].n + ' de sus ' + f.nCompras + ' compras y en las últimas 2 no.',
            oferta: cayo.slice(0, 3).map((x) => x.nombre).join(', '), msg: msgDejo(f, cayo[0]),
          });
        }
      }

      /* 6 · BAJÓ EL VOLUMEN — competidor entrando. Se ve antes de perderlo. */
      if (f.nCompras >= 5 && f.total > 0) {
        const prom = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);
        const pu = prom(f._compras.slice(-2).map((c) => montoDe(c.p)));
        const pa = prom(f._compras.slice(-5, -2).map((c) => montoDe(c.p)));
        if (pa > 0 && pu > 0 && pu < pa * 0.7) {
          push({
            tipo: 'bajo', grupo: 'hoy', prio: 72, ic: '⚠️',
            titulo: 'Bajó lo que compra',
            motivo: 'Sus últimos pedidos son ' + Math.round((1 - pu / pa) * 100) + '% más chicos que los anteriores.',
            oferta: listaProd(f.habituales), msg: msgBajo(f),
          });
        }
      }

      /* 7 · NUNCA PROBÓ lo que lleva el resto de su categoría (cross-sell). */
      if (f.nCompras >= 2 && !dormido(f)) {
        // Pedimos al menos 6 clientes comparables: con menos, un "el 50% lleva X"
        // sale de 2 personas y no dice nada.
        const r = porTipo[f.tipo || '_'];
        if (r && r.n >= 6) {
          const mio = {}; f.productos.forEach((p) => { mio[p.key] = 1; });
          const cand = Object.keys(r.prod)
            .filter((k) => !mio[k] && r.prod[k].n / r.n >= 0.4)
            .sort((a, b) => r.prod[b].n - r.prod[a].n);
          if (cand.length) {
            const nom = r.prod[cand[0]].nombre;
            push({
              tipo: 'probar', grupo: 'seguimiento', prio: 45, ic: '💡',
              titulo: 'Nunca probó ' + nom,
              motivo: 'Lo lleva el ' + Math.round(r.prod[cand[0]].n / r.n * 100) + '% de los clientes como él.',
              oferta: nom, msg: msgProbar(f, nom),
            });
          }
        }
      }

      /* 8 · SIN TELÉFONO — no es una venta, pero sin esto no hay CRM posible. */
      if (!f.telefono && f.nCompras >= 2) {
        push({
          tipo: 'sin_tel', grupo: 'seguimiento', prio: 20, ic: '📵',
          titulo: 'Sin teléfono cargado',
          motivo: 'Compró ' + f.nCompras + ' veces y no lo podemos contactar.',
          oferta: '', msg: '',
        });
      }
    });

    /* Orden (pedido de Matías, 21-dic-2026):
       1) los recordatorios puestos a mano (son un compromiso);
       2) los que TODAVÍA NO SE CONTACTARON desde su última compra, antes que
          los que ya recibieron un mensaje o un llamado;
       3) dentro de cada grupo, el que COMPRÓ ANTES va primero (el que hace más
          tiempo que espera), para que nadie quede tapado abajo de la lista.
       Recién después desempatan la urgencia y cuánta plata deja el cliente. */
    const valor = (f) => (f.total || 0) * 1000 + (f.nCompras || 0);
    const esRec = (s) => (s.tipo === 'recordatorio' ? 0 : 1);
    const contactado = (f) => ((f.ultimoContactoTs || 0) >= (f.ultima || 0) && !!f.ultimoContactoTs ? 1 : 0);
    out.sort((a, b) => (esRec(a) - esRec(b))
      || (contactado(a.ficha) - contactado(b.ficha))
      || porFecha(a.ficha.ultima, b.ficha.ultima)
      || (b.prio - a.prio)
      || (valor(b.ficha) - valor(a.ficha)));
    return out;
  }

  /* Una tarjeta POR CLIENTE, no una por aviso. Si de un mismo cliente salen tres
     cosas (le toca pedido + bajó el volumen + dejó de llevar milanesa), es UN
     llamado, no tres: mostramos el motivo más fuerte y el resto como contexto.
     Devuelve la sugerencia principal con `otras` = las demás de ese cliente. */
  function agenda(lista) {
    const sugs = sugerencias(lista);
    const vistos = {};
    const out = [];
    sugs.forEach((s) => {
      const p = vistos[s.clienteId];
      if (p) { p.otras.push(s); return; }
      const item = Object.assign({}, s, { otras: [] });
      vistos[s.clienteId] = item;
      out.push(item);
    });
    return out;
  }

  /* POSIBLES DUPLICADOS: fichas que la app dejó separadas pero que probablemente
     sean el mismo cliente. Casi siempre es esto: el cliente pidió una vez con el
     celular y otra con el fijo (o le cargaron mal un dígito), así que la regla de
     "teléfonos distintos = clientes distintos" los separó.

     No los une sola —unir mal es peor que no unir— pero los muestra para que una
     persona decida en un toque. Cada par trae `motivo` (por qué sospecha) y
     `fuerza` (para ordenar: primero lo más seguro). */
  function posiblesDuplicados(lista) {
    const fs = (lista || fichas()).filter((f) => f.pedidos.length || f.docId);
    const pares = [];
    const vistos = {};

    const agregar = (a, b, fuerza, motivo) => {
      if (a.id === b.id) return;
      if (unionRechazada(a, b)) return;   // ya lo revisó una persona: no molestar más
      const k = [a.id, b.id].sort().join('~');
      if (vistos[k]) { if (fuerza > vistos[k].fuerza) { vistos[k].fuerza = fuerza; vistos[k].motivo = motivo; } return; }
      const par = { a: a, b: b, fuerza: fuerza, motivo: motivo };
      vistos[k] = par; pares.push(par);
    };

    // Índices por nombre normalizado y por dirección con altura.
    const porNom = {}, porDir = {};
    fs.forEach((f) => {
      const nomsF = {}, dirsF = {};
      (f.alias && f.alias.length ? f.alias : [f.nombre]).forEach((n) => { const k = nomKey(n); if (k) nomsF[k] = 1; });
      (f.direcciones && f.direcciones.length ? f.direcciones : [f.direccion]).forEach((d) => { const k = dirKey(d); if (k) dirsF[k] = 1; });
      f._noms = Object.keys(nomsF); f._dirs = Object.keys(dirsF);
      f._noms.forEach((k) => (porNom[k] = porNom[k] || []).push(f));
      f._dirs.forEach((k) => (porDir[k] = porDir[k] || []).push(f));
    });

    /* SOLO se propone una unión si hay una COINCIDENCIA EXACTA en el nombre
       completo o en la dirección con altura. Nada de "se parecen": antes se
       proponía unir "Melanie" con "Melanie Rodriguez" solo porque un nombre
       contenía al otro, y eso llenaba la lista de sugerencias que no eran.
       (Por teléfono no hace falta buscar: si dos pedidos comparten el número,
       agrupar() ya los unió solos y nunca llegan acá como fichas separadas.) */

    // 1) Mismo nombre completo (+ misma dirección = prácticamente seguro).
    Object.keys(porNom).forEach((k) => {
      const g = porNom[k];
      if (g.length < 2 || g.length > 6) return;   // un nombre en 7 fichas es genérico, no un duplicado
      for (let i = 0; i < g.length; i++) for (let j = i + 1; j < g.length; j++) {
        const comparteDir = g[i]._dirs.some((d) => g[j]._dirs.indexOf(d) >= 0);
        agregar(g[i], g[j], comparteDir ? 100 : 70,
          comparteDir ? 'Mismo nombre y misma dirección, con teléfonos distintos.' : 'Se llaman exactamente igual, pero tienen teléfonos distintos.');
      }
    });

    // 2) Misma dirección con altura (aunque el nombre esté escrito distinto).
    Object.keys(porDir).forEach((k) => {
      const g = porDir[k];
      if (g.length < 2 || g.length > 6) return;
      for (let i = 0; i < g.length; i++) for (let j = i + 1; j < g.length; j++) {
        agregar(g[i], g[j], 60, 'Misma dirección, con teléfonos distintos.');
      }
    });

    pares.sort((x, y) => (y.fuerza - x.fuerza)
      || ((y.a.nCompras + y.b.nCompras) - (x.a.nCompras + x.b.nCompras)));
    return pares.slice(0, 40);
  }

  /* La agenda partida en DOS, que es la diferencia entre una lista que se usa y
     una que no se mira nunca:

     · HOY  — clientes que ya te venían comprando y algo cambió: se están yendo,
              les toca pedido, bajaron el volumen, dejaron de llevar algo. Son
              pocos y cada uno es plata concreta que se está por perder.
     · LUEGO — trabajo de fondo, sobre todo primeras compras que nunca repitieron.
              Vale mucho, pero es una tanda para cuando tengas un rato, no algo
              para hacer hoy. Mezclado con lo de arriba tapaba todo. */
  function agendaPartida(lista) {
    const todo = agenda(lista);
    return {
      hoy: todo.filter((s) => s.grupo === 'hoy'),
      luego: todo.filter((s) => s.grupo !== 'hoy'),
    };
  }

  /* OJO — EL BOT RECONOCE ESTOS MENSAJES POR SU TEXTO (21-dic-2026): cuando el cliente contesta uno,
     el bot no sale a vender: agradece o pide disculpas y le avisa a Matías. Las frases que busca están en
     RE_MSJ_CRM (gdo-bot-whatsapp/src/bot.js). Si se cambia el texto de un mensaje de acá, sumar allá su frase. */

  /* ═════════════════ mensajes de WhatsApp ═════════════════
     Voseo rioplatense, cortos, y SIEMPRE con un paso siguiente concreto.
     Nunca llevan un precio escrito: para eso está la lista viva. */

  /* Cómo saludarlo. Cortar siempre por la primera palabra daba saludos ridículos
     ("Hola Kiosco!", "Hola San!"), así que la regla es al revés: el nombre ENTERO,
     salvo que parezca claramente el de una persona — exactamente dos palabras y
     ninguna de comercio ("Juan Pérez" → "Juan"). Ante la duda, nombre entero:
     nunca queda mal. Las aclaraciones entre paréntesis se sacan. */
  const COMERCIO = ['kiosco', 'kiosko', 'maxikiosco', 'maxi', 'granja', 'carniceria', 'almacen',
    'fiambreria', 'rotiseria', 'polleria', 'verduleria', 'despensa', 'super', 'supermercado',
    'minimercado', 'mini', 'mercado', 'mercadito', 'autoservicio', 'distribuidora', 'deposito',
    'restaurante', 'resto', 'bar', 'parrilla', 'pizzeria', 'panaderia', 'comedor', 'buffet',
    'club', 'colegio', 'escuela', 'hotel', 'catering', 'santa', 'san', 'la', 'el', 'los', 'las',
    'don', 'dona', 'casa', 'lo', 'los'];

  function nombrePila(f) {
    const nom = String(f.nombre || '').replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim();
    if (!nom) return '';
    const partes = nom.split(' ');
    if (partes.length === 2 && COMERCIO.indexOf(norm(partes[0])) < 0) return partes[0];
    return nom;
  }
  const yo = () => {
    const u = GDO.Store && GDO.Store.current && GDO.Store.current();
    return (u && u.nombre) ? String(u.nombre).trim().split(/\s+/)[0] : '';
  };
  const firma = () => (yo() ? 'Soy ' + yo() + ' de Granja del Oeste' : 'Te escribo de Granja del Oeste');
  const listaProd = (arr) => (arr || []).slice(0, 3).map((x) => x.nombre).join(', ');
  const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];

  /* Dos reglas del negocio, las dos por la misma razón (que no se note armado
     por un programa):
     1) los mensajes NO enumeran lo que compró el cliente — el historial queda
        para el panel (el chip "oferta"), no para el texto;
     2) la presentación ("Soy Matias de Granja del Oeste") va UNA sola vez, en
        el mensaje que sigue a su primer pedido. Después ya sabe quién le
        escribe: volver a presentarse en cada mensaje suena a mailing. */
  /* DÍAS DE ENTREGA POR ZONA: se leen EN VIVO de la hoja CONFIGURACION (la misma
     que usa la lista minorista para ofrecer días de envío), así que si Matias
     cambia "Hurlingham: solo LUNES" en la hoja, el mensaje lo dice solo. Se
     guarda la última copia en el navegador para tenerla al instante la próxima
     vez; sin hoja ni copia, el mensaje no promete día. */
  const CONFIG_API = 'https://script.google.com/macros/s/AKfycbwH6JW35BRYcBk958OEr4sEvfVIfzgqzQeGwvz63xZYgukwxik8EsIego4d9O456bHURg/exec?lista=minorista';
  const DIA_IDX = { domingo: 0, lunes: 1, martes: 2, miercoles: 3, jueves: 4, viernes: 5, sabado: 6 };
  let zonasEntrega = null; // [{ lugares: ['hurlingham', 'morris', ...], dias: [1, 2, ...] }]

  function prepararZonas(zonas) {
    return (zonas || []).map((z) => {
      const lugares = [];
      String(z.nombre || '').split(',').forEach((l) => {
        const n = norm(l);
        if (!n) return;
        lugares.push(n);
        if (n.indexOf('barrio ') === 0) lugares.push(n.slice(7)); // "barrio altos de podesta" → "altos de podesta"
      });
      const dias = (z.dias || []).map((d) => DIA_IDX[norm(d)]).filter((d) => d != null);
      return { lugares: lugares, dias: dias };
    }).filter((z) => z.lugares.length && z.dias.length);
  }
  try {
    const guardadas = JSON.parse(localStorage.getItem('gdo_crm_zonas') || 'null');
    if (guardadas) zonasEntrega = prepararZonas(guardadas);
  } catch (e) { /* sin copia guardada */ }
  try {
    fetch(CONFIG_API).then((r) => r.json()).then((d) => {
      const zonas = d && d.config && d.config.zonas;
      if (!Array.isArray(zonas)) return;
      zonasEntrega = prepararZonas(zonas);
      try { localStorage.setItem('gdo_crm_zonas', JSON.stringify(zonas)); } catch (e) { /* lleno o bloqueado */ }
    }).catch(() => {});
  } catch (e) { /* sin fetch */ }

  // Qué días se le puede entregar a este cliente. Orden de confianza: la zona que
  // eligió él mismo en su último pedido con envío → su localidad → su dirección
  // (el lugar más largo primero, así "Villa Tesei" gana a "Hurlingham") → el día
  // en que suele recibir. Sin nada de eso, null.
  function diasEntregaDe(f) {
    const buscar = (texto) => {
      const t = ' ' + norm(texto) + ' ';
      if (!zonasEntrega || !t.trim()) return null;
      let mejor = null, largo = 0;
      zonasEntrega.forEach((z) => z.lugares.forEach((n) => {
        if (n.length > largo && t.indexOf(' ' + n + ' ') >= 0) { mejor = z; largo = n.length; }
      }));
      return mejor ? mejor.dias : null;
    };
    const conZona = (f.pedidos || []).filter((p) => p.zona && p.modalidad !== 'retiro');
    const ult = conZona.length ? conZona.reduce((a, b) => ((fechaDe(b) || 0) > (fechaDe(a) || 0) ? b : a)) : null;
    return (ult && buscar(ult.zona)) || buscar(f.localidad) || buscar(f.direccion) ||
      (f.diaHabitual != null ? [f.diaHabitual] : null);
  }
  // "a partir de mañana" / "a partir del jueves": el próximo día de entrega desde
  // mañana (hoy no: el pedido todavía no está hecho). '' si no se sabe.
  function proximaEntregaTxt(f) {
    const dias = diasEntregaDe(f);
    if (!dias || !dias.length) return '';
    const d = new Date();
    for (let i = 1; i <= 7; i++) {
      d.setDate(d.getDate() + 1);
      if (dias.indexOf(d.getDay()) >= 0) return i === 1 ? 'a partir de mañana' : 'a partir del ' + DIAS[d.getDay()];
    }
    return '';
  }
  function msgToca(f) {
    const cuando = proximaEntregaTxt(f);
    return 'Hola ' + nombrePila(f) + '! ¿Cómo andás? Quería saber si esta semana estarías necesitando algo de mercadería, ' +
      'la lista actualizada está en ' + LISTA_URL +
      ' — me hacés el pedido y ' + (cuando ? cuando + ' ' : '') + 'ya podemos estar entregándolo en tu zona.';
  }
  function msgDormido(f) {
    // Cliente que hace rato no compra. Tono de persona, no de sistema: saludo,
    // 'hace rato que no nos pedís' y la lista. El reparto se nombra solo si le
    // llevamos a su zona (al que retira en el local no se le habla de reparto).
    const reparto = diasEntregaDe(f) ? 'Seguimos repartiendo en tu zona. ' : '';
    return 'Hola ' + nombrePila(f) + '! ¿Cómo andás? Hace rato que no nos pedís y quería saber si estás necesitando algo. ' +
      reparto + 'Te dejo la lista actualizada: ' + LISTA_URL +
      ' Y si la última vez hubo algo que no te cerró, contame con confianza.';
  }
  // El único que se presenta: es el primer mensaje que recibe el cliente.
  function msgPrimera(f, seg) {
    const ret = !!(seg && seg.primera && seg.primera.modalidad === 'retiro');
    const cuando = (seg && seg.dias != null && seg.dias <= 3) ? 'Hace un par de días' : 'Hace unos días';
    return 'Hola ' + nombrePila(f) + '! ' + firma() + ' 🐔 ' + cuando + ' ' + (ret ? 'pasaste a retirar' : 'recibiste') +
      ' tu primer pedido con nosotros y te quería preguntar: ¿qué tal te fue? ' +
      (ret ? '¿Estuvo todo bien?' : '¿Llegó todo bien?') +
      ' Si hubo algo que no te gustó, contámelo con confianza, que nos sirve para mejorar. ¡Gracias por elegirnos!';
  }
  function msgSinSegunda(f) {
    // Si ya se le preguntó cómo le fue (a los 2 días), no se le vuelve a preguntar.
    const seg = seguimiento(f);
    if (seg && ['escrito', 'hablado', 'gusto', 'critica'].indexOf(seg.estado) >= 0) {
      return 'Hola ' + nombrePila(f) + '! ¿Cómo venís? Si querés repetir el pedido o probar otra cosa, la lista está en ' + LISTA_URL + ' y te lo preparamos.';
    }
    return 'Hola ' + nombrePila(f) + '! Te escribo para saber qué tal te fue con el pedido de la vez pasada. Si querés repetir o probar otra cosa, la lista está en ' + LISTA_URL +
      ' y te lo mandamos con el reparto.';
  }
  function msgDejo(f, prod) {
    return 'Hola ' + nombrePila(f) + '! Vi que en los últimos pedidos no llevaste ' + prod.nombre +
      '. ¿Te está sobrando o preferís cambiarlo por otra cosa? Si querés te lo sumo al próximo y me decís la cantidad.';
  }
  function msgBajo(f) {
    return 'Hola ' + nombrePila(f) + '! Quería saber cómo viene la venta y si hay algo que podamos mejorar de nuestro lado (cantidad, día de entrega, forma de pago). Cualquier cosa que necesites, la lista está en ' + LISTA_URL + '.';
  }
  function msgProbar(f, nom) {
    return 'Hola ' + nombrePila(f) + '! Te quería contar que además de lo que llevás siempre tenemos ' + nom +
      ', que se lleva mucho entre los clientes como vos. Si te interesa te paso el precio y te lo sumo al próximo pedido.';
  }
  function msgRecordatorio(f) {
    return 'Hola ' + nombrePila(f) + '! ' +
      ((f.recordatorio && f.recordatorio.motivo) || '¿Cómo venís? ¿Necesitás algo para esta semana?');
  }

  /* ═════════════════ acciones ═════════════════ */

  // Guarda cambios de la ficha. Si todavía no existía el documento, lo crea con
  // la clave de agrupación (para que la próxima vez se enganche solo).
  function guardar(f, cambios) {
    const base = {
      claves: f.claves || [],
      nombre: f.nombre || '', telefono: f.telefono || '', direccion: f.direccion || '',
      localidad: f.localidad || '', entrecalles: f.entrecalles || '',
      tipo: f.tipo || '', notas: f.notas || '',
      recordatorio: f.recordatorio || null, snooze: f.snooze || {},
      ultimoContactoTs: f.ultimoContactoTs || null, pausado: !!f.pausado,
      contactos: f.contactos || [], noUnir: f.noUnir || [],
    };
    return GDO.Store.upsertCrmCliente(Object.assign({ id: f.docId || null }, base, cambios || {}));
  }

  /* REGISTRAR UN CONTACTO. Queda asentado quién habló con el cliente, por dónde,
     en qué quedó y qué dijo. Es lo que permite que el dueño sepa qué hizo cada
     vendedor sin tener que preguntarle, y que el que atiende mañana sepa qué se
     habló ayer. Se guarda dentro de la ficha (`contactos`), del más nuevo al más
     viejo, para que leerla sea leer la historia del cliente.

     datos: { canal, resultado, nota, proximo (fecha ISO o ''), motivoProximo }  */
  function registrarContacto(f, datos, tipo) {
    datos = datos || {};
    const u = (GDO.Store.current && GDO.Store.current()) || null;
    const c = {
      ts: Date.now(),
      canal: datos.canal || 'otro',
      resultado: datos.resultado || 'enviado',
      nota: String(datos.nota || '').slice(0, 600),
      tema: datos.resultado === 'problema' ? (datos.tema || 'otro') : '',
      por: u ? u.id : null,
      porNombre: u ? u.nombre : '',
      motivo: datos.motivoAviso || (tipo && tipo !== 'manual' ? tipo : ''),
    };
    const contactos = [c].concat(f.contactos || []).slice(0, 200);

    // Silenciar: si quedó fecha para volver a hablarle, hasta esa fecha; si no,
    // hasta la próxima vuelta de compra (nunca menos de 5 días).
    const sn = Object.assign({}, f.snooze || {});
    let hasta = Date.now() + Math.max(5, Math.round((f.ritmo || 14) * 0.6)) * DIA;
    let recordatorio = (tipo === 'recordatorio') ? null : (f.recordatorio || null);
    if (datos.proximo) {
      const t = Date.parse(datos.proximo + 'T00:00:00');
      if (!isNaN(t)) {
        hasta = t;
        recordatorio = { fecha: datos.proximo, motivo: datos.motivoProximo || datos.nota || '' };
      }
    }
    sn.todo = hasta;

    return guardar(f, {
      contactos: contactos, ultimoContactoTs: c.ts, snooze: sn, recordatorio: recordatorio,
      // "Ya no nos compra" apaga los avisos de ese cliente: no tiene sentido que
      // la agenda lo siga proponiendo todas las semanas.
      pausado: datos.resultado === 'nocompra' ? true : !!f.pausado,
    });
  }

  // Atajo sin formulario (lo usa el botón de WhatsApp): registra que se le mandó
  // el mensaje. El detalle de qué contestó se puede agregar después desde la ficha.
  function marcarContactado(f, tipo, canal) {
    return registrarContacto(f, { canal: canal || 'otro', resultado: 'enviado' }, tipo);
  }

  /* "Son distintos": guarda que estas dos fichas YA se revisaron y no son el mismo
     cliente, para no volver a proponerlas. Guardamos las señales de la otra ficha
     (teléfono/dirección/nombre), no su id: el id cambia si aparece un pedido nuevo,
     las señales no. */
  function rechazarUnion(a, b) {
    const no = (a.noUnir || []).slice();
    (b.claves || []).forEach((k) => { if (no.indexOf(k) < 0) no.push(k); });
    return guardar(a, { noUnir: no });
  }
  const unionRechazada = (a, b) =>
    (a.noUnir || []).some((k) => (b.claves || []).indexOf(k) >= 0)
    || (b.noUnir || []).some((k) => (a.claves || []).indexOf(k) >= 0);

  /* Unir dos fichas A MANO: cuando la app no pudo darse cuenta sola (el cliente
     se mudó, cambió de teléfono, o cargó dos números distintos). Queda un solo
     documento con los datos de las dos, y a partir de ahí la unión es permanente:
     los teléfonos de ambas quedan en `claves`, así que agrupar() ya no las separa
     aunque los números no coincidan. */
  function unir(a, b) {
    const claves = {};
    (a.claves || []).forEach((k) => { claves[k] = 1; });
    (b.claves || []).forEach((k) => { claves[k] = 1; });
    // La ficha con más historia manda: es la que tiene los datos más confiables.
    const base = (a.nCompras >= b.nCompras) ? a : b;
    const otro = (base === a) ? b : a;
    const notas = [base.notas, otro.notas].filter(Boolean).join('\n');
    const doc = guardar(base, {
      claves: Object.keys(claves),
      tipo: base.tipo || otro.tipo || '',
      telefono: base.telefono || otro.telefono || '',
      direccion: base.direccion || otro.direccion || '',
      notas: notas,
      recordatorio: base.recordatorio || otro.recordatorio || null,
    });
    // El documento de la otra ficha ya no hace falta (sus claves quedaron acá).
    if (otro.docId && doc && otro.docId !== doc.id) GDO.Store.deleteCrmCliente(otro.docId);
    return doc;
  }

  // Posponer una sugerencia puntual N días (por defecto 7).
  function posponer(f, tipo, dias) {
    const sn = Object.assign({}, f.snooze || {});
    sn[tipo] = Date.now() + (dias || 7) * DIA;
    return guardar(f, { snooze: sn });
  }

  GDO.CRM = {
    fichas, sugerencias, agenda, agendaPartida, guardar, unir, marcarContactado,
    registrarContacto, rechazarUnion, posponer, dormido, sinFecha, posiblesDuplicados,
    seguimiento, sugPrimera, primerasCompras, diasCal, nombrePila, setOrden, orden,
    norm, telKey, dirKey, nomKey, senales, prodKey, fechaDe, montoDe, listaProd,
    TIPOS, DIAS, LISTA_URL, CANALES, RESULTADOS, TEMAS, PRIMERA_DESDE, NUEVO_DIAS,
  };
})();
