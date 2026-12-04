// Facturación mensual a locatarios: cálculo y utilidades compartidas
import { db } from './auth.js?v=20261117-1';
import { CSS_CABECERA, cabeceraExport, cssDoc, MARGEN_VERTICAL, MARGEN_HORIZONTAL } from './export-cabecera.js?v=20261118-4';
import {
  collection, getDocs, getDoc, doc, query, where
} from 'https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js';

export const IVA = 0.16;
export const BASURA_DEFAULT = { subtotal: 158.28, iva: 25.32, total: 183.60 };
// Valores por defecto de facturacion_config/general; se cambian en Configuración
export const MORATORIOS_DEFAULT = 0.05;   // sobre la renta sin IVA
export const DIA_LIMITE_DEFAULT = 10;     // pagos después de este día son tarde

export const ESTADOS = {
  pendiente:   { txt: 'Pendiente',       clase: 'e-pendiente' },
  en_proceso:  { txt: 'En proceso',      clase: 'e-proceso' },
  pagado:      { txt: 'Pagado a tiempo', clase: 'e-pagado' },
  pago_tarde:  { txt: 'Pagado tarde',    clase: 'e-tarde' }
};

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
export const mesTxt = m => { if (!m) return '-'; const [y, mm] = m.split('-'); return `${MESES[+mm - 1]} ${y}`; };
export const mesActual = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };
export const mesMas = (m, n) => { const [y, mm] = m.split('-').map(Number); const d = new Date(y, mm - 1 + n, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };
export const r2 = n => (n < 0 ? -1 : 1) * Math.round(Number((Math.abs(n) * 100).toPrecision(13))) / 100 + 0;
export const dinero = n => typeof n === 'number' ? (n <= -0.005 ? '-$' : '$') + Math.abs(n).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '-';
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const hoyISO = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };

export const facturaId = (contratoId, mes) => `${contratoId}_${mes}`;

// Concepto a partir de un subtotal (IVA 16%)
export function conceptoDesdeSubtotal(concepto, subtotal, extra = {}) {
  const s = r2(subtotal || 0);
  return { concepto, subtotal: s, iva: r2(s * IVA), total: r2(s * (1 + IVA)), ...extra };
}
// Concepto a partir de un total que ya incluye IVA (el agua se cobra así)
export function conceptoDesdeTotal(concepto, total, extra = {}) {
  const t = r2(total || 0);
  const s = r2(t / (1 + IVA));
  return { concepto, subtotal: s, iva: r2(t - s), total: t, ...extra };
}

export function totales(conceptos) {
  const sum = k => r2(conceptos.reduce((a, c) => a + (Number(c[k]) || 0), 0));
  return { subtotal: sum('subtotal'), iva: sum('iva'), total: sum('total') };
}

export async function cargarConfigGeneral() {
  const s = await getDoc(doc(db, 'facturacion_config', 'general'));
  return { basura: BASURA_DEFAULT, moratoriosPct: MORATORIOS_DEFAULT, diaLimitePago: DIA_LIMITE_DEFAULT, ...(s.exists() ? s.data() : {}) };
}

export async function cargarLecturas() {
  const [s, sp] = await Promise.all([getDocs(collection(db, 'agua_lecturas')), getDocs(collection(db, 'siapa_periodos'))]);
  const lecturas = s.docs.map(d => d.data());
  lecturas.siapa = sp.docs.map(d => d.data());   // periodos de SIAPA: dan el costo real por m³ para el ajuste de agua
  return lecturas;
}

export async function cargarFacturasMes(mes) {
  const s = await getDocs(query(collection(db, 'facturas'), where('mes', '==', mes)));
  return s.docs.map(d => ({ id: d.id, ...d.data() }));
}

export async function cargarFacturasContrato(contratoId) {
  const s = await getDocs(query(collection(db, 'facturas'), where('contratoId', '==', contratoId)));
  return s.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => b.mes.localeCompare(a.mes));
}

// Última lectura con importe de un tubo hasta el último día de un mes (incluye las tomadas en ese mes)
// El agua que se factura en un mes es la del MES ANTERIOR (ej. factura de octubre → lectura de septiembre).
// Se toma la última lectura capturada antes del día 1 del mes de la factura.
function ultimaLecturaHasta(lecturas, tubo, mes) {
  const limite = `${mes}-01`;
  return lecturas
    .filter(l => l.tubo === tubo && l.fecha < limite && typeof l.importe === 'number')
    .sort((a, b) => b.fecha.localeCompare(a.fecha))[0] || null;
}
const idLectura = l => `${l.tubo}_${l.fecha}`;

export async function cargarTodasLasFacturas() {
  const s = await getDocs(collection(db, 'facturas'));
  return s.docs.map(d => ({ id: d.id, ...d.data() }));
}

/**
 * Lecturas de agua que este contrato ya pagó en OTRAS facturas (para no cobrarlas dos veces).
 * - Facturas del panel: guardan los ids de las lecturas que usaron.
 * - Facturas importadas del Sheet: usaban la última lectura ANTERIOR a su mes.
 * Solo se revisan facturas del mismo contrato (el tubo 21 se comparte entre dos contratos).
 */
export function lecturasFacturadas(facturas, contrato, lecturas, excluirId = null) {
  const usadas = new Set();
  const tubos = ((contrato || {}).facturacion || {}).tubos || [];
  facturas.forEach(f => {
    if (f.id === excluirId || f.contratoId !== contrato.id) return;
    const agua = (f.conceptos || []).find(c => c.tipo === 'agua' || (!c.tipo && /AGUA/.test(c.concepto)));
    if (!agua || !(Number(agua.total) > 0)) return;
    if (Array.isArray(agua.lecturaIds)) { agua.lecturaIds.forEach(id => usadas.add(id)); return; }
    if (f.origen === 'sheets') {
      // Se identifica la lectura cuyo importe coincide con el agua cobrada en el Sheet
      tubos.forEach(({ tubo, proporcion = 1 }) => {
        const l = lecturas
          .filter(x => x.tubo === tubo && x.fecha < `${f.mes}-01` && typeof x.importe === 'number' && Math.abs(x.importe * proporcion - agua.total) <= 0.05)
          .sort((a, b) => b.fecha.localeCompare(a.fecha))[0];
        if (l) usadas.add(idLectura(l));
      });
    }
  });
  return usadas;
}

