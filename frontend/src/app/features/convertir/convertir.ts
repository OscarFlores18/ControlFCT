import { importeAr } from '../../core/formato';
import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { descargarBlob } from '../../core/descargar';
import { ArchivoLeido, ComprobanteExtraido, ResultadoConversion, mensajeDeError } from '../../core/models';
import { ActividadService } from '../../core/services/actividad.service';
import { ApiService, detalleDeCarga, preguntaRepetir } from '../../core/services/api.service';
import { ClientesStore } from '../../core/services/clientes.store';
import { PerspectivaService } from '../../core/services/perspectiva.service';
import { SesionService } from '../../core/services/sesion.service';
import { AlertasService } from '../../core/ui/alertas.service';
import { Alerta } from '../../core/ui/alerta';
import { Encabezado } from '../../core/ui/encabezado';
import { Icono } from '../../core/ui/icono';
import { ToastService } from '../../core/ui/toast';
import { EjecucionStore } from '../../core/services/ejecucion.store';
import { Precarga, borrarPrecarga, leerPrecarga } from '../ejecucion/seleccion';
import { abreviarTipo } from '../ejecucion/hallazgos/hallazgos-formato';
import { validarComprobante } from './comprobantes';
import { RevisionComprobantes } from './revision';
import { SubidasRecientes, SubidasRecientesLista } from './subidas-recientes';

/** Lo que dice el nombre del AUX de la app: operación, período y cliente. */
const NOMBRE_AUX = /^(?:AUX - )?Control de facturas (Ventas|Compras) con AFIP - (\d{2}-\d{2}) - (.+?)(?: - \d+\S* control)?\.xlsx?$/i;

interface ArchivoElegido {
  archivo: File;
  operacion: string;
  cliente: string;
}

/**
 * Convertir AUX: aparte de los controles. Se eligen los Excel de auditoría (AUX)
 * y vuelve, por cliente y período, un .zip con las partidas de ARCA no
 * encontradas en el Libro IVA (Ventas y Compras) en el CSV de Mis Comprobantes.
 * No se guarda nada en las carpetas de los controles.
 *
 * Desde un control («⬆ Subir a Xubio» en Ejecuciones) llega precargado: el AUX de ese
 * control sin los comprobantes destildados, más las correcciones elegidas en «Error».
 * Elegir los AUX a mano sigue disponible.
 */
