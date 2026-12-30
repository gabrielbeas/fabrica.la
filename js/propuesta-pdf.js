// Carta-propuesta de un proceso de Nuevos contratos (formulario único de locales/contrato-nuevo.html).
import { fechaLarga } from './selector-fecha.js?v=20261230-1';
import { CSS_CABECERA, cabeceraExport, nombreArchivo } from './export-cabecera.js?v=20261230-1';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const dinero = n => '$' + (Number(n) || 0).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fechaTxt = fechaLarga;
const sumaDia = (iso, n) => { const d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };

const CSS_PROPUESTA = `${CSS_CABECERA}
        @media print {
            @page { size: letter portrait; margin: 14mm; }
            /* El encabezado con logo se repite en cada hoja: va como thead de una tabla que envuelve la hoja */
            #hoja.propuesta table.hoja-tabla { width: 100%; border-collapse: collapse; }
            #hoja.propuesta table.hoja-tabla > thead { display: table-header-group; }
            #hoja.propuesta table.hoja-tabla > tbody > tr > td, #hoja.propuesta table.hoja-tabla > thead > tr > td { padding: 0; font: inherit; }
            #hoja.propuesta table.hoja-tabla > thead .lf-cab { box-sizing: border-box; min-height: 66px; margin-bottom: 14px !important; }
            /* En la 1.ª hoja el título va a la izquierda, en el mismo renglón del logo; las siguientes hojas solo repiten el logo con su línea */
            #hoja.propuesta .cab-titulo { margin: -80px 0 18px !important; height: 54px; display: flex; flex-direction: column; justify-content: center; font-family: Archivo, Arial, sans-serif; }
            #hoja.propuesta .cab-titulo h1 { margin: 0 0 3px; font-size: 18px; line-height: 1.15; font-weight: 700; color: #181817; }
            #hoja.propuesta .cab-titulo p { margin: 0; color: #62625e; font-size: 10.5px; line-height: 1.35; }
            body > .main, #navbar-root, nav { display: none !important; }
            #hoja.propuesta { display: block; min-height: 0; text-align: left; color: #181817; font: 10.5px/1.4 Archivo, Arial, sans-serif; }
            #hoja.propuesta h1 { font-size: 19px; margin: 0; font-weight: 700; }
            #hoja.propuesta h3 { font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: .06em; color: #181817; margin: 10px 0 5px; border-bottom: 1px solid #e2e2df; padding-bottom: 3px; break-after: avoid; }   /* = h2 de cssDoc */
            #hoja.propuesta .campos { display: grid; grid-template-columns: 1fr 1fr; gap: 5px 26px; }
            #hoja.propuesta .campo { break-inside: avoid; }
            #hoja.propuesta .campo.ancho { grid-column: 1 / -1; }
            #hoja.propuesta .campo:has(.v.largo) { break-inside: auto; }   /* los textos largos (notas) se parten entre páginas y aprovechan el espacio libre */
            #hoja.propuesta .campo:has(.v.largo) .v { orphans: 3; widows: 3; }
            #hoja.propuesta .campo:has(.v.largo) .et { break-after: avoid; }
            #hoja.propuesta .campo .et { font-size: 8.5px; color: #62625e; text-transform: uppercase; letter-spacing: .05em; }
            #hoja.propuesta .campo .et { margin-bottom: 3px; }
            #hoja.propuesta .campo .v { border-bottom: 1px solid #8c8c88; min-height: 18px; padding: 1px 0 2px; white-space: pre-wrap; font-size: 11px; }
            #hoja.propuesta .campo .v.largo { min-height: 34px; }
            #hoja.propuesta .carta p { color: #181817; margin: 0 0 10px; font-size: 11px; line-height: 1.5; }
            #hoja.propuesta .dest-carta { margin-bottom: 12px; font-size: 11px; line-height: 1.6; }
            #hoja.propuesta .dest-carta b { font-size: 12px; }
            #hoja.propuesta .firmas { display: grid; grid-template-columns: 1fr 1fr; gap: 40px; margin-top: 46px; break-inside: avoid; text-align: center; font-size: 10px; }
            #hoja.propuesta .firmas.una { grid-template-columns: 1fr; width: 50%; margin-left: auto; margin-right: auto; }
            #hoja.propuesta .firmas div { border-top: 1px solid #181817; padding-top: 4px; }
            #hoja.propuesta .cierre { break-inside: avoid; }
            #hoja.propuesta .pie { margin: 14px 0 0; font-size: 9px; color: #62625e; }   /* sin margen abajo: si no, unos px de sobra pasan a una 2.ª hoja en blanco */
        }
`;

