import { Component, computed, inject, input, output } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ResumenEjecucion, estaActiva } from '../../../core/models';
import { EjecucionStore } from '../../../core/services/ejecucion.store';
import { Icono } from '../../../core/ui/icono';
import { EstadoControl, clienteDe, estadoDe, horaDe, periodoDe } from './historial-textos';

interface Fila {
  id: string;
  dia: string;
  mes: string;
  cliente: string;
  /** Todos los clientes, para el título al pasar el mouse. */
  nombres: string;
  hora: string;
  periodo: string;
  estado: EstadoControl;
  /** Lo que dice la píldora: «En curso», «Frenado» o «2/3» (clientes que terminaron bien). */
  pildora: string;
  avance: number;
}

const ETIQUETA: Partial<Record<ResumenEjecucion['estado'], string>> = {
  en_curso: 'En curso',
  esperando: 'Esperando',
  frenada: 'Frenado',
  cancelada: 'Cancelado',
  error: 'Se cortó',
};

function filaDe(h: ResumenEjecucion): Fila {
  const d = new Date(h.creada);
  const valida = !isNaN(d.getTime());
  const { ok, con_errores } = h.totales;
  return {
    id: h.id,
    dia: valida ? d.toLocaleDateString('es-AR', { day: '2-digit' }) : '—',
    mes: valida ? d.toLocaleDateString('es-AR', { month: 'short' }).replace('.', '') : '',
    cliente: clienteDe(h),
    nombres: (h.nombres ?? []).join(', '),
    hora: horaDe(h.creada),
    periodo: periodoDe(h),
    estado: estadoDe(h),
    pildora: ETIQUETA[h.estado] ?? `${ok}/${h.clientes}`,
    avance: h.clientes ? ((ok + con_errores) / h.clientes) * 100 : 0,
  };
}

