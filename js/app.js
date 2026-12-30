/* ====== GDO Reparto — app shell + router ====== */
window.GDO = window.GDO || {};
(function () {
  const { Store } = GDO;
  const { esc, h, hace } = GDO.UI;
  const V = GDO.Views;
  const root = () => document.getElementById('app');
  // Versión visible en el pie (subir junto con el CACHE del sw.js en cada deploy)
  // para verificar de un vistazo que la app esté actualizada.
  const VERSION = 'v201';
  GDO.VERSION = VERSION;
  GDO.footHTML = () => `<div class="gdo-foot" style="text-align:center;font-size:10.5px;color:#9a9a9d;padding:16px 10px 26px;opacity:.85;line-height:1.4">Propiedad de Granja del Oeste<sup style="font-size:8px">®</sup> · ${VERSION}</div>`;

  const NAV = {
    admin: [
      // En el celular (no hay panel lateral) la barra de abajo muestra las de
      // TAB_FIJAS y un botón "Más" con todas las demás: ver barraCelular().
      { hash: '#/panel', ic: '📊', t: 'Tablero' },
      { hash: '#/pedidos', ic: '📦', t: 'Pedidos' },
      { hash: '#/produccion', ic: '📋', t: 'Producción', st: 'Comanda' },
      { hash: '#/rutas', ic: '🗺️', t: 'Rutas' },
      { hash: '#/clientes', ic: '📇', t: 'Clientes' },
      { hash: '#/club', ic: '⭐', t: 'GDO Club', st: 'Club' },
      { hash: '#/metricas', ic: '📈', t: 'Métricas' },
      { hash: '#/vendedores', ic: '🏷️', t: 'Vendedores' },
      { hash: '#/promos', ic: '🎁', t: 'Promos y descuentos', st: 'Promos' },
      { hash: '#/precios', ic: '💲', t: 'Lista de precios', st: 'Precios' },
      { hash: '#/usuarios', ic: '👥', t: 'Usuarios y roles' },
      { hash: '#/vehiculos', ic: '🚚', t: 'Vehículos' },
    ],
    // Clientes y Promos figuran acá, pero navDe() los saca si esa persona no
    // tiene el permiso. Si no estuvieran listados, habilitarle el permiso a un
    // vendedor no le mostraría nada.
    vendedor: [
      { hash: '#/pedidos', ic: '📦', t: 'Carga de pedidos' },
      { hash: '#/mis-ventas', ic: '💰', t: 'Mis ventas y comisiones', st: 'Mis ventas' },
      { hash: '#/clientes', ic: '📇', t: 'Mis clientes' },
      { hash: '#/metricas', ic: '📈', t: 'Mis métricas', st: 'Métricas' },
      { hash: '#/promos', ic: '🎁', t: 'Promos y descuentos', st: 'Promos' },
    ],
    cajero: [
      { hash: '#/pedidos', ic: '📦', t: 'Carga de pedidos' },
      { hash: '#/clientes', ic: '📇', t: 'Clientes' },
      { hash: '#/club', ic: '⭐', t: 'GDO Club' },
      { hash: '#/promos', ic: '🎁', t: 'Promos y descuentos', st: 'Promos' },
    ],
  };

  /* Las secciones con permiso extra (Clientes y Promos) solo aparecen para quien
     lo tenga: el admin siempre, y el resto si un admin se lo habilitó desde
     "Usuarios y roles". Si no lo tiene, la opción no existe Y la ruta tampoco
     (ver routeContent): no alcanza con esconder el botón del menú. */
  const CON_PERMISO = {
    '#/clientes': () => Store.puedeVerCRM(),
    '#/promos': () => Store.puedePromos(),
  };
  function navDe(rol) {
    const base = NAV[rol] || NAV.vendedor;
    return base.filter((n) => !CON_PERMISO[n.hash] || CON_PERMISO[n.hash]());
  }

  /* ---------- BARRA DE ABAJO DEL CELULAR ----------
     Hasta 5 secciones entran todas. Con más (el administrador tiene 11) quedan
     fijas las de todos los días y el resto va en "Más": antes se mostraban las
     7 primeras, apretadas, y Vendedores/Promos/Usuarios/Vehículos no se podían
     abrir desde el teléfono. */
  const TAB_FIJAS = ['#/pedidos', '#/produccion', '#/rutas', '#/club'];
  function barraCelular(nav) {
    if (nav.length <= 5) return { fijas: nav, resto: [] };
    const fijas = TAB_FIJAS.map((hs) => nav.find((n) => n.hash === hs)).filter(Boolean);
    return { fijas, resto: nav.filter((n) => !fijas.includes(n)) };
  }

  /* ---------- CAMBIAR DE MODO (solo administrador) ----------
     Un admin que además es repartidor puede asignarse una ruta y salir a repartir
     sin cerrar sesión: cambia el "modo" con el que ve la app. Es SOLO para el
     administrador — un vendedor/cajero con varios roles no elige, entra siempre
     con el suyo. El modo se guarda en la sesión (Store.setRolActivo) y sobrevive
     al recargar, así que el chofer-admin no lo pierde a mitad del reparto.
     OJO: esto NO da permisos extra; los permisos reales los siguen decidiendo los
     roles del usuario y las reglas de Firestore. */
  const MODO = {
    admin:      { ic: '👑', t: 'Administrador', d: 'Tablero, pedidos, rutas, Club y usuarios.' },
    vendedor:   { ic: '🏷️', t: 'Vendedor', d: 'Carga de pedidos.' },
    cajero:     { ic: '💳', t: 'Cajero', d: 'Pedidos y GDO Club (mostrador).' },
    repartidor: { ic: '🚚', t: 'Repartidor', d: 'Solo tus rutas asignadas, como en el celular del chofer.' },
  };
  function puedeCambiarModo(u) { return !!(u && u.roles && u.roles.includes('admin') && u.roles.length > 1); }

  function cambiarModo() {
    const u = Store.current();
    if (!u || !u.roles || u.roles.length < 2) return;
    const actual = Store.rolActivo();
    GDO.UI.modal({
      title: 'Cambiar de modo', width: 420,
      bodyHTML:
        `<p class="small muted" style="margin:0 0 12px">Elegí cómo querés ver la app. Podés volver cuando quieras: no se cierra la sesión.</p>` +
        u.roles.map((r) => {
          const m = MODO[r] || { ic: '•', t: r, d: '' };
          const on = r === actual;
          return `<button class="btn btn-ghost btn-block" data-rol="${r}" style="display:flex;align-items:flex-start;gap:12px;text-align:left;padding:13px 14px;margin-bottom:8px;white-space:normal;${on ? 'border-color:var(--naranja);background:#fff7ef' : ''}">
            <span style="font-size:22px;line-height:1;flex:none">${m.ic}</span>
            <span style="flex:1;min-width:0">
              <b style="display:block;font-size:15px">${m.t}${on ? ' <span class="chip chip-rol" style="vertical-align:middle">Estás acá</span>' : ''}</b>
              <span class="small muted" style="display:block;margin-top:2px;font-weight:400">${m.d}</span>
            </span></button>`;
        }).join(''),
      footHTML: `<button class="btn btn-ghost" data-no>Cancelar</button>`,
      onMount(m, close) {
        m.querySelector('[data-no]').onclick = close;
        m.querySelectorAll('[data-rol]').forEach((b) => b.onclick = () => {
          close();
          if (b.dataset.rol === actual) return;
          Store.setRolActivo(b.dataset.rol);
          afterLogin();                       // lleva a la pantalla inicial de ese modo
        });
      },
    });
  }

  function go(hash) { location.hash = hash; }

  const App = {
    // Cerrar sesión: limpia la sesión local + cierra Firebase Auth y recarga
    // para dejar todo en estado limpio (sin listeners de Firestore colgados).
    // Espera a que se borre la copia local (máx. 4 s) y recién ahí recarga.
    logout(igual) {
      // Cerrar sesión borra la copia del celular: con entregas sin mandar, se perderían.
      const f = Store.porMandar();
      if (f && !igual) {
        GDO.UI.confirmDlg('Hay ' + (f === 1 ? '1 pedido marcado que todavía no se mandó' : f + ' pedidos marcados que todavía no se mandaron') + '. Si cerrás la sesión ahora, se pierde lo que marcaste. Esperá a tener señal: se manda solo.', () => App.logout(true), 'Cerrar y perderlo');
        return;
      }
      const recargar = () => location.reload();
      Promise.race([Promise.resolve(Store.logout()), new Promise((r) => setTimeout(r, 4000))]).then(recargar, recargar);
    },
    render,
    go,
    cambiarModo,
    puedeCambiarModo,
  };
  GDO.App = App;

  let _pendingHash = null;   // ruta a retomar después del login (p. ej. validar voucher)

  function render() {
    const u = Store.current();
    const hash = location.hash || (u ? '#/inicio' : '#/login');

    if (!u) {
      if (hash.indexOf('#/v/') === 0) _pendingHash = hash;  // venía a validar un voucher
      V.login(root(), () => { afterLogin(); }); return;
    }

    // Validar voucher por link (QR del voucher = link a esta ruta). Pantalla propia,
    // sirve para cualquier rol del personal (las reglas exigen staff igual).
    if (hash.indexOf('#/v/') === 0 && V.validarVoucher) { return V.validarVoucher(root(), hash.split('/')[2]); }

    const rol = Store.rolActivo();

    // ---- socio del GDO CLUB (no es personal): su tarjeta + puntos + aviso ----
    if (rol === 'socio') return renderSocio(u && u.socio);

    // ---- experiencia repartidor (mobile, sin sidebar) ----
    if (rol === 'repartidor') {
      if (hash.startsWith('#/ruta/')) return V.rutaChofer(root(), hash.split('/')[2]);
      return V.misRutas(root());
    }

    // ---- experiencia admin / vendedor (sidebar) ----
    renderShell(u, rol);
    const content = document.getElementById('app-content');
    routeContent(content, hash, rol);
  }

  function afterLogin() {
    const u = Store.current();
    const rol = Store.rolActivo();
    if (GDO.Notify) { GDO.Notify.rebaseline(); GDO.Notify.request(); }
    if (_pendingHash) { const h = _pendingHash; _pendingHash = null; go(h); render(); return; }
    go(rol === 'socio' ? '#/socio' : (rol === 'repartidor' ? '#/mis-rutas' : (rol === 'vendedor' ? '#/pedidos' : '#/panel')));
    render();
  }

  // La nueva y el borrador van directo al armador: todavía no hay nada para mirar.
  const editaRuta = (parts) => parts[2] === 'nueva' || parts[3] === 'editar' || (Store.ruta(parts[2]) || {}).estado === 'borrador';
  function routeContent(c, hash, rol) {
    const parts = hash.split('/');
    // Rutas: solo el administrador. Un vendedor no puede ver ni tocar una ruta
    // (antes no estaba en su menú, pero escribiendo la dirección entraba igual).
    // Abrir una ruta muestra su ESTADO; se modifica recién con "Editar" (pedido de Matías, 29-dic-2026).
    if (hash.startsWith('#/rutas')) return rol !== 'admin' ? V.pedidos(c) : !parts[2] ? V.rutas(c) : editaRuta(parts) ? V.rutaEditor(c, parts[2]) : V.rutaEstado(c, parts[2]);
    if (hash.startsWith('#/vendedores/')) return rol === 'admin' ? V.vendedores(c, decodeURIComponent(parts[2] || '')) : V.pedidos(c);
    switch (hash) {
      case '#/panel': return rol === 'admin' ? V.dashboard(c) : V.pedidos(c);
      case '#/pedidos': return V.pedidos(c);
      case '#/vendedores': return rol === 'admin' ? V.vendedores(c) : V.pedidos(c);
      case '#/mis-ventas': return rol === 'vendedor' ? V.misVentas(c) : V.pedidos(c);
      case '#/clientes': return Store.puedeVerCRM() ? V.clientes(c) : V.pedidos(c);
      case '#/metricas': return (rol === 'admin' || rol === 'vendedor') ? V.metricas(c) : V.pedidos(c);
      case '#/produccion': return rol === 'admin' ? V.produccion(c) : V.pedidos(c);
      case '#/club': return (rol === 'admin' || rol === 'cajero') ? V.club(c) : V.pedidos(c);
      case '#/promos': return Store.puedePromos() ? V.promos(c) : V.pedidos(c);
      case '#/precios': return rol === 'admin' ? V.precios(c) : V.pedidos(c);
      case '#/usuarios': return rol === 'admin' ? V.usuarios(c) : V.pedidos(c);
      case '#/vehiculos': return rol === 'admin' ? V.vehiculos(c) : V.pedidos(c);
      default: return rol === 'admin' ? V.dashboard(c) : V.pedidos(c);
    }
  }

  function renderShell(u, rol) {
    const nav = navDe(rol);
    const { fijas, resto } = barraCelular(nav);
    const hash = location.hash;
    const noLeidas = Store.noLeidas(u.id);
    root().className = '';
    root().innerHTML = `
      <div class="app">
        <aside class="sidebar">
          <div class="brand"><img src="assets/logo-horizontal-blanco.svg" alt="Granja del Oeste"/></div>
          <nav class="nav">
            ${nav.map((n) => `<a data-hash="${n.hash}" class="${hash.startsWith(n.hash) ? 'active' : ''}"><span class="ic">${n.ic}</span>${n.t}</a>`).join('')}
          </nav>
          <div class="user-box">
            <div class="name">${esc(u.nombre)}</div>
            <div style="margin:6px 0">${u.roles.map((r) => GDO.UI.ROL_CHIP[r]).join(' ')}</div>
            ${u.roles.length > 1 ? `<button class="btn btn-ghost btn-sm btn-block" id="sb-modo" style="margin-top:6px;color:#fff;border-color:#3a3a3d">⇄ Modo: ${(MODO[rol] || {}).t || rol}</button>` : ''}
            <button class="btn btn-ghost btn-sm btn-block" id="sb-logout" style="margin-top:10px;color:#fff;border-color:#3a3a3d">Cerrar sesión</button>
          </div>
        </aside>
        <div class="main">
          <header class="topbar">
            <h1 id="tb-title">${titleFor(hash, rol)}</h1>
            <div class="actions">
              <span class="tb-user" title="Sesión activa">${esc(u.nombre.split(' ')[0])}</span>
              ${puedeCambiarModo(u) ? `<button class="bell" id="tb-modo" title="Cambiar de modo (${(MODO[rol] || {}).t || rol})" aria-label="Cambiar de modo">⇄</button>` : ''}
              <button class="bell" id="bell">🔔${noLeidas ? `<span class="badge">${noLeidas}</span>` : ''}</button>
              <button class="bell tb-logout" id="tb-logout" title="Cerrar sesión" aria-label="Cerrar sesión">🚪</button>
            </div>
          </header>
          <div class="content" id="app-content"></div>
          ${GDO.footHTML()}
        </div>
      </div>
      <nav class="mobile-tabbar">
        ${fijas.map((n) => `<a data-hash="${n.hash}" class="${hash.startsWith(n.hash) ? 'active' : ''}"><span class="ic">${n.ic}</span>${n.st || n.t.split(' ')[0]}</a>`).join('')}
        ${resto.length ? `<a id="tab-mas" role="button" aria-haspopup="true" aria-expanded="false" class="${resto.some((n) => hash.startsWith(n.hash)) ? 'active' : ''}"><span class="ic">☰</span>Más</a>` : ''}
      </nav>
      ${resto.length ? `<div class="tab-mas-pop" id="tab-mas-pop" hidden>
        ${resto.map((n) => `<a data-hash="${n.hash}" class="${hash.startsWith(n.hash) ? 'active' : ''}"><span class="ic">${n.ic}</span>${n.t}</a>`).join('')}
      </div>` : ''}`;

    root().querySelectorAll('[data-hash]').forEach((a) => a.onclick = () => { cerrarMas(); go(a.dataset.hash); });
    const mas = root().querySelector('#tab-mas'), masPop = root().querySelector('#tab-mas-pop');
    function cerrarMas() { if (masPop && !masPop.hidden) { masPop.hidden = true; mas.setAttribute('aria-expanded', 'false'); } }
    if (mas) {
      mas.onclick = (e) => { e.stopPropagation(); masPop.hidden = !masPop.hidden; mas.setAttribute('aria-expanded', String(!masPop.hidden)); };
      // Tocar afuera lo cierra. El listener se saca solo cuando la barra ya no existe (cada render la rehace).
      document.addEventListener('click', function fuera(e) {
        if (!document.body.contains(mas)) return document.removeEventListener('click', fuera);
        if (!masPop.contains(e.target)) cerrarMas();
      });
    }
    root().querySelector('#sb-logout').onclick = () => App.logout();
    const tbLo = root().querySelector('#tb-logout');
    if (tbLo) tbLo.onclick = () => App.logout();
    const sbM = root().querySelector('#sb-modo'); if (sbM) sbM.onclick = cambiarModo;
    const tbM = root().querySelector('#tb-modo'); if (tbM) tbM.onclick = cambiarModo;
    root().querySelector('#bell').onclick = (e) => { e.stopPropagation(); toggleNotif(u); };
  }

  /* ¿Esta sección le está vedada a esta persona? Si lo está, routeContent le
     muestra la lista de pedidos en su lugar. Se usa para que el título de arriba
     diga lo que realmente se está viendo: antes un vendedor que entraba a
     #/metricas por la URL veía sus pedidos pero con el título "Métricas". */
  function vedada(hash, rol) {
    switch (hash) {
      case '#/metricas': return !(rol === 'admin' || rol === 'vendedor');
      case '#/panel': case '#/produccion': case '#/usuarios': case '#/vehiculos': case '#/vendedores': case '#/rutas': case '#/precios': return rol !== 'admin';
      case '#/mis-ventas': return rol !== 'vendedor';
      case '#/clientes': return !Store.puedeVerCRM();
      case '#/club': return !(rol === 'admin' || rol === 'cajero');
      case '#/promos': return !Store.puedePromos();
      default: return false;
    }
  }

  function titleFor(hash, rol) {
    if (hash.startsWith('#/rutas/')) return rol !== 'admin' ? 'Carga de pedidos' : editaRuta(hash.split('/')) ? 'Armador de ruta' : 'Estado de la ruta';
    if (hash.startsWith('#/vendedores/')) return rol === 'admin' ? 'Vendedores' : 'Carga de pedidos';
    if (vedada(hash, rol)) hash = '#/pedidos';
    const map = { '#/panel': 'Tablero', '#/pedidos': rol === 'vendedor' ? 'Carga de pedidos' : 'Pedidos', '#/rutas': 'Rutas', '#/clientes': rol === 'vendedor' ? 'Mis clientes' : 'Clientes', '#/metricas': rol === 'vendedor' ? 'Mis métricas' : 'Métricas', '#/produccion': 'Producción', '#/club': 'GDO Club', '#/promos': 'Promos y descuentos', '#/precios': 'Lista de precios', '#/usuarios': 'Usuarios y roles', '#/vehiculos': 'Vehículos', '#/vendedores': 'Vendedores', '#/mis-ventas': 'Mis ventas' };
    return map[hash] || 'Granja del Oeste';
  }

  /* ---------- Notificaciones ---------- */
  function toggleNotif(u) {
    const ex = document.querySelector('.notif-pop');
    if (ex) { ex.remove(); return; }
    const list = Store.notifDe(u.id);
    const pop = h(`<div class="notif-pop">
      <div class="nh"><b>Notificaciones</b>${list.length ? '<span class="nh-acc"><button class="btn btn-ghost btn-sm" id="n-read">Marcar leídas</button><button class="btn btn-ghost btn-sm" id="n-clear">Borrar todas</button></span>' : ''}</div>
      <div class="notif-list">${list.length ? list.map((n) => `
        <div class="notif-item ${n.leida ? '' : 'unread'}">
          ${n.leida ? '' : '<div class="dot"></div>'}
          <div class="notif-tx"><div class="tx">${esc(n.mensaje)}</div><div class="ts">${hace(n.ts)}</div></div>
          <button class="notif-del" data-id="${esc(n.id)}" title="Borrar" aria-label="Borrar">✕</button>
        </div>`).join('') : '<div class="empty">Sin notificaciones.</div>'}</div>
    </div>`);
    document.body.appendChild(pop);
    const rb = pop.querySelector('#n-read');
    if (rb) rb.onclick = () => { Store.marcarLeidas(u.id); pop.remove(); render(); };
    const cb = pop.querySelector('#n-clear');
    if (cb) cb.onclick = () => { Store.borrarNotifsDe(u.id); pop.remove(); render(); };
    pop.querySelectorAll('.notif-del').forEach((b) => {
      b.onclick = (ev) => {
        ev.stopPropagation();
        Store.borrarNotif(b.getAttribute('data-id'));
        pop.remove(); toggleNotif(u); render();
      };
    });
    setTimeout(() => document.addEventListener('click', function cls(e) {
      if (!pop.contains(e.target)) { pop.remove(); document.removeEventListener('click', cls); }
    }), 0);
  }

  function landingHash() {
    const u = Store.current();
    if (!u) return '#/login';
    const rol = Store.rolActivo();
    return rol === 'socio' ? '#/socio' : (rol === 'repartidor' ? '#/mis-rutas' : (rol === 'vendedor' ? '#/pedidos' : '#/panel'));
  }

  // Vista del SOCIO del club cuando entra al sistema de reparto (su cuenta es de
  // socio, no de personal): le mostramos su tarjeta + puntos y lo derivamos a la
  // tienda (lista.granjadeloeste.com/club), que es donde el club funciona para socios.
  function renderSocio(s) {
    s = s || {};
    const nro = ('0000' + (s.nroSocio || 0)).slice(-4);
    const pts = Number(s.puntos || 0).toLocaleString('es-AR');
    root().className = '';
    root().innerHTML = `
      <div style="min-height:100vh;background:#0f0f0f;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:24px;gap:16px">
        <div style="width:100%;max-width:400px">
          <div style="background:linear-gradient(135deg,#1f1f22,#000);border:1px solid #333;border-radius:18px;padding:22px;color:#fff;box-shadow:0 14px 44px rgba(0,0,0,.55)">
            <div style="display:flex;align-items:center;gap:10px;margin-bottom:16px">
              <span style="width:40px;height:40px;border-radius:50%;background:#fff;display:flex;align-items:center;justify-content:center;flex-shrink:0;box-shadow:0 0 0 2px rgba(245,130,32,.6)"><img src="assets/isotipo-color.svg" alt="GDO" style="width:27px;height:27px"/></span>
              <div style="font-family:'Zilla Slab',serif;font-weight:800;font-size:18px;letter-spacing:.5px">GDO <span style="color:#F58220">CLUB</span></div>
            </div>
            <div style="font-size:12px;color:#9a9a9d;text-transform:uppercase;letter-spacing:.5px">Socio</div>
            <div style="font-size:21px;font-weight:800;line-height:1.15">${esc(s.nombre || 'Socio')}</div>
            <div style="font-size:12.5px;color:#8a8a8d;margin-top:3px">N° ${nro}</div>
            <div style="margin-top:18px;display:flex;align-items:baseline;gap:9px;border-top:1px solid #2a2a2d;padding-top:14px">
              <span style="font-size:13px;color:#9a9a9d">Tus puntos</span>
              <span style="font-size:32px;font-weight:900;color:#F58220;font-family:'Zilla Slab',serif">${pts}</span>
            </div>
          </div>
          <div style="background:#15110a;border:1px solid #3a2a12;border-left:4px solid #F58220;color:#e8d4b0;border-radius:12px;padding:14px 16px;margin-top:16px;text-align:center;font-size:14px;line-height:1.55">
            🐔 Esta es la app del <b>equipo de reparto</b>.<br>Para ver tu tarjeta y <b>canjear tus Puntos GDO</b>, entrá al Club:
          </div>
          <a href="https://lista.granjadeloeste.com/club.html" style="display:block;margin-top:12px;padding:13px;background:#F58220;color:#111;border-radius:11px;text-align:center;text-decoration:none;font-weight:800">Ir al GDO CLUB →</a>
          <button class="btn btn-ghost btn-block" id="socio-logout" style="margin-top:12px;color:#fff;border-color:#3a3a3d">Cerrar sesión</button>
        </div>
        ${GDO.footHTML()}
      </div>`;
    const lo = root().querySelector('#socio-logout');
    if (lo) lo.onclick = () => App.logout();
  }

  // Cambios llegados desde Firestore (otro dispositivo): re-render del contenido
  // actual. No interrumpe formularios: data.js ya evita disparar si hay un modal
  // abierto. El re-pintado respeta la sesión local de cada dispositivo.
  /* SALTOS DE PANTALLA EN EL CELULAR. Cada cambio que llega de la nube (un pedido
     nuevo, la posición GPS del chofer cada 15 s…) redibuja la pantalla entera, y
     en Android eso la mandaba ARRIBA de golpe mientras el chofer bajaba a buscar
     una parada. Dos arreglos:
     1) conScroll: el redibujo conserva la posición de la pantalla.
     2) Si la persona está tocando/desplazando la pantalla, el redibujo espera a
        que suelte (no se le mueve nada bajo el dedo). */
  let _ultimoToque = 0, _pendRender = null;
  // Solo gestos REALES (no el evento scroll: lo dispara también nuestro scrollTo).
  ['touchstart', 'touchmove', 'wheel', 'mousedown', 'keydown'].forEach((ev) =>
    window.addEventListener(ev, () => { _ultimoToque = Date.now(); }, { passive: true, capture: true }));
  GDO.tocando = () => (Date.now() - _ultimoToque) < 1200;
  GDO.conScroll = function (fn) {
    const y = window.scrollY || 0;
    const t0 = Date.now();
    fn();
    if (y <= 0) return;
    // Restaurar ahora y en los próximos cuadros (imágenes y mapas que todavía no
    // tienen su alto). Si la persona ya volvió a mover la pantalla, no se pisa.
    const volver = () => {
      if (_ultimoToque > t0 + 50) return;
      if (Math.abs((window.scrollY || 0) - y) > 2) window.scrollTo(0, y);
    };
    volver();
    requestAnimationFrame(() => { volver(); setTimeout(volver, 150); setTimeout(volver, 450); });
  };
  GDO._dataChanged = function () {
    if (GDO.Notify) GDO.Notify.check(); // avisos al celular (corre siempre)
    if (document.querySelector('.modal-bg, .notif-pop')) return; // no interrumpir formularios
    const espera = 1200 - (Date.now() - _ultimoToque);
    if (espera > 0) {                    // está usando la pantalla: redibujamos cuando suelte
      clearTimeout(_pendRender);
      _pendRender = setTimeout(GDO._dataChanged, espera + 50);
      return;
    }
    clearTimeout(_pendRender); _pendRender = null;
    // Armando una ruta: se actualiza ahí mismo, sin perder los pedidos tildados ni el chofer.
    if (GDO.Views.rutaEditor && GDO.Views.rutaEditor.alDia && GDO.Views.rutaEditor.alDia()) return;
    if (V.rutaEstado && V.rutaEstado.alDia && V.rutaEstado.alDia()) return;
    GDO.conScroll(render);
  };

  /* ---------- Botón "Instalar app" (solo celular, se va al instalar) ---------- */
  function setupInstall() {
    // Si ya está instalada (se abrió desde el ícono), corre en modo standalone:
    // ahí NUNCA mostramos el botón.
    const standalone = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
    if (standalone) return;
    const ua = navigator.userAgent || '';
    const isIOS = /iphone|ipad|ipod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const isAndroid = /android/i.test(ua);
    if (!isIOS && !isAndroid) return;                 // solo en celular
    if (sessionStorage.getItem('gdo_install_off')) return; // ya lo cerró/instaló en esta sesión

    let deferred = null, btn = null;

    function hide() { if (btn) { btn.remove(); btn = null; } }
    function makeBtn(onTap) {
      if (btn) return btn;
      btn = document.createElement('button');
      btn.id = 'gdo-install';
      btn.style.cssText = 'position:fixed;left:50%;transform:translateX(-50%);bottom:18px;z-index:9999;background:#F58220;color:#fff;border:none;border-radius:999px;padding:13px 20px;font:600 15px/1 Inter,system-ui,sans-serif;box-shadow:0 6px 22px rgba(0,0,0,.28);cursor:pointer;display:flex;align-items:center;gap:10px';
      const label = document.createElement('span');
      label.textContent = '📲 Instalar app';
      const x = document.createElement('span');
      x.textContent = '✕';
      x.style.cssText = 'opacity:.85;font-size:14px;padding:0 2px';
      x.onclick = (e) => { e.stopPropagation(); sessionStorage.setItem('gdo_install_off', '1'); hide(); };
      btn.appendChild(label); btn.appendChild(x);
      btn.onclick = onTap;
      document.body.appendChild(btn);
      return btn;
    }

    function iosHelp() {
      const o = document.createElement('div');
      o.style.cssText = 'position:fixed;inset:0;z-index:10000;background:rgba(0,0,0,.55);display:flex;align-items:flex-end;justify-content:center';
      o.innerHTML = '<div style="background:#fff;border-radius:18px 18px 0 0;max-width:430px;width:100%;padding:22px 22px 32px;font:400 15px/1.5 Inter,system-ui,sans-serif;color:#1a1a1a">'
        + '<div style="font-weight:700;font-size:17px;margin-bottom:12px">Instalar en tu iPhone</div>'
        + '<ol style="margin:0;padding-left:20px;display:flex;flex-direction:column;gap:10px">'
        + '<li>Abrí esta página en <b>Safari</b>.</li>'
        + '<li>Tocá <b>Compartir</b> ⬆️ (abajo, el cuadrado con la flecha).</li>'
        + '<li>Deslizá y tocá <b>«Agregar a inicio»</b>.</li>'
        + '<li>Tocá <b>Agregar</b>. ¡Listo!</li>'
        + '</ol>'
        + '<button id="ios-ok" style="margin-top:18px;width:100%;background:#F58220;color:#fff;border:none;border-radius:12px;padding:13px;font:600 15px Inter,system-ui,sans-serif;cursor:pointer">Entendido</button>'
        + '</div>';
      document.body.appendChild(o);
      const close = () => o.remove();
      o.querySelector('#ios-ok').onclick = close;
      o.onclick = (e) => { if (e.target === o) close(); };
    }

    if (isAndroid) {
      // Chrome avisa cuándo se puede instalar; recién ahí mostramos el botón.
      window.addEventListener('beforeinstallprompt', (e) => {
        e.preventDefault();
        deferred = e;
        makeBtn(async () => {
          if (!deferred) return;
          deferred.prompt();
          await deferred.userChoice.catch(() => {});
          deferred = null;
          hide();
        });
      });
    } else if (isIOS) {
      // iOS no permite instalación automática: mostramos el botón con el paso a paso.
      makeBtn(iosHelp);
    }

    // Al instalarse, se va y no vuelve.
    window.addEventListener('appinstalled', () => { sessionStorage.setItem('gdo_install_off', '1'); hide(); });
  }
  window.addEventListener('hashchange', render);
  // Pedidos entrantes desde la tienda online (otra pestaña/mismo navegador).
  window.addEventListener('storage', (e) => {
    if (e.key === 'gdo_reparto_inbox' && Store.sync()) render();
  });
  window.addEventListener('focus', () => { if (Store.sync()) render(); });
  window.addEventListener('DOMContentLoaded', () => {
    if (!location.hash || location.hash === '#/inicio') location.hash = landingHash();
    render();
    // El botón "Instalar" va al final y blindado: si algo falla en un celular,
    // JAMÁS puede impedir que la app se dibuje ni que los botones respondan.
    try { setupInstall(); } catch (_) {}
  });
})();
