import { Component, computed, effect, inject, input, output, viewChild } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterLink, RouterLinkActive } from '@angular/router';
import { filter, map } from 'rxjs';
import { Area, ICONO_AREA, NOMBRE_AREA, SECCIONES, areaDe } from './core/secciones';
import { ActividadService } from './core/services/actividad.service';
import { ClientesStore } from './core/services/clientes.store';
import { EjecucionStore } from './core/services/ejecucion.store';
import { EntornoService } from './core/services/entorno.service';
import { LecturaEnCursoService } from './core/services/lectura-en-curso.service';
import { PerspectivaService } from './core/services/perspectiva.service';
import { SesionService } from './core/services/sesion.service';
import { AvisoActualizacion } from './core/ui/aviso-actualizacion';
import { Buscador } from './core/ui/buscador';
import { Icono } from './core/ui/icono';
import { Logo } from './core/ui/logo';
import { RecorridoService } from './core/ui/recorrido.service';

/**
 * La barra de arriba, en una sola fila (en el celular las secciones van abajo).
 * Muestra solo las secciones del área en la que se está; el botón de la derecha
 * pasa a la otra. Sus estilos: «Encabezado» en styles/general.css.
 */
@Component({
  selector: 'app-cabecera',
  imports: [AvisoActualizacion, Buscador, Icono, Logo, RouterLink, RouterLinkActive],
  host: { class: 'cf-header', role: 'banner' },
  template: `
    <a class="cf-marca" [routerLink]="entorno.enEstaPc() ? '/inicio' : '/'" [attr.aria-label]="nombre() + ', ir al inicio'" [title]="'Ir al inicio' + (version() ? ' · versión ' + version() : '')">
      @if (area() === 'liquidacion') { <span class="cf-marca-logo"><app-icono [nombre]="iconoLiquidacion" [tam]="22" [trazo]="2.3" /></span> }
      @else { <app-logo [tam]="44" /> }
      <span class="cf-marca-titulo">{{ nombre() }}@if (version()) { <small class="cf-version">Versión {{ version() }}</small> }</span>
    </a>

    @if (area(); as a) {
      <nav class="cf-nav" [attr.aria-label]="'Secciones de ' + nombre()">
        @for (s of secciones(); track s.ruta) {
          <a class="cf-tab" [routerLink]="s.ruta" routerLinkActive="activo" ariaCurrentWhenActive="page">
            <app-icono [nombre]="s.icono" [tam]="20" /><span>{{ s.nombre }}</span>
            @if (haciendo(s.ruta); as h) { <span class="cf-vivo" [title]="h"><span class="cf-luz" aria-hidden="true"></span><span class="sr-only">{{ h }}</span></span> }
            @switch (s.ruta) {
              @case ('/pasar-a-excel') {
                @if (lectura.leyendo()) {
                  <!-- Ya lo dice la luz verde -->
                } @else if (lectura.resultado() === 'listo') {
                  <span class="cf-tab-badge cf-tab-ok" title="Terminó de leer: entrá para revisarlo">Listo</span>
                } @else if (lectura.resultado() === 'error') {
                  <span class="cf-tab-badge cf-tab-error" title="No se pudo leer: entrá para ver por qué">No se leyó</span>
                }
              }
              @case ('/clientes') {
                @if (clientes.lista().length) { <span class="cf-tab-badge cf-tab-num" [title]="clientes.incompletos() + ' con datos incompletos'">{{ clientes.lista().length }}</span> }
              }
            }
          </a>
        }
      </nav>
    }

    <div class="cf-acciones">
      <app-aviso-actualizacion />
      @if (area()) {
        <button type="button" class="cf-accion" data-tour="ayuda-recorrido" (click)="verRecorrido()" aria-label="Guía: cómo se usa esta pantalla" title="Guía: te muestro paso a paso cómo se usa esta pantalla">
          <app-icono nombre="ayuda" [tam]="18" /><span class="cf-texto-guia">Guía</span>
        </button>
      }
      <button type="button" class="cf-accion" (click)="buscador().abrir()" aria-label="Buscar" title="Buscar un cliente o una sección (Ctrl + K)">
        <app-icono nombre="buscar" [tam]="18" /><span class="cf-texto-buscar">Buscar</span>
      </button>
      @if (entorno.enEstaPc() && otra(); as o) {
        <button type="button" class="cf-cambio" [attr.data-area]="o" (click)="cambiar(o)" [attr.aria-label]="'Pasar a ' + nombres[o]" [title]="'Pasar a ' + nombres[o]">
          <app-icono nombre="cambiar" [tam]="18" /><span>{{ o === 'control' ? 'Control' : 'Liquidación' }}</span>
        </button>
      }
      @if (sesion.conectado() && sesion.usuario(); as u) {
        @if (sesion.administra()) { <a routerLink="/usuarios" routerLinkActive="activo" class="cf-accion"><app-icono nombre="persona" [tam]="17" /><span>Usuarios</span></a> }
        <span class="cf-usuario" [title]="u.nivel_nombre ?? ''">{{ u.nombre }}{{ u.nivel_nombre && u.nivel_nombre !== u.nombre ? ' · ' + u.nivel_nombre : '' }}</span>
        <button type="button" class="cf-accion" (click)="sesion.salir()">Salir</button>
      }
      @if (perspectiva.vistasActivas) {
        <span class="cf-usuario" [title]="perspectiva.canEdit() ? 'Puede usar todas las acciones' : 'Ve todo y descarga; el resto de las acciones está bloqueado'">Vista: {{ perspectiva.nombre() }}</span>
        @if (perspectiva.puedeAccesoTotal()) { <button type="button" class="cf-accion" (click)="cambiarPerfil.emit()">Cambiar perfil</button> }
      }
    </div>

    <app-buscador />
  `,
})
export class Cabecera {
  protected readonly entorno = inject(EntornoService);
  protected readonly sesion = inject(SesionService);
  protected readonly ejecucion = inject(EjecucionStore);
  protected readonly clientes = inject(ClientesStore);
  protected readonly lectura = inject(LecturaEnCursoService);
  protected readonly perspectiva = inject(PerspectivaService);
  private readonly actividad = inject(ActividadService);
  private readonly recorrido = inject(RecorridoService);
  private readonly router = inject(Router);

