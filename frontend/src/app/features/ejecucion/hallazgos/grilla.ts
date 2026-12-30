/** La grilla de comprobantes: filas, tildes de «hecho», totales y lo que se dibuja a medida que se baja. */

import { Advertencia, FilaConError } from '../../../core/models';
import { rectEnPagina, ventanaEnPagina } from '../../../core/ui/zoom';
import { claveFila, destildarPorDefecto } from '../seleccion';
import { celdaConSigno, montosConSigno, textoDesglose } from './faltantes';
import { abreviarTipo, claseDe, Columna, cuit, esc, importe, normalizar, NOTA_MOTIVO, notaNoSuma, texto } from './hallazgos-formato';
import type { FilaVista, Grupo, Marcado, Montos } from './tipos';

const PREFIJO_HECHAS = 'cf-hallazgos-hechos:';

/** Las filas tildadas quedan en este navegador, por control (sin control, duran lo que la ventana). */
export function leerHechas(ejecucionId?: string): Set<string> {
  if (!ejecucionId) return new Set();
  try {
    return new Set(JSON.parse(localStorage.getItem(PREFIJO_HECHAS + ejecucionId) ?? '[]') as string[]);
  } catch {
    return new Set();
  }
}

/** De cuántos controles se recuerdan los tildes (los más viejos se borran). */
const MAX_CONTROLES_HECHAS = 30;

const ORDEN_HECHAS = 'cf-hallazgos-hechos-orden';

export function guardarHechas(ejecucionId: string | undefined, hechas: ReadonlySet<string>): void {
  if (!ejecucionId) return;
  try {
    localStorage.setItem(PREFIJO_HECHAS + ejecucionId, JSON.stringify([...hechas]));
    recordarOrdenHechas(ejecucionId);
  } catch {
    // Sin localStorage los tildes duran hasta cerrar la ventana.
  }
}

/** Anota el control como el último usado y borra los tildes de los más viejos. */
function recordarOrdenHechas(ejecucionId: string): void {
  let orden: string[] = [];
  try {
    const crudo = JSON.parse(localStorage.getItem(ORDEN_HECHAS) ?? '[]');
    if (Array.isArray(crudo)) orden = crudo.filter((x): x is string => typeof x === 'string');
  } catch {
    /* orden ilegible: se arma de nuevo */
  }
  // Los guardados antes de llevar el orden cuentan como los más viejos.
  const conocidos = new Set(orden);
  const sueltos: string[] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const clave = localStorage.key(i);
    if (clave?.startsWith(PREFIJO_HECHAS)) {
      const id = clave.slice(PREFIJO_HECHAS.length);
      if (!conocidos.has(id) && id !== ejecucionId) sueltos.push(id);
    }
  }
  orden = [...sueltos, ...orden.filter((id) => id !== ejecucionId), ejecucionId];
  while (orden.length > MAX_CONTROLES_HECHAS) {
    localStorage.removeItem(PREFIJO_HECHAS + orden.shift());
  }
  localStorage.setItem(ORDEN_HECHAS, JSON.stringify(orden));
}

/** Clave estable de un comprobante dentro de un control (para el tilde de «hecho»). */
export function claveDe(e: Advertencia, bloque: string, datos: FilaVista['datos']): string {
  return [e.cliente, e.operacion ?? '', bloque, cuit(datos['CUIT']), texto(datos['Comprobante']), abreviarTipo(texto(datos['Tipo']))].join('|');
}

/** Por qué una liquidación bancaria no se sube (el aviso del bloque y al tildarla). */
export const POR_QUE_LIQUIDACION = 'ya está cargada en Xubio dentro del extracto del banco; si la subís, queda repetida';

export const POR_QUE_SIN_EXTRACTO = 'lo que falta en Xubio es el extracto del banco; si subís la liquidación y después cargás el extracto, queda repetida';

export function esLiquidacion(g: Grupo): boolean {
  return g.filas[0]?.nota?.texto === NOTA_MOTIVO.liquidacion?.texto;
}