/** Concepto de agua de un contrato para un mes, con las lecturas capturadas en el panel */
export function conceptoAgua(contrato, mes, lecturas, facturadas = new Set()) {
  const tubos = ((contrato || {}).facturacion || {}).tubos || [];
  if (!tubos.length) return { concepto: null, avisos: [] };
  const avisos = [];
  let total = 0; const fechas = []; const ids = []; let periodo = null;
  tubos.forEach(({ tubo, proporcion = 1 }) => {
    const l = ultimaLecturaHasta(lecturas, tubo, mes);
    if (!l) { avisos.push(`Sin lecturas de agua del tubo ${tubo} antes de ${mesTxt(mes)}.`); return; }
    if (facturadas.has(idLectura(l))) {
      avisos.push(`Tubo ${tubo}: no hay lectura nueva; la última (${l.fecha}) ya se cobró. Captura la lectura en Lecturas de Agua y recalcula.`);
      return;
    }
    if (l.fecha.slice(0, 7) !== mesMas(mes, -1)) avisos.push(`Tubo ${tubo}: no hay lectura de ${mesTxt(mesMas(mes, -1))}; se usó la del ${l.fecha}.`);
    if (typeof l.consumo === 'number' && l.consumo < 0) avisos.push(`Tubo ${tubo}: la lectura del ${l.fecha} tiene consumo negativo (${l.consumo} m³).`);
    total += l.importe * proporcion;
    ids.push(idLectura(l));
    if (!periodo || l.fecha.slice(0, 7) > periodo) periodo = l.fecha.slice(0, 7);
    fechas.push(`tubo ${tubo}: lectura del ${l.fecha}${typeof l.consumo === 'number' ? `, ${l.consumo} m³` : ''}${proporcion !== 1 ? ` (${Math.round(proporcion * 100)}%)` : ''}`);
  });
  const aj = ajusteAgua(contrato, mes, lecturas);
  return {
    concepto: conceptoDesdeTotal('SUMINISTRO DE AGUA', total, { tipo: 'agua', periodo: periodo || mes, lecturas: fechas.join(' · '), lecturaIds: ids }),
    ajuste: aj.concepto,
    avisos: [...avisos, ...aj.avisos]
  };
}

/**
 * Ajuste de agua al costo real de SIAPA (27/11/2026). El agua se cobra con el costo por m³ de Configuración,
 * pero el recibo de SIAPA de ese mismo consumo llega un mes después. Por eso la factura de un mes lleva,
 * además del agua del mes anterior, la diferencia de la lectura que se cobró en la factura anterior:
 * m³ de la lectura × (costo real de SIAPA − costo por m³ con que se cobró), con IVA incluido como el agua.
 * Costo real = importe ÷ m³ del periodo de SIAPA más cercano a la lectura (máx. 20 días).
 * Positivo = cargo; negativo = abono. Solo para lecturas desde AJUSTE_AGUA_DESDE.
 */
export const AJUSTE_AGUA_DESDE = '2026-10-01';
export function costoRealSiapa(periodosSiapa, fecha) {
  const dias = (a, b) => Math.abs(new Date(a) - new Date(b)) / 864e5;
  const p = (periodosSiapa || []).filter(x => x.m3 > 0 && typeof x.importe === 'number' && dias(x.fechaLectura, fecha) <= 20)
    .sort((a, b) => dias(a.fechaLectura, fecha) - dias(b.fechaLectura, fecha))[0];
  return p ? { costo: r2(p.importe / p.m3), periodo: p } : null;
}
function ajusteAgua(contrato, mes, lecturas) {
  const tubos = ((contrato || {}).facturacion || {}).tubos || [];
  const mesLectura = mesMas(mes, -2);   // lecturas que se cobraron en la factura anterior
  const avisos = [], partes = [];
  let total = 0;
  tubos.forEach(({ tubo, proporcion = 1 }) => {
    const l = ultimaLecturaHasta(lecturas, tubo, mesMas(mes, -1));
    if (!l || l.fecha < AJUSTE_AGUA_DESDE || l.fecha.slice(0, 7) !== mesLectura || typeof l.consumo !== 'number' || l.consumo <= 0) return;
    const real = costoRealSiapa(lecturas.siapa, l.fecha);
    if (!real) { avisos.push(`Ajuste de agua de ${mesTxt(mesLectura)} pendiente (tubo ${tubo}): falta capturar en SIAPA el recibo de ese periodo.`); return; }
    const cobrado = typeof l.costoM3 === 'number' ? l.costoM3 : r2(l.importe / l.consumo);
    const dif = r2(l.consumo * real.costo * proporcion) - r2(l.importe * proporcion);
    if (Math.abs(dif) < 0.005) return;
    total += dif;
    partes.push(`tubo ${tubo}: ${l.consumo} m³${proporcion !== 1 ? ` (${Math.round(proporcion * 100)}%)` : ''} × (${dinero(real.costo)} SIAPA − ${dinero(cobrado)} cobrado)`);
  });
  if (!partes.length || Math.abs(total) < 0.005) return { concepto: null, avisos };
  return {
    concepto: conceptoDesdeTotal('AJUSTE DE AGUA (COSTO REAL SIAPA)', total, { tipo: 'agua_ajuste', periodo: mesLectura, lecturas: partes.join(' · ') }),
    avisos
  };
}

/** Reemplaza el agua de una factura existente con las lecturas actuales (conserva lo demás) */
export function actualizarAguaEnFactura(factura, contrato, lecturas, facturadas) {
  const { concepto, ajuste, avisos } = conceptoAgua(contrato, factura.mes, lecturas, facturadas);
  const conceptos = (factura.conceptos || [])
    .filter(c => !(c.tipo === 'agua' || c.tipo === 'agua_ajuste' || /AGUA/.test(c.concepto)))
    // La recolección de basura corresponde al mismo mes de la factura
    .map(c => (c.tipo === 'basura' || /BASURA/.test(c.concepto)) ? { ...c, periodo: factura.mes } : c);
  if (concepto) conceptos.push(concepto);
  if (ajuste) conceptos.push(ajuste);
  const otrosAvisos = (factura.avisos || []).filter(a => !/^Tubo |^Sin lecturas de agua|^Ajuste de agua/.test(a));
  return { conceptos, ...totales(conceptos), avisos: [...otrosAvisos, ...avisos] };
}