  readonly version = input('');
  readonly cambiarPerfil = output<void>();
  protected readonly buscador = viewChild.required(Buscador);

  protected readonly nombres = NOMBRE_AREA;
  protected readonly iconoLiquidacion = ICONO_AREA.liquidacion;

  private readonly url = toSignal(
    this.router.events.pipe(
      filter((e): e is NavigationEnd => e instanceof NavigationEnd),
      map((e) => e.urlAfterRedirects),
    ),
    { initialValue: this.router.url },
  );
  /** null en la portada. */
  protected readonly area = computed(() => areaDe(this.url()));
  protected readonly otra = computed<Area | null>(() => (this.area() === null ? null : this.area() === 'control' ? 'liquidacion' : 'control'));
  protected readonly nombre = computed(() => NOMBRE_AREA[this.area() ?? 'control']);
  protected readonly secciones = computed(() => SECCIONES[this.area() ?? 'control'].filter((s) => !s.soloTotal || this.perspectiva.canEdit()));

  /** Dónde se estaba en cada área: al volver, se vuelve ahí. */
  private readonly ultima: Partial<Record<Area, string>> = {};

  constructor() {
    // El tono de toda la app (también de las ventanas) sigue al área: ver styles/general.css.
    effect(() => {
      const area = this.area();
      if (area) this.ultima[area] = this.url();
      document.documentElement.dataset['area'] = area ?? 'control';
    });
  }

  /** Lo que está trabajando en esa sección, para su puntito verde (null: nada). */
  protected haciendo(ruta: string): string | null {
    if (ruta === '/ejecuciones' && this.ejecucion.hayActiva()) return 'Hay un control en curso';
    if (ruta === '/control' && this.ejecucion.enviando()) return 'Iniciando el control';
    if (ruta === '/pasar-a-excel' && this.lectura.leyendo()) return 'Está leyendo: podés seguir en otra pantalla';
    return this.actividad.en(ruta);
  }

  protected cambiar(area: Area): void {
    void this.router.navigateByUrl(this.ultima[area] ?? (area === 'liquidacion' ? '/liquidacion/liquidaciones' : '/tablero'));
  }

  /** «Guía»: el recorrido de la pantalla en la que se está. */
  protected verRecorrido(): void {
    this.recorrido.iniciar(this.recorrido.pantallaDe(this.router.url));
  }
}
