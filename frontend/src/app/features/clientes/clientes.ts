import { Component, DestroyRef, computed, effect, inject, input, signal } from '@angular/core';
import { CuitPipe, formatearCuit } from '../../core/cuit.pipe';
import { Cliente, ClienteEntrada, mensajeDeError } from '../../core/models';
import { AccesoClientesService } from '../../core/services/acceso-clientes.service';
import { ClientesStore } from '../../core/services/clientes.store';
import { PerspectivaService } from '../../core/services/perspectiva.service';
import { SesionService } from '../../core/services/sesion.service';
import { Alerta } from '../../core/ui/alerta';
import { Avatar } from '../../core/ui/avatar';
import { Encabezado } from '../../core/ui/encabezado';
import { Icono } from '../../core/ui/icono';
import { BorradorGmail } from '../ejecucion/hallazgos/borrador-gmail';
import { ClienteForm } from './cliente-form';
import { UsuarioBot } from './usuario-bot';
import { leerClientesJson } from './clientes-json';
import { leerClientesExcel } from './clientes-excel';

/** De dónde se cargan varios clientes de una vez (el de a uno abre la ficha). */
const FORMAS = [
  {
    id: 'excel', opcion: 'Excel',
    detalle: 'Un .xlsx o .csv con nombre y CUIT. Los que ya están se actualizan. Las claves se cargan después, en cada ficha.',
  },
  {
    id: 'json', opcion: 'JSON',
    detalle: 'Trae el CUIT y la credencial de la API de Xubio. De los que ya están se actualiza solo lo que traiga.',
  },
  {
    id: 'estudio', opcion: 'Del estudio',
    detalle: 'Suma los clientes del estudio que falten y les copia la clave fiscal si ya la cargaste en uno. No duplica.',
  },
] as const;
type FormaId = (typeof FORMAS)[number]['id'];

/** Los nombres; si son muchos, los primeros y cuántos más: el aviso no tapa la pantalla. */
const listar = (nombres: string[]): string =>
  nombres.length > 6 ? `${nombres.length} clientes (${nombres.slice(0, 4).join(', ')} y ${nombres.length - 4} más)` : nombres.join(', ');

