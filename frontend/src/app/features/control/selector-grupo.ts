import { Component, computed, inject, input, output, signal } from '@angular/core';
import { mensajeDeError } from '../../core/models';
import { GruposStore } from '../../core/services/grupos.store';
import { ToastService } from '../../core/ui/toast';

/** El desplegable con el grupo de un cliente: al elegir otro, se guarda en el momento. */
@Component({
  selector: 'app-selector-grupo',
  host: { '[class.con]': '!!grupo()', '[class.guardando]': 'guardando()', '[style.--g]': 'grupo()?.color ?? null' },
  styles: `
    :host { position: relative; display: inline-flex; align-items: center; flex: none; width: 10.5rem; border: 1px solid var(--color-borde); border-radius: 999px; background: #fff; color: var(--color-tenue); font-size: 0.88rem; }
    :host::before { content: ''; position: absolute; left: 0.75rem; width: 0.6rem; height: 0.6rem; border-radius: 50%; background: var(--g, #cbd5e1); pointer-events: none; }
    :host::after { content: ''; position: absolute; right: 0.75rem; border: 0.27rem solid transparent; border-top: 0.38rem solid #8a919c; border-bottom: 0; pointer-events: none; }
    :host(.con) { border-color: color-mix(in srgb, var(--g) 25%, #fff); background: color-mix(in srgb, var(--g) 10%, #fff); color: var(--color-texto); }
    :host(:hover) { border-color: var(--g, var(--color-borde-input)); }
    :host(:focus-within) { border-color: var(--g, #475569); box-shadow: 0 0 0 1px var(--g, #475569); }
    :host(.guardando) { opacity: 0.6; }
    select { appearance: none; width: 100%; min-width: 0; height: 2.2rem; padding: 0 1.75rem; border: 0; border-radius: 999px; outline: 0; background: none; color: inherit; font: inherit; font-weight: 600; text-overflow: ellipsis; cursor: pointer; }
    option { background: #fff; color: var(--color-texto); font-weight: 400; }
  `,
  template: `
    <select [disabled]="guardando()" (change)="cambiar($any($event.target))" [attr.aria-label]="'Grupo de ' + cliente()" [title]="grupo()?.nombre || 'Sin grupo'">
      <option value="" [selected]="!grupo()">Sin grupo</option>
      @for (g of store.lista(); track g.nombre) { <option [value]="g.nombre" [selected]="grupo()?.nombre === g.nombre">{{ g.nombre }}</option> }
      <option [value]="NUEVO">+ Nuevo grupo…</option>
    </select>
  `,
})
export class SelectorGrupo {
  protected readonly store = inject(GruposStore);
  private readonly toast = inject(ToastService);

  /** El nombre del cliente. */
  readonly cliente = input.required<string>();
  /** Eligieron «+ Nuevo grupo…»: la pantalla abre su editor con este cliente. */
  readonly nuevo = output<void>();

  /** Un nombre guardado no puede tener saltos de línea. */
  protected readonly NUEVO = '\n';
  protected readonly guardando = signal(false);
  protected readonly grupo = computed(() => this.store.de(this.cliente()));

  protected async cambiar(lista: HTMLSelectElement): Promise<void> {
    const destino = lista.value;
    const volver = () => (lista.value = this.grupo()?.nombre ?? '');
    if (destino === this.NUEVO) {
      volver();
      this.nuevo.emit();
      return;
    }
    this.guardando.set(true);
    try {
      await this.store.mover(this.cliente(), destino || null);
    } catch (e) {
      volver();
      this.toast.error('No se pudo cambiar el grupo', mensajeDeError(e));
    } finally {
      this.guardando.set(false);
    }
  }
}