/**
 * Renta mensual que rige en un mes, según los periodos con fechas de `contrato.rentas` (desde/hasta):
 * la del periodo con el `desde` más reciente que no pase del primer día del mes (la renta sigue igual
 * mientras no se aplique un incremento). Sin periodos con fechas, o para un mes anterior al primero,
 * la renta vigente del contrato (`total` / `totalIva`).
 * Devuelve { renta (sin IVA), rentaIva (con IVA), periodo }.
 */
export function rentaDelMes(contrato, mes) {
  const vigente = r2(Number(contrato.total) || 0);
  const vigenteIva = typeof contrato.totalIva === 'number' ? r2(contrato.totalIva) : r2(vigente * (1 + IVA));
  const periodos = (contrato.rentas || []).filter(r => /^\d{4}-\d{2}-\d{2}$/.test(r.desde || '') && typeof r.monto === 'number')
    .sort((a, b) => a.desde.localeCompare(b.desde));
  const p = [...periodos].reverse().find(r => r.desde <= `${mes}-01`);
  if (!p) return { renta: vigente, rentaIva: vigenteIva, periodo: null };
  const renta = r2(p.monto);
  // Si es la renta vigente se respeta su «con IVA» tal cual (como en el Sheet); si no, +16%
  return { renta, rentaIva: renta === vigente ? vigenteIva : r2(renta * (1 + IVA)), periodo: p };
}

/**
 * Genera (prellena) la factura de un contrato para un mes.
 * Renta: del contrato. Agua: de las lecturas. Basura: monto fijo. Moratorios: 0.
 */
export function generarFactura(contrato, mes, lecturas, general, facturadas = new Set()) {
  const cfg = contrato.facturacion || {};
  const conceptos = [];
  const avisos = [];
  if (contratoVencidoEn(contrato, mes)) avisos.push(`El contrato venció el ${contrato.fin}: revisa si ya se renovó.`);

  // Renta: si el contrato tiene "con IVA", se respeta tal cual (como en el Sheet)
  const { renta, rentaIva } = rentaDelMes(contrato, mes);
  conceptos.push({ concepto: cfg.conceptoRenta || 'RENTA', subtotal: r2(renta), iva: r2(rentaIva - renta), total: r2(rentaIva), tipo: 'renta' });
  conceptos.push({ concepto: 'EXTRAORDINARIO', subtotal: 0, iva: 0, total: 0, tipo: 'extraordinario', descripcion: '' });
  conceptos.push({ concepto: 'INTERESES MORATORIOS', subtotal: 0, iva: 0, total: 0, tipo: 'moratorios' });

  if (cfg.basura) {
    const b = general.basura || BASURA_DEFAULT;
    conceptos.push({ concepto: 'RECOLECCIÓN DE BASURA', subtotal: b.subtotal, iva: b.iva, total: b.total, tipo: 'basura', periodo: mes });
  }

  const agua = conceptoAgua(contrato, mes, lecturas, facturadas);
  if (agua.concepto) conceptos.push(agua.concepto);
  if (agua.ajuste) conceptos.push(agua.ajuste);
  avisos.push(...agua.avisos);

  return {
    contratoId: contrato.id,
    mes,
    razonSocial: cfg.razonSocialFactura || contrato.razonSocial,
    locales: contrato.locales || [],
    rfc: contrato.rfc || null,
    correos: cfg.correos || [],
    metodoPago: cfg.metodoPago || 'PUE',
    moratoriosPct: 0,
    conceptos,
    ...totales(conceptos),
    estadoPago: 'pendiente',
    fechaPago: null,
    notas: '',
    avisos,
    origen: 'panel'
  };
}

// Contratos que se facturan: todos los que tienen datos de facturación
// (un contrato vencido se sigue facturando mientras el locatario ocupe el local; se avisa)
export function contratosFacturables(contratos, mes = null) {
  return contratos.filter(c => c.facturacion && c.facturacion.activo !== false && (!mes || contratoEnMes(c, mes)));
}
/** ¿El contrato rige en ese mes (AAAA-MM)? Solo cambia algo en los cambios de inquilino:
 *  un contrato «terminado» deja de regir después del mes de su salida (`terminadoEn`) y el que lo reemplaza
 *  (`reemplazaA`) no rige antes del mes de su inicio. Cualquier otro contrato siempre rige. */
export function contratoEnMes(c, mes) {
  if (c.estado === 'terminado' && /^\d{4}-\d{2}/.test(c.terminadoEn || '') && mes > c.terminadoEn.slice(0, 7)) return false;
  if (c.reemplazaA && /^\d{4}-\d{2}/.test(c.inicio || '') && mes < c.inicio.slice(0, 7)) return false;
  return true;
}
export const contratoVencidoEn = (c, mes) => !!(c.fin && c.fin < `${mes}-01`);

// ================= HOJA PARA CONTADORES (PDF) =================
// Página 1: resumen del mes (una fila por factura).
// Después: una ficha por factura, solo con los conceptos que llevan monto.
const fechaDMY = f => (f && /^\d{4}-\d{2}-\d{2}$/.test(f)) ? f.split('-').reverse().join('/') : (f || '');
const mesCap = m => { const t = mesTxt(m); return t === '-' ? '' : t.charAt(0).toUpperCase() + t.slice(1); };
const tipoDe = (c, i) => c.tipo || (i === 0 ? 'renta'
  : /EXTRAORDINARIO/.test(c.concepto) ? 'extraordinario'
  : /MORATORIO/.test(c.concepto) ? 'moratorios'
  : /BASURA/.test(c.concepto) ? 'basura'
  : /AGUA/.test(c.concepto) ? 'agua' : 'otro');

/** Deja cada concepto a centavos exactos para que renglones, resumen y totales siempre cuadren.
 *  Agua: el monto capturado es el TOTAL con IVA → subtotal = total ÷ 1.16.
 *  Lo demás: el monto base es el SUBTOTAL → IVA = subtotal × 16 % (o 0 si el concepto no lleva IVA). */