@Component({
  selector: 'app-clientes',
  imports: [CuitPipe, Alerta, Avatar, Encabezado, Icono, ClienteForm, BorradorGmail, UsuarioBot],
  template: `
    <app-encabezado titulo="Clientes">
      @if (acceso.desbloqueado()) {
        @if (acceso.configurada() && !sesion.conectado()) { <button type="button" class="mf-btn mf-btn-suave" (click)="bloquear()" title="Vuelve a pedir la contraseña">Bloquear</button> }
        <app-borrador-gmail [boton]="true" />
        <button type="button" class="mf-btn mf-btn-suave" (click)="alternarLado('bot')" [attr.aria-expanded]="ladoVisible() === 'bot'" title="El usuario con el que la app entra a Xubio">Usuario de Xubio</button>
        <span class="cl-agregar" data-tour="nuevo-cliente">
          <button type="button" class="mf-btn mf-btn-suave" (click)="alternarLado('varios')" [attr.aria-expanded]="ladoVisible() === 'varios'" [disabled]="!perspectiva.editaClientes()" [attr.title]="bloqueoClientes()">Cargar varios</button>
          <button type="button" class="mf-btn" (click)="abrir(null)" [disabled]="!perspectiva.editaClientes()" [attr.title]="bloqueoClientes()"><app-icono nombre="mas" [tam]="17" /> Agregar cliente</button>
        </span>
      }
    </app-encabezado>

    @if (acceso.configurada() === null) {
      <p class="mf-tenue">Cargando…</p>
    } @else if (!acceso.desbloqueado()) {
      <!-- Candado liviano: solo esta sección, «Nuevo control» sigue abierto -->
      <section class="mf-panel mx-auto mt-6 max-w-sm" aria-labelledby="t-candado">
        <form class="flex flex-col gap-3" (submit)="$event.preventDefault(); entrar()">
          <h2 id="t-candado" class="m-0 text-base">
            {{ acceso.configurada() ? 'Clientes protegidos' : 'Elegí una contraseña para Clientes' }}
          </h2>
          <p class="mf-ayuda m-0">
            @if (acceso.configurada()) {
              Escribí la contraseña para ver y editar los clientes.
            } @else {
              Se pide una sola vez en esta computadora. Mínimo 8 caracteres.
            }
          </p>
          <span class="relative block">
          <input
            class="mf-input mf-con-ver"
            [type]="verClave() ? 'text' : 'password'"
            [autocomplete]="acceso.configurada() ? 'current-password' : 'new-password'"
            [value]="clave()"
            (input)="clave.set($any($event.target).value)"
            aria-label="Contraseña de Clientes"
            placeholder="Contraseña"
            autofocus
          />
            <button type="button" class="mf-btn-link absolute inset-y-0 right-3 text-xs" (click)="verClave.update((v) => !v)" [attr.aria-pressed]="verClave()" [attr.aria-label]="verClave() ? 'Ocultar la contraseña' : 'Ver la contraseña'">
              {{ verClave() ? 'Ocultar' : 'Ver' }}
            </button>
          </span>
          @if (errorClave(); as e) { <p class="mf-ayuda m-0 text-red-600" role="alert">{{ e }}</p> }
          <button type="submit" class="mf-btn" [disabled]="!clave() || entrando()">
            {{ entrando() ? 'Entrando…' : acceso.configurada() ? 'Entrar' : 'Guardar y entrar' }}
          </button>
        </form>
      </section>
    } @else {

    @if (store.error(); as e) { <app-alerta nivel="error" titulo="No se pudieron cargar los clientes." [mensajes]="[e]" /> }
    @if (!perspectiva.editaClientes()) {
      <app-alerta nivel="info" [mensajes]="['Tu perfil solo permite ver los clientes. Si falta un dato, pedíselo a quien los carga.']" />
    }
    @if (guardadoRecien(); as g) {
      <app-alerta nivel="ok" [mensajes]="['Se guardó ' + g + '.']" [descartable]="true" (cerrado)="guardadoRecien.set(null)" />
    }
    @if (avisoPrecarga(); as a) {
      <app-alerta [nivel]="a.nivel" [mensajes]="a.mensajes" [descartable]="true" (cerrado)="avisoPrecarga.set(null)" />
    }

    <!-- La lista ocupa todo; el panel de la derecha aparece solo cuando se abre algo -->
    <div class="cl-grilla" [class.cl-grilla-con-panel]="ladoVisible()">
      <section class="cl-card cl-lista" aria-label="Clientes" data-tour="lista-clientes">
        <div class="cl-lista-cab">
          <label class="cl-buscar">
            <app-icono nombre="buscar" [tam]="18" />
            <input class="mf-input" type="search" [value]="busqueda()" (input)="busqueda.set($any($event.target).value)" placeholder="Buscar por nombre, CUIT o mail" aria-label="Buscar cliente" />
          </label>
          <div class="cl-filtros" role="group" aria-label="Filtrar clientes">
            @for (f of filtros(); track f.id) {
              <button type="button" class="cl-filtro" [class.activo]="filtro() === f.id" [attr.aria-pressed]="filtro() === f.id" (click)="filtro.set(f.id)">
                {{ f.texto }} <span class="cl-filtro-num">{{ f.cantidad }}</span>
              </button>
            }
          </div>
        </div>

        <div class="cl-tabla">
          <table>
            <thead>
              <tr>
                <th>Cliente</th>
                <th class="cl-opcional">CUIT</th>
                <th class="cl-opcional">CUIT de ingreso</th>
                <th class="cl-opcional">Mail</th>
                <th>Datos</th>
              </tr>
            </thead>
            <tbody>
              @for (c of visibles(); track c.nombre) {
                <tr [class.clicable]="perspectiva.editaClientes()" [class.activo]="formAbierto() && editando()?.nombre === c.nombre" (click)="abrir(c)">
                  <td>
                    <span class="cl-quien">
                      <app-avatar [nombre]="c.nombre" />
                      <span class="min-w-0">
                        @if (perspectiva.editaClientes()) {
                          <button type="button" class="cl-nombre" [title]="c.nombre" [attr.aria-label]="'Editar ' + c.nombre" (click)="$event.stopPropagation(); abrir(c)">{{ c.nombre }}</button>
                        } @else {
                          <span class="cl-nombre" [title]="c.nombre">{{ c.nombre }}</span>
                        }
                        <span class="cl-datos mono">{{ c.arca.cuit_representado ? (c.arca.cuit_representado | cuit) : 'Sin CUIT' }}</span>
                      </span>
                    </span>
                  </td>
                  <td class="mono cl-opcional">{{ c.arca.cuit_representado ? (c.arca.cuit_representado | cuit) : '—' }}</td>
                  <td class="mono cl-opcional">{{ c.arca.cuit_login ? (c.arca.cuit_login | cuit) : '—' }}</td>
                  <td class="cl-mail cl-opcional" [title]="c.email ?? ''">{{ c.email || '—' }}</td>
                  <td>
                    @if (c.faltantes.length) {
                      <span class="cl-falta" [title]="'Falta: ' + c.faltantes.join(', ')">Falta {{ queFalta(c) }}</span>
                    } @else {
                      <span class="cl-completo"><app-icono nombre="ok" [tam]="16" /> Completo</span>
                    }
                  </td>
                </tr>
              } @empty {
                <tr>
                  <td colspan="5">
                    <div class="cl-vacio">
                      @if (store.cargando() && !store.cargado()) {
                        Cargando clientes…
                      } @else if (busqueda() || filtro() !== 'todos') {
                        <strong>Ningún cliente coincide</strong>
                        <button type="button" class="mf-btn mf-btn-suave" (click)="busqueda.set(''); filtro.set('todos')">Ver todos</button>
                      } @else {
                        <strong>Todavía no hay clientes</strong>
                        <span>Cargá el primero con «Agregar cliente», o varios de una vez desde un Excel.</span>
                      }
                    </div>
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      </section>

      @if (ladoVisible(); as lado) {
      <aside class="cl-lado" [attr.aria-label]="lado === 'ficha' ? 'Datos del cliente' : lado === 'bot' ? 'Usuario de Xubio' : 'Cargar varios clientes'">
        @if (lado === 'ficha') {
          <app-cliente-form class="contents" [enPanel]="true" [(abierto)]="formAbierto" [cliente]="editando()" (guardado)="guardadoRecien.set($event)" />
        } @else if (lado === 'bot') {
          <app-usuario-bot (cerrar)="lado_.set(null)" />
        } @else {
          <section class="cl-card cl-json" aria-labelledby="t-agregar">
            <header class="cl-json-cab">
              <h2 id="t-agregar">Cargar varios clientes</h2>
              <button type="button" class="mf-icono-btn" (click)="cerrarLado()" [disabled]="importando() || importandoExcel() || precargando()" aria-label="Cerrar"><app-icono nombre="cerrar" /></button>
            </header>
            <div class="mf-segmentado cl-formas" role="radiogroup" aria-label="De dónde salen">
              @for (o of formas; track o.id) {
                <label [class.activo]="forma().id === o.id">
                  <input type="radio" class="sr-only" name="forma-carga" [checked]="forma().id === o.id" (change)="elegirForma(o.id)" [disabled]="importando() || importandoExcel() || precargando()" />
                  {{ o.opcion }}
                </label>
              }
            </div>
            @if (forma(); as f) {
              <p class="mf-ayuda m-0">{{ f.detalle }}</p>
              @if (f.id === 'excel') {
                <input #inputExcel type="file" class="cl-archivo" accept=".xlsx,.xls,.csv" aria-label="Archivo Excel de clientes" aria-describedby="cl-excel-estado"
                  (change)="alElegirExcel($event)" [disabled]="!perspectiva.editaClientes() || importandoExcel()" />
                <div id="cl-excel-estado" class="cl-json-estado" aria-live="polite">
                  @if (leyendoExcel()) {
                    <span class="mf-tenue">Leyendo archivo…</span>
                  } @else if (lecturaExcel(); as l) {
                    @if (l.error) {
                      <span class="cl-json-mal">{{ l.error }}</span>
                    } @else {
                      <p class="mf-tenue m-0 mb-1.5">{{ l.clientes.length }} {{ l.clientes.length === 1 ? 'cliente detectado' : 'clientes detectados' }}.</p>
                      <ul class="cl-json-detectados">
                        @for (c of l.clientes; track c.nombre) {
                          <li>
                            <span class="cl-json-nombre" [title]="c.nombre">{{ c.nombre }}</span>
                            <span class="mf-badge" [class.mf-badge-acento]="!c.existe" [class.mf-badge-aviso]="c.existe">{{ c.existe ? 'Se actualiza' : 'Nuevo' }}</span>
                          </li>
                        }
                      </ul>
                    }
                  }
                </div>
                @if (nombreArchivoExcel()) {
                  <div class="cl-json-pie">
                    <button type="button" class="mf-btn-link" (click)="limpiarExcel(inputExcel)" [disabled]="importandoExcel()">Quitar</button>
                    <button type="button" class="mf-btn" (click)="importarExcel()" [disabled]="!lecturaExcel()?.clientes?.length || !perspectiva.editaClientes() || importandoExcel()" [attr.title]="bloqueoClientes()">
                      {{ importandoExcel() ? 'Guardando…' : textoCargarExcel() }}
                    </button>
                  </div>
                }
              } @else if (f.id === 'json') {
                <input #inputJson type="file" class="cl-archivo" accept=".json,.txt,application/json" aria-label="Archivo JSON de clientes" aria-describedby="cl-json-estado"
                  (change)="alElegirJson($event)" [disabled]="!perspectiva.editaClientes() || importando()" />
                <!-- Con un archivo elegido no se muestra el texto: trae claves -->
                @if (!archivoJson()) {
                <span class="mf-ayuda">o pegá el texto:</span>
                <textarea class="cl-json-texto" rows="4" spellcheck="false" autocomplete="off"
                  placeholder='{"EMPRESA S.A.": {"cuit": "…", "client_id": "…", "client_secret": "…"}}'
                  aria-label="JSON de clientes" aria-describedby="cl-json-estado" [value]="json()" (input)="json.set($any($event.target).value)"
                  [disabled]="!perspectiva.editaClientes() || importando()"></textarea>
                }
                <div id="cl-json-estado" class="cl-json-estado" aria-live="polite">
                  @if (lecturaJson(); as l) {
                    @if (l.error) {
                      <span class="cl-json-mal">{{ l.error }}</span>
                    } @else {
                      <p class="mf-tenue m-0 mb-1.5">{{ l.clientes.length }} {{ l.clientes.length === 1 ? 'cliente detectado' : 'clientes detectados' }}: {{ l.nuevos }} {{ l.nuevos === 1 ? 'nuevo' : 'nuevos' }}, {{ l.clientes.length - l.nuevos }} para actualizar.</p>
                      <ul class="cl-json-detectados">
                        @for (c of l.clientes; track c.nombre) {
                          <li>
                            <span class="cl-json-nombre" [title]="c.nombre">{{ c.nombre }}</span>
                            @if (c.api) { <span class="mf-badge mf-badge-ok" title="Trae el Client ID y el Secret ID">API</span> }
                            <span class="mf-badge" [class.mf-badge-acento]="!c.existe" [class.mf-badge-aviso]="c.existe">{{ c.existe ? 'Se actualiza' : 'Nuevo' }}</span>
                          </li>
                        }
                      </ul>
                    }
                  }
                </div>
                <div class="cl-json-pie">
                  @if (json() || archivoJson()) {
                    <button type="button" class="mf-btn-link" (click)="limpiarJson(inputJson)" [disabled]="importando()">{{ archivoJson() ? 'Quitar' : 'Limpiar' }}</button>
                  }
                  <button type="button" class="mf-btn" (click)="importarJson()" [disabled]="!lecturaJson()?.clientes?.length || !perspectiva.editaClientes() || importando()" [attr.title]="bloqueoClientes()">
                    {{ importando() ? 'Guardando…' : textoCargar() }}
                  </button>
                </div>
              } @else {
                <div class="cl-json-pie">
                  <button type="button" class="mf-btn" (click)="precargar()" [disabled]="precargando() || !perspectiva.editaClientes()" [attr.title]="bloqueoClientes()">
                    {{ precargando() ? 'Agregando…' : 'Agregar los del estudio' }}
                  </button>
                </div>
              }
            }
          </section>
        }
      </aside>
      }
    </div>

    }

    @if (!anchoGrande()) {
      <app-cliente-form [(abierto)]="formAbierto" [cliente]="editando()" (guardado)="guardadoRecien.set($event)" />
    }
  `,
})
export class ClientesPantalla {
  protected readonly store = inject(ClientesStore);
  protected readonly acceso = inject(AccesoClientesService);
  protected readonly perspectiva = inject(PerspectivaService);
  protected readonly sesion = inject(SesionService);
  /** Por qué están bloqueados los botones de edición (title). */
  protected readonly bloqueoClientes = computed(() =>
    this.perspectiva.editaClientes() ? null : 'Tu perfil solo permite ver y descargar',
  );