@Component({
  selector: 'app-convertir',
  imports: [Encabezado, Alerta, FormsModule, RouterLink, Icono, RevisionComprobantes, SubidasRecientesLista],
  styles: `
    :host { display: flex; flex-direction: column; gap: 14px; }
    .sx, .sx-listos { display: flex; flex-direction: column; gap: 1rem; }
    .sx-zona { width: 100%; min-height: 19rem; font: inherit; cursor: pointer; }
    .sx-zona .mf-zona-nota { max-width: 34rem; }
    .sx-zona:focus-visible { outline: 3px solid var(--color-acento); outline-offset: 2px; }
    .mf-btn { display: inline-flex; align-items: center; justify-content: center; gap: .45rem; }
    .op { flex: none; padding: .15rem .6rem; border-radius: 6px; font-size: .82rem; font-weight: 700; }
    .op-ventas { background: var(--color-acento-fondo); color: var(--color-acento-texto); }
    .op-compras { background: var(--color-aviso-suave); color: var(--color-aviso-texto); }
    .op-otro { background: var(--color-panel-alt); color: var(--color-suave); }
    .sx-archivos { padding: .4rem 1.2rem 1rem !important; }
    .sx-archivos.encima { border-color: var(--color-acento); background: var(--color-acento-fondo); }
    .sx-archivos ul { margin: 0; padding: 0; list-style: none; }
    .sx-archivos li { display: flex; align-items: center; gap: .8rem; min-height: 3rem; border-bottom: 1px solid #edf0f4; }
    .sx-archivos strong, .sx-nombre { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .sx-archivos strong { font-weight: 600; }
    .sx-nombre { flex: 1 1 0; color: var(--color-tenue); font-size: .92rem; }
    .sx-pie { display: flex; flex-wrap: wrap; gap: .6rem; padding-top: 1rem; }
    .sx-gira { flex: none; width: 1.05rem; height: 1.05rem; border: 2px solid currentColor; border-top-color: transparent; border-radius: 50%; animation: sx-gira .8s linear infinite; }
    @keyframes sx-gira { to { transform: rotate(360deg); } }
    .sx-cargando { display: flex; align-items: center; justify-content: center; gap: .7rem; margin: 0; padding: 4rem 0; color: var(--color-suave); font-weight: 600; }
    /* Lo que se sube a la izquierda; a la derecha, a qué empresa y el botón. */
    .sx-res { display: grid; padding: 0 !important; overflow: hidden; }
    .sx-lista { min-width: 0; padding: 1.2rem 1.4rem; }
    .sx-lista header { display: flex; flex-wrap: wrap; align-items: center; gap: .4rem .7rem; margin-bottom: .9rem; }
    .sx-lista h2 { margin: 0; min-width: 0; overflow: hidden; font-size: 1.2rem; font-weight: 700; text-overflow: ellipsis; }
    .sx-op { margin: 1rem 0 .4rem; font-weight: 600; }
    .sx-caja { max-height: 32rem; overflow: auto; border: 1px solid var(--color-borde); border-radius: 10px; }
    table { width: 100%; min-width: 37rem; border-collapse: collapse; table-layout: fixed; font-size: .93rem; }
    th { position: sticky; top: 0; padding: .55rem .7rem; background: var(--color-panel-alt); color: var(--color-suave); font-size: .86rem; font-weight: 600; text-align: left; }
    td { padding: .5rem .7rem; border-top: 1px solid #edf0f4; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .num { text-align: right; font-variant-numeric: tabular-nums; }
    td.num { font-weight: 600; }
    .sx-aviso { margin: .8rem 0 0; color: var(--color-suave); font-size: .9rem; }
    .sx-correcciones { margin-top: .8rem; }
    .sx-correcciones summary { cursor: pointer; color: var(--color-acento-texto); font-weight: 600; }
    .sx-correcciones p { margin: .4rem 0 0; font-size: .92rem; }
    .sx-accion { display: flex; flex-direction: column; gap: .8rem; min-width: 0; padding: 1.2rem 1.4rem; border-top: 1px solid var(--color-borde); background: var(--color-panel-alt); }
    .sx-accion .mf-campo { display: flex; flex-direction: column; gap: .35rem; margin: 0; font-weight: 600; }
    .sx-accion .mf-select { width: 100%; }
    .sx-hecho { display: flex; align-items: center; gap: .5rem; margin: 0; padding: .7rem .9rem; border-radius: 9px; background: var(--color-ok-suave); color: var(--color-ok-texto); font-weight: 700; }
    .sx-nota { margin: 0; color: var(--color-tenue); font-size: .9rem; }
    .sx-copia { display: flex; align-items: center; gap: .55rem; min-height: 2rem; cursor: pointer; }
    .sx-copia input { width: 1.15rem; height: 1.15rem; margin: 0; accent-color: var(--color-acento); }
    .sx-mano { display: flex; flex-direction: column; align-items: flex-start; gap: .35rem; margin-top: auto; padding-top: 1rem; border-top: 1px solid var(--color-borde); color: var(--color-tenue); font-size: .92rem; }
    .sx-mano .mf-btn-link { display: inline-flex; align-items: center; gap: .4rem; font-size: .92rem; }
    @media (min-width: 1024px) {
      .sx-res { grid-template-columns: minmax(0, 1fr) clamp(19rem, 26%, 24rem); }
      .sx-accion { border-top: 0; border-left: 1px solid var(--color-borde); }
    }
    @media (max-width: 640px) { .sx-lista, .sx-accion { padding-inline: 1rem; } .sx-pie .ml-auto { width: 100%; } }
  `,
  template: `
    <app-encabezado titulo="Subir a Xubio">
      @if (precarga(); as p) {
        <a class="mf-btn mf-btn-suave" [routerLink]="['/ejecuciones', p.ejecucionId]" title="Ahí se tildan o destildan los comprobantes">Volver al control</a>
        <button type="button" class="mf-btn mf-btn-suave" (click)="quitarPrecarga()" [disabled]="convirtiendo() || !!cargandoXubio()">Usar otros archivos</button>
      } @else if (todosLosZips().length > 1) {
        <button type="button" class="mf-btn mf-btn-suave" (click)="descargarTodos()">Descargar todos ({{ todosLosZips().length }})</button>
      }
    </app-encabezado>

    <!-- Un solo camino, de arriba para abajo: los archivos, lo leído (si hay que revisarlo) y lo listo para subir.
         Se puede soltar un archivo en cualquier parte de la pantalla. -->
    <div class="sx" (dragover)="$event.preventDefault(); encima.set(true)" (dragleave)="salir($event)" (drop)="soltar($event)">
      <input #entrada type="file" [accept]="acepta" multiple class="sr-only" tabindex="-1" aria-hidden="true" (change)="elegir($event)" />

      @if (!precarga()) {
        @if (!elegidos().length) {
          <button type="button" class="mf-zona sx-zona" [class.encima]="encima()" (click)="entrada.click()" data-tour="elegir">
            <app-icono class="mf-zona-icono" nombre="subir" [tam]="46" [trazo]="1.7" />
            <strong class="mf-zona-titulo">Arrastrá los archivos acá</strong>
            <span class="mf-zona-sub">o tocá para elegirlos</span>
            <span class="mf-zona-nota">Los Excel «AUX - Control de facturas…» del control, o facturas en PDF, CSV o planilla. Las fotos van por el Conversor.</span>
          </button>
        } @else {
          <section class="mf-panel sx-archivos" [class.encima]="encima()" aria-label="Archivos elegidos" data-tour="elegir">
            <ul>
              @for (e of elegidos(); track e.archivo.name; let i = $index) {
                <li>
                  <span class="op" [class]="'op op-' + (e.operacion === 'Ventas' ? 'ventas' : e.operacion === 'Compras' ? 'compras' : 'otro')">{{ e.operacion }}</span>
                  <strong [title]="e.cliente">{{ e.cliente }}</strong>
                  <span class="sx-nombre" [title]="e.archivo.name">{{ e.archivo.name.startsWith(e.cliente) ? '' : e.archivo.name }}</span>
                  <button type="button" class="mf-icono-btn" (click)="quitar(i)" [attr.aria-label]="'Quitar ' + e.archivo.name" [disabled]="convirtiendo()"><app-icono nombre="cerrar" [tam]="15" /></button>
                </li>
              }
            </ul>
            <div class="sx-pie">
              <button type="button" class="mf-btn mf-btn-suave" (click)="entrada.click()" [disabled]="convirtiendo()"><app-icono nombre="mas" [tam]="16" /> Agregar</button>
              <button type="button" class="mf-btn mf-btn-suave" (click)="limpiar()" [disabled]="convirtiendo()">Sacar todos</button>
              <button type="button" class="mf-btn ml-auto" [class.mf-btn-suave]="resultados() || revision().length" (click)="convertir()" [disabled]="convirtiendo()" [attr.aria-busy]="convirtiendo()">
                @if (convirtiendo()) { <span class="sx-gira" aria-hidden="true"></span> }
                {{ convirtiendo() ? 'Leyendo…' : hayParaLeer() ? 'Leer ' + cuantos(elegidos().length, 'archivo') : 'Preparar ' + cuantos(elegidos().length, 'archivo') }}
              </button>
            </div>
          </section>
        }
      }
      @if (error(); as err) { <app-alerta nivel="error" [mensajes]="[err]" [descartable]="true" (cerrado)="error.set(null)" /> }

      @if (revision().length) {
        <app-revision-comprobantes [(comprobantes)]="revision" [informe]="informe()" [clientes]="nombresClientes()" [preparando]="preparando()" (preparar)="prepararComprobantes()" />
      }

      @if (precarga() && convirtiendo()) {
        <p class="sx-cargando" role="status"><span class="sx-gira" aria-hidden="true"></span> Preparando los comprobantes del control…</p>
      }

      @if (resultados(); as lista) {
        <div class="sx-listos" data-tour="resultado">
          @if (sinPartidas().length) { <app-alerta nivel="info" titulo="Nada para subir" [mensajes]="sinPartidas()" /> }
          @for (r of lista; track $index) {
            @let i = $index;
            @if (r.error) {
              <app-alerta nivel="error" [titulo]="r.cliente" [mensajes]="[r.error]" />
            } @else if (operacionesConZip(r).length) {
              <section class="mf-panel sx-res" [attr.aria-labelledby]="'res-' + i">
                <div class="sx-lista">
                  <header>
                    @for (op of operacionesConZip(r); track op) {
                      <span class="op" [class]="'op op-' + (op === 'Ventas' ? 'ventas' : 'compras')">{{ op }}</span>
                    }
                    <h2 [id]="'res-' + i" [title]="r.cliente">{{ r.cliente }}</h2>
                    @if (r.periodo) { <span class="mf-tenue">{{ mesLindo(r.periodo) }}</span> }
                    @if (precarga(); as p) {
                      @if (p.partidas.length < p.total) { <span class="mf-tenue">· dejaste afuera {{ p.total - p.partidas.length }}</span> }
                    }
                  </header>
                  @for (op of operacionesConZip(r); track op) {
                    @if (operacionesConZip(r).length > 1) {
                      <p class="sx-op">{{ op }} · {{ cuantos(r.partidas[op] ?? 0, 'comprobante') }}</p>
                    }
                    @if (filasDe(r, op).length) {
                      <div class="sx-caja">
                        <table>
                          <colgroup><col style="width: 6.6rem" /><col style="width: 7rem" /><col style="width: 11.2rem" /><col /><col style="width: 8rem" /></colgroup>
                          <thead><tr><th>Fecha</th><th>Tipo</th><th>Número</th><th>{{ op === 'Compras' ? 'Proveedor' : 'Cliente' }}</th><th class="num">Total</th></tr></thead>
                          <tbody>
                            @for (f of filasDe(r, op); track $index) {
                              <tr><td>{{ f.fecha }}</td><td [title]="f.tipo">{{ f.tipo }}</td><td class="mono">{{ f.comprobante }}</td><td [title]="f.razon">{{ f.razon }}</td><td class="num">{{ f.total }}</td></tr>
                            }
                          </tbody>
                        </table>
                      </div>
                    } @else {
                      <p class="mf-tenue m-0">{{ cuantos(r.partidas[op] ?? 0, 'comprobante') }} de {{ op }}. Para verlos, tocá «Ver en Excel».</p>
                    }
                  }
                  @for (a of r.avisos; track a) { <p class="sx-aviso">{{ a }}</p> }
                  @if (precargaDe(r); as p) {
                    @if (p.correcciones.length) {
                      <details class="sx-correcciones">
                        <summary>Además, {{ p.correcciones.length }} {{ p.correcciones.length === 1 ? 'corrección' : 'correcciones' }} para hacer a mano en Xubio</summary>
                        @for (c of p.correcciones; track $index) {
                          <p><strong class="mono">{{ c.comprobante }}</strong>@if (c.razon) { · {{ c.razon }} } — {{ c.texto }}</p>
                        }
                      </details>
                    }
                  }
                </div>

                <div class="sx-accion">
                  <label class="mf-campo" [attr.for]="'empresa-' + i">
                    <span>Empresa en Xubio</span>
                    <select class="mf-select" [id]="'empresa-' + i" [ngModel]="empresaDe(r, i)" (ngModelChange)="elegirEmpresa(i, $event)" [disabled]="!!cargandoXubio()">
                      <option value="">Elegí la empresa…</option>
                      @for (c of clientes.lista(); track c.nombre) { <option [value]="c.nombre">{{ c.nombre }}</option> }
                    </select>
                  </label>
                  @for (op of operacionesConZip(r); track op) {
                    @let clave = i + '-' + op;
                    @if (cargados()[clave]) {
                      <p class="sx-hecho"><app-icono nombre="okCirculo" [tam]="20" /> {{ op }} cargado en Xubio</p>
                      @if (precargaDe(r); as p) {
                        @if (anotados()[clave]) {
                          <p class="sx-nota">Anotado en el historial. <a class="mf-btn-link" [routerLink]="['/ejecuciones', p.ejecucionId]">Volver al control</a></p>
                        } @else {
                          <button type="button" class="mf-btn mf-btn-suave" (click)="anotarSubido(p, op, clave, 'manual')" [disabled]="!perspectiva.canEdit()" title="Lo anota en el historial de ese mes">Marcar como subido en el control</button>
                        }
                      }
                    } @else {
                      <button type="button" class="mf-btn mf-btn-grande" (click)="cargarEnXubio(r, i, op)" [disabled]="!!cargandoXubio() || !empresaDe(r, i) || !perspectiva.canEdit()" [attr.aria-busy]="cargandoXubio() === clave" [attr.title]="perspectiva.motivoBloqueo() ?? (empresaDe(r, i) ? null : 'Elegí la empresa')">
                        @if (cargandoXubio() === clave) {
                          <span class="sx-gira" aria-hidden="true"></span> Subiendo a Xubio…
                        } @else {
                          <app-icono nombre="subir" [tam]="19" /> Subir {{ cuantos(r.partidas[op] ?? 0, 'comprobante') }}{{ operacionesConZip(r).length > 1 ? ' de ' + op : '' }}
                        }
                      </button>
                    }
                    @if (estadoXubio()[clave]; as est) {
                      <div role="status">
                        <p class="m-0" [style.color]="est.ok ? 'var(--color-ok-texto)' : 'var(--color-error-texto)'">{{ est.texto }}</p>
                        @if (est.detalle?.length) {
                          <ul class="mf-tenue m-0 mt-1 max-h-60 list-disc overflow-y-auto pl-5 text-sm">
                            @for (d of est.detalle; track $index) { <li>{{ d }}</li> }
                          </ul>
                        }
                      </div>
                    }
                  }
                  <p class="sx-nota">Los que ya están en Xubio no se repiten.</p>
                  <label class="sx-copia"><input type="checkbox" [checked]="guardarArchivo()" (change)="guardarArchivo.set($any($event.target).checked)" [disabled]="!!cargandoXubio()" /> Guardarme una copia del archivo</label>

                  <div class="sx-mano">
                    <span>¿Preferís hacerlo a mano?</span>
                    @for (op of operacionesConZip(r); track op) {
                      <button type="button" class="mf-btn-link" (click)="bajar(r.zips[op]!, 'application/zip')" title="El .zip que se importa en Xubio desde «Importar desde Mis Comprobantes (ARCA)»"><app-icono nombre="descargar" [tam]="16" /> Descargar para importar{{ operacionesConZip(r).length > 1 ? ' (' + op + ')' : '' }}</button>
                    }
                    @if (r.excel) {
                      <button type="button" class="mf-btn-link" (click)="bajar(r.excel, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')" title="Los mismos datos en Excel, con el CAE y el CUIT como texto"><app-icono nombre="tabla" [tam]="16" /> Ver en Excel</button>
                    }
                  </div>
                </div>
              </section>
            }
          }
        </div>
      } @else if (!elegidos().length && !precarga()) {
        <app-subidas-recientes />
      }
    </div>
  `,
})
export class ConvertirPantalla {
  private readonly actividad = inject(ActividadService);
  private readonly api = inject(ApiService);
  private readonly toast = inject(ToastService);
  private readonly subidas = inject(SubidasRecientes);
  private readonly alertas = inject(AlertasService);
  protected readonly clientes = inject(ClientesStore);
  /** Empleado: convierte y descarga, pero «Cargar en Xubio» queda bloqueado. */
  protected readonly perspectiva = inject(PerspectivaService);
  protected readonly sesion = inject(SesionService);

