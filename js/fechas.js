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

/** Cambia las fechas AAAA-MM-DD que vengan dentro de un texto guardado (avisos, historiales) a dd/mm/aaaa */
export const fechasEnTexto = t => String(t ?? '').replace(/\b(\d{4})-(\d{2})-(\d{2})\b/g, '$3/$2/$1');