  /** `?buscar=…`: el cliente elegido en el buscador de la barra. */
  readonly buscar = input<string>();
  protected readonly busqueda = signal('');
  /** Qué clientes se muestran (los botones de arriba de la tabla). */
  protected readonly filtro = signal<'todos' | 'faltantes' | 'sin_clave' | 'sin_api'>('todos');
  /** Pantalla ancha: el cliente se edita en el panel de la derecha, no en una ventana. */
  protected readonly anchoGrande = signal(typeof matchMedia !== 'undefined' && matchMedia('(min-width: 1024px)').matches);
  protected readonly formAbierto = signal(false);
  protected readonly editando = signal<Cliente | null>(null);
  protected readonly guardadoRecien = signal<string | null>(null);

  protected readonly clave = signal('');
  /** «Ver» de la contraseña de Clientes. */
  protected readonly verClave = signal(false);
  protected readonly entrando = signal(false);
  protected readonly errorClave = signal<string | null>(null);
  protected readonly precargando = signal(false);
  protected readonly avisoPrecarga = signal<{ nivel: 'ok' | 'info' | 'error'; mensajes: string[] } | null>(null);

  protected readonly formas = FORMAS;
  private readonly formaId = signal<FormaId>('excel');
  protected readonly forma = computed(() => FORMAS.find((f) => f.id === this.formaId())!);

