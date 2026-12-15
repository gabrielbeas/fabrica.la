// Reporte en PDF del Calendario (botón «Reporte»): vacaciones y demás eventos de un periodo, carta vertical.
import { CSS_CABECERA, cabeceraExport, nombreArchivo, cssDoc, MARGEN_VERTICAL, hoyISO } from './export-cabecera.js?v=20261118-4';
import { personaDeVacacion, diasDeVacacion, saldoVacaciones } from './vacaciones.js?v=20261214-1';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const fecha = f => { if (!f) return '-'; const [y, m, d] = f.split('-'); return `${+d} ${MESES[+m - 1]} ${y}`; };
const finDe = e => (e.fin && e.fin >= e.inicio ? e.fin : e.inicio);
const rango = (a, b) => (a === b ? fecha(a) : `${fecha(a)} al ${fecha(b)}`);

// `dias` = [{fecha, tipo}] por renglón: en pantalla el renglón lleva a ese día del calendario
const tabla = (columnas, filas, pie, dias) => `<table><thead><tr>${columnas.map(([t, n]) => `<th${n ? ' class="n"' : ''}>${t}</th>`).join('')}</tr></thead>
    <tbody>${filas.length ? filas.map((f, r) => `<tr${dias ? ` data-fecha="${dias[r].fecha}" data-tipo="${dias[r].tipo}" tabindex="0" title="Ver en el calendario"` : ''}>${f.map((x, i) => `<td${columnas[i][1] ? ' class="n"' : ''}>${x}</td>`).join('')}</tr>`).join('') : `<tr><td colspan="${columnas.length}" class="gris">Sin registros en este periodo.</td></tr>`}${pie || ''}</tbody></table>`;

// Vacaciones: saldo de cada persona en su año de servicio vigente y los periodos que caen en las fechas del reporte.
// Sin `personas` (el operario no puede leer Personal) solo se listan los periodos capturados.
function seccionVacaciones({ manuales, personas, usuarios, personaId, desde, hasta }) {
    const hoy = hoyISO();
    const todas = manuales.filter(m => m.tipo === 'vacaciones' && m.inicio).map(m => {
        const persona = personaDeVacacion(m, personas, usuarios)?.persona || null;
        return { ...m, fin: finDe(m), persona, dias: diasDeVacacion(m, persona) };
    });
    const delPeriodo = todas.filter(e => e.inicio <= hasta && e.fin >= desde && (!personaId || e.persona?.id === personaId)).sort((a, b) => a.inicio.localeCompare(b.inicio));
    const estado = e => (e.fin < hoy ? 'Tomadas' : e.inicio <= hoy ? 'En curso' : 'Programadas');
    let html = '';
    const lista = personas.filter(p => !personaId || p.id === personaId);
    if (lista.length) {
        html += `<h2>Saldo por persona (año de servicio vigente)</h2>` + tabla(
            [['Persona'], ['Año de servicio'], ['Corresponden', 1], ['Tomados', 1], ['Programados', 1], ['Por tomar', 1]],
            lista.map(p => {
                const s = saldoVacaciones(p, todas, hoy);
                const sinAnio = s.anios === 0;   // todavía no cumple su primer año: no hay saldo que restar
                return [esc(p.nombre), s.corresponden === null ? `Año ${s.desde.slice(0, 4)} (sin fecha de ingreso)` : `${fecha(s.desde)} al ${fecha(s.hasta)}${sinAnio ? ' (primer año)' : ''}`, s.corresponden ?? '-', s.tomados, s.programados, sinAnio ? '-' : s.quedan ?? '-'];
            }));
    }
    let total = 0;
    const filas = delPeriodo.map(e => {
        const n = e.dias.filter(d => d >= desde && d <= hasta).length;
        total += n;
        return [esc(e.persona?.nombre || e.titulo), fecha(e.inicio), fecha(e.fin), n, estado(e), esc(e.nota || '')];
    });
    html += `<h2>Vacaciones del periodo</h2>` + tabla([['Persona'], ['Desde'], ['Hasta'], ['Días', 1], ['Estado'], ['Nota']], filas,
        filas.length ? `<tr class="tot"><td colspan="3">Total</td><td class="n">${total}</td><td colspan="2"></td></tr>` : '',
        delPeriodo.map(e => ({ fecha: e.inicio < desde ? desde : e.inicio, tipo: 'vacaciones' })))
        + `<p class="nota">Los días no cuentan el descanso de cada persona ni los feriados oficiales.</p>`;
    return html;
}

// Los demás tipos: un renglón por evento (los capturados de varios días salen una sola vez, con su rango)
function seccionEventos(nombre, eventos) {
    const vistos = new Set();
    const unicos = eventos.filter(e => { if (!e.manual) return true; if (vistos.has(e.manual.id)) return false; vistos.add(e.manual.id); return true; });
    const filas = unicos.map(e => [e.manual ? rango(e.manual.inicio, finDe(e.manual)) : fecha(e.fecha), esc(e.titulo), esc(e.manual ? [e.manual.local && 'Local ' + e.manual.local, e.manual.nota].filter(Boolean).join(' · ') : e.det || '')]);
    return `<h2>${esc(nombre)}</h2>` + tabla([['Fecha'], ['Evento'], ['Detalle']], filas, '', unicos);
}