  protected readonly elegidos = signal<ArchivoElegido[]>([]);
  protected readonly encima = signal(false);
  protected readonly convirtiendo = signal(false);
  protected readonly resultados = signal<ResultadoConversion[] | null>(null);
  protected readonly error = signal<string | null>(null);
  /** Empresa de Xubio elegida a mano por fila (si no, la que coincide con el nombre). */
  private readonly empresas = signal<Record<number, string>>({});
  /** «fila-operación» que se está subiendo, las que ya se cargaron (no se reenvían) y su mensaje. */
  protected readonly cargandoXubio = signal<string | null>(null);
  protected readonly cargados = signal<Record<string, true>>({});
  /** Los que ya quedaron como subidos en el historial del control. */
  protected readonly anotados = signal<Record<string, true>>({});
  /** «Subir y guardar»: además de subirlo, el navegador lo descarga. Si no, no queda copia. */
  protected readonly guardarArchivo = signal(false);
  protected readonly estadoXubio = signal<Record<string, { ok: boolean; texto: string; detalle?: string[] }>>({});
  /** «⬆ Subir a Xubio» desde un control: lo tildado ahí, ya convertido en el paso 2. */
  protected readonly precarga = signal<Precarga | null>(null);
  /** Lo que acepta el paso 1: los AUX del control y comprobantes sueltos. */
  protected readonly acepta = '.xlsx,.xls,.csv,.pdf';
  /** Comprobantes leídos de PDF, CSV y planillas, para revisar antes de prepararlos. */
  protected readonly revision = signal<ComprobanteExtraido[]>([]);
  protected readonly informe = signal<ArchivoLeido[]>([]);
  protected readonly preparando = signal(false);
  /** Lo convertido de los AUX: queda junto a lo que se prepare de la revisión. */
  private resultadosAux: ResultadoConversion[] = [];
  protected readonly nombresClientes = computed(() => this.clientes.lista().map((c) => c.nombre));
  /** Hay algo que no es un AUX del control (por el nombre): se lee y se revisa antes. */
  protected readonly hayParaLeer = computed(() => this.elegidos().some((e) => !NOMBRE_AUX.test(e.archivo.name)));

