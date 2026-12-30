import { Component, ElementRef, computed, inject, signal, viewChild } from '@angular/core';
import { CuitPipe } from '../../core/cuit.pipe';
import { mensajeDeError } from '../../core/models';
import { ClientesStore } from '../../core/services/clientes.store';
import { COLORES_GRUPO, GruposStore } from '../../core/services/grupos.store';
import { ConfirmModal } from '../../core/ui/confirm-modal';
import { Icono } from '../../core/ui/icono';

const normalizar = (t: string) => t.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const cuantos = (n: number) => (n === 1 ? '1 cliente' : `${n} clientes`);
/** Cuántos nombres se ofrecen de un clic. */
const IDEAS = 4;

/** La ventana para crear o cambiar un grupo: a la izquierda se eligen los clientes y a la derecha se ve cómo queda. */
@Component({
  selector: 'app-editor-grupo',
  imports: [ConfirmModal, CuitPipe, Icono],
  host: { '[style.--g]': 'color()' },
  styles: `
    dialog { width: min(60rem, calc(100vw / var(--zoom) - 2rem)); border-radius: 14px; }
    dialog[open] { display: flex; flex-direction: column; overflow: hidden; }
    form { display: flex; flex-direction: column; min-height: 0; }
    header { display: flex; align-items: flex-start; gap: 1rem; padding: 1.2rem 1.5rem 1rem; }
    h2 { margin: 0; font-size: 1.3rem; font-weight: 700; }
    p { margin: 0; color: var(--color-suave); }
    .datos { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: end; gap: .7rem 1.5rem; padding: 0 1.5rem 1.1rem; }
    .datos .mf-campo { margin: 0; }
    fieldset { min-width: 0; margin: 0; padding: 0; border: 0; }
    legend { padding: 0; }
    .colores { display: flex; align-items: center; gap: .45rem; height: 2.6rem; }
    .colores label { display: grid; place-items: center; width: 1.8rem; height: 1.8rem; border-radius: 50%; background: var(--c); color: #fff; cursor: pointer; }
    .colores label:has(:checked) { box-shadow: 0 0 0 2px #fff, 0 0 0 4px var(--c); }
    .colores label:has(:focus-visible) { outline: 2px solid var(--color-texto); outline-offset: 5px; }
    .ideas { display: flex; gap: .45rem; grid-column: 1 / -1; }
    .ideas button { min-height: 2.1rem; padding: 0 .9rem; border: 1px dashed var(--color-borde-input); border-radius: 999px; background: #fff; color: var(--color-suave); font: inherit; font-size: .9rem; cursor: pointer; }
    .ideas button:hover { border-style: solid; border-color: var(--g); color: var(--color-texto); }
    .mal { margin: 0 1.5rem 1rem; color: var(--color-error-texto); font-weight: 600; }
    .grilla { display: grid; grid-template-columns: minmax(0, 1fr) 20rem; min-height: 0; height: min(30rem, calc(100vh / var(--zoom) - 21rem)); border-top: 1px solid var(--color-borde); }
    .elegir, aside { display: flex; flex-direction: column; min-width: 0; min-height: 0; }
    .barra { display: flex; align-items: center; gap: .8rem; padding: .9rem 1rem .7rem 1.5rem; }
    .barra .cl-buscar { flex: 1; margin: 0; }
    .barra .mf-input { width: 100%; }
    ul { flex: 1; min-height: 0; margin: 0; padding: 0 .7rem .75rem 1.1rem; overflow-y: auto; list-style: none; scrollbar-width: thin; }
    .elegir label.fila { display: flex; align-items: center; gap: .8rem; min-height: 3.4rem; padding: .3rem .7rem .3rem .9rem; border-radius: 10px; cursor: pointer; }
    .fila:hover { background: var(--color-panel-alt); }
    .fila.puesto { background: color-mix(in srgb, var(--g) 9%, #fff); }
    .fila:has(:focus-visible) { outline: 2px solid var(--g); outline-offset: -2px; }
    .fila b { display: block; overflow: hidden; font-weight: 600; text-overflow: ellipsis; white-space: nowrap; }
    small { color: var(--color-tenue); font-size: .86rem; }
    .marca { display: grid; place-items: center; flex: none; width: 1.8rem; height: 1.8rem; border: 1.5px solid #aab3c2; border-radius: 50%; color: var(--color-suave); }
    .puesto .marca { border-color: var(--g); background: var(--g); color: #fff; }
    .nada { padding: 2rem 1rem; color: var(--color-tenue); text-align: center; }
    aside { border-left: 1px solid var(--color-borde); background: var(--color-panel-alt); }
    .tapa { margin: 1rem 1rem .6rem; padding: .85rem 1rem; border-radius: 12px; background: var(--g); color: #fff; }
    .tapa b { display: block; font-size: 1.1rem; overflow-wrap: anywhere; }
    aside li:not(.nada) { display: flex; align-items: center; gap: .5rem; min-height: 2.5rem; }
    aside li span { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .mudan { margin: 0 1rem 1rem; padding: .6rem .8rem; border-radius: 9px; background: var(--color-aviso-suave); color: var(--color-aviso-texto); font-size: .9rem; }
    footer { display: flex; align-items: center; gap: .6rem; padding: .9rem 1.5rem; border-top: 1px solid var(--color-borde); }
    .mf-btn { display: inline-flex; align-items: center; gap: .45rem; }
    .guardar { background: var(--g); border-color: var(--g); }
  `,
  template: `
    <dialog #dialogo class="mf-dialogo" aria-labelledby="t-grupo" (mousedown)="alFondo($event)">
      <form (submit)="$event.preventDefault(); guardar()" autocomplete="off">
        <header>
          <div class="min-w-0 flex-1">
            <h2 id="t-grupo">{{ anterior() ? 'Editar grupo' : 'Nuevo grupo' }}</h2>
            <p>Para elegir a varios clientes juntos. Cada cliente va en un solo grupo.</p>
          </div>
          <button type="button" class="mf-icono-btn" (click)="cerrar()" aria-label="Cerrar"><app-icono nombre="cerrar" [tam]="18" /></button>
        </header>

        <div class="datos">
          <label class="mf-campo">
            <span>Nombre</span>
            <input #campoNombre class="mf-input" maxlength="30" placeholder="Ej.: Grupo 1" [value]="nombre()" (input)="nombre.set($any($event.target).value); error.set('')" (keydown.enter)="$event.preventDefault(); campoBuscar.focus()" />
          </label>
          <fieldset>
            <legend class="sr-only">Color</legend>
            <div class="colores">
              @for (c of colores; track c.valor) {
                <label [style.--c]="c.valor" [title]="c.nombre"><input type="radio" name="color-grupo" class="sr-only" [checked]="color() === c.valor" (change)="color.set(c.valor)" [attr.aria-label]="c.nombre" />@if (color() === c.valor) { <app-icono nombre="ok" [tam]="15" [trazo]="3" /> }</label>
              }
            </div>
          </fieldset>
          @if (!nombre().trim()) {
            <div class="ideas" role="group" aria-label="Ideas de nombre">
              @for (i of ideas(); track i) { <button type="button" (click)="nombre.set(i); error.set('')">{{ i }}</button> }
            </div>
          }
        </div>
        @if (error(); as e) { <p class="mal" role="alert">{{ e }}</p> }

        <div class="grilla">
          <div class="elegir">
            <div class="barra">
              <label class="cl-buscar">
                <app-icono nombre="buscar" [tam]="17" />
                <input #campoBuscar class="mf-input" type="search" placeholder="Buscar por nombre o CUIT" aria-label="Buscar cliente para el grupo" [value]="busqueda()" (input)="busqueda.set($any($event.target).value)" (keydown.enter)="alEnter($event)" />
              </label>
              @if (visibles().length > 1) { <button type="button" class="mf-btn mf-btn-suave" (click)="alternarVisibles()">{{ todosPuestos() ? 'Quitar' : 'Sumar' }} los {{ visibles().length }}</button> }
            </div>
            <ul aria-label="Clientes para el grupo">
              @for (c of visibles(); track c.nombre) {
                @let puesto = elegidos().has(c.nombre);
                @let otro = grupos.de(c.nombre);
                <li>
                  <label class="fila" [class.puesto]="puesto">
                    <input type="checkbox" class="sr-only" [checked]="puesto" (change)="alternar(c.nombre)" />
                    <span class="min-w-0 flex-1"><b [title]="c.nombre">{{ c.nombre }}</b><small>{{ c.arca.cuit_representado ? (c.arca.cuit_representado | cuit) : 'Sin CUIT' }}</small></span>
                    @if (otro && otro.nombre !== anterior()) { <small>{{ puesto ? 'Sale de' : 'Está en' }} «{{ otro.nombre }}»</small> }
                    <span class="marca" aria-hidden="true"><app-icono [nombre]="puesto ? 'ok' : 'mas'" [tam]="15" [trazo]="puesto ? 3 : 2" /></span>
                  </label>
                </li>
              } @empty { <li class="nada">Nadie coincide con «{{ busqueda() }}».</li> }
            </ul>
          </div>

          <aside aria-label="Cómo queda el grupo">
            <div class="tapa"><b>{{ nombre().trim() || 'Sin nombre todavía' }}</b><span role="status">{{ cuantos(dentro().length) }}</span></div>
            <ul>
              @for (c of dentro(); track c.nombre) {
                <li><span [title]="c.nombre">{{ c.nombre }}</span><button type="button" class="mf-icono-btn" (click)="alternar(c.nombre)" [attr.aria-label]="'Quitar a ' + c.nombre" title="Quitar"><app-icono nombre="cerrar" [tam]="14" /></button></li>
              } @empty { <li class="nada">Tocá un cliente de la lista para sumarlo.</li> }
            </ul>
            @if (mudan(); as n) { <p class="mudan">{{ n === 1 ? '1 cliente sale de su grupo actual' : n + ' clientes salen de su grupo actual' }} para entrar en este.</p> }
          </aside>
        </div>

        <footer>
          @if (anterior()) { <button type="button" class="mf-btn mf-btn-peligro" (click)="confirmando.set(true)" [disabled]="guardando()"><app-icono nombre="borrar" [tam]="16" /> Borrar grupo</button> }
          <span class="flex-1"></span>
          <button type="button" class="mf-btn mf-btn-suave" (click)="cerrar()">Cancelar</button>
          <button type="submit" class="mf-btn guardar" [disabled]="guardando()">{{ guardando() ? 'Guardando…' : (anterior() ? 'Guardar' : 'Crear') + (dentro().length ? ' con ' + cuantos(dentro().length) : ' grupo') }}</button>
        </footer>
      </form>
    </dialog>
    <app-confirm-modal [(abierto)]="confirmando" [titulo]="'¿Borrar el grupo «' + anterior() + '»?'" textoConfirmar="Borrar grupo" [peligro]="true" (confirmado)="borrar()">Los clientes no se borran: solo quedan sin grupo.</app-confirm-modal>
  `,
})
export class EditorGrupo {
  private readonly clientes = inject(ClientesStore);
  protected readonly grupos = inject(GruposStore);
  private readonly dialogo = viewChild.required<ElementRef<HTMLDialogElement>>('dialogo');
  private readonly campoNombre = viewChild.required<ElementRef<HTMLInputElement>>('campoNombre');