/** De un banco que todavía no tiene su extracto cargado en Xubio. */
export function esSinExtracto(g: Grupo): boolean {
  return g.filas[0]?.nota?.texto === NOTA_MOTIVO.liquidacion_sin_extracto?.texto;
}

/** Las partidas de ARCA (`claveFila`) que ya están en el Libro IVA con otro número: no hay que cargarlas. */
export function yaEstanConOtroNumero(errores: readonly Advertencia[], cliente: string, operacion: string): Set<string> {
  return new Set(
    errores
      .filter((e) => e.tipo === 'numero_distinto' && e.cliente === cliente && e.operacion === operacion)
      .flatMap((e) => (e.comprobantes as FilaConError[]).filter((f) => f.origen === 'arca'))
      .map((f) => {
        const d = normalizar(f.fila);
        return claveFila(d['CUIT'], d['Comprobante']);
      }),
  );
}

/**
 * Las liquidaciones bancarias de ARCA van en Xubio dentro del extracto (esté cargado
 * o falte), y las de «Número distinto» ya están en el Libro IVA con otro número:
 * arrancan destildadas para no subirlas dos veces (una sola vez; después manda el tilde).
 */
export function destildarLoQueNoVa(errores: readonly Advertencia[], ejecucionId: string | undefined): void {
  for (const e of errores) {
    if (e.tipo === 'numero_distinto' && e.operacion) {
      destildarPorDefecto(ejecucionId, e.cliente, e.operacion, [...yaEstanConOtroNumero([e], e.cliente, e.operacion)]);
    }
    if (e.tipo !== 'faltante_en_xubio' || !e.operacion) continue;
    const claves = (e.comprobantes as FilaConError[])
      .filter((f) => (f.motivo === 'liquidacion' || f.motivo === 'liquidacion_sin_extracto') && 'fila' in f)
      .map((f) => {
        const d = normalizar(f.fila);
        return claveFila(d['CUIT'], d['Comprobante']);
      });
    if (claves.length) destildarPorDefecto(ejecucionId, e.cliente, e.operacion, claves);
  }
}

/**
 * Grilla de ancho fijo (sin scroll horizontal). Cada grupo es un `<tbody>`: los
 * pares ARCA/Xubio quedan juntos y separados del siguiente por un borde. Las
 * columnas Origen, Op. y Observación solo aparecen si hacen falta.
 */
