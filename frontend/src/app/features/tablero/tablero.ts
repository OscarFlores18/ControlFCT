import { DatePipe } from '@angular/common';
import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { map } from 'rxjs';
import { nombreDelMes, rangoDelMes } from '../../core/fechas';
import { Reintento } from '../../core/reintento';
import { ClientesStore } from '../../core/services/clientes.store';
import { EjecucionStore } from '../../core/services/ejecucion.store';
import { GruposStore } from '../../core/services/grupos.store';
import { PerspectivaService } from '../../core/services/perspectiva.service';
import { Encabezado } from '../../core/ui/encabezado';
import { Icono, NombreIcono } from '../../core/ui/icono';
import { FilaTablero, Situacion, tableroDelMes } from './tablero-mes';

const mesDe = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
const correr = (mes: string, paso: number) => {
  const [a, m] = mes.split('-').map(Number);
  return mesDe(new Date(a, m - 1 + paso, 1));
};

/** Lo primero que se mira: cómo viene el mes de cada cliente y el botón para lo que sigue. */
@Component({
  selector: 'app-tablero',
  imports: [DatePipe, Encabezado, Icono, RouterLink],
  template: `
    <app-encabezado titulo="Tablero">
      <div class="tb-mes" role="group" aria-label="Mes" data-tour="tb-mes">
        <button type="button" class="tb-flecha" (click)="irAlMes(-1)" aria-label="Un mes antes" title="Un mes antes"><app-icono nombre="derecha" class="rotate-180" [tam]="20" [trazo]="2.4" /></button>
        <strong aria-live="polite">{{ nombreMes() }}</strong>
        <button type="button" class="tb-flecha" (click)="irAlMes(1)" [disabled]="mes() >= mesActual" aria-label="Un mes después" title="Un mes después"><app-icono nombre="derecha" [tam]="20" [trazo]="2.4" /></button>
      </div>
    </app-encabezado>

    @if (fallo()) {
      <div class="tb-card tb-vacio" role="alert">
        <strong>No se pudieron leer los controles</strong>
        <span>Sin eso no se sabe en qué quedó cada cliente.</span>
        <button type="button" class="mf-btn mt-1" (click)="cargar()">Probar de nuevo</button>
      </div>
    } @else if (!listo()) {
      <div class="tb-card tb-vacio" role="status">Cargando el mes…</div>
    } @else if (!clientes.lista().length) {
      <div class="tb-card tb-vacio">
        <strong>Todavía no cargaste clientes</strong>
        <span>Acá vas a ver cómo viene el mes de cada uno.</span>
        <a routerLink="/clientes" class="mf-btn mt-1">Cargar el primero</a>
      </div>
    } @else {
      <div class="tb-tarjetas" role="group" aria-label="Ver solo" data-tour="tb-resumen">
        @for (t of tarjetas(); track t.id) {
          <button type="button" class="tb-tarjeta" [attr.data-situacion]="t.id" [class.activo]="ver() === t.id" [attr.aria-pressed]="ver() === t.id" [disabled]="!t.n && ver() !== t.id"
            (click)="ver.set(ver() === t.id ? null : t.id)" [title]="ver() === t.id ? 'Volver a ver todos' : 'Ver solo estos'">
            <span class="tb-icono"><app-icono [nombre]="t.icono" [tam]="24" /></span>
            <b>{{ t.n }}</b><span>{{ t.nombre }}</span>
          </button>
        }
      </div>

      <section class="tb-card" aria-labelledby="t-tablero" data-tour="tb-lista">
        <header class="tb-cab">
          <h3 id="t-tablero">{{ titulo() }}</h3>
          @if (grupos.lista().length) {
            <div class="tb-grupos" role="group" aria-label="Grupos de clientes">
              @for (g of grupos.lista(); track g.nombre) {
                <button type="button" class="tb-chip" [class.activo]="grupo() === g.nombre" [style.--g]="g.color" [attr.aria-pressed]="grupo() === g.nombre" (click)="grupo.set(grupo() === g.nombre ? null : g.nombre)">{{ g.nombre }}</button>
              }
            </div>
          }
          @if (paraControlar(); as p) {
            <button type="button" class="mf-btn" (click)="controlar(p.filas)" [disabled]="!perspectiva.canEdit()" [attr.title]="perspectiva.motivoBloqueo()">{{ p.texto }}</button>
          }
        </header>

        <div class="tb-fila tb-titulos" aria-hidden="true"><span>Cliente</span><span>Compras</span><span>Ventas</span><span></span></div>
        <ul>
          @for (f of visibles(); track f.cliente) {
            <li class="tb-fila" [attr.data-situacion]="f.situacion">
              <span class="tb-quien">
                <strong [title]="f.cliente">{{ f.cliente }}</strong>
                <small>
                  @if (f.creada) { Controlado el {{ f.creada | date: 'd/M' }} } @else { Sin controles este mes }
                  @if (incompletos().has(f.cliente)) { · <a routerLink="/clientes" class="tb-datos">Faltan datos</a> }
                </small>
              </span>
              @for (c of f.celdas; track c.operacion) {
                @if (c.id) {
                  <a class="tb-celda" [attr.data-tipo]="c.tipo" [routerLink]="['/ejecuciones', c.id]" [title]="'Abrir el control de ' + c.operacion">
                    <span class="sr-only">{{ c.operacion }}: </span><span class="tb-punto" aria-hidden="true"></span>
                    <span class="min-w-0"><b>{{ c.texto }}</b>@if (c.corte) { <small>{{ c.corte }}</small> }</span>
                  </a>
                } @else {
                  <span class="tb-celda" [attr.data-tipo]="c.tipo" [title]="c.tipo === 'no_va' ? 'A este cliente nunca se le controló ' + c.operacion : ''">
                    <span class="sr-only">{{ c.operacion }}: </span><span class="tb-punto" aria-hidden="true"></span><b>{{ c.texto }}</b>
                  </span>
                }
              }
              <span class="tb-accion">
                @switch (f.situacion) {
                  @case ('pendiente') { <a class="mf-btn" [routerLink]="['/ejecuciones', f.control]" [attr.aria-label]="'Ver pendientes de ' + f.cliente">Ver pendientes</a> }
                  @case ('curso') { <a class="mf-btn mf-btn-suave" [routerLink]="['/ejecuciones', f.control]" [attr.aria-label]="'Ver avance de ' + f.cliente">Ver avance</a> }
                  @case ('listo') { <a class="mf-btn mf-btn-suave" [routerLink]="['/ejecuciones', f.control]" [attr.aria-label]="'Ver el control de ' + f.cliente">Ver control</a> }
                  @default {
                    <button type="button" class="mf-btn mf-btn-suave" (click)="controlar([f])" [disabled]="!perspectiva.canEdit()" [attr.title]="perspectiva.motivoBloqueo()" [attr.aria-label]="(f.creada ? 'Volver a controlar ' : 'Controlar ') + f.cliente">{{ f.creada ? 'Volver a controlar' : 'Controlar' }}</button>
                  }
                }
              </span>
            </li>
          } @empty {
            <li class="tb-vacio"><strong>No hay ninguno acá</strong><button type="button" class="mf-btn-link" (click)="verTodos()">Ver todos</button></li>
          }
        </ul>
      </section>
    }
  `,
  styles: `
    :host { display: flex; flex-direction: column; gap: 1rem; }
    .tb-mes { display: flex; align-items: center; gap: 0.4rem; }
    .tb-mes strong { min-width: 11rem; font-size: 1.15rem; text-align: center; }
    .tb-mes strong::first-letter { text-transform: uppercase; }
    .tb-flecha { display: grid; place-items: center; width: 2.75rem; height: 2.75rem; border: 1px solid var(--color-borde-input); border-radius: 10px; background: #fff; color: var(--color-acento-texto); cursor: pointer; }
    .tb-flecha:hover:not(:disabled) { border-color: var(--color-acento); background: var(--color-acento-fondo); }
    .tb-flecha:disabled { color: #b6bdc8; cursor: default; }

    [data-situacion] { --t: var(--color-tenue); --ts: #eef1f5; }
    [data-situacion='pendiente'] { --t: var(--color-error-texto); --ts: var(--color-error-suave); }
    [data-situacion='recontrolar'] { --t: var(--color-aviso-texto); --ts: var(--color-aviso-suave); }
    [data-situacion='listo'] { --t: var(--color-ok-texto); --ts: var(--color-ok-suave); }

    .tb-tarjetas { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 1rem; }
    .tb-tarjeta { display: grid; grid-template-columns: auto minmax(0, 1fr); align-items: center; column-gap: 1rem; padding: 1rem 1.15rem; border: 1px solid var(--color-borde); border-radius: 14px; background: #fff; color: inherit; font: inherit; text-align: left; cursor: pointer; }
    .tb-tarjeta:hover:not(:disabled) { border-color: var(--t); }
    .tb-tarjeta.activo { border-color: var(--t); background: var(--ts); box-shadow: inset 0 0 0 1px var(--t); }
    .tb-tarjeta:disabled { cursor: default; }
    .tb-tarjeta:disabled :is(b, .tb-icono) { color: #a3abb8; }
    .tb-icono { display: grid; grid-row: span 2; place-items: center; width: 3.1rem; height: 3.1rem; border-radius: 12px; background: var(--ts); color: var(--t); }
    .tb-tarjeta b { color: var(--t); font-size: 1.75rem; font-weight: 750; line-height: 1.1; font-variant-numeric: tabular-nums; }
    .tb-tarjeta > span:last-child { color: var(--color-suave); font-weight: 600; }

    .tb-card { overflow: hidden; border: 1px solid var(--color-borde); border-radius: 14px; background: #fff; }
    .tb-cab { display: flex; flex-wrap: wrap; align-items: center; gap: 0.6rem 1rem; min-height: 4.4rem; padding: 0.7rem 1.25rem; border-bottom: 1px solid var(--color-borde); }
    h3 { margin: 0; font-size: 1.05rem; font-weight: 650; }
    .tb-cab > .mf-btn { margin-left: auto; }
    .tb-grupos { display: flex; flex-wrap: wrap; gap: 0.45rem; }
    .tb-chip { display: inline-flex; align-items: center; gap: 0.5rem; min-height: 2.3rem; padding: 0 0.95rem; border: 1px solid var(--color-borde-input); border-radius: 999px; background: #fff; color: inherit; font: inherit; font-weight: 600; cursor: pointer; }
    .tb-chip::before { content: ''; width: 0.6rem; height: 0.6rem; border-radius: 50%; background: var(--g); }
    .tb-chip:hover { border-color: var(--g); }
    .tb-chip.activo { border-color: var(--g); background: var(--g); color: #fff; }
    .tb-chip.activo::before { background: #fff; }

    ul { margin: 0; padding: 0; list-style: none; }
    .tb-fila { display: grid; grid-template-columns: minmax(0, 1.5fr) minmax(0, 1fr) minmax(0, 1fr) 11.5rem; align-items: center; gap: 1rem; min-height: 4.4rem; padding: 0.45rem 1.25rem; border-bottom: 1px solid #edf0f4; }
    li.tb-fila:last-child { border-bottom: 0; }
    li.tb-fila:hover { background: var(--color-panel-alt); }
    .tb-titulos { min-height: 0; padding-block: 0.6rem; background: var(--color-panel-alt); color: var(--color-tenue); font-size: 0.88rem; font-weight: 600; }
    .tb-quien { min-width: 0; }
    .tb-quien strong { display: block; overflow: hidden; font-size: 1.05rem; font-weight: 600; text-overflow: ellipsis; white-space: nowrap; }
    .tb-fila small { display: block; color: var(--color-tenue); font-size: 0.88rem; }
    .tb-datos { color: var(--color-aviso-texto); font-weight: 600; }
    .tb-celda { display: flex; align-items: center; gap: 0.65rem; min-width: 0; min-height: 3rem; margin-left: -0.6rem; padding: 0.2rem 0.6rem; border-radius: 9px; --c: var(--color-tenue); --p: #b6bdc8; color: var(--c); line-height: 1.25; text-decoration: none; }
    a.tb-celda:hover { background: var(--color-acento-fondo); }
    a.tb-celda:hover b { text-decoration: underline; }
    .tb-celda b { font-weight: 600; }
    .tb-punto { flex: none; width: 0.7rem; height: 0.7rem; border-radius: 50%; background: var(--p); }
    [data-tipo='al_dia'] { --c: var(--color-ok-texto); --p: var(--color-ok); }
    [data-tipo='pendiente'] { --c: var(--color-error-texto); --p: var(--color-error); }
    [data-tipo='subido'] { --c: var(--color-aviso-texto); --p: var(--color-aviso); }
    [data-tipo='curso'] { --c: var(--color-acento-texto); --p: #22c55e; }
    [data-tipo='sin'] .tb-punto, [data-tipo='incompleto'] .tb-punto { background: none; box-shadow: inset 0 0 0 2px #98a2b1; }
    [data-tipo='no_va'] { --c: #7a8494; }
    [data-tipo='no_va'] b { font-weight: 400; }
    [data-tipo='no_va'] .tb-punto { height: 2px; border-radius: 0; }
    .tb-accion .mf-btn { justify-content: center; width: 100%; padding-inline: 0.5rem; white-space: nowrap; }
    .tb-vacio { display: flex; flex-direction: column; align-items: center; gap: 0.5rem; padding: 3rem 1rem; color: var(--color-tenue); text-align: center; }
    .tb-vacio strong { color: var(--color-texto); font-size: 1.05rem; }
    :is(.tb-flecha, .tb-tarjeta, .tb-chip, .tb-celda):focus-visible { outline: 2px solid var(--color-acento); outline-offset: 2px; }
    @media (max-width: 1099px) {
      .tb-tarjetas { gap: 0.6rem; }
      .tb-tarjeta { column-gap: 0.7rem; padding: 0.8rem; }
      .tb-fila { grid-template-columns: minmax(0, 1.2fr) minmax(0, 1fr) minmax(0, 1fr) 10.5rem; gap: 0.7rem; padding-inline: 0.9rem; }
    }
  `,
})
export class Tablero {
  protected readonly clientes = inject(ClientesStore);
  protected readonly grupos = inject(GruposStore);
  protected readonly perspectiva = inject(PerspectivaService);
  private readonly ejecucion = inject(EjecucionStore);
  private readonly router = inject(Router);
  private readonly ruta = inject(ActivatedRoute);