  /** Lo que se abrió a la derecha de la lista, además de la ficha. */
  protected readonly lado_ = signal<'varios' | 'bot' | null>(null);
  /** La ficha manda; en pantalla chica se abre en su propia ventana. */
  protected readonly ladoVisible = computed(() => (this.formAbierto() && this.anchoGrande() ? ('ficha' as const) : this.lado_()));

  protected alternarLado(cual: 'varios' | 'bot'): void {
    if (this.importando() || this.importandoExcel() || this.precargando()) return;
    const abierto = this.ladoVisible() === cual;
    this.cerrarLado();
    if (!abierto) this.lado_.set(cual);
  }

  protected cerrarLado(): void {
    this.formAbierto.set(false);
    this.limpiarExcel();
    this.limpiarJson();
    this.lado_.set(null);
  }

  /** «la clave fiscal y la API de Xubio»: qué le falta, en pocas palabras. */
  protected queFalta(c: Cliente): string {
    const corto: Record<string, string> = {
      'CUIT de ingreso a ARCA': 'la CUIT de ingreso', 'Clave fiscal': 'la clave fiscal',
      'CUIT representado': 'la CUIT', 'Credencial de la API de Xubio': 'la API de Xubio',
    };
    if (c.faltantes.length > 2) return `cargar ${c.faltantes.length} datos`;
    return c.faltantes.map((f) => corto[f] ?? f).join(' y ');
  }

