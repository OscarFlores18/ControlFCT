import { HttpClient } from '@angular/common/http';
import { Component, ElementRef, computed, inject, signal, viewChild } from '@angular/core';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../../environments/environment';
import { Area, NOMBRE_AREA, SECCIONES, areaDe } from '../secciones';
import { ClientesStore } from '../services/clientes.store';
import { EntornoService } from '../services/entorno.service';
import { PerspectivaService } from '../services/perspectiva.service';
import { formatearCuit } from '../cuit.pipe';
import { Avatar } from './avatar';
import { Icono, NombreIcono } from './icono';

/** Sin tildes ni mayúsculas: «gimenez» encuentra a «Giménez». */
const normalizar = (t: string) => t.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

interface Hallado {
  id: string;
  nombre: string;
  detalle: string;
  area: Area;
  /** Las pantallas llevan ícono; los clientes, sus iniciales. */
  icono?: NombreIcono;
  ruta: string;
  parametros?: Record<string, string>;
}

/** Ctrl + K desde cualquier pantalla: se escribe un cliente, un CUIT o una sección y se va directo. */
@Component({
  selector: 'app-buscador',
  imports: [Avatar, Icono],
  host: { '(document:keydown)': 'atajo($event)' },
  styles: `
    dialog { width: min(36rem, calc(100vw / var(--zoom) - 2rem)); max-height: calc(100dvh / var(--zoom) - 3rem); margin: min(12vh, 7rem) auto auto; padding: 0; border: 0; border-radius: 18px; background: #fff; color: var(--color-texto); box-shadow: 0 24px 48px -12px rgb(15 23 42 / 0.25); }
    dialog::backdrop { background: rgb(17 24 39 / 0.45); }
    dialog[open] { display: flex; flex-direction: column; overflow: hidden; }
    .campo { display: flex; align-items: center; gap: 0.75rem; padding: 0 1.15rem; border-bottom: 1px solid var(--color-borde); color: var(--color-tenue); }
    input { flex: 1; min-width: 0; height: 3.5rem; border: 0; outline: 0; background: none; color: var(--color-texto); font: inherit; font-size: 1.05rem; }
    kbd { padding: 0 0.4em; border: 1px solid var(--color-borde-input); border-bottom-width: 2px; border-radius: 6px; font: 600 0.72rem/1.5 var(--font-sans); color: var(--color-suave); }
    ul { margin: 0; padding: 0.5rem; list-style: none; max-height: 24rem; overflow-y: auto; }
    li { display: flex; align-items: center; gap: 0.8rem; padding: 0.55rem 0.7rem; border-radius: 8px; cursor: pointer; }
    li[aria-selected='true'] { background: var(--color-acento-fondo); }
    b { display: block; overflow: hidden; font-weight: 600; text-overflow: ellipsis; white-space: nowrap; }
    small { display: block; color: var(--color-suave); font-size: 0.84rem; }
    .pantalla { display: grid; flex: none; place-items: center; width: 2.25rem; height: 2.25rem; border-radius: 10px; background: #14264a; color: #fff; }
    .pantalla[data-area='liquidacion'] { background: #0d4450; }
    .area { flex: none; font-size: 0.78rem; }
    .nada { margin: 0; padding: 1.75rem; text-align: center; color: var(--color-suave); }
    @media (max-width: 480px) { .area { display: none; } }
  `,
  template: `
    <dialog #dialogo aria-label="Buscar" (click)="$event.target === dialogo && dialogo.close()">
      <label class="campo">
        <app-icono nombre="buscar" [tam]="19" />
        <input #campo type="text" role="combobox" [attr.aria-expanded]="hallados().length > 0" aria-controls="buscador-lista" autocomplete="off" spellcheck="false"
          placeholder="Cliente, CUIT o sección" aria-label="Cliente, CUIT o sección" [attr.aria-activedescendant]="hallados().length ? 'buscador-' + marcado() : null"
          [value]="texto()" (input)="texto.set($any($event.target).value); marcado.set(0)" (keydown)="tecla($event)" />
        <kbd>Esc</kbd>
      </label>
      @if (hallados().length) {
        <ul id="buscador-lista" role="listbox" aria-label="Resultados">
          @for (h of hallados(); track h.id; let i = $index) {
            <li role="option" [id]="'buscador-' + i" [attr.aria-selected]="i === marcado()" (pointermove)="marcado.set(i)" (click)="ir(h)">
              @if (h.icono) {
                <span class="pantalla" [attr.data-area]="h.area"><app-icono [nombre]="h.icono" [tam]="18" /></span>
              } @else {
                <app-avatar [nombre]="h.nombre" />
              }
              <span class="min-w-0 flex-1"><b>{{ h.nombre }}</b><small>{{ h.detalle }}</small></span>
              @if (h.icono) { <small class="area">{{ nombreArea[h.area] }}</small> }
            </li>
          }
        </ul>
      } @else {
        <p class="nada">No hay ningún cliente ni sección con ese nombre.</p>
      }
    </dialog>
  `,
})
export class Buscador {
  private readonly clientes = inject(ClientesStore);
  private readonly entorno = inject(EntornoService);
  private readonly perspectiva = inject(PerspectivaService);
  private readonly router = inject(Router);
  private readonly http = inject(HttpClient);
  private readonly dialogo = viewChild.required<ElementRef<HTMLDialogElement>>('dialogo');
  private readonly campo = viewChild.required<ElementRef<HTMLInputElement>>('campo');

