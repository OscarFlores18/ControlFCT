import { Component, inject, output, signal } from '@angular/core';
import { mensajeDeError } from '../../core/models';
import { ApiService } from '../../core/services/api.service';
import { PerspectivaService } from '../../core/services/perspectiva.service';
import { Icono } from '../../core/ui/icono';

/** El usuario de Xubio con el que el bot importa lo que la API no acepta. */
@Component({
  selector: 'app-usuario-bot',
  imports: [Icono],
  host: { class: 'block' },
  template: `
    <section class="cl-card cl-json" aria-labelledby="t-bot-xubio">
      <header class="cl-json-cab">
        <h2 id="t-bot-xubio">Usuario de Xubio</h2>
        <button type="button" class="mf-icono-btn" (click)="cerrar.emit()" aria-label="Cerrar"><app-icono nombre="cerrar" /></button>
      </header>
      <p class="mf-ayuda m-0">Con este usuario la app carga lo que la API no acepta: tiques, moneda extranjera, extractos, despachos y liquidaciones. Es uno solo para todos los clientes y tiene que poder entrar a sus empresas.</p>
      <form class="flex flex-col gap-3" (submit)="$event.preventDefault(); guardar()">
        <input class="mf-input" type="email" autocomplete="off" placeholder="Email de Xubio" aria-label="Email de Xubio"
          [value]="usuario()" (input)="usuario.set($any($event.target).value)" [disabled]="!perspectiva.editaClientes()" />
        <input class="mf-input" type="password" autocomplete="new-password" aria-label="Contraseña de Xubio"
          [placeholder]="guardado() ? 'Contraseña guardada' : 'Contraseña'"
          [value]="clave()" (input)="clave.set($any($event.target).value)" [disabled]="!perspectiva.editaClientes()" />
        @if (error(); as e) { <p class="mf-ayuda m-0 text-red-600" role="alert">{{ e }}</p> }
        @if (listo()) { <p class="mf-ayuda m-0" role="status">Guardado. La contraseña queda cifrada.</p> }
        <button type="submit" class="mf-btn" [disabled]="!usuario().trim() || !clave() || guardando() || !perspectiva.editaClientes()">
          {{ guardando() ? 'Guardando…' : 'Guardar' }}
        </button>
      </form>
    </section>
  `,
})
export class UsuarioBot {
  private readonly api = inject(ApiService);
  readonly cerrar = output<void>();
  protected readonly perspectiva = inject(PerspectivaService);
  protected readonly usuario = signal('');
  protected readonly clave = signal('');
  protected readonly guardado = signal(false);
  protected readonly guardando = signal(false);
  protected readonly listo = signal(false);
  protected readonly error = signal<string | null>(null);

  constructor() {
    void this.api.ajustes().then(
      ({ xubio }) => {
        this.usuario.set(xubio.usuario);
        this.guardado.set(xubio.tiene_clave);
      },
      () => undefined,
    );
  }

  protected async guardar(): Promise<void> {
    this.guardando.set(true);
    this.listo.set(false);
    this.error.set(null);
    try {
      await this.api.guardarUsuarioXubio(this.usuario().trim(), this.clave());
      this.clave.set('');
      this.guardado.set(true);
      this.listo.set(true);
    } catch (e) {
      this.error.set(mensajeDeError(e, 'No se pudo guardar.'));
    } finally {
      this.guardando.set(false);
    }
  }
}