  protected elegirForma(id: FormaId): void {
    if (!this.perspectiva.editaClientes()) return;
    this.avisoPrecarga.set(null);
    this.limpiarExcel();
    this.limpiarJson();
    this.formaId.set(id);
  }

  protected readonly sinClave = computed(() => this.store.lista().filter((c) => !c.arca.tiene_clave).length);

  protected readonly visibles = computed(() => {
    const q = this.busqueda().trim().toLocaleLowerCase('es');
    const digitos = q.replace(/\D/g, '');
    return this.store
      .lista()
      .filter((c) => {
        const f = this.filtro();
        if (f === 'faltantes') return c.faltantes.length > 0;
        if (f === 'sin_clave') return !c.arca.tiene_clave;
        if (f === 'sin_api') return !c.libro_propio && !c.xubio?.tiene_secreto;
        return true;
      })
      .filter(
        (c) =>
          !q ||
          c.nombre.toLocaleLowerCase('es').includes(q) ||
          (c.email ?? '').toLocaleLowerCase('es').includes(q) ||
          (digitos.length >= 3 && (c.arca.cuit_representado.includes(digitos) || c.arca.cuit_login.includes(digitos))),
      );
  });

  protected readonly filtros = computed(() => {
    return [
      { id: 'todos' as const, texto: 'Todos', cantidad: this.store.lista().length },
      { id: 'faltantes' as const, texto: 'Incompletos', cantidad: this.store.incompletos() },
      { id: 'sin_clave' as const, texto: 'Sin clave fiscal', cantidad: this.sinClave() },
      { id: 'sin_api' as const, texto: 'Sin API de Xubio', cantidad: this.store.lista().filter((c) => !c.libro_propio && !c.xubio?.tiene_secreto).length },
      // Los que están en cero no dicen nada: no se muestran.
    ].filter((f) => f.id === 'todos' || f.cantidad > 0 || f.id === this.filtro());
  });

