// Barra lateral y pestañas del panel (rediseño del 29/12/2026)
// Muestra las secciones según el rol del usuario y recuerda las que están abiertas en pestañas

import {
  getCurrentUser,
  logout,
  getSeccionesPermitidas,
  isAuthenticated,
  basePath,
  onAuthChange,
  db
} from './auth.js?v=20261228-1';
import { doc, getDoc } from 'https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Grupos de la barra lateral, por id de sección (js/auth.js decide cuáles ve cada rol).
// Una sección nueva que no esté aquí sale al final, en «Otros».
const GRUPOS = [
  ['Trabajo', ['inicio', 'calendarios', 'bitacora']],
  ['Finanzas', ['facturacion', 'depositos', 'pagosMensuales', 'tesoreria', 'cajaChica', 'reportes']],
  ['Locales', ['locales', 'nuevosContratos', 'metrajes', 'directorio']],
  ['Servicios', ['agua', 'siapa', 'cfe']],
  ['Administración', ['compras', 'personal', 'config']]
];

const ICONOS = {
  inicio: 'M4 11l8-7 8 7v9h-5v-6H9v6H4z',
  calendarios: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4',
  bitacora: 'M6 4h12v17H6zM9 3h6v3H9zM9 11h6M9 15h6',
  facturacion: 'M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6',
  depositos: 'M3 6h18v12H3zM3 10h18M7 15h4',
  pagosMensuales: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4M9 15l2 2 4-4',
  tesoreria: 'M4 9l8-5 8 5zM6 9v8M10 9v8M14 9v8M18 9v8M4 20h16',
  cajaChica: 'M3 7h18v13H3zM6 7V4h11v3M16 13h2',
  reportes: 'M4 4v16h16M8 16v-5M12 16V8M16 16v-3',
  locales: 'M6 3h9l4 4v14H6zM15 3v4h4M9 12h6M9 16h6',
  nuevosContratos: 'M6 3h9l4 4v14H6zM12 11v6M9 14h6',
  metrajes: 'M4 4h16v16H4zM11 4v16M4 13h7',
  directorio: 'M5 3h14v18H5zM9 17c0-4 6-4 6 0M12 8a2 2 0 1 0 0 4 2 2 0 0 0 0-4z',
  agua: 'M12 3s-6 7-6 11a6 6 0 0 0 12 0c0-4-6-11-6-11z',
  siapa: 'M7 3h10v18H7zM10 7h4M10 11h4M10 15h4',
  cfe: 'M13 3L6 14h5l-1 7 7-11h-5z',
  compras: 'M3 4h3l2 11h10l2-8H7M9 19h.01M17 19h.01',
  personal: 'M9 5a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM3 20c0-7 12-7 12 0M16 5a3 3 0 0 1 0 6M18 14c2 1 3 3 3 6',
  config: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 5v4M9 15v4'
};
const ico = (d, t = 20) => `<svg class="nav-ico" width="${t}" height="${t}" viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"></path></svg>`;

const CLAVE_PESTANAS = 'panel_pestanas_v1';   // sessionStorage: [{ id, url }], por ventana del navegador
const CLAVE_GRUPOS = 'panel_grupos_v1';       // localStorage: grupos plegados

const CLAVE_LATERAL = 'panel_lateral_v1';     // localStorage: true = barra lateral oculta en pantallas anchas

const leer = (almacen, clave, defecto) => { try { return JSON.parse(almacen.getItem(clave)) ?? defecto; } catch (e) { return defecto; } };
const guardar = (almacen, clave, valor) => { try { almacen.setItem(clave, JSON.stringify(valor)); } catch (e) { /* sin almacenamiento */ } };

/**
 * Crear la barra lateral y las pestañas
 */