export function normalizarConceptos(conceptos = []) {
  return conceptos.map((c, i) => {
    const tipo = tipoDe(c, i);
    if (tipo === 'agua' || tipo === 'agua_ajuste') {
      const t = r2(Number(c.total) || 0), sub = r2(t / (1 + IVA));
      return { ...c, subtotal: sub, iva: r2(t - sub), total: t };
    }
    const sub = r2(Number(c.subtotal) || 0);
    const sinIva = Number(c.iva) === 0 && Math.abs((Number(c.total) || 0) - sub) < 0.005 && sub !== 0;
    const iva = sinIva ? 0 : r2(sub * IVA);
    return { ...c, subtotal: sub, iva, total: r2(sub + iva) };
  });
}
/**
 * Datos del corte de un mes: totales y lo que conviene revisar antes de cerrarlo.
 * `facturables` = contratos que se facturan (para detectar los que no tienen factura ese mes).
 */
export function resumenCorte(facturas, facturables = []) {
  const pagada = f => f.estadoPago === 'pagado' || f.estadoPago === 'pago_tarde';
  const total = f => totalesFactura(f).total || 0;
  const facturado = r2(facturas.reduce((s, f) => s + total(f), 0));
  const cobrado = r2(facturas.filter(pagada).reduce((s, f) => s + total(f), 0));
  const quien = f => ({ contratoId: f.contratoId, razonSocial: f.razonSocial || '', locales: (f.locales || []).join(', ') });
  const conFactura = new Set(facturas.map(f => f.contratoId));
  return {
    facturas: facturas.length, facturado, cobrado, porCobrar: r2(facturado - cobrado),
    pendientes: facturas.filter(f => !pagada(f)).map(f => ({ ...quien(f), estadoPago: f.estadoPago || 'pendiente', total: total(f) })),
    conAvisos: facturas.filter(f => (f.avisos || []).length).map(f => ({ ...quien(f), avisos: f.avisos })),
    sinFactura: facturables.filter(c => !conFactura.has(c.id)).map(c => ({ contratoId: c.id, razonSocial: c.razonSocial || '', locales: (c.locales || []).join(', ') }))
  };
}

/** Totales de una factura: siempre la suma de sus conceptos normalizados (mismo número en pantalla, resumen y detalle) */
export function totalesFactura(f) {
  return totales(normalizarConceptos(f.conceptos || []));
}
/**
 * Pone en una factura existente la renta que rige en su mes (`rentaDelMes`) y deja lo demás como está
 * (agua, basura, extraordinarios, notas). Si la factura cobra moratorios, los recalcula sobre la renta nueva.
 * Devuelve { conceptos, subtotal, iva, total } listo para guardar.
 */
export function actualizarRentaEnFactura(factura, contrato) {
  const { renta, rentaIva } = rentaDelMes(contrato, factura.mes);
  const conceptos = (factura.conceptos || []).map(c => ({ ...c }));
  const nueva = { subtotal: r2(renta), iva: r2(rentaIva - renta), total: r2(rentaIva) };
  const i = conceptos.findIndex((c, k) => tipoDe(c, k) === 'renta');
  if (i >= 0) conceptos[i] = { ...conceptos[i], ...nueva };
  else conceptos.unshift({ concepto: ((contrato.facturacion || {}).conceptoRenta) || 'RENTA', ...nueva, tipo: 'renta' });
  const pct = Number(factura.moratoriosPct) || 0;
  const j = conceptos.findIndex((c, k) => tipoDe(c, k) === 'moratorios');
  if (pct > 0 && j >= 0) {
    const sub = r2(renta * pct);
    conceptos[j] = { ...conceptos[j], subtotal: sub, iva: r2(sub * IVA), total: r2(sub * (1 + IVA)) };
  }
  return { conceptos, ...totales(conceptos) };
}

// Fin del periodo de renta vigente = día anterior al próximo incremento
function finPeriodoRenta(contrato = {}) {
  if (!contrato.incremento) return contrato.fin || '';
  const d = new Date(contrato.incremento + 'T12:00:00'); d.setDate(d.getDate() - 1);
  return d.toISOString().slice(0, 10);
}
/**
 * Limpia una lista de correos: quita anotaciones entre paréntesis («x@y.com (obligado solidario)»), espacios,
 * renglones sin @ y repetidos (sin importar mayúsculas). Es la misma limpieza que usa el Directorio.
 */
export function normalizarCorreos(lista = []) {
  const vistos = new Set();
  return lista.map(x => String(x || '').replace(/\(.*?\)/g, '').trim()).filter(x => {
    const k = x.toLowerCase();
    if (!/@/.test(x) || vistos.has(k)) return false;
    vistos.add(k);
    return true;
  });
}
export const correoValido = x => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(x || '').trim());
export const CORREO_COPIA = 'facturas@fabrica.la';
// Destinatarios del CFDI: los del contrato (`facturacion.correos`, los mismos que muestra el Directorio y que se editan en la
// ficha de factura), así un cambio llega a todas las facturas, también a las ya generadas. Si el contrato no tiene, los guardados
// en la factura. facturas@fabrica.la va siempre en copia.
const correosDe = (f, c = {}) => {
  const delContrato = normalizarCorreos((c.facturacion || {}).correos || []);
  const base = delContrato.length ? delContrato : normalizarCorreos(f.correos || []);
  return [CORREO_COPIA, ...base.filter(x => x.toLowerCase() !== CORREO_COPIA)];
};
const localesDe = (f, c = {}) => (f.locales && f.locales.length ? f.locales : c.locales || []).join(', ');

