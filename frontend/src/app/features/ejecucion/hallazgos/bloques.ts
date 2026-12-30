/** Los bloques de la ventana de hallazgos: «Subir a Xubio», «Error», «A revisar» y el resumen. */

import { cantidadAr } from '../../../core/formato';
import { Advertencia, CeldaVista, FilaConError, FilaFaltanteExcel, IvaAlicuota, ResumenOperacion } from '../../../core/models';
import { estaIncluida } from '../seleccion';
import { ordenDe, pasosDe } from '../tareas';
import { CLASE_ERROR, contarBloques, type ConteoBloques, gruposConCambio, NOMBRE_ERROR, ORDEN_ERROR } from './errores';
import { claveComprobante, claveExcel, datosDeExcel, desgloseDeFila, faltanteDesdeExcel, NOTA_EN_ERROR, notasDe } from './faltantes';
import { BLOQUEADO, claveDe, esLiquidacion, esSinExtracto, filasDe, grilla } from './grilla';
import { abreviarTipo, claseDe, COLUMNA_QUE_SUMA, cuit, esc, esFaltante, importe, normalizar, plural, texto } from './hallazgos-formato';
import { botonesYEtiquetas, botonMail, botonSubir, celdaMail, columnasIva, type TablaMail, totalesMail } from './mail';
import type { FaltantesDelExcel, FilaVista, Grupo, HojasExcel, ImportesFila, Marcado } from './tipos';

// --- Los bloques ---------------------------------------------------------------------

function cantidadTexto(n: number): string {
  return `<span class="ve-cantidad"> (${plural(n, 'comprobante', 'comprobantes')})</span>`;
}

function plegar(n: number): string {
  return `<span class="ve-plegar" data-abierto="Ocultar ▴" data-cerrado="${esc(`Ver detalle${n ? ` (${n})` : ''} ▾`)}" aria-hidden="true"></span>`;
}

/** «Cómo arreglarlo»: los pasos de cada tipo de hallazgo del bloque (con nombre si hay más de uno). */
function comoArreglarlo(items: readonly Advertencia[], libroPropio: boolean): string {
  const porTipo = new Map(items.map((e) => [e.tipo, e] as const));
  const partes = [...porTipo.values()].map((e) => ({ e, pasos: pasosDe(e, libroPropio) })).filter((p) => p.pasos.length);
  if (!partes.length) return '';
  const nombre = (e: Advertencia) => (partes.length > 1 ? `<strong>${esc(CLASE_ERROR[e.tipo] ? NOMBRE_ERROR[CLASE_ERROR[e.tipo]!] : e.titulo)}</strong>` : '');
  // Con varios tipos queda cerrado, para que la tabla no se vaya abajo.
  return `<details class="ve-pasos"${partes.length > 2 ? '' : ' open'}><summary>Cómo arreglarlo</summary>${partes
    .map(({ e, pasos }) => `<div data-pasos="${e.tipo}">${nombre(e)}<ol>${pasos.map((p) => `<li>${esc(p)}</li>`).join('')}</ol></div>`)
    .join('')}</details>`;
}

/** «Compras» si todo el bloque es de una sola operación (si mezcla, va la columna Op.). */
function metaOperacion(items: readonly Advertencia[]): string {
  const ops = new Set(items.map((e) => e.operacion).filter(Boolean));
  return ops.size === 1 ? `<span class="ve-meta">${esc([...ops][0])}</span>` : '';
}

function notaMas(mostrados: number, total: number, hoja?: string | null): string {
  if (total <= mostrados) return '';
  return `<p class="ve-mas">Se muestran ${mostrados} de ${total}${hoja ? ` · el resto en la hoja «${esc(hoja)}» del Excel` : ''}</p>`;
}

/**
 * Todos los bloques se leen igual: arriba qué es, cuántos y qué hacer; después una barra
 * con todo lo que se puede tocar (filtros a la izquierda, acciones a la derecha) y la tabla.
 */
