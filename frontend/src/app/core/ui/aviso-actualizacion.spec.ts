import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { ApiService } from '../services/api.service';
import { AvisoActualizacion } from './aviso-actualizacion';

const info = { actual: '1.5.5', ultima: '1.5.6', hay_nueva: true, notas: '', publicada: null, pagina: null, tamano: 0, puede_instalar: true };

async function abrirLaApp(): Promise<HTMLElement> {
  const f = TestBed.createComponent(AvisoActualizacion);
  await f.whenStable();
  f.autoDetectChanges();
  await f.whenStable();
  return f.nativeElement;
}

const tocar = async (el: HTMLElement, texto: string) => {
  [...el.querySelectorAll('button')].find((b) => b.textContent?.includes(texto))!.click();
  await new Promise((r) => setTimeout(r));
};

describe('aviso de versión nueva', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [{ provide: ApiService, useValue: { actualizacion: async () => info, estadoActualizacion: async () => ({ estado: 'inactivo', porcentaje: 0, mensaje: '' }) } }],
    });
  });

  it('«Más tarde» cierra el detalle, pero la pastilla queda y se puede volver a abrir', async () => {
    const el = await abrirLaApp();
    await tocar(el, 'Versión 1.5.6');
    expect(el.textContent).toContain('Actualizar ahora');
    await tocar(el, 'Más tarde');
    expect(el.textContent).not.toContain('Actualizar ahora');
    expect(el.querySelector('.act-pastilla')?.textContent).toContain('Versión 1.5.6');
    await tocar(el, 'Versión 1.5.6');
    expect(el.textContent).toContain('Actualizar ahora');
  });

  it('a quien ya había tocado «Más tarde» en una versión anterior también le aparece', async () => {
    globalThis.localStorage?.setItem('cf-actualizacion-pospuesta', '1.5.6');
    const el = await abrirLaApp();
    expect(el.querySelector('.act-pastilla')).not.toBeNull();
    globalThis.localStorage?.removeItem('cf-actualizacion-pospuesta');
  });
});