export function grilla(grupos: Grupo[], marcado?: Marcado): string {
  const filas = grupos.flatMap((g) => g.filas);
  if (!filas.length) return '';
  const conOrigen = new Set(filas.map((f) => f.origen)).size > 1;
  const conOp = new Set(filas.map((f) => f.op).filter(Boolean)).size > 1;
  const conNota = filas.some((f) => f.nota);
  const conCorr = grupos.some((g) => g.correccion);
  const conSubir = !!marcado && grupos.some((g) => g.subir);
  const conAplicar = !!marcado && marcado.conAplicar && grupos.some((g) => g.aplicar);
  const conHecho = !!marcado && !conSubir && !conAplicar && grupos.some((g) => g.clave);
  const conTilde = conHecho || conSubir || conAplicar;
  // «Subir a Xubio»: el IVA antes del total (NC en negativo) y los totales de lo tildado al pie.
  const conMontos = conSubir;
  // «IVA distinto»: el IVA de ARCA y el de Xubio, uno arriba del otro.
  const conIva = conMontos || grupos.some((g) => g.clase === 'iva');
  const bloqueo = marcado && !marcado.canEdit ? ` disabled title="${BLOQUEADO}"` : '';
  const todas = grupos.every((g) => !g.subir || g.subir.incluida);
  const todosAplicar = grupos.some((g) => g.aplicar) && grupos.every((g) => !g.aplicar || g.aplicar.tildado);
  const cols = [
    conTilde && '<col class="c-hecho">',
    conOrigen && '<col class="c-origen">',
    conOp && '<col class="c-op">',
    '<col class="c-fecha">',
    '<col class="c-tipo">',
    '<col class="c-comp">',
    '<col class="c-cuit">',
    '<col>',
    conNota && '<col class="c-nota">',
    conIva && '<col class="c-total">',
    '<col class="c-total">',
    // El importe (con la diferencia) necesita más lugar que letra o tipo.
    conCorr && `<col class="c-corr${grupos.some((g) => g.clase === 'importe' || g.clase === 'iva') ? ' c-corr-ancha' : ''}">`,
  ]
    .filter(Boolean)
    .join('');
  const cab = [
    conHecho && `<th class="h-hecho" title="${marcado!.canEdit ? 'Marcá lo que ya cargaste o resolviste' : 'Marcado por quien tiene Acceso Total'}">✓</th>`,
    conSubir &&
      `<th class="h-hecho"><input type="checkbox" data-incluir-todas aria-label="Subir todas" title="Tildadas: van a Xubio"${todas ? ' checked' : ''}${bloqueo}></th>`,
    conAplicar &&
      `<th class="h-hecho"><input type="checkbox" data-aplicar-todos aria-label="Tildar todos para aplicar" title="Tildados: se corrigen con el dato de ARCA al tocar «Aplicar cambios»"${todosAplicar ? ' checked' : ''}${bloqueo}></th>`,
    conOrigen && '<th>Origen</th>',
    conOp && '<th>Op.</th>',
    '<th>Fecha</th>',
    '<th>Tipo</th>',
    '<th>Comprobante</th>',
    '<th class="h-cuit">CUIT</th>',
    '<th>Razón social</th>',
    conNota && '<th>Observación</th>',
    conIva && '<th class="num">IVA</th>',
    '<th class="num">Total</th>',
    conCorr && '<th class="h-corr">Corrección en Xubio</th>',
  ]
    .filter(Boolean)
    .join('');
  const fila = (f: FilaVista, inicio: string, corr: string) => {
    const marcaEn = f.marcaEn ?? 'Comprobante';
    const marca = (col: Columna | 'IVA') => (f.marca && col === marcaEn ? ` marca ${f.marca}` : '');
    const tipo = texto(f.datos['Tipo']);
    const razon = texto(f.datos['Razón social']);
    const nro = texto(f.datos['Comprobante']);
    const comp = f.comprobante ?? esc(nro);
    const cuitTexto = cuit(f.datos['CUIT']);
    // Comprobante y CUIT se copian con un clic (para buscarlos en Xubio).
    const copiar = (valor: string) => (valor ? ` copiable" data-copiar="${esc(valor)}" title="Copiar ${esc(valor)}` : '');
    return `<tr>
      ${inicio}
      ${conOrigen ? `<td class="origen origen-${f.origen.toLowerCase()}">${f.origen}</td>` : ''}
      ${conOp ? `<td class="op">${esc(f.op ?? '')}</td>` : ''}
      <td>${esc(texto(f.datos['Fecha']))}</td>
      <td class="tipo${marca('Tipo')}" title="${esc(tipo)}">${esc(abreviarTipo(tipo))}</td>
      <td class="comp${marca('Comprobante')}${copiar(nro)}">${comp}</td>
      <td class="cuit${marca('CUIT')}${copiar(cuitTexto)}">${esc(cuitTexto)}</td>
      <td class="razon" title="${esc(razon)}">${esc(razon)}</td>
      ${conNota ? `<td>${f.nota ? `<span class="ve-nota ve-nota-${f.nota.tono}">${esc(f.nota.texto)}</span>` : ''}</td>` : ''}
      ${conMontos ? celdaIva(f) : conIva ? `<td class="num${marca('IVA')}">${esc(importe(f.datos['IVA'])) || '-'}</td>` : ''}
      ${conMontos ? celdaConSigno(montosConSigno(f).total, marca('Total')) : `<td class="num${marca('Total')}">${esc(importe(f.datos['Total']))}</td>`}
      ${corr}
    </tr>`;
  };
  const cuerpo = grupos
    .map((g, n) => {
      const hecha = conHecho && !!g.clave && marcado!.hechas.has(g.clave);
      const fuera = conSubir && !!g.subir && !g.subir.incluida;
      const elegido = conAplicar && !!g.aplicar?.tildado;
      const clases = [conCorr && 've-par', hecha && 've-hecha', fuera && 've-excluida', elegido && 've-elegido'].filter(Boolean).join(' ');
      const op = g.filas[0]?.op;
      const atributos = `${n >= FILAS_DE_ENTRADA ? ' data-lejos' : ''}${clases ? ` class="${clases}"` : ''}${g.clase ? ` data-clase="${g.clase}"` : ''}${op ? ` data-op="${esc(op)}"` : ''}`;
      const tilde = () => {
        if (conAplicar) {
          if (!g.aplicar) return `<td class="hecho" rowspan="${g.filas.length}"></td>`;
          return `<td class="hecho" rowspan="${g.filas.length}"><input type="checkbox" data-aplicar="${esc(g.aplicar.clave)}" aria-label="Corregir con el dato de ARCA" title="Corregir con el dato de ARCA"${g.aplicar.tildado ? ' checked' : ''}${bloqueo}></td>`;
        }
        if (conSubir) {
          if (!g.subir) return `<td class="hecho" rowspan="${g.filas.length}"></td>`;
          const { op, fila, incluida } = g.subir;
          const m = montosConSigno(g.filas[0]);
          const montos = ` data-iva="${m.iva}" data-total="${m.total}"`;
          return `<td class="hecho" rowspan="${g.filas.length}"><input type="checkbox" data-incluir data-op="${esc(op)}" data-fila="${esc(fila)}"${montos}${esLiquidacion(g) ? ' data-liquidacion' : esSinExtracto(g) ? ' data-sin-extracto' : ''} aria-label="Subir a Xubio"${incluida ? ' checked' : ''}${bloqueo}></td>`;
        }
        if (!g.clave) return `<td class="hecho" rowspan="${g.filas.length}"></td>`;
        return `<td class="hecho" rowspan="${g.filas.length}"><input type="checkbox" data-hecho="${esc(g.clave)}" aria-label="Cargado / resuelto"${hecha ? ' checked' : ''}${bloqueo}></td>`;
      };
      const filasHtml = g.filas
        .map((f, i) =>
          fila(
            f,
            conTilde && i === 0 ? tilde() : '',
            conCorr && i === 0 ? `<td class="corr" rowspan="${g.filas.length}">${g.correccion ?? ''}</td>` : '',
          ),
        )
        .join('');
      return `<tbody${atributos}>${filasHtml}</tbody>`;
    })
    .join('');
  let pie = '';
  if (conMontos) {
    // Antes de IVA: tilde, origen, op., fecha, tipo, comprobante, CUIT, razón social y observación.
    const antes = 1 + Number(conOrigen) + Number(conOp) + 5 + Number(conNota);
    const ops = conOp ? [...new Set(filas.map((f) => f.op ?? ''))] : [''];
    pie = `<tfoot>${ops
      .map((op) => {
        const sumas = sumarTildadas(grupos.filter((g) => g.subir?.incluida && (!op || g.subir.op === op)).map((g) => montosConSigno(g.filas[0])));
        const etiqueta = op ? `Total tildadas ${esc(op)}` : 'Total tildadas';
        return `<tr class="ve-totales" data-totales="${esc(op)}">
          <td colspan="${antes}" class="ve-totales-etiqueta">${etiqueta} <span class="ve-totales-nota">(las NC restan)</span></td>
          ${celdaConSigno(sumas.iva, '', ' data-suma="iva"')}
          ${celdaConSigno(sumas.total, '', ' data-suma="total"')}
          ${conCorr ? '<td></td>' : ''}
        </tr>`;
      })
      .join('')}</tfoot>`;
  }
  return `<div class="ve-grilla"><table${conCorr ? ' class="con-corr"' : ''}><colgroup>${cols}</colgroup><thead><tr>${cab}</tr></thead>${cuerpo}${pie}</table></div>`;
}