function bloque(b: {
  clase: string;
  atributos: string;
  insignia: string;
  titulo: string;
  n: number;
  metas?: string;
  queHacer?: string;
  /** Filtros del bloque (pills). */
  filtros?: string;
  acciones?: string;
  cuerpo: string;
}): string {
  const barra = b.filtros || b.acciones ? `<div class="ve-acc">${b.filtros ?? ''}${b.acciones ? `<div class="ve-acciones">${b.acciones}</div>` : ''}</div>` : '';
  return `
    <details class="ve-error ${b.clase}" ${b.atributos} open>
      <summary>
        <span class="ve-cab">
          <span class="ve-linea"><span class="ve-insignia">${b.insignia}</span><span class="ve-titulo">${b.titulo}${b.n ? cantidadTexto(b.n) : ''}</span>${b.metas ?? ''}</span>
          ${b.queHacer ? `<span class="ve-que-hacer">${b.queHacer}</span>` : ''}
        </span>
        ${plegar(b.n)}
      </summary>
      <div class="ve-cuerpo">${barra}${b.cuerpo}</div>
    </details>`;
}

/**
 * Lo que no cruzó, de un lado, tal como está en el Excel: una fila por comprobante,
 * con su observación si el control ya la explicó. Sin la hoja (no se pudo leer),
 * todas las del hallazgo con su observación.
 */
function sinCruce(
  items: readonly Advertencia[],
  cliente: string,
  hojas: FaltantesDelExcel,
  lado: 'arca' | 'xubio',
  ejecucionId?: string,
): { ops: ('Ventas' | 'Compras')[]; grupos: Grupo[]; porOp: Map<'Ventas' | 'Compras', { n: number; adv?: Advertencia }>; hoja: string | null } {
  const tipo = lado === 'arca' ? 'faltante_en_xubio' : 'faltante_en_arca';
  const bloque = lado === 'arca' ? 'subir' : 'revisar';
  const advs = items.filter((e) => e.tipo === tipo);
  // Una hoja vacía (esa operación no tiene partidas) no cuenta.
  const opsHoja = [...hojas].filter(([, filas]) => filas.length).map(([k]) => k.slice(cliente.length + 1));
  const ops = (['Ventas', 'Compras'] as const).filter((op) => opsHoja.includes(op) || advs.some((e) => e.operacion === op && e.total));
  const grupos: Grupo[] = [];
  const porOp = new Map<'Ventas' | 'Compras', { n: number; adv?: Advertencia }>();
  let hoja: string | null = null;
  for (const op of ops) {
    const adv = advs.find((e) => e.operacion === op);
    const ref = adv ?? faltanteDesdeExcel(cliente, op, 0);
    const notas = notasDe(items, cliente, op, lado);
    const origen = lado === 'arca' ? 'ARCA' : 'Xubio';
    const fila = (datos: FilaVista['datos'], ivaDetalle?: IvaAlicuota[], importes?: ImportesFila): Grupo => {
      const clave = claveComprobante(datos['CUIT'], datos['Comprobante']);
      const nota = notas.get(clave);
      const filas: FilaVista[] = [{ origen, op, datos, marca: nota || lado === 'arca' ? undefined : 'aviso', nota, ivaDetalle, importes }];
      // ARCA: el checkbox elige si va a Xubio. Libro IVA: el tilde de «revisado».
      return lado === 'arca'
        ? { filas, subir: { op, fila: clave, incluida: estaIncluida(ejecucionId, cliente, op, clave) } }
        : { filas, clave: claveDe(ref, bloque, datos) };
    };
    const filas = hojas.get(claveExcel(cliente, op));
    if (filas) {
      grupos.push(...filas.map((f) => fila(datosDeExcel(f), f.iva_detalle, importesDeExcel(f))));
      porOp.set(op, { n: filas.length, adv });
    } else if (adv) {
      grupos.push(...(adv.comprobantes as FilaConError[]).map((f) => fila(normalizar(f.fila), desgloseDeFila(f.fila))));
      porOp.set(op, { n: adv.total, adv });
      hoja = adv.hoja;
    }
  }
  return { ops, grupos, porOp, hoja };
}

/** «Libro IVA Compras» si es de una sola operación; si mezcla, «Libro IVA». */
function libroDe(ops: readonly string[]): string {
  return ops.length === 1 ? `Libro IVA ${ops[0]}` : 'Libro IVA';
}

/**
 * «Subir a Xubio»: partidas de ARCA no encontradas en el Libro IVA, tal como están en
 * la hoja «Faltantes en Libro IVA» del Excel (lo mismo que sube el botón).
 */
