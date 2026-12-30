/** Los datos con los que trabaja la ventana de hallazgos. */

import { CambioElegido, CeldaVista, FilaFaltanteExcel, IvaAlicuota } from '../../../core/models';
import { Dato, type NotaFila } from './hallazgos-formato';

/** Una partida de ARCA que hay que cargar en Xubio, lista para mostrar. */
export interface FilaFaltante {
  /** «CUIT|comprobante»: para el checkbox de «Subir a Xubio». */
  clave: string;
  fecha: string;
  tipo: string;
  tipoCompleto: string;
  comprobante: string;
  cuit: string;
  razon: string;
  total: string;
  /** IVA y total con signo (las notas de crédito restan), para sumar. */
  montos: Montos;
  /** Por qué no hace falta cargarla, o que ya figura en «Error» (solo con la hoja del Excel). */
  nota?: string;
}

// --- La hoja «Faltantes en Libro IVA» del Excel ---------------------------------------
//
// Lo que se muestra en «Subir a Xubio» es la hoja tal como está en el AUX (es lo mismo
// que sube el botón), sin etiquetas: cada fila lleva un checkbox para elegir a mano si
// va (una factura y su NC del mismo período, gastos no computables…). Solo se avisa si
// la misma partida figura en «Error» (letra/tipo/CUIT distinto).

/** Las hojas «Faltantes en Libro IVA» de los AUX, por «cliente|operación». */
export type FaltantesDelExcel = ReadonlyMap<string, readonly FilaFaltanteExcel[]>;

/** Lo que no cruzó, de cada lado, tal como está en los AUX. */
export interface HojasExcel {
  /** Partidas de ARCA no encontradas en el Libro IVA (hoja «Faltantes en Libro IVA»). */
  sinLibro: FaltantesDelExcel;
  /** Partidas del Libro IVA no encontradas en ARCA (bloque al pie de la primera hoja). */
  sinArca: FaltantesDelExcel;
}

export type Montos = { iva: number; total: number };

// --- La grilla -----------------------------------------------------------------------

export interface FilaVista {
  origen: 'ARCA' | 'Xubio';
  /** Ventas / Compras: se muestra solo si la tabla mezcla las dos. */
  op?: string;
  datos: Partial<Record<Dato, CeldaVista['valor']>>;
  /** HTML ya armado para la celda Comprobante (con la letra marcada). */
  comprobante?: string;
  marca?: 'error' | 'ok' | 'aviso';
  /** En qué columna está la diferencia (por defecto, el comprobante). */
  marcaEn?: 'Comprobante' | 'Tipo' | 'CUIT' | 'Total' | 'IVA';
  /** Por qué no hay que hacer nada con esta fila (columna «Observación»). */
  nota?: NotaFila;
  /** Las alícuotas que forman el IVA (tooltip de la columna IVA en «Subir a Xubio»). */
  ivaDetalle?: IvaAlicuota[];
  /** Neto, no gravado, exento, IVA y otros tributos de la fila del Excel (tabla del mail de «A revisar»). */
  importes?: ImportesFila;
}

/** Los importes de una partida del Libro IVA, tal como están en el Excel del control. */
export interface ImportesFila {
  neto: number | null;
  noGravado: number | null;
  exento: number | null;
  iva: number | null;
  otros: number | null;
}

/** Un comprobante: su par ARCA/Xubio (o sus copias repetidas) y qué cambiar en Xubio. */
export interface Grupo {
  clase?: ClaseError;
  filas: FilaVista[];
  /** HTML de la celda «Corrección en Xubio». */
  correccion?: string;
  /** Para recordar si ya se cargó / resolvió (checkbox de la primera columna). */
  clave?: string;
  /** «Subir a Xubio»: el checkbox de la primera columna elige si la fila va al .zip. */
  subir?: { op: string; fila: string; incluida: boolean };
  /** «Error»: tildado para corregir con el dato de ARCA («Aplicar cambios»). */
  aplicar?: { clave: string; tildado: boolean };
}

/** Qué filas ya se marcaron como cargadas / resueltas, y si se pueden tildar (Acceso Total). */
export interface Marcado {
  canEdit: boolean;
  hechas: ReadonlySet<string>;
  /** Para la selección de qué se sube y qué se corrige. */
  ejecucionId?: string;
  cliente: string;
  /** Hay «Aplicar cambios» (control terminado, desde Ejecuciones). */
  conAplicar: boolean;
  /** El cliente no usa Xubio (MATERIALES): se corrige en su sistema. */
  libroPropio: boolean;
}

// --- Bloque «Error»: los mal cargados en Xubio, de a pares ----------------------------

export type ClaseError = 'letra' | 'tipo' | 'importe' | 'iva' | 'cuit' | 'numero' | 'duplicado';

/** Un par de «Error» que se puede corregir con el dato de ARCA («Aplicar cambios»). */
export interface CambioPar {
  /** Para la selección (`claveCambio`). */
  clave: string;
  /** Lo que se manda al backend. */
  datos: CambioElegido;
  /** «Importe: $117.149,10 → $116.450,40 (-$698,70)». */
  texto: string;
  comprobanteArca: string;
  razon: string;
}