export function crearNavbar() {
  // Verificar autenticación
  if (!isAuthenticated()) {
    window.location.href = '/login.html';
    return;
  }

  const user = getCurrentUser();
  // Configuración no viene en getSeccionesPermitidas (antes solo se abría desde su tarjeta de Inicio)
  const secciones = [...getSeccionesPermitidas()];
  if (user.rol === 'admin') secciones.push({ id: 'config', nombre: 'Configuración', url: basePath() + 'config/' });
  const porId = id => secciones.find(s => s.id === id);

  const conocidas = GRUPOS.flatMap(([, ids]) => ids);
  const grupos = [...GRUPOS, ['Otros', secciones.map(s => s.id).filter(id => !conocidas.includes(id))]]
    .map(([nombre, ids]) => ({ nombre, items: ids.map(porId).filter(Boolean) }))
    .filter(g => g.items.length);
  const plegados = new Set(leer(localStorage, CLAVE_GRUPOS, []));
  const nombre = user.nombre || user.email || '';

  // Los dos van en <nav>: los estilos de impresión de las páginas ocultan esa etiqueta
  const lateral = document.createElement('nav');
  lateral.className = 'navbar';
  lateral.id = 'navbarMenu';
  lateral.setAttribute('aria-label', 'Secciones');
  lateral.innerHTML = `
    <a class="navbar-brand" href="${basePath()}" title="Inicio"><img src="${basePath()}css/logo.png" alt="La Fábrica de Chocolate" width="142" height="44"></a>
    <div class="nav-usuario">
      <span class="nav-inicial" aria-hidden="true">${esc(nombre.trim().charAt(0).toUpperCase())}</span>
      <span class="nav-quien"><strong>${esc(nombre)}</strong><small>${getRoleLabel(user.rol)}</small></span>
    </div>
    ${grupos.map((g, i) => `<div class="nav-grupo">
      <button type="button" class="nav-grupo-btn" data-grupo="${esc(g.nombre)}" aria-expanded="${!plegados.has(g.nombre)}" aria-controls="navGrupo${i}">${esc(g.nombre)}${ico('M6 9l6 6 6-6', 14)}</button>
      <div id="navGrupo${i}" ${plegados.has(g.nombre) ? 'hidden' : ''}>${g.items.map(s => `
        <a href="${s.url}" class="nav-link" data-id="${s.id}">${ico(ICONOS[s.id] || 'M5 5h14v14H5z')}<span>${esc(s.nombre)}</span></a>`).join('')}
      </div>
    </div>`).join('')}
    <button type="button" class="nav-link nav-salir" id="logoutBtn">${ico('M10 4H5v16h5M14 8l4 4-4 4M18 12H9')}<span>Salir</span></button>`;

  const tira = document.createElement('nav');
  tira.className = 'navbar-pestanas';
  tira.setAttribute('aria-label', 'Pestañas abiertas');
  tira.innerHTML = `
    <button type="button" class="nav-boton nav-abrir" id="navbarToggle" aria-label="Mostrar u ocultar el menú" title="Mostrar u ocultar el menú" aria-expanded="false" aria-controls="navbarMenu">${ico('M4 7h16M4 12h16M4 17h16', 22)}</button>
    <div class="nav-tira" id="navTira"></div>
    <div class="nav-mas">
      <button type="button" class="nav-boton" id="navMas" aria-label="Abrir otra sección en una pestaña" aria-expanded="false" aria-controls="navMasLista">${ico('M12 5v14M5 12h14', 18)}</button>
      <div class="nav-mas-lista" id="navMasLista" hidden></div>
    </div>
    <div class="nav-liston" id="navListon"></div>
    <div class="nav-reloj" id="navReloj" role="group" aria-label="Fecha y hora de cada ciudad"></div>`;

  const velo = document.createElement('div');
  velo.className = 'navbar-velo';
  velo.hidden = true;

  agregarEstilosNavbar();
  agregarEstilosMovil();
  document.body.prepend(lateral, velo, tira);
  iniciarReloj(document.getElementById('navReloj'));
  etiquetarTablas();

  // La copia del perfil en localStorage solo sirve para pintar rápido la página.
  // Aquí se confirma con Firebase: si la sesión expiró o el usuario fue desactivado
  // se manda al login, y si cambió su rol o su nombre se recarga con el perfil nuevo.
  onAuthChange(actual => {
    if (!actual) { window.location.href = '/login.html'; return; }
    if (actual.rol !== user.rol || actual.nombre !== user.nombre) { window.location.reload(); return; }
    if (actual.rol === 'admin') iniciarListon(document.getElementById('navListon'));
  });

  // ---------- Botón del menú: en pantallas angostas lo abre encima; en anchas lo oculta y la página usa todo el ancho ----------
  const abrir = document.getElementById('navbarToggle');
  const mostrarMenu = si => {
    if (lateral.classList.contains('active') === si) return;
    lateral.classList.toggle('active', si);
    velo.hidden = !si;
    abrir.setAttribute('aria-expanded', String(si));
    if (si) lateral.querySelector('.nav-link.active, .nav-link')?.focus(); else abrir.focus();
  };
  const angosta = window.matchMedia(`(max-width: ${CORTE}px)`);
  const pintarLateral = () => {
    const oculta = leer(localStorage, CLAVE_LATERAL, false) === true;
    document.body.classList.toggle('sin-lateral', oculta);
    if (angosta.matches) abrir.setAttribute('aria-expanded', String(lateral.classList.contains('active')));
    else { lateral.classList.remove('active'); velo.hidden = true; abrir.setAttribute('aria-expanded', String(!oculta)); }
  };
  abrir.addEventListener('click', () => {
    if (angosta.matches) { mostrarMenu(true); return; }
    guardar(localStorage, CLAVE_LATERAL, !document.body.classList.contains('sin-lateral'));
    pintarLateral();
    window.dispatchEvent(new Event('resize'));   // las páginas que miden su ancho se reacomodan
  });
  angosta.addEventListener('change', pintarLateral);
  pintarLateral();
  velo.addEventListener('click', () => mostrarMenu(false));

  // ---------- «+»: secciones que no están abiertas ----------
  const mas = document.getElementById('navMas'), lista = document.getElementById('navMasLista');
  const mostrarMas = si => {
    lista.hidden = !si;
    mas.setAttribute('aria-expanded', String(si));
    if (si) mas.parentNode.classList.toggle('a-la-izquierda', mas.getBoundingClientRect().left + 236 > window.innerWidth);
  };
  mas.addEventListener('click', () => mostrarMas(lista.hidden));
  document.addEventListener('click', e => { if (!e.target.closest('.nav-mas')) mostrarMas(false); });
  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape') return;
    if (!lista.hidden) { mostrarMas(false); mas.focus(); }
    mostrarMenu(false);
  });

  lateral.addEventListener('click', e => {
    const grupo = e.target.closest('.nav-grupo-btn');
    if (grupo) {
      const cerrado = grupo.getAttribute('aria-expanded') === 'true';
      grupo.setAttribute('aria-expanded', String(!cerrado));
      document.getElementById(grupo.getAttribute('aria-controls')).hidden = cerrado;
      cerrado ? plegados.add(grupo.dataset.grupo) : plegados.delete(grupo.dataset.grupo);
      guardar(localStorage, CLAVE_GRUPOS, [...plegados]);
    } else if (e.target.closest('a')) mostrarMenu(false);
  });
  document.getElementById('logoutBtn').addEventListener('click', handleLogout);

  activarPestanas(secciones, () => mostrarMas(false));
  recordarTamanoTextareas();
}

