/** El bloque «Error»: los pares ARCA/Xubio que no coinciden, su corrección y cuántos hay de cada cosa. */

import { Advertencia, CampoCambio, ComprobanteLetraDistinta, FilaConError } from '../../../core/models';
import { claveCambio, claveFila, paraAplicar } from '../seleccion';
import { aCorregir, cantidadComprobantes } from '../tareas';
import { claveComprobante, claveExcel, notasDe } from './faltantes';
import { claveDe, conLetra } from './grilla';
import { abreviarTipo, aNumero, cuit, esc, esFaltante, importe, normalizar, pesos, texto } from './hallazgos-formato';
import type { CambioPar, ClaseError, FaltantesDelExcel, FilaVista, Grupo } from './tipos';

export const CLASE_ERROR: Partial<Record<Advertencia['tipo'], ClaseError>> = {
  letra_distinta: 'letra',
  tipo_distinto: 'tipo',
  importe_distinto: 'importe',
  iva_distinto: 'iva',
  cuit_distinto: 'cuit',
  numero_distinto: 'numero',
  duplicado: 'duplicado',
};

export const ORDEN_ERROR: readonly ClaseError[] = ['letra', 'tipo', 'importe', 'iva', 'cuit', 'numero', 'duplicado'];

export const NOMBRE_ERROR: Record<ClaseError, string> = { letra: 'Letra', tipo: 'Tipo', importe: 'Importe', iva: 'IVA', cuit: 'CUIT', numero: 'Número', duplicado: 'Repetido' };

/** «Letra: A → C», con el valor de Xubio en rojo y el de ARCA en verde. `antes` y `despues` ya escapados. */
function cambio(etiqueta: string, antes: string, despues: string, extra = ''): string {
  return `<span class="ve-corr-et">${etiqueta}:</span> <span class="ve-valor ve-valor-error">${antes}</span> <span class="ve-flecha">→</span> <span class="ve-valor ve-valor-ok">${despues}</span>${extra}`;
}

/** Las filas de un error de a pares, juntadas en (ARCA, Xubio) en el orden en que vienen. */
function paresDe(e: Advertencia): { arca: FilaVista['datos']; xubio: FilaVista['datos'] }[] {
  const filas = e.comprobantes as FilaConError[];
  const arca = filas.filter((f) => f.origen === 'arca');
  const xubio = filas.filter((f) => f.origen === 'xubio');
  return arca.slice(0, xubio.length).map((a, i) => ({ arca: normalizar(a.fila), xubio: normalizar(xubio[i].fila) }));
}

