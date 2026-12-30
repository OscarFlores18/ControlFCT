import { NombreIcono } from './ui/icono';

/** La app tiene dos áreas separadas: el control de facturas y la liquidación de impuestos. */
export type Area = 'control' | 'liquidacion';

export interface Seccion {
  ruta: string;
  nombre: string;
  icono: NombreIcono;
  /** Para qué sirve, en pocas palabras (portada y buscador). */
  detalle: string;
  /** Solo para quien puede correr controles. */
  soloTotal?: boolean;
}

export const SECCIONES: Record<Area, readonly Seccion[]> = {
  control: [
    { ruta: '/tablero', nombre: 'Tablero', icono: 'grilla', detalle: 'Cómo viene el mes de cada cliente' },
    { ruta: '/control', nombre: 'Controles', icono: 'reporte', detalle: 'Cruzar ARCA con el Libro IVA', soloTotal: true },
    { ruta: '/ejecuciones', nombre: 'Ejecuciones', icono: 'historial', detalle: 'Los controles hechos y sus Excel' },
    { ruta: '/convertir-aux', nombre: 'Subir a Xubio', icono: 'subir', detalle: 'Cargar los comprobantes que faltan' },
    { ruta: '/pasar-a-excel', nombre: 'Conversor', icono: 'archivoPlanilla', detalle: 'Pasar facturas a Excel' },
    { ruta: '/clientes', nombre: 'Clientes', icono: 'clientes', detalle: 'Empresas, CUIT y claves' },
  ],
  liquidacion: [
    { ruta: '/liquidacion/liquidaciones', nombre: 'Liquidaciones', icono: 'calculadora', detalle: 'IVA e Ingresos Brutos del mes' },
    { ruta: '/liquidacion/proyecciones', nombre: 'Proyecciones', icono: 'grafico', detalle: 'Cuánto IVA va a dar el mes' },
    { ruta: '/liquidacion/provision', nombre: 'Provisión IIBB', icono: 'capas', detalle: 'El asiento de Ingresos Brutos en Xubio' },
    { ruta: '/liquidacion/deducciones', nombre: 'Deducciones', icono: 'bandeja', detalle: 'De ARCA a SIFERE' },
    { ruta: '/liquidacion/clientes', nombre: 'Clientes y claves', icono: 'llave', detalle: 'Los clientes de Liquidación' },
  ],
};

export const NOMBRE_AREA: Record<Area, string> = { control: 'Control de Facturas', liquidacion: 'Liquidación' };
export const ICONO_AREA: Record<Area, NombreIcono> = { control: 'okCirculo', liquidacion: 'calculadora' };

/** En qué área está una dirección; null en la portada. */
export function areaDe(url: string): Area | null {
  const tramo = url.split(/[/?#]/).filter(Boolean)[0] ?? '';
  return tramo === 'liquidacion' ? 'liquidacion' : tramo === 'inicio' || !tramo ? null : 'control';
}
