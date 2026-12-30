import { describe, expect, it } from 'vitest';
import { EstadoOperacion, ResumenEjecucion } from '../../core/models';
import { tableroDelMes } from './tablero-mes';

const HOY = new Date(2026, 11, 20);
const op = (x: Partial<EstadoOperacion> = {}): EstadoOperacion => ({
  cliente: 'UNO', operacion: 'Compras', desde: '01/11/2026', hasta: '30/11/2026', termino: true,
  faltan: 0, corregir: 0, consultar: 0, graves: 0, libro_propio: false, subido: null, ...x,
});
const ventas = (x: Partial<EstadoOperacion> = {}) => op({ operacion: 'Ventas', ...x });
const control = (id: string, operaciones: EstadoOperacion[], estado = 'finalizada', creada = '2026-12-01') =>
  ({ id, creada, estado, operaciones }) as unknown as ResumenEjecucion;
const uno = (h: ResumenEjecucion[], mes = '2026-11') => tableroDelMes(h, ['UNO'], mes, HOY)[0];

describe('tableroDelMes', () => {
  it('sin controles, faltan las dos operaciones', () => {
    expect(uno([])).toMatchObject({ situacion: 'por_controlar', controlar: ['Compras', 'Ventas'], control: null });
  });

  it('listo solo si las dos quedaron al día', () => {
    expect(uno([control('a', [op(), ventas()])])).toMatchObject({ situacion: 'listo', controlar: [], control: 'a' });
    const otroMes = control('v', [ventas({ desde: '01/10/2026', hasta: '31/10/2026' })]);
    expect(uno([control('a', [op()]), otroMes])).toMatchObject({ situacion: 'por_controlar', controlar: ['Ventas'] });
  });

  it('una operación que nunca se le controló no cuenta como falta', () => {
    const f = uno([control('a', [op()])]);
    expect(f.situacion).toBe('listo');
    expect(f.celdas[1].tipo).toBe('no_va');
  });

  it('lo pendiente va primero y abre ese control', () => {
    const f = uno([control('b', [op()], 'finalizada', '2026-12-03'), control('a', [ventas({ faltan: 3 })])]);
    expect(f).toMatchObject({ situacion: 'pendiente', control: 'a', controlar: [], creada: '2026-12-03' });
  });

  it('lo ya subido espera otro control', () => {
    expect(uno([control('a', [op({ faltan: 3, subido: { fecha: '', como: 'manual' } }), ventas()])])).toMatchObject({ situacion: 'recontrolar', controlar: ['Compras'] });
  });

  it('un control cortado alcanza en el mes en curso, no en uno cerrado', () => {
    const cortado = uno([control('a', [op({ hasta: '24/11/2026' }), ventas()])]);
    expect(cortado).toMatchObject({ situacion: 'por_controlar', controlar: ['Compras'] });
    expect(cortado.celdas[0]).toMatchObject({ texto: 'Faltan días', corte: 'controlado al 24/11' });
    const dic = { desde: '01/12/2026', hasta: '15/12/2026' };
    expect(uno([control('a', [op(dic), ventas(dic)])], '2026-12').situacion).toBe('listo');
  });

  it('un control del año que incluye el mes entero vale; uno a medias, no', () => {
    const anio = { desde: '01/01/2025', hasta: '31/12/2025' };
    const h = [control('a', [op(anio), ventas(anio)])];
    expect(uno(h, '2025-06')).toMatchObject({ situacion: 'listo', control: 'a' });
    const corto = { desde: '01/10/2026', hasta: '15/11/2026' };
    expect(uno([control('a', [op(corto), ventas(corto)])]).situacion).toBe('por_controlar');
  });

  it('el que está corriendo se ve en curso', () => {
    expect(uno([control('a', [op({ termino: false }), ventas({ termino: false })], 'en_curso')])).toMatchObject({ situacion: 'curso', control: 'a' });
  });

  it('ordena por lo que hay que hacer y después por nombre', () => {
    const h = [control('a', [op({ cliente: 'B' }), ventas({ cliente: 'B' }), op({ cliente: 'C', faltan: 1 })])];
    expect(tableroDelMes(h, ['A', 'B', 'C'], '2026-11', HOY).map((f) => f.cliente)).toEqual(['C', 'A', 'B']);
  });
});