function gruposError(e: Advertencia): Grupo[] {
  const clase = CLASE_ERROR[e.tipo];
  if (!clase) return [];
  const op = e.operacion ?? undefined;
  if (clase === 'letra') {
    return (e.comprobantes as ComprobanteLetraDistinta[]).map((c) => ({
      clase,
      filas: [
        { origen: 'ARCA', op, datos: normalizar(c.fila_arca), comprobante: conLetra(c.comprobante_arca, 'ok'), marca: 'ok' },
        { origen: 'Xubio', op, datos: normalizar(c.fila_xubio), comprobante: conLetra(c.comprobante_xubio, 'error'), marca: 'error' },
      ],
      correccion: cambio('Letra', esc(c.letra_xubio), esc(c.letra_arca)),
      clave: claveDe(e, 'error', normalizar(c.fila_xubio)),
    }));
  }
  if (clase === 'duplicado') {
    // Las copias del mismo comprobante (mismo CUIT, número y tipo) van juntas.
    const porClave = new Map<string, FilaVista[]>();
    for (const f of e.comprobantes as FilaConError[]) {
      const datos = normalizar(f.fila);
      const clave = [cuit(datos['CUIT']), texto(datos['Comprobante']), abreviarTipo(texto(datos['Tipo']))].join('|');
      porClave.set(clave, [...(porClave.get(clave) ?? []), { origen: 'Xubio', op, datos, marca: 'error' }]);
    }
    return [...porClave.values()].map((filas) => {
      const sobran = Math.max(1, filas.length - 1);
      return {
        clase,
        filas,
        correccion: `<span class="ve-corr-et">Repetido:</span> borrar ${sobran === 1 ? 'la copia' : `${sobran} copias`}`,
        clave: claveDe(e, 'error', filas[0].datos),
      };
    });
  }
  const marcaEn: FilaVista['marcaEn'] = clase === 'tipo' ? 'Tipo' : clase === 'cuit' ? 'CUIT' : clase === 'numero' ? 'Comprobante' : clase === 'iva' ? 'IVA' : 'Total';
  return paresDe(e).map(({ arca, xubio }) => {
    let correccion: string;
    if (clase === 'tipo') {
      correccion = cambio('Tipo', esc(abreviarTipo(texto(xubio['Tipo']))), esc(abreviarTipo(texto(arca['Tipo']))));
    } else if (clase === 'cuit') {
      correccion = cambio('CUIT', esc(cuit(xubio['CUIT'])), esc(cuit(arca['CUIT'])));
    } else if (clase === 'numero') {
      correccion = cambio('Número', esc(texto(xubio['Comprobante'])), esc(texto(arca['Comprobante'])));
      // Una factura que en ARCA es nota de débito (o al revés): también hay que corregir el tipo.
      const [tx, ta] = [xubio, arca].map((d) => abreviarTipo(texto(d['Tipo'])).slice(0, 2));
      if (tx !== ta) correccion += `<br>${cambio('Tipo', esc(tx), esc(ta))}`;
    } else if (clase === 'iva') {
      const nx = Math.abs(aNumero(xubio['IVA']) ?? 0);
      const na = Math.abs(aNumero(arca['IVA']) ?? 0);
      correccion = cambio('IVA', esc(pesos(nx)), esc(pesos(na)), ` <span class="ve-diferencia">(${esc(pesos(na - nx))})</span>`);
    } else {
      const nx = aNumero(xubio['Total']);
      // En otra moneda se compara (y se corrige) con el total en pesos.
      const na = aNumero(arca['TotalPesos']) ?? aNumero(arca['Total']);
      const dif = nx !== null && na !== null ? ` <span class="ve-diferencia">(${esc(pesos(Math.abs(na) - Math.abs(nx)))})</span>` : '';
      correccion = cambio(
        'Importe',
        esc(nx === null ? importe(xubio['Total']) : pesos(nx)),
        esc(na === null ? importe(arca['Total']) : pesos(na)),
        dif,
      );
    }
    return {
      clase,
      filas: [
        { origen: 'ARCA', op, datos: arca, marca: 'ok', marcaEn },
        { origen: 'Xubio', op, datos: xubio, marca: 'error', marcaEn },
      ],
      correccion,
      clave: claveDe(e, 'error', xubio),
    };
  });
}