export const ESTILO_HOJA = `
  ${cssDoc('.hc')}
  ${CSS_CABECERA}
  .hc table { font-size: 10.5px; }
  .hc th { white-space: nowrap; }
  .hc table.fija { table-layout: fixed; }
  .hc .mon { display: flex; justify-content: space-between; gap: 4px; font-variant-numeric: tabular-nums; }
  .hc .mon strong { display: contents; }
  .hc .guion { color: #9aa1aa; }
  .hc td { overflow: hidden; text-overflow: ellipsis; }
  .hc td.loc { white-space: nowrap; }
  .hc .tot td { font-size: 11px; }
  .hc .falta { color: #b3261e; font-weight: 700; }
  .hc .peq, .hc td.peq { color: #5f6670; font-size: 9.5px; }
  .hc .ficha { page-break-inside: avoid; break-inside: avoid; border: 1px solid #8a929c; border-radius: 6px; margin: 0 0 14px; overflow: hidden; }
  .hc .ficha-cab { display: grid; grid-template-columns: 2.4fr 1.1fr 1.1fr 0.8fr; border-bottom: 1px solid #dfe3e8; }
  /* En las fichas, las líneas de TOTAL A FACTURAR son más ligeras que en el resumen */
  .hc .ficha .tot td { border-top: 1px solid #8a929c; border-bottom: 0; }
  /* Páginas de fichas: se reparten a lo alto de la hoja carta horizontal */
  .hc .pag-fichas { display: flex; flex-direction: column; justify-content: space-between; }
  .hc .pag-fichas.ultima { justify-content: flex-start; gap: 9mm; }
  .hc .pag-fichas .ficha { margin: 0; }
  .hc .pag-fichas:not(.fin) { break-after: page; page-break-after: always; }
  .hc .ficha-cab div { padding: 6px 9px; border-right: 1px solid #e6e9ee; }
  .hc .ficha-cab div:last-child { border-right: none; }
  .hc .k { display: block; font-size: 8px; color: #5f6670; text-transform: uppercase; letter-spacing: .05em; margin-bottom: 2px; }
  .hc .v { font-size: 12px; font-weight: 700; }
  .hc .ficha-pie { display: grid; grid-template-columns: 1.4fr 1fr; border-top: 1px solid #dfe3e8; font-size: 10px; }
  .hc .ficha-pie div { padding: 6px 9px; }
  .hc .salto { page-break-before: always; break-before: page; }
  .hc .redact { color: #1b2430 !important; letter-spacing: -1px; white-space: nowrap; overflow: hidden; display: inline-block; max-width: 100%; vertical-align: bottom; }
`;

// Logo del encabezado: se precarga al cargar el módulo para que ya esté listo al imprimir
// (la ruta es relativa porque todas las páginas que exportan están un nivel dentro de admin/ o admin/public/)
export const LOGO_URL = '../css/logo-export.png';
if (typeof Image !== 'undefined') { try { new Image().src = LOGO_URL; } catch (e) { /* sin logo no pasa nada */ } }

export function encabezadoHoja(mes) {
  return cabeceraExport(`Facturación ${mesCap(mes)}`, ['La Fábrica de Chocolate', `Generado el ${fechaDMY(hoyISO())}`], LOGO_URL);
}


// Celda tachada (redacted): factura apagada en la lista; no muestra el monto
// Se usan bloques "█" (no el texto real): aunque la impresión quite los fondos, nada se puede leer
const tapar = (txt, max = 60) => `<span class="redact">${'█'.repeat(Math.max(4, Math.min(max, String(txt || '').length || 8)))}</span>`;
const tdTachado = () => `<td class="n">${tapar('00,000.00')}</td>`;
const mtdR = (red, ...a) => red ? tdTachado() : mtd(...a);

// Celda de dinero alineada tipo contable: "$" a la izquierda, cifra a la derecha; 0 → "–" si se pide
function mtd(n, fuerte = false, guionSiCero = false) {
  if (guionSiCero && !Number(n)) return '<td class="n"><span class="guion">–</span></td>';
  const v = Number(n) || 0;
  const cifra = Math.abs(v).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const ini = fuerte ? '<strong>' : '', fin = fuerte ? '</strong>' : '';
  return `<td class="n"><span class="mon">${ini}<span>${v < 0 ? '-$' : '$'}</span><span>${cifra}</span>${fin}</span></td>`;
}

/** Resumen del mes: una fila por factura.
 *  Columnas: Renta · Moratorios · Agua · Basura. "Otros" (extraordinarios u otros conceptos)
 *  solo aparece si alguna factura del resumen los tiene, para que las columnas sigan sumando el subtotal. */
export function resumenHTML(facturas, contratosPorId = {}) {
  const col = (f, tipos) => r2(normalizarConceptos(f.conceptos || []).reduce((s, c, i) => s + (tipos.includes(tipoDe(c, i)) ? c.subtotal : 0), 0));
  const filas = facturas.map((f, i) => {
    const c = contratosPorId[f.contratoId] || {};
    const t = totalesFactura(f);
    return { f, c, t, i: i + 1, renta: col(f, ['renta']), mora: col(f, ['moratorios']), agua: col(f, ['agua', 'agua_ajuste']), basura: col(f, ['basura']), otros: col(f, ['extraordinario', 'otro']) };
  });
  // Las facturas apagadas (_redactada) se muestran tachadas y no entran en los totales
  const s = k => r2(filas.filter(x => !x.f._redactada).reduce((a, x) => a + (k in x.t ? x.t[k] : x[k]), 0));
  const conOtros = filas.some(x => x.otros && !x.f._redactada);
  const nAct = filas.filter(x => !x.f._redactada).length;
  const anchos = conOtros
    ? [3, 8, 20, 11, 7.5, 7, 6.5, 6, 6, 8.5, 7.5, 9]
    : [3, 9, 22, 12, 8, 7.5, 7, 6.5, 8.5, 7.5, 9];
  return `
    <h2>Facturas de LAFABDECHOC S DE RL DE CV · subtotales sin IVA por concepto</h2>
    <table class="fija">
      <colgroup>${anchos.map(w => `<col style="width:${w}%">`).join('')}</colgroup>
      <thead><tr><th>#</th><th>Locales</th><th>Receptor</th><th>RFC</th>
        <th class="n">Renta</th><th class="n">Moratorios</th><th class="n">Agua</th><th class="n">Basura</th>${conOtros ? '<th class="n">Otros</th>' : ''}
        <th class="n">Subtotal</th><th class="n">IVA 16%</th><th class="n">Total</th></tr></thead>
      <tbody>
        ${filas.map(x => `<tr>
          <td>${x.i}</td><td class="loc">${esc(localesDe(x.f, x.c))}</td><td>${esc(x.f.razonSocial)}</td>
          <td>${x.f.rfc || x.c.rfc ? esc(x.f.rfc || x.c.rfc) : '<span class="falta">FALTA</span>'}</td>
          ${mtdR(x.f._redactada, x.renta)}${mtdR(x.f._redactada, x.mora, false, true)}${mtdR(x.f._redactada, x.agua, false, true)}
          ${mtdR(x.f._redactada, x.basura, false, true)}${conOtros ? mtdR(x.f._redactada, x.otros, false, true) : ''}
          ${mtdR(x.f._redactada, x.t.subtotal)}${mtdR(x.f._redactada, x.t.iva)}${mtdR(x.f._redactada, x.t.total, true)}</tr>`).join('')}
        <tr class="tot"><td colspan="4">TOTAL · ${nAct} factura${nAct === 1 ? '' : 's'}${nAct < filas.length ? ` (${filas.length - nAct} tachada${filas.length - nAct === 1 ? '' : 's'})` : ''}</td>
          ${mtd(s('renta'))}${mtd(s('mora'))}${mtd(s('agua'))}${mtd(s('basura'))}${conOtros ? mtd(s('otros')) : ''}
          ${mtd(s('subtotal'))}${mtd(s('iva'))}${mtd(s('total'))}</tr>
      </tbody>
    </table>`;
}