  constructor() {
    effect(() => {
      const q = this.buscar();
      if (!q) return;
      this.filtro.set('todos');
      this.busqueda.set(q);
    });
    if (typeof matchMedia !== 'undefined') {
      const consulta = matchMedia('(min-width: 1024px)');
      const cambiar = (e: MediaQueryListEvent) => this.anchoGrande.set(e.matches);
      consulta.addEventListener('change', cambiar);
      inject(DestroyRef).onDestroy(() => consulta.removeEventListener('change', cambiar));
    }
    void this.acceso.revisar();
    void this.store.cargar(true);
  }

  protected async entrar(): Promise<void> {
    this.entrando.set(true);
    this.errorClave.set(null);
    try {
      await this.acceso.entrar(this.clave());
      this.clave.set('');
      void this.store.cargar(true);
    } catch (e) {
      this.errorClave.set(mensajeDeError(e, 'No se pudo verificar la contraseña.'));
    } finally {
      this.entrando.set(false);
    }
  }

  protected async bloquear(): Promise<void> {
    this.cerrarLado();
    this.avisoPrecarga.set(null);
    this.guardadoRecien.set(null);
    await this.acceso.bloquear();
  }

  protected async precargar(): Promise<void> {
    if (!this.perspectiva.editaClientes()) return;
    this.precargando.set(true);
    this.avisoPrecarga.set(null);
    try {
      const r = await this.store.precargar();
      const lista = (nombres: string[]) => nombres.join(', ').replace(/\.$/, '');
      const mensajes: string[] = [];
      if (r.agregados.length) mensajes.push(`Se agregaron ${r.agregados.length}: ${lista(r.agregados)}.`);
      if (r.completados.length) mensajes.push(`Se completó la clave fiscal de ${r.completados.length}: ${lista(r.completados)}.`);
      if (r.ya_estaban.length) mensajes.push(`Ya estaban ${r.ya_estaban.length}.`);
      if (!r.con_clave) {
        mensajes.push(`Falta la clave fiscal del CUIT de ingreso ${formatearCuit(r.cuit_ingreso)}: cargala editando uno de ellos y volvé a precargar para que se copie al resto.`);
      }
      const hubo = r.agregados.length || r.completados.length;
      this.avisoPrecarga.set({ nivel: hubo ? 'ok' : 'info', mensajes: mensajes.length ? mensajes : ['No había nada para agregar.'] });
      this.cerrarLado();
    } catch (e) {
      this.avisoPrecarga.set({ nivel: 'error', mensajes: [mensajeDeError(e, 'No se pudieron precargar los clientes.')] });
    } finally {
      this.precargando.set(false);
    }
  }