  protected readonly colores = COLORES_GRUPO;
  protected readonly cuantos = cuantos;
  /** El grupo que se está editando; vacío: uno nuevo. */
  protected readonly anterior = signal('');
  protected readonly nombre = signal('');
  protected readonly color = signal(COLORES_GRUPO[0].valor);
  protected readonly busqueda = signal('');
  protected readonly elegidos = signal<ReadonlySet<string>>(new Set());
  protected readonly guardando = signal(false);
  protected readonly confirmando = signal(false);
  protected readonly error = signal('');

  /** Primero los que no están en otro grupo: sumarlos no le saca nadie a nadie. */
  protected readonly visibles = computed(() => {
    const q = normalizar(this.busqueda().trim());
    const digitos = q.replace(/\D/g, '');
    const lista = this.clientes.lista().filter((c) => !q || normalizar(c.nombre).includes(q) || (digitos.length >= 3 && c.arca.cuit_representado.includes(digitos)));
    const ajeno = (nombre: string) => {
      const g = this.grupos.de(nombre);
      return !!g && g.nombre !== this.anterior();
    };
    return [...lista.filter((c) => !ajeno(c.nombre)), ...lista.filter((c) => ajeno(c.nombre))];
  });
  protected readonly dentro = computed(() => this.clientes.lista().filter((c) => this.elegidos().has(c.nombre)));
  /** Cuántos dejan otro grupo para venir a este. */
  protected readonly mudan = computed(
    () => this.dentro().filter((c) => (this.grupos.de(c.nombre)?.nombre ?? this.anterior()) !== this.anterior()).length,
  );
  /** «Grupo 1», «Grupo 2»…: los primeros números libres. */
  protected readonly ideas = computed(() => {
    const usados = new Set(this.grupos.lista().map((g) => normalizar(g.nombre)));
    return Array.from({ length: usados.size + IDEAS }, (_, i) => `Grupo ${i + 1}`).filter((n) => !usados.has(normalizar(n))).slice(0, IDEAS);
  });
  protected readonly todosPuestos = computed(() => this.visibles().every((c) => this.elegidos().has(c.nombre)));