const CSS = `
#hoja-reporte { display: none; }
@media print {
    @page { size: letter portrait; margin: ${MARGEN_VERTICAL}; }
    body > *:not(#hoja-reporte) { display: none !important; }
    #hoja-reporte { display: block !important; }
    ${CSS_CABECERA}
    ${cssDoc('#hoja-reporte')}
    /* El encabezado con logo se repite en cada hoja: va como thead de una tabla que envuelve el reporte */
    #hoja-reporte .hoja-tabla > thead > tr > td, #hoja-reporte .hoja-tabla > tbody > tr > td { padding: 0; border: 0; }
    #hoja-reporte .hoja-tabla > tbody > tr { break-inside: auto; page-break-inside: auto; }
    #hoja-reporte .hoja-tabla > thead .lf-cab { box-sizing: border-box; min-height: 66px; margin-bottom: 14px !important; }
    #hoja-reporte .cab-titulo { margin: -80px 0 26px; height: 54px; display: flex; flex-direction: column; justify-content: center; }
    #hoja-reporte .cab-titulo h1 { margin: 0 0 3px; font-size: 18px; line-height: 1.15; font-weight: 900; }
    #hoja-reporte .cab-titulo p { margin: 0; color: #5f6670; font-size: 10.5px; line-height: 1.35; }
}`;

// La misma hoja en pantalla, para verla sin generar el PDF
const CSS_VISTA = `${CSS_CABECERA}
${cssDoc('#vista-reporte')}
/* En pantalla todo se amplía a la letra del panel (14 px); el PDF conserva la medida de los exports */
#vista-reporte { background: #fff; overflow-x: auto; zoom: 1.33; }
#vista-reporte tr[data-fecha] { cursor: pointer; }
#vista-reporte tr[data-fecha]:hover td, #vista-reporte tr[data-fecha]:focus-visible td, #vista-reporte tr.sel td { background: var(--accion-suave, #eaf0f6); }`;

/** tipos = [{clave, nombre}] elegidos; eventosDe(clave) = eventos del Calendario de ese tipo entre las fechas. */
function armar({ tipos, desde, hasta, personaId, manuales, personas, usuarios, eventosDe }) {
    const soloVac = tipos.length === 1 && tipos[0].clave === 'vacaciones';
    const persona = personas.find(p => p.id === personaId);
    const titulo = soloVac ? 'Reporte de vacaciones' : 'Reporte del calendario';
    const lineas = [esc([persona?.nombre, `Del ${fecha(desde)} al ${fecha(hasta)}`].filter(Boolean).join(' · ')), `La Fábrica de Chocolate · elaborado el ${fecha(hoyISO())}`];
    const cuerpo = tipos.map(t => t.clave === 'vacaciones'
        ? seccionVacaciones({ manuales, personas, usuarios, personaId, desde, hasta })
        : seccionEventos(t.nombre, eventosDe(t.clave))).join('');
    return { titulo, persona, html: cabeceraExport(titulo, lineas, '../css/logo-export.png') + cuerpo };
}

export function verReporteCalendario(opciones, contenedor) {
    if (!document.getElementById('estilo-vista-reporte')) {
        const st = document.createElement('style'); st.id = 'estilo-vista-reporte'; st.textContent = CSS_VISTA; document.head.appendChild(st);
    }
    contenedor.id = 'vista-reporte';
    contenedor.innerHTML = armar(opciones).html;
}

export function exportarReporteCalendario(opciones) {
    let hoja = document.getElementById('hoja-reporte');
    if (!hoja) {
        const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
        hoja = document.createElement('div'); hoja.id = 'hoja-reporte'; document.body.appendChild(hoja);
    }
    const { titulo, persona, html } = armar(opciones);
    hoja.innerHTML = html;

    const cab = hoja.querySelector(':scope > .lf-cab');
    const envoltura = document.createElement('table'); envoltura.className = 'hoja-tabla';
    const encabezado = cab.querySelector(':scope > div'); encabezado.className = 'cab-titulo';   // el título se queda en la 1.ª hoja
    envoltura.createTHead().insertRow().insertCell().append(cab);
    const celda = envoltura.appendChild(document.createElement('tbody')).insertRow().insertCell();
    celda.append(encabezado);
    while (hoja.firstChild) celda.append(hoja.firstChild);
    hoja.append(envoltura);

    // Se imprime hasta que cargue el logo
    const img = hoja.querySelector('img');
    Promise.race([img.decode().catch(() => {}), new Promise(ok => setTimeout(ok, 3000))]).then(() => {
        const previo = document.title;
        document.title = nombreArchivo([titulo, persona?.nombre]);
        window.print();
        setTimeout(() => { document.title = previo; }, 1000);
    });
}
