// Lógica de la copia del calendario de Google, separada de Firebase para poder probarla (copia.test.js)
export const ZONA = 'America/Mexico_City';
export const COLECCION = 'calendario_google';
const DIAS_ATRAS = 60, DIAS_ADELANTE = 400;
const DIA = 86400000;

const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: ZONA, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
// Fecha y hora de Guadalajara de un instante
function local(instante) {
    const p = Object.fromEntries(fmt.formatToParts(instante).map(x => [x.type, x.value]));
    return { fecha: `${p.year}-${p.month}-${p.day}`, hora: `${p.hour}:${p.minute}` };
}
const diaAntes = f => new Date(Date.parse(f + 'T00:00:00Z') - DIA).toISOString().slice(0, 10);

/** Lo que se copia: de 60 días atrás a 400 adelante. `desde` es el primer día completo que se le pide a Google. */
export function ventana(ahora) {
    const min = new Date(ahora.getTime() - DIAS_ATRAS * DIA);
    return { timeMin: min.toISOString(), timeMax: new Date(ahora.getTime() + DIAS_ADELANTE * DIA).toISOString(), desde: local(new Date(min.getTime() + DIA)).fecha };
}

/** Evento de Google → documento del panel. Mismos nombres que calendario_eventos: inicio y fin en AAAA-MM-DD, fin vacío si es de un día. */
export function aDocumento(e) {
    let inicio, fin, hora = '';
    if (e.start?.date) {
        inicio = e.start.date;
        fin = e.end?.date > inicio ? diaAntes(e.end.date) : inicio;     // Google da el día siguiente al último
    } else if (e.start?.dateTime) {
        const i = new Date(e.start.dateTime), f = new Date(e.end?.dateTime || e.start.dateTime);
        ({ fecha: inicio, hora } = local(i));
        fin = f > i ? local(new Date(f.getTime() - 1)).fecha : inicio;  // si termina a medianoche no cuenta el día siguiente
    } else return null;
    return { titulo: (e.summary || '').trim() || '(Sin título)', inicio, fin: fin > inicio ? fin : '', hora, enlace: e.htmlLink || '' };
}

/** Lee todas las páginas de eventos. Lanza un error si falta permiso, para no confundirlo con un calendario vacío. */
export async function leerEventos({ calendarioId, token, timeMin, timeMax, pedir = fetch }) {
    if (!calendarioId) throw new Error('Falta CALENDARIO_GOOGLE_ID');
    const eventos = [];
    let pagina = '';
    do {
        const q = new URLSearchParams({ singleEvents: 'true', maxResults: '2500', timeZone: ZONA, timeMin, timeMax });
        if (pagina) q.set('pageToken', pagina);
        const r = await pedir(`https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarioId)}/events?${q}`, { headers: { Authorization: `Bearer ${token}` } });
        if (!r.ok) throw new Error(`Google Calendar respondió ${r.status}: ${(await r.text()).slice(0, 500)}`);
        const datos = await r.json();
        if (!['reader', 'writer', 'owner'].includes(datos.accessRole)) throw new Error(`El calendario está compartido sin detalles (${datos.accessRole}): hay que dar «Ver todos los detalles del evento»`);
        eventos.push(...(datos.items || []));
        pagina = datos.nextPageToken || '';
    } while (pagina);
    return eventos.filter(e => e.status !== 'cancelled');
}

/** Deja la colección igual que el calendario. Solo escribe lo que cambió; lo que terminó antes de `desde` se conserva. */
export async function sincronizar({ db, eventos, desde, sello }) {
    const col = db.collection(COLECCION);
    const antes = new Map((await col.get()).docs.map(d => [d.id, d.data()]));
    const cambios = [], vistos = new Set();
    let nuevos = 0, cambiados = 0, quitados = 0;
    for (const e of eventos) {
        const doc = aDocumento(e);
        if (!doc) continue;
        vistos.add(e.id);
        const previo = antes.get(e.id);
        if (previo && Object.keys(doc).every(k => previo[k] === doc[k])) continue;
        previo ? cambiados++ : nuevos++;
        cambios.push(l => l.set(col.doc(e.id), { ...doc, copiadoEn: sello() }));
    }
    for (const [id, d] of antes) {
        if (vistos.has(id) || (d.fin || d.inicio) < desde) continue;
        quitados++;
        cambios.push(l => l.delete(col.doc(id)));
    }
    for (let i = 0; i < cambios.length; i += 400) {
        const lote = db.batch();
        cambios.slice(i, i + 400).forEach(c => c(lote));
        await lote.commit();
    }
    return { leidos: vistos.size, nuevos, cambiados, quitados };
}