  /** El JSON de «Desde un JSON»: lo pegado o lo que trae el archivo. */
  protected readonly json = signal('');
  protected readonly archivoJson = signal('');
  protected readonly importando = signal(false);

  /** Lo que se detecta en el JSON mientras se escribe (null con el cuadro vacío). */
  protected readonly lecturaJson = computed(() => {
    if (!this.json().trim()) return this.archivoJson() ? { clientes: [], nuevos: 0, error: 'El archivo está vacío.' } : null;
    try {
      const clientes = leerClientesJson(this.json()).map((c) => ({ nombre: c.nombre, existe: !!this.existente(c.nombre), api: !!c.xubio }));
      return { clientes, nuevos: clientes.filter((c) => !c.existe).length, error: null };
    } catch (e) {
      return { clientes: [], nuevos: 0, error: mensajeDeError(e, 'No se pudo leer el JSON.') };
    }
  });

  protected async alElegirJson(evento: Event): Promise<void> {
    const input = evento.target as HTMLInputElement;
    const archivo = input.files?.[0];
    this.limpiarJson();
    if (!archivo) return;
    try {
      const datos = await archivo.arrayBuffer();
      let texto: string;
      try {
        texto = new TextDecoder('utf-8', { fatal: true }).decode(datos);
      } catch {
        texto = new TextDecoder('windows-1252').decode(datos); // guardado como «ANSI» en el Bloc de notas
      }
      // Mientras se leía se eligió otro, o se salió de esta forma.
      if (input.files?.[0] !== archivo || !input.isConnected) return;
      this.json.set(texto);
      this.archivoJson.set(archivo.name);
    } catch (e) {
      this.avisoPrecarga.set({ nivel: 'error', mensajes: [mensajeDeError(e, 'No se pudo leer el archivo.')] });
    }
  }

  protected limpiarJson(input?: HTMLInputElement): void {
    this.json.set('');
    this.archivoJson.set('');
    if (input) input.value = '';
  }

  protected readonly textoCargar = computed(() => {
    const n = this.lecturaJson()?.clientes.length ?? 0;
    return n > 1 ? `Cargar ${n} clientes` : 'Cargar cliente';
  });

  /** El cliente ya cargado con ese nombre (sin mayúsculas ni punto final). */
  private existente(nombre: string): Cliente | undefined {
    const clave = (n: string) => n.trim().replace(/\.+$/, '').toLocaleLowerCase('es');
    return this.store.lista().find((c) => clave(c.nombre) === clave(nombre));
  }

  /** «Cargar»: da de alta (o actualiza, si ya está) cada cliente del JSON. */
  protected async importarJson(): Promise<void> {
    if (!this.perspectiva.editaClientes() || this.importando()) return;
    let clientes;
    try {
      clientes = leerClientesJson(this.json());
    } catch (e) {
      this.avisoPrecarga.set({ nivel: 'error', mensajes: [mensajeDeError(e, 'No se pudo leer el JSON.')] });
      return;
    }
    this.importando.set(true);
    this.avisoPrecarga.set(null);
    this.guardadoRecien.set(null);
    const agregados: string[] = [];
    const actualizados: string[] = [];
    const errores: string[] = [];
    for (const datos of clientes) {
      const existente = this.existente(datos.nombre);
      try {
        // Uno que ya estaba conserva su nombre y su mail si el JSON no los trae.
        await this.store.guardar(existente?.nombre ?? null, {
          ...datos,
          nombre: existente?.nombre ?? datos.nombre,
          email: datos.email ?? existente?.email,
        });
        (existente ? actualizados : agregados).push(existente?.nombre ?? datos.nombre);
      } catch (e) {
        errores.push(`${datos.nombre}: ${mensajeDeError(e, 'no se pudo guardar.')}`);
      }
    }
    this.importando.set(false);
    const mensajes = [
      ...(agregados.length ? [`Se agregó: ${listar(agregados)}.`] : []),
      ...(actualizados.length ? [`Se actualizó: ${listar(actualizados)}.`] : []),
      ...errores,
    ];
    this.avisoPrecarga.set({ nivel: errores.length ? 'error' : 'ok', mensajes });
    if (!errores.length) this.cerrarLado();
  }