// ================= FACTURAS DE GBD (renta a GBD y préstamo a Proyectos Saraperos; colección facturas_gbd) =================
const pctTxt = f => `${+(f * 100).toFixed(4)}%`;
/**
 * Cálculo de una factura de GBD. Base = subtotal/IVA/retenciones capturados; si lleva moratorios
 * (`moratoriosPct` > 0) se agregan como un renglón más: pct × subtotal, con IVA 16 % y sin retención.
 * Total = subtotal + IVA + moratorios − retenciones.
 */
export function calcGBD(f) {
  const base = r2(Number(f.subtotal) || 0), iva = r2(Number(f.iva) || 0);
  const retIsr = r2(Number(f.retIsr) || 0), retIva = r2(Number(f.retIva) || 0);
  const pct = Number(f.moratoriosPct) || 0;
  const moraSub = r2(base * pct), moraIva = r2(moraSub * IVA);
  return {
    base, iva, retIsr, retIva, pct, moraSub, moraIva, moraTotal: r2(moraSub + moraIva),
    subtotal: r2(base + moraSub), ivaTotal: r2(iva + moraIva), retenciones: r2(retIsr + retIva),
    total: r2(base + iva + moraSub + moraIva - retIsr - retIva)
  };
}
/**
 * Importes de la factura mensual de un contrato de GBD. La renta a GBD (con `porcentaje`) se calcula sola:
 * porcentaje × suma de las rentas del mes (sin IVA) de todos los contratos de locales; IVA 16 % y las retenciones
 * conservan la proporción que tienen en el contrato. El resto (préstamo) se copia tal cual.
 */
export function montosGBD(c, contratos, mes) {
  const fijo = { subtotal: c.subtotal || 0, iva: c.iva || 0, retIsr: c.retIsr || 0, retIva: c.retIva || 0, total: c.total || 0 };
  if (c.tipo !== 'renta' || typeof c.porcentaje !== 'number' || !contratos.length || !(c.subtotal > 0)) return { ...fijo, automatico: false };
  const baseRentas = r2(contratos.filter(x => contratoEnMes(x, mes)).reduce((s, x) => s + rentaDelMes(x, mes).renta, 0));
  const subtotal = r2(baseRentas * c.porcentaje), iva = r2(subtotal * IVA);
  const retIsr = r2(subtotal * (c.retIsr || 0) / c.subtotal), retIva = r2(subtotal * (c.retIva || 0) / c.subtotal);
  return { subtotal, iva, retIsr, retIva, total: r2(subtotal + iva - retIsr - retIva), automatico: true, baseRentas };
}
/** Descripción corta y detalle de una factura de GBD */
export function conceptoGBDTxt(f) {
  if (f.tipo === 'prestamo') return { corto: `Intereses${typeof f.tasaAnual === 'number' ? ` · ${pctTxt(f.tasaAnual)} anual` : ''}`, detalle: `Préstamo de ${dinero(f.capital)}${typeof f.tasaAnual === 'number' ? ` al ${pctTxt(f.tasaAnual)} anual` : ''}` };
  return { corto: `${typeof f.porcentaje === 'number' ? `${pctTxt(f.porcentaje)} de las rentas` : f.concepto}${f.periodo ? ` · ${f.periodo}` : ''}`, detalle: `${typeof f.porcentaje === 'number' ? `${pctTxt(f.porcentaje)} ` : ''}${f.concepto}${f.periodo ? ` (periodo ${f.periodo})` : ''}` };
}

/** Resumen de las facturas de GBD (apagadas tachadas y fuera de los totales). `inicio` = número de la primera. */
function resumenGbdHTML(gbd, inicio) {
  const filas = gbd.map((f, i) => ({ f, c: calcGBD(f), n: inicio + i }));
  const act = filas.filter(x => !x.f._redactada);
  const s = k => r2(act.reduce((a, x) => a + x.c[k], 0));
  const anchos = [3, 18, 27, 11, 10, 10, 10, 11];
  return `
    <h2>Facturas de GABRIEL BEAS DIAZ (GBD) · subtotales sin IVA</h2>
    <table class="fija">
      <colgroup>${anchos.map(w => `<col style="width:${w}%">`).join('')}</colgroup>
      <thead><tr><th>#</th><th>Contrato</th><th>Receptor</th><th class="n">Subtotal</th><th class="n">IVA 16%</th><th class="n">Ret. ISR</th><th class="n">Ret. IVA</th><th class="n">Total</th></tr></thead>
      <tbody>
        ${filas.map(x => `<tr><td>${x.n}</td><td>${esc(x.f.nombre)}</td><td>${esc(x.f.contraparte)}</td>
          ${mtdR(x.f._redactada, x.c.subtotal)}${mtdR(x.f._redactada, x.c.ivaTotal)}${mtdR(x.f._redactada, x.c.retIsr, false, true)}${mtdR(x.f._redactada, x.c.retIva, false, true)}${mtdR(x.f._redactada, x.c.total, true)}</tr>`).join('')}
        <tr class="tot"><td colspan="3">TOTAL · ${act.length} factura${act.length === 1 ? '' : 's'}${act.length < filas.length ? ` (${filas.length - act.length} tachada${filas.length - act.length === 1 ? '' : 's'})` : ''}</td>
          ${mtd(s('subtotal'))}${mtd(s('ivaTotal'))}${mtd(s('retIsr'))}${mtd(s('retIva'))}${mtd(s('total'))}</tr>
      </tbody>
    </table>`;
}