/** El historial a la izquierda de Ejecuciones: todos los controles, del más nuevo al más viejo. */
@Component({
  selector: 'app-historial-lista',
  imports: [RouterLink, Icono],
  template: `
    <section class="hl" aria-labelledby="t-historial-lista" data-tour="historial">
      <header>
        <h2 id="t-historial-lista">Historial</h2>
        <button type="button" class="hl-buscar" (click)="buscar.emit()" aria-haspopup="dialog" title="Buscar por cliente o mes y ver en qué quedó cada uno"><app-icono nombre="buscar" [tam]="16" /> Buscar o ver por mes</button>
      </header>
      <ul>
        @for (f of filas(); track f.id) {
          <li>
            <a class="hl-fila" [class.activo]="f.id === actual()" [attr.aria-current]="f.id === actual() ? 'page' : null" [attr.data-estado]="f.estado.tipo" [routerLink]="['/ejecuciones', f.id]">
              <span class="hl-fecha"><b>{{ f.dia }}</b><small>{{ f.mes }}</small></span>
              <span class="hl-texto">
                <span class="hl-arriba">
                  <strong [title]="f.nombres">{{ f.cliente }}</strong>
                  <span class="hl-pildora" [title]="f.estado.texto" [attr.aria-label]="f.estado.texto">
                    @if (f.estado.tipo === 'curso') { <span class="mf-punto mf-latido" aria-hidden="true"></span> }{{ f.pildora }}
                  </span>
                </span>
                <span class="hl-sub">{{ f.periodo }} · {{ f.hora }}</span>
                @if (f.estado.tipo === 'curso') { <span class="hl-barra" aria-hidden="true"><span [style.width.%]="f.avance"></span></span> }
              </span>
            </a>
          </li>
        }
      </ul>
    </section>
  `,
  styles: `
    :host { display: block; min-width: 0; min-height: 0; }
    .hl { display: flex; flex-direction: column; max-height: 100%; overflow: hidden; border: 1px solid var(--color-borde); border-radius: 14px; background: var(--color-panel); }
    header { display: flex; flex: none; flex-direction: column; gap: 10px; padding: 14px; border-bottom: 1px solid var(--color-borde); }
    h2 { margin: 0; font-size: 1.05rem; font-weight: 800; }
    .hl-buscar { display: flex; align-items: center; gap: 8px; min-height: 2.4rem; padding: 0 12px; border: 1px solid var(--color-borde-input); border-radius: 9px; background: var(--color-panel); color: var(--color-tenue); font: inherit; font-size: 0.92rem; cursor: pointer; }
    .hl-buscar:hover { border-color: var(--color-acento); color: var(--color-acento-texto); }
    .hl-buscar:focus-visible { outline: 2px solid var(--color-acento); outline-offset: 1px; }
    ul { display: flex; flex: 1; flex-direction: column; gap: 2px; min-height: 0; margin: 0; padding: 6px; overflow-y: auto; list-style: none; scrollbar-width: thin; }
    .hl-fila { display: flex; align-items: flex-start; gap: 12px; padding: 9px 10px; border: 1px solid transparent; border-radius: 11px; color: inherit; text-decoration: none; transition: background-color 0.12s, border-color 0.12s; }
    .hl-fila:hover { border-color: var(--color-borde); background: var(--color-panel-alt); }
    .hl-fila:focus-visible { outline: 2px solid var(--color-acento); outline-offset: -2px; }
    .hl-fila.activo { border-color: var(--color-info-borde); background: var(--color-acento-fondo); }
    .hl-fecha { display: flex; flex: none; flex-direction: column; align-items: center; justify-content: center; width: 42px; height: 45px; border: 1px solid var(--color-borde); border-radius: 10px; background: var(--color-panel-alt); line-height: 1.05; }
    .activo .hl-fecha { border-color: var(--color-info-borde); background: var(--color-panel); }
    .hl-fecha b { font-size: 1.05rem; font-weight: 800; }
    .hl-fecha small { color: var(--color-tenue); font-size: 0.68rem; font-weight: 700; letter-spacing: 0.04em; text-transform: uppercase; }
    .hl-texto { flex: 1; min-width: 0; }
    .hl-arriba { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
    .hl-arriba strong { min-width: 0; overflow: hidden; font-size: 0.92rem; font-weight: 700; text-overflow: ellipsis; white-space: nowrap; }
    .hl-sub { display: block; overflow: hidden; color: var(--color-tenue); font-size: 0.82rem; text-overflow: ellipsis; white-space: nowrap; }
    /* --e: el color del estado, el mismo en la píldora y en la barra. */
    .hl-fila { --e: var(--color-borde-input); --e-fondo: var(--color-panel-alt); --e-texto: var(--color-suave); }
    .hl-fila[data-estado='ok'] { --e: var(--color-ok); --e-fondo: var(--color-ok-suave); --e-texto: var(--color-ok-texto); }
    .hl-fila[data-estado='mal'] { --e: var(--color-aviso); --e-fondo: var(--color-aviso-suave); --e-texto: var(--color-aviso-texto); }
    .hl-fila[data-estado='error'] { --e: var(--color-error); --e-fondo: var(--color-error-suave); --e-texto: var(--color-error-texto); }
    .hl-fila[data-estado='curso'] { --e: var(--color-acento); --e-fondo: var(--color-acento-fondo); --e-texto: var(--color-acento-texto); }
    .hl-pildora { display: inline-flex; flex: none; align-items: center; gap: 6px; padding: 2px 8px; border-radius: 6px; background: var(--e-fondo); color: var(--e-texto); font-size: 0.78rem; font-weight: 700; font-variant-numeric: tabular-nums; }
    .hl-barra { display: block; height: 5px; margin-top: 7px; overflow: hidden; border-radius: 999px; background: var(--color-borde); }
    .hl-barra span { display: block; height: 100%; border-radius: inherit; background: var(--e); transition: width 0.5s ease; }
    @media (max-width: 1023px) { .hl { max-height: 19rem; } }
  `,
})
export class HistorialLista {
  private readonly store = inject(EjecucionStore);

  /** El control que se está mirando. */
  readonly actual = input<string>();
  /** Abrir el panel con el buscador y la vista por mes. */
  readonly buscar = output<void>();

  /** El historial se pide al entrar y al terminar: el que corre se completa con lo que llega en vivo. */
  protected readonly filas = computed(() => {
    const vivo = this.store.actual();
    const historial = this.store.historial();
    const lista = historial.map((h) => filaDe(h.id === vivo?.id ? { ...h, estado: vivo.estado, totales: vivo.totales } : h));
    return vivo && estaActiva(vivo.estado) && !historial.some((h) => h.id === vivo.id) ? [filaDe(vivo), ...lista] : lista;
  });
}
