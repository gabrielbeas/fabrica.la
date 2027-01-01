// Requerimiento de cobro del saldo del depósito en garantía (PDF vía impresión).
// Lo usan la carátula y la sección Depósitos. Los datos bancarios salen de config_cobro/cuenta (solo Firestore).
import { db, getCurrentUser } from './auth.js?v=20261228-1';
import { doc, getDoc, addDoc, updateDoc, collection, serverTimestamp } from 'https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js';
import { imprimirHojas, LOGO_URL } from './facturacion.js?v=20261230-1';
import { CSS_CABECERA, cabeceraExport, nombreArchivo, cssDoc } from './export-cabecera.js?v=20261230-1';
import { fecha as fechaDMA } from './fechas.js?v=20270101-1';
import { cuentaDeposito } from './depositos.js?v=20261112-1';

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const esc = s => String(s ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const dinero = n => typeof n === 'number' ? (n <= -0.005 ? '-$' : '$') + Math.abs(n).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '-';
const fechaTxt = f => { if (!f || !/^\d{4}-\d{2}-\d{2}$/.test(f)) return f || '-'; const [y, m, d] = f.split('-'); return `${+d} de ${MESES[+m - 1]} de ${y}`; };

// Otros conceptos por cobrar que NO son depósito (p. ej. reembolso de honorarios): el contrato trae `porCobrarOtros` [{concepto, importe}].
// Salen en un bloque aparte del requerimiento y suman al total a pagar; el saldo del depósito se calcula sin ellos.
export function otrosPorCobrar(c) {
    return (Array.isArray(c.porCobrarOtros) ? c.porCobrarOtros : []).filter(x => x && x.concepto && Number(x.importe) > 0)
        .map(x => ({ concepto: String(x.concepto), importe: Math.round(Number(x.importe) * 100) / 100 }));
}
const sumaOtros = l => Math.round(l.reduce((t, x) => t + x.importe, 0) * 100) / 100;

// Motivo del saldo que mencionan el PDF y el correo: se elige en la ficha de Depósitos o en la ventana del correo (campo `motivoRequerimiento`).
// Sin elegir, es renovación si el contrato reemplaza a otro o si ya había pagos de depósito antes de su inicio.
export const MOTIVOS_REQUERIMIENTO = { ninguno: 'No mencionar', renovacion: 'Renovación de contrato', incremento: 'Incremento anual de renta', atraso: 'Atraso en el pago' };
export function motivoDe(c, r = cuentaDeposito(c)) {
    if (MOTIVOS_REQUERIMIENTO[c.motivoRequerimiento]) return c.motivoRequerimiento;
    if (c.origen === 'cambio_inquilino') return 'ninguno';   // inquilino nuevo: no hay renovación que mencionar
    return c.reemplazaA || (c.inicio && r.cuentan.some(p => p.fecha && p.fecha < c.inicio)) ? 'renovacion' : 'ninguno';
}
const MOTIVO_PDF = { renovacion: ' Este saldo se genera con motivo de la renovación del contrato.', incremento: ' Este saldo se genera con motivo del incremento anual de la renta.', atraso: ' A la fecha, este saldo se encuentra pendiente de pago y presenta atraso.' };
const MOTIVO_CORREO = { renovacion: 'Con motivo de la renovación del contrato, les', incremento: 'Con motivo del incremento anual de la renta, les', atraso: 'Debido al atraso en el pago, les' };

// Requerimiento de cobro del saldo del depósito: carta vertical con membrete, cuadro de saldos y datos bancarios
const PLAZO_REQUERIMIENTO_DIAS = 7;   // fecha límite sugerida; se puede cambiar al generar
export async function requerimientoDeposito(c, btn = null) {
    const r = cuentaDeposito(c);
    const baseTxt = r.baseClave === 'sin' ? ' sin mantenimiento' : '';   // con mantenimiento integrado no se menciona
    const otros = otrosPorCobrar(c), totalOtros = sumaOtros(otros), totalPagar = Math.round((Math.max(0, r.saldo) + totalOtros) * 100) / 100;
    if (r.saldo <= 0.005 && !otros.length) { alert(`Este contrato no tiene saldo de depósito por cobrar.

Depósito requerido: ${dinero(r.requerido)}
Depósito pagado: ${dinero(r.pagado)}`); return; }
    const hoy0 = new Date(), def = new Date(hoy0.getTime() + PLAZO_REQUERIMIENTO_DIAS * 86400000);
    const isoDe = d => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
    if (!confirm(`Requerimiento de cobro para ${c.razonSocial} (local ${(c.locales || []).join(', ')})

Depósito requerido (${c.mesesDeposito || 1} mes${(c.mesesDeposito || 1) === 1 ? '' : 'es'} de renta vigente${baseTxt}): ${dinero(r.requerido)}
Depósito pagado: ${dinero(r.pagado)}
Saldo a cobrar: ${dinero(r.saldo)}${otros.length ? `
${otros.map(x => `${x.concepto}: ${dinero(x.importe)}`).join('\n')}
Total a pagar: ${dinero(totalPagar)}` : ''}

¿Generar el PDF?`)) return;
    const escrita = prompt('Fecha límite de pago (dd/mm/aaaa)', fechaDMA(isoDe(def)));
    if (escrita === null) return;
    const partes = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(escrita.trim());
    const limTxt = partes ? `${partes[3]}-${partes[2].padStart(2, '0')}-${partes[1].padStart(2, '0')}` : escrita.trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(limTxt) || isNaN(new Date(limTxt + 'T12:00:00')) || isoDe(new Date(limTxt + 'T12:00:00')) !== limTxt || limTxt < isoDe(hoy0)) { alert('Escribe una fecha válida que no sea anterior a hoy, con el formato dd/mm/aaaa.'); return; }
    if (btn) btn.disabled = true;
    try {
        const snap = await getDoc(doc(db, 'config_cobro', 'cuenta'));
        if (!snap.exists() || !snap.data().clabe) { alert('Faltan los datos bancarios para cobrar (colección config_cobro, documento cuenta).'); return; }
        const cta = snap.data();
        const hoy = new Date(), lim = new Date(limTxt + 'T12:00:00');
        const iso = d => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
        const larga = d => `${d.getDate()} de ${MESES[d.getMonth()]} de ${d.getFullYear()}`;
        const locales = (c.locales || []).join(', ');
        const dir = (Array.isArray(c.direccion) ? c.direccion : [c.direccion]).filter(Boolean).map(x => esc(String(x).replace(/\bCP:/, 'CP'))).join(', ');
        const obligados = (c.obligadosSolidarios || []).filter(Boolean).join(', ');
        // Siempre el mismo texto, con o sin un solo pago: «Depósito pagado (N pagos)»
        const pagadoTxt = `Depósito pagado (${r.cuentan.length} pago${r.cuentan.length === 1 ? '' : 's'})`;
        const requeridoTxt = (c.mesesDeposito || 1) === 1 ? `Depósito en garantía requerido (1 mes de renta vigente${baseTxt})` : `Depósito en garantía requerido (${c.mesesDeposito} meses de renta vigente${baseTxt})`;
        const html = `<div class="rq">
            <style>
                ${cssDoc('.rq')}
                ${CSS_CABECERA}
                .rq .lf-cab { margin-bottom: 18px !important; }
                .rq .dest { margin-bottom: 14px; font-size: 11px; }
                .rq p { margin: 0 0 12px; text-align: justify; font-size: 11px; line-height: 1.5; }
                .rq p.nota { font-size: 9.5px; font-style: italic; margin: 0 0 14px; }
                .rq table { margin: 0 0 12px; }
                .rq .banco { border: 1px solid #e2e2df; border-radius: 6px; padding: 8px 12px; margin: 0 0 24px; display: grid; grid-template-columns: 90px 1fr; gap: 2px 8px; }
                .rq .banco b { font-weight: 400; color: #62625e; }
            </style>
            ${cabeceraExport('Requerimiento de pago', [`Guadalajara, Jalisco, a ${larga(hoy)}`, `Referencia: Local ${esc(locales)} · ${otros.length ? 'Saldo del depósito en garantía y otros conceptos' : 'Saldo del depósito en garantía'}`], LOGO_URL)}
            <div class="dest"><strong>${esc(c.razonSocial)}</strong><br>
                ${c.representante ? `Atención: ${esc(c.representante)}, representante<br>` : ''}
                <span class="gris">Local ${esc(locales)}${dir ? ` · ${dir}` : ''}${obligados ? `<br>Con copia al obligado solidario: ${esc(obligados)}` : ''}</span></div>
            <p>LAFABDECHOC S DE RL DE CV, arrendador del local ${esc(locales)} conforme al contrato de arrendamiento ${c.inicio ? `con inicio el ${esc(fechaTxt(c.inicio))}` : 'vigente'}, le requiere el pago del saldo pendiente del depósito en garantía pactado en dicho contrato, equivalente a ${(c.mesesDeposito || 1) === 1 ? 'un mes' : `${c.mesesDeposito} meses`} de renta vigente${baseTxt}.${MOTIVO_PDF[motivoDe(c, r)] || ''}${otros.length ? ' Asimismo, le requiere el pago de los otros conceptos que se detallan a continuación.' : ''}</p>
            <table>
                <thead><tr><th>Concepto</th><th class="n">Importe</th></tr></thead>
                <tbody>
                    <tr><td>${requeridoTxt}</td><td class="n">${dinero(r.requerido)}</td></tr>
                    <tr><td>${pagadoTxt}</td><td class="n">−${dinero(r.pagado)}</td></tr>
                    <tr class="tot"><td>${otros.length ? 'Saldo del depósito por pagar' : 'Saldo por pagar'}</td><td class="n">${dinero(Math.max(0, r.saldo))}</td></tr>
                </tbody>
            </table>
            ${otros.length ? `<table>
                <thead><tr><th>Otros conceptos</th><th class="n">Importe</th></tr></thead>
                <tbody>
                    ${otros.map(x => `<tr><td>${esc(x.concepto)}</td><td class="n">${dinero(x.importe)}</td></tr>`).join('')}
                </tbody>
            </table>
            <table>
                <tbody>
                    <tr class="tot"><td>Total a pagar</td><td class="n">${dinero(totalPagar)}</td></tr>
                </tbody>
            </table>` : ''}
            <p class="nota">${otros.length ? 'El saldo del depósito no se factura por tratarse de un depósito en garantía.' : 'Este depósito no se factura por tratarse de un depósito en garantía.'}</p>

            <p>Le pedimos cubrir ${otros.length ? 'el total' : 'este saldo'} a más tardar el <strong>${larga(lim)}</strong>, mediante transferencia a la cuenta siguiente, y enviar su comprobante a facturas@fabrica.la.</p>
            <div class="banco">
                <b>Beneficiario</b><span>${esc(cta.beneficiario)}</span>
                <b>Banco</b><span>${esc(cta.banco)}</span>
                <b>Cuenta</b><span>${esc(cta.cuenta)}</span>
                <b>CLABE</b><span>${esc(cta.clabe)}</span>
                <b>Referencia</b><span>LOCAL ${esc(locales)} DEPOSITO</span>
            </div>
            <div class="firmas"><div>Administración<br><span class="gris">LAFABDECHOC S DE RL DE CV</span></div><div>Recibí<br><span class="gris">Nombre, firma y fecha</span></div></div>
        </div>`;
        imprimirHojas(html, nombreArchivo(['Requerimiento de pago', `Local ${locales}`, c.nombreComercial || c.razonSocial], iso(hoy)), { vertical: true });
        // Queda anotado en el historial del contrato
        const user = getCurrentUser();
        await addDoc(collection(db, 'contratos', c.id, 'historial'), {
            antes: { requerimientoDeposito: null },
            despues: { requerimientoDeposito: `${iso(hoy).split('-').reverse().join('/')}: ${otros.length ? `total ${dinero(totalPagar)} (depósito ${dinero(Math.max(0, r.saldo))} + otros ${dinero(totalOtros)})` : `saldo ${dinero(r.saldo)}`}, límite ${iso(lim).split('-').reverse().join('/')}` },
            por: user.email, en: serverTimestamp()
        });
    } catch (err) {
        console.error(err);
        alert('No se pudo generar el requerimiento: ' + err.message);
    } finally { if (btn) btn.disabled = false; }
}