  /** Un grupo nuevo, con esos clientes ya puestos. */
  crear(clientes: string[] = []): void {
    this.abrir('', clientes);
  }

  editar(nombre: string): void {
    this.abrir(nombre, this.grupos.lista().find((g) => g.nombre === nombre)?.clientes ?? []);
  }

  private abrir(anterior: string, clientes: string[]): void {
    const grupos = this.grupos.lista();
    this.anterior.set(anterior);
    this.nombre.set(anterior);
    this.elegidos.set(new Set(clientes));
    // Uno nuevo arranca con un color que no use nadie.
    this.color.set((grupos.find((g) => g.nombre === anterior)?.color ?? COLORES_GRUPO.find((c) => !grupos.some((g) => g.color === c.valor))?.valor) || COLORES_GRUPO[0].valor);
    this.busqueda.set('');
    this.error.set('');
    this.inicial = this.foto();
    this.dialogo().nativeElement.showModal();
    if (!anterior) this.campoNombre().nativeElement.focus();
  }

  /** Cómo estaba al abrir, para no perder cambios con un clic afuera. */
  private inicial = '';
  private foto(): string {
    return JSON.stringify([this.nombre().trim(), this.color(), [...this.elegidos()].sort()]);
  }

  protected alEnter(ev: Event): void {
    ev.preventDefault();
    const primero = this.visibles()[0];
    if (!primero || !this.busqueda().trim()) return;
    if (!this.elegidos().has(primero.nombre)) this.alternar(primero.nombre);
    this.busqueda.set('');
  }

