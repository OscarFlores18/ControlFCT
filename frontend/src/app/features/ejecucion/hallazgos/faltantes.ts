/** Lo que falta en Xubio o en ARCA: las filas del Excel del control, listas para mostrar y para subir. */

import { Advertencia, CeldaVista, ComprobanteLetraDistinta, FilaConError, FilaFaltanteExcel, IvaAlicuota } from '../../../core/models';
import { claveFila } from '../seleccion';
import { abreviarTipo, aNumero, cuit, esc, importe, normalizar, NOTA_MOTIVO, texto } from './hallazgos-formato';
import type { FaltantesDelExcel, FilaFaltante, FilaVista, Montos } from './tipos';

export function claveExcel(cliente: string, operacion: string): string {
  return `${cliente}|${operacion}`;
}

/** Solo las hojas de ese cliente. */
export function excelDelCliente(excel: FaltantesDelExcel | undefined, cliente: string): FaltantesDelExcel {
  return new Map([...(excel ?? new Map<string, readonly FilaFaltanteExcel[]>())].filter(([k]) => k.startsWith(`${cliente}|`)));
}

export const claveComprobante = claveFila;

export const NOTA_EN_ERROR: Record<string, string> = {
  letra_distinta: 'Ver «Error»: letra distinta',
  tipo_distinto: 'Ver «Error»: tipo distinto',
  importe_distinto: 'Ver «Error»: importe distinto',
  iva_distinto: 'Ver «Error»: IVA distinto',
  cuit_distinto: 'Ver «Error»: CUIT distinto',
  numero_distinto: 'Ver «Error»: número distinto',
};

/**
 * Las observaciones de cada partida (por CUIT y comprobante) según lo que encontró el
 * control. Lado ARCA: solo lo que pasó a «Error» (qué se sube lo decide quien sube).
 * Lado Libro IVA: tiques / extractos, exterior y el lado Xubio de lo que pasó a «Error».
 */
export function notasDe(errores: readonly Advertencia[], cliente: string, operacion: string, lado: 'arca' | 'xubio'): Map<string, NonNullable<FilaVista['nota']>> {
  const notas = new Map<string, NonNullable<FilaVista['nota']>>();
  const anotar = (fila: CeldaVista[], nota: NonNullable<FilaVista['nota']>) => {
    const d = normalizar(fila);
    notas.set(claveComprobante(d['CUIT'], d['Comprobante']), nota);
  };
  const faltante = lado === 'arca' ? 'faltante_en_xubio' : 'faltante_en_arca';
  for (const e of errores) {
    if (e.cliente !== cliente || e.operacion !== operacion) continue;
    if (e.tipo === faltante) {
      for (const f of e.comprobantes as FilaConError[]) {
        const nota = f.motivo && NOTA_MOTIVO[f.motivo];
        if (nota) anotar(f.fila, nota);
      }
    } else if (NOTA_EN_ERROR[e.tipo]) {
      const nota = { texto: NOTA_EN_ERROR[e.tipo], tono: 'azul' as const };
      if (e.tipo === 'letra_distinta') {
        for (const c of e.comprobantes as ComprobanteLetraDistinta[]) anotar(lado === 'arca' ? c.fila_arca : c.fila_xubio, nota);
      } else {
        for (const f of e.comprobantes as FilaConError[]) if (f.origen === lado) anotar(f.fila, nota);
      }
    }
  }
  return notas;
}

export function datosDeExcel(f: FilaFaltanteExcel): FilaVista['datos'] {
  return { Fecha: f.fecha, Tipo: f.tipo, Comprobante: f.comprobante, CUIT: f.cuit, 'Razón social': f.razon, IVA: f.iva ?? null, Total: f.total };
}

/** El desglose de IVA de una fila completa de ARCA (columnas «IVA 21%», «IVA 10,5%»…). */
export function desgloseDeFila(fila: CeldaVista[]): IvaAlicuota[] {
  const detalle: IvaAlicuota[] = [];
  for (const c of fila) {
    const m = COLUMNA_ALICUOTA.exec(c.columna);
    const monto = m ? aNumero(c.valor) : null;
    if (m && monto) detalle.push({ alicuota: `${m[1].replace('.', ',')}%`, monto });
  }
  return detalle;
}

