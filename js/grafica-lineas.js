// Gráfica de líneas del panel (30/12/2026): sustituye a las barras por mes o por periodo.
// lineasHTML({ id, series, puntos, eje, fmt, alto, cero, titulo }) devuelve el HTML; después de ponerlo
// en la página hay que llamar a activarLineas(id, { series, puntos, fmt }) para el recuadro de detalle.
//   series: [{ nombre, color, corto, punteada }]  (corto = nombre al final de la línea; punteada = deja ver la línea que tapa)
//   puntos: [{ eje, titulo, valores: [número|null], traza, nota, aviso, sobre, attrs }]
//     traza  = valores que dibuja la línea si son distintos de los del recuadro (null = no se dibuja)
//     nota   = renglón extra del recuadro (texto)     aviso = marca el punto en ámbar
//     hueca  = marca el punto con un círculo hueco    sobre = { texto, color } encima del punto más alto
//     attrs  = atributos HTML de la columna (para clics)
// La escala empieza en cero, salvo que los valores estén muy juntos: entonces se acerca y se avisa debajo.
const esc = t => String(t ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const CSS = `
.gl { position: relative; display: flow-root; }
.gl.rotulos .gl-lienzo { margin-top: 24px; }
.gl .gl-ley { display: flex; gap: 4px 16px; flex-wrap: wrap; font-size: 12px; color: var(--tinta-suave); margin: 0 0 10px; }
.gl .gl-ley i { display: inline-block; width: 16px; height: 3px; border-radius: 2px; margin-right: 6px; vertical-align: 3px; }
.gl.nombres .gl-ley { display: none; }
.gl .gl-lienzo { position: relative; margin: 10px 0 26px 66px; }
.gl.nombres .gl-lienzo { margin-right: var(--gl-der, 0px); }
.gl .gl-raya { position: absolute; left: 0; right: 0; border-top: 1px solid var(--linea); }
.gl .gl-raya span { position: absolute; right: calc(100% + 8px); top: -8px; font-size: 12px; line-height: 16px; color: var(--tinta-suave); white-space: nowrap; font-variant-numeric: tabular-nums; }
.gl svg.gl-svg { position: absolute; inset: 0; width: 100%; height: 100%; margin: 0; overflow: visible; pointer-events: none; }
.gl .gl-svg polyline { fill: none; stroke-width: 2.5; stroke-linejoin: round; stroke-linecap: round; vector-effect: non-scaling-stroke; }
.gl .gl-cols { position: absolute; inset: 0; display: flex; }
.gl .gl-col { flex: 1 1 0; min-width: 0; position: relative; }
.gl .gl-col:hover, .gl .gl-col:focus-visible { background: rgba(24, 24, 23, .05); outline: none; }
.gl .gl-col[role=button] { cursor: pointer; }
.gl .gl-p { position: absolute; left: 50%; width: 9px; height: 9px; margin: 0 0 -4.5px -4.5px; border-radius: 50%; box-shadow: 0 0 0 2px #fff; opacity: 0; pointer-events: none; }
.gl .gl-p.ve, .gl .gl-col:hover .gl-p, .gl .gl-col:focus-visible .gl-p { opacity: 1; }
.gl .gl-p.hueca { background: #fff !important; border: 2px solid; }
.gl .gl-col em { position: absolute; top: 100%; left: 50%; transform: translateX(-50%); margin-top: 6px; font-style: normal; font-size: 12px; line-height: 16px; color: var(--tinta-suave); white-space: nowrap; }
.gl .gl-sobre { position: absolute; left: 50%; transform: translateX(-50%); margin-bottom: 9px; font-size: 12px; line-height: 14px; font-weight: 600; white-space: nowrap; pointer-events: none; text-shadow: 0 0 3px #fff, 0 0 3px #fff; }
.gl .gl-fin { position: absolute; transform: translateY(50%); font-size: 12px; line-height: 14px; color: var(--tinta-suave); white-space: nowrap; pointer-events: none; text-shadow: 0 0 3px #fff, 0 0 3px #fff, 0 0 3px #fff; }
.gl .gl-fin.principal { font-weight: 700; color: var(--tinta); }
.gl .gl-nota { margin: 0; font-size: 12px; color: var(--tinta-suave); }
.gl-globo { position: fixed; z-index: 900; pointer-events: none; background: #fff; border: 1px solid var(--linea); box-shadow: 0 6px 20px rgba(24, 24, 23, .14); border-radius: 8px; padding: 8px 12px; font-size: 12px; line-height: 1.6; color: var(--tinta); max-width: min(340px, calc(100vw - 16px)); }
.gl-globo strong { display: block; margin-bottom: 2px; }
.gl-globo div { display: flex; justify-content: space-between; gap: 14px; font-variant-numeric: tabular-nums; }
.gl-globo i { display: inline-block; width: 8px; height: 8px; border-radius: 2px; margin-right: 6px; }
.gl-globo p { margin: 2px 0 0; color: var(--tinta-suave); white-space: pre-line; }
@media (max-width: 700px) {
  .gl.nombres .gl-ley { display: flex; }
  .gl.nombres .gl-lienzo { margin-right: 0; }
  .gl .gl-lienzo { margin-left: 56px; }
  .gl .gl-fin, .gl .gl-sobre.muchas, .gl .gl-col em.alterna { display: none; }
}`;

// Escala con marcas redondas (4 o 5 rayas). Se acerca solo si el menor pasa de la mitad del mayor.
export function escala(valores, cero = false) {
  const v = valores.filter(n => typeof n === 'number' && isFinite(n));
  const mayor = Math.max(...v, 0) || 1, menor = Math.min(...v);
  const cerca = !cero && v.length > 1 && menor > mayor * 0.5 && mayor > menor;
  const piso = cerca ? menor - (mayor - menor) * 0.15 : Math.min(0, menor);
  const bruto = (mayor - piso) / 4, base = 10 ** Math.floor(Math.log10(bruto));
  const paso = [1, 2, 2.5, 5, 10].map(x => x * base).find(x => x >= bruto * 0.999);
  const min = Math.floor(piso / paso) * paso, max = Math.ceil(mayor / paso - 1e-9) * paso;
  const marcas = Array.from({ length: Math.round((max - min) / paso) + 1 }, (_, i) => min + i * paso);
  return { min, max, marcas };
}

export function lineasHTML({ id, series, puntos, eje, alto = 250, cero = false, titulo = '', fmt = eje }) {
  if (!document.getElementById('css-gl')) {
    const s = document.createElement('style');
    s.id = 'css-gl'; s.textContent = CSS; document.head.appendChild(s);
  }
  const n = puntos.length, traza = p => p.traza || p.valores;
  if (!puntos.some(p => traza(p).some(v => v !== null && v !== undefined))) return `<div class="gl" id="${id}"><p class="gl-nota" style="padding:24px 0">Todavía no hay datos para esta gráfica.</p></div>`;
  const { min, max, marcas } = escala(puntos.flatMap(traza), cero);
  const alt = v => (v - min) / (max - min) * 100, x = i => (i + 0.5) / n * 100;
  const hay = v => v !== null && v !== undefined;
  const lineas = [], fines = [], sueltos = new Set();
  series.forEach((s, k) => {
    let tramo = [], ultimo = -1;
    const cerrar = () => {
      if (tramo.length > 1) lineas.push(`<polyline stroke="${s.color}"${s.punteada ? ' stroke-dasharray="7 7"' : ''} points="${tramo.map(i => `${x(i).toFixed(3)},${(100 - alt(traza(puntos[i])[k])).toFixed(3)}`).join(' ')}"/>`);
      else if (tramo.length) sueltos.add(k + '|' + tramo[0]);
      tramo = [];
    };
    puntos.forEach((p, i) => { if (hay(traza(p)[k])) { tramo.push(i); ultimo = i; } else cerrar(); });
    cerrar();
    if (ultimo >= 0) { fines.push({ s, k, i: ultimo, y: alt(traza(puntos[ultimo])[k]) }); sueltos.add(k + '|' + ultimo); }
  });
  // Los nombres al final de las líneas se separan 15 px entre sí si terminan en el mismo punto
  const sep = 15 / alto * 100;
  const nombres = series.length > 1;
  fines.sort((a, b) => a.y - b.y).forEach((f, j) => { const a = fines[j - 1]; if (a && a.i === f.i && f.y - a.y < sep) f.y = a.y + sep; });
  const largo = Math.max(...series.map(s => (s.corto || s.nombre).length));
  // En celular, con muchas etiquetas largas, se muestra una sí y una no (la última siempre)
  const conEje = puntos.map((p, i) => p.eje ? i : -1).filter(i => i >= 0);
  const apretado = conEje.length > 10 || (conEje.length > 7 && Math.max(...conEje.map(i => puntos[i].eje.length)) > 4);
  const alterna = i => apretado && (conEje.length - 1 - conEje.indexOf(i)) % 2 === 1;
  return `<div class="gl${nombres ? ' nombres' : ''}${puntos.some(p => p.sobre) ? ' rotulos' : ''}" id="${id}" style="--gl-der:${Math.round(largo * 6.8 + 14)}px">
    ${nombres ? `<div class="gl-ley">${series.map(s => `<span><i style="background:${s.color}"></i>${esc(s.nombre)}</span>`).join('')}</div>` : ''}
    <div class="gl-lienzo" style="height:${alto}px" role="group" aria-label="${esc(titulo)}">
      ${marcas.map(v => `<div class="gl-raya" style="bottom:${alt(v)}%"><span>${esc(eje(v))}</span></div>`).join('')}
      <svg class="gl-svg" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">${lineas.join('')}</svg>
      <div class="gl-cols">${puntos.map((p, i) => {
        const t = traza(p), alturas = t.filter(hay).map(alt);
        return `<div class="gl-col" data-i="${i}" tabindex="0" ${p.attrs || ''} aria-label="${esc(`${p.titulo}: ${series.map((s, k) => `${s.nombre} ${hay(p.valores[k]) ? fmt(p.valores[k]) : 'sin datos'}`).join(', ')}${p.nota ? '. ' + p.nota : ''}`)}">
          ${series.map((s, k) => !hay(t[k]) ? '' : `<span class="gl-p${p.aviso || p.hueca || sueltos.has(k + '|' + i) ? ' ve' : ''}${p.hueca ? ' hueca' : ''}" style="bottom:${alt(t[k])}%;background:${p.aviso ? '#b87514' : s.color};border-color:${s.color}"></span>`).join('')}
          ${p.sobre && alturas.length ? `<span class="gl-sobre${n > 6 ? ' muchas' : ''}" style="bottom:${Math.max(...alturas)}%;color:${p.sobre.color}">${esc(p.sobre.texto)}</span>` : ''}
          ${p.eje ? `<em${alterna(i) ? ' class="alterna"' : ''}>${esc(p.eje)}</em>` : ''}</div>`;
      }).join('')}</div>
      ${nombres ? fines.map(f => `<span class="gl-fin${f.s.color === '#181817' ? ' principal' : ''}" style="left:calc(${x(f.i)}% + 10px);bottom:${f.y}%">${esc(f.s.corto || f.s.nombre)}</span>`).join('') : ''}
    </div>
    ${min > 0 ? `<p class="gl-nota">La escala empieza en ${esc(eje(min))}, no en cero, para que se note la diferencia.</p>` : ''}</div>`;
}

let globo = null;
export function quitarGlobo() { globo?.remove(); globo = null; }
export function activarLineas(id, { series, puntos, fmt }) {
  document.querySelectorAll(`#${id} .gl-col`).forEach(col => {
    const p = puntos[+col.dataset.i];
    const mostrar = () => {
      quitarGlobo();
      globo = document.createElement('div');
      globo.className = 'gl-globo';
      globo.innerHTML = `<strong>${esc(p.titulo)}</strong>${series.map((s, k) => `<div><span><i style="background:${s.color}"></i>${esc(s.nombre)}</span><span>${p.valores[k] === null || p.valores[k] === undefined ? '–' : esc(fmt(p.valores[k]))}</span></div>`).join('')}${p.nota ? `<p>${esc(p.nota)}</p>` : ''}`;
      document.body.appendChild(globo);
      const r = col.getBoundingClientRect(), w = globo.offsetWidth;
      globo.style.left = `${Math.max(8, Math.min(window.innerWidth - w - 8, r.left + r.width / 2 - w / 2))}px`;
      globo.style.top = `${Math.max(8, r.top - globo.offsetHeight + 24)}px`;
    };
    col.addEventListener('pointerenter', mostrar);
    col.addEventListener('focus', mostrar);
    col.addEventListener('pointerleave', quitarGlobo);
    col.addEventListener('blur', quitarGlobo);
  });
}
