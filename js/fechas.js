// Formato de las fechas del panel (01/01/2027, decisión de Gabriel): dd/mm/aaaa. Las fechas completas escritas con letra
// («1 de junio de 2024») se conservan donde ya se usan; lo que no se usa es «1 jun 2024» ni «2024-06-01» a la vista.
// En Firestore y en los <input type="date"> la fecha sigue siendo AAAA-MM-DD: esto es solo para mostrarla.
const dd = n => String(n).padStart(2, '0');
const aDate = f => (f && typeof f.toDate === 'function' ? f.toDate() : f);

/** AAAA-MM-DD, Date o Timestamp de Firestore → dd/mm/aaaa. Otro texto se devuelve igual; vacío da `vacio`. */
export const fecha = (f, vacio = '-') => {
  f = aDate(f);
  if (!f) return vacio;
  if (f instanceof Date) return isNaN(f) ? vacio : `${dd(f.getDate())}/${dd(f.getMonth() + 1)}/${f.getFullYear()}`;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(f);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : String(f);
};

/** Date, Timestamp o fecha y hora ISO → dd/mm/aaaa hh:mm (24 horas, hora de la computadora) */
export const fechaHora = t => {
  t = aDate(t);
  if (!t) return '';
  const d = t instanceof Date ? t : new Date(t);
  return isNaN(d) ? '' : `${fecha(d)} ${dd(d.getHours())}:${dd(d.getMinutes())}`;
};

// «22 oct al 24 nov 2026», «1 oct 2024», «1 de dic de 2022»: mes abreviado, no las escritas con letra completa
const ABREV = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const MES = '(ene|feb|mar|abr|may|jun|jul|ago|sept?|oct|nov|dic)\\.?';
const DIA = `\\b(\\d{1,2}) (?:de )?${MES}`;
const RANGO = new RegExp(`${DIA} (al|a|-|–) (\\d{1,2}) (?:de )?${MES},? (?:del? )?(\\d{4})\\b`, 'gi');
const SUELTA = new RegExp(`${DIA},? (?:del? )?(\\d{4})\\b`, 'gi');
const nMes = m => ABREV.indexOf(m.slice(0, 3).toLowerCase()) + 1;

/** Pasa a dd/mm/aaaa las fechas que vengan dentro de un texto guardado (avisos, historiales, notas): AAAA-MM-DD o con el mes abreviado */
export const fechasEnTexto = t => String(t ?? '')
  .replace(/\b(\d{4})-(\d{2})-(\d{2})\b/g, '$3/$2/$1')
  .replace(RANGO, (_, d1, m1, al, d2, m2, a) => `${dd(d1)}/${dd(nMes(m1))}/${nMes(m1) > nMes(m2) ? a - 1 : a} ${al} ${dd(d2)}/${dd(nMes(m2))}/${a}`)
  .replace(SUELTA, (_, d, m, a) => `${dd(d)}/${dd(nMes(m))}/${a}`);