  protected alternar(nombre: string): void {
    this.elegidos.update((antes) => {
      const s = new Set(antes);
      if (!s.delete(nombre)) s.add(nombre);
      return s;
    });
    this.error.set('');
  }

  protected alternarVisibles(): void {
    const sacar = this.todosPuestos();
    this.elegidos.update((antes) => {
      const s = new Set(antes);
      for (const c of this.visibles()) sacar ? s.delete(c.nombre) : s.add(c.nombre);
      return s;
    });
  }

  protected async guardar(): Promise<void> {
    const nombre = this.nombre().trim().replace(/\s+/g, ' ');
    if (!nombre) {
      this.error.set('Poné un nombre para el grupo.');
      this.campoNombre().nativeElement.focus();
      return;
    }
    if (!this.dentro().length) {
      this.error.set('Sumá al menos un cliente al grupo.');
      return;
    }
    await this.aplicar(nombre, this.dentro().map((c) => c.nombre));
  }

  protected async borrar(): Promise<void> {
    await this.aplicar(this.anterior(), []);
  }

  /** Si sale bien, cierra la ventana; si no, dice por qué sin perder lo elegido. */
  private async aplicar(nombre: string, clientes: string[]): Promise<void> {
    if (this.guardando()) return;
    this.guardando.set(true);
    this.error.set('');
    try {
      await this.grupos.guardar(nombre, clientes, this.color(), this.anterior());
      this.cerrar();
    } catch (e) {
      this.error.set(mensajeDeError(e, 'No se pudo guardar el grupo.'));
    } finally {
      this.guardando.set(false);
    }
  }

  protected cerrar(): void {
    this.dialogo().nativeElement.close();
  }

  /** Un clic afuera también lo cierra, salvo que haya algo sin guardar. */
  protected alFondo(ev: MouseEvent): void {
    if (ev.target === this.dialogo().nativeElement && this.foto() === this.inicial) this.cerrar();
  }
}
