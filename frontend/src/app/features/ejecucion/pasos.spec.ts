import { describe, expect, it } from 'vitest';
import type { Advertencia, TipoError } from '../../core/models';
import { registroDeHallazgos } from './hallazgos/registro-hallazgos';
import { estaIncluida, incluir } from './seleccion';
import { ordenDe, pasosDe } from './tareas';
import { destildarLoQueNoVa } from './hallazgos/grilla';

const TIPOS: TipoError[] = [
  'arca_vacio', 'xubio_vacio', 'letra_distinta', 'faltante_en_xubio', 'faltante_en_arca', 'duplicado', 'tipo_distinto',
  'cuit_distinto', 'numero_distinto', 'importe_distinto', 'iva_distinto', 'total_no_cierra', 'libro_no_cierra',
];

describe('«Cómo arreglarlo»', () => {
  it('cada hallazgo dice qué hacer, y sin Xubio para quien no lo usa', () => {
    for (const tipo of TIPOS) {
      expect(pasosDe({ tipo, gravedad: 'corregir' }).length, tipo).toBeGreaterThan(1);
      expect(pasosDe({ tipo, gravedad: 'corregir' }, true).join(' '), tipo).not.toContain('Xubio');
    }
    expect(pasosDe({ tipo: 'faltante_en_arca', gravedad: 'info' })).toEqual([]);
  });

  it('el número distinto avisa que no se cargue de nuevo', () => {
    expect(pasosDe({ tipo: 'numero_distinto', gravedad: 'corregir' })[0]).toContain('No cargues');
  });

  it('la que ya está con otro número arranca destildada, y si se tilda a mano se respeta', () => {
    const fila = (comprobante: string, col: string) => [{ columna: 'Comprobante', valor: comprobante }, { columna: col, valor: '30111111118' }];
    const e = {
      tipo: 'numero_distinto', gravedad: 'corregir', cliente: 'ACME', operacion: 'Compras', titulo: '', detalle: '', acciones: [], total: 2, hoja: null,
      comprobantes: [{ origen: 'arca', fila: fila('A-00003-00000010', 'Nro. Doc.') }, { origen: 'xubio', fila: fila('A-00001-00000099', 'CUIT') }],
    } as unknown as Advertencia;
    const clave = '30111111118|A-00003-00000010';
    destildarLoQueNoVa([e], 'num1');
    expect(estaIncluida('num1', 'ACME', 'Compras', clave)).toBe(false);
    incluir('num1', 'ACME', 'Compras', clave, true);
    destildarLoQueNoVa([e], 'num1');
    expect(estaIncluida('num1', 'ACME', 'Compras', clave)).toBe(true);
  });

  it('el Excel de hallazgos lleva los pasos y la diferencia de la fila que no suma', () => {
    const e = {
      tipo: 'libro_no_cierra', gravedad: 'corregir', cliente: 'MSF', operacion: 'Compras', titulo: 'No suma', detalle: '', acciones: [], total: 1, hoja: null,
      comprobantes: [{ origen: 'xubio', fila: [{ columna: 'Total', valor: 1210 }, { columna: 'Suma de las columnas', valor: 1110 }, { columna: 'Diferencia', valor: 100 }] }],
    } as unknown as Advertencia;
    const [b] = registroDeHallazgos([e], null, () => true);
    expect(b.que_hacer).toContain(ordenDe(e, true)!.orden);
    expect(b.que_hacer).toContain('1. ');
    expect(JSON.stringify(b.filas)).toContain('Dif. 100');
  });
});