  protected readonly nombreArea = NOMBRE_AREA;
  protected readonly texto = signal('');
  protected readonly marcado = signal(0);
  /** Desde dónde se abrió: lo de esa área sale primero. */
  private readonly area = signal<Area>('control');

  private readonly pantallas = computed<Hallado[]>(() => {
    const areas: Area[] = !this.entorno.enEstaPc() ? ['control'] : this.area() === 'liquidacion' ? ['liquidacion', 'control'] : ['control', 'liquidacion'];
    return areas.flatMap((area) =>
      SECCIONES[area]
        .filter((s) => !s.soloTotal || this.perspectiva.canEdit())
        .map((s) => ({ id: s.ruta, nombre: s.nombre, detalle: s.detalle, area, icono: s.icono, ruta: s.ruta })),
    );
  });

  /** Liquidación tiene su propia lista de clientes: se trae al abrir el buscador ahí. */
  private readonly deLiquidacion = signal<{ id: string; nombre: string; cuit: string }[]>([]);

  /** Los clientes del área en la que se está: en Control abre su ficha; en Liquidación, su mes. */
  private readonly fichas = computed<Hallado[]>(() => {
    const ficha = (nombre: string, cuit: string, area: Area, ruta: string, parametros: Record<string, string>): Hallado => ({
      id: `cliente-${ruta}-${nombre}-${cuit}`,
      nombre,
      detalle: cuit ? formatearCuit(cuit) : 'Sin CUIT',
      area,
      ruta,
      parametros,
    });
    return this.area() === 'liquidacion'
      ? this.deLiquidacion().map((c) => ficha(c.nombre, c.cuit, 'liquidacion', '/liquidacion/liquidaciones', { cliente: c.id }))
      : this.clientes.lista().map((c) => ficha(c.nombre, c.arca.cuit_representado, 'control', '/clientes', { buscar: c.nombre }));
  });

  protected readonly hallados = computed(() => {
    const q = normalizar(this.texto().trim());
    if (!q) return [...this.pantallas(), ...this.fichas()].slice(0, 40);
    const digitos = /^[\d\s.-]+$/.test(q) ? q.replace(/\D/g, '') : '';
    const coincide = (h: Hallado) => normalizar(h.nombre).includes(q) || (!!digitos && h.detalle.replace(/\D/g, '').includes(digitos));
    return [...this.fichas().filter(coincide), ...this.pantallas().filter((p) => coincide(p) || normalizar(p.detalle).includes(q))].slice(0, 40);
  });

  abrir(): void {
    const d = this.dialogo().nativeElement;
    if (d.open) return;
    this.area.set(areaDe(this.router.url) ?? 'control');
    this.texto.set('');
    this.marcado.set(0);
    if (this.area() === 'liquidacion') void this.traerDeLiquidacion();
    else void this.clientes.cargar();
    d.showModal();
    this.campo().nativeElement.focus();
  }

  private async traerDeLiquidacion(): Promise<void> {
    try {
      const r = await firstValueFrom(this.http.get<{ clientes: { id: string; nombre: string; cuit: string }[] }>(`${environment.apiUrl}/liquidacion/clientes`));
      this.deLiquidacion.set(r.clientes);
    } catch {
      // Sin la lista quedan las secciones; la pantalla de Liquidación ya avisa el error.
    }
  }

  protected atajo(ev: KeyboardEvent): void {
    if (!(ev.ctrlKey || ev.metaKey) || ev.shiftKey || ev.altKey || ev.key.toLowerCase() !== 'k') return;
    ev.preventDefault();
    // Con otra ventana abierta no se la tapa.
    if (!document.querySelector('dialog[open], .swal2-container')) this.abrir();
  }

  protected tecla(ev: KeyboardEvent): void {
    const n = this.hallados().length;
    if (!n) return;
    if (ev.key === 'Enter') {
      ev.preventDefault();
      return this.ir(this.hallados()[this.marcado()]);
    }
    const paso = ev.key === 'ArrowDown' ? 1 : ev.key === 'ArrowUp' ? -1 : 0;
    if (!paso) return;
    ev.preventDefault();
    this.marcado.update((i) => (i + paso + n) % n);
    document.getElementById(`buscador-${this.marcado()}`)?.scrollIntoView({ block: 'nearest' });
  }

  protected ir(h: Hallado): void {
    this.dialogo().nativeElement.close();
    void this.router.navigate([h.ruta], { queryParams: h.parametros });
  }
}
