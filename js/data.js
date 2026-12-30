/* ====== GDO Reparto — almacén de datos (prototipo) ======
   Persistencia local con localStorage. En la versión final esto se reemplaza
   por Firebase (Auth + Firestore en tiempo real). La API pública (Store.*) se
   mantiene igual para que el cambio sea transparente. */
window.GDO = window.GDO || {};

(function () {
  const KEY = 'gdo_reparto_db_v5';
  // La SESIÓN va en sessionStorage (por pestaña): se borra al cerrar la app → hay que
  // loguearse de nuevo, y nunca queda sesión/caché vieja de otro usuario (p. ej. el chofer).
  const SKEY = 'gdo_reparto_session';
  const INBOX = 'gdo_reparto_inbox'; // cola de pedidos entrantes desde la tienda online
  // ID imposible de adivinar: 128 bits de azar CRIPTOGRÁFICO. Es importante
  // porque /pedidos tiene lectura por-id pública (link de seguimiento del
  // cliente), así que el id ES la "contraseña" del documento. (/rutas ya NO es
  // pública: el cliente lee /seguimiento, ver publicarSeguimiento.) Math.random
  // (lo que había antes) era corto y predecible: se podía adivinar/enumerar y
  // robar datos del cliente. Caemos a Math.random combinado solo en navegadores
  // muy viejos sin crypto. Mismo criterio que ya usa la tienda.
  const uid = (p) => {
    try {
      const a = new Uint8Array(16);
      (self.crypto || window.crypto).getRandomValues(a);
      let s = '';
      for (let i = 0; i < a.length; i++) s += a[i].toString(16).padStart(2, '0');
      return p + '_' + s;
    } catch (e) {
      return p + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 12) + Math.random().toString(36).slice(2, 12);
    }
  };

  // ----- puente con Firestore (datos compartidos entre dispositivos) -----
  // Si Firebase está activo escribimos cada cambio a Firestore; los listeners
  // (onSnapshot) traen de vuelta los cambios de otros dispositivos y mantienen
  // la cache en memoria. Si no, todo queda en localStorage (modo local).
  const FS_COLLS = ['users', 'vehiculos', 'pedidos', 'rutas', 'notificaciones', 'crm_clientes', 'descuentos'];
  const fsOn = () => GDO.FB && GDO.FB.enabled && GDO.FB.db;
  const fsClean = (o) => JSON.parse(JSON.stringify(o)); // saca undefined/funciones
  // JSON con las claves ordenadas: para comparar dos versiones de un documento
  // sin que el orden de los campos (que Firestore no garantiza) cuente como cambio.
  function estable(v) {
    if (Array.isArray(v)) return '[' + v.map(estable).join(',') + ']';
    if (v && typeof v === 'object') return '{' + Object.keys(v).sort().filter((k) => v[k] !== undefined).map((k) => JSON.stringify(k) + ':' + estable(v[k])).join(',') + '}';
    return JSON.stringify(v === undefined ? null : v);
  }
  /* Mezcla lo que hay en pantalla con lo recién leído del servidor (los pedidos de `hoy` en adelante).
     Devuelve la lista corregida, o null si ya estaba igual. */
  function juntarPedidos(locales, frescos, hoy) {
    const srv = {}; frescos.forEach((p) => { srv[p.id] = p; });
    let cambio = false;
    const out = [];
    (locales || []).forEach((p) => {
      const f = srv[p.id];
      if (f) { delete srv[p.id]; if (estable(f) !== estable(p)) { cambio = true; out.push(f); } else out.push(p); }
      else if ((p.fechaEntrega || '') >= hoy) cambio = true;   // lo borraron: afuera
      else out.push(p);
    });
    Object.keys(srv).forEach((id) => { cambio = true; out.push(srv[id]); });
    return cambio ? out : null;
  }
  /* ¿LO QUE SE VE ESTÁ AL DÍA? (auditoría dic-2026). Una pestaña abierta muchas horas podía perder el
     permiso para leer la base y seguir mostrando los pedidos de antes, sin decir nada. Ahora:
     · si se corta la escucha de pedidos, rutas o usuarios, o dos revisiones seguidas no llegan al
       servidor, aparece un cartel fijo con la hora del último dato bueno y el botón Recargar;
     · si la base rechaza un cambio, se avisa en el momento (antes parecía guardado). */
  const sinc = { okTs: Date.now(), roto: false, fallas: 0 };
  /* EL CHOFER SIGUE SIN SEÑAL (29-dic-2026). Lo que marca queda guardado en el celular (la cola de
     Firestore, que sobrevive a cerrar la app) y se manda solo cuando vuelve la señal. Acá se lleva la
     cuenta de qué pedidos faltan mandar, para decírselo y para no dejarlo cerrar sesión con eso adentro. */
  const PKEY = 'gdo_por_mandar';
  const esChofer = () => !!(db && db.session && db.session.rolActivo === 'repartidor');
  const porMandar = new Map();   // pedidoId -> { n: escrituras en camino, ts }
  const guardarPorMandar = () => { try { if (porMandar.size) localStorage.setItem(PKEY, JSON.stringify([...porMandar.keys()])); else localStorage.removeItem(PKEY); } catch (e) {} };
  function anotarEnvio(id, promesa) {
    if (!promesa || !promesa.then) return;
    const x = porMandar.get(id) || { n: 0, ts: Date.now() };
    x.n++; porMandar.set(id, x); guardarPorMandar();
    const fin = () => { x.n--; if (x.n <= 0 && porMandar.get(id) === x) porMandar.delete(id); guardarPorMandar(); pintarSenal(); };
    promesa.then(fin, fin);
    pintarSenal();
  }
  // Lo que quedó de antes de cerrar o recargar: se borra de la cuenta cuando Firestore confirma que mandó todo.
  function retomarEnvios() {
    let ids = []; try { ids = JSON.parse(localStorage.getItem(PKEY) || '[]'); } catch (e) {}
    if (!Array.isArray(ids) || !ids.length || !GDO.FB.db.waitForPendingWrites) return;
    const viejos = ids.map((id) => { const x = porMandar.get(id) || { n: 0, ts: Date.now() - 7000 }; x.n++; porMandar.set(id, x); return [id, x]; });
    pintarSenal();
    GDO.FB.db.waitForPendingWrites().then(() => {
      viejos.forEach(([id, x]) => { x.n--; if (x.n <= 0 && porMandar.get(id) === x) porMandar.delete(id); });
      guardarPorMandar(); pintarSenal();
    }).catch(() => {});
  }
  function sinSenal() {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return true;
    return sinc.fallas >= 2 || [...porMandar.values()].some((x) => Date.now() - x.ts > 12000);
  }
  function pintarSenal() {
    if (!GDO.UI || !GDO.UI.avisoSenal) return;
    GDO.UI.avisoSenal(!_saliendo && esChofer() ? { sin: sinSenal(), faltan: porMandar.size } : null);
  }
  /* De a una por vez: sin señal, la posición (cada 15 s) no se amontona en la cola; queda solo la última. */
  const _deAUna = {};
  function deAUna(clave, mandar) {
    const x = _deAUna[clave] || (_deAUna[clave] = { ocupado: false, sigue: null });
    if (x.ocupado) { x.sigue = mandar; return; }
    let p = null;
    try { p = mandar(); } catch (e) {}
    if (!p || !p.then) return;
    x.ocupado = true;
    const fin = () => { x.ocupado = false; const s = x.sigue; x.sigue = null; if (s) deAUna(clave, s); };
    p.then(fin, fin);
  }
  function pintarSinc() {
    pintarSenal();
    if (esChofer() && !sinc.roto) { if (GDO.UI && GDO.UI.avisoSinc) GDO.UI.avisoSinc(0); return; }   // el chofer tiene su propio cartel
    const mal = !_saliendo && (sinc.roto || sinc.fallas >= 2);
    if (GDO.UI && GDO.UI.avisoSinc) GDO.UI.avisoSinc(mal ? sinc.okTs : 0);
  }
  function sincOk() { sinc.okTs = Date.now(); sinc.fallas = 0; pintarSinc(); }
  function sincFalla(definitiva) { if (definitiva) sinc.roto = true; else sinc.fallas++; pintarSinc(); }
  let _avisoGuardar = 0;
  function cuidar(promesa, coll) {
    if (!promesa || !promesa.catch) return;
    promesa.catch((e) => {
      console.warn('[GDO] no se guardó en ' + coll, e && e.code);
      if (coll === 'notificaciones' || _saliendo || Date.now() - _avisoGuardar < 4000) return;
      _avisoGuardar = Date.now();
      if (GDO.UI && GDO.UI.toast) GDO.UI.toast('⚠️ Ese cambio NO se guardó. Recargá la pantalla y probá de nuevo.', 'err');
    });
  }
  function fsSet(coll, obj) {
    if (!fsOn() || !obj || !obj.id) return;
    try { cuidar(GDO.FB.db.collection(coll).doc(obj.id).set(fsClean(obj)), coll); } catch (e) {}
    if (coll === 'rutas') publicarSeguimiento(obj);
  }
  // Escribe SOLO los campos que cambiaron (merge). Así un pedido abierto en otro aparato con una copia
  // vieja no pisa lo que sumó el bot mientras tanto (caso real 2-dic-2026: el bot le sumó 4 kg de
  // milanesas a las 00:00 y al ubicar el pedido a mano el panel guardó los productos de antes).
  function fsMerge(coll, id, cambios) {
    if (!fsOn() || !id || !cambios || !Object.keys(cambios).length) return;
    try {
      const pr = GDO.FB.db.collection(coll).doc(id).set(fsClean(Object.assign({ id: id }, cambios)), { merge: true });
      cuidar(pr, coll);
      if (coll === 'pedidos' && esChofer()) anotarEnvio(id, pr);
    } catch (e) {}
  }
  function fsDel(coll, id) {
    if (!fsOn() || !id) return;
    try { cuidar(GDO.FB.db.collection(coll).doc(id).delete(), coll); } catch (e) {}
    if (coll === 'rutas') { try { GDO.FB.db.collection('seguimiento').doc(id).delete().catch(() => {}); } catch (e) {} }
  }

  /* ----- COPIA PÚBLICA DE LA RUTA PARA EL SEGUIMIENTO DEL CLIENTE -----
     El link "seguí tu pedido" lo abre cualquiera que lo tenga. Antes leía la
     ruta entera (/rutas): con eso se veían los ids de los pedidos de TODAS las
     paradas, y con cada id, nombre, teléfono y dirección de otros clientes.
     Ahora /rutas es solo del personal y el cliente lee /seguimiento/{rutaId},
     que tiene SOLO lo necesario para el mapa y el horario estimado:
       · posición del chofer, depósito y demoras;
       · las paradas EN ORDEN, cada una con una "ficha" = primeros 16 caracteres
         del SHA-256 del id del pedido (no se puede volver al id), su estado y
         coordenadas redondeadas a ~100 m.
     Sin nombres, teléfonos, direcciones ni ids. Se reescribe sola cada vez que
     se guarda la ruta o el chofer manda su GPS. */
  const _fichas = new Map();
  function fichaDe(id) {
    if (_fichas.has(id)) return Promise.resolve(_fichas.get(id));
    const sub = (self.crypto || window.crypto || {}).subtle;
    if (!sub || !window.TextEncoder) return Promise.resolve(null);
    return sub.digest('SHA-256', new TextEncoder().encode(String(id))).then((buf) => {
      const a = new Uint8Array(buf);
      let h = '';
      for (let i = 0; i < 8; i++) h += a[i].toString(16).padStart(2, '0');
      _fichas.set(id, h);
      return h;
    }).catch(() => null);
  }
  const redondo = (n) => (n == null || !isFinite(n) ? null : Math.round(Number(n) * 1000) / 1000);
  function publicarSeguimiento(r) {
    if (!fsOn() || !r || !r.id) return;
    const ids = ((r.orden && r.orden.length ? r.orden : r.pedidoIds) || []).slice(0, 200);
    const prog = r.progreso || {}, dem = r.demoraPorId || {}, coords = r.coords || {};
    Promise.all(ids.map(fichaDe)).then((fichas) => {
      if (fichas.some((t) => !t)) return;              // navegador sin crypto: no publicamos nada
      const paradas = ids.map((pid, i) => {
        const p = (db && db.pedidos || []).find((x) => x.id === pid);
        const c = coords[pid] || (p && p.lat != null ? { lat: p.lat, lng: p.lng } : null);
        return { t: fichas[i], est: String(prog[pid] || ''), dem: typeof dem[pid] === 'number' ? dem[pid] : null,
          eta: r.estado !== 'finalizada' && r.choferPos && r.choferPos.eta && r.choferPos.eta[pid] || null,   // la misma hora que ve el chofer
          lat: c ? redondo(c.lat) : null, lng: c ? redondo(c.lng) : null };
      });
      const o = r.origen && r.origen.lat != null ? { lat: Number(r.origen.lat), lng: Number(r.origen.lng) } : null;
      // Terminado el reparto, la posición del chofer deja de ser pública.
      const cp = r.estado !== 'finalizada' && r.choferPos && r.choferPos.lat != null
        ? { lat: Number(r.choferPos.lat), lng: Number(r.choferPos.lng), ts: Number(r.choferPos.ts) || Date.now() } : null;
      const doc = { estado: String(r.estado || ''), origen: o, choferPos: cp,
        demoraDefaultMin: typeof r.demoraDefaultMin === 'number' ? r.demoraDefaultMin : 0,
        paradas, actualizado: Date.now() };
      // Con las reglas viejas (antes de publicar las nuevas) esto se rechaza: no pasa nada.
      const mandar = () => { const q = GDO.FB.db.collection('seguimiento').doc(r.id).set(doc); q.catch(() => {}); return q; };
      // Terminada la ruta se manda ya mismo: la posición del chofer tiene que dejar de verse.
      // Y lo que esperaba turno se descarta, para que no salga después y la vuelva a mostrar.
      if (r.estado === 'finalizada') { const e = _deAUna['seg:' + r.id]; if (e) e.sigue = null; mandar(); } else deAUna('seg:' + r.id, mandar);
    }).catch(() => {});
  }

  // Emails que entran como ADMINISTRADORES al auto-crear su perfil la primera
  // vez (acceso total). El resto de las cuentas válidas entra como repartidor y
  // el admin puede cambiarles el rol desde el panel de usuarios.
  const ADMIN_EMAILS = ['mlemos@granjadeloeste.com'];

  // Promesa que resuelve cuando llegó el primer snapshot de 'users': recién ahí
  // los perfiles están disponibles para resolver el login por email.
  let _usersResolve;
  const usersReady = new Promise((r) => { _usersResolve = r; });

  // Limpieza única: borra de Firestore cualquier campo `pass` viejo (texto
  // plano) que hubiera quedado de versiones anteriores. Las credenciales reales
  // viven en Firebase Auth; en la base no debe quedar ninguna contraseña.
  let _passStripped = false;
  function stripPlainPasswords(users) {
    if (_passStripped) return;
    _passStripped = true;
    users.forEach((u) => {
      if (u && u.pass !== undefined) {
        const clean = Object.assign({}, u); delete clean.pass;
        fsSet('users', clean);
      }
    });
  }

  // Depósito fijo (editable por ruta): Acuña 1334, Villa Tesei.
  // Coordenadas sobre la calle Acuña en Villa Tesei (partido de Hurlingham).
  const DEPOT = { nombre: 'Depósito GDO — Acuña 1334, Villa Tesei', lat: -34.629221, lng: -58.629581 };

  function seed() {
    // Sin contraseñas en la base: las credenciales viven en Firebase Auth.
    const admin = { id: 'u_admin', nombre: 'Administración GDO', email: 'admin@gdo.com', roles: ['admin', 'vendedor'], activo: true };
    const vende = { id: 'u_vende', nombre: 'Lucía Vendedora', email: 'ventas@gdo.com', roles: ['vendedor'], activo: true };
    const chof1 = { id: 'u_chof1', nombre: 'Carlos Chofer', email: 'carlos@gdo.com', roles: ['repartidor'], activo: true };
    const chof2 = { id: 'u_chof2', nombre: 'Diego Reparto', email: 'diego@gdo.com', roles: ['vendedor', 'repartidor'], activo: true };

    const veh = [
      { id: 'v1', nombre: 'Camioneta Blanca', patente: 'AB123CD', tipo: 'Utilitario refrigerado' },
      { id: 'v2', nombre: 'Furgón Naranja', patente: 'AE456FG', tipo: 'Furgón' },
    ];

    const hoy = new Date().toISOString().slice(0, 10);
    const cliente = (cliente, direccion, entrecalles, lat, lng, items, espec, prioridad, creadoPor) => ({
      id: uid('p'), cliente, direccion, entrecalles, lat, lng, items, fechaEntrega: '',
      especificaciones: espec, prioridad: prioridad || 'normal',
      estado: 'pendiente', creadoPor, rutaId: null, ventana: '', telefono: '',
      historia: [],
    });

    // Pedidos de EJEMPLO (comercios inventados) para usar la app sin Firebase. Coordenadas tomadas
    // de OpenStreetMap, no del centro de la calle: así la
    // navegación cae sobre la puerta del local y no en una cuadra equivocada.
    const pedidos = [
      cliente('Granja de ejemplo', 'Av. Pres. Juan D. Perón, Villa Udaondo, Ituzaingó', '',
        -34.631949, -58.660134, [{ producto: 'Pollo entero', cantidad: 40 }, { producto: 'Pata muslo (cajón)', cantidad: 6 }, { producto: 'Alas (cajón)', cantidad: 4 }],
        'Pollería/carnicería. Recibe el encargado, dejar en cámara del fondo.', 'alta', vende.id),
      cliente('Hamburguesería de ejemplo', 'Av. Julio A. Roca, Hurlingham', '',
        -34.591977, -58.624285, [{ producto: 'Suprema (cajón)', cantidad: 8 }, { producto: 'Pollo entero', cantidad: 15 }],
        'Hamburguesería. Entregar antes de las 11hs (abren al mediodía).', 'normal', vende.id),
      cliente('Panadería de ejemplo 1', 'Gral. Alfredo Rodríguez, Hurlingham', '',
        -34.603476, -58.628488, [{ producto: 'Huevos (maple x12)', cantidad: 25 }],
        'Recibe en el mostrador.', 'normal', admin.id),
      cliente('Supermercado de ejemplo 1', 'Sebastián Gaboto, Hurlingham', '',
        -34.601089, -58.625911, [{ producto: 'Pollo entero', cantidad: 30 }, { producto: 'Huevos (maple x12)', cantidad: 20 }, { producto: 'Suprema (cajón)', cantidad: 5 }],
        'Descarga por portón lateral. Firmar remito.', 'alta', vende.id),
      cliente('Café de ejemplo', 'Av. Arturo Jauretche, Hurlingham', '',
        -34.588386, -58.631443, [{ producto: 'Huevos (maple x12)', cantidad: 10 }],
        '', 'baja', vende.id),
      cliente('Supermercado de ejemplo 2', 'Germán Argerich, Hurlingham', '',
        -34.587717, -58.642523, [{ producto: 'Pollo entero', cantidad: 25 }, { producto: 'Pata muslo (cajón)', cantidad: 4 }, { producto: 'Huevos (maple x12)', cantidad: 15 }],
        'Cliente preferencial.', 'alta', admin.id),
      cliente('Parrilla de ejemplo', 'Av. Arturo Jauretche, Hurlingham', '',
        -34.588251, -58.631171, [{ producto: 'Pollo entero', cantidad: 20 }, { producto: 'Alas (cajón)', cantidad: 5 }],
        'Calle angosta, demora habitual en la descarga.', 'normal', admin.id),
      cliente('Panadería de ejemplo 2', 'Gral. F. Miranda, Hurlingham', '',
        -34.598892, -58.631191, [{ producto: 'Huevos (maple x12)', cantidad: 12 }],
        '', 'baja', vende.id),
      cliente('Supermercado de ejemplo 3', 'Gral. Miguel de Azcuénaga, Morón', '',
        -34.642770, -58.622124, [{ producto: 'Pollo entero', cantidad: 25 }, { producto: 'Suprema (cajón)', cantidad: 6 }, { producto: 'Huevos (maple x12)', cantidad: 18 }],
        'Entregar en cocina, fondo del pasillo.', 'normal', admin.id),
      cliente('Confitería de ejemplo', 'Av. Santa Rosa, Ituzaingó', '',
        -34.642682, -58.656712, [{ producto: 'Huevos (maple x12)', cantidad: 8 }],
        '', 'baja', vende.id),
      cliente('Pizzería de ejemplo', 'Eduardo Muñiz, Ituzaingó', '',
        -34.642503, -58.657394, [{ producto: 'Suprema (cajón)', cantidad: 5 }, { producto: 'Pollo entero', cantidad: 15 }],
        'Cobrar en efectivo.', 'normal', vende.id),
    ];

    // Dos rutas de ejemplo ya armadas y asignadas a los choferes, para que la
    // app se vea “en uso” al abrirla. Carlos toma la zona Hurlingham centro;
    // Diego la zona Villa Tesei. Dejamos algún pedido sin asignar (pendiente)
    // para poder mostrar el armado de una ruta nueva.
    const ruta = (nombre, repartidorId, vehiculoId, idxs, creadaPor) => {
      const ids = idxs.map((i) => pedidos[i].id);
      ids.forEach((id) => { const p = pedidos.find((x) => x.id === id); p.estado = 'asignado'; p.fechaEntrega = hoy; });
      const r = {
        id: uid('r'), nombre, fecha: hoy, repartidorId, vehiculoId,
        origen: { ...DEPOT }, destino: { ...DEPOT }, sameAsOrigin: true,
        pedidoIds: ids, orden: ids.slice(), estado: 'asignada',
        demoraDefaultMin: 10, salidaMin: 8 * 60, demoraPorId: {}, progreso: {},
        creadaPor,
      };
      ids.forEach((id) => { const p = pedidos.find((x) => x.id === id); p.rutaId = r.id; });
      return r;
    };

    const rutas = [
      ruta('Reparto Hurlingham centro', chof1.id, veh[0].id, [1, 3, 6, 4, 7, 2], admin.id),
      ruta('Reparto zona sur (Ituzaingó / Morón)', chof2.id, veh[1].id, [0, 8, 10, 9], admin.id),
    ];

    return {
      users: [admin, vende, chof1, chof2],
      vehiculos: veh,
      pedidos,
      rutas,
      notificaciones: [],
      crm_clientes: [],
      depot: DEPOT,
      session: null,
    };
  }

  function load() {
    let d = null;
    try {
      const raw = localStorage.getItem(KEY);
      // El depósito es fijo: lo re-sincronizamos con la constante para que las
      // correcciones de coordenadas lleguen a bases ya guardadas en localStorage.
      if (raw) { d = JSON.parse(raw); d.depot = DEPOT; }
    } catch (e) {}
    if (!d) d = seed();
    // Bases guardadas ANTES del CRM no tienen esta colección: la creamos vacía para
    // que Store.crmClientes() no explote hasta que llegue el primer snapshot.
    if (!Array.isArray(d.crm_clientes)) d.crm_clientes = [];
    if (!Array.isArray(d.descuentos)) d.descuentos = [];
    // La sesión NO sale del cache de datos: vive en sessionStorage (por pestaña). Al
    // cerrar la app se borra → al reabrir, la app pide login (no queda sesión vieja).
    d.session = null;
    try { const s = sessionStorage.getItem(SKEY); if (s) d.session = JSON.parse(s); } catch (e) {}
    persist(d);
    return d;
  }
  /* Timbre / Dto: la tienda lo manda pegado a la dirección ("García Silva 434 - Timbre 6").
     Acá se separa: `direccion` queda limpia (es la que se busca en el mapa y la que navega
     el chofer) y el timbre va en su propio campo, que se muestra en un renglón aparte. */
  const RE_TIMBRE = /\s+-\s+((?:timbre|tbre|dto|dpto|depto|departamento|piso|casa|ph|fondo|local|lote|uf)(?![a-z]).*)$/i;
  function partirTimbre(dir) {
    const s = String(dir || ''), m = s.match(RE_TIMBRE);
    if (!m) return { direccion: s.trim(), timbre: '' };
    return { direccion: s.slice(0, m.index).trim(), timbre: m[1].replace(/^timbre\s*\/\s*dto\s+/i, '').trim() };
  }
  function separarTimbre(p) {
    if (!p || p.timbre) return p;
    const t = partirTimbre(p.direccion);
    if (t.timbre) { p.direccion = t.direccion; p.timbre = t.timbre; }
    return p;
  }
  // Texto para mostrar: "Timbre/Dto 2A", o tal cual si ya dice qué es ("Depto B", "Fondo").
  function timbreTxt(p) {
    const t = String((p && p.timbre) || '').trim();
    if (!t) return '';
    return /^(timbre|tbre|dto|dpto|depto|departamento|piso|casa|ph|fondo|local|lote|uf)(?![a-z])/i.test(t) ? t : 'Timbre/Dto ' + t;
  }
  GDO.partirTimbre = partirTimbre; GDO.timbreTxt = timbreTxt;
  let _saliendo = false;   // cerrando sesión: no volver a guardar datos en el celular
  function persist(d) {
    if (_saliendo) { try { sessionStorage.removeItem(SKEY); } catch (e) {} return; }
    // Los DATOS van a localStorage SIN la sesión; la SESIÓN va aparte, a sessionStorage.
    try { localStorage.setItem(KEY, JSON.stringify(Object.assign({}, d, { session: null }))); } catch (e) {}
    try { sessionStorage.setItem(SKEY, JSON.stringify((d && d.session) || null)); } catch (e) {}
  }

  // Vuelca los pedidos cargados por la tienda online (cola INBOX) hacia la
  // base de la app. Devuelve true si entró algún pedido nuevo. En producción
  // esto lo hace un listener de Firestore sobre la colección de pedidos.
  // Texto del aviso de pedido nuevo de la tienda. Un pedido de RETIRO no lleva
  // chofer: lo que hay que hacer es prepararlo para el día que el cliente pasa.
  function msgPedidoTienda(p) {
    const quien = (p && p.cliente) || 'cliente';
    if (p && p.modalidad === 'retiro') {
      const f = p.fechaEntrega || '';
      const dia = f && GDO.UI ? (GDO.UI.diaSemanaDe(f) + ' ' + GDO.UI.fmtFecha(f)) : (p.diaEntrega || '');
      const hora = p.ventana ? ' de ' + p.ventana : '';
      return '🏪 Nuevo pedido para RETIRO en sucursal: ' + quien + (dia ? ' — pasa el ' + dia + hora : '');
    }
    return '🛒 Nuevo pedido de la tienda online: ' + quien + ' — falta asignar chofer';
  }

  function drainInbox(d) {
    let inbox = [];
    try { inbox = JSON.parse(localStorage.getItem(INBOX) || '[]'); } catch (e) { inbox = []; }
    if (!Array.isArray(inbox) || !inbox.length) return false;
    let changed = false;
    inbox.forEach((o) => {
      if (!o || !o.id || d.pedidos.some((p) => p.id === o.id)) return;
      const nuevo = {
        id: o.id, cliente: o.cliente || 'Cliente', direccion: partirTimbre(o.direccion).direccion, timbre: partirTimbre(o.direccion).timbre,
        localidad: o.localidad || '', entrecalles: o.entrecalles || '', lat: o.lat == null ? null : o.lat,
        lng: o.lng == null ? null : o.lng, items: Array.isArray(o.items) ? o.items : [],
        fechaEntrega: o.fechaEntrega || '', diaEntrega: o.diaEntrega || '',
        especificaciones: o.especificaciones || '', prioridad: o.prioridad || 'normal',
        formaPago: o.formaPago || '',
        // Retiro en sucursal vs envío a domicilio. Sin dato = envío (así eran
        // todos los pedidos hasta ahora). Ver GDO.UI.esRetiro.
        modalidad: o.modalidad === 'retiro' ? 'retiro' : 'envio',
        zona: o.zona || '', envio: o.envio || 0, totalEstimado: o.totalEstimado || 0,
        clienteUid: o.clienteUid || null, puntos: o.puntos || 0,
        estado: 'pendiente', creadoPor: o.creadoPor || null, rutaId: null,
        ventana: o.ventana || '', telefono: o.telefono || '', origen: 'tienda', historia: [],
        creado: o.creado || Date.now(),
      };
      d.pedidos.push(nuevo);
      fsSet('pedidos', nuevo);
      changed = true;
      d.users.filter((u) => u.roles.includes('admin')).forEach((a) => {
        const n = { id: uid('n'), paraUserId: a.id, leida: false, ts: Date.now(),
          mensaje: msgPedidoTienda(nuevo) };
        d.notificaciones.push(n); fsSet('notificaciones', n);
      });
    });
    try { localStorage.setItem(INBOX, '[]'); } catch (e) {}
    return changed;
  }

  // Re-render en vivo cuando llegan cambios de otro dispositivo. Se posterga un
  // instante (para agrupar ráfagas) y no interrumpe si hay un modal abierto.
  let _rt = null;
  function scheduleRender() {
    clearTimeout(_rt);
    _rt = setTimeout(() => { if (GDO._dataChanged) GDO._dataChanged(); }, 180);
  }

  // Siembra inicial idempotente: si la base de Firestore está vacía, una sola
  // vez (transacción con candado en meta/init) carga los datos de ejemplo.
  function seedFirestore() {
    const fdb = GDO.FB.db;
    const initRef = fdb.collection('meta').doc('init');
    return fdb.runTransaction((tx) => tx.get(initRef).then((doc) => {
      if (doc.exists) return false;
      const s = seed();
      tx.set(initRef, { seededAt: Date.now() });
      FS_COLLS.forEach((c) => (s[c] || []).forEach((o) => tx.set(fdb.collection(c).doc(o.id), fsClean(o))));
      return true;
    })).catch((e) => { console.warn('[GDO] seed Firestore', e && e.code); });
  }

  // Aviso de pedido nuevo llegado por Firestore (cliente desde otro dispositivo).
  // ID de notificación determinístico (n_t_<pedido>_<admin>) para que, aunque
  // varios dispositivos lo detecten a la vez, quede UNA sola notificación por
  // admin (el set() colapsa al mismo doc). El chequeo en memoria evita resucitar
  // una ya leída.
  function notifPedidoTienda(p) {
    db.users.filter((u) => u.roles.includes('admin')).forEach((a) => {
      const id = 'n_t_' + p.id + '_' + a.id;
      if (db.notificaciones.some((x) => x.id === id)) return;
      const n = { id, paraUserId: a.id, leida: false, ts: Date.now(), tipo: 'cambio', pedidoId: p.id,
        mensaje: msgPedidoTienda(p) };
      db.notificaciones.push(n); fsSet('notificaciones', n);
    });
  }

  // Escucha las colecciones: cada snapshot reemplaza la cache en memoria, la
  // guarda en localStorage (cache offline) y dispara el re-render.
  function startSync() {
    // Arranque LIMPIO: borramos los datos cacheados del usuario anterior para que,
    // hasta que llegue el primer snapshot de Firestore, nadie vea pedidos/rutas que
    // no le tocan (clave para el chofer). El primer snapshot los repuebla al instante.
    db.pedidos = []; db.rutas = []; db.notificaciones = [];
    persist(db); scheduleRender();
    const numONull = (v) => (v == null || v === '' || !isFinite(Number(v))) ? null : Number(v);
    // Las coordenadas de un pedido web las escribe el cliente: acá entran como número o no entran.
    const limpiarPed = (p) => { p.lat = numONull(p.lat); p.lng = numONull(p.lng); separarTimbre(p); return p; };
    let pedidosVistos = null; // null = primer snapshot (no avisar de lo ya existente)
    const avisarNuevos = (arr) => arr.forEach((p) => {
      if (pedidosVistos.has(p.id)) return;
      pedidosVistos.add(p.id);
      if (p.origen === 'tienda' && p.estado === 'pendiente') notifPedidoTienda(p);
    });
    /* PONERSE AL DÍA (24-dic-2026): con la pantalla abierta muchas horas, Firestore a veces deja de avisar
       los cambios sin dar error, y un pedido ya guardado no aparecía hasta recargar (caso real: cargado
       00:14, a la 1:20 no estaba en la pantalla). Cada 3 minutos, y al volver a la pestaña, se preguntan
       los pedidos de hoy en adelante y se corrige lo que falte. Son pocos: no pesa. */
    let alDiaTs = 0;
    const inicio = Date.now();
    // La revisión no llegó al servidor: se prueba otra vez enseguida, y a la segunda se avisa.
    const noLlego = (e) => {
      const negado = e && (e.code === 'permission-denied' || e.code === 'unauthenticated');
      sincFalla(false);
      if (negado) console.warn('[GDO] la base rechazó la lectura', e.code);
      if (sinc.fallas < 2) setTimeout(() => { alDiaTs = 0; ponerseAlDia(); }, 15000);
    };
    const ponerseAlDia = async () => {
      if (_saliendo || document.hidden || Date.now() - alDiaTs < 60000) return;
      if (pedidosVistos === null) { if (Date.now() - inicio > 45000) { alDiaTs = Date.now(); noLlego(); } return; }
      alDiaTs = Date.now();
      try {
        const d = new Date();
        const hoy = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
        const snap = await Promise.race([GDO.FB.db.collection('pedidos').where('fechaEntrega', '>=', hoy).get(),
          new Promise((_, no) => setTimeout(() => no(new Error('tardó demasiado')), 25000))]);
        if (snap.metadata.fromCache) { noLlego(); return; }   // sin internet: no se toca nada
        sincOk();
        const frescos = snap.docs.map((x) => limpiarPed(Object.assign({}, x.data(), { id: x.id })));
        const nuevos = juntarPedidos(db.pedidos, frescos, hoy);
        if (!nuevos) return;
        db.pedidos = nuevos;
        avisarNuevos(frescos);
        persist(db); scheduleRender();
      } catch (e) { console.warn('[GDO] ponerse al día', e && e.code); noLlego(e); }
    };
    setInterval(ponerseAlDia, 3 * 60000);
    document.addEventListener('visibilitychange', ponerseAlDia);
    retomarEnvios();
    ['online', 'offline'].forEach((ev) => window.addEventListener(ev, () => { if (ev === 'online') { alDiaTs = 0; ponerseAlDia(); } pintarSenal(); }));
    pintarSenal(); setInterval(pintarSenal, 5000);
    // Las escuchas arrancan ya, sin esperar a la red: sin señal muestran lo guardado en el celular.
    seedFirestore();
    {
      FS_COLLS.forEach((c) => {
        GDO.FB.db.collection(c).onSnapshot((snap) => {
          const arr = snap.docs.map((d) => Object.assign({}, d.data(), { id: d.id }));
          if (c === 'pedidos') arr.forEach(limpiarPed);
          /* El GPS del chofer escribe su posición en la ruta cada 15 s. Si ESO es
             lo único que cambió, no se redibuja la pantalla (la hacía saltar en
             los celulares): se actualiza la posición sobre los mismos objetos, que
             son los que usa la vista del chofer para el ETA. */
          if (c === 'rutas' && Array.isArray(db.rutas) && db.rutas.length === arr.length) {
            const prev = {};
            db.rutas.forEach((r) => { prev[r.id] = r; });
            const sinPos = (r) => { if (!r) return ''; const o = Object.assign({}, r); delete o.choferPos; return estable(o); };
            if (arr.every((r) => prev[r.id] && sinPos(prev[r.id]) === sinPos(r))) {
              arr.forEach((r) => { prev[r.id].choferPos = r.choferPos; });
              persist(db);
              return;
            }
          }
          if (c === 'pedidos') {
            if (pedidosVistos === null) pedidosVistos = new Set(arr.map((p) => p.id));
            else avisarNuevos(arr);
          }
          db[c] = arr;
          if (c === 'users') {
            if (_usersResolve) { _usersResolve(); _usersResolve = null; }
            stripPlainPasswords(arr);
          }
          persist(db);
          scheduleRender();
        }, (err) => { console.warn('[GDO] onSnapshot ' + c, err && err.code); if (['pedidos', 'rutas', 'users'].includes(c)) sincFalla(true); if (c === 'users' && _usersResolve) { _usersResolve(); _usersResolve = null; } });
      });
    }
  }

  let db = load();
  if (drainInbox(db)) persist(db);

  /* Permisos extra (además de los roles). El ADMINISTRADOR los tiene todos; al
     resto se los habilita un admin de a uno desde "Usuarios y roles". Un usuario
     inactivo no tiene ninguno, aunque los tenga marcados. Sin argumento,
     responde por el usuario que está usando la app ahora. */
  function tienePermiso(u, clave) {
    const x = u || (db.session && db.users.find((y) => y.id === db.session.userId));
    if (!x || !x.activo) return false;
    return x.roles.indexOf('admin') >= 0 || !!x[clave];
  }

  const Store = {
    DEPOT,
    _juntarPedidos: juntarPedidos,   // para las pruebas
    raw: () => db,
    reset() { db = seed(); persist(db); },
    save() { persist(db); },
    // Trae pedidos nuevos de la tienda online; true si entró alguno.
    sync() { if (drainInbox(db)) { persist(db); return true; } return false; },

    // ----- sesión -----
    // Login del personal. Con Firebase: valida la contraseña contra Firebase
    // Auth (servidor) y después busca el perfil por email. Sin Firebase (modo
    // local de respaldo): match por email. SIEMPRE devuelve una Promesa que
    // resuelve con el usuario o null.
    login(email, pass) {
      const mail = String(email || '').trim().toLowerCase();
      const setSession = (u) => {
        if (u) { db.session = { userId: u.id, rolActivo: u.roles[0] }; persist(db); }
        return u || null;
      };
      if (GDO.FB && GDO.FB.enabled) {
        return GDO.FB.login(mail, pass).then(() => {
          const fbu = GDO.FB.user;
          if (!fbu) return setSession(null);
          const esAdmin = ADMIN_EMAILS.indexOf(mail) >= 0;
          const dbf = (GDO.FB && GDO.FB.db) ? GDO.FB.db : null;
          // Camino STAFF: espera los perfiles (users) y busca/crea el suyo.
          const staffPath = () => usersReady.then(() => {
            let u = db.users.find((x) => (x.email || '').toLowerCase() === mail && x.activo);
            if (u) {
              // Guardamos su UID de Firebase: con eso el admin le sincroniza el
              // permiso en /Staff desde "Usuarios y roles" sin ir a la consola.
              if (u.uid !== fbu.uid) { u.uid = fbu.uid; persist(db); fsSet('users', u); }
              return setSession(u);
            }
            u = { id: fbu.uid, uid: fbu.uid, nombre: fbu.displayName || mail.split('@')[0], email: mail,
                  roles: esAdmin ? ['admin', 'vendedor'] : ['repartidor'], activo: true };
            db.users.push(u); fsSet('users', u);
            return setSession(u);
          });
          // El admin SIEMPRE es staff. Si no es admin, primero vemos si es SOCIO del
          // club (lee SOLO su propio doc clientes → no necesita la colección users,
          // así no se cuelga ni cae en la vista de chofer). Socio → sesión 'socio'.
          if (esAdmin || !dbf) return staffPath();
          return dbf.collection('clientes').doc(fbu.uid).get().then((snap) => {
            if (snap && snap.exists) {
              const s = snap.data() || {};
              // Cuenta MAYORISTA (cliente de un vendedor): no es personal ni socio del
              // Club, así que no entra a esta app.
              if (s.tipo === 'mayorista' || s.esMayorista) { try { GDO.FB.logout && GDO.FB.logout(); } catch (e) {} return null; }
              db.session = { userId: fbu.uid, rolActivo: 'socio', socio: {
                uid: fbu.uid, nombre: s.nombre || fbu.displayName || mail.split('@')[0],
                nroSocio: s.nroSocio || 0, puntos: s.puntos || 0,
              } };
              persist(db);
              return { id: fbu.uid, nombre: db.session.socio.nombre, roles: ['socio'], activo: true, socio: db.session.socio };
            }
            return staffPath();                          // ni staff ni socio → chofer (legacy)
          }).catch(() => staffPath());
        }).catch((e) => { console.warn('[GDO] login', e && e.code); return null; });
      }
      // Sin Firebase (SDK no cargó / sin internet en el PRIMER arranque): NO
      // autenticamos. Antes se entraba solo con el email (sin contraseña), lo que
      // era un bypass: con el dispositivo en la mano, cualquiera entraba como
      // cualquier usuario cacheado. La contraseña solo la puede validar Firebase
      // Auth. Si ya había una sesión iniciada, sigue activa offline (current()
      // la lee de localStorage); esto solo bloquea logins nuevos sin conexión.
      return Promise.resolve(null);
    },
    loginAs(userId) {
      const u = db.users.find((x) => x.id === userId);
      if (u) { db.session = { userId: u.id, rolActivo: u.roles[0] }; persist(db); }
      return u || null;
    },
    // Devuelve una promesa: resuelve cuando se cerró la sesión Y se borró la copia
    // local de los datos (localStorage + cache de Firestore). En un celular que
    // comparten varios choferes no tiene que quedar nada del anterior.
    logout() {
      db.session = null; persist(db);
      _saliendo = true;
      try { localStorage.removeItem(KEY); } catch (e) {}
      const fin = () => { try { localStorage.removeItem(KEY); } catch (e) {} };
      if (GDO.FB && GDO.FB.enabled && GDO.FB.salir) {
        try { return GDO.FB.salir().then(fin, fin); } catch (e) {}
      }
      fin();
      return Promise.resolve();
    },
    current() {
      if (db.session && db.session.rolActivo === 'socio') return { id: db.session.userId, nombre: db.session.socio.nombre, roles: ['socio'], socio: db.session.socio };
      return db.session ? db.users.find((u) => u.id === db.session.userId) : null;
    },
    setRolActivo(r) { if (db.session) { db.session.rolActivo = r; persist(db); } },
    rolActivo() { return db.session ? db.session.rolActivo : null; },

    // ----- usuarios -----
    users: () => db.users,
    user: (id) => db.users.find((u) => u.id === id),
    upsertUser(u) {
      let full;
      const ex = u.id ? db.users.find((x) => x.id === u.id) : null;
      if (ex) { full = Object.assign(ex, u); }
      // Alta nueva. Puede venir con id propio: el UID de su cuenta de Firebase
      // (alta desde "Usuarios y roles"), así perfil y cuenta quedan atados.
      else { u.id = u.id || uid('u'); if (u.activo == null) u.activo = true; db.users.push(u); full = u; }
      persist(db); fsSet('users', full); return u;
    },
    deleteUser(id) { db.users = db.users.filter((u) => u.id !== id); persist(db); fsDel('users', id); },
    admins: () => db.users.filter((u) => u.roles.includes('admin')),
    // ¿Este usuario tiene la ficha de clientes (CRM)? El ADMINISTRADOR siempre;
    // el resto solo si un administrador se lo habilitó (checkbox en Usuarios y roles).
    // Son datos personales de terceros y el historial de compras del negocio: no es
    // algo que tenga que ver cualquiera que carga un pedido.
    puedeCRM(u) { return tienePermiso(u, 'crm'); },
    // Clientes (CRM) en pantalla: quien tenga el permiso, y TODO vendedor, que ve
    // solo SUS clientes (ver GDO.UI.vendedorForzado y GDO.CRM.fichas).
    puedeVerCRM() { return tienePermiso(null, 'crm') || !!(db.session && db.session.rolActivo === 'vendedor'); },

    // ¿Puede cargar las promos de la tienda? Mismo criterio, pero ojo: esto NO es
    // mirar datos, es PUBLICAR. Lo que se activa acá lo ve todo el que entra a la
    // lista de precios, al instante. Darlo con más cuidado que el CRM.
    puedePromos(u) { return tienePermiso(u, 'promos'); },

    // ----- vehículos -----
    vehiculos: () => db.vehiculos,
    upsertVehiculo(v) {
      let full;
      if (v.id) full = Object.assign(db.vehiculos.find((x) => x.id === v.id), v);
      else { v.id = uid('v'); db.vehiculos.push(v); full = v; }
      persist(db); fsSet('vehiculos', full); return v;
    },
    deleteVehiculo(id) { db.vehiculos = db.vehiculos.filter((v) => v.id !== id); persist(db); fsDel('vehiculos', id); },

    // ----- CRM: fichas de cliente -----
    // OJO: acá SOLO va lo que se carga a mano (tipo de cliente, notas, recordatorios,
    // "ya lo contacté"). El historial, el ritmo de compra y los productos NO se guardan:
    // se calculan en el momento desde /pedidos (js/crm.js), así nunca quedan viejos.
    // Es una colección distinta de /clientes, que es la del GDO CLUB (doc = uid del socio).
    crmClientes: () => db.crm_clientes || (db.crm_clientes = []),
    crmCliente: (id) => (db.crm_clientes || []).find((x) => x.id === id),
    upsertCrmCliente(cli) {
      db.crm_clientes = db.crm_clientes || [];
      let full;
      const ex = cli.id ? db.crm_clientes.find((x) => x.id === cli.id) : null;
      if (ex) full = Object.assign(ex, cli);
      else { cli.id = cli.id || uid('cli'); cli.creado = cli.creado || Date.now(); db.crm_clientes.push(cli); full = cli; }
      full.actualizado = Date.now();
      persist(db); fsSet('crm_clientes', full); return full;
    },
    deleteCrmCliente(id) {
      db.crm_clientes = (db.crm_clientes || []).filter((x) => x.id !== id);
      persist(db); fsDel('crm_clientes', id);
    },

    // ----- códigos de descuento (la lógica está en js/descuentos.js) -----
    // El id del documento ES el código en mayúsculas: así la tienda busca uno
    // por su nombre sin poder listar los demás.
    descuentos: () => db.descuentos || (db.descuentos = []),
    upsertDescuento(d) {
      db.descuentos = db.descuentos || [];
      const ex = db.descuentos.find((x) => x.id === d.id);
      let full;
      if (ex) full = Object.assign(ex, d);
      else { d.creado = d.creado || Date.now(); db.descuentos.push(d); full = d; }
      full.actualizado = Date.now();
      persist(db); fsSet('descuentos', full); return full;
    },
    deleteDescuento(id) {
      db.descuentos = (db.descuentos || []).filter((x) => x.id !== id);
      persist(db); fsDel('descuentos', id);
    },

    // ----- pedidos -----
    pedidos: () => db.pedidos,
    pedido: (id) => db.pedidos.find((p) => p.id === id),
    upsertPedido(p) {
      let full, cambios = null;
      if (p.id) {
        const ex = db.pedidos.find((x) => x.id === p.id);
        // Lo que de verdad cambió respecto de la copia local. Si el que llama pasó el MISMO objeto ya
        // modificado (repartidor), no hay con qué comparar: se guarda entero como antes.
        if (ex && ex !== p) { cambios = {}; Object.keys(p).forEach((k) => { if (k !== 'id' && estable(ex[k]) !== estable(p[k])) cambios[k] = p[k]; }); }
        full = Object.assign(ex, p);
      }
      // `creado`: hasta ahora un pedido NO guardaba ninguna fecha propia. Si nunca
      // se entregaba y no le cargaban fecha de entrega, quedaba sin fecha en toda
      // la base — y el CRM no lo podía contar como compra (no sabía CUÁNDO fue).
      else { p.id = uid('p'); p.estado = p.estado || 'pendiente'; p.historia = []; p.creado = p.creado || Date.now(); db.pedidos.push(p); full = p; }
      persist(db);
      // El chofer nunca manda los puntos ni el socio al marcar una entrega: con una copia vieja los
      // pisaría, y la base le rechaza la entrega entera (firestore.rules: repartidorNoTocaPuntos).
      // (también si el pedido se refrescó mientras tenía abierto el comprobante: ahí `p` es la copia de antes)
      if (esChofer() && (!cambios || 'cliente' in p)) {
        // Solo lo que marca el chofer: si estuvo sin señal, no pisa lo que cambiaron la oficina o el bot (el total del ticket, la dirección).
        cambios = {};
        ['estado', 'salteado', 'historia', 'cobro', 'pod'].forEach((k) => { if (full[k] !== undefined) cambios[k] = full[k]; });
        if (full.rutaId === null) cambios.rutaId = null;   // terminó la ruta sin entregarlo: vuelve a pendientes
      }
      if (cambios) fsMerge('pedidos', full.id, cambios); else fsSet('pedidos', full);
      // Si el pedido está en una ruta, mantené sincronizadas las coordenadas que la
      // ruta lleva embebidas (las usa el seguimiento del cliente y el ETA). Sin
      // esto, editar la dirección dejaba la ruta apuntando a la ubicación anterior.
      if (full && full.rutaId) {
        const r = db.rutas.find((x) => x.id === full.rutaId);
        if (r && (r.pedidoIds || []).includes(full.id)) {
          r.coords = r.coords || {};
          const antes = estable(r.coords[full.id]);
          if (full.lat != null && full.lng != null) r.coords[full.id] = { lat: full.lat, lng: full.lng };
          else delete r.coords[full.id];
          if (estable(r.coords[full.id]) !== antes) fsSet('rutas', r);
        }
      }
      return p;
    },
    // Borra UN pedido. Delegamos en deletePedidos para que también lo desenganche
    // de cualquier ruta que lo tuviera (antes el borrado individual dejaba el id
    // colgado en pedidoIds/coords de la ruta → contaba paradas fantasma).
    deletePedido(id) { return Store.deletePedidos([id]); },
    // Pedidos REPETIDOS: el mismo teléfono (o, sin teléfono, la misma dirección de envío) con más de un
    // pedido sin cerrar para el mismo día. Vale el último, salvo que se marque que son pedidos distintos
    // (sonDistintos). Devuelve los grupos, cada uno ordenado del más viejo al más nuevo. Con 'dia', solo ese día.
    repetidos(dia) {
      // telEscrito: el que había puesto en la página si no era el del WhatsApp. Dos personas que piden desde un mismo celular no son un repetido.
      const u8 = (p) => String(p.telEscrito || p.telefono || '').replace(/\D/g, '').slice(-8);
      const nd = (x) => String(x || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
      const g = {};
      db.pedidos.forEach((p) => {
        if (!['pendiente', 'en_ruta'].includes(p.estado || 'pendiente') || p.sonDistintos || !p.fechaEntrega || (dia && p.fechaEntrega !== dia)) return;
        const t = u8(p), k = t.length === 8 ? 't' + t : (p.modalidad !== 'retiro' && nd(p.direccion).length > 5 ? 'd' + nd(p.direccion) : '');
        if (k) (g[k + '|' + p.fechaEntrega] = g[k + '|' + p.fechaEntrega] || []).push(p);
      });
      const cuando = (p) => Number(p.creado || p.ts) || 0;
      return Object.values(g).filter((a) => a.length > 1).map((a) => a.sort((x, y) => cuando(x) - cuando(y)));
    },
    // Borrado masivo: saca de la base (y de Firestore) todos los pedidos cuyos
    // ids vengan en la lista, en una sola pasada. Además los desengancha de
    // cualquier ruta que los tuviera (para no dejar paradas fantasma). Devuelve
    // cuántos pedidos borró.
    deletePedidos(ids) {
      if (!Array.isArray(ids) || !ids.length) return 0;
      const set = new Set(ids);
      const antes = db.pedidos.length;
      // Limpia las rutas que referenciaban alguno de estos pedidos.
      db.rutas.forEach((r) => {
        const tenia = (r.pedidoIds || []).some((id) => set.has(id));
        if (!tenia) return;
        r.pedidoIds = (r.pedidoIds || []).filter((id) => !set.has(id));
        if (Array.isArray(r.orden)) r.orden = r.orden.filter((id) => !set.has(id));
        if (r.coords) set.forEach((id) => delete r.coords[id]);
        if (r.progreso) set.forEach((id) => delete r.progreso[id]);
        if (r.demoraPorId) set.forEach((id) => delete r.demoraPorId[id]);
        fsSet('rutas', r);
      });
      db.pedidos = db.pedidos.filter((p) => !set.has(p.id));
      persist(db);
      set.forEach((id) => fsDel('pedidos', id));
      return antes - db.pedidos.length;
    },
    pedidosPendientes: () => db.pedidos.filter((p) => p.estado === 'pendiente'),

    // ----- retiro en sucursal -----
    // Los pedidos de RETIRO no pasan por una ruta ni por el celular del chofer:
    // el cliente los viene a buscar al local. Por eso el cierre lo hace el
    // mostrador desde el panel. Queda como 'entregado' (mismo estado que una
    // entrega) para que cuente igual en el CRM y en las métricas; el detalle
    // "Retirado en sucursal" queda en la historia del pedido.
    esRetiro: (p) => !!(p && p.modalidad === 'retiro'),
    pedidosRetiro: () => db.pedidos.filter((p) => p.modalidad === 'retiro'),
    marcarRetirado(id, quienRecibe) {
      const p = db.pedidos.find((x) => x.id === id);
      if (!p) return null;
      p.estado = 'entregado';
      p.modalidad = 'retiro';
      p.rutaId = null;
      p.historia = p.historia || [];
      p.historia.push({ ts: Date.now(), est: 'entregado',
        detalle: 'Retirado en sucursal' + (quienRecibe ? ' por ' + quienRecibe : ''),
        por: db.session ? db.session.userId : null });
      persist(db); fsSet('pedidos', p);
      return p;
    },
    /* CERRAR UN PEDIDO A MANO, DESDE EL PANEL (sin chofer ni ruta).
       Normalmente el pedido lo cierra el chofer desde su celular, o el mostrador
       si es un retiro. Pero pasa que la entrega se hizo y en el sistema quedó
       abierta: el chofer no la marcó, o esa semana no hay nadie cargándolo. Con
       esto el administrador la cierra igual, y queda registrado en el historial
       que la cargó a mano (con la fecha real de la entrega). Si el pedido estaba
       en una ruta, también se marca ahí para que la ruta no quede con la parada
       sin resolver. */
    cerrarPedidoManual(id, datos) {
      const p = db.pedidos.find((x) => x.id === id);
      if (!p) return null;
      const d = datos || {};
      const est = d.estado === 'no_entregado' ? 'no_entregado' : 'entregado';
      p.estado = est;
      if (d.fecha) p.fechaEntrega = d.fecha;
      p.historia = p.historia || [];
      p.historia.push({ ts: Date.now(), est: est,
        detalle: (est === 'entregado' ? 'Entregado' : 'No entregado') + ' · cargado a mano desde el panel'
          + (d.detalle ? ' — ' + d.detalle : ''),
        por: db.session ? db.session.userId : null });
      if (p.rutaId) {
        const r = db.rutas.find((x) => x.id === p.rutaId);
        if (r) { r.progreso = r.progreso || {}; r.progreso[id] = est; fsSet('rutas', r); }
      }
      persist(db); fsSet('pedidos', p);
      return p;
    },
    // Cambia envío ⇄ retiro. Al pasar a RETIRO se lo saca de cualquier ruta (ya
    // no hay nada que repartir); al pasar a ENVÍO queda pendiente y disponible
    // para el armado de rutas, con la dirección/fecha que se le carguen.
    setModalidad(id, modalidad, extra) {
      const p = db.pedidos.find((x) => x.id === id);
      if (!p) return null;
      const nueva = modalidad === 'retiro' ? 'retiro' : 'envio';
      const antes = p.modalidad === 'retiro' ? 'retiro' : 'envio';
      if (nueva === 'retiro' && p.rutaId) {
        const r = db.rutas.find((x) => x.id === p.rutaId);
        if (r) {
          r.pedidoIds = (r.pedidoIds || []).filter((x) => x !== id);
          if (Array.isArray(r.orden)) r.orden = r.orden.filter((x) => x !== id);
          if (r.coords) delete r.coords[id];
          if (r.progreso) delete r.progreso[id];
          if (r.demoraPorId) delete r.demoraPorId[id];
          fsSet('rutas', r);
        }
        p.rutaId = null; p.salteado = false;
        if (!['entregado', 'no_entregado'].includes(p.estado)) p.estado = 'pendiente';
      }
      Object.assign(p, extra || {});
      p.modalidad = nueva;
      if (antes !== nueva) {
        p.historia = p.historia || [];
        p.historia.push({ ts: Date.now(), est: 'modalidad',
          detalle: nueva === 'retiro' ? 'Pasó a retiro en sucursal' : (p.lista === 'minorista' ? 'Pasó a domicilios' : 'Pasó a reparto mayorista'),
          por: db.session ? db.session.userId : null });
      }
      persist(db); fsSet('pedidos', p);
      return p;
    },

    // Reabre un pedido (p. ej. uno marcado "no entregado") para volver a
    // asignarlo: lo saca de su ruta actual y lo deja "pendiente" en el tablero,
    // listo para entrar en una ruta nueva.
    reasignarPedido(id) {
      const p = db.pedidos.find((x) => x.id === id);
      if (!p) return null;
      if (p.rutaId) {
        const r = db.rutas.find((x) => x.id === p.rutaId);
        if (r) {
          r.pedidoIds = (r.pedidoIds || []).filter((x) => x !== id);
          if (Array.isArray(r.orden)) r.orden = r.orden.filter((x) => x !== id);
          if (r.progreso) delete r.progreso[id];
          if (r.demoraPorId) delete r.demoraPorId[id];
          fsSet('rutas', r);
        }
      }
      p.estado = 'pendiente'; p.rutaId = null; p.salteado = false;
      p.historia = p.historia || [];
      p.historia.push({ ts: Date.now(), est: 'reabierto', detalle: 'Reabierto para reasignar', por: db.session ? db.session.userId : null });
      persist(db); fsSet('pedidos', p);
      return p;
    },

    // ----- rutas -----
    rutas: () => db.rutas,
    ruta: (id) => db.rutas.find((r) => r.id === id),
    upsertRuta(r) {
      // Coordenadas de cada parada embebidas en la ruta. Así la página de
      // seguimiento del cliente calcula el ETA leyendo SOLO la ruta, sin tener
      // que bajar el pedido completo de los demás clientes (que traía nombre,
      // teléfono y dirección de terceros). Acá no guardamos datos personales:
      // únicamente {lat,lng} por id de parada.
      const coords = {};
      (r.pedidoIds || []).forEach((pid) => {
        const p = db.pedidos.find((x) => x.id === pid);
        if (p && p.lat != null && p.lng != null) coords[pid] = { lat: p.lat, lng: p.lng };
      });
      r.coords = coords;
      let full;
      if (r.id) { full = Object.assign(db.rutas.find((x) => x.id === r.id), r); }
      else { r.id = uid('r'); db.rutas.push(r); full = r; }
      persist(db); fsSet('rutas', full); return r;
    },
    /* Lo que cambia el CHOFER en su ruta: manda solo eso, no la ruta entera. Con la ruta entera, al volver
       la señal borraba las paradas que la oficina había sumado mientras tanto.
       parada: id de la que marcó o reabrió · orden: true si reordenó · estado: true si lo cambió. */
    avanceRuta(r, { parada, orden, estado } = {}) {
      const full = Object.assign(db.rutas.find((x) => x.id === r.id) || r, r);
      persist(db);
      if (fsOn()) {
        const u = {};
        if (estado) u.estado = full.estado;
        if (full.choferPos) u.choferPos = full.choferPos;
        if (orden) u.orden = full.orden;
        if (parada) { const st = (full.progreso || {})[parada]; u['progreso.' + parada] = st || firebase.firestore.FieldValue.delete(); }
        try { cuidar(GDO.FB.db.collection('rutas').doc(full.id).update(u), 'rutas'); } catch (e) { console.warn('[GDO] avance', e); }
      }
      publicarSeguimiento(full);
    },
    porMandar: () => porMandar.size,
    // Posición GPS del chofer EN VIVO. Se escribe seguido (cada ~15s) mientras
    // reparte, así que usamos update() de UN solo campo (no reescribimos toda la
    // ruta) para que sea liviano. La página de seguimiento del cliente lee este
    // campo y muestra al chofer en el mapa + la hora de llegada. Lleva la posición y las
    // horas (Route.medir); al público solo salen {lat,lng,ts} y la hora de cada parada. Las reglas permiten update a personal logueado.
    setChoferPos(rutaId, pos) {
      const r = db.rutas.find((x) => x.id === rutaId);
      if (r) { r.choferPos = pos; persist(db); }
      if (fsOn()) deAUna('gps:' + rutaId, () => {
        const x = db.rutas.find((y) => y.id === rutaId);
        if (!x || x.estado === 'finalizada' || !x.choferPos) return null;
        const q = GDO.FB.db.collection('rutas').doc(rutaId).update({ choferPos: x.choferPos }); q.catch(() => {}); return q;
      });
      // La copia pública (seguimiento del cliente) se reescribe entera: de paso,
      // una ruta armada antes de que existiera queda publicada sola.
      if (r) publicarSeguimiento(r);
    },
    deleteRuta(id) {
      const r = db.rutas.find((x) => x.id === id);
      const enLista = new Set(r ? (r.pedidoIds || []) : []);
      const prog = (r && r.progreso) || {};
      // Desvincular TODOS los pedidos de esta ruta: los que están en pedidoIds Y
      // cualquiera que haya quedado apuntando a ella (rutaId) sin estar en la lista
      // (huérfano). Sin esto, un pedido podía quedar "asignado" a una ruta borrada
      // y no se lo podía volver a asignar. Los ya resueltos conservan su estado.
      db.pedidos.forEach((p) => {
        if (!p || (p.rutaId !== id && !enLista.has(p.id))) return;
        const resuelto = ['entregado', 'no_entregado'].includes(prog[p.id]) || ['entregado', 'no_entregado'].includes(p.estado);
        p.rutaId = null; p.salteado = false;
        if (!resuelto) p.estado = 'pendiente';
        fsSet('pedidos', p);
      });
      db.rutas = db.rutas.filter((x) => x.id !== id); persist(db); fsDel('rutas', id);
    },
    // Cierra/finaliza una ruta desde el ADMIN (p. ej. si el chofer se olvidó de
    // hacerlo). Mismo efecto que el "finalizar" del chofer: la ruta pasa a
    // 'finalizada', las paradas SIN resolver (sin marcar o salteadas) vuelven a
    // 'pendiente' y se desvinculan para poder reasignarlas; las entregadas / no
    // entregadas conservan su estado y su vínculo (quedan como registro).
    finalizarRuta(id) {
      const r = db.rutas.find((x) => x.id === id);
      if (!r) return null;
      const orden = (r.orden && r.orden.length ? r.orden : r.pedidoIds) || [];
      const prog = r.progreso || {};
      r.estado = 'finalizada';
      orden.forEach((pid) => {
        const p = db.pedidos.find((x) => x.id === pid);
        if (!p) return;
        const resuelto = ['entregado', 'no_entregado'].includes(prog[pid]) || ['entregado', 'no_entregado'].includes(p.estado);
        if (!resuelto) { p.estado = 'pendiente'; p.rutaId = null; p.salteado = false; fsSet('pedidos', p); }
      });
      persist(db); fsSet('rutas', r);
      return r;
    },
    rutasDe: (userId) => db.rutas.filter((r) => r.repartidorId === userId),

    // ----- notificaciones -----
    notif: () => db.notificaciones,
    notifDe: (userId) => db.notificaciones.filter((n) => n.paraUserId === userId).sort((a, b) => b.ts - a.ts),
    noLeidas: (userId) => db.notificaciones.filter((n) => n.paraUserId === userId && !n.leida).length,
    pushNotif(paraUserId, mensaje, meta) {
      const n = { id: uid('n'), paraUserId, mensaje, leida: false, ts: Date.now(), ...(meta || {}) };
      db.notificaciones.push(n); persist(db); fsSet('notificaciones', n);
    },
    marcarLeidas(userId) {
      db.notificaciones.forEach((n) => { if (n.paraUserId === userId && !n.leida) { n.leida = true; fsSet('notificaciones', n); } });
      persist(db);
    },
    borrarNotif(id) {
      const i = db.notificaciones.findIndex((n) => n.id === id);
      if (i < 0) return;
      db.notificaciones.splice(i, 1); persist(db); fsDel('notificaciones', id);
    },
    borrarNotifsDe(userId) {
      const quedan = [];
      db.notificaciones.forEach((n) => {
        if (n.paraUserId === userId) fsDel('notificaciones', n.id);
        else quedan.push(n);
      });
      db.notificaciones = quedan; persist(db);
    },

    // ----- depósito -----
    depot: () => db.depot,
  };

  GDO.Store = Store;

  // La sincronización en tiempo real arranca SOLO cuando hay personal logueado
  // (las reglas de Firestore exigen sesión de personal para leer/escribir). Si
  // Firebase no tiene sesión (nunca entró, o cerró sesión, o expiró), cerramos
  // también la sesión local para no mostrar la app sin permisos.
  let _syncStarted = false;
  if (GDO.FB && GDO.FB.onAuth) {
    GDO.FB.onAuth((staff) => {
      if (staff) {
        if (!_syncStarted) { _syncStarted = true; startSync(); }
      } else {
        if (db.session) { db.session = null; persist(db); }
        if (GDO.App && GDO.App.render) GDO.App.render();
      }
    });
  }
})();