/**
 * Pestañas: una por sección abierta. El panel sigue siendo de páginas separadas, así que la lista vive en
 * sessionStorage y cada pestaña guarda la última dirección que se vio en su sección (p. ej. la ficha de una factura).
 */
function activarPestanas(secciones, cerrarMas) {
  const inicio = secciones.find(s => s.id === 'inicio');
  const tira = document.getElementById('navTira'), lista = document.getElementById('navMasLista');
  const aqui = () => location.pathname + location.search + location.hash;
  let pestanas = leer(sessionStorage, CLAVE_PESTANAS, []);
  pestanas = (Array.isArray(pestanas) ? pestanas : []).filter(p => p && p.id !== 'inicio' && typeof p.url === 'string' && seccionDe(secciones, new URL(p.url, location.origin))?.id === p.id);
  let activa = null;

  // Anota la sección en la que se está (la agrega si no estaba abierta) y dibuja
  const actualizar = () => {
    activa = seccionDe(secciones, location);
    if (activa && activa.id !== 'inicio') {
      const p = pestanas.find(x => x.id === activa.id);
      if (p) p.url = aqui(); else pestanas.push({ id: activa.id, url: aqui() });
    }
    guardar(sessionStorage, CLAVE_PESTANAS, pestanas);
    dibujar();
  };

  const dibujar = () => {
    document.querySelectorAll('.navbar a.nav-link').forEach(a => {
      const si = a.dataset.id === activa?.id;
      a.classList.toggle('active', si);
      si ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current');
    });
    tira.innerHTML = [{ id: 'inicio', url: inicio?.url || basePath() }, ...pestanas].map(p => {
      const s = secciones.find(x => x.id === p.id) || { nombre: 'Inicio' }, si = p.id === activa?.id;
      return `<div class="nav-pestana ${si ? 'active' : ''}"><a href="${esc(p.url)}" ${si ? 'aria-current="page"' : ''}>${ico(ICONOS[p.id] || 'M5 5h14v14H5z', 18)}<span>${esc(s.nombre)}</span></a>${p.id === 'inicio' ? '' : `<button type="button" data-cerrar-pestana="${p.id}" aria-label="Cerrar ${esc(s.nombre)}">${ico('M6 6l12 12M18 6L6 18', 14)}</button>`}</div>`;
    }).join('');
    // La pestaña activa siempre a la vista (sin mover la página)
    const act = tira.querySelector('.active');
    if (act) tira.scrollLeft = act.offsetLeft - (tira.clientWidth - act.offsetWidth) / 2;
    const cerradas = secciones.filter(s => s.id !== 'inicio' && !pestanas.some(p => p.id === s.id));
    lista.innerHTML = cerradas.length ? cerradas.map(s => `<a href="${s.url}">${esc(s.nombre)}</a>`).join('') : '<p>Todas las secciones están abiertas.</p>';
  };

  tira.addEventListener('click', e => {
    const x = e.target.closest('[data-cerrar-pestana]');
    if (!x) return;
    const id = x.dataset.cerrarPestana, i = pestanas.findIndex(p => p.id === id);
    if (i < 0) return;
    pestanas.splice(i, 1);
    guardar(sessionStorage, CLAVE_PESTANAS, pestanas);
    // Al cerrar la que se está viendo se pasa a la de junto; si era la última, a Inicio
    if (id === activa?.id) location.href = (pestanas[i] || pestanas[i - 1])?.url || inicio?.url || basePath();
    else { dibujar(); document.getElementById('navMas').focus(); }
  });
  lista.addEventListener('click', e => { if (e.target.closest('a')) cerrarMas(); });
  window.addEventListener('hashchange', actualizar);
  // Algunas páginas cambian su dirección sin avisar (history.replaceState): se anota la última al salir
  window.addEventListener('pagehide', () => {
    if (sesionCerrada) { guardar(sessionStorage, CLAVE_PESTANAS, []); return; }
    const p = pestanas.find(x => x.id === activa?.id);
    if (p) { p.url = aqui(); guardar(sessionStorage, CLAVE_PESTANAS, pestanas); }
  });
  // Al volver con «Atrás» el navegador puede mostrar la página guardada, con una lista de pestañas vieja
  window.addEventListener('pageshow', e => {
    if (e.persisted) { pestanas = leer(sessionStorage, CLAVE_PESTANAS, []); actualizar(); }
  });
  actualizar();
}