// ---------- Requerimiento por correo ----------
// Prepara el mensaje y abre la redacción de Gmail de admin@fabrica.la con las direcciones del Directorio.
// El PDF no se puede adjuntar por enlace: se genera aparte con el botón del requerimiento y se adjunta a mano.
import { correosDeContrato, abrirCorreo, CORREO_REMITENTE, urlGmail } from './correos-contrato.js?v=20261014-6';

export async function emailRequerimientoDeposito(c) {
  const r = cuentaDeposito(c);
  const otros = otrosPorCobrar(c), totalOtros = sumaOtros(otros), totalPagar = Math.round((Math.max(0, r.saldo) + totalOtros) * 100) / 100;
  if (r.saldo <= 0.005 && !otros.length) { alert(`Este contrato no tiene saldo de depósito por cobrar.\n\nDepósito requerido: ${dinero(r.requerido)}\nDepósito pagado: ${dinero(r.pagado)}`); return; }
  // El correo va sin adjunto: los datos bancarios van al final del mensaje (solo viven en Firestore)
  let cta;
  try {
    const snap = await getDoc(doc(db, 'config_cobro', 'cuenta'));
    cta = snap.exists() ? snap.data() : null;
  } catch (err) { console.error(err); }
  if (!cta?.clabe) { alert('No se pudieron leer los datos bancarios para cobrar (colección config_cobro, documento cuenta).'); return; }
  const correos = correosDeContrato(c);
  const locales = (c.locales || []).join(', ');
  const baseTxt = r.baseClave === 'sin' ? ' sin mantenimiento' : '';   // con mantenimiento integrado no se menciona
  const isoDe = d => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  const larga = iso => { const [y, m, d] = iso.split('-'); return `${+d} de ${MESES[+m - 1]} de ${y}`; };
  const def = isoDe(new Date(Date.now() + PLAZO_REQUERIMIENTO_DIAS * 86400000));
  const asunto = `Requerimiento de pago · Saldo del depósito en garantía · Local ${locales}`;
  const detalle = otros.length ? `\n\nAdemás, se requiere el pago de:\n${otros.map(x => `- ${x.concepto}: ${dinero(x.importe)}`).join('\n')}\n\nTotal a pagar: ${dinero(totalPagar)}` : '';
  const cuerpo = lim => `Estimados ${c.razonSocial}:

${MOTIVO_CORREO[motivoDe(c, r)] || 'Les'} hacemos llegar el requerimiento de pago del saldo del depósito en garantía del local ${locales}, por ${dinero(r.saldo)} (${r.meses} mes${r.meses === 1 ? '' : 'es'} de renta vigente${baseTxt}, menos ${dinero(r.pagado)} ya pagados).${detalle}

Les pedimos realizar la transferencia a más tardar el ${larga(lim)}, a la cuenta indicada al final de este correo, y enviar su comprobante a facturas@fabrica.la. Este depósito es una garantía, por lo que no genera factura.

Si detectan alguna diferencia en el saldo o en los pagos considerados, favor de hacérnoslo saber por este mismo medio antes del ${larga(lim)}.

Quedamos atentos a cualquier duda.

Saludos,
Administración
LAFABDECHOC S DE RL DE CV


Datos Bancarios:

${cta.beneficiario}
${cta.banco}
CUENTA: ${cta.cuenta}
CLABE: ${cta.clabe}`;

  const fondo = document.createElement('div');
  fondo.className = 'lf-modal-fondo';
  fondo.innerHTML = `<div class="lf-modal" role="dialog" aria-label="Requerimiento por correo" style="max-width:720px">
    <h3>Requerimiento de cobro por correo</h3>
    <p style="margin:0;font-size:13px;color:var(--tinta-suave)">${esc(c.razonSocial)} · local ${esc(locales)} · saldo ${dinero(r.saldo)}</p>
    <div class="lf-form">
      <div class="lf-campo lf-ancho"><label>Para (direcciones del Directorio)</label>
        ${correos.length ? correos.map(x => `<label style="display:flex;gap:8px;align-items:center;justify-content:flex-start;text-align:left;text-transform:none;letter-spacing:0;font-weight:400;font-size:14px;margin:3px 0;cursor:pointer"><input type="checkbox" class="rq-correo" value="${esc(x.correo)}" checked style="width:16px;height:16px;flex:none;margin:0"> <span>${esc(x.correo)}</span> <span style="color:var(--tinta-suave);font-size:12px">${esc(x.tipo)}</span></label>`).join('') : '<div style="color:var(--peligro);font-size:13px">Este contrato no tiene correos en el Directorio. Agrégalos en Contratos o en Facturación.</div>'}
      </div>
      <div class="lf-campo"><label for="rq-motivo">El requerimiento es por</label><select id="rq-motivo">${Object.entries(MOTIVOS_REQUERIMIENTO).map(([v, t]) => `<option value="${v}" ${motivoDe(c, r) === v ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></div>
      <div class="lf-campo"><label for="rq-fecha">Fecha límite de pago</label><input id="rq-fecha" type="date" value="${def}"></div>
      <div class="lf-campo lf-ancho"><label for="rq-asunto">Asunto</label><input id="rq-asunto" value="${esc(asunto)}"></div>
      <div class="lf-campo lf-ancho"><label for="rq-cuerpo">Mensaje</label><textarea id="rq-cuerpo" rows="13">${esc(cuerpo(def))}</textarea></div>
    </div>
    <p style="margin:0;font-size:12px;color:var(--tinta-suave)">El correo se abre en Gmail, desde ${CORREO_REMITENTE} (esa cuenta debe estar abierta en este navegador). El mensaje ya lleva los datos bancarios. Si quieres adjuntar el PDF, genéralo con «Requerimiento de cobro (PDF)» usando la misma fecha límite.</p>
    <div class="lf-modal-pie"><span id="rq-msg" style="margin-right:auto;font-size:13px;color:var(--peligro)"></span>
      <button class="lf-btn" data-cerrar>Cancelar</button><button class="lf-btn" id="rq-copiar">Copiar mensaje</button><button class="lf-btn lf-btn-primario" id="rq-abrir">Abrir en Gmail (${CORREO_REMITENTE})</button></div>
  </div>`;
  const cerrar = () => { fondo.remove(); document.removeEventListener('keydown', teclas); };
  const teclas = e => { if (e.key === 'Escape') cerrar(); };
  fondo.addEventListener('click', e => { if (e.target === fondo || e.target.hasAttribute('data-cerrar')) cerrar(); });
  document.addEventListener('keydown', teclas);
  document.body.appendChild(fondo);
  const $ = id => document.getElementById(id), msg = $('rq-msg');
  // Si no se ha editado el mensaje a mano, cambiar la fecha lo reescribe
  let editado = false;
  $('rq-cuerpo').addEventListener('input', () => { editado = true; });
  $('rq-fecha').addEventListener('change', () => { if (!editado && $('rq-fecha').value) $('rq-cuerpo').value = cuerpo($('rq-fecha').value); });
  // El motivo se guarda en el contrato al elegirlo, para que el PDF diga lo mismo, y reescribe el mensaje
  $('rq-motivo').addEventListener('change', async () => {
    const sel = $('rq-motivo'), antes = motivoDe(c, r), nuevo = sel.value;
    if (editado && !confirm('Cambiar el motivo vuelve a escribir el mensaje y se pierden los cambios que hiciste a mano. ¿Continuar?')) { sel.value = antes; return; }
    sel.disabled = true;
    try {
      await updateDoc(doc(db, 'contratos', c.id), { motivoRequerimiento: nuevo });
      await addDoc(collection(db, 'contratos', c.id, 'historial'), { antes: { motivoRequerimiento: antes }, despues: { motivoRequerimiento: nuevo }, por: getCurrentUser().email, en: serverTimestamp() });
      c.motivoRequerimiento = nuevo;
      const enFicha = document.getElementById('d_motivo'); if (enFicha) enFicha.value = nuevo;
      editado = false;
      $('rq-cuerpo').value = cuerpo($('rq-fecha').value || def);
      msg.textContent = '';
    } catch (err) { console.error(err); sel.value = antes; msg.style.color = 'var(--peligro)'; msg.textContent = 'No se pudo guardar el motivo: ' + err.message; }
    sel.disabled = false;
  });
  $('rq-copiar').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText($('rq-cuerpo').value); msg.style.color = 'var(--exito)'; msg.textContent = 'Mensaje copiado.'; }
    catch { msg.style.color = 'var(--peligro)'; msg.textContent = 'No se pudo copiar; selecciona el texto a mano.'; }
  });
  $('rq-abrir').addEventListener('click', async () => {
    const para = [...fondo.querySelectorAll('.rq-correo:checked')].map(x => x.value);
    if (!para.length) { msg.style.color = 'var(--peligro)'; msg.textContent = 'Marca al menos una dirección.'; return; }
    const datos = { para, asunto: $('rq-asunto').value, cuerpo: $('rq-cuerpo').value };
    if (urlGmail(datos).length > 7000) { msg.style.color = 'var(--peligro)'; msg.textContent = 'El mensaje es muy largo para abrirlo directo; usa «Copiar mensaje».'; return; }
    abrirCorreo(datos);   // primero, para que el navegador no bloquee la pestaña nueva
    try {
      const user = getCurrentUser();
      await addDoc(collection(db, 'contratos', c.id, 'historial'), {
        antes: { requerimientoDepositoCorreo: null },
        despues: { requerimientoDepositoCorreo: `${isoDe(new Date()).split('-').reverse().join('/')}: preparado desde ${CORREO_REMITENTE} para ${para.join(', ')} · saldo ${dinero(r.saldo)}` },
        por: user.email, en: serverTimestamp()
      });
    } catch (err) { console.warn('No se anotó en el historial', err); }
    cerrar();
  });
}