export function bloqueSubir(
  items: readonly Advertencia[],
  cliente: string,
  hojas: FaltantesDelExcel,
  canEdit: boolean,
  registrar: (a: Advertencia) => number,
  conSubida: boolean,
  marcado: Marcado,
): string {
  const { ops, grupos, porOp, hoja } = sinCruce(items, cliente, hojas, 'arca', marcado.ejecucionId);
  if (!ops.length) return '';
  const pasos = (tipo: Advertencia['tipo']) => items.filter((e) => e.tipo === tipo && e.gravedad !== 'info');
  let n = 0;
  // Una fila de acciones por operación (con Ventas y Compras, cada una con su nombre adelante):
  // subir, y avisarle al cliente que ya las cargamos (faltan percepciones, centro de costo y
  // forma de pago) o, si las carga él, cuáles tiene que cargar.
  const filasAcciones: string[] = [];
  for (const [op, { n: k, adv }] of porOp) {
    n += k;
    const a = adv ?? faltanteDesdeExcel(cliente, op, k);
    const tildadas = grupos.filter((g) => g.subir?.op === op && g.subir.incluida).length;
    const botones: string[] = [];
    if (conSubida) botones.push(botonSubir(a, registrar(a), canEdit, false, tildadas));
    if (adv && (adv.comprobantes as FilaConError[]).some((f) => 'fila' in f && !f.motivo)) {
      botones.push(`<span data-op-mail="${op}">${botonMail(adv, canEdit, undefined, false, 'cargadas')}${botonMail(adv, canEdit, undefined, false, 'a_cargar')}</span>`);
    }
    if (botones.length) {
      const nombre = porOp.size > 1 ? `<span class="ve-op-nombre">${esc(op)}</span>` : '';
      filasAcciones.push(`<div class="ve-op-acciones" role="group" aria-label="Acciones de ${esc(op)}">${nombre}${botones.join('')}</div>`);
    }
  }
  const tildadas = grupos.filter((g) => g.subir?.incluida).length;
  const meta = `<span class="ve-meta" data-cuenta>${tildadas} de ${grupos.length} para subir</span>${ops.length === 1 ? `<span class="ve-meta">${ops[0]}</span>` : ''}`;
  // Liquidaciones bancarias: se avisa por qué no van (y por eso vienen destildadas).
  const liquidaciones = grupos.filter(esLiquidacion);
  const bancos = [...new Set(liquidaciones.map((g) => texto(g.filas[0].datos['Razón social']).trim()).filter(Boolean))];
  const todasLiq = liquidaciones.length > 0 && liquidaciones.length === grupos.length;
  const queHacer = todasLiq
    ? `No hay que subir nada: ${liquidaciones.length === 1 ? 'es una liquidación bancaria' : `son ${liquidaciones.length} liquidaciones bancarias`} que ya ${liquidaciones.length === 1 ? 'está cargada' : 'están cargadas'} en Xubio dentro del extracto del banco.`
    : 'Cargá estos comprobantes en Xubio. Destildá los que no van (una factura y su NC del mismo período, gastos no computables…).';
  const avisoLiq = liquidaciones.length
    ? `<div class="ve-aviso-liq" role="note"><strong>⚠ No subas a Xubio ${liquidaciones.length === 1 ? 'la liquidación bancaria' : `las ${liquidaciones.length} liquidaciones bancarias`}${bancos.length ? ` (${esc(bancos.join(', '))})` : ''}.</strong> ${liquidaciones.length === 1 ? 'Ya está cargada' : 'Ya están cargadas'} en Xubio dentro del extracto del banco: el control encontró ese extracto con la misma CUIT. Si ${liquidaciones.length === 1 ? 'la subís, queda repetida' : 'las subís, quedan repetidas'}. Por eso ${liquidaciones.length === 1 ? 'viene destildada' : 'vienen destildadas'}.</div>`
    : '';
  const sinExtracto = grupos.filter(esSinExtracto);
  const bancosSin = [...new Set(sinExtracto.map((g) => texto(g.filas[0].datos['Razón social']).trim()).filter(Boolean))];
  const avisoSin = sinExtracto.length
    ? `<div class="ve-aviso-liq" role="note"><strong>⚠ Falta cargar en Xubio el extracto del banco${bancosSin.length ? ` (${esc(bancosSin.join(', '))})` : ''}.</strong> ${sinExtracto.length === 1 ? 'Hay 1 liquidación bancaria' : `Hay ${sinExtracto.length} liquidaciones bancarias`} en ARCA y en el período no hay ningún extracto con esa CUIT. ${sinExtracto.length === 1 ? 'Viene destildada' : 'Vienen destildadas'}: se computan con el extracto.</div>`
    : '';
  return bloque({
    clase: 've-subir ve-bloque',
    atributos: 'data-bloque="subir"',
    insignia: 'Subir a Xubio',
    titulo: `Partidas de ARCA no encontradas en el ${esc(libroDe(ops))}`,
    n,
    metas: meta,
    queHacer,
    acciones: filasAcciones.join(''),
    cuerpo: `${todasLiq ? '' : comoArreglarlo(pasos('faltante_en_xubio'), marcado.libroPropio)}${avisoLiq}${avisoSin}${grilla(grupos, marcado)}${notaMas(grupos.length, n, hoja)}`,
  });
}