  protected readonly mesActual = mesDe(new Date());
  /** En la dirección, para volver al mismo mes con «atrás». De entrada, el mes anterior: el que se trabaja. */
  protected readonly mes = toSignal(
    this.ruta.queryParamMap.pipe(
      map((q) => {
        const m = q.get('mes') ?? '';
        return /^\d{4}-(0[1-9]|1[0-2])$/.test(m) && m <= this.mesActual ? m : correr(this.mesActual, -1);
      }),
    ),
    { requireSync: true },
  );
  protected readonly nombreMes = computed(() => nombreDelMes(this.mes()));

  /** null: todos. */
  protected readonly ver = signal<Situacion | null>(null);
  protected readonly grupo = signal<string | null>(null);

  protected readonly fallo = signal(false);
  private readonly leido = signal(false);
  protected readonly listo = computed(() => this.leido() && this.clientes.cargado());

  protected readonly incompletos = computed(() => new Set(this.clientes.lista().filter((c) => c.faltantes.length).map((c) => c.nombre)));
  private readonly filas = computed(() => {
    const g = this.grupos.lista().find((x) => x.nombre === this.grupo());
    const nombres = this.clientes.lista().map((c) => c.nombre);
    return tableroDelMes(this.ejecucion.historial(), g ? nombres.filter((n) => g.clientes.includes(n)) : nombres, this.mes());
  });
  protected readonly visibles = computed(() => this.filas().filter((f) => !this.ver() || f.situacion === this.ver()));