/** Ficha de una factura de GBD: receptor, conceptos con retenciones y destinatarios */
export function hojaGbdHTML(f, numero = '') {
  const red = !!f._redactada, c = calcGBD(f), txt = conceptoGBDTxt(f);
  const neto = r2(c.base + c.iva - c.retIsr - c.retIva);
  return `
    <div class="ficha">
      <div class="ficha-cab">
        <div><span class="k">${numero ? `${numero} · ` : ''}Receptor</span><span class="v">${esc(f.contraparte)}</span></div>
        <div><span class="k">Emisor</span><span class="v">GABRIEL BEAS DIAZ</span></div>
        <div><span class="k">Contrato</span><span class="v">${esc(f.nombre)}</span></div>
        <div><span class="k">Mes</span><span class="v">${mesCap(f.mes)}</span></div>
      </div>
      <table class="fija">
        <colgroup><col style="width:20%"><col style="width:27%"><col style="width:11%"><col style="width:10%"><col style="width:10%"><col style="width:10%"><col style="width:12%"></colgroup>
        <thead><tr><th>Concepto</th><th>Detalle</th><th class="n">Subtotal</th><th class="n">IVA 16%</th><th class="n">Ret. ISR</th><th class="n">Ret. IVA</th><th class="n">Total</th></tr></thead>
        <tbody>
          <tr><td><strong>${esc(f.concepto)}</strong></td><td class="peq">${red ? tapar(txt.detalle) : esc(txt.detalle)}</td>
            ${mtdR(red, c.base)}${mtdR(red, c.iva)}${mtdR(red, c.retIsr, false, true)}${mtdR(red, c.retIva, false, true)}${mtdR(red, neto)}</tr>
          ${c.pct > 0 ? `<tr><td><strong>INTERESES MORATORIOS</strong></td><td class="peq">${red ? tapar('00% sobre el subtotal') : `${pctTxt(c.pct)} sobre el subtotal`}</td>
            ${mtdR(red, c.moraSub)}${mtdR(red, c.moraIva)}${mtdR(red, 0, false, true)}${mtdR(red, 0, false, true)}${mtdR(red, c.moraTotal)}</tr>` : ''}
          <tr class="tot"><td colspan="2">TOTAL A FACTURAR</td>${mtdR(red, c.subtotal)}${mtdR(red, c.ivaTotal)}${mtdR(red, c.retIsr, false, true)}${mtdR(red, c.retIva, false, true)}${mtdR(red, c.total)}</tr>
        </tbody>
      </table>
      <div class="ficha-pie">
        <div><span class="k">Enviar CFDI a</span>${(f.correos || []).map(esc).join(' · ') || '–'}</div>
        <div><span class="k">Notas</span>${f.notas ? (red ? tapar(f.notas) : esc(f.notas).replace(/\n/g, ' · ')) : '–'}</div>
      </div>
    </div>`;
}

/** Ficha de una factura: datos del receptor + conceptos con monto */
export function hojaFacturaHTML(f, contrato = {}, numero = '') {
  const t = totalesFactura(f);
  const red = !!f._redactada; // factura apagada: detalle y montos tachados
  const rfc = f.rfc || contrato.rfc;
  const conceptos = normalizarConceptos(f.conceptos || []).map((c, i) => ({ ...c, _tipo: tipoDe(c, i) })).filter(c => Number(c.total) || Number(c.subtotal));
  const detalle = c => {
    if (c._tipo === 'renta') { const fp = finPeriodoRenta(contrato); return `Mensualidad ${mesCap(f.mes)}${fp ? ` · periodo de renta vigente hasta ${fechaDMY(fp)}` : ''}`; }
    if (c._tipo === 'moratorios') return `${Math.round((f.moratoriosPct || 0) * 100)}% sobre la renta`;
    if (c._tipo === 'agua_ajuste') return `Diferencia contra el costo real del recibo de SIAPA · consumo de ${mesCap(c.periodo)}`;
    if (c.periodo) return `Periodo: ${mesCap(c.periodo)}`;
    return '';
  };
  return `
    <div class="ficha">
      <div class="ficha-cab">
        <div><span class="k">${numero ? `${numero} · ` : ''}Receptor</span><span class="v">${esc(f.razonSocial)}</span></div>
        <div><span class="k">RFC</span><span class="v">${rfc ? esc(rfc) : '<span class="falta">FALTA RFC</span>'}</span></div>
        <div><span class="k">Locales</span><span class="v">${esc(localesDe(f, contrato))}</span></div>
        <div><span class="k">Método de pago</span><span class="v">${esc(f.metodoPago || 'PUE')}</span></div>
      </div>
      <table class="fija">
        <colgroup><col style="width:24%"><col style="width:40%"><col style="width:12%"><col style="width:12%"><col style="width:12%"></colgroup>
        <thead><tr><th>Concepto</th><th>Detalle</th><th class="n">Subtotal</th><th class="n">IVA 16%</th><th class="n">Total</th></tr></thead>
        <tbody>
          ${conceptos.map(c => `<tr><td><strong>${esc(c.concepto)}</strong>${c.descripcion ? `<br>${red ? tapar(c.descripcion) : `<span class="peq">${esc(c.descripcion)}</span>`}` : ''}</td>
            <td class="peq">${red ? tapar(detalle(c)) : detalle(c)}</td>
            ${mtdR(red, c.subtotal)}${mtdR(red, c.iva)}${mtdR(red, c.total)}</tr>`).join('')}
          <tr class="tot"><td colspan="2">TOTAL A FACTURAR</td>${mtdR(red, t.subtotal)}${mtdR(red, t.iva)}${mtdR(red, t.total)}</tr>
        </tbody>
      </table>
      <div class="ficha-pie">
        <div><span class="k">Enviar CFDI a</span>${correosDe(f, contrato).map(esc).join(' · ')}</div>
        <div><span class="k">Notas</span>${f.notas ? (red ? tapar(f.notas) : esc(f.notas).replace(/\n/g, ' · ')) : '–'}</div>
      </div>
    </div>`;
}