/** Los importes de una partida del Libro IVA leída del Excel (los controles viejos no los traen). */
function importesDeExcel(f: FilaFaltanteExcel): ImportesFila | undefined {
  if (f.neto === undefined && f.exento === undefined && f.otros === undefined) return undefined;
  return { neto: f.neto ?? null, noGravado: f.no_gravado ?? null, exento: f.exento ?? null, iva: f.iva ?? null, otros: f.otros ?? null };
}

/** Las columnas de importes del mail de «A revisar»: no gravado, exento y otros tributos solo si alguno tiene. */
const COLUMNAS_IMPORTES: readonly { titulo: string; valor: (i: ImportesFila) => number | null; siempre?: boolean }[] = [
  { titulo: 'Neto gravado', valor: (i) => i.neto, siempre: true },
  { titulo: 'Neto no gravado', valor: (i) => i.noGravado },
  { titulo: 'Exento', valor: (i) => i.exento },
  { titulo: 'IVA', valor: (i) => i.iva, siempre: true },
  { titulo: 'Otros tributos', valor: (i) => i.otros },
];

/**
 * Los cuadros del mail de «A revisar»: el de lo que hay que consultar al cliente, con el
 * neto, el IVA (una columna por alícuota) y los demás importes si el Excel del control los trae; y aparte, solo para
 * avisar, las que tienen un motivo normal (tiques, extractos, del exterior…), con ese motivo.
 * No van las que ya están en «Error» (letra, tipo, importe… distinto), que se corrigen ahí.
 * `conOp`: con Ventas y Compras juntas, una primera columna dice de cuál es cada una.
 * Las notas de crédito ya vienen restando del Libro IVA; al pie, el total de cada operación.
 */
function tablaRevisar(grupos: Grupo[], conOp = false): TablaMail {
  const filas = grupos.map((g) => g.filas[0]);
  const explicadas = filas.filter((f) => f.nota && !Object.values(NOTA_EN_ERROR).includes(f.nota.texto));
  const consultar = cuadroRevisar(filas.filter((f) => !f.nota), conOp);
  return explicadas.length ? { ...consultar, informativo: cuadroRevisar(explicadas, conOp) } : consultar;
}

/** Un cuadro del mail de «A revisar». Si las filas tienen observación, la última columna dice el motivo. */
function cuadroRevisar(filas: readonly FilaVista[], conOp: boolean): TablaMail {
  const conMotivo = filas.some((f) => f.nota);
  const conImportes = filas.some((f) => f.importes);
  const importes = conImportes ? COLUMNAS_IMPORTES.filter((c) => c.siempre || filas.some((f) => f.importes && c.valor(f.importes))) : [];
  const iva = columnasIva(filas.map((f) => ({ detalle: f.ivaDetalle ?? [], total: f.importes?.iva })));
  const columnas = [
    ...(conOp ? ['Operación'] : []), 'Fecha', 'Tipo', 'Comprobante', 'CUIT', 'Razón social',
    ...importes.flatMap((c) => (c.titulo === 'IVA' ? iva.columnas : [c.titulo])), 'Total', ...(conMotivo ? ['Motivo'] : []),
  ];
  const datos = filas.map((f, i) => [
    ...(conOp ? [f.op ?? ''] : []),
    texto(f.datos['Fecha']),
    abreviarTipo(texto(f.datos['Tipo'])),
    texto(f.datos['Comprobante']),
    cuit(f.datos['CUIT']),
    texto(f.datos['Razón social']),
    ...importes.flatMap((c) => (c.titulo === 'IVA' ? iva.celdas[i] : [celdaMail(c.titulo, f.importes ? c.valor(f.importes) : null)])),
    importe(f.datos['Total']),
    ...(conMotivo ? [f.nota?.texto ?? ''] : []),
  ]);
  return { columnas, datos, totales: totalesMail(columnas, datos, filas.map((f) => (conOp ? (f.op ?? '').toUpperCase() : ''))) };
}