/** Cuántos comprobantes de cada tabla se dibujan al abrir; el resto, a medida que se baja. */
const FILAS_DE_ENTRADA = 40;

/**
 * Con cientos de comprobantes, dibujarlos todos juntos trababa la ventana y cada clic.
 * Las filas están todas (tildes, totales, filtros y mails las cuentan igual), pero las de
 * más abajo no se dibujan hasta acercarse; un renglón vacío ocupa su lugar para que la
 * barra de desplazamiento mida lo que corresponde. Devuelve cómo dejar de mirar.
 */
export function dibujarAlBajar(popup: HTMLElement): () => void {
  const caja = popup.querySelector<HTMLElement>('.swal2-html-container');
  if (!caja) return () => {};
  const lejos = '[data-lejos]:not([hidden])';
  const huecos = [...popup.querySelectorAll<HTMLTableElement>('.ve-grilla table')]
    .filter((t) => t.querySelector('[data-lejos]'))
    .map((tabla) => {
      const hueco = document.createElement('tbody');
      hueco.className = 've-hueco';
      hueco.innerHTML = '<tr aria-hidden="true"><td colspan="20"></td></tr>';
      tabla.querySelector('[data-lejos]')!.before(hueco);
      return { tabla, hueco, alto: 0 };
    });
  if (!huecos.length) return () => {};

  const medir = (h: (typeof huecos)[number]) => {
    const visibles = [...h.tabla.querySelectorAll<HTMLElement>('tbody:not([data-lejos], [hidden], .ve-hueco)')];
    const n = Math.min(visibles.length, 10);
    if (n) h.alto = visibles.slice(0, n).reduce((s, t) => s + t.offsetHeight, 0) / n || h.alto;
    (h.hueco.firstElementChild as HTMLElement).style.height = `${h.tabla.querySelectorAll(lejos).length * (h.alto || 36)}px`;
  };
  const revisar = () => {
    const fondo = caja.getBoundingClientRect().bottom + 800;
    for (const h of huecos) {
      if (!h.hueco.isConnected || !h.hueco.offsetParent) continue;
      if (!h.alto) medir(h);
      const falta = fondo - h.hueco.getBoundingClientRect().top;
      if (falta <= 0) continue;
      const siguientes = [...h.tabla.querySelectorAll<HTMLElement>(lejos)].slice(0, Math.max(FILAS_DE_ENTRADA, Math.ceil(falta / h.alto)));
      for (const t of siguientes) t.removeAttribute('data-lejos');
      if (h.tabla.querySelector('[data-lejos]')) {
        siguientes.at(-1)?.after(h.hueco);
        medir(h);
      } else h.hueco.remove();
    }
  };
  let pedido = 0;
  const pronto = () => {
    pedido ||= requestAnimationFrame(() => {
      pedido = 0;
      revisar();
    });
  };
  // Un filtro cambia cuántas quedan por dibujar.
  const alTocar = () => {
    for (const h of huecos) h.alto = 0;
    pronto();
  };
  // Ctrl + F busca solo en lo dibujado: antes de buscar, se dibuja todo.
  const alBuscar = (ev: KeyboardEvent) => {
    if (!(ev.ctrlKey || ev.metaKey) || ev.key.toLowerCase() !== 'f') return;
    for (const t of popup.querySelectorAll('[data-lejos]')) t.removeAttribute('data-lejos');
    for (const h of huecos) h.hueco.remove();
  };
  caja.addEventListener('scroll', pronto, { passive: true });
  popup.addEventListener('click', alTocar);
  popup.addEventListener('toggle', pronto, true);
  document.addEventListener('keydown', alBuscar, true);
  pronto();
  return () => {
    cancelAnimationFrame(pedido);
    document.removeEventListener('keydown', alBuscar, true);
  };
}