/** Documento completo: encabezado + resumen + fichas */
export function documentoContadores(mes, facturas, contratosPorId = {}, { resumen = true, gbd = [] } = {}) {
  const activas = facturas.filter(f => !f._redactada);
  const tot = r2(activas.reduce((s, f) => s + (totalesFactura(f).total || 0), 0));
  const gbdAct = gbd.filter(f => !f._redactada);
  const totGbd = r2(gbdAct.reduce((s, f) => s + calcGBD(f).total, 0));
  // El resumen lleva todos los locales (los apagados tachados); el detalle solo los prendidos.
  // Con resumen, cada ficha conserva el número que tiene en esa lista (las de GBD siguen la numeración de los locales);
  // sin resumen se numeran seguidas. Con una sola factura en todo el documento no se numera.
  const hayNumeros = facturas.length + gbd.length > 1;
  const fichas = facturas.map((f, i) => ({ f, i })).filter(({ f }) => !f._redactada)
    .map(({ f, i }, k) => ({ f, n: hayNumeros ? (resumen ? i + 1 : k + 1) : '' }));
  const fichasGbd = gbd.map((f, i) => ({ f, i })).filter(({ f }) => !f._redactada)
    .map(({ f, i }, k) => ({ f, n: hayNumeros ? (resumen ? facturas.length + i + 1 : fichas.length + k + 1) : '' }));
  const resumenes = [facturas.length > 1 || gbd.length ? resumenHTML(facturas, contratosPorId) : '', gbd.length ? resumenGbdHTML(gbd, facturas.length + 1) : ''].filter(Boolean).join('');
  return `<div class="hc">
    ${encabezadoHoja(mes)}
    ${resumen && resumenes ? resumenes + '<h2 class="salto">Detalle por receptor</h2>' : ''}
    <div class="fichas">${fichas.map(({ f, n }) => hojaFacturaHTML(f, contratosPorId[f.contratoId], n)).join('')}${fichasGbd.map(({ f, n }) => hojaGbdHTML(f, n)).join('')}</div>
  </div>`;
}

/** Acomoda las fichas en páginas (carta horizontal) y las reparte a lo alto para usar casi toda la hoja.
 *  Se mide cada ficha ya dibujada con el ancho imprimible real, y se agrupan las que caben por página. */
function paginarFichas(cont) {
  const cajaFichas = cont.querySelector('.fichas');
  if (!cajaFichas) return;
  const prev = cont.getAttribute('style') || '';
  // Se dibuja fuera de pantalla con el ancho imprimible: carta horizontal 279.4 mm − márgenes 2 × 12 mm
  cont.setAttribute('style', 'display:block !important; position:absolute; left:-10000px; top:0; width:255mm; visibility:hidden;');
  const mm = (() => { const d = document.createElement('div'); d.style.height = '100mm'; cont.appendChild(d); const h = d.getBoundingClientRect().height / 100; d.remove(); return h; })();
  const alto = 188 * mm;                       // 215.9 mm − márgenes 2 × 10 mm − holgura
  const minGap = 6 * mm;
  const fichas = [...cajaFichas.querySelectorAll(':scope > .ficha')];
  // Espacio ya ocupado en la primera página de fichas (título "Detalle por receptor" o encabezado)
  const ref = cont.querySelector('.salto') || cont.querySelector('.hc');
  let usado = cajaFichas.getBoundingClientRect().top - ref.getBoundingClientRect().top;
  const paginas = [[]];
  fichas.forEach(f => {
    const h = f.getBoundingClientRect().height;
    const pag = paginas[paginas.length - 1];
    const necesita = h + (pag.length ? minGap : 0);
    if (pag.length && usado + necesita > alto) { paginas.push([f]); usado = h; }
    else { pag.push(f); usado += necesita; }
  });
  // Altura disponible de cada página (la primera descuenta el título)
  const inicio = cajaFichas.getBoundingClientRect().top - ref.getBoundingClientRect().top;
  const altoDe = f => f.getBoundingClientRect().height;
  const medidas = paginas.map(g => g.reduce((s, f) => s + altoDe(f), 0)); // antes de moverlas
  cajaFichas.innerHTML = '';
  paginas.forEach((grupo, i) => {
    const div = document.createElement('div');
    const ultima = i === paginas.length - 1;
    const disponible = i === 0 ? alto - inicio : alto;
    // Se reparten a lo alto si hay varias y la página queda llena en buena parte; si no, van seguidas
    const repartir = grupo.length > 1 && (!ultima || medidas[i] > disponible * 0.6);
    div.className = 'pag-fichas' + (repartir ? '' : ' ultima') + (ultima ? ' fin' : '');
    if (repartir) div.style.height = `${disponible / mm}mm`;
    grupo.forEach(f => div.appendChild(f));
    cajaFichas.appendChild(div);
  });
  cont.setAttribute('style', prev);
}

/** Abre el diálogo de impresión con las hojas (el usuario elige "Guardar como PDF") */
export function imprimirHojas(html, titulo, { vertical = false } = {}) {
  let cont = document.getElementById('hojas-impresion');
  if (!cont) {
    cont = document.createElement('div');
    cont.id = 'hojas-impresion';
    document.body.appendChild(cont);
  }
  // La hoja se vuelve a declarar en cada impresión (horizontal para facturas, vertical para cartas)
  let st = document.getElementById('estilo-hojas-impresion');
  if (!st) { st = document.createElement('style'); st.id = 'estilo-hojas-impresion'; document.head.appendChild(st); }
  st.textContent = ESTILO_HOJA + `
      #hojas-impresion { display: none; }
      @page { size: letter ${vertical ? 'portrait' : 'landscape'}; margin: ${vertical ? MARGEN_VERTICAL : MARGEN_HORIZONTAL}; }
      @media print {
        body > *:not(#hojas-impresion) { display: none !important; }
        #hojas-impresion { display: block !important; }
        * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
      }`;
  cont.innerHTML = html;
  paginarFichas(cont);
  // Se imprime hasta que carguen las imágenes: si no, el PDF puede salir sin el logo
  const cargadas = Promise.all([...cont.querySelectorAll('img')].map(i => i.decode().catch(() => {})));
  Promise.race([cargadas, new Promise(ok => setTimeout(ok, 3000))]).then(() => {
    const tituloPrevio = document.title;
    document.title = titulo; // nombre sugerido del PDF
    window.print();
    setTimeout(() => { document.title = tituloPrevio; }, 1000);
  });
}

export const ordenLocales =(a, b) => parseInt(a.locales?.[0] || 999) - parseInt(b.locales?.[0] || 999);