/** «A revisar»: partidas del Libro IVA no encontradas en ARCA, tal como están en el Excel. */
export function bloqueRevisar(items: readonly Advertencia[], cliente: string, hojas: FaltantesDelExcel, marcado: Marcado): string {
  const { ops, grupos, porOp, hoja } = sinCruce(items, cliente, hojas, 'xubio');
  const n = [...porOp.values()].reduce((s, o) => s + o.n, 0);
  if (!n) return '';
  const explicadas = grupos.filter((g) => g.filas[0].nota).length;
  const meta = ops.length === 1 ? `<span class="ve-meta">${ops[0]}</span>` : '';
  // Un mail por operación con lo que hay que consultar (sin las filas ya explicadas: ver `tablaRevisar`).
  // Con Ventas y Compras, las pills eligen: «Todos» (lo predeterminado), con un solo
  // mail de las dos, o una operación, con sus filas y su mail.
  const separar = porOp.size > 1;
  const todas = tablaRevisar(grupos, true);
  const mailTodos =
    separar && todas.datos.length
      ? `<span class="ve-mail-op" data-op-mail="">${botonMail(
          { ...(porOp.values().next().value!.adv ?? faltanteDesdeExcel(cliente, ops[0], n)), tipo: 'faltante_en_arca', cliente, operacion: null } as Advertencia,
          marcado.canEdit,
          todas,
        )}</span>`
      : '';
  const mails = mailTodos + [...porOp]
    .map(([op, { n: k, adv }]) => {
      const tabla = tablaRevisar(grupos.filter((g) => g.filas[0].op === op));
      if (!tabla.datos.length) return '';
      const a: Advertencia = { ...(adv ?? faltanteDesdeExcel(cliente, op, k)), tipo: 'faltante_en_arca', cliente, operacion: op };
      const boton = botonMail(a, marcado.canEdit, tabla, separar);
      return separar ? `<span class="ve-mail-op" data-op-mail="${op}" hidden>${boton}</span>` : boton;
    })
    .join('');
  const pills = separar
    ? `<div class="ve-pills" data-pills-op role="group" aria-label="Elegir operación">
        <button type="button" class="ve-pill" data-op-pill="" aria-pressed="true">Todos (${n})</button>
        ${[...porOp].map(([op, { n: k }]) => `<button type="button" class="ve-pill" data-op-pill="${op}" aria-pressed="false">${op} (${k})</button>`).join('')}
      </div>`
    : '';
  const queHacer =
    n > explicadas
      ? 'Consultalas con el cliente: pueden ser facturas manuales (CAI), tiques o errores de tipeo.'
      : 'Ya están explicadas: mirá la observación de cada una.';
  return bloque({
    clase: 've-aviso ve-bloque',
    atributos: 'data-bloque="revisar"',
    insignia: 'A revisar',
    titulo: `Partidas del ${esc(libroDe(ops))} no encontradas en ARCA`,
    n,
    metas: meta,
    queHacer,
    filtros: pills,
    acciones: mails,
    cuerpo: `${n > explicadas ? comoArreglarlo(items.filter((e) => e.tipo === 'faltante_en_arca' && e.gravedad !== 'info'), marcado.libroPropio) : ''}${grilla(grupos, marcado)}${notaMas(grupos.length, n, hoja)}`,
  });
}

/** 2. «Error»: letra, tipo, importe, CUIT y repetidos en una sola tabla de pares. */
export function bloqueError(items: readonly Advertencia[], marcado: Marcado): string {
  const errores = items.filter((e) => CLASE_ERROR[e.tipo]);
  if (!errores.length) return '';
  const grupos = errores
    .flatMap((e) => gruposConCambio(e, marcado.ejecucionId))
    .sort((a, b) => ORDEN_ERROR.indexOf(a.clase!) - ORDEN_ERROR.indexOf(b.clase!));
  const n = contarBloques(errores).error;
  const porClase = ORDEN_ERROR.map((c) => [c, contarBloques(errores.filter((e) => CLASE_ERROR[e.tipo] === c)).error] as const).filter(([, k]) => k > 0);
  const pills =
    porClase.length > 1
      ? `<div class="ve-pills" role="group" aria-label="Filtrar errores">
          <button type="button" class="ve-pill" data-pill="" aria-pressed="true">Todos (${n})</button>
          ${porClase.map(([c, k]) => `<button type="button" class="ve-pill" data-pill="${c}" aria-pressed="false">${NOMBRE_ERROR[c]} (${k})</button>`).join('')}
        </div>`
      : '';
  const conAplicar = marcado.conAplicar && grupos.some((g) => g.aplicar);
  return bloque({
    clase: 've-mal ve-bloque',
    atributos: 'data-bloque="error"',
    insignia: 'Error',
    titulo: 'Comprobantes con diferencias en Xubio',
    n,
    metas: metaOperacion(errores),
    queHacer: conAplicar
      ? 'Tildá los que querés corregir con el dato de ARCA y tocá «Aplicar cambios»: se corrige el Libro IVA, se vuelve a cruzar y queda un Excel nuevo.'
      : 'Corregilos en Xubio con el dato de ARCA.',
    filtros: pills,
    acciones: conAplicar
      ? `<span class="ve-aplicar-estado" data-aplicar-cuenta aria-live="polite"></span><button type="button" class="ve-boton ve-boton-chico" data-aplicar-btn${marcado.canEdit ? '' : ` disabled title="${BLOQUEADO}"`}>Aplicar cambios</button>`
      : '',
    cuerpo: `${comoArreglarlo(errores, marcado.libroPropio)}${grilla(grupos, marcado)}${notaMas(grupos.length, n, 'Libro Iva')}`,
  });
}