/**
 * Tamaño de las cajas de texto (18/11/2026): el panel recuerda el alto que Gabriel le da a cada <textarea> (arrastrando la esquina)
 * y lo devuelve al recargar o al volver a dibujar la página. Se guarda en este navegador (localStorage) por página y por id/nombre
 * del campo; los textarea sin id ni name no se recuerdan.
 */
function recordarTamanoTextareas() {
  if (window.__tamanoTextareas) return;
  window.__tamanoTextareas = true;
  const clave = t => 'ta_alto:' + location.pathname + ':' + (t.id || t.name);
  const atender = t => {
    if (t.dataset.altoRecordado || !(t.id || t.name)) return;
    t.dataset.altoRecordado = '1';
    try { const h = localStorage.getItem(clave(t)); if (h && +h > 0) t.style.height = h + 'px'; } catch (e) { /* sin almacenamiento */ }
    let primera = true;
    new ResizeObserver(() => {
      if (primera) { primera = false; return; }
      if (!t.offsetHeight) return;   // oculto: no es un cambio de tamaño del usuario
      try { localStorage.setItem(clave(t), String(Math.round(t.offsetHeight))); } catch (e) { /* sin almacenamiento */ }
    }).observe(t);
  };
  const buscar = raiz => { if (raiz.nodeType !== 1) return; if (raiz.tagName === 'TEXTAREA') atender(raiz); raiz.querySelectorAll?.('textarea').forEach(atender); };
  buscar(document.body);
  new MutationObserver(ms => ms.forEach(m => m.addedNodes.forEach(buscar))).observe(document.body, { childList: true, subtree: true });
}

/**
 * Manejar logout
 */
let sesionCerrada = false;
async function handleLogout() {
  const confirmacion = confirm('¿Deseas cerrar sesión?');
  if (confirmacion) {
    const result = await logout();
    if (result.success) {
      // El siguiente usuario empieza sin las pestañas de este (se borran al salir de la página, ver activarPestanas)
      sesionCerrada = true;
      window.location.href = '/login.html';
    }
  }
}

/**
 * Obtener etiqueta del rol
 */
function getRoleLabel(rol) {
  const labels = {
    admin: 'Administrador',
    operario: 'Operario'
  };
  return labels[rol] || 'Usuario';
}

/**
 * Sección a la que pertenece una dirección del panel (location o URL)
 */
function seccionDe(secciones, dir) {
  // Ruta relativa a la base ('' = Inicio) y vista interna de Inicio (#directorio, #metrajes)
  const resto = dir.pathname.slice(basePath().length).replace(/(^|\/)index\.html$/, '$1');
  const hash = dir.hash;
  // El formulario de propuesta y contrato vive en locales/ pero es parte de Nuevos contratos
  if (resto === 'locales/contrato-nuevo.html') return secciones.find(s => s.id === 'nuevosContratos');
  return secciones.find(s => {
    const rel = s.url.slice(basePath().length);
    if (rel.startsWith('#')) return resto === '' && hash === rel;
    if (rel === '') return resto === '' && !secciones.some(x => x.url.endsWith(hash) && hash.length > 1);
    if (rel.endsWith('/')) return resto.startsWith(rel);
    return resto === rel;
  });
}