  protected readonly tarjetas = computed(() =>
    (
      [
        ['pendiente', 'Con pendientes', 'alerta'],
        ['recontrolar', 'Subidos, falta confirmar', 'repetir'],
        ['por_controlar', 'Por controlar', 'reloj'],
        ['listo', 'Listos', 'okCirculo'],
      ] as [Situacion, string, NombreIcono][]
    ).map(([id, nombre, icono]) => ({ id, nombre, icono, n: this.filas().filter((f) => f.situacion === id).length })),
  );

  protected readonly titulo = computed(() => {
    const n = this.filas().length;
    const listos = this.filas().filter((f) => f.situacion === 'listo').length;
    return n && listos === n ? 'Todo listo este mes' : `${listos} de ${n} ${n === 1 ? 'cliente listo' : 'clientes listos'}`;
  });

  /** El botón de arriba: todos los que faltan controlar, o los que hay que confirmar si se están viendo esos. */
  protected readonly paraControlar = computed(() => {
    const confirmar = this.ver() === 'recontrolar';
    if (this.ver() && !confirmar && this.ver() !== 'por_controlar') return null;
    const filas = this.filas().filter((f) => f.situacion === (confirmar ? 'recontrolar' : 'por_controlar'));
    if (filas.length < 2) return null;
    return { filas, texto: confirmar ? `Volver a controlar los ${filas.length}` : `Controlar los ${filas.length} que faltan` };
  });