const PASOS = {
    1: [
        { t: 'Dirigida a', ayuda: 'Persona a quien va la propuesta.', campos: [
            ['dirigidaA', 'Nombre de la persona', 'texto', true],
            ['empresa', 'Empresa o proyecto (opcional)', 'texto'], ['fechaPropuesta', 'Fecha de la propuesta', 'fecha'],
            ['vigenciaActiva', 'La propuesta tiene vigencia', 'check'], ['vigenciaDias', 'Días de vigencia de la propuesta', 'numero']
        ] },
        { t: 'Local', ayuda: 'Local que se propone, con su superficie (tomada del contrato).', campos: [
            ['notasLocal', 'Notas', 'textarea', true]
        ], calc: ['local', 'superficie', 'acceso'], orden: ['calc:local', 'calc:superficie', 'calc:acceso', 'notasLocal'] },
        { t: 'Vigencia', ayuda: 'Fechas y plazo propuestos.', campos: [
            ['inicio', 'Inicio', 'fecha'], ['anios', 'Plazo', 'plazo'], ['fechaLimite', 'Fecha límite de pago', 'texto'],
            ['notasInternas', 'Notas', 'textarea', true]
        ], calc: ['fin', 'incrementoFecha'], orden: ['inicio', 'calc:fin', 'anios', 'fechaLimite', 'calc:incrementoFecha', 'notasInternas'] },
        { t: 'Renta', ayuda: 'Renta con la que empieza el primer año, condiciones de pago y depósito en garantía. Sin proyección de años siguientes.', campos: [
            ['renta', 'Renta mensual (sin IVA)', 'dinero'], ['rentaIva', 'Renta mensual con IVA (16 %)', 'dinero'],
            ['incrementoTipo', 'Incremento anual', 'texto'],
            ['periodoGracia', 'Periodo de gracia (meses)', 'texto'], ['moratoriosContrato', 'Intereses moratorios', 'texto'],
            ['mesesDeposito', 'Meses de depósito', 'numero'],
            ['notasIncremento', 'Notas sobre el incremento anual', 'textarea', true]
        ], calc: ['incrementoExpl', 'deposito'], orden: ['renta', 'rentaIva', 'incrementoTipo', 'calc:incrementoExpl', 'notasIncremento', 'periodoGracia', 'moratoriosContrato', 'mesesDeposito', 'calc:deposito'] }
    ]
};
// Incremento anual = INPC + un porcentaje extra acordado (puede ser cero). De lo que se escribe en «Incremento anual»
// ("INPC", "INPC + 2", "INPC + 1.5 %") se saca el extra y con él se arma la explicación (no editable).
const BASE_INPC = 'Variación anual del INPC publicado por el INEGI (www.inegi.org.mx), del mes previo al aniversario';
function extraInpc(txt) {   // número de puntos extra sobre el INPC; null si el texto no es un incremento basado en el INPC
    const t = String(txt || '');
    if (!/inpc/i.test(t)) return null;
    const m = t.match(/inpc\s*(?:\+|m[aá]s)\s*(\d+(?:[.,]\d+)?)/i);
    return m ? Number(m[1].replace(',', '.')) : 0;
}
function explicacionIncremento(txt) {
    const t = String(txt || '').trim();
    if (!t) return '';
    const extra = extraInpc(t);
    if (extra === null) {
        const f = t.match(/(\d+(?:[.,]\d+)?)\s*%/);
        return f ? `Incremento fijo anual de ${f[1].replace(',', '.')} %, aplicado cada año de vigencia.` : `Incremento anual: ${t}.`;
    }
    if (!extra) return BASE_INPC + '.';
    const n = extra.toLocaleString('es-MX', { maximumFractionDigits: 2 });
    return `${BASE_INPC}, más ${n} ${extra === 1 ? 'punto porcentual' : 'puntos porcentuales'}.`;
}
const CALC = {
    incrementoExpl: ['Explicación del incremento', 'c_incrementoExpl'],
    local: ['Número de local', 'c_local'], superficie: ['Superficie', 'c_superficie'], acceso: ['Acceso al local', 'c_acceso'],
    fin: ['Fin del contrato', 'c_fin'], incrementoFecha: ['Primer incremento de renta', 'c_incrementoFecha'],
    rentaIva: ['Renta mensual con IVA (16 %)', 'c_rentaIva'], deposito: ['Depósito requerido', 'c_deposito']
};

export { explicacionIncremento };

