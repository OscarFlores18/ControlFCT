import { Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Area, ICONO_AREA, NOMBRE_AREA, SECCIONES } from '../../core/secciones';
import { EjecucionStore } from '../../core/services/ejecucion.store';
import { PerspectivaService } from '../../core/services/perspectiva.service';
import { Icono } from '../../core/ui/icono';
import { Logo } from '../../core/ui/logo';

/** La portada: dos puertas, una por tema. Cada una lleva directo a cualquiera de sus secciones. */
@Component({
  selector: 'app-inicio',
  imports: [Icono, Logo, RouterLink],
  template: `
    <h2 class="in-titulo">¿Con qué vas a trabajar?</h2>
    <div class="in-puertas">
      @for (p of puertas; track p.area) {
        <section class="in-puerta" [attr.data-area]="p.area" [attr.aria-labelledby]="'puerta-' + p.area">
          <a class="in-frente" [routerLink]="p.secciones[0].ruta">
            @if (p.area === 'control') { <app-logo [tam]="68" /> }
            @else { <span class="in-logo"><app-icono [nombre]="p.icono" [tam]="34" /></span> }
            <span class="min-w-0 flex-1">
              <strong [id]="'puerta-' + p.area">{{ p.nombre }}</strong>
              <span class="in-bajada">{{ p.bajada }}</span>
            </span>
            <span class="in-flecha"><app-icono nombre="flecha" [tam]="24" /></span>
            <app-icono class="in-fondo" [nombre]="p.icono" [tam]="190" [trazo]="1" />
          </a>
          <ul>
            @for (s of p.secciones; track s.ruta) {
              <li>
                <a [routerLink]="s.ruta">
                  <span class="in-icono"><app-icono [nombre]="s.icono" [tam]="20" /></span>
                  <span class="min-w-0 flex-1"><b>{{ s.nombre }}</b><small>{{ s.detalle }}</small></span>
                  @if (s.ruta === '/ejecuciones' && ejecucion.hayActiva()) {
                    <span class="mf-badge mf-badge-ok"><span class="mf-punto mf-latido" aria-hidden="true"></span>En curso</span>
                  }
                  <app-icono nombre="derecha" [tam]="18" />
                </a>
              </li>
            }
          </ul>
        </section>
      }
    </div>
  `,
  styles: `
    :host { display: flex; flex-direction: column; justify-content: center; gap: 1.5rem; width: 100%; max-width: 76rem; margin: 0 auto; padding: 1.5rem 0; }
    .in-titulo { margin: 0; font-size: 1.9rem; font-weight: 700; letter-spacing: -0.025em; line-height: 1.2; text-align: center; }
    .in-puertas { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 1.5rem; }
    .in-puerta { --tono: #14264a; --tono-vivo: #1c55c4; --tono-suave: #eaf1fd; overflow: hidden; border: 1px solid var(--color-borde); border-radius: 18px; background: #fff; box-shadow: 0 4px 12px -2px rgb(15 23 42 / 0.08); }
    .in-puerta[data-area='liquidacion'] { --tono: #0d4450; --tono-vivo: #0f6f80; --tono-suave: #e6f3f5; }
    .in-frente { position: relative; display: flex; align-items: center; gap: 1.15rem; min-height: 9.5rem; padding: 1.5rem 1.6rem; overflow: hidden; background: var(--tono); color: #fff; text-decoration: none; }
    .in-logo { display: grid; flex: none; place-items: center; width: 4.25rem; height: 4.25rem; border-radius: 16px; background: var(--tono-vivo); }
    .in-frente strong { display: block; font-size: 1.55rem; font-weight: 700; letter-spacing: -0.02em; line-height: 1.2; }
    .in-bajada { display: block; margin-top: 0.35rem; color: rgb(255 255 255 / 0.82); font-size: 1rem; }
    .in-flecha { display: grid; flex: none; place-items: center; width: 3rem; height: 3rem; border-radius: 50%; background: #fff; color: var(--tono); transition: transform 0.15s; }
    .in-frente:hover .in-flecha { transform: translateX(4px); }
    .in-frente > span { z-index: 1; }
    .in-fondo { position: absolute; right: 2.5rem; bottom: -3.5rem; opacity: 0.08; }
    ul { margin: 0; padding: 0.6rem; list-style: none; }
    li a { display: flex; align-items: center; gap: 0.9rem; min-height: 3.6rem; padding: 0.45rem 0.8rem; border-radius: 10px; color: var(--color-tenue); text-decoration: none; }
    li a:hover { background: var(--tono-suave); color: var(--tono-vivo); }
    .in-icono { display: grid; flex: none; place-items: center; width: 2.5rem; height: 2.5rem; border-radius: 10px; background: var(--tono-suave); color: var(--tono-vivo); }
    b { display: block; color: var(--color-texto); font-size: 1rem; font-weight: 600; }
    small { display: block; color: var(--color-tenue); font-size: 0.86rem; }
    a:focus-visible { outline: 3px solid var(--tono-vivo); outline-offset: -3px; }
    .in-frente:focus-visible { outline-color: #9cbcff; }
    @media (max-width: 900px) {
      :host { justify-content: flex-start; gap: 1rem; padding: 0.75rem 0; }
      .in-titulo { font-size: 1.45rem; }
      .in-puertas { grid-template-columns: minmax(0, 1fr); gap: 1rem; }
      .in-frente { min-height: 6.5rem; padding: 1.1rem; gap: 0.9rem; }
      .in-logo { width: 3.4rem; height: 3.4rem; }
      .in-frente strong { font-size: 1.25rem; }
      .in-bajada { font-size: 0.92rem; }
    }
    @media (prefers-reduced-motion: reduce) { .in-flecha { transition: none; } }
  `,
})
export class Inicio {
  protected readonly ejecucion = inject(EjecucionStore);
  private readonly perspectiva = inject(PerspectivaService);

  protected readonly puertas = (
    [
      ['control', 'ARCA contra los Libros IVA de Xubio'],
      ['liquidacion', 'IVA e Ingresos Brutos del mes'],
    ] as [Area, string][]
  ).map(([area, bajada]) => ({
    area,
    bajada,
    nombre: NOMBRE_AREA[area],
    icono: ICONO_AREA[area],
    secciones: SECCIONES[area].filter((s) => !s.soloTotal || this.perspectiva.canEdit()),
  }));
}
