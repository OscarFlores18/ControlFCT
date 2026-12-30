import { rangoDelMes } from '../../core/fechas';
import { ResumenEjecucion } from '../../core/models';
import { OperacionDelMes, TipoEstado, historialPorMes } from '../ejecucion/historial/historial-mes';

/**
 * El mes de todos los clientes de un vistazo. En qué quedó cada operación sale de los
 * controles guardados (historial-mes.ts); acá se decide qué toca hacer con cada cliente.
 */
export type Situacion = 'curso' | 'pendiente' | 'por_controlar' | 'recontrolar' | 'listo';
export type Operacion = 'Compras' | 'Ventas';

export interface Celda {
  operacion: Operacion;
  /** «sin»: falta controlarla. «no_va»: a este cliente nunca se le controló esa operación. */
  tipo: TipoEstado | 'sin' | 'no_va';
  texto: string;
  /** «al 24/11» si el control no llegó al fin del mes. */
  corte: string;
  /** El control del que sale. */
  id: string | null;
}

export interface FilaTablero {
  cliente: string;
  situacion: Situacion;
  celdas: Celda[];
  /** Las operaciones que hay que volver a controlar (o controlar por primera vez). */
  controlar: Operacion[];
  /** El control para abrir: el que tiene algo pendiente o, si no, el más nuevo. */
  control: string | null;
  /** Cuándo se controló por última vez ese mes. */
  creada: string;
}

const OPERACIONES: readonly Operacion[] = ['Compras', 'Ventas'];
const ORDEN: readonly Situacion[] = ['curso', 'pendiente', 'recontrolar', 'por_controlar', 'listo'];

const iso = (dmy: string) => dmy.split('/').reverse().join('-');

/** `mes`: «2026-11». `historial` llega con el control más nuevo primero, como lo da el servidor. */
export function tableroDelMes(historial: readonly ResumenEjecucion[], clientes: readonly string[], mes: string, hoy = new Date()): FilaTablero[] {
  const meses = historialPorMes(historial);
  const delMes = new Map(meses.find((m) => m.clave === mes)?.clientes.map((c) => [c.cliente, c.operaciones]));
  // Un control del año (o de varios meses) que incluye este mes entero también vale.
  const fin = iso(rangoDelMes(mes, new Date(9999, 0))?.hasta ?? '');
  const rangos = meses.filter((m) => {
    const [desde, hasta] = m.clave.split(' al ');
    return !!hasta && iso(desde) <= `${mes}-01` && iso(hasta) >= fin;
  });
  /** Qué operaciones se le controlaron alguna vez a cada cliente. */
  const usa = new Map<string, Set<string>>();
  for (const o of historial.flatMap((h) => h.operaciones ?? [])) {
    if (!usa.has(o.cliente)) usa.set(o.cliente, new Set());
    usa.get(o.cliente)!.add(o.operacion);
  }
  const cerrado = mes < `${hoy.getFullYear()}-${String(hoy.getMonth() + 1).padStart(2, '0')}`;

  const buscar = (cliente: string, op: Operacion): OperacionDelMes | undefined => {
    const propia = delMes.get(cliente)?.find((o) => o.operacion === op);
    if (propia && propia.tipo !== 'incompleto') return propia;
    for (const r of rangos) {
      const o = r.clientes.find((c) => c.cliente === cliente)?.operaciones.find((x) => x.operacion === op);
      if (o && o.tipo !== 'incompleto') return { ...o, corte: `en ${r.titulo.toLocaleLowerCase('es')}` };
    }
    return propia;
  };

  return clientes
    .map((cliente): FilaTablero => {
      const vistas = OPERACIONES.map((op) => ({ op, o: buscar(cliente, op) }));
      const celdas = vistas.map(({ op, o }): Celda => {
        // De un mes cerrado, un control «al 24/11» no alcanza: faltan los últimos días.
        if (o && cerrado && o.tipo === 'al_dia' && /^al |^\d/.test(o.corte)) return { operacion: op, tipo: 'incompleto', texto: 'Faltan días', corte: `controlado ${o.corte}`, id: o.id };
        if (o) return { operacion: op, tipo: o.tipo, texto: o.texto, corte: o.corte, id: o.id };
        const suyas = usa.get(cliente);
        return suyas && !suyas.has(op)
          ? { operacion: op, tipo: 'no_va', texto: 'No se controla', corte: '', id: null }
          : { operacion: op, tipo: 'sin', texto: 'Sin controlar', corte: '', id: null };
      });
      const incompleta = (c: Celda) => c.tipo === 'sin' || c.tipo === 'incompleto';
      const hay = (tipo: Celda['tipo']) => celdas.some((c) => c.tipo === tipo);
      const situacion: Situacion = hay('curso') ? 'curso' : hay('pendiente') ? 'pendiente' : hay('subido') ? 'recontrolar' : celdas.some(incompleta) ? 'por_controlar' : 'listo';
      const hechas = vistas.flatMap(({ o }) => (o ? [o] : [])).sort((a, b) => b.creada.localeCompare(a.creada));
      return {
        cliente,
        situacion,
        celdas,
        controlar: celdas.filter((c) => incompleta(c) || c.tipo === 'subido').map((c) => c.operacion),
        control: (hechas.find((o) => o.tipo === 'curso') ?? hechas.find((o) => o.tipo === 'pendiente') ?? hechas[0])?.id ?? null,
        creada: hechas[0]?.creada ?? '',
      };
    })
    .sort((a, b) => ORDEN.indexOf(a.situacion) - ORDEN.indexOf(b.situacion) || a.cliente.localeCompare(b.cliente, 'es'));
}