/** El HTML de la corrección como texto («Importe: $1.000,00 → $1.210,00 ($210,00)»). */
function textoPlano(html: string): string {
  return html
    .replace(/<[^>]+>/g, '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

const NRO_COMPROBANTE = /([A-Za-z])[-\s]*(\d+)[-\s]*(\d+)/;

/** El cambio de un par (letra, tipo, importe o CUIT); null si no se puede armar. */
function cambioDe(e: Advertencia, g: Grupo): CambioPar | null {
  // El número distinto es una sospecha: se confirma con la factura, no se aplica solo.
  // El IVA tampoco: hay que ver qué alícuota y qué neto corresponden.
  if (!g.clase || g.clase === 'duplicado' || g.clase === 'numero' || g.clase === 'iva' || g.filas.length < 2 || !e.operacion) return null;
  const campo: CampoCambio = g.clase;
  const arca = g.filas[0].datos;
  const xubio = g.filas[1].datos;
  const compXubio = texto(xubio['Comprobante']);
  const m = NRO_COMPROBANTE.exec(compXubio);
  if (!m) return null;
  const compArca = texto(arca['Comprobante']);
  const valorArca =
    campo === 'letra' ? compArca.trim().charAt(0).toUpperCase()
    : campo === 'tipo' ? texto(arca['Tipo'])
    : campo === 'importe' ? (aNumero(arca['TotalPesos']) ?? aNumero(arca['Total']) ?? texto(arca['Total']))
    : texto(arca['CUIT']).replace(/\D/g, '');
  if (valorArca === '') return null;
  return {
    clave: claveCambio(e.cliente, e.operacion, campo, claveFila(arca['CUIT'], compArca)),
    datos: {
      cliente: e.cliente,
      operacion: e.operacion === 'Ventas' ? 'Ventas' : 'Compras',
      campo,
      cuit: texto(xubio['CUIT']).replace(/\D/g, ''),
      pv: Number(m[2]),
      numero: Number(m[3]),
      comprobante: compXubio,
      valorArca,
    },
    texto: textoPlano(g.correccion ?? ''),
    comprobanteArca: compArca,
    razon: texto(arca['Razón social']),
  };
}

/** Los pares de un error, cada uno con su tilde de «Aplicar cambios». */
export function gruposConCambio(e: Advertencia, ejecucionId: string | undefined): Grupo[] {
  return gruposError(e).map((g) => {
    const c = cambioDe(e, g);
    return c ? { ...g, aplicar: { clave: c.clave, tildado: paraAplicar(ejecucionId, c.clave) } } : g;
  });
}

/** Lo que se puede corregir con «Aplicar cambios» (letra, tipo, importe y CUIT distintos). */
export function cambiosDisponibles(errores: readonly Advertencia[]): CambioPar[] {
  return errores
    .filter((e) => CLASE_ERROR[e.tipo])
    .flatMap((e) => gruposError(e).map((g) => cambioDe(e, g)))
    .filter((c): c is CambioPar => !!c);
}

/** Cuántos comprobantes (no filas) tiene un error de carga. */
function comprobantesConError(e: Advertencia): number {
  return e.tipo === 'duplicado' ? gruposError(e).length : cantidadComprobantes(e);
}

// --- Conteo de los bloques -----------------------------------------------------------

export interface ConteoBloques {
  /** Comprobantes mal cargados en Xubio (pares). */
  error: number;
  /** Partidas de ARCA no encontradas en el Libro IVA (todas, como el Excel). */
  soloArca: number;
  /** Partidas del Libro IVA no encontradas en ARCA (todas, como el Excel). */
  soloXubio: number;
  /** De esas, las que el control ya explicó (tiques, extractos, exterior o ya en «Error»). */
  explicadas: number;
}

/**
 * Cuenta comprobantes, no filas. Con las hojas del Excel (ya filtradas a lo que muestra
 * la ventana), «Subir a Xubio» y «A revisar» cuentan las filas de la hoja; sin ellas,
 * todos los comprobantes del hallazgo.
 */
export function contarBloques(errores: readonly Advertencia[], sinLibro?: FaltantesDelExcel, sinArca?: FaltantesDelExcel): ConteoBloques {
  const n: ConteoBloques = { error: 0, soloArca: 0, soloXubio: 0, explicadas: 0 };
  const deHojas = (hojas: FaltantesDelExcel | undefined, lado: 'arca' | 'xubio') => {
    for (const [clave, filas] of hojas ?? []) {
      const corte = clave.lastIndexOf('|');
      const notas = notasDe(errores, clave.slice(0, corte), clave.slice(corte + 1), lado);
      if (lado === 'arca') n.soloArca += filas.length;
      else n.soloXubio += filas.length;
      n.explicadas += filas.filter((f) => notas.has(claveComprobante(f.cuit, f.comprobante))).length;
    }
  };
  deHojas(sinLibro, 'arca');
  deHojas(sinArca, 'xubio');
  for (const e of errores) {
    if (CLASE_ERROR[e.tipo]) {
      n.error += comprobantesConError(e);
      continue;
    }
    if (!esFaltante(e)) continue;
    const hojas = e.tipo === 'faltante_en_xubio' ? sinLibro : sinArca;
    if (hojas?.has(claveExcel(e.cliente, e.operacion ?? ''))) continue; // contada desde la hoja
    if (e.tipo === 'faltante_en_xubio') n.soloArca += e.total;
    else n.soloXubio += e.total;
    // Lado ARCA: nada se da por explicado (qué se sube lo elige quien sube).
    if (e.tipo === 'faltante_en_arca') n.explicadas += Math.max(0, e.total - aCorregir(e));
  }
  return n;
}
