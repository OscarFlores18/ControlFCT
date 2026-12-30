import { Component, inject } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { Avisos } from './core/ui';

/** El área Liquidación: su menú está en la barra de arriba (cabecera.ts). Sus estilos están en src/styles/liquidacion.css. */
@Component({
  selector: 'app-liquidacion-seccion',
  imports: [RouterOutlet],
  host: {
    class: 'liquidacion',
    // Un archivo soltado fuera de la zona no tiene que abrirse en el navegador.
    '(dragover)': 'evitar($event)',
    '(drop)': 'evitar($event)',
  },
  template: '<router-outlet />',
})
export class SeccionLiquidacion {
  /** Desde el arranque: avisa cuando se descarga un archivo. */
  protected readonly avisos = inject(Avisos);

  protected evitar(e: DragEvent): void {
    if (e.dataTransfer?.types.includes('Files')) e.preventDefault();
  }
}
