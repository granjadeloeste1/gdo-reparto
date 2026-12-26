/* ====== GDO Reparto — Panel GDO CLUB (fidelización) ======
   Gestión del programa de socios: ver socios, cargar puntos a mano, administrar
   premios y aprobar canjes. SEGURIDAD: los puntos los mueve SOLO el personal,
   siempre en una transacción atómica + registro en /puntos_log. El cliente nunca
   escribe sus puntos (ver firestore.rules). Lee/escribe Firestore directo (uso
   online del staff), no usa la cache local de pedidos. */
window.GDO = window.GDO || {}; GDO.Views = GDO.Views || {};
(function () {
  const { esc, toast, modal, confirmDlg } = GDO.UI;
  const fmt = (n) => Number(n || 0).toLocaleString('es-AR');
  const db = () => (GDO.FB && GDO.FB.enabled && GDO.FB.db) ? GDO.FB.db : null;
  const FV = () => firebase.firestore.FieldValue;
  const staffUid = () => (GDO.FB && GDO.FB.uid) ? GDO.FB.uid : null;
  // El CAJERO solo carga puntos y escanea vouchers: sin premios, sin toggles, sin eliminar.
  const esCajero = () => !!(GDO.Store && GDO.Store.rolActivo && GDO.Store.rolActivo() === 'cajero');
  const padNro = (n) => ('0000' + (n || 0)).slice(-4);
  function fechaCorta(ts) {
    try { const d = ts && ts.toDate ? ts.toDate() : (ts ? new Date(ts) : null);
      return d ? d.toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '—'; }
    catch (e) { return '—'; }
  }
  function horaCorta(ts) {
    try { const d = ts && ts.toDate ? ts.toDate() : (ts ? new Date(ts) : null);
      return d ? d.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' }) : 'recién'; }
    catch (e) { return 'recién'; }
  }

  let tab = 'mostrador';
  let subs = [];
  function clearSubs() { subs.forEach((u) => { try { u(); } catch (e) {} }); subs = []; }

  GDO.Views.club = function (c) {
    clearSubs();
    if (!db()) { c.innerHTML = '<div class="empty">Sin conexión con la base. Reintentá en un momento.</div>'; return; }
    const cajero = esCajero();
    if (cajero && tab === 'premios') tab = 'mostrador';   // el cajero no administra premios
    c.innerHTML = `
      ${cajero ? '' : `<div id="club-onoff" style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;background:#fff;border:1px solid var(--gris-bd);border-radius:12px;padding:12px 16px;margin-bottom:14px">
        <div style="display:flex;align-items:center;gap:10px">
          <span id="club-dot" style="width:11px;height:11px;border-radius:50%;background:#bbb;flex-shrink:0"></span>
          <div><b>GDO CLUB</b><div class="small muted" id="club-estado">Consultando estado…</div></div>
        </div>
        <button class="btn btn-sm btn-ghost" id="club-toggle" disabled>…</button>
      </div>
      <div id="canje-onoff" style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;background:#fff;border:1px solid var(--gris-bd);border-radius:12px;padding:12px 16px;margin-bottom:14px">
        <div style="display:flex;align-items:center;gap:10px">
          <span id="canje-dot" style="width:11px;height:11px;border-radius:50%;background:#bbb;flex-shrink:0"></span>
          <div><b>Canje de premios</b><div class="small muted" id="canje-estado">Consultando estado…</div></div>
        </div>
        <button class="btn btn-sm btn-ghost" id="canje-toggle" disabled>…</button>
      </div>
      <div id="ref-onoff" style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;background:#fff;border:1px solid var(--gris-bd);border-radius:12px;padding:12px 16px;margin-bottom:14px">
        <div style="display:flex;align-items:center;gap:10px">
          <span id="ref-dot" style="width:11px;height:11px;border-radius:50%;background:#bbb;flex-shrink:0"></span>
          <div><b>Referidos</b><div class="small muted" id="ref-estado">Consultando estado…</div></div>
        </div>
        <button class="btn btn-sm btn-ghost" id="ref-toggle" disabled>…</button>
      </div>
      <div id="juego-onoff" style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;background:#fff;border:1px solid var(--gris-bd);border-radius:12px;padding:12px 16px;margin-bottom:14px">
        <div style="display:flex;align-items:center;gap:10px">
          <span id="juego-dot" style="width:11px;height:11px;border-radius:50%;background:#bbb;flex-shrink:0"></span>
          <div><b>Juego DIEZ EXACTO</b><div class="small muted" id="juego-estado">Consultando estado…</div></div>
        </div>
        <div style="display:flex;gap:8px">
          <button class="btn btn-sm btn-ghost" id="juego-premio">🎁 Premio del día</button>
          <button class="btn btn-sm btn-ghost" id="juego-toggle" disabled>…</button>
        </div>
      </div>`}
      <div style="display:flex;gap:8px;margin-bottom:16px;flex-wrap:wrap">
        <button class="btn btn-sm ${tab === 'mostrador' ? '' : 'btn-ghost'}" data-tab="mostrador">📍 Mostrador <span id="mb-badge"></span></button>
        <button class="btn btn-sm ${tab === 'socios' ? '' : 'btn-ghost'}" data-tab="socios">👥 Socios</button>
        ${cajero ? '' : `<button class="btn btn-sm ${tab === 'premios' ? '' : 'btn-ghost'}" data-tab="premios">🎁 Premios</button>`}
        <button class="btn btn-sm ${tab === 'canjes' ? '' : 'btn-ghost'}" data-tab="canjes">📋 Canjes</button>
        <button class="btn btn-sm ${tab === 'juego' ? '' : 'btn-ghost'}" data-tab="juego">🎮 Juego</button>
      </div>
      <div id="club-body"><div class="empty">Cargando…</div></div>`;
    if (!cajero) { renderOnOff(c); renderCanjeToggle(c); renderReferidosToggle(c); renderJuegoToggle(c); }
    c.querySelectorAll('[data-tab]').forEach((b) => b.onclick = () => { tab = b.dataset.tab; GDO.Views.club(c); });
    const body = c.querySelector('#club-body');
    if (tab === 'mostrador') {
      // Los tickets que el cajero mandó a revisar van ARRIBA de los check-ins:
      // es lo primero que el admin tiene que resolver al abrir el Club.
      if (!cajero) {
        body.innerHTML = '<div id="club-revs"></div><div id="club-most"></div>';
        renderRevisiones(body.querySelector('#club-revs'));
        renderMostrador(body.querySelector('#club-most'), c);
      } else renderMostrador(body, c);
    }
    else if (tab === 'socios') renderSocios(body);
    else if (tab === 'premios' && !cajero) renderPremios(body);
    else if (tab === 'juego') renderJuego(body);
    else renderCanjes(body);
  };

  /* ---------------- ON / OFF del club ----------------
     Doc club_config/flags { activo }. Si está apagado, el club NO aparece en la
     tienda (lista mayorista/minorista) ni en la web (lo leen esas superficies). */
  function renderOnOff(c) {
    const dot = c.querySelector('#club-dot'), est = c.querySelector('#club-estado'), btn = c.querySelector('#club-toggle');
    let actual = false;
    function pintar(activo) {
      actual = !!activo;
      if (dot) dot.style.background = activo ? '#2e9e5b' : '#c0392b';
      if (est) est.textContent = activo ? 'Activado · visible para los clientes' : 'Desactivado · oculto en la tienda y la web';
      if (btn) { btn.disabled = false; btn.textContent = activo ? '⏸ Desactivar club' : '▶ Activar club'; btn.className = 'btn btn-sm ' + (activo ? 'btn-ghost' : ''); }
      return activo;
    }
    db().collection('club_config').doc('flags').get()
      .then((d) => pintar(d.exists && d.data().activo === true))
      .catch(() => pintar(false));
    if (btn) btn.onclick = () => {
      const nuevo = !actual;
      confirmDlg(
        nuevo ? '¿Activar el GDO CLUB? Va a aparecer en la tienda y la web para los clientes.'
              : '¿Desactivar el GDO CLUB? Se va a ocultar en la tienda y la web (los clientes no lo verán).',
        () => {
          btn.disabled = true; btn.textContent = 'Guardando…';
          db().collection('club_config').doc('flags').set({ activo: nuevo, por: staffUid(), ts: FV().serverTimestamp() }, { merge: true })
            .then(() => { pintar(nuevo); toast(nuevo ? '✓ Club ACTIVADO.' : '✓ Club DESACTIVADO.'); })
            .catch(() => { pintar(actual); toast('No se pudo cambiar el estado.', 'error'); });
        },
        nuevo ? 'Activar' : 'Desactivar'
      );
    };
  }

  /* ---------------- ON / OFF del CANJE (modo intriga) ----------------
     El club puede estar ACTIVO (la gente se asocia y suma puntos) pero con el CANJE
     en pausa → en club.html los premios muestran "muy pronto". Doc
     club_config/flags { canjeActivo }. Sin el campo = canje EN PAUSA (default). */
  function renderCanjeToggle(c) {
    const dot = c.querySelector('#canje-dot'), est = c.querySelector('#canje-estado'), btn = c.querySelector('#canje-toggle');
    let actual = false;
    function pintar(activo) {
      actual = !!activo;
      if (dot) dot.style.background = activo ? '#2e9e5b' : '#e08a1e';
      if (est) est.textContent = activo ? 'Activado · los socios pueden canjear premios' : 'En pausa (modo intriga) · se asocian y suman, pero todavía no canjean';
      if (btn) { btn.disabled = false; btn.textContent = activo ? '⏸ Pausar canje' : '▶ Activar canje'; btn.className = 'btn btn-sm ' + (activo ? 'btn-ghost' : ''); }
      return activo;
    }
    db().collection('club_config').doc('flags').get()
      .then((d) => pintar(d.exists && d.data().canjeActivo === true))
      .catch(() => pintar(false));
    if (btn) btn.onclick = () => {
      const nuevo = !actual;
      confirmDlg(
        nuevo ? '¿Activar el CANJE de premios? Los socios van a poder canjear sus puntos.'
              : '¿Pausar el canje? Los socios se asocian y suman puntos, pero al ir a canjear verán "muy pronto".',
        () => {
          btn.disabled = true; btn.textContent = 'Guardando…';
          db().collection('club_config').doc('flags').set({ canjeActivo: nuevo, canjePor: staffUid(), canjeTs: FV().serverTimestamp() }, { merge: true })
            .then(() => { pintar(nuevo); toast(nuevo ? '✓ Canje ACTIVADO.' : '✓ Canje EN PAUSA.'); })
            .catch(() => { pintar(actual); toast('No se pudo cambiar el canje.', 'error'); });
        },
        nuevo ? 'Activar canje' : 'Pausar canje'
      );
    };
  }

  /* ---------------- ON / OFF de los REFERIDOS ----------------
     club_config/flags { referidosActivo }. Sin el campo = APAGADO (default).
     Apagado: la página del socio no muestra el link para invitar y nadie queda
     anotado como referido. Encendido: cada socio ve su link; el amigo que se
     asocia por ahí queda anotado, y su PRIMERA carga de puntos le suma lo mismo
     al que lo invitó (js/referidos.js).
     OJO: encender recién DESPUÉS de publicar las reglas de Firestore con el
     bloque de referidos. Sin esas reglas, al cajero le rebota la carga de puntos
     de un socio referido. */
  function renderReferidosToggle(c) {
    const dot = c.querySelector('#ref-dot'), est = c.querySelector('#ref-estado'), btn = c.querySelector('#ref-toggle');
    let actual = false;
    function pintar(activo) {
      actual = !!activo;
      if (dot) dot.style.background = activo ? '#2e9e5b' : '#bbb';
      if (est) est.textContent = activo
        ? 'Activado · cada socio tiene su link para invitar amigos'
        : 'Apagado · los socios no ven el link para invitar';
      if (btn) { btn.disabled = false; btn.textContent = activo ? '⏸ Apagar referidos' : '▶ Activar referidos'; btn.className = 'btn btn-sm ' + (activo ? 'btn-ghost' : ''); }
      return activo;
    }
    db().collection('club_config').doc('flags').get()
      .then((d) => pintar(d.exists && d.data().referidosActivo === true))
      .catch(() => pintar(false));
    if (btn) btn.onclick = () => {
      const nuevo = !actual;
      confirmDlg(
        nuevo ? '¿Activar los REFERIDOS? Cada socio va a ver su link para invitar amigos. La primera compra del amigo le suma los mismos puntos al que lo invitó.'
              : '¿Apagar los referidos? Los socios dejan de ver el link. Los amigos que ya se asociaron por un link siguen contando.',
        () => {
          btn.disabled = true; btn.textContent = 'Guardando…';
          db().collection('club_config').doc('flags').set({ referidosActivo: nuevo, referidosPor: staffUid(), referidosTs: FV().serverTimestamp() }, { merge: true })
            .then(() => { pintar(nuevo); toast(nuevo ? '✓ Referidos ACTIVADOS.' : '✓ Referidos APAGADOS.'); })
            .catch(() => { pintar(actual); toast('No se pudo cambiar.', 'error'); });
        },
        nuevo ? 'Activar referidos' : 'Apagar referidos'
      );
    };
  }

  /* ---------------- ON / OFF del JUEGO "DIEZ EXACTO" ----------------
     club_config/flags { juegoActivo }. Sin el campo = juego APAGADO (default).
     APAGADO NO ESCONDE EL JUEGO: lo deja en modo PRÓXIMAMENTE. La tarjeta sigue
     en la lista (en gris) y el socio puede entrar y ver cómo va a ser, pero no
     se habilita ninguna partida. Encendido = se puede jugar en sucursal. */
  function renderJuegoToggle(c) {
    const dot = c.querySelector('#juego-dot'), est = c.querySelector('#juego-estado'), btn = c.querySelector('#juego-toggle');
    let actual = false;
    function pintar(activo) {
      actual = !!activo;
      if (dot) dot.style.background = activo ? '#2e9e5b' : '#bbb';
      if (est) est.textContent = activo
        ? 'Activado · se puede jugar en sucursal'
        : 'En modo PRÓXIMAMENTE · la tarjeta se ve en gris y no se habilita ninguna partida';
      if (btn) { btn.disabled = false; btn.textContent = activo ? '⏸ Pasar a Próximamente' : '▶ Activar juego'; btn.className = 'btn btn-sm ' + (activo ? 'btn-ghost' : ''); }
      return activo;
    }
    db().collection('club_config').doc('flags').get()
      .then((d) => pintar(d.exists && d.data().juegoActivo === true))
      .catch(() => pintar(false));
    if (btn) btn.onclick = () => {
      const nuevo = !actual;
      confirmDlg(
        nuevo ? '¿Activar el juego DIEZ EXACTO? Los socios van a poder jugar en sucursal según las bases publicadas.'
              : '¿Pasar el juego a modo PRÓXIMAMENTE? La tarjeta queda en gris, nadie puede jugar y las partidas en curso se cierran.',
        () => {
          btn.disabled = true; btn.textContent = 'Guardando…';
          db().collection('club_config').doc('flags').set({ juegoActivo: nuevo, juegoPor: staffUid(), juegoTs: FV().serverTimestamp() }, { merge: true })
            .then(() => { pintar(nuevo); toast(nuevo ? '✓ Juego ACTIVADO.' : '✓ Juego en modo PRÓXIMAMENTE.'); })
            .catch(() => { pintar(actual); toast('No se pudo cambiar el juego.', 'error'); });
        },
        nuevo ? 'Activar juego' : 'Pasar a Próximamente'
      );
    };
    const pb = c.querySelector('#juego-premio'); if (pb) pb.onclick = premioDiaModal;
  }

  // Fecha de HOY en formato YYYY-MM-DD (hora local del local).
  function hoyISO() {
    const d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }

  /* ---------------- PREMIO Y OBJETIVO DEL DÍA ----------------
     juego_config/dia. Lo lee el socio (solo lectura) y lo escribe el personal.
     El objetivo NO se puede tocar con una partida abierta sin que quede raro,
     así que conviene fijarlo antes de abrir el local. */
  // Aviso de reglas sin publicar. La sección del juego en firestore.rules es
  // nueva: hasta que no se publique en la consola, Firestore rechaza TODA lectura
  // y escritura de juego_config / partidas / juego_dias. Antes eso hacía que el
  // botón no abriera nada y pareciera roto; ahora lo decimos con todas las letras.
  function esPermiso(e) {
    const c = (e && (e.code || e.message)) || '';
    return String(c).indexOf('permission-denied') >= 0 || String(c).indexOf('insufficient') >= 0;
  }
  function avisoReglas() {
    modal({
      title: '🔒 Faltan publicar las reglas del juego', width: 520,
      bodyHTML:
        `<p style="margin:0 0 10px;font-size:15px">Firestore está rechazando el acceso a los datos del juego porque las reglas nuevas <b>todavía no están publicadas</b>.</p>` +
        `<div class="note">Andá a <b>consola de Firebase → Firestore Database → Reglas</b>, pegá el contenido de <b>firestore.rules</b> del proyecto y tocá <b>Publicar</b>. Es un paso manual: la app no puede hacerlo sola.</div>` +
        `<p class="small muted" style="margin-top:10px">Hasta entonces no se puede cargar el premio del día ni habilitar partidas. El resto del Club (puntos, premios, canjes) sigue funcionando normal.</p>`,
      footHTML: `<button class="btn" data-no>Entendido</button>`,
      onMount(m, close) { m.querySelector('[data-no]').onclick = close; },
    });
  }

  function premioDiaModal() {
    // Si la lectura falla por permisos, igual abrimos el formulario con los
    // valores por defecto: así se ve qué hay que cargar, y el error concreto
    // aparece recién al guardar.
    db().collection('juego_config').doc('dia').get()
      .catch((e) => { if (esPermiso(e)) { avisoReglas(); throw e; } return { exists: false }; })
      .then((d) => {
      const x = d.exists ? d.data() : {};
      const objSeg = ((x.objetivoMs || 10000) / 1000).toFixed(2);
      modal({
        title: '🎁 Premio y objetivo del día', width: 460,
        bodyHTML:
          `<p class="small muted" style="margin:0 0 10px">Lo que se define acá es lo que ve el socio al jugar. Conviene fijarlo <b>antes de abrir</b>.</p>` +
          `<label style="font-size:13px;color:#5b6470;font-weight:600">Fecha</label>` +
          `<input id="jd-fecha" type="date" value="${esc(x.fecha || hoyISO())}" style="width:100%;padding:11px;border:1px solid #cfd4da;border-radius:9px;font-size:15px"/>` +
          `<label style="font-size:13px;color:#5b6470;font-weight:600;margin-top:10px;display:block">Objetivo (segundos) <span style="font-weight:400;color:#8a93a0">— hay que frenar el reloj exacto en este número</span></label>` +
          `<input id="jd-obj" type="number" step="0.01" min="1" max="60" value="${objSeg}" style="width:100%;padding:11px;border:1px solid #cfd4da;border-radius:9px;font-size:15px"/>` +
          `<label style="font-size:13px;color:#5b6470;font-weight:600;margin-top:10px;display:block">Emoji del premio</label>` +
          `<input id="jd-ico" type="text" maxlength="2" value="${esc(x.premioIco || '🎁')}" style="width:80px;padding:11px;border:1px solid #cfd4da;border-radius:9px;font-size:18px;text-align:center"/>` +
          `<label style="font-size:13px;color:#5b6470;font-weight:600;margin-top:10px;display:block">Premio del día</label>` +
          `<input id="jd-nom" type="text" value="${esc(x.premioNombre || '')}" placeholder="ej: 1 kg de hamburguesas caseras" style="width:100%;padding:11px;border:1px solid #cfd4da;border-radius:9px;font-size:15px"/>` +
          `<label style="font-size:13px;color:#5b6470;font-weight:600;margin-top:10px;display:block">Unidades disponibles hoy</label>` +
          `<input id="jd-uni" type="number" min="0" value="${x.unidades != null ? x.unidades : 5}" style="width:100%;padding:11px;border:1px solid #cfd4da;border-radius:9px;font-size:15px"/>`,
        footHTML: `<button class="btn btn-ghost" data-no>Cancelar</button><button class="btn" data-yes>Guardar</button>`,
        onMount(m, close) {
          m.querySelector('[data-no]').onclick = close;
          m.querySelector('[data-yes]').onclick = () => {
            const seg = parseFloat(m.querySelector('#jd-obj').value);
            const nom = (m.querySelector('#jd-nom').value || '').trim();
            const uni = parseInt(m.querySelector('#jd-uni').value, 10);
            if (!seg || seg <= 0) { toast('Poné el objetivo en segundos.', 'error'); return; }
            if (!nom) { toast('Poné el premio del día.', 'error'); return; }
            db().collection('juego_config').doc('dia').set({
              fecha: m.querySelector('#jd-fecha').value || hoyISO(),
              objetivoMs: Math.round(seg * 1000),
              premioIco: (m.querySelector('#jd-ico').value || '🎁').trim() || '🎁',
              premioNombre: nom,
              unidades: isNaN(uni) ? 0 : uni,
              por: staffUid(), ts: FV().serverTimestamp(),
            }, { merge: true })
              .then(() => { toast('✓ Premio del día guardado.'); close(); })
              .catch(() => toast('No se pudo guardar.', 'error'));
          };
        },
      });
    }).catch(() => toast('No se pudo leer la configuración del juego.', 'error'));
  }

  /* ---------------- HABILITAR UNA PARTIDA ----------------
     Es la única puerta de entrada al juego: el socio no puede crearse una partida
     (lo impide la regla de Firestore). Pide ticket y monto, y deja el candado del
     día por DNI — no por socio — como exigen las bases: abrirse una segunda cuenta
     no habilita una segunda partida. */
  const MONTO_MIN_JUEGO = 30000;
  function habilitarPartida(socio) {
    if (!socio) return;
    const dni = String(socio.dni || '').replace(/\D/g, '');
    if (!dni && socio.juegoIlimitado !== true) { toast('El socio no tiene DNI cargado: no se puede aplicar el límite diario.', 'error'); return; }
    db().collection('juego_config').doc('dia').get().then((d) => {
      const cfg = d.exists ? d.data() : null;
      if (!cfg || !cfg.objetivoMs || !cfg.premioNombre) {
        toast('Primero cargá el premio y el objetivo del día.', 'error'); premioDiaModal(); return;
      }
      if (cfg.fecha && cfg.fecha !== hoyISO()) { toast('El premio del día es de otra fecha (' + cfg.fecha + '). Actualizalo.', 'error'); premioDiaModal(); return; }
      if ((cfg.unidades || 0) <= 0) { toast('No quedan unidades del premio de hoy.', 'error'); return; }
      modal({
        title: `🎮 Habilitar partida · ${socio.nombre || 'Socio'}`, width: 440,
        bodyHTML:
          `<p class="small muted" style="margin:0 0 10px">Objetivo de hoy: <b style="color:#F58220">${((cfg.objetivoMs) / 1000).toFixed(2)} s</b> · Premio: ${esc(cfg.premioIco || '🎁')} <b>${esc(cfg.premioNombre)}</b> · Quedan <b>${esc(cfg.unidades)}</b></p>` +
          `<div class="small muted" style="margin-bottom:8px">💵 El mínimo de <b>$${fmt(MONTO_MIN_JUEGO)}</b> se controla en el mostrador mirando el ticket.</div>` +
          `<label style="font-size:13px;color:#5b6470;font-weight:600;margin-top:10px;display:block">N° de ticket <b style="color:#c0392b">(obligatorio · no se puede repetir)</b></label>` +
          `<input id="hp-nro" type="text" inputmode="numeric" placeholder="ej: 10080" style="width:100%;padding:11px;border:1px solid #cfd4da;border-radius:9px;font-size:15px"/>` +
          `<div class="note" style="margin-top:10px">El socio tiene <b>60 segundos</b> para arrancar desde su celular. Si se le vence, se puede volver a habilitar con el mismo ticket.</div>`,
        footHTML: `<button class="btn btn-ghost" data-no>Cancelar</button><button class="btn" data-yes>Habilitar</button>`,
        onMount(m, close) {
          m.querySelector('[data-no]').onclick = close;
          m.querySelector('[data-yes]').onclick = () => {
            const nro = (m.querySelector('#hp-nro').value || '').replace(/\D/g, '');
            if (!nro) { toast('Cargá el N° de ticket.', 'error'); return; }
            const monto = 0;   // el mínimo lo controla el mostrador, no la app
            const btn = m.querySelector('[data-yes]'); btn.disabled = true; btn.textContent = 'Habilitando…';
            // Un solo camino de alta (activarPartida): así el candado diario y la
            // excepción de la cuenta de demo se comportan igual desde acá y desde
            // la pantalla de mostrador.
            activarPartida(socio, nro, monto)
              .then(() => { toast('✓ Partida habilitada. Tiene 60 segundos para arrancar.'); close(); })
              .catch((e) => {
                const mm = (e && e.message) || '';
                toast(mm === 'yajugo' ? 'Esta persona ya jugó hoy (el límite es por DNI).'
                  : mm === 'ticketusado' ? 'Ese N° de ticket ya se usó para una partida.'
                  : 'No se pudo habilitar. Reintentá.', 'error');
                btn.disabled = false; btn.textContent = 'Habilitar';
              });
          };
        },
      });
    }).catch(() => toast('No se pudo leer el premio del día.', 'error'));
  }

  /* ---------------- TICKETS PARA REVISAR (solo admin) ----------------
     Lo que el cajero escaneó y NO coincidía. Llega con la foto, así el admin
     resuelve mirando el ticket sin moverse del panel: carga los puntos a mano
     (él sí puede) y lo cierra. */
  function renderRevisiones(box) {
    subs.push(db().collection('revisiones').where('estado', '==', 'pendiente').onSnapshot((snap) => {
      const arr = []; snap.forEach((d) => { const x = d.data(); x._id = d.id; arr.push(x); });
      if (!arr.length) { box.innerHTML = ''; return; }
      arr.sort((a, b) => ((a.ts && a.ts.toMillis ? a.ts.toMillis() : 0) - (b.ts && b.ts.toMillis ? b.ts.toMillis() : 0)));
      box.innerHTML =
        `<div style="background:#fff;border:1px solid #f0c987;border-left:4px solid #F58220;border-radius:12px;padding:14px 16px;margin-bottom:16px">` +
        `<div style="font-weight:800;margin-bottom:4px">⚠️ ${arr.length} ticket${arr.length === 1 ? '' : 's'} para revisar</div>` +
        `<div class="small muted" style="margin-bottom:10px">El cajero escaneó pero lo leído no coincidía con el ticket. Mirá la foto y cargá los puntos vos.</div>` +
        `<table><thead><tr><th>Socio</th><th>Leído</th><th>Avisó</th><th></th></tr></thead><tbody>` +
        arr.map((r) => `<tr>
          <td><b>${padNro(r.socioNro)}</b> ${esc(r.socioNombre || '')}</td>
          <td class="small">${r.nroLeido ? 'N° ' + esc(r.nroLeido) : '<span class="muted">sin N°</span>'}${r.montoLeido ? ' · $' + fmt(r.montoLeido) : ''}</td>
          <td class="small">${esc(r.porNombre || nombreStaff(r.por))} · ${horaCorta(r.ts)}</td>
          <td class="t-actions">
            <button class="btn btn-ghost btn-sm" data-rfoto="${esc(r._id)}" title="Ver la foto del ticket">📷</button>
            <button class="btn btn-sm" data-rcargar="${esc(r._id)}">＋ Cargar puntos</button>
            <button class="btn btn-ghost btn-sm" data-rcerrar="${esc(r._id)}" title="Cerrar sin cargar">✓</button>
          </td>
        </tr>`).join('') + `</tbody></table></div>`;
      const de = (id) => arr.find((x) => x._id === id);
      box.querySelectorAll('[data-rfoto]').forEach((b) => b.onclick = () => {
        const r = de(b.dataset.rfoto);
        modal({ title: 'Ticket para revisar', width: 520,
          bodyHTML: r && r.foto ? `<img src="${esc(GDO.UI.imgSegura(r.foto))}" alt="Ticket" style="width:100%;border-radius:10px"/>` : '<div class="empty">Este aviso no trae foto.</div>',
          footHTML: '<button class="btn btn-ghost" data-no>Cerrar</button>',
          onMount(mm, close) { mm.querySelector('[data-no]').onclick = close; } });
      });
      box.querySelectorAll('[data-rcargar]').forEach((b) => b.onclick = () => {
        const r = de(b.dataset.rcargar); if (!r) return;
        db().collection('clientes').doc(r.socioUid).get().then((d) => {
          if (!d.exists) { toast('No encontré al socio.', 'error'); return; }
          const s = Object.assign({ _id: d.id }, d.data());
          cargarPuntos(s);
        }).catch(() => toast('No se pudo abrir el socio.', 'error'));
      });
      box.querySelectorAll('[data-rcerrar]').forEach((b) => b.onclick = () => {
        confirmDlg('¿Cerrar este aviso? Se saca de la lista (la foto queda guardada).', () => {
          db().collection('revisiones').doc(b.dataset.rcerrar)
            .update({ estado: 'resuelto', cerroPor: staffUid(), cierreTs: FV().serverTimestamp() })
            .then(() => toast('Aviso cerrado.')).catch(() => toast('Error.', 'error'));
        }, 'Cerrar', 'btn');
      });
    }, () => { box.innerHTML = ''; }));
  }

  /* ---------------- MOSTRADOR (check-ins por QR) ----------------
     El socio escanea el QR único → se crea una /visitas 'pendiente'. Acá el
     cajero la ve en vivo y le carga los puntos de la compra. Los puntos los
     pone SIEMPRE el personal (el QR no lleva monto). */
  function renderMostrador(box, c) {
    subs.push(db().collection('visitas').where('estado', '==', 'pendiente').onSnapshot((snap) => {
      const arr = []; snap.forEach((d) => { const x = d.data(); x._id = d.id; arr.push(x); });
      arr.sort((a, b) => ((a.ts && a.ts.toMillis ? a.ts.toMillis() : 0) - (b.ts && b.ts.toMillis ? b.ts.toMillis() : 0)));
      const badge = c && c.querySelector('#mb-badge');
      if (badge) badge.innerHTML = arr.length ? `<span style="background:#fff;color:#F58220;border-radius:10px;padding:1px 7px;font-weight:900;font-size:12px">${arr.length}</span>` : '';
      if (!arr.length) { box.innerHTML = '<div class="empty">Nadie escaneó el QR todavía.<br><span class="small muted">Cuando un socio escanee el código del mostrador, va a aparecer acá para cargarle los puntos.</span></div>'; return; }
      box.innerHTML =
        `<table><thead><tr><th>N°</th><th>Socio</th><th>Escaneó</th><th></th></tr></thead><tbody>` +
        arr.map((v) => `<tr>
          <td><b>${padNro(v.nroSocio)}</b></td>
          <td>${esc(v.nombre || 'Socio')}</td>
          <td class="small">${horaCorta(v.ts)}</td>
          <td class="t-actions"><button class="btn btn-sm" data-at="${esc(v._id)}">＋ Cargar puntos</button> <button class="btn btn-ghost btn-sm" data-desc="${esc(v._id)}" title="Descartar">✕</button></td>
        </tr>`).join('') + `</tbody></table>`;
      box.querySelectorAll('[data-at]').forEach((b) => b.onclick = () => atenderVisita(arr.find((x) => x._id === b.dataset.at)));
      box.querySelectorAll('[data-desc]').forEach((b) => b.onclick = () => {
        const v = arr.find((x) => x._id === b.dataset.desc);
        confirmDlg('¿Descartar este check-in? No se cargan puntos.', () => {
          db().collection('visitas').doc(v._id).update({ estado: 'descartado', por: staffUid(), cierreTs: FV().serverTimestamp() })
            .then(() => toast('Check-in descartado.')).catch(() => toast('Error.', 'error'));
        }, 'Descartar');
      });
    }, () => { box.innerHTML = '<div class="empty">No se pudieron cargar los check-ins.</div>'; }));
  }

  // Trae el saldo fresco del socio y abre el modal de carga, ligado a la visita.
  function atenderVisita(v) {
    if (!v) return;
    db().collection('clientes').doc(v.clienteUid).get().then((d) => {
      if (!d.exists) { toast('No se encontró el socio.', 'error'); return; }
      const s = d.data(); s._id = d.id;
      cargarPuntos(s, v._id);
    }).catch(() => toast('No se pudo abrir. Reintentá.', 'error'));
  }

  /* ---------------- SOCIOS ---------------- */
  function renderSocios(box) {
    // Input de búsqueda FIJO (se crea una vez): así no pierde foco ni el texto
    // tipeado cuando llega una actualización en vivo (onSnapshot re-pinta la lista).
    box.innerHTML =
      `<input id="soc-q" type="search" placeholder="🔎 Buscar socio por nombre, N°, email o teléfono…" autocomplete="off"
         style="width:100%;padding:10px 12px;border:1px solid #d0d4da;border-radius:9px;font-size:14px;margin-bottom:10px;font-family:inherit"/>` +
      `<div id="soc-lista"></div>`;
    const lista = box.querySelector('#soc-lista');
    const inp = box.querySelector('#soc-q');
    let socios = [];
    const pintar = () => {
      if (!socios.length) { lista.innerHTML = '<div class="empty">Todavía no hay socios registrados.</div>'; return; }
      const q = (inp.value || '').trim().toLowerCase();
      const vis = q ? socios.filter((s) => (
        (s.nombre || '') + ' ' + padNro(s.nroSocio) + ' ' + (s.nroSocio || '') + ' ' +
        (s.email || '') + ' ' + (s.telefono || '') + ' ' + (s.dni || '')
      ).toLowerCase().includes(q)) : socios;
      if (!vis.length) { lista.innerHTML = `<div class="empty">Ningún socio coincide con “${esc(inp.value)}”.</div>`; return; }
      lista.innerHTML =
        `<div class="small muted" style="margin-bottom:8px">${vis.length} de ${socios.length} socio${socios.length === 1 ? '' : 's'} · tocá uno para ver sus datos (DNI, dirección, teléfono, email).</div>` +
        `<table><thead><tr><th>N°</th><th>Socio</th><th>Email</th><th>Puntos</th><th>Desde</th><th></th></tr></thead><tbody>` +
        vis.map((s) => `<tr data-ver="${esc(s._id)}" style="cursor:pointer">
          <td><b>${padNro(s.nroSocio)}</b></td>
          <td>${esc(s.nombre || '')}</td>
          <td class="small">${esc(s.email || '')}</td>
          <td><b style="color:#F58220">${fmt(s.puntos)}</b></td>
          <td class="small">${fechaCorta(s.creado)}</td>
          <td class="t-actions"><button class="btn btn-ghost btn-sm" data-hist="${esc(s._id)}" title="Historial de cargas de puntos">📜</button><button class="btn btn-ghost btn-sm" data-juego="${esc(s._id)}" title="Habilitar partida del juego">🎮</button><button class="btn btn-ghost btn-sm" data-pts="${esc(s._id)}" title="Cargar puntos">＋ puntos</button></td>
        </tr>`).join('') + `</tbody></table>`;
      lista.querySelectorAll('[data-ver]').forEach((tr) => tr.onclick = () => verSocio(socios.find((x) => x._id === tr.dataset.ver)));
      lista.querySelectorAll('[data-pts]').forEach((b) => b.onclick = (e) => { e.stopPropagation(); cargarPuntos(socios.find((x) => x._id === b.dataset.pts)); });
      lista.querySelectorAll('[data-hist]').forEach((b) => b.onclick = (e) => { e.stopPropagation(); historialPuntos(socios.find((x) => x._id === b.dataset.hist)); });
      lista.querySelectorAll('[data-juego]').forEach((b) => b.onclick = (e) => { e.stopPropagation(); habilitarPartida(socios.find((x) => x._id === b.dataset.juego)); });
    };
    inp.oninput = pintar;
    subs.push(db().collection('clientes').onSnapshot((snap) => {
      // Las cuentas de CLIENTES MAYORISTAS (se registran en el link de un vendedor)
      // comparten la colección /clientes pero no son socios del Club.
      socios = []; snap.forEach((d) => { const x = d.data(); x._id = d.id; if (x.tipo !== 'mayorista' && !x.esMayorista) socios.push(x); });
      socios.sort((a, b) => (a.nroSocio || 0) - (b.nroSocio || 0));
      pintar();
    }, () => { lista.innerHTML = '<div class="empty">No se pudieron cargar los socios.</div>'; }));
  }

  // Detalle del socio: muestra los datos que cargó al registrarse.
  function filaDato(label, val) {
    return `<div style="padding:9px 0;border-bottom:1px solid #eee">
      <div style="font-size:11.5px;color:#6b7280;font-weight:700;text-transform:uppercase;letter-spacing:.3px">${label}</div>
      <div style="font-size:15px;margin-top:2px">${esc(val || '—')}</div></div>`;
  }
  function verSocio(s) {
    if (!s) return;
    modal({
      title: `Socio N° ${padNro(s.nroSocio)}`, width: 440,
      bodyHTML:
        `<div style="display:flex;align-items:center;gap:10px;margin-bottom:6px;flex-wrap:wrap">
          <div style="font-size:13px;color:#6b7280">Puntos</div>
          <div style="font-weight:900;color:#F58220;font-size:20px">${fmt(s.puntos)}</div>
          ${esCajero() ? '' : '<button class="btn btn-ghost btn-sm" data-edit style="margin-left:auto">✎ Editar datos</button>'}
          <button class="btn btn-ghost btn-sm" data-hist${esCajero() ? ' style="margin-left:auto"' : ''}>📜 Historial</button>
        </div>` +
        filaDato('Nombre y apellido', s.nombre) +
        filaDato('DNI', s.dni) +
        filaDato('Teléfono / WhatsApp', s.telefono) +
        filaDato('Email', s.email) +
        filaDato('Dirección', s.direccion) +
        filaDato('Socio desde', fechaCorta(s.creado)),
      // ORDEN: "Eliminar" va PRIMERO en el HTML → en escritorio queda pegado a la
      // izquierda (margin-right:auto) y en el celular, donde el pie se apila al revés,
      // cae último: la acción destructiva nunca queda arriba ni fuera de la pantalla.
      footHTML: `${esCajero() ? '' : '<button class="btn btn-ghost" data-del style="color:#c0392b;margin-right:auto">🗑 Eliminar</button>'}<button class="btn btn-ghost" data-no>Cerrar</button><button class="btn btn-ghost" data-juego>🎮 Habilitar partida</button><button class="btn" data-pts>＋ Cargar puntos</button>`,
      onMount(m, close) {
        m.querySelector('[data-no]').onclick = close;
        m.querySelector('[data-pts]').onclick = () => { close(); cargarPuntos(s); };
        m.querySelector('[data-hist]').onclick = () => { close(); historialPuntos(s); };
        m.querySelector('[data-juego]').onclick = () => { close(); habilitarPartida(s); };
        const edB = m.querySelector('[data-edit]'); if (edB) edB.onclick = () => { close(); editarSocio(s); };
        const delB = m.querySelector('[data-del]'); if (delB) delB.onclick = () => { close(); eliminarSocioAdmin(s); };
      },
    });
  }

  /* ---------------- EDITAR LOS DATOS DEL SOCIO ----------------
     Corrige lo que el socio cargó mal al registrarse, o completa lo que falta.
     El DNI es el que más importa: sin DNI no se puede habilitar una partida del
     juego, porque el límite diario se computa por documento (bases, punto 7).
     NO toca los puntos: esos se mueven solo por /puntos_log, con su auditoría. */
  function editarSocio(s) {
    if (!s) return;
    const campo = (id, lbl, val, tipo, extra) =>
      `<label style="font-size:13px;color:#5b6470;font-weight:600;margin-top:10px;display:block">${lbl}</label>` +
      `<input id="${id}" type="${tipo || 'text'}" value="${esc(val || '')}" ${extra || ''} style="width:100%;padding:11px;border:1px solid #cfd4da;border-radius:9px;font-size:15px"/>`;
    modal({
      title: `Editar socio N° ${padNro(s.nroSocio)}`, width: 460,
      bodyHTML:
        `<p class="small muted" style="margin:0 0 4px">Los <b>puntos</b> no se editan acá: se mueven con “Cargar puntos” y quedan registrados.</p>` +
        campo('ed-nom', 'Nombre y apellido', s.nombre) +
        campo('ed-dni', 'DNI <span style="font-weight:400;color:#8a93a0">(sin puntos · hace falta para el juego)</span>', s.dni, 'text', 'inputmode="numeric"') +
        campo('ed-tel', 'Teléfono / WhatsApp', s.telefono, 'text', 'inputmode="tel"') +
        campo('ed-mail', 'Email', s.email, 'email') +
        campo('ed-dir', 'Dirección', s.direccion) +
        `<label style="display:flex;align-items:flex-start;gap:9px;margin-top:14px;font-size:14px;cursor:pointer;background:#fff7ef;border:1px solid #f3cda0;border-radius:9px;padding:10px 12px">
           <input id="ed-ilim" type="checkbox" ${s.juegoIlimitado ? 'checked' : ''} style="margin-top:3px;width:18px;height:18px;flex:none"/>
           <span>🎮 <b>Jugadas ilimitadas (demo)</b><br><span class="small muted">Se saltea el límite de una partida por día. Es para mostrar el juego, no para un socio común.</span></span>
         </label>`,
      footHTML: `<button class="btn btn-ghost" data-no>Cancelar</button><button class="btn" data-yes>Guardar</button>`,
      onMount(m, close) {
        m.querySelector('[data-no]').onclick = close;
        m.querySelector('[data-yes]').onclick = () => {
          const nom = (m.querySelector('#ed-nom').value || '').trim();
          if (!nom) { toast('El nombre no puede quedar vacío.', 'error'); return; }
          const btn = m.querySelector('[data-yes]'); btn.disabled = true; btn.textContent = 'Guardando…';
          db().collection('clientes').doc(s._id).update({
            nombre: nom,
            dni: (m.querySelector('#ed-dni').value || '').replace(/\D/g, ''),
            telefono: (m.querySelector('#ed-tel').value || '').trim(),
            email: (m.querySelector('#ed-mail').value || '').trim(),
            direccion: (m.querySelector('#ed-dir').value || '').trim(),
            juegoIlimitado: m.querySelector('#ed-ilim').checked,
          }).then(() => { toast('✓ Datos actualizados.'); close(); })
            .catch(() => { toast('No se pudo guardar.', 'error'); btn.disabled = false; btn.textContent = 'Guardar'; });
        };
      },
    });
  }

  // Eliminar socio desde el panel: borra su PERFIL y PUNTOS (datos personales).
  // OJO: el login por email NO se puede borrar sin Admin SDK (servidor). Si la
  // persona vuelve a entrar, se le crea un perfil nuevo en 0.
  function eliminarSocioAdmin(s) {
    if (!s) return;
    confirmDlg(
      '¿Eliminar al socio "' + (s.nombre || '') + '" (N° ' + padNro(s.nroSocio) + ')? Se borran sus datos y sus puntos. ' +
      'El acceso por email NO se borra desde acá: si vuelve a entrar, se le crea un perfil nuevo en 0. No se puede deshacer.',
      () => {
        db().collection('clientes').doc(s._id).delete()
          .then(() => toast('Socio eliminado.'))
          .catch(() => toast('No se pudo eliminar.', 'error'));
      },
      'Eliminar'
    );
  }

  /* Foto del ticket. No hay Firebase Storage en el plan gratis, así que la
     imagen va comprimida dentro de un documento de Firestore (igual que las
     promos de la tienda). El límite duro de un documento es 1 MB: 1080 px de
     lado mayor y calidad 0.6 dan 80-200 KB, con margen de sobra. */
  const FOTO_LADO = 1080, FOTO_CALIDAD = 0.6, FOTO_MAX_BYTES = 700 * 1024;

  // Aviso en la campana a TODOS los admins activos.
  function avisarAdmins(mensaje, meta) {
    try {
      const S = GDO.Store;
      if (!S || !S.users || !S.pushNotif) return 0;
      const admins = S.users().filter((u) => u.activo && (u.roles || []).indexOf('admin') >= 0);
      admins.forEach((u) => S.pushNotif(u.id, mensaje, Object.assign({ tipo: 'cambio' }, meta || {})));
      return admins.length;
    } catch (e) { return 0; }
  }

  /* "No coincide": el cajero no puede corregir la lectura (no tiene carga
     manual), así que el caso sube a un admin con la foto del ticket adjunta.
     Queda en /revisiones y les suena la campana. El socio no se va sin sus
     puntos: los carga el admin cuando mira la foto. */
  function pedirRevision(socio, leido, close) {
    const quien = (GDO.Store && GDO.Store.current && GDO.Store.current()) || {};
    confirmDlg(
      'Se le va a avisar a un administrador con la foto del ticket para que cargue los puntos de ' +
      (socio.nombre || 'este socio') + '. ¿Mandamos el aviso?',
      () => {
        const ref = db().collection('revisiones').doc();
        ref.set({
          estado: 'pendiente',
          socioUid: socio._id, socioNombre: socio.nombre || '', socioNro: socio.nroSocio || 0,
          nroLeido: String(leido.nro || ''), montoLeido: parseInt(leido.monto, 10) || 0,
          fechaLeida: String(leido.fecha || ''), foto: leido.foto || '',
          por: staffUid(), porNombre: quien.nombre || '', ts: FV().serverTimestamp(),
        }).then(() => {
          avisarAdmins('🎟️ Ticket para revisar: ' + (socio.nombre || 'socio') + ' (N° ' + padNro(socio.nroSocio) + ')' +
            (leido.nro ? ' · ticket ' + leido.nro : ' · no se pudo leer el N°'), { clubRevision: ref.id });
          toast('✓ Aviso enviado. Un administrador lo va a revisar.');
          if (close) close();
        }).catch(() => toast('No se pudo enviar el aviso. Reintentá.', 'error'));
      }, 'Avisar', 'btn');
  }

  /* Carga de puntos por una compra en el local. Transacción atómica.
     visitaId (opcional): si viene de un check-in del QR, lo marca atendido.

     DOS MODOS, según el rol:
     · CAJERO → SOLO ESCANEO. No ve ningún campo para escribir: el N° y el monto
       salen del ticket (código de barras + OCR) y no se pueden retocar. Si la
       foto sale mal, vuelve a escanear. Es la única forma de que los puntos que
       carga tengan siempre un comprobante real atrás.
     · ADMIN → lo mismo, más la carga a mano (el escaneo le completa los campos).
       Le queda la salida para arreglar una lectura mala o una compra sin ticket. */
  function cargarPuntos(socio, visitaId) {
    if (!socio) return;
    const soloScan = esCajero();
    const wppHTML = (GDO.Wpp && GDO.Wpp.tieneTel(socio.telefono))
      ? `<label style="display:flex;align-items:center;gap:8px;margin-top:12px;font-size:14px;cursor:pointer"><input id="cp-wpp" type="checkbox" checked/> 💬 Avisarle por WhatsApp al ${esc(socio.telefono)}</label>`
      : `<div class="small muted" style="margin-top:12px">💬 Este socio no tiene teléfono cargado: no se le puede avisar por WhatsApp.</div>`;
    const scanHTML =
      `<button class="btn" id="cp-foto" type="button" style="width:100%;margin-bottom:6px">📷 Escanear ticket</button>` +
      `<input id="cp-file" type="file" accept="image/*" capture="environment" style="display:none"/>` +
      `<div id="cp-tmsg" class="small" style="margin:0 0 8px;text-align:center;display:none"></div>`;
    modal({
      title: `Cargar puntos · ${socio.nombre || 'Socio'} (N° ${padNro(socio.nroSocio)})`, width: 440,
      bodyHTML:
        `<p class="small muted" style="margin:0 0 10px">Saldo actual: <b style="color:#F58220">${fmt(socio.puntos)}</b> puntos</p>` +
        (soloScan
          ? `<div class="note" style="margin:0 0 10px">Los puntos se cargan <b>escaneando el ticket</b> de la compra. Sacá la foto de modo que se vean el <b>N°</b> y el <b>Total</b>.</div>` +
            scanHTML +
            `<div id="cp-lectura" style="display:none;border:1px solid #cfd4da;border-radius:10px;padding:12px;margin-top:4px"></div>`
          : scanHTML +
            `<label style="font-size:13px;color:#5b6470;font-weight:600">Monto de la compra ($)</label>` +
            `<input id="cp-monto" type="number" inputmode="numeric" min="1" placeholder="ej: 15000" style="width:100%;padding:11px;border:1px solid #cfd4da;border-radius:9px;font-size:15px"/>` +
            `<div id="cp-prev" style="margin-top:8px;font-size:13px;color:#5b6470">= <b style="color:#F58220">0</b> Puntos GDO <span class="muted">(1 punto cada $100)</span></div>` +
            `<label style="font-size:13px;color:#5b6470;font-weight:600;margin-top:10px;display:block">N° de ticket <span style="font-weight:400;color:#8a93a0">(opcional · evita cargar 2 veces el mismo)</span></label>` +
            `<input id="cp-nro" type="text" inputmode="numeric" placeholder="ej: 10080" style="width:100%;padding:11px;border:1px solid #cfd4da;border-radius:9px;font-size:15px"/>` +
            `<label style="font-size:13px;color:#5b6470;font-weight:600;margin-top:10px;display:block">Motivo (opcional)</label>` +
            `<input id="cp-mot" type="text" placeholder="ej: compra en el local" style="width:100%;padding:11px;border:1px solid #cfd4da;border-radius:9px;font-size:15px"/>`) +
        wppHTML,
      footHTML: `<button class="btn btn-ghost" data-no>Cancelar</button><button class="btn" data-yes${soloScan ? ' disabled' : ''}>Sumar puntos</button>`,
      onMount(m, close) {
        const ptsDe = (monto) => Math.floor((parseInt(monto, 10) || 0) / 100);   // $100 = 1 punto
        const inp = m.querySelector('#cp-monto');
        const prev = m.querySelector('#cp-prev');
        const refreshPrev = () => { if (prev) prev.innerHTML = '= <b style="color:#F58220">' + fmt(ptsDe(inp.value)) + '</b> Puntos GDO <span class="muted">(1 punto cada $100)</span>'; };
        if (inp) inp.oninput = refreshPrev;
        let ticketFecha = '';
        // Lo último que se escaneó. Para el cajero ES el dato que se carga (no hay
        // campos); para el admin solo completa los campos. `foto` es la imagen
        // comprimida que queda guardada junto a la carga.
        const leido = { nro: '', monto: 0, fecha: '', foto: '' };
        let confirmado = false;
        const okBtn = m.querySelector('[data-yes]');
        const lect = m.querySelector('#cp-lectura');
        const fila = (k, v) => `<div style="display:flex;justify-content:space-between;gap:10px;font-size:14px;margin-top:4px"><span class="muted">${k}</span><b>${v}</b></div>`;
        /* Tarjeta de confirmación. El escaneo NO alcanza: el cajero tiene el ticket
           en la mano y es el único que puede decir si lo leído coincide. Recién
           cuando dice que sí se habilita "Sumar puntos"; si dice que no, el caso
           se va a revisión de un admin con la foto adjunta. */
        function pintarLectura() {
          if (!lect) return;
          const pts = ptsDe(leido.monto);
          lect.style.display = 'block';
          lect.style.borderColor = confirmado ? '#2e9e5b' : '#cfd4da';
          lect.innerHTML =
            fila('N° de ticket', esc(leido.nro || '—')) +
            fila('Total de la compra', '$' + fmt(leido.monto)) +
            `<div style="display:flex;justify-content:space-between;gap:10px;margin-top:8px;padding-top:8px;border-top:1px solid #e6e9ed"><span class="muted">Puntos a sumar</span><b style="color:#F58220;font-size:18px">${fmt(pts)}</b></div>` +
            (leido.foto ? `<img src="${esc(GDO.UI.imgSegura(leido.foto))}" alt="Foto del ticket" style="width:100%;max-height:180px;object-fit:contain;background:#f4f5f7;border-radius:8px;margin-top:10px"/>` : '') +
            (confirmado
              ? `<div style="margin-top:10px;color:#2e9e5b;font-weight:700;font-size:14px">✓ Confirmado. Ya podés sumar los puntos.</div>`
              : `<div style="margin-top:10px;font-size:14px;font-weight:600">¿Coincide con el ticket que tenés en la mano?</div>` +
                `<div style="display:flex;gap:8px;margin-top:8px"><button class="btn btn-sm" data-coincide type="button" style="flex:1">✔ Sí, coincide</button>` +
                `<button class="btn btn-ghost btn-sm" data-revisar type="button" style="flex:1;color:#c0392b">✖ No coincide</button></div>`);
          const bSi = lect.querySelector('[data-coincide]');
          if (bSi) bSi.onclick = () => { confirmado = true; if (okBtn) okBtn.disabled = false; pintarLectura(); };
          const bNo = lect.querySelector('[data-revisar]');
          if (bNo) bNo.onclick = () => pedirRevision(socio, leido, close);
        }
        // Leer ticket por FOTO: SOLO el N° (código de barras u OCR) y el TOTAL en
        // negrita de abajo (OCR). En paralelo se comprime la
        // imagen para guardarla junto a la carga.
        const fileInp = m.querySelector('#cp-file'), tmsg = m.querySelector('#cp-tmsg');
        m.querySelector('#cp-foto').onclick = () => fileInp.click();
        fileInp.onchange = () => {
          const f = fileInp.files && fileInp.files[0]; if (!f) return;
          tmsg.style.display = 'block'; tmsg.style.color = '#5b6470'; tmsg.textContent = 'Leyendo el ticket…';
          confirmado = false;
          if (soloScan && okBtn) okBtn.disabled = true;
          const pFoto = GDO.Img.comprimir(f, FOTO_LADO, FOTO_CALIDAD).catch(() => '');
          Promise.all([leerTicket(f, (s) => { tmsg.textContent = s; }), pFoto]).then(([r, foto]) => {
            leido.nro = r.nro || ''; leido.monto = r.monto || 0; leido.fecha = r.fecha || '';
            leido.foto = (foto && foto.length * 0.75 < FOTO_MAX_BYTES) ? foto : '';
            ticketFecha = leido.fecha;
            if (soloScan) {
              // El cajero necesita LAS DOS COSAS: sin N° no hay respaldo, sin monto
              // no hay puntos. Si falta alguna, no se puede seguir — pero sí se
              // puede mandar el caso a un superior, con la foto que ya se sacó.
              const completo = !!(leido.nro && leido.monto && ptsDe(leido.monto) > 0);
              if (completo) {
                tmsg.style.color = '#2e9e5b'; tmsg.textContent = '✓ Ticket leído — confirmá que coincide';
                pintarLectura();
              } else {
                if (lect) lect.style.display = 'none';
                tmsg.style.color = '#c0392b';
                tmsg.innerHTML = (!leido.nro && !leido.monto ? 'No pude leer el ticket. Sacá la foto de nuevo, derecha y con buena luz.'
                  : !leido.nro ? 'Leí el total pero no el <b>N° de ticket</b>. Sacá la foto de nuevo mostrando el número.'
                  : 'Leí el N° pero no el <b>Total</b>. Sacá la foto de nuevo mostrando el total.') +
                  (leido.foto ? '<div style="margin-top:8px"><button class="btn btn-ghost btn-sm" data-revisar2 type="button" style="color:#c0392b">Avisar a un superior</button></div>' : '');
                const b2 = tmsg.querySelector('[data-revisar2]');
                if (b2) b2.onclick = () => pedirRevision(socio, leido, close);
              }
            } else {
              if (leido.monto && inp) { inp.value = leido.monto; refreshPrev(); }
              if (leido.nro) m.querySelector('#cp-nro').value = leido.nro;
              tmsg.innerHTML = (leido.monto || leido.nro)
                ? '✓ Leí ' + (leido.monto ? '<b>$' + fmt(leido.monto) + '</b>' : '') + (leido.nro ? ' · N° ' + esc(leido.nro) : '') + ' — <b style="color:#b9770e">verificá el total antes de cargar.</b>'
                : 'No pude leer el ticket. Cargalo a mano 👇';
            }
          }).catch(() => {
            tmsg.style.color = '#c0392b';
            tmsg.textContent = soloScan ? 'No se pudo leer la foto. Probá de nuevo.' : 'No se pudo leer la foto. Cargalo a mano.';
          });
          fileInp.value = '';
        };
        m.querySelector('[data-no]').onclick = close;
        m.querySelector('[data-yes]').onclick = () => {
          const monto = soloScan ? leido.monto : parseInt(inp.value, 10);
          const pts = ptsDe(monto);
          const nro = soloScan ? leido.nro : (m.querySelector('#cp-nro').value || '').replace(/\D/g, '');
          const mot = soloScan ? ('Ticket ' + nro)
            : ((m.querySelector('#cp-mot').value || '').trim() || (nro ? ('Ticket ' + nro) : ('Compra $' + fmt(monto))));
          if (!monto || monto <= 0) { toast(soloScan ? 'Escaneá el ticket primero.' : 'Poné el monto de la compra.', 'error'); return; }
          if (!pts || pts <= 0) { toast('El monto es muy chico para sumar puntos (mínimo $100).', 'error'); return; }
          // El CAJERO solo carga lo que salió del escaneo: sin N° no se sigue.
          if (soloScan && !nro) { toast('Escaneá el ticket: sin N° no se pueden cargar puntos.', 'error'); return; }
          if (soloScan && !confirmado) { toast('Confirmá que lo leído coincide con el ticket.', 'error'); return; }
          const wppCb = m.querySelector('#cp-wpp');
          const avisar = !!(wppCb && wppCb.checked);
          const btn = m.querySelector('[data-yes]'); btn.disabled = true; btn.textContent = 'Sumando…';
          const op = nro ? acreditarPorTicket(socio._id, nro, ticketFecha, monto, leido.foto) : acreditar(socio._id, pts, mot, null, { monto: monto });
          op.then((saldo) => {
              if (visitaId) {
                db().collection('visitas').doc(visitaId).update({ estado: 'atendido', puntos: pts, por: staffUid(), cierreTs: FV().serverTimestamp() }).catch(() => {});
              }
              toast('✓ ' + fmt(pts) + ' puntos cargados' + (GDO.Referidos.aviso(ultimoRefPagado, fmt) || '') + '.'); close();
              if (avisar) avisoPuntosWpp(socio, pts, saldo, monto);
            })
            .catch((e) => {
              const mm = (e && e.message) || '';
              toast(mm === 'duplicado' ? ('Ese ticket (N° ' + nro + ') ya fue cargado antes.') : 'No se pudo cargar. Reintentá.', 'error');
              btn.disabled = false; btn.textContent = 'Sumar puntos';
            });
        };
      },
    });
  }

  /* ---------------- AVISO AL SOCIO POR WHATSAPP ----------------
     Al cargar los puntos se le avisa al socio automáticamente. Sin servidor ni
     API paga: se abre WhatsApp con el mensaje ya escrito al número del socio y
     solo queda tocar "Enviar" (mismo mecanismo que los avisos de reparto).
     El envío 100% desatendido necesitaría la API de WhatsApp Business (paga). */
  function textoPuntosWpp(socio, pts, saldo, monto) {
    const nom = ((socio.nombre || '').trim().split(/\s+/)[0] || '').trim();
    return (nom ? '¡Hola ' + nom + '! 👋 ' : '¡Hola! 👋 ') +
      'Te acreditamos *' + fmt(pts) + ' Puntos GDO* por tu compra' + (monto ? ' de $' + fmt(monto) : '') + '. 🧡\n\n' +
      '⭐ Saldo actual: *' + fmt(saldo) + ' Puntos GDO*\n' +
      '🎁 Mirá tu credencial y los premios para canjear acá:\n' +
      'https://lista.granjadeloeste.com/club.html\n\n' +
      '¡Gracias por ser parte del GDO CLUB!\n— Granja del Oeste 🐔';
  }

  // Copia al portapapeles (con respaldo para navegadores viejos / sin permiso).
  function copiar(texto) {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(texto);
    } catch (e) {}
    return new Promise((res, rej) => {
      try {
        const ta = document.createElement('textarea');
        ta.value = texto; ta.style.cssText = 'position:fixed;left:-9999px;top:0';
        document.body.appendChild(ta); ta.select();
        const ok = document.execCommand('copy'); ta.remove();
        ok ? res() : rej();
      } catch (e) { rej(e); }
    });
  }

  function avisoPuntosWpp(socio, pts, saldo, monto) {
    if (!GDO.Wpp || !GDO.Wpp.tieneTel(socio.telefono)) return;
    const texto = textoPuntosWpp(socio, pts, Number(saldo) || ((socio.puntos || 0) + pts), monto);
    const link = GDO.Wpp.link(socio.telefono, texto);
    if (!link) return;
    // RED DE SEGURIDAD DE LOS EMOJIS: hay teléfonos/versiones de WhatsApp que, al
    // recibir el mensaje por el link (?text=), pierden los emojis y los muestran
    // como "?". Dejamos el mensaje COMPLETO en el portapapeles: si llega mal, el
    // operador borra y pega, y sale perfecto.
    copiar(texto).catch(() => {});
    // Intento automático. Si el navegador bloquea la ventana emergente, cae al
    // modal de abajo (ahí el clic es un gesto directo del usuario y siempre abre).
    let w = null;
    try { w = window.open(link, '_blank'); } catch (e) {}
    if (w) { toast('💬 WhatsApp abierto — tocá Enviar. (El mensaje quedó copiado por si los emojis salen mal: pegalo.)'); return; }
    modal({
      title: 'Avisar a ' + (socio.nombre || 'el socio') + ' por WhatsApp', width: 520,
      bodyHTML:
        `<p class="small muted" style="margin:0 0 8px">Se cargaron <b style="color:#F58220">${fmt(pts)}</b> puntos. Mensaje listo para ${esc(socio.telefono)}:</p>` +
        `<pre id="ap-txt" style="white-space:pre-wrap;background:#f6f7f9;border:1px solid #e3e6ea;border-radius:9px;padding:10px;font-family:inherit;font-size:13.5px;margin:0">${esc(texto)}</pre>` +
        `<div class="note" style="margin-top:8px">Se abre WhatsApp con el mensaje escrito. Vos tocás <b>Enviar</b>. Si los emojis llegan como “?”, borrá y <b>pegá</b> (ya está copiado).</div>`,
      footHTML: `<button class="btn btn-ghost" data-no>Ahora no</button><button class="btn btn-ghost" data-copy>📋 Copiar</button><a class="btn btn-verde" data-send target="_blank">💬 Abrir WhatsApp</a>`,
      onMount(m, close) {
        m.querySelector('[data-no]').onclick = close;
        m.querySelector('[data-copy]').onclick = () => copiar(texto).then(() => toast('Mensaje copiado ✓')).catch(() => toast('No se pudo copiar.', 'error'));
        const send = m.querySelector('[data-send]');
        send.href = link;
        send.onclick = () => { toast('WhatsApp abierto con el mensaje'); setTimeout(close, 300); };
      },
    });
  }

  /* ---- Lector de ticket (foto) ----
     Del ticket se toman SOLO DOS DATOS: el N° de comprobante y el TOTAL (el
     importe en negrita, el más grande, abajo de todo). Nada más: saldos,
     precios, subtotales por renglón, pesos, teléfonos, CUIT y fecha se ignoran.

     No alcanza con leer el texto de corrido: en una foto de mostrador el OCR
     mete mucho ruido y en el remito hay importes MAYORES que la compra
     ("Saldo actual: $171.568"). Por eso se usa la POSICIÓN y el TAMAÑO de cada
     palabra que devuelve Tesseract:
       · TOTAL = el importe que está a la derecha de la palabra "Total", en el
         mismo renglón, y de todos esos, el de letra más alta (la negrita). En
         los dos formatos el total de la venta es el importe más grande del
         ticket en tamaño de letra (31 px contra 14-22 del resto, medido).
       · N° = código de barras si se pudo leer; si no, el número impreso DEBAJO
         del código (renglón solo, abajo del total); si no, "Venta n° 15747" /
         "N°: 15141". Todo best-effort. */
  function tkSoloDig(s){ return String(s == null ? '' : s).replace(/\D/g, ''); }
  /* Un importe del ticket → entero en pesos. Los dos formatos usan coma de miles
     y punto decimal ($102,148.00 / $95,822.50); si la foto corta el último dígito
     queda un solo decimal ($102,148.0), así que los centavos son 1 o 2 dígitos. */
  function tkImporte(s){
    let x = String(s == null ? '' : s).replace(/\s/g, '');
    x = x.replace(/[.,]\d{1,2}$/, '');   // centavos
    x = x.replace(/[.,]/g, '');          // separadores de miles
    const n = parseInt(x, 10); return isNaN(n) ? 0 : n;
  }
  // ¿La palabra es un importe? "$95,822.50", "$102,148.0(", "95.822,50", "$43180.0".
  // Devuelve el entero en pesos, o 0 si no parece plata.
  function tkPlata(w){
    const t = String(w || '').replace(/^[^0-9$]+/, '').replace(/[^0-9]+$/, '');
    if (!/^\$?\d{1,3}(?:[.,]?\d{3})+(?:[.,]\d{1,2})?$/.test(t)) return 0;
    // Sin "$" y sin centavos puede ser cualquier número (cantidad, código): no.
    if (t[0] !== '$' && !/[.,]\d{1,2}$/.test(t)) return 0;
    return tkImporte(t.replace('$', ''));
  }
  // Palabras del OCR con su caja, y el texto del renglón al que pertenecen.
  function tkPalabras(data){
    const out = [];
    ((data && data.lines) || []).forEach((l) => {
      const lt = String(l.text || '');
      (l.words || []).forEach((w) => {
        const b = w.bbox || {};
        out.push({ t: String(w.text || ''), x0: b.x0, x1: b.x1, y0: b.y0, y1: b.y1, h: (b.y1 - b.y0) || 0, linea: lt });
      });
    });
    return out;
  }
  const tkMismoRenglon = (a, b) => a.y0 < b.y1 && a.y1 > b.y0 &&
    Math.abs((a.y0 + a.y1) / 2 - (b.y0 + b.y1) / 2) < Math.max(a.h, b.h) * 0.8;
  /* TOTAL: el importe de letra más alta a la derecha de una palabra "Total".
     Se busca por posición (no por renglón del OCR) porque a veces Tesseract
     parte "Total:" y "$102,148.00" en renglones distintos. "Peso Total: 16.930Kg"
     no molesta: los kilos no son un importe. */
  function tkTotalPos(ws){
    let mejor = null;
    const totales = ws.filter((w) => /total/i.test(w.t) && !/subtotal/i.test(w.t));
    ws.forEach((w) => {
      const n = tkPlata(w.t); if (n < 100) return;
      if (!totales.some((t) => w.x0 > t.x0 && tkMismoRenglon(w, t))) return;
      if (!mejor || w.h > mejor.h || (w.h === mejor.h && w.y0 > mejor.y0)) mejor = { n: n, h: w.h, y0: w.y0, y1: w.y1 };
    });
    if (mejor) return mejor;
    // Sin ningún "Total" legible: el importe de letra más alta, salvo saldos.
    ws.forEach((w) => {
      const n = tkPlata(w.t); if (n < 100 || /saldo/i.test(w.linea)) return;
      if (!mejor || w.h > mejor.h) mejor = { n: n, h: w.h, y0: w.y0, y1: w.y1 };
    });
    return mejor;
  }
  // Renglón que es SOLO un número de 4 a 8 cifras, con como mucho basura corta
  // del OCR alrededor ("Cy 15141", "4 15141" — las barras se leen como letras
  // o dígitos sueltos): el N° impreso debajo del código de barras.
  function tkNroSuelto(linea){
    const toks = String(linea || '').trim().split(/\s+/).filter(Boolean);
    if (!toks.length || toks.length > 4) return '';
    let nro = '';
    for (const tk of toks) {
      const x = /^\D{0,2}(\d{4,8})\D{0,2}$/.exec(tk);
      if (x) { if (nro) return ''; nro = x[1]; }
      else if (tk.length > 3 || /\d{2}/.test(tk)) return '';
    }
    return nro;
  }
  // N° por etiqueta: "Venta n° 15747" / "REMITO N°: 15141" (el ° sale como ' o º).
  function tkNroEtiqueta(txt){
    const t = String(txt || ''); let m;
    m = /(?:venta|remito|factura|comprobante)\s*n[^0-9a-z]{0,4}(\d{4,8})\b/i.exec(t);
    if (m) return m[1];
    m = /(?:^|[^a-z0-9])n\s*[°º'"*:.]+\s*:?\s*(\d{4,8})\b/im.exec(t);
    if (m) return m[1];
    m = /(?:venta|remito)[^0-9\n]{0,6}(\d{4,8})\b/i.exec(t);
    return m ? m[1] : '';
  }
  function tkNroOcr(data, total){
    const lineas = ((data && data.lines) || []);
    // 1) Número suelto DEBAJO del total (el del código de barras). El de más abajo.
    let abajo = '';
    lineas.forEach((l) => {
      if (total && l.bbox && l.bbox.y0 < total.y1) return;
      const n = tkNroSuelto(l.text); if (n) abajo = n;
    });
    if (abajo) return abajo;
    // 2) Por etiqueta.
    const et = tkNroEtiqueta(lineas.map((l) => l.text).join('\n') || (data && data.text));
    if (et) return et;
    // 3) Sin total ubicado: el último número suelto del ticket.
    if (!total) lineas.forEach((l) => { const n = tkNroSuelto(l.text); if (n) abajo = n; });
    return abajo;
  }
  function leerTicket(file, prog){
    const out = { nro: '', monto: 0 };
    const pBar = new Promise((res) => {
      if (typeof Html5Qrcode === 'undefined' || typeof Html5QrcodeSupportedFormats === 'undefined') return res();
      let el = document.createElement('div'); el.id = 'tk-scan-' + Math.floor(Math.random() * 1e9);
      el.style.cssText = 'position:fixed;left:-99999px;top:0;width:320px;height:320px';
      document.body.appendChild(el);
      try {
        const fmts = [Html5QrcodeSupportedFormats.CODE_128, Html5QrcodeSupportedFormats.CODE_39, Html5QrcodeSupportedFormats.CODE_93, Html5QrcodeSupportedFormats.EAN_13, Html5QrcodeSupportedFormats.ITF];
        const tmp = new Html5Qrcode(el.id, { formatsToSupport: fmts, verbose: false });
        tmp.scanFile(file, false)
          .then((t) => { const d = tkSoloDig(t); if (d.length >= 4 && d.length <= 8) out.nro = d; })
          .catch(() => {})
          .finally(() => { try { tmp.clear(); } catch (e) {} try { el.remove(); } catch (e) {} res(); });
      } catch (e) { try { el.remove(); } catch (e2) {} res(); }
    });
    let ocrNro = '';
    const pOcr = new Promise((res) => {
      if (typeof Tesseract === 'undefined') return res();
      if (prog) prog('Reconociendo el texto del ticket…');
      try {
        Tesseract.recognize(file, 'eng').then((r) => {
          const data = (r && r.data) || {};
          const tot = tkTotalPos(tkPalabras(data));
          out.monto = tot ? tot.n : 0;
          ocrNro = tkNroOcr(data, tot);
        }).catch(() => {}).finally(res);
      } catch (e) { res(); }
    });
    // El código de barras manda sobre el OCR para el N° (es exacto).
    return Promise.all([pBar, pOcr]).then(() => { if (!out.nro) out.nro = ocrNro; return out; });
  }

  // Si la última carga le sumó también al socio que lo invitó (referidos), queda
  // acá { nro, nombre, pts } para avisarlo en pantalla. null si no hubo.
  let ultimoRefPagado = null;

  // Acredita puntos a partir de un TICKET, en transacción, con anti-duplicado por N°.
  // Guarda el ticket en /tickets (id = N°): si ya existe, NO vuelve a cargar.
  // El log guarda TAMBIÉN el monto y la fecha del ticket: así el historial del
  // socio se puede auditar sin tener que abrir /tickets uno por uno.
  function acreditarPorTicket(clienteUid, nro, fecha, monto, foto){
    const mn = parseInt(monto, 10) || 0;
    const pts = Math.floor(mn / 100);
    const cref = db().collection('clientes').doc(clienteUid);
    const tref = db().collection('tickets').doc(String(nro));
    const fref = db().collection('ticket_fotos').doc(String(nro));
    const lref = db().collection('puntos_log').doc();
    const R = GDO.Referidos;
    ultimoRefPagado = null;
    // REFERIDOS: si a este socio lo invitó otro y es su primera carga, el que lo
    // invitó suma lo mismo en esta misma transacción (ver js/referidos.js).
    return R.preparar(db(), clienteUid).then((plan) => db().runTransaction((tx) => tx.get(tref).then((td) => {
      if (td.exists) throw new Error('duplicado');
      return tx.get(cref).then((cd) => R.leer(tx, db(), plan, clienteUid).then((st) => {
        if (!cd.exists) throw new Error('socio');
        const nuevo = (cd.data().puntos || 0) + pts;
        // 'ultimoTicket' no es adorno: es lo que le deja ver a la regla de
        // Firestore cuál es el ticket que respalda esta suma (ver creditoConTicket).
        tx.update(cref, { puntos: nuevo, ultimoTicket: String(nro) });
        // La foto va PRIMERO en el mismo commit: la regla de /tickets exige que
        // exista (existsAfter) para todo el que no sea admin.
        if (foto) tx.set(fref, { nro: String(nro), foto: foto, clienteUid: clienteUid, por: staffUid(), ts: FV().serverTimestamp() });
        tx.set(tref, { nro: String(nro), fecha: String(fecha || ''), monto: mn, puntos: pts, clienteUid: clienteUid, por: staffUid(), conFoto: !!foto, ts: FV().serverTimestamp() });
        tx.set(lref, { clienteUid: clienteUid, delta: pts, motivo: 'Ticket ' + nro, saldo: nuevo, ticketNro: String(nro), monto: mn, ticketFecha: String(fecha || ''), por: staffUid(), ts: FV().serverTimestamp() });
        ultimoRefPagado = R.pagar(tx, st, cd, clienteUid, pts, { por: staffUid(), ts: FV().serverTimestamp(), ticketNro: nro });
        return nuevo;
      }));
    })));
  }

  // Suma/resta puntos en transacción + log de auditoría. delta>0 acredita.
  // extra (opcional): datos de respaldo de la carga (ej. { monto }).
  function acreditar(clienteUid, delta, motivo, canjeId, extra) {
    const cref = db().collection('clientes').doc(clienteUid);
    const lref = db().collection('puntos_log').doc();
    const R = GDO.Referidos;
    ultimoRefPagado = null;
    // REFERIDOS: solo las cargas que SUMAN pueden pagarle al que invitó.
    const pPlan = delta > 0 ? R.preparar(db(), clienteUid) : Promise.resolve(null);
    return pPlan.then((plan) => db().runTransaction((tx) => tx.get(cref).then((cd) => R.leer(tx, db(), plan, clienteUid).then((st) => {
      if (!cd.exists) throw new Error('socio inexistente');
      const actual = cd.data().puntos || 0;
      const nuevo = actual + delta;
      if (nuevo < 0) throw new Error('saldo insuficiente');
      tx.update(cref, { puntos: nuevo });
      const log = { clienteUid: clienteUid, delta: delta, motivo: motivo || '', saldo: nuevo, canjeId: canjeId || null, por: staffUid(), ts: FV().serverTimestamp() };
      if (extra && extra.monto) log.monto = parseInt(extra.monto, 10) || 0;
      tx.set(lref, log);
      ultimoRefPagado = R.pagar(tx, st, cd, clienteUid, delta, { por: staffUid(), ts: FV().serverTimestamp() });
      return nuevo;
    }))));
  }

  /* ---------------- HISTORIAL DE PUNTOS DEL SOCIO ----------------
     Todo movimiento queda en /puntos_log (inmutable). Acá lo mostramos por
     socio para poder auditar una carga: cuándo, cuánto compró, qué ticket,
     cuántos puntos y con qué saldo quedó. Ordenamos en el navegador (no pide
     índice compuesto en Firestore). */
  function nombreStaff(uid) {
    if (!uid) return '—';
    if (uid === 'bot') return '🤖 Bot WhatsApp';
    try { const u = GDO.Store && GDO.Store.user && GDO.Store.user(uid); if (u && u.nombre) return u.nombre; } catch (e) {}
    return String(uid).slice(0, 6) + '…';
  }
  function fechaHora(ts) {
    try { const d = ts && ts.toDate ? ts.toDate() : (ts ? new Date(ts) : null);
      return d ? d.toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit', year: '2-digit' }) + ' ' + d.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' }) : '—'; }
    catch (e) { return '—'; }
  }

  /* Partidas del juego de ESE socio, dentro de su historial: cuándo jugó, con qué
     ticket, qué tiempo hizo y si ganó. Va aparte de /puntos_log porque el juego no
     mueve puntos — se gana por destreza, no por saldo. */
  function partidasDelSocio(s, cont) {
    if (!cont) return;
    db().collection('partidas').where('clienteUid', '==', s._id).limit(200).get().then((snap) => {
      const arr = []; snap.forEach((d) => { const x = d.data(); x._id = d.id; arr.push(x); });
      if (!arr.length) return;   // nunca jugó: no ensuciamos el historial
      const ms = (t) => (t && t.toMillis ? t.toMillis() : 0);
      arr.sort((a, b) => ms(b.habilitadaTs) - ms(a.habilitadaTs));
      const ganadas = arr.filter((p) => p.estado === 'jugada' && p.gano).length;
      const jugadas = arr.filter((p) => p.estado === 'jugada').length;
      cont.innerHTML =
        `<h3 style="font-size:15px;margin:18px 0 6px;display:flex;align-items:center;gap:8px">🎮 Juego DIEZ EXACTO</h3>` +
        `<div class="small muted" style="margin-bottom:8px">${jugadas} partida${jugadas === 1 ? '' : 's'} jugada${jugadas === 1 ? '' : 's'} · <b style="color:#2e9e5b">${ganadas} ganada${ganadas === 1 ? '' : 's'}</b></div>` +
        `<div style="overflow-x:auto"><table><thead><tr><th>Fecha</th><th>Ticket</th><th>Objetivo</th><th>Tiempo</th><th>Resultado</th></tr></thead><tbody>` +
        arr.map((p) => `<tr>
          <td class="small">${esc(p.fecha || '')} ${horaCorta(p.habilitadaTs)}</td>
          <td class="small">${esc(p.ticketNro || '—')}</td>
          <td class="small">${jm(p.objetivoMs || 0)}</td>
          <td><b>${p.estado === 'jugada' ? jm(p.tiempoMs || 0) : '—'}</b></td>
          <td>${p.estado === 'jugada'
                ? (p.gano ? '<span class="chip chip-entreg">🏆 GANÓ</span>' : '<span class="chip chip-no">No ganó</span>')
                : (p.estado === 'jugando' ? '<span class="chip chip-ruta">Jugando</span>' : '<span class="chip chip-salt">Sin jugar</span>')}
              ${p.demo ? ' <span class="chip" style="background:#fff3cd;color:#7a5c00">DEMO</span>' : ''}</td>
        </tr>`).join('') + `</tbody></table></div>`;
    }).catch(() => {});
  }

  /* Los CANJES no pasan por /puntos_log: los hace el propio socio desde club.html y
     las reglas no lo dejan escribir la auditoría (eso es solo del personal). El
     descuento quedaba únicamente en /canjes y por eso el historial no lo mostraba.
     Acá los leemos aparte y los MEZCLAMOS en la misma línea de tiempo. Si un canje
     viejo ya tiene su renglón en puntos_log (flujo anterior, aprobado por staff), se
     omite para no contarlo dos veces. */
  function estadoCanje(c) {
    if (c.usado) return '<span class="chip chip-entreg">Usado</span>';
    if (c.venceMs && c.venceMs < Date.now()) return '<span class="chip chip-no">Vencido</span>';
    return '<span class="chip chip-ruta">Sin usar</span>';
  }

  /* CARGAS ANULADAS. /puntos_log no se edita ni se borra (auditoría): anular una carga es sumar un renglón
     en contra que la nombra. Desde el panel: `anula` = id de la carga. Las del bot por WhatsApp dicen
     "Anulado ticket N": esas se cuentan contra la carga MÁS VIEJA de ese ticket (si después se volvió a cargar
     bien con el mismo N°, esa sí vale). La misma cuenta usa el bot para los vencimientos (src/vencimientos.js). */
  function cargasAnuladas(logs) {
    const ids = {}, porTicket = {};
    const ms = (t) => (t && t.toMillis ? t.toMillis() : 0);
    logs.forEach((x) => {
      if (x.anula) ids[x.anula] = 1;
      else if ((x.delta || 0) < 0 && /^Anulado ticket/i.test(String(x.motivo || '')) && x.ticketNro) porTicket[x.ticketNro] = (porTicket[x.ticketNro] || 0) + 1;
    });
    Object.keys(porTicket).forEach((nro) => {
      logs.filter((x) => (x.delta || 0) > 0 && String(x.ticketNro || '') === nro && !ids[x._id])
        .sort((a, b) => ms(a.ts) - ms(b.ts)).slice(0, porTicket[nro]).forEach((x) => { ids[x._id] = 1; });
    });
    return (x) => !!ids[x._id];
  }

  /* ELIMINAR UNA CARGA DE PUNTOS POR ERROR (pedido de Matías, 18-dic-2026). Solo el ADMIN. Resta los puntos de
     esa carga (si el socio ya gastó parte, hasta dejarlo en 0), deja el renglón "Anulado" en el historial y, si la
     carga era de un ticket, borra el ticket y su foto para que se pueda volver a cargar bien con el mismo N°.
     Los puntos que esa carga le haya dado al socio que lo invitó (referido) NO se tocan desde acá. */
  function anularCarga(s, x, listo) {
    const pts = x.delta || 0;
    if (!(pts > 0)) return;
    confirmDlg(
      '¿Eliminar la carga de ' + fmt(pts) + ' puntos' + (x.ticketNro ? ' del ticket ' + x.ticketNro : '') + ' de "' + (s.nombre || 'socio') + '"? ' +
      'Se le restan esos puntos y en su historial queda "Carga anulada".' + (x.ticketNro ? ' El ticket queda libre para volver a cargarlo bien.' : ''),
      () => {
        const cref = db().collection('clientes').doc(s._id);
        const lref = db().collection('puntos_log').doc();
        db().runTransaction((tx) => tx.get(cref).then((cd) => {
          if (!cd.exists) throw new Error('socio inexistente');
          const actual = cd.data().puntos || 0;
          const resta = Math.min(actual, pts);
          const nuevo = actual - resta;
          tx.update(cref, { puntos: nuevo });
          tx.set(lref, { clienteUid: s._id, delta: -resta, motivo: 'Anulado: carga por error' + (x.ticketNro ? ' (ticket ' + x.ticketNro + ')' : x.motivo ? ' (' + x.motivo + ')' : ''),
            anula: x._id, saldo: nuevo, ticketNro: x.ticketNro || null, por: staffUid(), ts: FV().serverTimestamp() });
          if (x.ticketNro) {
            tx.delete(db().collection('tickets').doc(String(x.ticketNro)));
            tx.delete(db().collection('ticket_fotos').doc(String(x.ticketNro)));
          }
          return { resta, nuevo };
        })).then((r) => {
          toast(r.resta < pts ? 'Carga anulada. Le restaban ' + fmt(r.resta) + ' (ya había usado el resto). Saldo: ' + fmt(r.nuevo) + '.' : '✓ Carga anulada. Saldo: ' + fmt(r.nuevo) + ' puntos.');
          if (listo) listo();
        }).catch((e) => toast(esPermiso(e) ? 'Solo un administrador puede anular cargas.' : 'No se pudo anular la carga.', 'error'));
      },
      'Eliminar carga'
    );
  }

  function historialPuntos(s) {
    if (!s) return;
    const m = modal({
      title: `Historial de puntos · ${s.nombre || 'Socio'} (N° ${padNro(s.nroSocio)})`, width: 640,
      bodyHTML: '<div id="hp-body"><div class="empty">Cargando movimientos…</div></div>',
      footHTML: `<button class="btn btn-ghost" data-no>Cerrar</button><button class="btn" data-pts>＋ Cargar puntos</button>`,
      onMount(mm, close) {
        mm.querySelector('[data-no]').onclick = close;
        mm.querySelector('[data-pts]').onclick = () => { close(); cargarPuntos(s); };
      },
    });
    const box = m.node.querySelector('#hp-body');
    const tms = (t) => (t && t.toMillis ? t.toMillis() : (t ? +new Date(t) : 0));

    Promise.all([
      db().collection('puntos_log').where('clienteUid', '==', s._id).limit(300).get(),
      db().collection('canjes').where('clienteUid', '==', s._id).limit(300).get().catch(() => null),
    ]).then((res) => {
      const logSnap = res[0], cjSnap = res[1];
      const logs = []; logSnap.forEach((d) => { const x = d.data(); x._id = d.id; logs.push(x); });
      const yaEnLog = {};
      logs.forEach((x) => { if (x.canjeId) yaEnLog[x.canjeId] = 1; });
      const anulada = cargasAnuladas(logs);
      const esAdm = !!(GDO.Store && GDO.Store.rolActivo && GDO.Store.rolActivo() === 'admin');

      const arr = logs.map((x) => ({
        ms: tms(x.ts),
        fechaTxt: fechaHora(x.ts),
        motivo: esc(x.motivo || ((x.delta || 0) < 0 ? 'Canje' : 'Carga')),
        ref: x.ticketNro ? esc(x.ticketNro) : '—',
        nro: x.ticketNro ? String(x.ticketNro) : '',
        compra: x.monto ? '$' + fmt(x.monto) : '—',
        delta: x.delta || 0,
        saldo: fmt(x.saldo),
        por: esc(x.por === 'bot' ? 'el bot' : nombreStaff(x.por)),
        logId: x._id,
        anulada: (x.delta || 0) > 0 && anulada(x),
        anulable: esAdm && (x.delta || 0) > 0 && x.tipo !== 'referido' && !anulada(x),
      }));

      if (cjSnap) cjSnap.forEach((d) => {
        const c = d.data();
        if (yaEnLog[d.id]) return;                    // ya figura por puntos_log
        arr.push({
          ms: tms(c.ts),
          fechaTxt: fechaHora(c.ts),
          motivo: `${esc(c.premioIco || '🎁')} ${esc(c.premioNombre || 'Canje')} ${estadoCanje(c)}` +
                  (c.origen === 'juego' ? ' <span class="chip" style="background:#eef2ff;color:#3730a3">🎮 juego</span>' : ''),
          ref: esc(c.codigo || d.id.slice(0, 8)),
          nro: '',
          compra: '—',
          delta: -(c.costo || 0),
          saldo: '—',
          por: (c.costo || 0) ? 'el socio' : '—',
        });
      });

      if (!arr.length) { box.innerHTML = '<div class="empty">Este socio todavía no tiene movimientos de puntos.</div>'; return; }
      arr.sort((a, b) => b.ms - a.ms);

      const sumas = arr.filter((x) => x.delta > 0).reduce((t, x) => t + x.delta, 0);
      const restas = arr.filter((x) => x.delta < 0).reduce((t, x) => t - x.delta, 0);
      box.innerHTML =
        `<div class="small muted" style="margin-bottom:10px">${arr.length} movimiento${arr.length === 1 ? '' : 's'} · sumados <b style="color:#2e9e5b">+${fmt(sumas)}</b> · canjeados <b style="color:#c0392b">−${fmt(restas)}</b> · saldo actual <b style="color:#F58220">${fmt(s.puntos)}</b></div>` +
        `<div style="overflow-x:auto"><table><thead><tr><th>Fecha</th><th>Motivo</th><th>Ticket / código</th><th>Compra</th><th>Puntos</th><th>Saldo</th><th>Cargó</th>${esAdm ? '<th></th>' : ''}</tr></thead><tbody>` +
        arr.map((x) => `<tr>
            <td class="small">${x.fechaTxt}</td>
            <td>${x.motivo}</td>
            <td class="small">${x.ref}${x.nro ? ` <button class="btn btn-ghost btn-sm" data-foto="${esc(x.nro)}" title="Ver la foto del ticket">📷</button>` : ''}</td>
            <td class="small">${x.compra}</td>
            <td><b style="color:${x.delta < 0 ? '#c0392b' : '#2e9e5b'}">${x.delta < 0 ? '−' : '+'}${fmt(Math.abs(x.delta))}</b></td>
            <td class="small">${x.saldo}</td>
            <td class="small">${x.por}</td>
            ${esAdm ? `<td>${x.anulable ? `<button class="btn btn-ghost btn-sm" data-anular="${esc(x.logId)}" title="Eliminar esta carga (fue un error): se restan los puntos y queda registrado">🗑️</button>` : x.anulada ? '<span class="chip" style="background:#f6e7e4;color:#c0392b">anulada</span>' : ''}</td>` : ''}
          </tr>`).join('') + `</tbody></table></div>` +
        `<div class="small muted" style="margin-top:8px">Los <b>canjes</b> los hace el socio desde su celular: por eso no tienen “saldo” ni quién los cargó — el respaldo es el código del voucher. La columna <b>Compra</b> aparece en las cargas hechas desde esta versión.` +
        (arr.length >= 300 ? ' Se muestran los primeros 300 movimientos.' : '') + `</div>` +
        `<div id="hp-juego"></div>`;
      box.querySelectorAll('[data-foto]').forEach((b) => b.onclick = () => verFotoTicket(b.dataset.foto));
      box.querySelectorAll('[data-anular]').forEach((b) => b.onclick = () => {
        const x = logs.find((l) => l._id === b.dataset.anular); if (x) anularCarga(s, x, () => { m.close ? m.close() : null; historialPuntos(Object.assign({}, s, { puntos: Math.max(0, (s.puntos || 0) - (x.delta || 0)) })); });
      });
      partidasDelSocio(s, box.querySelector('#hp-juego'));
    }).catch(() => { box.innerHTML = '<div class="empty">No se pudo cargar el historial.</div>'; });
  }

  /* La foto del ticket que respalda una carga. Se guarda aparte del ticket
     (/ticket_fotos) para no arrastrar la imagen en cada lectura del historial:
     se baja SOLO cuando alguien la pide. */
  function verFotoTicket(nro) {
    const m = modal({
      title: 'Ticket N° ' + nro, width: 520,
      bodyHTML: '<div id="tf-body" class="empty">Buscando la foto…</div>',
      footHTML: '<button class="btn btn-ghost" data-no>Cerrar</button>',
      onMount(mm, close) { mm.querySelector('[data-no]').onclick = close; },
    });
    const box = m.node.querySelector('#tf-body');
    db().collection('ticket_fotos').doc(String(nro)).get().then((d) => {
      const foto = d.exists ? (d.data().foto || '') : '';
      box.className = '';
      box.innerHTML = foto
        ? `<img src="${esc(GDO.UI.imgSegura(foto))}" alt="Ticket ${esc(nro)}" style="width:100%;border-radius:10px"/>`
        : '<div class="empty">Esta carga no tiene foto guardada.<br><span class="small muted">Las cargas anteriores a esta versión, y las que hace un administrador a mano, no la tienen.</span></div>';
    }).catch(() => { box.innerHTML = '<div class="empty">No se pudo traer la foto.</div>'; });
  }

  /* ---------------- PREMIOS ---------------- */
  function renderPremios(box) {
    subs.push(db().collection('premios').onSnapshot((snap) => {
      const arr = []; snap.forEach((d) => { const x = d.data(); x._id = d.id; arr.push(x); });
      arr.sort((a, b) => (a.costo || 0) - (b.costo || 0));
      box.innerHTML =
        `<div style="margin-bottom:12px;display:flex;flex-wrap:wrap;gap:8px;align-items:center">` +
          `<button class="btn" id="pr-add">＋ Nuevo premio</button>` +
          (arr.length
            ? `<button class="btn btn-ghost" id="pr-act">✅ Activar seleccionados</button>` +
              `<button class="btn btn-ghost" id="pr-des">🚫 Desactivar seleccionados</button>` +
              `<button class="btn btn-ghost" id="pr-delsel" style="color:#c0392b">🗑 Eliminar seleccionados</button>`
            : '') +
        `</div>` +
        (arr.length
          ? `<table><thead><tr><th style="width:34px"><input type="checkbox" id="pr-all" title="Seleccionar todos"/></th><th></th><th>Premio</th><th>Costo</th><th>Estado</th><th></th></tr></thead><tbody>` +
            arr.map((p) => `<tr>
              <td><input type="checkbox" data-selp="${esc(p._id)}"/></td>
              <td style="font-size:22px">${esc(p.ico || '🎁')}</td>
              <td>${esc(p.nombre || '')}</td>
              <td><b style="color:#F58220">${fmt(p.costo)}</b> pts</td>
              <td>${p.activo ? '<span class="chip chip-entreg">Activo</span>' : '<span class="chip chip-no">Inactivo</span>'}</td>
              <td class="t-actions"><button class="btn btn-ghost btn-sm" data-edit="${esc(p._id)}">✎</button><button class="btn btn-ghost btn-sm" data-del="${esc(p._id)}">🗑</button></td>
            </tr>`).join('') + `</tbody></table>`
          : '<div class="empty">No hay premios cargados. Agregá el primero.</div>');
      box.querySelector('#pr-add').onclick = () => premioModal(null);
      if (arr.length) {
        // Casillero "todos" (arriba): tilda/destilda todos. Cada premio tiene el suyo,
        // así podés excluir alguno antes de activar/desactivar/eliminar.
        const all = box.querySelector('#pr-all');
        all.onchange = () => box.querySelectorAll('[data-selp]').forEach((cb) => { cb.checked = all.checked; });
        // Ids de los premios TILDADOS ahora mismo (lectura directa del DOM).
        const seleccion = () => Array.prototype.map.call(box.querySelectorAll('[data-selp]:checked'), (cb) => cb.dataset.selp);
        // Aplica una operación de batch sobre los tildados, con confirmación.
        const sobreSel = (verbo, fn, hecho) => {
          const ids = seleccion();
          if (!ids.length) { toast('Tildá al menos un premio.', 'error'); return; }
          confirmDlg('¿' + verbo + ' ' + ids.length + ' premio(s) seleccionado(s)?', () => {
            const batch = db().batch();
            ids.forEach((id) => fn(batch, db().collection('premios').doc(id)));
            batch.commit().then(() => toast(ids.length + ' premio(s) ' + hecho + '.')).catch(() => toast('No se pudo.', 'error'));
          });
        };
        box.querySelector('#pr-act').onclick = () => sobreSel('Activar', (b, ref) => b.update(ref, { activo: true }), 'activado(s)');
        box.querySelector('#pr-des').onclick = () => sobreSel('Desactivar', (b, ref) => b.update(ref, { activo: false }), 'desactivado(s)');
        box.querySelector('#pr-delsel').onclick = () => sobreSel('⚠️ ELIMINAR (no se puede deshacer)', (b, ref) => b.delete(ref), 'eliminado(s)');
      }
      box.querySelectorAll('[data-edit]').forEach((b) => b.onclick = () => premioModal(arr.find((x) => x._id === b.dataset.edit)));
      box.querySelectorAll('[data-del]').forEach((b) => b.onclick = () => {
        const p = arr.find((x) => x._id === b.dataset.del);
        confirmDlg('¿Borrar el premio "' + (p.nombre || '') + '"?', () => {
          db().collection('premios').doc(p._id).delete().then(() => toast('Premio borrado.')).catch(() => toast('No se pudo borrar.', 'error'));
        });
      });
    }, () => { box.innerHTML = '<div class="empty">No se pudieron cargar los premios.</div>'; }));
  }

  function premioModal(p) {
    const ed = !!p;
    modal({
      title: ed ? 'Editar premio' : 'Nuevo premio', width: 440,
      bodyHTML:
        `<label style="font-size:13px;color:#5b6470;font-weight:600">Emoji / ícono</label>` +
        `<input id="pm-ico" type="text" maxlength="2" value="${ed ? esc(p.ico || '') : '🎁'}" style="width:80px;padding:11px;border:1px solid #cfd4da;border-radius:9px;font-size:18px;text-align:center"/>` +
        `<label style="font-size:13px;color:#5b6470;font-weight:600;margin-top:10px;display:block">Nombre del premio</label>` +
        `<input id="pm-nom" type="text" value="${ed ? esc(p.nombre || '') : ''}" placeholder="ej: 1 kg de hamburguesas de pollo" style="width:100%;padding:11px;border:1px solid #cfd4da;border-radius:9px;font-size:15px"/>` +
        `<label style="font-size:13px;color:#5b6470;font-weight:600;margin-top:10px;display:block">Valor del premio $ <span style="font-weight:400;color:#8a93a0">(precio de venta del producto, o monto del voucher)</span></label>` +
        `<input id="pm-valor" type="number" inputmode="numeric" min="1" value="${ed ? (p.valorPesos || '') : ''}" placeholder="ej: 7000" style="width:100%;padding:11px;border:1px solid #cfd4da;border-radius:9px;font-size:15px"/>` +
        `<div class="small muted" style="margin-top:4px">Puntos sugeridos = valor ÷ 2 (devolvés ~2% del valor). Lo podés ajustar abajo.</div>` +
        `<label style="font-size:13px;color:#5b6470;font-weight:600;margin-top:10px;display:block">Costo en Puntos GDO</label>` +
        `<input id="pm-costo" type="number" inputmode="numeric" min="1" value="${ed ? (p.costo || '') : ''}" placeholder="ej: 3500" style="width:100%;padding:11px;border:1px solid #cfd4da;border-radius:9px;font-size:15px"/>` +
        `<label style="display:flex;align-items:center;gap:8px;margin-top:12px;font-size:14px;cursor:pointer"><input id="pm-act" type="checkbox" ${(!ed || p.activo) ? 'checked' : ''}/> Activo (visible para los socios)</label>`,
      footHTML: `<button class="btn btn-ghost" data-no>Cancelar</button><button class="btn" data-yes>Guardar</button>`,
      onMount(m, close) {
        // Al escribir el VALOR en $, sugiere los puntos (valor ÷ 2 = 2% de devolución).
        const cp = m.querySelector('#pm-valor'), cpts = m.querySelector('#pm-costo');
        cp.oninput = () => { const v = parseInt(cp.value, 10) || 0; if (v > 0) cpts.value = Math.round(v / 2); };
        m.querySelector('[data-no]').onclick = close;
        m.querySelector('[data-yes]').onclick = () => {
          const ico = (m.querySelector('#pm-ico').value || '🎁').trim() || '🎁';
          const nom = (m.querySelector('#pm-nom').value || '').trim();
          const valorPesos = parseInt(cp.value, 10) || 0;
          const costo = parseInt(cpts.value, 10);
          const activo = m.querySelector('#pm-act').checked;
          if (!nom) { toast('Poné el nombre del premio.', 'error'); return; }
          if (!costo || costo <= 0) { toast('Poné el costo en puntos.', 'error'); return; }
          const data = { ico: ico, nombre: nom, costo: costo, valorPesos: valorPesos, activo: activo };
          const ref = ed ? db().collection('premios').doc(p._id) : db().collection('premios').doc();
          const op = ed ? ref.update(data) : ref.set(data);
          op.then(() => { toast('Premio guardado.'); close(); }).catch(() => toast('No se pudo guardar.', 'error'));
        };
      },
    });
  }

  /* ==================== PANTALLA DE MOSTRADOR DEL JUEGO ====================
     El lado interno: nada de esto lo ve el cliente. Tiene la configuración del
     día, el alta de la partida (socio + ticket) y el ESPEJO EN VIVO.
     El espejo NO cuesta escrituras: la partida solo se escribe dos veces (al
     arrancar y al frenar). El cronómetro de acá se calcula solo, restando
     inicioTs del reloj, así el cajero ve correr el tiempo igual que el cliente. */
  const jm = (ms) => { const s = Math.floor(ms / 1000), c = Math.floor((ms % 1000) / 10);
    return ('0' + s).slice(-2) + '.' + ('0' + c).slice(-2); };

  function renderJuego(box) {
    // El CAJERO solo activa partidas: no define el premio ni el objetivo del día
    // (eso cambia lo que se entrega) y no accede al demo.
    const cajero = esCajero();
    box.innerHTML = `
      <style>
        /* Esta pantalla se usa en el CELULAR, en el mostrador: todo mobile-first.
           En pantalla chica cada control ocupa el ancho completo y las filas del
           log se apilan, en vez de pelearse por el espacio en una sola línea. */
        #jg-grid{display:grid;grid-template-columns:1fr;gap:14px}
        #jg-campos{display:grid;grid-template-columns:1fr;gap:10px}
        #jg-campos label{display:block;margin-bottom:3px}
        #jg-campos input{width:100%;padding:12px;border:1px solid #cfd4da;border-radius:9px;font-size:16px;font-family:inherit}
        #jg-cfgcampos{display:grid;grid-template-columns:1fr;gap:10px}
        #jg-cfgcampos input{width:100%;padding:12px;border:1px solid #cfd4da;border-radius:9px;font-size:16px;font-family:inherit}
        #jg-filtros{display:grid;grid-template-columns:1fr 1fr;gap:8px;padding:10px 12px;
                    border-bottom:1px solid var(--gris-bd);background:#fafbfc}
        #jg-filtros select,#jg-filtros input{width:100%;padding:9px;border:1px solid #cfd4da;
                    border-radius:8px;font-size:14px;font-family:inherit;background:#fff}
        #jg-filtros .full{grid-column:1 / -1}
        /* Fila del log: el dato manda, y la hora y los botones van abajo. */
        .jg-fila{padding:11px 13px;border-bottom:1px solid #eee;font-size:13.5px;line-height:1.45}
        .jg-fila .jg-pie{display:flex;align-items:center;gap:8px;margin-top:7px;flex-wrap:wrap}
        .jg-fila .jg-hora{margin-left:auto;font-size:11.5px;color:#8a8a8a;white-space:nowrap}
        .jg-fila .jg-chk{width:18px;height:18px;flex:none}
        @media(min-width:620px){
          #jg-campos{grid-template-columns:repeat(2,1fr)}
          #jg-cfgcampos{grid-template-columns:2fr 4fr 1.4fr}
          #jg-filtros{grid-template-columns:auto auto 1fr auto}
          #jg-filtros .full{grid-column:auto}
        }
      </style>
      <div id="jg-grid">
        <div style="background:#fff;border:1px solid var(--gris-bd);border-radius:12px;overflow:hidden">
          ${cajero ? `<div style="background:#fff7ef;border-left:4px solid #F58220;padding:12px 16px">
            <div class="small" style="font-weight:800;letter-spacing:.08em;color:#a85f1a;text-transform:uppercase">Premio de hoy</div>
            <div id="jg-cfgro" class="small" style="margin-top:6px;color:#5b6470">Consultando…</div>
          </div>` : `<div style="background:#fff7ef;border-left:4px solid #F58220;padding:12px 16px">
            <div class="small" style="font-weight:800;letter-spacing:.08em;color:#a85f1a;text-transform:uppercase">Configuración del día</div>
            <div id="jg-cfgcampos" style="margin-top:8px">
              <div><label class="small" style="color:#5b6470;font-weight:600">Objetivo (seg)</label>
                <input id="jg-obj" type="number" step="0.01" min="1" max="60"/></div>
              <div><label class="small" style="color:#5b6470;font-weight:600">Premio</label>
                <input id="jg-prem" type="text" placeholder="ej: 1 kg de hamburguesas"/></div>
              <div><label class="small" style="color:#5b6470;font-weight:600">Unidades</label>
                <input id="jg-uni" type="number" min="0"/></div>
            </div>
            <div style="margin-top:8px;display:flex;gap:8px;align-items:center">
              <button class="btn btn-sm" id="jg-guardar">Guardar el día</button>
              <span class="small muted" id="jg-cfgmsg"></span>
            </div>
          </div>`}
          <div style="padding:14px 16px">
            <div id="jg-campos">
              <div><label class="small" style="color:#5b6470;font-weight:600">N° de socio</label>
                <input id="jg-socio" type="number" inputmode="numeric" placeholder="ej: 12"/></div>
              <div><label class="small" style="color:#5b6470;font-weight:600">N° de ticket</label>
                <input id="jg-ticket" type="text" inputmode="numeric" placeholder="ej: 10080"/></div>
            </div>
            <div class="small muted" style="margin-top:8px">💵 El mínimo de <b>$30.000</b> lo controlás vos en el mostrador, mirando el ticket. No hace falta cargarlo acá.</div>
            <button class="btn" id="jg-activar" style="width:100%;margin-top:12px;font-size:16px;letter-spacing:.06em">ACTIVAR PARTIDA</button>
            <div class="small" id="jg-msg" style="margin-top:8px;min-height:18px"></div>
            ${cajero ? '' : '<button class="btn btn-ghost btn-sm" id="jg-demo" style="width:100%;margin-top:6px">▶ Ver demo (no consume partida)</button>'}
          </div>
        </div>

        <div style="background:#fff;border:1px solid var(--gris-bd);border-radius:12px;overflow:hidden">
          <div class="small" style="padding:11px 16px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:#5b6470;border-bottom:1px solid var(--gris-bd)">En vivo</div>
          <div id="jg-filtros">
            <select id="jg-fres">
              <option value="">Todas</option><option value="si">Solo ganadores</option><option value="no">Solo no ganadores</option>
            </select>
            <input id="jg-fsoc" type="number" inputmode="numeric" placeholder="N° socio"/>
            <select id="jg-fcant">
              <option value="10">Mostrar 10</option><option value="50">Mostrar 50</option>
              <option value="100">Mostrar 100</option><option value="0">Mostrar todas</option>
            </select>
            ${cajero ? '' : '<button class="btn btn-ghost btn-sm full" id="jg-del" style="color:#c0392b;white-space:nowrap">🗑 Eliminar</button>'}
          </div>
          <div style="background:#111;padding:22px;text-align:center">
            <div id="jg-espejo" style="font-family:monospace;font-size:44px;font-weight:700;color:#F58220;letter-spacing:2px">00.00</div>
            <div id="jg-espejoL" class="small" style="color:#8a8a8a;letter-spacing:.14em;text-transform:uppercase;margin-top:4px">Sin actividad</div>
          </div>
          <div id="jg-log" style="max-height:280px;overflow-y:auto"></div>
        </div>
      </div>`;

    // ---- configuración del día ----
    const cfgRef = db().collection('juego_config').doc('dia');
    let cfg = null;
    subs.push(cfgRef.onSnapshot((d) => {
      cfg = d.exists ? d.data() : null;
      // Vista del cajero: solo lectura, sin poder cambiar objetivo ni premio.
      const ro = box.querySelector('#jg-cfgro');
      if (ro) {
        ro.innerHTML = (cfg && cfg.fecha === hoyISO())
          ? `Objetivo <b style="color:#F58220">${(cfg.objetivoMs / 1000).toFixed(2)} s</b> · ${esc(cfg.premioIco || '🎁')} <b>${esc(cfg.premioNombre || '')}</b> · quedan <b>${cfg.unidades != null ? cfg.unidades : 0}</b>`
          : '<b style="color:#c0392b">Todavía no se cargó el premio de hoy.</b> Avisale al administrador.';
        return;
      }
      const o = box.querySelector('#jg-obj'), p = box.querySelector('#jg-prem'), u = box.querySelector('#jg-uni');
      if (document.activeElement !== o) o.value = cfg && cfg.objetivoMs ? (cfg.objetivoMs / 1000).toFixed(2) : '10.00';
      if (document.activeElement !== p) p.value = (cfg && cfg.premioNombre) || '';
      if (document.activeElement !== u) u.value = cfg && cfg.unidades != null ? cfg.unidades : 5;
      const msg = box.querySelector('#jg-cfgmsg');
      msg.innerHTML = (cfg && cfg.fecha === hoyISO())
        ? '<span style="color:#2e9e5b">✓ Cargado para hoy</span>'
        : '<span style="color:#c0392b">Falta guardarlo para hoy</span>';
    }, (e) => { if (esPermiso(e)) avisoReglas(); }));

    if (!cajero) box.querySelector('#jg-guardar').onclick = () => {
      const seg = parseFloat(box.querySelector('#jg-obj').value);
      const prem = (box.querySelector('#jg-prem').value || '').trim();
      const uni = parseInt(box.querySelector('#jg-uni').value, 10);
      if (!seg || seg <= 0) { toast('Poné el objetivo en segundos.', 'error'); return; }
      if (!prem) { toast('Poné el premio del día.', 'error'); return; }
      cfgRef.set({ fecha: hoyISO(), objetivoMs: Math.round(seg * 1000), premioNombre: prem,
                   premioIco: (cfg && cfg.premioIco) || '🎁', unidades: isNaN(uni) ? 0 : uni,
                   por: staffUid(), ts: FV().serverTimestamp() }, { merge: true })
        .then(() => toast('✓ Día guardado.'))
        .catch((e) => { if (esPermiso(e)) avisoReglas(); else toast('No se pudo guardar.', 'error'); });
    };

    // ---- activar partida por N° de socio ----
    box.querySelector('#jg-activar').onclick = () => {
      const nro = parseInt(box.querySelector('#jg-socio').value, 10);
      const tk = (box.querySelector('#jg-ticket').value || '').trim();
      const msg = box.querySelector('#jg-msg');
      const fail = (t) => { msg.innerHTML = '<b style="color:#c0392b">' + esc(t) + '</b>'; };
      if (!nro) { fail('Poné el N° de socio.'); return; }
      if (!tk) { fail('Poné el N° de ticket.'); return; }
      // El mínimo de compra NO se carga: es un control físico del mostrador
      // (el cajero mira el ticket). Pedirlo acá solo hacía más lento el proceso.
      const monto = 0;
      msg.innerHTML = 'Buscando al socio…';
      db().collection('clientes').where('nroSocio', '==', nro).limit(1).get().then((s) => {
        if (s.empty) { fail('No hay ningún socio con el N° ' + nro + '.'); return; }
        const soc = s.docs[0].data(); soc._id = s.docs[0].id;
        msg.innerHTML = 'Habilitando a <b>' + esc(soc.nombre || '') + '</b>…';
        return activarPartida(soc, tk, monto).then(() => {
          msg.innerHTML = '<b style="color:#2e9e5b">✓ Partida habilitada a ' + esc(soc.nombre || '') + '. Tiene 60 s para arrancar.</b>';
          box.querySelector('#jg-ticket').value = ''; box.querySelector('#jg-socio').value = '';
        });
      }).catch((e) => {
        const m = (e && e.message) || '';
        if (esPermiso(e)) { avisoReglas(); fail('Faltan publicar las reglas de Firestore.'); return; }
        fail(m === 'yajugo' ? 'Esta persona ya jugó hoy (el límite es por DNI).'
           : m === 'ticketusado' ? 'Ese N° de ticket ya se usó para una partida. Cada ticket habilita una sola.'
           : m === 'sindni' ? 'El socio no tiene DNI cargado: no se puede aplicar el límite diario.'
           : m === 'sincfg' ? (cajero ? 'Todavía no se cargó el premio de hoy. Avisale al administrador.' : 'Primero guardá el objetivo y el premio del día.')
           : 'No se pudo habilitar. Reintentá.');
      });
    };

    if (!cajero) box.querySelector('#jg-demo').onclick = () => demoJuego(cfg);

    // ---- espejo en vivo + log ----
    let espejoRaf = null;
    let todas = [];
    // Se traen TODAS las partidas (no solo las de hoy) para poder filtrar por socio
    // y ver su historial completo. El espejo sigue mirando solo las de hoy.
    subs.push(db().collection('partidas').limit(500).onSnapshot((snap) => {
      todas = []; snap.forEach((d) => { const x = d.data(); x._id = d.id; todas.push(x); });
      const ms = (t) => (t && t.toMillis ? t.toMillis() : 0);
      todas.sort((a, b) => (ms(b.habilitadaTs) || 0) - (ms(a.habilitadaTs) || 0));
      pintarLog(); pintarEspejo();
    }, (e) => { if (esPermiso(e)) avisoReglas(); }));

    ['#jg-fres', '#jg-fsoc', '#jg-fcant'].forEach((s) => {
      const el = box.querySelector(s); if (el) el.oninput = el.onchange = pintarLog;
    });

    function pintarLog() {
      const log = box.querySelector('#jg-log');
      if (!log) return;
      const fres = (box.querySelector('#jg-fres') || {}).value || '';
      const fsoc = parseInt((box.querySelector('#jg-fsoc') || {}).value, 10);
      const cant = parseInt((box.querySelector('#jg-fcant') || {}).value, 10);
      let arr = todas.filter((p) => {
        if (fres === 'si' && !(p.estado === 'jugada' && p.gano)) return false;
        if (fres === 'no' && !(p.estado === 'jugada' && !p.gano)) return false;
        if (!isNaN(fsoc) && (p.socioNro || 0) !== fsoc) return false;
        return true;
      });
      const total = arr.length;
      if (cant > 0) arr = arr.slice(0, cant);
      log.innerHTML = (arr.length ? arr.map((p) => {
        let chip, txt;
        if (p.estado === 'jugada') {
          chip = p.gano ? '<span class="chip chip-entreg">GANÓ</span>' : '<span class="chip chip-no">NO GANÓ</span>';
          txt = '<b>' + jm(p.tiempoMs || 0) + '</b> · socio ' + padNro(p.socioNro) +
                ' · ' + esc(p.socioNombre || '') +
                '<br><span class="small muted">Ticket ' + esc(p.ticketNro || '—') +
                ' · objetivo ' + jm(p.objetivoMs || 0) + ' · ' + esc(p.fecha || '') + '</span>';
        } else if (p.estado === 'jugando') {
          chip = '<span class="chip chip-ruta">JUGANDO</span>';
          txt = 'Arrancó el reloj · socio ' + padNro(p.socioNro);
        } else if (p.venceMs && Date.now() > p.venceMs) {
          chip = '<span class="chip chip-salt">VENCIDA</span>';
          txt = 'Venció sin jugar · socio ' + padNro(p.socioNro);
        } else {
          chip = '<span class="chip chip-pend">ACTIVADA</span>';
          txt = 'Activada · socio ' + padNro(p.socioNro) + ' · ticket ' + esc(p.ticketNro || '') + ' · objetivo ' + jm(p.objetivoMs || 0);
        }
        const dm = p.demo ? ' <span class="chip" style="background:#fff3cd;color:#7a5c00">DEMO</span>' : '';
        // Si la partida se ganó, desde acá se puede emitir (o reemitir) el voucher.
        // Sirve cuando el celular del socio no llegó a crearlo: el premio ya está
        // ganado y el comprobante no puede quedar colgado.
        const vch = (p.estado === 'jugada' && p.gano)
          ? ` <button class="btn btn-ghost btn-sm" data-vch="${esc(p._id)}" title="Emitir el voucher de este premio">🎟️ Voucher</button>` : '';
        // Fila apilada: primero el dato, y abajo estado, acciones y hora. En el
        // celular no entra todo en una línea sin quedar ilegible.
        return `<div class="jg-fila">
          <div>${txt}</div>
          <div class="jg-pie">
            ${cajero ? '' : `<input type="checkbox" class="jg-chk" data-selp2="${esc(p._id)}"/>`}
            ${chip}${dm}${vch}
            <span class="jg-hora">${horaCorta(p.habilitadaTs)}</span>
          </div></div>`;
      }).join('') : '<div class="empty" style="padding:18px">Ninguna partida coincide con el filtro.</div>') +
        `<div class="small muted" style="padding:9px 14px;text-align:center;border-top:1px solid #eee">
           Mostrando ${arr.length} de ${total} partida${total === 1 ? '' : 's'}</div>`;
      log.querySelectorAll('[data-vch]').forEach((b) => b.onclick = () => {
        const p = todas.find((x) => x._id === b.dataset.vch);
        if (p) emitirVoucherJuego(p);
      });
    }

    const delB = box.querySelector('#jg-del');
    if (delB) delB.onclick = () => {
      const ids = Array.prototype.map.call(box.querySelectorAll('[data-selp2]:checked'), (cb) => cb.dataset.selp2);
      if (!ids.length) { toast('Tildá al menos una partida.', 'error'); return; }
      confirmDlg(
        '⚠️ ¿ELIMINAR ' + ids.length + ' partida(s)? Se borra también su voucher y se liberan el candado del día y el N° de ticket, ' +
        'así esa persona puede volver a jugar y ese ticket se puede reutilizar. No se puede deshacer.',
        () => {
          const batch = db().batch();
          ids.forEach((id) => {
            const p = todas.find((x) => x._id === id); if (!p) return;
            batch.delete(db().collection('partidas').doc(id));
            batch.delete(db().collection('canjes').doc(id));                       // su voucher, si lo tenía
            if (p.dni && p.fecha) batch.delete(db().collection('juego_dias').doc(p.dni + '_' + p.fecha));
            if (p.ticketNro) batch.delete(db().collection('juego_tickets').doc(String(p.ticketNro)));
          });
          batch.commit()
            .then(() => toast('Se eliminaron ' + ids.length + ' partida(s).'))
            .catch((e) => { if (esPermiso(e)) avisoReglas(); else toast('No se pudo eliminar.', 'error'); });
        }
      );
    };

    // El espejo sigue a la partida abierta: mientras esté 'jugando' el reloj
    // corre acá solo, calculado desde inicioTs. Sin escrituras extra.
    // Mira SOLO las de hoy: los filtros del log no lo afectan.
    function pintarEspejo() {
      const hoyArr = todas.filter((p) => p.fecha === hoyISO());
      const viva = hoyArr.find((p) => p.estado === 'jugando') || hoyArr.find((p) => p.estado === 'habilitada' && p.venceMs > Date.now());
      const ult = hoyArr.find((p) => p.estado === 'jugada');
      const esp = box.querySelector('#jg-espejo'), espL = box.querySelector('#jg-espejoL');
      if (espejoRaf) { cancelAnimationFrame(espejoRaf); espejoRaf = null; }
      if (viva && viva.estado === 'jugando' && viva.inicioTs) {
        const t0 = viva.inicioTs.toMillis();
        const correr = () => {
          if (!document.body.contains(esp)) return;
          esp.textContent = jm(Math.max(0, Date.now() - t0));
          espL.textContent = 'Socio ' + padNro(viva.socioNro) + ' · jugando';
          espejoRaf = requestAnimationFrame(correr);
        };
        correr();
      } else if (viva) {
        esp.textContent = '00.00'; espL.textContent = 'Socio ' + padNro(viva.socioNro) + ' · esperando que arranque';
      } else if (ult) {
        esp.textContent = jm(ult.tiempoMs || 0);
        espL.textContent = 'Socio ' + padNro(ult.socioNro) + ' — ' + (ult.gano ? 'GANÓ' : 'no ganó');
      } else {
        esp.textContent = '00.00'; espL.textContent = 'Sin actividad';
      }
    }
  }

  /* ---------------- DEMO DEL JUEGO ----------------
     Para mostrarlo en el mostrador o capacitar al personal. Corre ENTERO en el
     navegador: no escribe en Firestore, no crea partidas, no toca el candado
     diario y no gasta unidades del premio. El objetivo se puede bajar a 2 s para
     mostrar rápido la pantalla de premio sin tener que acertar 10,00. */
  function demoJuego(cfg) {
    const objIni = (cfg && cfg.objetivoMs) ? (cfg.objetivoMs / 1000).toFixed(2) : '10.00';
    const premio = (cfg && cfg.premioNombre) || 'Premio del día';
    const ico = (cfg && cfg.premioIco) || '🎁';
    let t0 = 0, raf = null, corriendo = false, objMs = Math.round(parseFloat(objIni) * 1000);

    const m = modal({
      title: '▶ Demo del juego · DIEZ EXACTO', width: 420,
      bodyHTML:
        `<div style="background:#fff3cd;border-left:4px solid #e0a800;color:#7a5c00;border-radius:9px;padding:9px 12px;font-size:12.5px;margin-bottom:12px">
           <b>Es una demostración.</b> No consume la partida del socio, no gasta unidades del premio ni deja registro.</div>` +
        `<label style="font-size:13px;color:#5b6470;font-weight:600">Objetivo (seg) <span style="font-weight:400;color:#8a93a0">bajalo a 2.00 para mostrar rápido el premio</span></label>` +
        `<input id="dm-obj" type="number" step="0.01" min="0.5" max="60" value="${objIni}" style="width:100%;padding:10px;border:1px solid #cfd4da;border-radius:9px;font-size:15px"/>` +
        `<div id="dm-pant" style="background:#FBF9F6;border:1px solid #E6E0D8;border-radius:14px;padding:22px;text-align:center;margin-top:12px">
           <div style="font-size:10px;letter-spacing:.2em;text-transform:uppercase;color:#6B6660">Pará el reloj en</div>
           <div id="dm-obj-v" style="font-family:Georgia,serif;font-size:44px;font-weight:700;color:#F58220;line-height:1">${objIni}</div>
           <div id="dm-crono" style="font-family:monospace;font-size:42px;font-weight:700;color:#141210;margin-top:14px;letter-spacing:1px">00.00</div>
           <div style="font-size:9.5px;letter-spacing:.16em;text-transform:uppercase;color:#6B6660;margin-top:2px">Segundos · centésimas</div>
           <button id="dm-push" style="margin-top:16px;width:120px;height:120px;border-radius:50%;border:0;cursor:pointer;font-family:Georgia,serif;font-size:26px;font-weight:700;color:#2A1200;background:radial-gradient(115% 115% at 50% 8%,#FFC48A,#F58220 46%,#7A3B0A);box-shadow:0 8px 0 -2px #050505">DALE</button>
           <div id="dm-res" style="margin-top:14px;min-height:56px"></div>
         </div>`,
      footHTML: `<button class="btn btn-ghost" data-reset>↺ Reiniciar</button><button class="btn" data-no>Cerrar</button>`,
      onMount(mm, close) {
        const $ = (s) => mm.querySelector(s);
        const pinta = (ms) => { const sg = Math.floor(ms / 1000), c = Math.floor((ms % 1000) / 10);
          $('#dm-crono').textContent = ('0' + sg).slice(-2) + '.' + ('0' + c).slice(-2); };
        const parar = () => { if (raf) cancelAnimationFrame(raf); raf = null; };
        const reset = () => {
          parar(); corriendo = false; pinta(0);
          $('#dm-crono').style.color = '#141210';
          $('#dm-push').textContent = 'DALE'; $('#dm-push').disabled = false;
          $('#dm-res').innerHTML = '';
        };
        $('#dm-obj').oninput = () => {
          const v = parseFloat($('#dm-obj').value) || 10;
          objMs = Math.round(v * 1000); $('#dm-obj-v').textContent = v.toFixed(2); reset();
        };
        const tick = () => { pinta(performance.now() - t0); raf = requestAnimationFrame(tick); };
        $('#dm-push').onclick = () => {
          if (!corriendo) {
            corriendo = true; t0 = performance.now(); tick();
            $('#dm-push').textContent = 'PARÁ'; $('#dm-crono').style.color = '#F58220';
            $('#dm-res').innerHTML = '';
          } else {
            corriendo = false; parar();
            const ms = Math.floor(performance.now() - t0); pinta(ms);
            $('#dm-crono').style.color = '#141210';
            $('#dm-push').textContent = 'DALE';
            // Mismo criterio que el juego real: acierto exacto, truncado a la centésima.
            const gano = Math.floor(ms / 10) === Math.floor(objMs / 10);
            const dif = (ms - objMs) / 1000;
            $('#dm-res').innerHTML = gano
              ? `<div style="background:#111;color:#fff;border-left:5px solid #2e9e5b;border-radius:12px;padding:14px">
                   <div style="font-size:30px">🎉</div><b style="font-size:17px">¡GANASTE!</b>
                   <div style="font-size:26px;margin-top:4px">${esc(ico)}</div>
                   <div style="font-size:14px;font-weight:700">${esc(premio)}</div></div>`
              : `<div style="background:#111;color:#fff;border-left:5px solid #6B6660;border-radius:12px;padding:14px">
                   <b style="font-size:17px">CASI</b>
                   <div style="font-size:22px;color:#F58220;font-weight:700;margin-top:2px">${dif < 0 ? '−' : '+'}${Math.abs(dif).toFixed(2)} s</div>
                   <div class="small" style="color:#bbb">del objetivo</div></div>`;
          }
        };
        mm.querySelector('[data-reset]').onclick = reset;
        mm.querySelector('[data-no]').onclick = () => { parar(); close(); };
      },
    });
    return m;
  }

  // Expuesto: el demo no necesita datos ni sesión, así que se puede abrir desde
  // cualquier lado (por ejemplo para capacitar al personal sin entrar al Club).
  GDO.Views.demoJuego = demoJuego;

  /* Emite (o muestra) el voucher de una partida GANADA, desde el mostrador.
     El id del voucher es el de la partida, así que esto nunca duplica: si ya
     existe, lo dice y no vuelve a escribir. Lo crea el PERSONAL, que siempre
     estuvo autorizado a crear vouchers — no depende de las reglas nuevas. */
  function emitirVoucherJuego(p) {
    const ref = db().collection('canjes').doc(p._id);
    ref.get().then((d) => {
      if (d.exists) {
        const v = d.data();
        modal({
          title: '🎟️ Voucher del premio', width: 420,
          bodyHTML:
            `<p style="margin:0 0 8px;font-size:15px">${esc(p.premioIco || '🎁')} <b>${esc(p.premioNombre || '')}</b></p>` +
            `<p class="small muted" style="margin:0 0 10px">Socio ${esc(p.socioNombre || '')} · N° ${padNro(p.socioNro)}</p>` +
            `<div style="font-family:monospace;font-size:20px;letter-spacing:2px;color:#F58220;font-weight:700;background:#fff7ef;border:1px dashed #f3cda0;border-radius:10px;padding:12px;text-align:center">${esc(v.codigo || '')}</div>` +
            `<div class="note" style="margin-top:10px">${v.usado
              ? '⚠️ Este voucher <b>ya fue entregado</b>.'
              : 'Ya estaba emitido. El socio lo ve en <b>Mis canjes</b> del Club, con su QR.'}</div>`,
          footHTML: `<button class="btn" data-no>Cerrar</button>`,
          onMount(m, close) { m.querySelector('[data-no]').onclick = close; },
        });
        return;
      }
      confirmDlg(
        'Emitir el voucher del premio "' + (p.premioNombre || '') + '" para ' + (p.socioNombre || 'el socio') +
        ' (N° ' + padNro(p.socioNro) + ')? Le va a aparecer en Mis canjes, con su QR, y vence hoy al cierre.',
        () => {
          const fin = new Date(); fin.setHours(23, 59, 59, 999);
          const a = new Uint8Array(6);
          if (window.crypto && crypto.getRandomValues) crypto.getRandomValues(a);
          else for (let k = 0; k < a.length; k++) a[k] = Math.floor(Math.random() * 256);
          let hex = ''; for (let i = 0; i < a.length; i++) hex += ('0' + a[i].toString(16)).slice(-2);
          hex = hex.toUpperCase();
          const codigo = 'GDO-' + hex.slice(0, 4) + '-' + hex.slice(4, 8) + '-' + hex.slice(8, 12);
          ref.set({
            clienteUid: p.clienteUid, origen: 'juego', partidaId: p._id,
            premioNombre: p.premioNombre || '', premioIco: p.premioIco || '🎁',
            costo: 0, estado: 'emitido', usado: false, codigo: codigo,
            socioNombre: p.socioNombre || '', socioNro: p.socioNro || 0,
            tiempoMs: p.tiempoMs || 0, venceMs: fin.getTime(),
            emitidoPor: staffUid(), ts: FV().serverTimestamp(),
          }).then(() => { toast('✓ Voucher emitido: ' + codigo); emitirVoucherJuego(p); })
            .catch(() => toast('No se pudo emitir el voucher.', 'error'));
        },
        'Emitir voucher', 'btn'
      );
    }).catch((e) => { if (esPermiso(e)) avisoReglas(); else toast('No se pudo consultar el voucher.', 'error'); });
  }

  // Crea la partida + el candado del día en una sola transacción.
  function activarPartida(socio, ticketNro, monto) {
    const dni = String(socio.dni || '').replace(/\D/g, '');
    const ilimitado = socio.juegoIlimitado === true;
    // Sin DNI no hay forma de aplicar el límite diario. La cuenta de DEMO no lo
    // necesita, porque justamente no usa el candado.
    if (!dni && !ilimitado) return Promise.reject(new Error('sindni'));
    return db().collection('juego_config').doc('dia').get().then((d) => {
      const cfg = d.exists ? d.data() : null;
      if (!cfg || !cfg.objetivoMs || !cfg.premioNombre || cfg.fecha !== hoyISO()) throw new Error('sincfg');
      const fecha = hoyISO();
      const pref = db().collection('partidas').doc();
      const datos = {
        clienteUid: socio._id, socioNro: socio.nroSocio || 0, socioNombre: socio.nombre || '', dni: dni,
        fecha: fecha, estado: 'habilitada', objetivoMs: cfg.objetivoMs,
        premioIco: cfg.premioIco || '🎁', premioNombre: cfg.premioNombre,
        ticketNro: String(ticketNro), monto: monto, gano: false, premioEntregado: false, demo: ilimitado,
        venceMs: Date.now() + 60000, habilitadaPor: staffUid(), habilitadaTs: FV().serverTimestamp(),
      };
      // CUENTA DE DEMO: se saltea el candado diario y el del ticket, así se puede
      // mostrar el juego las veces que haga falta. Las partidas quedan marcadas
      // demo:true para que no se confundan con las reales en el log.
      if (ilimitado) return pref.set(datos);
      const lref = db().collection('juego_dias').doc(dni + '_' + fecha);
      // TICKET ÚNICO: un ticket habilita UNA sola partida y no se puede volver a
      // usar (bases, punto 3). El candado es el propio N° de ticket como id, así
      // que el segundo intento con el mismo número choca contra el doc existente.
      const tref = db().collection('juego_tickets').doc(String(ticketNro));
      return db().runTransaction((tx) => tx.get(tref).then((td) => {
        if (td.exists) throw new Error('ticketusado');
        return tx.get(lref).then((ld) => {
          if (ld.exists) throw new Error('yajugo');
          tx.set(tref, { nro: String(ticketNro), fecha: fecha, clienteUid: socio._id, socioNro: socio.nroSocio || 0,
                         partidaId: pref.id, monto: monto, por: staffUid(), ts: FV().serverTimestamp() });
          tx.set(lref, { dni: dni, fecha: fecha, clienteUid: socio._id, partidaId: pref.id, por: staffUid(), ts: FV().serverTimestamp() });
          tx.set(pref, datos);
        });
      }));
    });
  }

  /* ---------------- CANJES / VOUCHERS ----------------
     El canje es AUTOMÁTICO: el socio ya descontó sus puntos y tiene el voucher.
     Acá el personal lo ESCANEA en el mostrador y lo marca USADO (single-use). */
  function renderCanjes(box) {
    subs.push(db().collection('canjes').onSnapshot((snap) => {
      const arr = []; snap.forEach((d) => { const x = d.data(); x._id = d.id; arr.push(x); });
      // Orden: primero los que hay que entregar (vigentes), después vencidos y usados.
      const peso = (x) => x.usado ? 2 : (vencido(x) ? 1 : 0);
      arr.sort((a, b) => (peso(a) - peso(b)) ||
        ((b.ts && b.ts.toMillis ? b.ts.toMillis() : 0) - (a.ts && a.ts.toMillis ? a.ts.toMillis() : 0)));
      const puedeBorrar = !esCajero();   // el cajero escanea pero NO elimina vouchers
      box.innerHTML =
        `<div style="margin-bottom:12px;display:flex;flex-wrap:wrap;gap:8px;align-items:center">` +
          `<button class="btn" id="cj-scan">📷 Escanear voucher</button>` +
          (arr.length && puedeBorrar ? `<button class="btn btn-ghost" id="cj-delsel" style="color:#c0392b">🗑 Eliminar seleccionados</button>` : '') +
        `</div>` +
        (arr.length
          ? `<table><thead><tr>${puedeBorrar ? '<th style="width:34px"><input type="checkbox" id="cj-all" title="Seleccionar todos"/></th>' : ''}<th>Premio</th><th>Socio</th><th>Código</th><th>Estado</th></tr></thead><tbody>` +
            arr.map((c) => `<tr>
              ${puedeBorrar ? `<td><input type="checkbox" data-selc="${esc(c._id)}"/></td>` : ''}
              <td>${esc(c.premioIco || '🎁')} ${esc(c.premioNombre || '')}
                ${c.origen === 'juego'
                  ? '<span class="chip" style="background:#fff3cd;color:#7a5c00">🎮 Juego</span>'
                  : '<span class="chip" style="background:#fff0e2;color:#a85f1a">⭐ Puntos</span>'}</td>
              <td class="small">${esc(c.socioNombre || '')}<br><span class="muted">N° ${padNro(c.socioNro)}</span></td>
              <td class="small" style="font-family:monospace">${esc(c.codigo || '')}</td>
              <td>${c.usado ? '<span class="chip chip-entreg">✔ Usado</span>'
                    : vencido(c) ? `<span class="chip chip-no">⌛ Vencido ${fechaCorta(c.venceMs)}</span>`
                    : `<span class="chip chip-pend">🎟️ Vigente</span> <span class="small muted">vence ${fechaCorta(c.venceMs)}</span>`}</td>
            </tr>`).join('') + `</tbody></table>`
          : '<div class="empty">Todavía no hay canjes. Cuando un socio canjee un premio, su voucher aparece acá.</div>');
      box.querySelector('#cj-scan').onclick = escanearVoucher;
      if (arr.length && puedeBorrar) {
        // Limpieza de vouchers (p. ej. los de prueba viejos): casillero arriba (todos)
        // + uno por voucher; "Eliminar seleccionados" borra los tildados en un batch.
        const all = box.querySelector('#cj-all');
        all.onchange = () => box.querySelectorAll('[data-selc]').forEach((cb) => { cb.checked = all.checked; });
        box.querySelector('#cj-delsel').onclick = () => {
          const ids = Array.prototype.map.call(box.querySelectorAll('[data-selc]:checked'), (cb) => cb.dataset.selc);
          if (!ids.length) { toast('Tildá al menos un voucher.', 'error'); return; }
          confirmDlg('⚠️ ¿ELIMINAR ' + ids.length + ' voucher(s) seleccionado(s)? No se puede deshacer.', () => {
            const batch = db().batch();
            ids.forEach((id) => batch.delete(db().collection('canjes').doc(id)));
            batch.commit().then(() => toast('Se eliminaron ' + ids.length + ' voucher(s).')).catch(() => toast('No se pudo.', 'error'));
          });
        };
      }
    }, () => { box.innerHTML = '<div class="empty">No se pudieron cargar los canjes.</div>'; }));
  }

  // Escáner EN LA APP: abre la cámara, lee el QR del voucher y valida SOLO (sin
  // tocar links). Apenas lee, apaga la cámara (como una foto) y marca usado.
  // Acepta el QR como link (.../#/v/<id>) o el código a mano. Vigía MutationObserver:
  // la cámara se corta sí o sí al cerrar (✕, fondo, Escape, botón) — sin esto queda
  // grabando porque sacar el div NO frena el stream.
  function escanearVoucher() {
    let h5 = null, done = false;
    modal({
      title: '📷 Escanear voucher', width: 440,
      bodyHTML:
        `<div id="qr-reader" style="width:100%;min-height:240px;background:#000;border-radius:10px;overflow:hidden"></div>` +
        `<div id="qr-msg" class="small muted" style="margin-top:8px;text-align:center">Apuntá la cámara al QR del voucher. Se valida solo y la cámara se apaga al leer.</div>` +
        `<div style="margin-top:10px;border-top:1px solid #e6e8eb;padding-top:10px">` +
          `<label style="font-size:12px;color:#5b6470;font-weight:600">¿No lee? Ingresá el código a mano</label>` +
          `<div style="display:flex;gap:6px;margin-top:4px"><input id="qr-cod" placeholder="GDO-XXXX-XXXX-XXXX" style="flex:1;padding:9px;border:1px solid #cfd4da;border-radius:8px;font-family:monospace;text-transform:uppercase"/><button class="btn btn-sm" id="qr-buscar">Validar</button></div>` +
        `</div>`,
      footHTML: `<button class="btn btn-ghost" data-no>Cerrar</button>`,
      onMount(m, close) {
        const msg = m.querySelector('#qr-msg');
        const stopCam = () => { if (h5) { const x = h5; h5 = null; try { x.stop().then(() => { try { x.clear(); } catch (e) {} }).catch(() => {}); } catch (e) {} } };
        const cerrar = () => { stopCam(); close(); };
        const _obs = new MutationObserver(() => { if (!document.body.contains(m)) { stopCam(); _obs.disconnect(); } });
        _obs.observe(document.body, { childList: true, subtree: true });
        const procesar = (canjeId) => usarVoucher(canjeId)
          .then((x) => { cerrar(); resultadoOk(x); })
          .catch((e) => {
            const mm = (e && e.message) || '';
            const denegado = (e && e.code === 'permission-denied');
            msg.innerHTML = mm === 'usado' ? '<b style="color:#c0392b">❌ Este voucher YA fue usado.</b>'
              : mm === 'vencido' ? '<b style="color:#c0392b">⌛ Voucher VENCIDO' + (e.venceMs ? ' el ' + fechaCorta(e.venceMs) : '') + ' — no se entrega.</b>'
              : mm === 'inexistente' ? '<b style="color:#c0392b">❌ Voucher inexistente.</b>'
              // El servidor puede rechazarlo por vencido aunque el reloj del
              // dispositivo diga otra cosa: lo decimos en vez de "reintentá".
              : denegado ? '<b style="color:#c0392b">❌ Rechazado por el servidor: el voucher está vencido o ya se usó.</b>'
              : '<b style="color:#c0392b">❌ No se pudo validar. Reintentá.</b>';
            done = false; // permite reintentar sin cerrar
          });
        const idDe = (text) => {
          const t = String(text || '');
          const m2 = t.match(/\/v\/([^/?#\s]+)/);          // link .../#/v/<id>
          if (m2) return m2[1];
          if (t.indexOf('GDOCANJE:') === 0) return t.slice(9);  // compat
          return null;
        };
        m.querySelector('[data-no]').onclick = cerrar;
        m.querySelector('#qr-buscar').onclick = () => {
          const cod = (m.querySelector('#qr-cod').value || '').trim().toUpperCase();
          if (!cod) return;
          db().collection('canjes').where('codigo', '==', cod).limit(1).get()
            .then((s) => { if (s.empty) { msg.innerHTML = 'No se encontró ese código.'; return; } procesar(s.docs[0].id); })
            .catch(() => { msg.innerHTML = 'Error al buscar el código.'; });
        };
        if (typeof Html5Qrcode === 'undefined') { msg.innerHTML = 'La cámara no está disponible acá. Usá el código a mano.'; return; }
        h5 = new Html5Qrcode('qr-reader');
        h5.start({ facingMode: 'environment' }, { fps: 10, qrbox: 220 }, (text) => {
          if (done) return;
          const id = idDe(text);
          if (!id) { msg.innerHTML = 'Ese QR no es un voucher GDO.'; return; }
          done = true; procesar(id);   // procesar OK → cerrar() apaga la cámara
        }, () => {}).catch(() => { msg.innerHTML = 'No se pudo abrir la cámara. Usá el código a mano.'; });
      },
    });
  }

  function resultadoOk(x) {
    modal({
      title: '✅ Voucher válido', width: 380,
      bodyHTML: `<div style="text-align:center">
        <div style="font-size:42px">${esc(x.premioIco || '🎁')}</div>
        <div style="font-weight:800;font-size:17px;margin-top:4px">${esc(x.premioNombre || '')}</div>
        <div class="small muted" style="margin-top:6px">Entregar a <b>${esc(x.socioNombre || '')}</b> · N° ${padNro(x.socioNro)}</div>
        <div style="margin-top:12px"><span class="chip chip-entreg">Marcado como USADO ✔</span></div></div>`,
      footHTML: `<button class="btn btn-verde" data-yes>Listo</button>`,
      onMount(m, close) { m.querySelector('[data-yes]').onclick = close; },
    });
  }

  // ¿El voucher pasó los 30 días? venceMs lo fijó el servidor al emitirlo (las
  // reglas acotan el máximo con request.time), así que es dato confiable.
  function vencido(x) { return !!(x && x.venceMs && Date.now() > x.venceMs); }

  // Marca el voucher USADO en transacción (single-use). Si ya estaba usado falla:
  // no se puede canjear dos veces (ni con fotocopias del mismo código).
  // VENCIMIENTO AUTOMÁTICO: pasados los 30 días no se entrega. Acá lo cortamos
  // antes de escribir para dar un mensaje claro; la palabra final igual la tiene
  // la regla de Firestore (allow update … venceMs > request.time), que usa el
  // reloj del SERVIDOR y no se puede saltear cambiando la hora del dispositivo.
  function usarVoucher(canjeId) {
    const ref = db().collection('canjes').doc(canjeId);
    return db().runTransaction((tx) => tx.get(ref).then((cd) => {
      if (!cd.exists) throw new Error('inexistente');
      const x = cd.data();
      if (x.usado) throw new Error('usado');
      if (vencido(x)) { const ev = new Error('vencido'); ev.venceMs = x.venceMs; throw ev; }
      // Defensa en profundidad: nombre/ico/costo del voucher los escribió el cliente.
      // Re-leemos el premio real y mostramos SIEMPRE esos valores, no los del canje.
      const pref = x.premioId ? db().collection('premios').doc(x.premioId) : null;
      return (pref ? tx.get(pref) : Promise.resolve(null)).then((pd) => {
        if (pd && pd.exists) { const p = pd.data(); x.premioNombre = p.nombre; x.premioIco = p.ico; x.costo = p.costo; }
        tx.update(ref, { usado: true, estado: 'usado', usadoPor: staffUid(), usadoTs: FV().serverTimestamp() });
        x._id = cd.id; return x;
      });
    }));
  }

  // ---- Pantalla de validación de voucher (la abre el LINK del QR: #/v/<id>) ----
  // El cajero escanea con la cámara del celular → toca el link → cae acá. Muestra
  // el voucher, confirma y lo marca usado. Las reglas exigen staff igual.
  function vvCard(ico, titulo, sub, color) {
    return `<div style="background:#fff;border:1px solid #e6e8eb;border-left:5px solid ${color};border-radius:14px;padding:22px;text-align:center">
      <div style="font-size:46px;line-height:1">${ico}</div>
      <h2 style="margin:10px 0 6px;color:${color};font-size:20px">${esc(titulo)}</h2>
      <div class="small muted">${sub}</div></div>`;
  }
  function vvDetalle(x) {
    return `<div style="background:#111;color:#fff;border-radius:14px;padding:18px;text-align:center;margin-bottom:10px">
      <div style="font-size:38px">${esc(x.premioIco || '🎁')}</div>
      <div style="font-weight:800;font-size:18px">${esc(x.premioNombre || '')}</div>
      <div class="small" style="color:#bbb;margin-top:4px">Socio ${esc(x.socioNombre || '')} · N° ${padNro(x.socioNro)}</div>
      <div class="small" style="color:#F58220;font-family:monospace;margin-top:6px">${esc(x.codigo || '')}</div></div>`;
  }
  GDO.Views.validarVoucher = function (mount, canjeId) {
    const wrap = (inner) => `<div style="max-width:460px;margin:36px auto;padding:0 16px">${inner}
      <div style="margin-top:16px"><button class="btn btn-ghost" id="vv-back">← Volver al panel</button></div></div>`;
    const wireBack = () => { const b = mount.querySelector('#vv-back'); if (b) b.onclick = () => { location.hash = '#/club'; }; };
    if (!db()) { mount.innerHTML = wrap(vvCard('📡', 'Sin conexión', 'Revisá tu internet y reintentá.', '#c0392b')); wireBack(); return; }
    if (!canjeId) { mount.innerHTML = wrap(vvCard('❌', 'Voucher inválido', 'El link no trae un código de voucher.', '#c0392b')); wireBack(); return; }
    mount.innerHTML = wrap('<div class="empty">Validando voucher…</div>');
    db().collection('canjes').doc(canjeId).get().then((d) => {
      if (!d.exists) { mount.innerHTML = wrap(vvCard('❌', 'Voucher inexistente', 'Ese código no corresponde a ningún voucher.', '#c0392b')); wireBack(); return; }
      const x = d.data(); x._id = d.id;
      if (x.usado) {
        const cuando = (x.usadoTs && x.usadoTs.toDate) ? ' el ' + x.usadoTs.toDate().toLocaleString('es-AR') : '';
        mount.innerHTML = wrap(vvDetalle(x) + vvCard('⚠️', 'Ya fue usado', 'Este voucher ya se canjeó' + cuando + '. No es válido de nuevo.', '#c0392b')); wireBack(); return;
      }
      // VENCIDO: ni siquiera se ofrece el botón de entregar (el voucher dura 30 días).
      if (vencido(x)) {
        mount.innerHTML = wrap(vvDetalle(x) + vvCard('⌛', 'Voucher vencido',
          'Venció el <b>' + fechaCorta(x.venceMs) + '</b> (los vouchers duran 30 días). <b>No se entrega el premio.</b>', '#c0392b')); wireBack(); return;
      }
      mount.innerHTML = wrap(vvDetalle(x) + `<div class="small muted" style="text-align:center;margin-bottom:8px">Vence el <b>${fechaCorta(x.venceMs)}</b></div><button class="btn btn-verde" id="vv-ok" style="width:100%">✓ Validar y entregar</button>`);
      wireBack();
      mount.querySelector('#vv-ok').onclick = () => {
        const b = mount.querySelector('#vv-ok'); b.disabled = true; b.textContent = 'Validando…';
        usarVoucher(canjeId).then((y) => {
          mount.innerHTML = wrap(vvCard('✅', 'Voucher válido', 'Entregá <b>' + esc(y.premioIco || '🎁') + ' ' + esc(y.premioNombre || '') + '</b> a <b>' + esc(y.socioNombre || '') + '</b> (N° ' + padNro(y.socioNro) + ').', '#1e8449')); wireBack();
        }).catch((e) => {
          const mm = (e && e.message) || ''; b.disabled = false; b.textContent = '✓ Validar y entregar';
          toast(mm === 'usado' ? 'Recién se usó este voucher.'
            : mm === 'vencido' ? '⌛ Voucher vencido: no se entrega.'
            : (e && e.code === 'permission-denied') ? 'Rechazado: el voucher está vencido o ya se usó.'
            : 'No se pudo validar (¿iniciaste sesión como personal?).', 'error');
        });
      };
    }).catch(() => { mount.innerHTML = wrap(vvCard('🔒', 'No se pudo leer', 'Entrá como personal (admin/chofer) para validar vouchers.', '#c0392b')); wireBack(); });
  };
})();
