// Números e importes con letra (los usa el recibo de depósito).
const r2 = n => (n < 0 ? -1 : 1) * Math.round(Number((Math.abs(n) * 100).toPrecision(13))) / 100 + 0;
const UN = ['cero', 'uno', 'dos', 'tres', 'cuatro', 'cinco', 'seis', 'siete', 'ocho', 'nueve', 'diez', 'once', 'doce', 'trece', 'catorce', 'quince',
    'dieciséis', 'diecisiete', 'dieciocho', 'diecinueve', 'veinte', 'veintiuno', 'veintidós', 'veintitrés', 'veinticuatro', 'veinticinco', 'veintiséis', 'veintisiete', 'veintiocho', 'veintinueve'];
const DEC = ['', '', '', 'treinta', 'cuarenta', 'cincuenta', 'sesenta', 'setenta', 'ochenta', 'noventa'];
const CEN = ['', 'ciento', 'doscientos', 'trescientos', 'cuatrocientos', 'quinientos', 'seiscientos', 'setecientos', 'ochocientos', 'novecientos'];
function bajoMil(n) {
    if (n === 100) return 'cien';
    const c = Math.floor(n / 100), r = n % 100, partes = [];
    if (c) partes.push(CEN[c]);
    if (r) {
        if (r < 30) partes.push(UN[r]);
        else { const d = Math.floor(r / 10), u = r % 10; partes.push(u ? `${DEC[d]} y ${UN[u]}` : DEC[d]); }
    }
    return partes.join(' ');
}
/** Entero a letra (hasta 999,999,999). `apocope`: «uno» pasa a «un» cuando va antes de un sustantivo (un peso, veintiún mil). */
export function letras(n, apocope = true) {
    n = Math.floor(Math.abs(Number(n) || 0));
    if (n === 0) return 'cero';
    const mill = Math.floor(n / 1e6), mil = Math.floor((n % 1e6) / 1000), resto = n % 1000, p = [];
    if (mill) p.push(mill === 1 ? 'un millón' : `${bajoMil(mill)} millones`);
    if (mil) p.push(mil === 1 ? 'mil' : `${bajoMil(mil)} mil`);
    if (resto) p.push(bajoMil(resto));
    let s = p.join(' ').replace(/ uno mil/g, ' un mil').replace(/^uno mil/, 'un mil').replace(/veintiuno mil/g, 'veintiún mil').replace(/ y uno mil/g, ' y un mil');
    if (apocope) s = s.replace(/veintiuno$/, 'veintiún').replace(/ y uno$/, ' y un').replace(/^uno$/, 'un').replace(/ uno$/, ' un');
    return s;
}
const fmt = n => (Number(n) || 0).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** $24,675.00 M.N. (veinticuatro mil seiscientos setenta y cinco pesos 00/100 M.N.) */
export function dineroLegal(x) {
    const n = r2(Number(x) || 0), pesos = Math.floor(n), cent = Math.round((n - pesos) * 100);
    return `$${fmt(n)} M.N. (${letras(pesos)} pesos ${String(cent).padStart(2, '0')}/100 M.N.)`;
}