/**
 * Estilos de la barra lateral y las pestañas. Hasta CORTE px de ancho la barra se vuelve un menú que se abre con el botón.
 */
const CORTE = 1100;

/**
 * Listón de cotizaciones, entre las pestañas y el reloj (solo admin). La lista de símbolos vive en Firestore,
 * en config_panel/liston { simbolos: [{ simbolo: 'BOLSA:CLAVE', nombre }] }: nunca escribirla en el código, el repo es público.
 * La cinta es la de TradingView y va en un iframe aislado: no corre ningún código suyo dentro del panel.
 * Si no hay lugar (muchas pestañas o celular) no se muestra, y no se carga hasta que lo haya.
 */
const ANCHO_LISTON = 240;
async function iniciarListon(caja) {
  if (caja.dataset.listo) return;
  caja.dataset.listo = '1';
  let simbolos = [];
  try { simbolos = (await getDoc(doc(db, 'config_panel', 'liston'))).data()?.simbolos || []; }
  catch (error) { console.warn('Listón de cotizaciones:', error.message); }
  if (!simbolos.length) return;
  const opciones = {
    symbols: simbolos.map(x => ({ proName: x.simbolo, title: x.nombre })),
    displayMode: 'regular', showSymbolLogo: false, isTransparent: true, colorTheme: 'light'
  };
  new ResizeObserver(() => {
    const cabe = caja.clientWidth >= ANCHO_LISTON;
    if (cabe && !caja.firstChild) {
      const marco = document.createElement('iframe');
      marco.title = 'Cotizaciones de TradingView';
      marco.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox');
      marco.referrerPolicy = 'origin';
      marco.src = 'https://s.tradingview.com/embed-widget/ticker-tape/?locale=en#' + encodeURIComponent(JSON.stringify(opciones));   // «en»: punto decimal, como en México
      caja.append(marco);
    }
    caja.classList.toggle('visible', cabe);
  }).observe(caja);
}