  private readonly ejecuciones = inject(EjecucionStore);

  constructor() {
    void this.clientes.cargar();
    const p = inject(ActivatedRoute).snapshot.queryParamMap.get('desde') === 'control' ? leerPrecarga() : null;
    if (p) {
      this.precarga.set(p);
      void this.convertirDesdeControl(p);
    }
  }

  /**
   * Directo al paso 2, sin arrastrar archivos: el CSV que bajó ARCA en ese control, solo
   * con las partidas faltantes (sin los destildados) y sin reescribirlas. Xubio no acepta
   * un CSV rearmado por la app.
   */
  private async convertirDesdeControl(p: Precarga): Promise<void> {
    this.convirtiendo.set(true);
    const terminar = this.actividad.empezar('/convertir-aux', 'Preparando los archivos');
    this.error.set(null);
    try {
      const r = await this.api.csvXubio(p.ejecucionId, p.indice, p.operacion, p.excluir);
      if (this.precarga() !== p) return;
      this.resultados.set(r.resultados);
      this.cargados.set({});
      this.anotados.set({});
      this.estadoXubio.set({});
    } catch (err) {
      this.error.set(mensajeDeError(err, 'No se pudo armar el archivo con el CSV de ARCA de este control.'));
    } finally {
      this.convirtiendo.set(false);
      terminar();
    }
  }

