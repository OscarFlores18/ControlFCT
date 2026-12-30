import { Component, input } from '@angular/core';

/** El logo de Control de Facturas: la factura con el tilde verde del ícono de la app, en el trazo de `app-icono`. */
@Component({
  selector: 'app-logo',
  host: { 'aria-hidden': 'true', style: 'display:inline-flex;flex-shrink:0' },
  template: `
    <svg viewBox="0 0 48 48" [attr.width]="tam()" [attr.height]="tam()" fill="none" stroke="#fff" stroke-width="2.7" stroke-linecap="round" stroke-linejoin="round">
      <rect width="48" height="48" rx="11.5" fill="#1c55c4" stroke="none" />
      <path d="M27 9H15.5a3 3 0 0 0-3 3v23a3 3 0 0 0 3 3H33a3 3 0 0 0 3-3V18z" />
      <path d="M27 9v6a3 3 0 0 0 3 3h6" />
      <path d="M18.5 24.5h9M18.5 31h5" />
      <circle cx="34.5" cy="34.5" r="9.6" fill="#16a34a" stroke="#1c55c4" stroke-width="2.6" />
      <path d="m30.3 34.8 3 3 5.4-6" />
    </svg>
  `,
})
export class Logo {
  readonly tam = input(42);
}