/** «IVA 21%: 5.000,00 · IVA 27%: 2.120,00» (el tooltip de la columna IVA). */
export function textoDesglose(detalle: readonly IvaAlicuota[] | undefined): string {
  const partes = (detalle ?? []).filter((d) => d.monto).map((d) => `IVA ${d.alicuota}: ${texto(Math.abs(d.monto))}`);
  return partes.length ? partes.join(' · ') : 'Sin IVA discriminado';
}

/**
 * El IVA de la fila, sin signo: la suma del desglose si lo hay (es lo que muestra el
 * tooltip); si no, el número que vino (el backend ya lo suma), y si no, 0.
 */
function ivaDe(f: FilaVista): number {
  const desglose = (f.ivaDetalle ?? []).reduce((s, d) => s + Math.abs(d.monto || 0), 0);
  if (desglose) return Math.round(desglose * 100) / 100;
  return Math.abs(aNumero(f.datos['IVA']) ?? 0);
}

/** Las notas de crédito restan en los totales de lo tildado. */
export function signoDe(tipo: CeldaVista['valor'] | undefined): 1 | -1 {
  return /^NC\b/.test(abreviarTipo(texto(tipo))) ? -1 : 1;
}

/** IVA y total de la fila con signo: las notas de crédito restan. */
export function montosConSigno(f: FilaVista): Montos {
  const s = signoDe(f.datos['Tipo']);
  return { iva: s * ivaDe(f), total: s * Math.abs(aNumero(f.datos['Total']) ?? 0) };
}

/** Un importe con signo para «Subir a Xubio»: en rojo si resta. */
export function celdaConSigno(n: number, extra = '', atributos = ''): string {
  return `<td class="num${n < 0 ? ' ve-negativo' : ''}${extra}"${atributos}>${esc(texto(n))}</td>`;
}

/** Las filas de la hoja, listas para la tarjeta de «Qué hay que hacer» (con su observación). */
export function filasDelExcel(filas: readonly FilaFaltanteExcel[], errores: readonly Advertencia[], cliente: string, operacion: string): FilaFaltante[] {
  const notas = notasDe(errores, cliente, operacion, 'arca');
  return filas.map((f) => ({
    clave: claveFila(f.cuit, f.comprobante),
    fecha: f.fecha,
    tipo: abreviarTipo(f.tipo),
    tipoCompleto: f.tipo,
    comprobante: f.comprobante,
    cuit: cuit(f.cuit),
    razon: f.razon,
    total: importe(f.total),
    montos: montosConSigno({ origen: 'ARCA', datos: datosDeExcel(f), ivaDetalle: f.iva_detalle }),
    nota: notas.get(claveComprobante(f.cuit, f.comprobante))?.texto,
  }));
}

/** Un hallazgo «faltante_en_xubio» armado desde la hoja, cuando el control no lo informó (todas fueron a «Error»). */
export function faltanteDesdeExcel(cliente: string, operacion: 'Ventas' | 'Compras', n: number): Advertencia {
  return {
    tipo: 'faltante_en_xubio',
    gravedad: 'corregir',
    cliente,
    operacion,
    titulo: `Partidas de ARCA no encontradas en el Libro IVA ${operacion}`,
    detalle: '',
    acciones: [],
    total: n,
    a_corregir: n,
    comprobantes: [],
    hoja: `Faltantes en Libro IVA ${operacion}`,
  };
}

/** Las partidas de ARCA no encontradas en el Libro IVA del hallazgo (sin la hoja del Excel): todas. */
export function faltantesParaCargar(a: Advertencia): FilaFaltante[] {
  if (a.tipo !== 'faltante_en_xubio') return [];
  return (a.comprobantes as FilaConError[])
    .map((f) => {
      const d = normalizar(f.fila);
      const tipo = texto(d['Tipo']);
      return {
        clave: claveFila(d['CUIT'], d['Comprobante']),
        fecha: texto(d['Fecha']),
        tipo: abreviarTipo(tipo),
        tipoCompleto: tipo,
        comprobante: texto(d['Comprobante']),
        cuit: cuit(d['CUIT']),
        razon: texto(d['Razón social']),
        total: importe(d['Total']),
        montos: montosConSigno({ origen: 'ARCA', datos: d, ivaDetalle: desgloseDeFila(f.mail ?? f.fila) }),
      };
    });
}

/** «IVA 21%», «IVA 10,5%»…: el IVA de una alícuota (el número es el porcentaje). */
export const COLUMNA_ALICUOTA = /^\s*(?:imp\.?\s*)?iva\s*(\d+(?:[.,]\d+)?)\s*%?\s*$/i;