  /** Lo que vino del control, si este resultado es ese AUX. */
  protected precargaDe(r: ResultadoConversion): Precarga | null {
    const p = this.precarga();
    return p && r.archivos.includes(p.aux) ? p : null;
  }

  /**
   * Los comprobantes que van en el .zip de esa operación. Una sola fuente para el
   * botón rápido del control y para los Excel elegidos a mano: lo que devuelve el
   * servidor al convertir (ya sin los destildados), o sea exactamente lo que se sube.
   */
  protected filasDe(r: ResultadoConversion, op: 'Ventas' | 'Compras'): { fecha: string; tipo: string; comprobante: string; razon: string; total: string }[] {
    return (r.filas?.[op] ?? []).map((f) => ({
      ...f,
      tipo: abreviarTipo(f.tipo),
      total: typeof f.total === 'number' ? importeAr(f.total) : f.total,
    }));
  }

  protected quitarPrecarga(): void {
    borrarPrecarga();
    this.precarga.set(null);
    this.resultados.set(null);
    this.error.set(null);
  }

  protected empresaDe(r: ResultadoConversion, i: number): string {
    const elegida = this.empresas()[i];
    if (elegida !== undefined) return elegida;
    const buscado = normalizar(r.cliente);
    const lista = this.clientes.lista();
    const exacta = lista.find((c) => normalizar(c.nombre) === buscado);
    const parecida = lista.find((c) => normalizar(c.nombre).includes(buscado) || buscado.includes(normalizar(c.nombre)));
    return (exacta ?? parecida)?.nombre ?? '';
  }

