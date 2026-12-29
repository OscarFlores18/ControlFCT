import { Component, inject } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { Avisos } from './core/ui';

/** El apartado Liquidación: su menú y, abajo, la pantalla elegida. Sus estilos están en src/styles-liquidacion.css. */
@Component({
  selector: 'app-liquidacion-seccion',
  imports: [RouterLink, RouterLinkActive, RouterOutlet],
  host: {
    class: 'liquidacion',
    // Un archivo soltado fuera de la zona no tiene que abrirse en el navegador.
    '(dragover)': 'evitar($event)',
    '(drop)': 'evitar($event)',
  },
  template: `
    <nav class="ls-menu" aria-label="Secciones de Liquidación">
      @for (s of secciones; track s.ruta) {
        <a [routerLink]="s.ruta" routerLinkActive="activo" ariaCurrentWhenActive="page">{{ s.nombre }}</a>
      }
    </nav>
    <router-outlet />
  `,
})
export class SeccionLiquidacion {
  /** Desde el arranque: avisa cuando se descarga un archivo. */
  protected readonly avisos = inject(Avisos);
  protected readonly secciones = [
    { ruta: '/liquidacion/liquidaciones', nombre: 'Liquidaciones' },
    { ruta: '/liquidacion/proyecciones', nombre: 'Proyecciones de IVA' },
    { ruta: '/liquidacion/provision', nombre: 'Provisión de IIBB' },
    { ruta: '/liquidacion/deducciones', nombre: 'Deducciones ARCA' },
    { ruta: '/liquidacion/clientes', nombre: 'Clientes y claves' },
  ];

  protected evitar(e: DragEvent): void {
    if (e.dataTransfer?.types.includes('Files')) e.preventDefault();
  }
}