  constructor() {
    void this.cargar();
    // Un grupo que se borró en otra pantalla no deja la lista vacía.
    effect(() => {
      const g = this.grupo();
      if (g && !this.grupos.lista().some((x) => x.nombre === g)) untracked(() => this.grupo.set(null));
    });
  }

  protected async cargar(): Promise<void> {
    this.fallo.set(false);
    const [ok] = await Promise.all([this.ejecucion.cargarHistorial(), this.clientes.cargar(true), this.grupos.cargar()]);
    this.leido.set(ok);
    this.fallo.set(!ok || !this.clientes.cargado());
  }

  protected irAlMes(paso: -1 | 1): void {
    void this.router.navigate([], { relativeTo: this.ruta, queryParams: { mes: correr(this.mes(), paso) }, replaceUrl: true });
  }

  protected verTodos(): void {
    this.ver.set(null);
    this.grupo.set(null);
  }

  /** Lleva a Controles con esos clientes, el mes y las operaciones ya puestos. */
  protected controlar(filas: readonly FilaTablero[]): void {
    const rango = rangoDelMes(this.mes());
    if (!rango || !this.perspectiva.canEdit()) return;
    const pide = (op: 'Compras' | 'Ventas') => filas.some((f) => f.controlar.includes(op));
    const reintento: Reintento = {
      clientes: filas.map((f) => f.cliente),
      ...rango,
      ventas: pide('Ventas'),
      compras: pide('Compras'),
      creada: '',
      desdeTablero: true,
      trasSubir: filas.every((f) => f.situacion === 'recontrolar'),
    };
    void this.router.navigate(['/control'], { state: { reintento } });
  }
}