  protected elegirEmpresa(i: number, nombre: string): void {
    this.empresas.update((m) => ({ ...m, [i]: nombre }));
  }

  protected operacionesConZip(r: ResultadoConversion): ('Ventas' | 'Compras')[] {
    return (['Compras', 'Ventas'] as const).filter((op) => r.zips[op]);
  }

  /** Deja esa operación como subida en el control del que vino, para verlo en el historial. */
  protected async anotarSubido(p: Precarga, op: 'Ventas' | 'Compras', clave: string, como: 'xubio' | 'manual'): Promise<void> {
    try {
      await this.ejecuciones.marcarSubido(p.ejecucionId, p.indice, op, como);
      this.anotados.update((m) => ({ ...m, [clave]: true }));
    } catch (err) {
      this.toast.aviso('No se anotó en el historial', mensajeDeError(err));
    }
  }

  /** Carga los comprobantes en Xubio por su API y muestra cómo le fue a cada uno. */
  protected async cargarEnXubio(r: ResultadoConversion, i: number, op: 'Ventas' | 'Compras'): Promise<void> {
    if (!this.perspectiva.canEdit()) return;
    const empresa = this.empresaDe(r, i);
    const zip = r.zips[op];
    const clave = `${i}-${op}`;
    if (!zip || !empresa || this.cargandoXubio() || this.cargados()[clave]) return;
    const guardar = this.guardarArchivo();
    const seguir = await this.alertas.confirmar(
      `Subir ${op} a Xubio`,
      `Se van a cargar ${r.partidas[op]} ${r.partidas[op] === 1 ? 'comprobante' : 'comprobantes'} de ${op} en la empresa «${empresa}».`,
      'Subir a Xubio',
      [
        ...(guardar ? ['Una copia del archivo se descarga en tu computadora.'] : []),
        `Cada comprobante va con el producto más usado de ese ${op === 'Compras' ? 'proveedor' : 'cliente'} en Xubio.`,
        `Si un ${op === 'Compras' ? 'proveedor' : 'cliente'} no está en Xubio, se crea con el nombre y la CUIT de ARCA.`,
        'Los que ya están en Xubio no se repiten.',
        'Lo que la API no acepta (tiques, moneda extranjera) lo importa el bot al final: puede tardar unos minutos.',
      ],
    );
    if (!seguir) return;
    if (guardar) this.bajar(zip, 'application/zip');
    this.cargandoXubio.set(clave);
    const terminar = this.actividad.empezar('/convertir-aux', `Subiendo ${op} de ${empresa} a Xubio`);
    const anotar = (resultado: 'importado' | 'revisar') =>
      this.subidas.anotar({ empresa, operacion: op, comprobantes: r.partidas[op] ?? 0, periodo: r.periodo ?? '', resultado });
    this.estadoXubio.update((m) => {
      const { [clave]: _, ...resto } = m;
      return resto;
    });
    try {
      // El .zip de esta operación; si vino del control, el de ARCA tal cual.
      const subir = (repetir = false) => this.api.cargarEnXubio(empresa, op, zip.contenido, zip.original ? { nombre: zip.nombre } : undefined, repetir);
      let res = await subir();
      const repetidos = preguntaRepetir(res);
      if (repetidos && (await this.alertas.confirmar('El bot ya subió estos comprobantes', '¿Los subo de nuevo?', 'Subir de nuevo', repetidos))) {
        res = await subir(true);
      }
      const detalle = detalleDeCarga(res);
      this.estadoXubio.update((m) => ({ ...m, [clave]: { ok: res.importado === true, texto: `${op}: ${res.mensaje}`, detalle } }));
      if (res.importado === true) {
        this.cargados.update((m) => ({ ...m, [clave]: true }));
        this.toast.ok('Cargado en Xubio', `${op} · ${empresa}: ${res.mensaje}`);
        anotar('importado');
        const p = this.precargaDe(r);
        if (p) void this.anotarSubido(p, op, clave, 'xubio');
      } else if (res.importado === null) {
        // El botón queda: volver a subir manda solo lo que no entró.
        this.toast.aviso('Revisá lo que no entró', `${op}: ${res.mensaje}`);
        anotar('revisar');
      } else {
        this.toast.error('No se cargó ninguno', `${op} · ${empresa}`);
      }
    } catch (err) {
      this.estadoXubio.update((m) => ({ ...m, [clave]: { ok: false, texto: mensajeDeError(err, 'No se pudo usar Xubio.') } }));
    } finally {
      this.cargandoXubio.set(null);
      terminar();
    }
  }