// hoja = contenedor de impresión; val(clave) = valor del formulario; calcular() = { inicio, anios, fin, incr, deposito, meses, conIva }
export function pdfPropuesta({ hoja, val, calcular, c, locales, m2 }) {
    const preparar = () => {
        if (!document.getElementById('estilosPropuesta')) { const st = document.createElement('style'); st.id = 'estilosPropuesta'; st.textContent = CSS_PROPUESTA; document.head.appendChild(st); }
        hoja.className = 'propuesta';
    };
    // ---- Impresión ----
    const campo = (et, valor, ancho, largo) => `<div class="campo${ancho ? ' ancho' : ''}"><div class="et">${esc(et)}</div><div class="v${largo ? ' largo' : ''}">${esc(valor)}</div></div>`;
    const encabezado = titulo => cabeceraExport(titulo, [`Local ${esc(locales)}${m2 ? ' · ' + m2.toLocaleString('es-MX') + ' m²' : ''}`, 'La Fábrica de Chocolate'], '../css/logo-export.png');

    function seccionImpresa(s) {
        const d = calcular();
        const calcs = { incrementoExpl: explicacionIncremento(val('incrementoTipo')), local: locales, superficie: m2 ? m2.toLocaleString('es-MX') + ' m²' : '', acceso: c.acceso || '', fin: d.porDefinir ? 'Por definir' : fechaTxt(d.fin), incrementoFecha: d.incrTexto, rentaIva: dinero(d.conIva), deposito: d.meses ? `${dinero(d.deposito)} (${d.meses} mes${d.meses === 1 ? '' : 'es'} de renta)` : '' };
        const cs = Object.fromEntries(s.campos.map(([k, et, tipo, ancho]) => {
            let valor = val(k);
            if (tipo === 'fecha') valor = k === 'inicio' && d.porDefinir ? 'Por definir' : fechaTxt(valor);
            if (tipo === 'plazo') valor = `${valor} año${+valor > 1 ? 's' : ''}`;
            if ((k === 'renta' || k === 'rentaIva') && valor) valor = dinero(valor) + (k === 'renta' ? (+val('mantenimientoPct') > 0 ? ` + mantenimiento (${val('mantenimientoPct')} %) + IVA` : ' + IVA') : ' (IVA incluido)');
            return [k, campo(et, valor, ancho, tipo === 'textarea')];
        }));
        const cc = Object.fromEntries((s.calc || []).map(k => ['calc:' + k, campo(CALC[k][0], calcs[k])]));
        const todo = { ...cs, ...cc };
        for (const n of ['notasLocal', 'notasInternas', 'notasIncremento']) if (!val(n).trim()) delete todo[n];   // las notas solo salen si se escribió algo
        const claves = s.orden ? s.orden.filter(k => k in todo) : Object.keys(todo);
        return `<h3>${s.t}</h3><div class="campos">${claves.map(k => todo[k]).join('')}</div>`;
    }

    // Espera a que cargue el logo antes de abrir la impresión (si no, el PDF puede salir sin él)
    const imprimirHoja = nombre => {
        const cab = hoja.querySelector(':scope > .lf-cab');
        if (cab) {   // encabezado repetido en cada hoja
            const tabla = document.createElement('table'); tabla.className = 'hoja-tabla';
            const titulo = cab.querySelector(':scope > div'); titulo.className = 'cab-titulo';   // el texto se queda en la 1.ª hoja; en el encabezado repetido solo queda el logo
            const th = tabla.createTHead().insertRow().insertCell(); th.append(cab);
            const td = tabla.appendChild(document.createElement('tbody')).insertRow().insertCell();
            td.append(titulo);
            while (hoja.firstChild) td.append(hoja.firstChild);
            hoja.append(tabla);
        }
        const img = hoja.querySelector('img');
        const imprimir = () => { const previo = document.title; document.title = nombre; window.print(); setTimeout(() => { document.title = previo; }, 1000); };
        if (!img || img.complete) { imprimir(); return; }
        let listo = false;
        const ir = () => { if (!listo) { listo = true; imprimir(); } };
        img.addEventListener('load', ir); img.addEventListener('error', ir); setTimeout(ir, 1500);
    };

    // Paso 1: carta-propuesta corta con los generales
    function imprimirPaso1({ vigente, renovacion }) {
        const d = calcular();
        const hasta = vigente && val('vigenciaDias') && val('fechaPropuesta') ? fechaTxt(sumaDia(val('fechaPropuesta'), +val('vigenciaDias'))) : '';
        const datos = PASOS[1].filter(s => s.t !== 'Dirigida a').map(s => seccionImpresa(s)).join('');
        hoja.innerHTML = `
            ${encabezado('Propuesta de arrendamiento')}
            <div class="dest-carta">
                <div>${fechaTxt(val('fechaPropuesta'))}</div>
                <div style="margin-top:8px">Para: <b>${esc(val('dirigidaA') || 'Por definir')}</b></div>
                ${val('empresa') ? `<div>Empresa: <b>${esc(val('empresa'))}</b></div>` : ''}
            </div>
            <div class="carta"><p>Con gusto le presentamos la propuesta de arrendamiento del Local ${esc(locales)}${m2 ? `, de ${m2.toLocaleString('es-MX')} m²` : ''}, en La Fábrica de Chocolate.</p></div>
            ${datos}
            <div class="cierre"><div class="carta" style="margin-top:12px">${renovacion ? '' : '<p>Si la propuesta es de su interés, le pediremos los datos generales del arrendatario, como persona física o persona moral, para preparar el contrato.</p>'}${hasta ? `<p>Esta propuesta tiene vigencia hasta el ${hasta}.</p>` : ''}</div>
            <div class="firmas una"><div>La Fábrica de Chocolate</div></div>
            <p class="pie">Cifras en pesos mexicanos. La renta se factura con IVA de 16 %; el agua se factura aparte. Esta propuesta no constituye contrato y está sujeta a la firma del contrato de arrendamiento.</p></div>`;
        imprimirHoja(nombreArchivo(['Propuesta de arrendamiento', `Local ${locales}`, val('empresa') || val('dirigidaA') || c.nombreComercial || c.razonSocial], val('fechaPropuesta') || undefined));
    }

    return {
        propuesta: opciones => { preparar(); imprimirPaso1(opciones); }
    };
}