/** Lo que no es un comprobante (ARCA vacío, un paso que falló…): una tarjeta suelta, arriba. */
/** Las columnas que forman el Imp. Total: neto e IVA de cada alícuota («Neto
 * gravado 21%», «IVA 21%»…) o los totales, más no gravado, exento y otros tributos. */

/**
 * «Las columnas no suman el total»: cada factura de ARCA con el neto y el IVA
 * de cada alícuota que usa, el no gravado, el exento y los otros tributos, el Imp.
 * Total, la diferencia (lo que ARCA no discrimina) y cómo quedó en Xubio.
 */
function grillaSuma(e: Advertencia): string {
  const filas = (e.comprobantes as FilaConError[]).filter((f) => 'fila' in f);
  if (!filas.length) return '';
  const partes = filas[0].fila.map((c) => c.columna).filter((c) => COLUMNA_QUE_SUMA.test(c.trim()));
  const cab = ['Fecha', 'Comprobante', 'Razón social', ...partes, 'Imp. Total', 'Diferencia', 'En Xubio']
    .map((c, i) => `<th${i >= 3 ? ' class="num"' : ''}>${esc(c)}</th>`)
    .join('');
  const cuerpo = filas
    .map((f) => {
      const d = normalizar(f.fila);
      const v: Record<string, CeldaVista['valor']> = {};
      for (const c of f.fila) v[c.columna] = c.valor;
      const enXubio = v['Total Xubio'];
      const bienEnXubio = typeof enXubio === 'number' && typeof d.Total === 'number' && Math.abs(Math.abs(enXubio) - Math.abs(d.Total)) <= 1;
      const xubio = enXubio === null || enXubio === undefined ? '<td class="num">No está</td>' : `<td class="num${bienEnXubio ? ' marca ok' : ' marca error'}">${esc(importe(enXubio))}</td>`;
      // Como en el Excel: la alícuota que no usa el comprobante, con «-».
      const columnas = partes.map((p) => `<td class="num">${v[p] ? esc(importe(v[p])) : '-'}</td>`).join('');
      return `<tr><td>${esc(texto(d.Fecha))}</td><td class="comp">${esc(texto(d.Comprobante))}</td><td title="${esc(texto(d.Tipo))} · CUIT ${esc(cuit(d.CUIT))}">${esc(texto(d['Razón social']))}</td>${columnas}<td class="num">${esc(importe(d.Total))}</td><td class="num marca aviso">${esc(importe(v['Diferencia']))}</td>${xubio}</tr>`;
    })
    .join('');
  return `<div class="ve-grilla"><table class="ve-suma"><thead><tr>${cab}</tr></thead><tbody>${cuerpo}</tbody></table></div>`;
}

/** El filtro de estado de una tarjeta suelta: la misma insignia que muestra. */
export function verDeSuelta(e: Advertencia): 'error' | 'revisar' {
  return e.tipo === 'total_no_cierra' && e.gravedad !== 'info' ? 'revisar' : 'error';
}