/** La celda IVA: el importe (con signo), y al pasar el mouse cada alícuota (tooltip propio, sin `title`). */
function celdaIva(f: FilaVista): string {
  return celdaConSigno(montosConSigno(f).iva, ' ve-con-desglose', ` data-desglose="${esc(textoDesglose(f.ivaDetalle))}"`);
}

/**
 * El tooltip de la columna IVA: uno solo, en el body (la grilla recorta lo que se sale),
 * que aparece al instante sobre la celda. Devuelve cómo sacarlo al cerrar la ventana.
 */
export function instalarTooltipIva(popup: HTMLElement): () => void {
  const tip = document.createElement('div');
  tip.className = 've-tip';
  tip.setAttribute('role', 'tooltip');
  tip.hidden = true;
  document.body.appendChild(tip);
  const mostrar = (celda: HTMLElement) => {
    tip.textContent = celda.dataset['desglose'] ?? '';
    tip.hidden = false;
    const r = rectEnPagina(celda);
    const ancho = tip.offsetWidth;
    const alto = tip.offsetHeight;
    const izquierda = Math.max(8, Math.min(r.right - ancho, ventanaEnPagina().ancho - ancho - 8));
    const arriba = r.top - alto - 6 >= 8 ? r.top - alto - 6 : r.bottom + 6;
    tip.style.left = `${izquierda}px`;
    tip.style.top = `${arriba}px`;
  };
  popup.addEventListener('mouseover', (ev) => {
    const celda = (ev.target as HTMLElement).closest<HTMLElement>('[data-desglose]');
    if (celda) mostrar(celda);
  });
  popup.addEventListener('mouseout', (ev) => {
    const celda = (ev.target as HTMLElement).closest<HTMLElement>('[data-desglose]');
    if (celda && !celda.contains(ev.relatedTarget as Node | null)) tip.hidden = true;
  });
  popup.addEventListener('scroll', () => (tip.hidden = true), true);
  return () => tip.remove();
}

