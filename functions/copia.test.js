import test from 'node:test';
import assert from 'node:assert/strict';
import { aDocumento, leerEventos, sincronizar, ventana, COLECCION } from './copia.js';

const dia = (id, a, b, summary = id) => ({ id, summary, start: { date: a }, end: { date: b } });

// Firestore mínimo en memoria; falla si se toca otra colección
function base(inicial = {}) {
    const docs = new Map(Object.entries(inicial));
    let escrituras = 0;
    return {
        docs, get escrituras() { return escrituras; },
        collection(n) { assert.equal(n, COLECCION); return { get: async () => ({ docs: [...docs].map(([id, d]) => ({ id, data: () => d })) }), doc: id => id }; },
        batch() { const ops = []; return { set: (id, d) => ops.push(() => docs.set(id, d)), delete: id => ops.push(() => docs.delete(id)), commit: async () => { assert.ok(ops.length <= 500); escrituras += ops.length; ops.forEach(o => o()); } }; }
    };
}
const copiar = (db, eventos) => sincronizar({ db, eventos, desde: '2026-11-01', sello: () => 'ahora' });

test('fechas: día completo, varios días, con hora, medianoche y sin título', () => {
    assert.deepEqual(aDocumento(dia('a', '2027-01-12', '2027-01-13')), { titulo: 'a', inicio: '2027-01-12', fin: '', hora: '', enlace: '' });
    assert.equal(aDocumento(dia('a', '2026-12-29', '2027-01-05')).fin, '2027-01-04');
    const h = (a, b) => aDocumento({ start: { dateTime: a }, end: { dateTime: b } });
    assert.deepEqual(h('2027-01-13T02:30:00Z', '2027-01-13T03:30:00Z'), { titulo: '(Sin título)', inicio: '2027-01-12', fin: '', hora: '20:30', enlace: '' });
    assert.equal(h('2027-01-12T20:00:00-06:00', '2027-01-13T00:00:00-06:00').fin, '');
    assert.equal(h('2027-01-12T00:00:00-06:00', '2027-01-12T01:00:00-06:00').hora, '00:00');
    assert.equal(aDocumento({}), null);
});

test('ventana: desde es posterior al inicio pedido', () => {
    const v = ventana(new Date('2026-12-31T18:00:00Z'));
    assert.equal(v.desde, '2026-11-02');
    assert.ok(v.timeMin.startsWith('2026-11-01'));
});

test('copia: agrega, no reescribe lo igual, actualiza, quita y conserva lo antiguo', async () => {
    const db = base({ viejo: { titulo: 'viejo', inicio: '2026-05-01', fin: '' } });
    const a = dia('a', '2027-01-12', '2027-01-13'), b = dia('b', '2027-02-01', '2027-02-02');
    assert.deepEqual(await copiar(db, [a, b]), { leidos: 2, nuevos: 2, cambiados: 0, quitados: 0 });
    await copiar(db, [a, b]);
    assert.equal(db.escrituras, 2);
    assert.deepEqual(await copiar(db, [{ ...a, summary: 'otro' }]), { leidos: 1, nuevos: 0, cambiados: 1, quitados: 1 });
    assert.deepEqual([...db.docs.keys()].sort(), ['a', 'viejo']);
    assert.equal(db.docs.get('a').titulo, 'otro');
});

test('copia: más de 500 cambios van en varios lotes', async () => {
    const db = base();
    await copiar(db, Array.from({ length: 900 }, (_, i) => dia('e' + i, '2027-01-12', '2027-01-13')));
    assert.equal(db.docs.size, 900);
});

test('lectura: junta páginas y falla sin permiso o con error', async () => {
    const r = d => ({ ok: true, json: async () => d });
    const urls = [];
    const paginas = [{ accessRole: 'reader', items: [dia('a', '2027-01-12', '2027-01-13')], nextPageToken: 'x' }, { accessRole: 'reader', items: [dia('b', '2027-01-12', '2027-01-13'), { id: 'c', status: 'cancelled' }] }];
    const leer = pedir => leerEventos({ calendarioId: 'x@group', token: 't', timeMin: 'm', timeMax: 'n', pedir });
    assert.deepEqual((await leer(async u => { urls.push(u); return r(paginas.shift()); })).map(e => e.id), ['a', 'b']);
    assert.match(urls[0], /x%40group/); assert.match(urls[1], /pageToken=x/);
    await assert.rejects(leer(async () => r({ accessRole: 'freeBusyReader', items: [] })), /sin detalles/);
    await assert.rejects(leer(async () => ({ ok: false, status: 404, text: async () => 'Not Found' })), /404/);
});