export function tarjeta(e: Advertencia, canEdit: boolean, libroPropio: boolean): string {
  const clase = e.tipo === 'total_no_cierra' && e.gravedad !== 'info' ? 'aviso' : claseDe(e);
  const n = e.total;
  const { botones, etiquetas } = botonesYEtiquetas(e, canEdit);
  const orden = ordenDe(e, libroPropio);
  return bloque({
    clase: `ve-${clase}`,
    atributos: `data-suelta="${verDeSuelta(e)}"${e.operacion ? ` data-op="${esc(e.operacion)}"` : ''}`,
    insignia: clase === 'grave' ? 'Grave' : clase === 'aviso' ? 'A revisar' : 'Error',
    titulo: esc(e.titulo),
    n,
    metas: `${e.operacion && !e.titulo.includes(e.operacion) ? `<span class="ve-meta">${esc(e.operacion)}</span>` : ''}${etiquetas}`,
    queHacer: orden ? esc(orden.orden) : '',
    acciones: botones,
    cuerpo: `${e.detalle ? `<p class="ve-detalle">${esc(e.detalle)}</p>` : ''}${comoArreglarlo([e], libroPropio)}${e.tipo === 'total_no_cierra' ? grillaSuma(e) : grilla([{ filas: filasDe(e) }])}`,
  });
}

export function esSuelta(e: Advertencia): boolean {
  return !CLASE_ERROR[e.tipo] && !esFaltante(e) && e.gravedad !== 'info';
}

/** Cuántos errores hay por gravedad. */
export function contarErrores(errores: readonly Advertencia[]): Record<Advertencia['gravedad'], number> {
  const n = { grave: 0, corregir: 0, info: 0 };
  for (const e of errores) n[e.gravedad] = (n[e.gravedad] ?? 0) + 1;
  return n;
}

/**
 * Lo que hay que gestionar en una operación: Error + Subir a Xubio + A revisar, en
 * comprobantes, sin las que el control ya explicó (tiques, extractos, exterior, o ya en «Error»).
 */
export function pendientesDe(errores: readonly Advertencia[], cliente: string, operacion: string, hojas?: HojasExcel): number {
  const n = conteoDe(errores, cliente, operacion, hojas);
  return n.error + n.soloArca + n.soloXubio - n.explicadas;
}

/** Los bloques de un cliente y una operación. */
function conteoDe(errores: readonly Advertencia[], cliente: string, operacion: string, hojas?: HojasExcel): ConteoBloques {
  const clave = claveExcel(cliente, operacion);
  const solo = (h: FaltantesDelExcel | undefined) => (h?.get(clave) ? new Map([[clave, h.get(clave)!]]) : undefined);
  return contarBloques(
    errores.filter((e) => e.cliente === cliente && e.operacion === operacion),
    solo(hojas?.sinLibro),
    solo(hojas?.sinArca),
  );
}

const OPERACIONES: readonly ResumenOperacion['operacion'][] = ['Ventas', 'Compras'];

/** Los números de los filtros de estado (Todos | Error | Subir a Xubio | A revisar). */
export type ConteoFiltros = Record<'todos' | 'error' | 'subir' | 'revisar', number>;

/**
 * Los números de los filtros de un cliente (o de todos, con `null`). Las sueltas (un
 * paso que falló, ARCA vacío…) cuentan donde se ven: los errores graves en «Error»,
 * «Las columnas no suman» en «A revisar». Así «Todos» es la suma de los otros tres.
 */
export function conteoCliente(errores: readonly Advertencia[], hojas: HojasExcel | undefined, cliente: string | null): ConteoFiltros {
  const delCliente = (c: string) => !cliente || c === cliente;
  const hoja = (h: FaltantesDelExcel | undefined) => h && new Map([...h].filter(([clave]) => delCliente(clave.slice(0, clave.lastIndexOf('|')))));
  const propios = errores.filter((e) => delCliente(e.cliente));
  const n = contarBloques(propios, hoja(hojas?.sinLibro), hoja(hojas?.sinArca));
  const sueltas = propios.filter(esSuelta);
  const error = n.error + sueltas.filter((e) => verDeSuelta(e) === 'error').length;
  const revisar = n.soloXubio + sueltas.filter((e) => verDeSuelta(e) === 'revisar').length;
  return { todos: error + n.soloArca + revisar, error, subir: n.soloArca, revisar };
}

/** «ARCA 52 · Libro IVA Ventas 51 · diferencia 1»: para ver enseguida si no trajeron lo mismo. */
export function textoCantidades(r: ResumenOperacion): string {
  const fuera = r.fuera_de_arca ?? 0;
  const libro = `ARCA <b>${cantidadAr(r.arca)}</b> · ${libroDe([r.operacion])} <b>${cantidadAr(r.xubio)}</b>${fuera ? ` (${fuera} no ${fuera === 1 ? 'va' : 'van'} en ARCA: tiques y extractos)` : ''}`;
  // Sin ese dato (controles viejos) la diferencia incluiría los tiques: no se muestra.
  if (r.fuera_de_arca === undefined) return libro;
  const diferencia = Math.abs(r.arca - (r.xubio - fuera));
  return `${libro} · ${diferencia ? `<b>diferencia ${diferencia}</b>` : 'misma cantidad'}`;
}