function sumarTildadas(montos: readonly Montos[]): Montos {
  const r = (n: number) => Math.round(n * 100) / 100;
  const s = montos.reduce((a, m) => ({ iva: a.iva + m.iva, total: a.total + m.total }), { iva: 0, total: 0 });
  return { iva: r(s.iva), total: r(s.total) };
}

/** Vuelve a sumar el pie de «Subir a Xubio» con lo que está tildado ahora. */
export function actualizarTotales(tabla: HTMLTableElement): void {
  const cajas = [...tabla.querySelectorAll<HTMLInputElement>('input[data-incluir]')].filter((c) => c.checked);
  for (const fila of tabla.querySelectorAll<HTMLElement>('tr[data-totales]')) {
    const op = fila.dataset['totales'] ?? '';
    const sumas = sumarTildadas(
      cajas
        .filter((c) => !op || c.dataset['op'] === op)
        .map((c) => ({ iva: Number(c.dataset['iva']) || 0, total: Number(c.dataset['total']) || 0 })),
    );
    for (const celda of fila.querySelectorAll<HTMLElement>('[data-suma]')) {
      const n = sumas[celda.dataset['suma'] as keyof typeof sumas];
      celda.textContent = texto(n);
      celda.classList.toggle('ve-negativo', n < 0);
    }
  }
}

export function conLetra(comprobante: string, clase: 'error' | 'ok'): string {
  const [letra, ...resto] = comprobante.split('-');
  return `<span class="letra letra-${clase}">${esc(letra)}</span>-${esc(resto.join('-'))}`;
}

/** Las filas tal como vienen (para lo grave y lo que no entra en los tres bloques). */
export function filasDe(e: Advertencia): FilaVista[] {
  const clase = claseDe(e);
  return (e.comprobantes as FilaConError[]).map((f) => ({
    origen: f.origen === 'arca' ? 'ARCA' : 'Xubio',
    datos: normalizar(f.fila),
    marca: clase === 'info' || (f.motivo && NOTA_MOTIVO[f.motivo]) ? undefined : clase === 'aviso' ? 'aviso' : 'error',
    nota: f.motivo ? NOTA_MOTIVO[f.motivo] : e.tipo === 'libro_no_cierra' ? { texto: notaNoSuma(f.fila), tono: 'azul' } : undefined,
  }));
}

// --- Acciones ------------------------------------------------------------------------

export const BLOQUEADO = 'Tu perfil solo permite ver y descargar';