  // --- Desde un Excel -------------------------------------------------

  protected readonly nombreArchivoExcel = signal('');
  protected readonly leyendoExcel = signal(false);
  protected readonly importandoExcel = signal(false);
  protected readonly lecturaExcel = signal<{ clientes: { nombre: string; existe: boolean }[]; error: string | null } | null>(null);
  private clientesExcel: ClienteEntrada[] = [];

  protected readonly textoCargarExcel = computed(() => {
    const n = this.lecturaExcel()?.clientes.length ?? 0;
    return n > 1 ? `Cargar ${n} clientes` : 'Cargar cliente';
  });

  protected async alElegirExcel(evento: Event): Promise<void> {
    const input = evento.target as HTMLInputElement;
    const archivo = input.files?.[0];
    if (!archivo) {
      this.limpiarExcel(input);
      return;
    }
    this.nombreArchivoExcel.set(archivo.name);
    this.leyendoExcel.set(true);
    this.lecturaExcel.set(null);
    this.clientesExcel = [];
    try {
      const clientes = await leerClientesExcel(archivo);
      this.clientesExcel = clientes;
      this.lecturaExcel.set({
        clientes: clientes.map((c) => ({ nombre: c.nombre, existe: !!this.existente(c.nombre) })),
        error: null,
      });
    } catch (e) {
      this.lecturaExcel.set({ clientes: [], error: mensajeDeError(e, 'No se pudo leer el Excel.') });
    } finally {
      this.leyendoExcel.set(false);
    }
  }

  protected limpiarExcel(input?: HTMLInputElement): void {
    this.nombreArchivoExcel.set('');
    this.lecturaExcel.set(null);
    this.clientesExcel = [];
    if (input) input.value = '';
  }

  /** Da de alta (o actualiza) cada cliente detectado en el Excel. */
  protected async importarExcel(): Promise<void> {
    if (!this.perspectiva.editaClientes() || this.importandoExcel() || !this.clientesExcel.length) return;
    const clientes = this.clientesExcel;
    this.importandoExcel.set(true);
    this.avisoPrecarga.set(null);
    this.guardadoRecien.set(null);
    const agregados: string[] = [];
    const actualizados: string[] = [];
    const errores: string[] = [];
    for (const datos of clientes) {
      const existente = this.existente(datos.nombre);
      try {
        await this.store.guardar(existente?.nombre ?? null, {
          ...datos,
          nombre: existente?.nombre ?? datos.nombre,
          email: datos.email ?? existente?.email,
        });
        (existente ? actualizados : agregados).push(existente?.nombre ?? datos.nombre);
      } catch (e) {
        errores.push(`${datos.nombre}: ${mensajeDeError(e, 'no se pudo guardar.')}`);
      }
    }
    this.importandoExcel.set(false);
    const mensajes = [
      ...(agregados.length ? [`Se agregó: ${listar(agregados)}.`] : []),
      ...(actualizados.length ? [`Se actualizó: ${listar(actualizados)}.`] : []),
      ...errores,
    ];
    this.avisoPrecarga.set({ nivel: errores.length ? 'error' : 'ok', mensajes });
    if (!errores.length) this.cerrarLado();
  }

  protected abrir(c: Cliente | null): void {
    if (!this.perspectiva.editaClientes()) return;
    if (this.importando() || this.importandoExcel() || this.precargando()) return;
    this.cerrarLado();
    this.editando.set(c);
    this.guardadoRecien.set(null);
    this.formAbierto.set(true);
  }
}