/**
 * El resumen: una fila por cliente con cuánto hay que gestionar (Ventas y Compras
 * juntos) y, al lado, cuánto coincide en cada operación que se corrió.
 * `interactivo`: la fila filtra la lista de abajo a ese cliente. Con un solo cliente no
 * se repite el nombre: ya está debajo del título.
 */
export function bloqueResumen(
  resumenes: readonly ResumenOperacion[],
  clientes: readonly string[],
  errores: readonly Advertencia[],
  hojas?: HojasExcel,
  interactivo = false,
): string {
  if (!resumenes.length) return '';
  // Un cliente con hallazgos pero sin resumen (falló antes de cruzar) también tiene tarjeta.
  const porCliente = new Map<string, ResumenOperacion[]>();
  for (const r of resumenes) porCliente.set(r.cliente, [...(porCliente.get(r.cliente) ?? []), r]);
  for (const c of clientes) if (!porCliente.has(c)) porCliente.set(c, []);
  const tarjetas = [...porCliente]
    .map(([cliente, ops]) => {
      const modulos = OPERACIONES.flatMap((op) => ops.filter((r) => r.operacion === op)).map((r) => {
        const pendientes = pendientesDe(errores, cliente, r.operacion, hojas);
        return {
          pendientes,
          html: `<span class="ve-kpi-mod${pendientes ? ' ve-kpi-mod-mal' : ''}">
            <span class="ve-kpi-mod-cab"><span class="ve-kpi-op">${esc(r.operacion)}</span><span class="ve-kpi-mod-estado">${pendientes ? `${pendientes} a gestionar` : '✓ Al día'}</span></span>
            <span class="ve-kpi-num"><b>${r.coinciden}</b> de ${r.arca} comprobantes de ARCA coinciden con Xubio</span>
            <span class="ve-kpi-cant" title="Cuántos comprobantes trajo cada uno en el período">${textoCantidades(r)}</span>
          </span>`,
        };
      });
      // Los graves sueltos (un paso que falló…) también son pendientes.
      const sueltas = errores.filter((e) => e.cliente === cliente && esSuelta(e)).length;
      const pendientes = modulos.reduce((s, m) => s + m.pendientes, sueltas);
      const ok = pendientes === 0;
      const filtro = interactivo
        ? ` data-tarjeta="${esc(cliente)}" role="button" tabindex="0" aria-pressed="false" title="Ver los hallazgos de ${esc(cliente)}"`
        : '';
      const cuerpo = modulos.length ? modulos.map((m) => m.html).join('') : '<span class="ve-kpi-num">Sin resultado del cruce</span>';
      return `<li class="ve-kpi ${ok ? 've-kpi-ok' : 've-kpi-mal'}"${filtro}>
        <span class="ve-kpi-cab"${porCliente.size === 1 ? ' hidden' : ''}><span class="ve-kpi-nombre" title="${esc(cliente)}">${esc(cliente)}</span><span class="ve-kpi-estado">${ok ? '✓ Sin pendientes' : `${pendientes} a gestionar`}</span></span>
        <span class="ve-kpi-mods">${cuerpo}</span>
      </li>`;
    })
    .join('');
  return `<ul class="ve-kpis" aria-label="Resumen por cliente">${tarjetas}</ul>`;
}

/**
 * La barra de filtros por estado (Todos | Error | Subir a Xubio | A revisar). Los
 * números y qué se ve los ajusta la ventana al abrir y con cada clic.
 */
export function filtrosGlobales(n: ConteoFiltros): string {
  const chips: [string, string, number][] = [
    ['', 'Todos', n.todos],
    ['error', 'Error', n.error],
    ['subir', 'Subir a Xubio', n.subir],
    ['revisar', 'A revisar', n.revisar],
  ];
  return `<div class="ve-filtros" role="group" aria-label="Filtrar por estado">${chips
    .map(
      ([id, nombre, k]) =>
        `<button type="button" class="ve-chip${id === 'error' ? ' ve-chip-error' : ''}" data-ver="${id}" aria-pressed="${id === ''}">${nombre} <span class="ve-chip-num">${k}</span></button>`,
    )
    .join('')}</div>`;
}