/** Reloj de la barra de arriba: fecha y hora de cada ciudad, en todas las páginas. Usa la hora de la computadora y cambia con el minuto. */
const CIUDADES = [['GDL', 'Guadalajara', 'America/Mexico_City'], ['NYC', 'Nueva York', 'America/New_York'], ['MAD', 'Madrid', 'Europe/Madrid']];
function iniciarReloj(caja) {
  const formatos = CIUDADES.map(([, , timeZone]) => new Intl.DateTimeFormat('es-MX', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZoneName: 'shortOffset' }));
  let espera;
  const pintar = () => {
    const ahora = new Date();
    caja.innerHTML = CIUDADES.map(([clave, nombre], i) => {
      const p = Object.fromEntries(formatos[i].formatToParts(ahora).map(x => [x.type, x.value]));
      const utc = p.timeZoneName.replace(/^(GMT|UTC)/, '') || '0';   // «GMT-6» → «-6»; cambia solo con el horario de verano
      return `<div title="${nombre} (UTC ${utc})">${clave} <strong>${p.hour}:${p.minute}</strong> <i>${utc}</i><span>${p.day}/${p.month}/${p.year}</span></div>`;
    }).join('');
    clearTimeout(espera);
    espera = setTimeout(pintar, 60000 - ahora.getTime() % 60000 + 50);
  };
  pintar();
  document.addEventListener('visibilitychange', () => { if (!document.hidden) pintar(); });   // al volver a la pestaña o despertar la computadora
}
function agregarEstilosNavbar() {
  const style = document.createElement('style');
  style.textContent = `
    /* Colores y medidas del sistema «Panel LFdC» (css/panel.css); los de la barra lateral son propios de este archivo */
    .navbar, .navbar-pestanas { font-family: var(--font-sans, Archivo, system-ui, sans-serif); box-sizing: border-box; }
    .navbar *, .navbar-pestanas * { box-sizing: border-box; }
    .navbar [hidden], .navbar-pestanas [hidden], .navbar-velo[hidden] { display: none !important; }
    .nav-ico { fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; flex: none; }

    .navbar { position: fixed; inset: 0 auto 0 0; z-index: 950; width: 264px; padding: 20px 12px 16px; display: flex; flex-direction: column; gap: 4px; overflow-y: auto; background: var(--lateral, #f5f5f3); color: var(--tinta, #181817); border-right: 1px solid var(--linea, #e2e2df); scrollbar-width: thin; scrollbar-color: rgba(24, 24, 23, .25) transparent; }
    .navbar > * { flex: none; }
    .navbar-brand { align-self: flex-start; margin: 0 0 16px 10px; border-radius: 4px; }
    .navbar-brand img { display: block; width: 142px; height: 44px; }
    .nav-usuario { display: flex; align-items: center; gap: 12px; padding: 12px; margin-bottom: 12px; border: 1px solid var(--linea, #e2e2df); border-radius: 8px; background: var(--fondo, #ffffff); }
    .nav-inicial { width: 36px; height: 36px; flex: none; border-radius: 8px; background: var(--lateral-activo, #181817); color: var(--lateral-activo-texto, #ffffff); font-weight: 700; font-size: 15px; display: flex; align-items: center; justify-content: center; }
    .nav-quien { min-width: 0; }
    .nav-quien strong { display: block; font-weight: 600; font-size: 15px; line-height: 20px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .nav-quien small { display: block; font-size: 13px; line-height: 18px; color: var(--tinta-suave, #62625e); }
    .nav-grupo-btn { display: flex; align-items: center; justify-content: space-between; width: 100%; height: 32px; padding: 0 12px; border: 0; background: none; cursor: pointer; font: inherit; font-size: 12px; font-weight: 600; color: var(--lateral-grupo, #6b6b67); }
    .nav-grupo-btn:hover { color: var(--tinta, #181817); }
    .nav-grupo-btn[aria-expanded="false"] svg { transform: rotate(-90deg); }
    .nav-link { display: flex; align-items: center; gap: 14px; width: 100%; height: 38px; padding: 0 12px; border: 0; border-radius: 8px; background: none; font: inherit; font-size: 14px; color: var(--lateral-texto, #4b4b48); text-align: left; text-decoration: none; cursor: pointer; }
    .nav-link:hover { background: #e9e9e6; color: var(--tinta, #181817); }
    .nav-link.active { color: var(--lateral-activo-texto, #ffffff); font-weight: 600; background: var(--lateral-activo, #181817); }
    .navbar .nav-salir { margin-top: auto; height: 48px; border-top: 1px solid var(--linea, #e2e2df); border-radius: 0; }
    .navbar a:focus-visible, .navbar button:focus-visible { outline: 2px solid var(--foco, #181817); outline-offset: 2px; }

    .navbar-pestanas { position: sticky; top: 0; z-index: 940; display: flex; align-items: flex-end; height: 56px; padding: 0 12px; background: var(--lateral, #f5f5f3); border-bottom: 1px solid var(--linea, #e2e2df); }
    .nav-tira { display: flex; gap: 4px; min-width: 0; padding: 0 2px; overflow-x: auto; scrollbar-width: none; position: relative; }
    .nav-tira::-webkit-scrollbar { display: none; }
    .nav-pestana { display: flex; align-items: center; height: 44px; flex: none; color: var(--tinta-suave, #62625e); border-radius: 8px 8px 0 0; }
    .nav-pestana:hover { color: var(--tinta, #181817); }
    .nav-pestana.active { background: var(--fondo, #ffffff); color: var(--tinta, #181817); box-shadow: 0 0 0 1px var(--linea, #e2e2df), 0 1px 0 1px var(--fondo, #ffffff); }
    .nav-pestana a { display: flex; align-items: center; gap: 8px; height: 100%; padding: 0 14px; font-size: 14px; white-space: nowrap; color: inherit; text-decoration: none; }
    .nav-pestana a:not(:last-child) { padding-right: 2px; }
    .nav-pestana.active a { font-weight: 600; }
    .nav-pestana button { width: 34px; height: 100%; padding: 0; border: 0; background: none; color: inherit; cursor: pointer; display: flex; align-items: center; justify-content: center; }
    .nav-boton { width: 44px; height: 44px; flex: none; padding: 0; border: 0; background: none; color: var(--tinta-suave, #62625e); cursor: pointer; display: flex; align-items: center; justify-content: center; }
    .nav-boton:hover { color: var(--tinta, #181817); }
    .nav-mas { position: relative; z-index: 1; flex: none; }
    .nav-mas-lista { position: absolute; top: 48px; left: 0; width: 220px; max-height: min(420px, calc(100vh - 72px)); overflow: auto; padding: 8px; background: var(--fondo-elevado, #ffffff); border: 1px solid var(--linea, #e2e2df); border-radius: 8px; box-shadow: var(--sombra-modal, 0 12px 32px rgba(24, 24, 23, .18)); }
    .nav-mas.a-la-izquierda .nav-mas-lista { left: auto; right: 0; }
    .nav-mas-lista a { display: flex; align-items: center; min-height: 40px; padding: 0 12px; border-radius: 4px; font-size: 14px; color: var(--tinta, #181817); text-decoration: none; }
    .nav-mas-lista a:hover { background: var(--fondo-hundido, #f5f5f3); }
    .nav-mas-lista p { margin: 0; padding: 8px 12px; font-size: 13px; color: var(--tinta-suave, #62625e); }
    .navbar-pestanas a:focus-visible, .navbar-pestanas button:focus-visible { outline: 2px solid var(--foco, #181817); outline-offset: -2px; }

    .nav-liston { flex: 1 1 0; min-width: 0; height: 46px; align-self: center; margin-left: 12px; overflow: hidden; visibility: hidden; }
    .nav-liston.visible { visibility: visible; }
    .nav-liston iframe { display: block; width: 100%; height: 46px; border: 0; }

    /* Reloj de las tres ciudades: en pantallas anchas termina donde termina el contenido; en angostas es una franja sobre las pestañas */
    .nav-reloj { flex: none; display: flex; gap: 24px; align-self: center; margin-left: auto; padding-left: 16px; white-space: nowrap; font-variant-numeric: tabular-nums; }
    .nav-reloj div { font-size: 16px; line-height: 20px; color: var(--tinta, #181817); }
    .nav-reloj strong { font-weight: 700; }
    .nav-reloj i { font-style: normal; color: var(--tinta-suave, #62625e); }
    .nav-reloj span { display: block; font-size: 14px; line-height: 17px; }
    .navbar-pestanas::after { content: ""; flex: 0 1000 max(20px, calc((100% - 1300px) / 2)); }
    @media screen and (max-width: 900px) {
      :root:root { --alto-pestanas: 98px; }
      .navbar-pestanas { height: 98px; padding-top: 42px; }
      .navbar-pestanas::after { display: none; }
      .nav-reloj { position: absolute; top: 0; left: 0; right: 0; height: 42px; margin: 0; padding: 0 14px; gap: 8px; align-items: center; justify-content: space-between; border-bottom: 1px solid var(--linea, #e2e2df); }
      .nav-reloj div { font-size: 14px; line-height: 18px; }
      .nav-reloj span { font-size: 13px; line-height: 16px; }
    }

    /* Lo que una página pegue arriba con position: sticky va debajo de las pestañas: top: var(--alto-pestanas, 0px) */
    :root { --alto-pestanas: 56px; }

    @media screen and (min-width: ${CORTE + 1}px) {
      body:not(.sin-lateral) { padding-left: 264px; }
      body.sin-lateral .navbar { display: none; }
      /* Todas las secciones miden lo mismo (la medida de Reportes) y van centradas en el espacio blanco */
      body > .main { box-sizing: content-box; max-width: 1300px; margin-left: auto; margin-right: auto; padding: 28px 32px 60px; }
    }
    @media screen and (max-width: ${CORTE}px) {
      .navbar { width: 288px; max-width: 86vw; z-index: 990; display: none; }
      .navbar.active { display: flex; }
      .navbar-velo { position: fixed; inset: 0; z-index: 980; background: rgba(24, 24, 23, .45); }
      .nav-link { height: 44px; }
      .nav-grupo-btn { height: 40px; }
    }
    @media print { .navbar, .navbar-pestanas, .navbar-velo { display: none !important; } }
  `;
  document.head.appendChild(style);
}

