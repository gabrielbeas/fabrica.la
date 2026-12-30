// Vencimientos de los recibos de SIAPA y CFE para los calendarios de Inicio y Calendario (30/12/2026). Solo admin.
// recibosPorVencer(db) → [{ fecha, titulo, importe, det, ruta, porPagar }]; ruta es relativa a basePath().
// porPagar: el último recibo de SIAPA (no está domiciliado, se paga a mano) mientras sus pagos registrados desde la emisión no lo cubran.
import { collection, getDocs } from 'https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js';

export async function recibosPorVencer(db) {
  // Si una colección no se puede leer, el calendario se muestra sin ella
  const leer = c => getDocs(collection(db, c)).then(s => s.docs.map(d => ({ id: d.id, ...d.data() }))).catch(err => { console.warn(`Sin ${c} en el calendario:`, err.code || err); return []; });
  const [siapa, cfe, servicios, pagos] = await Promise.all(['siapa_recibos', 'cfe_recibos', 'cfe_servicios', 'siapa_pagos'].map(leer));
  const lista = [], vistos = new Set();
  // Un mismo periodo de SIAPA puede tener estado de cuenta y recibo en papel: sale una sola vez por fecha, con el estado de cuenta (igual que en SIAPA)
  const dePago = r => r.tipo === 'recibo de pago' ? 1 : 0;
  [...siapa].sort((a, b) => dePago(a) - dePago(b) || String(b.emision || '').localeCompare(String(a.emision || ''))).forEach(r => {
    if (!r.vence || !(r.totalAPagar > 0) || vistos.has(r.vence)) return;
    vistos.add(r.vence);
    lista.push({ fecha: r.vence, titulo: 'Vence recibo de SIAPA', importe: r.totalAPagar, emision: r.emision || '', det: '', ruta: 'agua/siapa.html' });
  });
  // Un recibo nuevo ya trae lo que se debía del anterior: solo el último puede estar por pagar. Tolerancia de $1: SIAPA se paga sin centavos
  const ultimo = lista.reduce((a, r) => !a || r.fecha > a.fecha ? r : a, null);
  if (ultimo) {
    const pagado = pagos.reduce((t, g) => t + (g.fecha >= ultimo.emision ? g.monto || 0 : 0), 0);
    ultimo.porPagar = pagado < ultimo.importe - 1;
    ultimo.det = ultimo.porPagar ? 'No está domiciliado: hay que pagarlo' : 'Pagado';
  }
  cfe.forEach(r => {
    if (!r.fechaLimite || !(r.totalAPagar > 0)) return;
    const s = servicios.find(x => x.id === r.servicioId);
    lista.push({ fecha: r.fechaLimite, titulo: `Vence recibo de CFE${s?.nombre ? `: ${s.nombre}` : ''}`, importe: r.totalAPagar, det: s?.pago === 'manual' ? 'Se paga a mano' : 'Domiciliado (cargo a cuenta)', ruta: 'cfe/' });
  });
  return lista;
}