  protected readonly todosLosZips = computed(() => (this.resultados() ?? []).flatMap((r) => Object.values(r.zips).filter((z) => !!z)));
  /** El informe de arriba: clientes en los que no hubo nada que convertir. */
  protected readonly sinPartidas = computed(() =>
    (this.resultados() ?? [])
      .filter((r) => !r.error && !Object.keys(r.zips).length)
      .map((r) => `${r.cliente}${r.periodo ? ' · ' + r.periodo : ''}: todo lo de ARCA ya está en el Libro IVA de Xubio (${Object.keys(r.partidas).join(' y ')}). No se generó archivo.`),
  );

  protected elegir(ev: Event): void {
    const input = ev.target as HTMLInputElement;
    this.sumar(Array.from(input.files ?? []));
    input.value = '';
  }

  /** Pasar por encima de algo de adentro no es salir. */
  protected salir(ev: DragEvent): void {
    if (!(ev.currentTarget as HTMLElement).contains(ev.relatedTarget as Node | null)) this.encima.set(false);
  }

  /** «112026» → «11/2026»; cualquier otra cosa queda igual. */
  protected mesLindo(p: string): string {
    return p.replace(/^(\d{2})(\d{4})$/, '$1/$2');
  }

  /** «1 comprobante», «7 comprobantes». */
  protected cuantos(n: number, que: string): string {
    return `${n} ${que}${n === 1 ? '' : 's'}`;
  }

  protected soltar(ev: DragEvent): void {
    ev.preventDefault();
    this.encima.set(false);
    this.sumar(Array.from(ev.dataTransfer?.files ?? []));
  }

  private sumar(archivos: File[]): void {
    const validos = archivos.filter((a) => FORMATOS.test(a.name));
    const fuera = archivos.filter((a) => !validos.includes(a));
    const motivo = !fuera.length
      ? null
      : fuera.some((a) => IMAGEN.test(a.name))
        ? 'Acá no se leen fotos ni capturas: usá «Conversor de facturas». Se aceptan Excel, CSV y PDF.'
        : 'Se aceptan Excel, CSV y PDF.';
    // Con lo que vino del control a la vista, el cartel lo taparía: va como aviso.
    if (motivo && this.precarga()) this.toast.aviso('Ese archivo no va acá', motivo);
    else this.error.set(motivo);
    if (!validos.length) return; // Lo que ya estaba cargado queda como estaba.
    const ya = new Set(this.elegidos().map((e) => e.archivo.name));
    const nuevos = validos.filter((a) => !ya.has(a.name)).map((archivo) => {
      const m = NOMBRE_AUX.exec(archivo.name);
      const base = archivo.name.replace(/\.[^.]+$/, '');
      return { archivo, operacion: m ? capitalizar(m[1]) : etiquetaDe(archivo.name), cliente: m ? m[3] : base };
    });
    this.elegidos.update((l) => [...l, ...nuevos]);
    if (this.precarga()) this.quitarPrecarga();
    this.resultados.set(null);
    this.empresas.set({});
    this.estadoXubio.set({});
    this.cargados.set({});
    this.revision.set([]);
    this.informe.set([]);
  }

  protected quitar(i: number): void {
    this.elegidos.update((l) => l.filter((_, j) => j !== i));
  }

  protected limpiar(): void {
    this.elegidos.set([]);
    this.resultados.set(null);
    this.revision.set([]);
    this.informe.set([]);
    this.error.set(null);
  }