/**
 * Capa compartida para celular. Cada página trae sus propios estilos;
 * esto solo corrige lo común en pantallas angostas (márgenes, letra de los
 * campos, botones, rejillas) y convierte en tarjetas las tablas marcadas
 * con la clase "tabla-movil".
 */
function agregarEstilosMovil() {
  const style = document.createElement('style');
  style.textContent = `
    @media (max-width: 700px) {
      .main { padding: 18px 14px 50px !important; }
      h1 { font-size: 24px !important; }
      .sub { font-size: 13px; margin-bottom: 18px; }

      /* 16px evita que iPhone haga zoom al tocar un campo */
      input, select, textarea { font-size: 16px !important; }
      .buscar { width: 100% !important; }

      .btn, .btn-sec { padding: 11px 16px; }
      .barra, .acciones { flex-wrap: wrap; }

      /* Rejillas de tarjetas de resumen: dos por renglón */
      .tarjetas { grid-template-columns: repeat(2, minmax(0, 1fr)) !important; gap: 10px !important; }
      .tarjeta { padding: 12px 14px !important; }
      /* Montos de las tarjetas: un poco más chicos y sin partir cifras a la mitad */
      .tarjeta .val { font-size: 18px !important; overflow-wrap: normal !important; word-break: normal !important; }

      /* Cifras del sistema de diseño (lf-cifras): dos por renglón, montos más chicos */
      .lf-cifras { grid-template-columns: repeat(2, minmax(0, 1fr)) !important; gap: 10px !important; }
      .lf-cifra { padding: 12px 14px !important; }
      .lf-cifra .lf-valor { font-size: 18px !important; line-height: 24px !important; }

      /* Listas de datos (dt/dd): etiqueta arriba, valor abajo */
      dl { grid-template-columns: minmax(0, 1fr) !important; gap: 2px !important; }
      dt { margin-top: 8px; font-size: 12px; }
      dd { overflow-wrap: anywhere; }

      .resumen, .resumen-dep { grid-template-columns: repeat(2, minmax(0, 1fr)) !important; gap: 10px !important; }
      .secciones, .layout { grid-template-columns: minmax(0, 1fr) !important; }
      .panel { padding: 16px 14px !important; }
      .panel .tabla-movil tbody tr { padding: 6px 12px; }

      /* Ventanas emergentes a casi toda la pantalla */
      .modal-fondo { padding: 12px 8px !important; }
      .modal { padding: 18px 16px !important; border-radius: 10px !important; }
      .modal-cab { flex-wrap: wrap; gap: 10px !important; }

      /* Tablas que siguen siendo tabla: se desplazan dentro de su caja */
      .secciones table, .modal table, table.tabla-h { display: block; overflow-x: auto; -webkit-overflow-scrolling: touch; }

      /* Tablas en tarjetas: cada renglón es una tarjeta con "etiqueta: valor" */
      .tabla-wrap:has(> .tabla-movil) { border: none !important; overflow: visible !important; }
      table.tabla-movil, .tabla-movil tbody, .tabla-movil tfoot, .tabla-movil tr, .tabla-movil td { display: block; width: 100%; box-sizing: border-box; min-width: 0 !important; }
      .tabla-movil thead tr { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 12px; }
      .tabla-movil thead th { display: none; }
      .tabla-movil thead th.ord { display: inline-flex; align-items: center; background: var(--fondo, #ffffff); border: 1px solid var(--linea, #e2e2df); border-radius: 999px; padding: 5px 10px; font-size: 12px; }
      .tabla-movil thead th.ord.act { border-color: var(--accion, #181817); }
      .tabla-movil tbody tr, .tabla-movil tfoot tr { border: 1px solid var(--linea, #e2e2df) !important; border-radius: var(--radio-md, 8px); padding: 8px 14px; margin-bottom: 10px; background: var(--fondo, #ffffff); }
      .tabla-movil tr[style*="display: none"], .tabla-movil tr[hidden] { display: none !important; }
      .tabla-movil td { padding: 6px 0 !important; border: none !important; text-align: right !important; background: none !important; white-space: normal !important; overflow-wrap: anywhere; }
      .tabla-movil td::after { content: ""; display: block; clear: both; }
      .tabla-movil td::before { content: attr(data-label); font-family: var(--font-sans, Archivo, Arial, sans-serif); float: left; max-width: 45%; margin-right: 12px; text-align: left; color: var(--tinta-suave, #62625e); font-size: 12px; font-weight: 500; text-transform: none; letter-spacing: 0; line-height: 1.6; }
      .tabla-movil td:not([data-label])::before, .tabla-movil td[data-label=""]::before { display: none; }
      .tabla-movil td:not([data-label]), .tabla-movil td[data-label=""] { text-align: left !important; }
      .tabla-movil td:empty { display: none; }
      .tabla-movil td:first-child { font-size: 15px; font-weight: 600; }
      .tabla-movil td input[type=number], .tabla-movil td input[type=text] { width: 150px !important; max-width: 55%; }
      .tabla-movil tfoot tr, .tabla-movil tr.tot { background: var(--fondo-hundido, #f5f5f3); }
    }
  `;
  document.head.appendChild(style);
}

/**
 * Pone a cada celda de las tablas "tabla-movil" el texto de su encabezado
 * (data-label), que la vista de celular muestra como etiqueta. Las tablas se
 * vuelven a dibujar seguido, así que se observa el DOM.
 */
function etiquetarTablas() {
  const etiquetar = () => {
    document.querySelectorAll('table.tabla-movil').forEach(tabla => {
      const encabezados = [...tabla.querySelectorAll('thead th')].map(th => (th.firstChild?.textContent ?? th.textContent).trim());
      tabla.querySelectorAll('tbody tr, tfoot tr').forEach(tr => {
        let col = 0;
        [...tr.children].forEach(td => {
          if (!td.hasAttribute('data-label') && encabezados[col] !== undefined) td.setAttribute('data-label', (td.colSpan || 1) > 1 ? '' : encabezados[col]);
          col += td.colSpan || 1;
        });
      });
    });
  };
  let pendiente = false;
  new MutationObserver(() => {
    if (pendiente) return;
    pendiente = true;
    requestAnimationFrame(() => { pendiente = false; etiquetar(); });
  }).observe(document.body, { childList: true, subtree: true });
  etiquetar();
}
