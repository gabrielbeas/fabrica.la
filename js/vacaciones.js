// Vacaciones del personal. Se capturan en el Calendario (calendario_eventos, tipo «vacaciones», con personaId)
// y Personal las cuenta. Los usan calendarios/index.html y personal/index.html.
import { esFeriado } from './feriados.js?v=20261104-1';

const DESCANSO_DEFAULT = [0]; // domingo
const norm = s => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

// Persona de un evento de vacaciones, en este orden:
// 1. la ligada (personaId; el admin la elige en el Calendario o en Personal);
// 2. la única persona cuyo nombre de pila aparece en el título o la nota (eventos viejos o capturados por el operario);
// 3. la persona ligada al usuario que capturó el evento (usuarios = perfiles de users con uid y email).
// Devuelve { persona, adivinada } o null.
export function personaDeVacacion(ev, personas, usuarios = []) {
    const ligada = ev.personaId && personas.find(p => p.id === ev.personaId);
    if (ligada) return { persona: ligada, adivinada: false };
    const texto = ` ${norm(`${ev.titulo || ''} ${ev.nota || ''}`).replace(/[^a-z0-9]+/g, ' ')} `;
    const hallados = personas.filter(p => { const pila = norm(p.nombre).split(/\s+/)[0]; return pila && texto.includes(` ${pila} `); });
    if (hallados.length === 1) return { persona: hallados[0], adivinada: true };
    if (hallados.length) return null;
    const autor = ev.creadoPor && usuarios.find(u => u.email && u.email.toLowerCase() === String(ev.creadoPor).toLowerCase());
    const suya = autor && personas.find(p => p.uid === autor.uid);
    return suya ? { persona: suya, adivinada: true } : null;
}

// Días de un evento que cuentan como vacaciones: sin los días de descanso de la persona ni feriados oficiales
export function diasDeVacacion(ev, persona) {
    const descanso = persona?.descanso?.length ? persona.descanso : DESCANSO_DEFAULT;
    const fin = ev.fin && ev.fin >= ev.inicio ? ev.fin : ev.inicio;
    const dias = [];
    for (let d = deISO(ev.inicio); iso(d) <= fin; d.setDate(d.getDate() + 1)) {
        if (!descanso.includes(d.getDay()) && !esFeriado(iso(d))) dias.push(iso(d));
    }
    return dias;
}

export const descansoDe = persona => persona?.descanso?.length ? persona.descanso : DESCANSO_DEFAULT;

function deISO(f) { const [y, m, d] = f.split('-').map(Number); return new Date(y, m - 1, d); }
function iso(d) { return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }

// ---------- Antigüedad y saldo (art. 76 LFT, reforma 2023); lo usan Personal y el reporte del Calendario ----------
// 1 año: 12 días; +2 por año hasta 20 (5 años); de ahí +2 cada 5 años.
export const diasLFT = n => n <= 0 ? 0 : n <= 5 ? 10 + 2 * n : 20 + 2 * Math.ceil((n - 5) / 5);
const aniversario = (ingreso, n) => { const d = deISO(ingreso); d.setFullYear(d.getFullYear() + n); return iso(d); };

export function antiguedad(ingreso, hoy) {
    if (!ingreso) return null;
    let n = 0;
    while (aniversario(ingreso, n + 1) <= hoy) n++;
    const desde = aniversario(ingreso, n);
    const meses = Math.floor((deISO(hoy) - deISO(desde)) / (30.44 * 86400000));
    return { anios: n, meses, texto: n || meses ? `${n ? `${n} año${n > 1 ? 's' : ''}` : ''}${n && meses ? ' y ' : ''}${meses ? `${meses} mes${meses > 1 ? 'es' : ''}` : ''}` : 'Menos de un mes' };
}

// Periodo vigente: del último aniversario al siguiente; los días ganados al cumplir ese año se toman en ese periodo.
// Sin fecha de ingreso se cuenta el año calendario y no se sabe cuántos le corresponden.
// `eventos` = vacaciones con `persona` y `dias` ya calculados. Tomados = hasta hoy; programados = los que siguen.
export function saldoVacaciones(p, eventos, hoy) {
    const a = antiguedad(p.fechaIngreso, hoy), y = +hoy.slice(0, 4);
    const desde = a ? aniversario(p.fechaIngreso, a.anios) : `${y}-01-01`;
    const hasta = a ? aniversario(p.fechaIngreso, a.anios + 1) : `${y + 1}-01-01`;
    let tomados = 0, programados = 0;
    eventos.filter(e => e.persona?.id === p.id).forEach(e => e.dias.forEach(d => { if (d >= desde && d < hasta) { if (d <= hoy) tomados++; else programados++; } }));
    const corresponden = a ? diasLFT(a.anios) : null;
    return { anios: a ? a.anios : null, desde, hasta, corresponden, tomados, programados, quedan: corresponden === null ? null : corresponden - tomados - programados, siguientes: a ? diasLFT(a.anios + 1) : null };
}