  protected async convertir(): Promise<void> {
    if (this.convirtiendo() || !this.elegidos().length) return;
    this.convirtiendo.set(true);
    const terminar = this.actividad.empezar('/convertir-aux', 'Preparando los archivos');
    this.error.set(null);
    try {
      const archivos = await Promise.all(this.elegidos().map(async (e) => ({ nombre: e.archivo.name, contenido: await base64De(e.archivo, e.archivo.name) })));
      // Los AUX (por el nombre) van directo; el resto se lee y, si alguno resulta
      // ser un AUX con otro nombre, vuelve marcado y también va por convertirAux.
      let aux = archivos.filter((a) => NOMBRE_AUX.test(a.nombre));
      const otros = archivos.filter((a) => !NOMBRE_AUX.test(a.nombre));
      this.revision.set([]);
      this.informe.set([]);
      if (otros.length) {
        const leido = await this.api.extraerComprobantes(otros);
        const auxPorContenido = new Set(leido.archivos.filter((a) => a.tipo === 'aux').map((a) => a.nombre));
        aux = [...aux, ...otros.filter((a) => auxPorContenido.has(a.nombre))];
        this.informe.set(leido.archivos.filter((a) => a.tipo !== 'aux'));
        this.revision.set(leido.comprobantes.map((c) => ({ ...c, avisos: validarComprobante(c) })));
        if (leido.comprobantes.length) {
          this.toast.info('Revisá lo leído', `${leido.comprobantes.length} ${leido.comprobantes.length === 1 ? 'comprobante leído' : 'comprobantes leídos'}: revisalos antes de prepararlos.`);
        }
      }
      if (!aux.length) {
        this.resultadosAux = [];
        this.resultados.set(null);
        return;
      }
      const r = await this.api.convertirAux(aux);
      this.resultadosAux = r.resultados;
      this.resultados.set(r.resultados);
      this.cargados.set({});
      this.estadoXubio.set({});
      const ok = r.resultados.reduce((n, x) => n + Object.keys(x.zips).length, 0);
      if (ok) this.toast.ok('Listo', `${ok} ${ok === 1 ? 'archivo .zip listo' : 'archivos .zip listos'} para Xubio.`);
      const vacios = r.resultados.filter((x) => !x.error && !Object.keys(x.zips).length).length;
      if (vacios) {
        this.toast.info(
          'Nada para subir',
          vacios === 1 ? 'Un cliente no tiene nada para convertir: todo ARCA está en su Libro IVA.' : `${vacios} clientes no tienen nada para convertir: todo ARCA está en su Libro IVA.`,
        );
      }
    } catch (err) {
      this.error.set(mensajeDeError(err, 'No se pudieron convertir los AUX.'));
    } finally {
      this.convirtiendo.set(false);
      terminar();
    }
  }

  /** Los comprobantes revisados al paso 2, junto a lo convertido de los AUX. */
  protected async prepararComprobantes(): Promise<void> {
    const incluidos = this.revision().filter((c) => c.incluir);
    if (this.preparando() || !incluidos.length) return;
    this.preparando.set(true);
    const terminar = this.actividad.empezar('/convertir-aux', 'Preparando los comprobantes');
    this.error.set(null);
    try {
      const r = await this.api.prepararComprobantes(incluidos);
      this.resultados.set([...this.resultadosAux, ...r.resultados]);
      this.empresas.set({});
      this.cargados.set({});
      this.estadoXubio.set({});
      const ok = r.resultados.reduce((n, x) => n + Object.keys(x.zips).length, 0);
      if (ok) this.toast.ok('Listo', `${ok} ${ok === 1 ? 'archivo .zip listo' : 'archivos .zip listos'} para Xubio.`);
    } catch (err) {
      this.error.set(mensajeDeError(err, 'No se pudieron preparar los comprobantes.'));
    } finally {
      this.preparando.set(false);
      terminar();
    }
  }

  protected bajar(archivo: { nombre: string; contenido: string }, tipo: string): void {
    const bytes = Uint8Array.from(atob(archivo.contenido), (c) => c.charCodeAt(0));
    descargarBlob(archivo.nombre, new Blob([bytes], { type: tipo }));
  }

  protected descargarTodos(): void {
    // Uno tras otro: algunos navegadores bloquean varias descargas simultáneas.
    this.todosLosZips().forEach((z, i) => setTimeout(() => this.bajar(z, 'application/zip'), i * 300));
  }
}

const FORMATOS = /\.(xlsx|xls|csv|pdf)$/i;
const IMAGEN = /\.(jpe?g|png|webp|bmp|tiff?|heic|gif)$/i;

/** Solo para la etiqueta: el servidor detecta la operación por el contenido. */
export function etiquetaDe(nombre: string): string {
  if (/\.pdf$/i.test(nombre)) return 'PDF';
  if (/\.csv$/i.test(nombre)) return 'CSV';
  const n = nombre.toLowerCase();
  const ventas = /venta|emitid/.test(n);
  const compras = /compra|recibid/.test(n);
  return ventas && !compras ? 'Ventas' : compras && !ventas ? 'Compras' : 'Excel';
}

function normalizar(s: string): string {
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

function capitalizar(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();
}

/** El archivo en base64 (sin el prefijo «data:…;base64,»). */
function base64De(archivo: Blob, nombre: string): Promise<string> {
  return new Promise((ok, mal) => {
    const lector = new FileReader();
    lector.onload = () => ok(String(lector.result).split(',', 2)[1] ?? '');
    lector.onerror = () => mal(new Error(`No se pudo leer «${nombre}».`));
    lector.readAsDataURL(archivo);
  });
}
