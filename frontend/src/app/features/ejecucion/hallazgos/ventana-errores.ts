import Swal from 'sweetalert2';
import { Advertencia, ResumenOperacion } from '../../../core/models';
import { elegirParaAplicar, incluir, incluirVarias } from '../seleccion';
import { sinXubio } from '../sin-xubio';
import { bloqueError, bloqueResumen, bloqueRevisar, bloqueSubir, contarErrores, conteoCliente, type ConteoFiltros, esSuelta, filtrosGlobales, tarjeta, verDeSuelta } from './bloques';
import { excelDelCliente } from './faltantes';
import { actualizarTotales, destildarLoQueNoVa, dibujarAlBajar, guardarHechas, instalarTooltipIva, leerHechas, POR_QUE_LIQUIDACION, POR_QUE_SIN_EXTRACTO } from './grilla';
import { esc, ordenarHallazgos } from './hallazgos-formato';
import { abrirMail, adjuntos, avisoMail, contexto, type ContextoVentana, copiarSinAbrir, guardarEnBorradores, lineaMails, type MailArmado, mailsArmados, mailsDelGrupo, unirMails, usarContexto } from './mail';
import type { HojasExcel, Marcado } from './tipos';
import { ESTILOS } from './ventana-errores.estilos';

/**
 * Ventana de hallazgos al terminar un control: qué encontró la auditoría (y qué
 * pasos fallaron), qué hacer y las filas tal como están en el Excel, con el
 * error remarcado. Solo muestra: no modifica nada.
 *
 * - Arriba, una tira compacta con el resultado de cada operación (Ventas / Compras).
 * - Tres bloques por cliente:
 *   - «Subir a Xubio» (azul, siempre abierto, arriba de todo): partidas de ARCA no
 *     encontradas en el Libro IVA, tal como la hoja «Faltantes en Libro IVA» del AUX,
 *     con un checkbox por fila (qué va a Xubio) y «⬆ Subir a Xubio», que lleva lo
 *     tildado a «Faltantes a Xubio».
 *   - «Error» (rojo, abierto): letra, tipo, importe, CUIT o repetido, en una sola
 *     tabla de pares ARCA/Xubio con la columna «Corrección en Xubio». Cada par se
 *     tilda para corregirlo con el dato de ARCA; «Aplicar cambios» lo hace de verdad
 *     (corrige el Libro IVA en el servidor y vuelve a cruzar).
 *   - «A revisar» (ámbar, abierto): partidas del Libro IVA no encontradas en ARCA,
 *     tal como el bloque al pie de la primera hoja del AUX.
 *   Del Libro IVA, lo que el control ya explicó (tiques, extractos, exterior) lleva
 *   una observación; de los dos lados, lo que también está en «Error» lo avisa.
 * - Filtros: Todos | Error | Subir a Xubio | A revisar.
 * - Cada comprobante se tilda como cargado / resuelto (solo Acceso Total; queda en
 *   este navegador). Comprobante y CUIT se copian con un clic.
 * - Lo grave (el control no sirve) va aparte, arriba de los bloques.
 * - Se cuentan comprobantes (pares ARCA/Xubio), nunca filas.
 * - La grilla entra en el ancho de la ventana: sin scroll horizontal.
 * - Los botones de resolución solo responden en la vista Acceso Total (`canEdit`).
 */

/** Botones que eligen uno de varios (pills, pestañas, filtros): marca el elegido y avisa. */
function grupoDeBotones(botones: NodeListOf<HTMLButtonElement>, atributo: 'aria-pressed' | 'aria-selected', alElegir: (b: HTMLButtonElement) => void): void {
  for (const b of botones) {
    b.addEventListener('click', (ev) => {
      ev.preventDefault();
      for (const otro of botones) otro.setAttribute(atributo, String(otro === b));
      alElegir(b);
    });
  }
}

/**
 * Abre la ventana de hallazgos. Devuelve la promesa de SweetAlert2 (se resuelve al cerrarla).
 * `canEdit` false (vista Empleado): los botones de resolución quedan deshabilitados y
 * «Volver a correr» pasa a ser una etiqueta (no hay Nuevo control).
 */
export function mostrarVentanaDeErrores(
  errores: readonly Advertencia[],
  resumenes: readonly ResumenOperacion[] = [],
  canEdit = true,
  /** Si viene, las partidas de ARCA no encontradas llevan «Subir a Xubio» (cierra la ventana y sube). */
  alSubirAXubio?: (a: Advertencia) => void,
  /** Para recordar (en este navegador) qué filas se marcaron como cargadas / resueltas. */
  ejecucionId?: string,
  /** Lo que no cruzó, tal como está en los AUX («Subir a Xubio» y «A revisar»). */
  hojas?: HojasExcel,
  /** «Aplicar cambios»: cuántos hay tildados en todo el control y qué hacer al tocarlo (cierra la ventana). */
  aplicar?: { contar: () => number; alAplicar: () => void },
  /** Mails de los clientes y período, para «Consultar al cliente». */
  ctx: ContextoVentana = { emails: {}, periodo: '' },
  /** Abrir con un cliente ya elegido (por ejemplo, desde su fila). */
  clienteInicial?: string,
) {
  usarContexto(ctx);
  mailsArmados.clear();
  adjuntos.clear();
  const hechas = leerHechas(ejecucionId);
  destildarLoQueNoVa(errores, ejecucionId);
  const graves = contarErrores(errores).grave;
  const ordenados = ordenarHallazgos(errores);
  const porCliente = new Map<string, Advertencia[]>();
  for (const e of ordenados) porCliente.set(e.cliente, [...(porCliente.get(e.cliente) ?? []), e]);
  // Un cliente sin hallazgos pero con partidas en el Excel también aparece.
  for (const [clave, filas] of [...(hojas?.sinLibro ?? []), ...(hojas?.sinArca ?? [])]) {
    const cliente = clave.slice(0, clave.lastIndexOf('|'));
    if (filas.length && !porCliente.has(cliente)) porCliente.set(cliente, []);
  }
  const unSoloCliente = porCliente.size === 1;
  // «Subir a Xubio» puede venir de un hallazgo armado desde la hoja: se guardan acá.
  const subibles: Advertencia[] = [];
  const registrar = (a: Advertencia) => subibles.push(a) - 1;

  const hayAlgo = errores.length > 0 || porCliente.size > 0;
  // Los números de los filtros: de todos y de cada cliente.
  const conteoTotal = conteoCliente(errores, hojas, null);
  const conteoPorCliente = new Map([...porCliente.keys()].map((c) => [c, conteoCliente(errores, hojas, c)] as const));
  // Con tarjetas, la lista es de a un cliente: no se mezclan empresas. Sin tarjetas
  // (la ventana de un solo hallazgo) se ve todo lo que vino.
  const conTarjetas = hayAlgo && resumenes.length > 0;
  // Con un solo cliente no hay nada que elegir: ni filas para tocar ni «Ver otro cliente».
  const conEleccion = conTarjetas && new Set([...porCliente.keys(), ...resumenes.map((r) => r.cliente)]).size > 1;
  const barra =
    hayAlgo && conteoTotal.todos > 0
      ? `<div class="ve-barra">${filtrosGlobales(conteoTotal)}${
          conEleccion
            ? '<span class="ve-filtro-tarjeta" data-filtro-tarjeta hidden><b data-filtro-nombre></b><button type="button" class="ve-limpiar" data-limpiar>← Ver otro cliente</button></span>'
            : ''
        }</div>`
      : '';
  const guia = conTarjetas ? '<p class="ve-guia" data-guia>Seleccioná un cliente arriba para ver el detalle de sus hallazgos.</p>' : '';
  const vacio = '<p class="ve-guia" data-sin-hallazgos hidden>Este cliente no tiene hallazgos.</p>';
  // Elegido de entrada: el que pidieron, o el único que hay.
  const elegidoAlAbrir = clienteInicial && porCliente.has(clienteInicial) ? clienteInicial : porCliente.size === 1 ? [...porCliente.keys()][0] : null;
  // Debajo del título: de quién y de qué período (con un solo cliente, su nombre).
  const sub = [unSoloCliente ? [...porCliente.keys()][0] : porCliente.size ? `${porCliente.size} clientes` : '', ctx.periodo && `Período ${ctx.periodo}`]
    .filter(Boolean)
    .map((t) => esc(t))
    .join(' · ');
  const lista = [...porCliente.entries()]
    .map(
      ([cliente, items]) => {
        const marcado: Marcado = { canEdit, hechas, ejecucionId, cliente, conAplicar: !!aplicar, libroPropio: !!ctx.libroPropio?.(cliente) };
        // En el mismo orden que los filtros: Error, Subir a Xubio, A revisar.
        const sueltas = (ver: string) => items.filter((e) => esSuelta(e) && verDeSuelta(e) === ver).map((e) => tarjeta(e, canEdit, marcado.libroPropio)).join('');
        return `<section class="ve-grupo" data-cliente="${esc(cliente)}">
        ${unSoloCliente ? '' : `<p class="ve-cliente">${esc(cliente)}</p>`}
        ${canEdit ? lineaMails(ctx) : ''}
        ${sueltas('error')}
        ${bloqueError(items, marcado)}
        ${bloqueSubir(items, cliente, excelDelCliente(hojas?.sinLibro, cliente), canEdit, registrar, !!alSubirAXubio, marcado)}
        ${sueltas('revisar')}
        ${bloqueRevisar(items, cliente, excelDelCliente(hojas?.sinArca, cliente), marcado)}
      </section>`;
      },
    )
    .join('');

  // Todos los clientes de la ventana sin Xubio (MATERIALES): se habla de su Libro IVA.
  const textos = porCliente.size && ctx.libroPropio && [...porCliente.keys()].every(ctx.libroPropio) ? sinXubio : (t: string) => t;
  let sacarTooltipIva = () => {};
  let dejarDeDibujar = () => {};
  return Swal.fire({
    title: hayAlgo ? 'Hallazgos del control' : 'Control sin hallazgos',
    willClose: () => {
      sacarTooltipIva();
      dejarDeDibujar();
    },
    html: textos(`${ESTILOS}
      <div class="ve">
        ${
          sub || (hayAlgo && ctx.descargarHallazgos)
            ? `<div class="ve-cabeza">${sub ? `<p class="ve-sub">${sub}</p>` : '<span></span>'}${
                errores.length && ctx.descargarHallazgos
                  ? '<button type="button" class="ve-limpiar ve-descargar" data-descargar-hallazgos title="Baja los hallazgos en un Excel para guardarlos como registro">⬇ Descargar hallazgos (Excel)</button>'
                  : ''
              }</div>`
            : ''
        }
        ${
          graves
            ? `<div class="ve-grave-aviso" role="alert"><span class="ve-grave-icono" aria-hidden="true">!</span><span><strong>El control terminó con ${graves === 1 ? 'un error grave' : `${graves} errores graves`}.</strong> Hasta corregirlo, el resultado no es confiable.</span></div>`
            : ''
        }
        ${bloqueResumen(resumenes, [...porCliente.keys()], errores, hojas, conEleccion)}
        ${guia}
        ${barra}
        ${vacio}
        ${lista}
      </div>`),
    width: 'min(1480px, 94vw)',
    customClass: { popup: 've-popup' },
    confirmButtonText: 'Cerrar',
    showCloseButton: true,
    closeButtonAriaLabel: 'Cerrar los hallazgos',
    confirmButtonColor: '#1c55c4',
    focusConfirm: true,
    didOpen: (popup) => {
      sacarTooltipIva = instalarTooltipIva(popup);
      dejarDeDibujar = dibujarAlBajar(popup);
      for (const b of popup.querySelectorAll('[data-gmail]')) {
        b.addEventListener('click', (ev) => {
          ev.preventDefault();
          Swal.close();
          contexto.configurarGmail?.();
        });
      }
      // «Subir a Xubio»: cierra la ventana y sube.
      for (const b of popup.querySelectorAll<HTMLButtonElement>('button[data-subir]')) {
        b.addEventListener('click', (ev) => {
          ev.preventDefault();
          ev.stopPropagation();
          const a = subibles[Number(b.dataset['subir'])];
          Swal.close();
          if (a && alSubirAXubio) alSubirAXubio(a);
        });
      }
      // Filtros: el cliente (tarjeta del resumen) y el estado, combinados. Con tarjetas
      // y ninguna elegida no se ve la lista: solo la guía para elegir un cliente.
      const filtro: { cliente: string | null; ver: string } = { cliente: elegidoAlAbrir, ver: '' };
      const chips = popup.querySelectorAll<HTMLButtonElement>('button[data-ver]');
      const tarjetas = popup.querySelectorAll<HTMLElement>('[data-tarjeta]');
      const conteoActual = () => (filtro.cliente && conteoPorCliente.get(filtro.cliente)) || conteoTotal;
      /** Si hay errores en lo que se ve, «Error» va primero: se elige solo. */
      const priorizarError = () => {
        if (conteoActual().error > 0) filtro.ver = 'error';
      };
      const filtrar = () => {
        // Estado: «Error» desaparece en 0; los otros se deshabilitan.
        const n = conteoActual();
        for (const chip of chips) {
          const id = chip.dataset['ver'] ?? '';
          const k = n[(id || 'todos') as keyof ConteoFiltros] ?? 0;
          const num = chip.querySelector('.ve-chip-num');
          if (num) num.textContent = String(k);
          chip.disabled = !!id && !k;
          if (id === 'error') chip.hidden = !k;
        }
        if (filtro.ver && !n[filtro.ver as keyof ConteoFiltros]) filtro.ver = '';
        for (const chip of chips) chip.setAttribute('aria-pressed', String((chip.dataset['ver'] ?? '') === filtro.ver));
        const { cliente, ver } = filtro;
        const esperando = conTarjetas && !cliente;
        const guiaEl = popup.querySelector<HTMLElement>('[data-guia]');
        if (guiaEl) guiaEl.hidden = !esperando;
        const barraEl = popup.querySelector<HTMLElement>('.ve-barra');
        if (barraEl) barraEl.hidden = esperando;
        const sinHallazgos = popup.querySelector<HTMLElement>('[data-sin-hallazgos]');
        if (sinHallazgos) sinHallazgos.hidden = !cliente || !!conteoPorCliente.get(cliente)?.todos;
        // Tarjetas: la elegida resaltada, las otras atenuadas por igual (en reposo, todas normales).
        for (const t of tarjetas) t.setAttribute('aria-pressed', String(t.dataset['tarjeta'] === cliente));
        popup.querySelector('.ve-kpis')?.toggleAttribute('data-filtrando', !!cliente);
        const aviso = popup.querySelector<HTMLElement>('[data-filtro-tarjeta]');
        if (aviso) {
          aviso.hidden = !cliente;
          const nombre = aviso.querySelector('[data-filtro-nombre]');
          if (nombre) nombre.textContent = cliente ?? '';
        }
        for (const d of popup.querySelectorAll<HTMLElement>('.ve-grupo > details')) {
          d.hidden = !!ver && (d.dataset['bloque'] ?? d.dataset['suelta']) !== ver;
        }
        for (const grupo of popup.querySelectorAll<HTMLElement>('.ve-grupo')) {
          grupo.hidden =
            esperando || (!!cliente && grupo.dataset['cliente'] !== cliente) || (!!ver && !grupo.querySelector(':scope > details:not([hidden])'));
        }
      };
      grupoDeBotones(chips, 'aria-pressed', (b) => {
        filtro.ver = b.dataset['ver'] ?? '';
        filtrar();
      });
      const alternarTarjeta = (t: HTMLElement) => {
        filtro.cliente = filtro.cliente === t.dataset['tarjeta'] ? null : (t.dataset['tarjeta'] ?? null);
        if (filtro.cliente) priorizarError();
        filtrar();
      };
      for (const t of tarjetas) {
        t.addEventListener('click', () => alternarTarjeta(t));
        t.addEventListener('keydown', (ev) => {
          if (ev.key !== 'Enter' && ev.key !== ' ') return;
          ev.preventDefault();
          alternarTarjeta(t);
        });
      }
      popup.querySelector('[data-limpiar]')?.addEventListener('click', (ev) => {
        ev.preventDefault();
        filtro.cliente = null;
        filtrar();
      });
      // «Descargar hallazgos»: del cliente elegido arriba, o de todos.
      const botonDescargar = popup.querySelector<HTMLButtonElement>('[data-descargar-hallazgos]');
      const textoDescargar = () => {
        if (botonDescargar) botonDescargar.textContent = filtro.cliente || unSoloCliente ? '⬇ Descargar hallazgos (Excel)' : '⬇ Descargar hallazgos de todos (Excel)';
      };
      botonDescargar?.addEventListener('click', async (ev) => {
        ev.preventDefault();
        if (!contexto.descargarHallazgos) return;
        botonDescargar.disabled = true;
        try {
          await contexto.descargarHallazgos(filtro.cliente);
          avisoMail('Se descargó el Excel con los hallazgos.');
        } catch {
          avisoMail('No se pudo descargar el Excel de los hallazgos.', 'error');
        } finally {
          botonDescargar.disabled = false;
        }
      });
      for (const t of tarjetas) t.addEventListener('click', textoDescargar);
      popup.querySelector('[data-limpiar]')?.addEventListener('click', textoDescargar);
      textoDescargar();
      // Al abrir: si hay errores en lo que se ve, se empieza por ellos.
      if (!conTarjetas || filtro.cliente) priorizarError();
      filtrar();
      // Pills del bloque «Error»: Letra / Tipo / Importe…
      for (const pills of popup.querySelectorAll<HTMLElement>('.ve-pills')) {
        const bloque = pills.closest('.ve-bloque');
        grupoDeBotones(pills.querySelectorAll<HTMLButtonElement>('button[data-pill]'), 'aria-pressed', (b) => {
          const clase = b.dataset['pill'];
          for (const par of bloque?.querySelectorAll<HTMLElement>('tbody.ve-par') ?? []) par.hidden = !!clase && par.dataset['clase'] !== clase;
        });
      }
      // «A revisar» con Ventas y Compras: «Todos» (al abrir) o una operación, cada uno con su botón de mail.
      for (const pills of popup.querySelectorAll<HTMLElement>('[data-pills-op]')) {
        const bloque = pills.closest('.ve-bloque');
        const mostrar = (op: string) => {
          for (const t of bloque?.querySelectorAll<HTMLElement>('tbody[data-op]') ?? []) t.hidden = !!op && t.dataset['op'] !== op;
          for (const m of bloque?.querySelectorAll<HTMLElement>('[data-op-mail]') ?? []) m.hidden = m.dataset['opMail'] !== op;
        };
        const botones = pills.querySelectorAll<HTMLButtonElement>('button[data-op-pill]');
        grupoDeBotones(botones, 'aria-pressed', (b) => mostrar(b.dataset['opPill'] ?? ''));
      }
      // Tilde «cargado / resuelto» (solo Acceso Total; el empleado lo ve deshabilitado).
      const marcadas = new Set(hechas);
      for (const caja of popup.querySelectorAll<HTMLInputElement>('input[data-hecho]')) {
        caja.addEventListener('change', () => {
          if (!canEdit) return;
          const clave = caja.dataset['hecho']!;
          if (caja.checked) marcadas.add(clave);
          else marcadas.delete(clave);
          caja.closest('tbody')?.classList.toggle('ve-hecha', caja.checked);
          guardarHechas(ejecucionId, marcadas);
        });
      }
      // Qué se sube: checkbox por fila en «Subir a Xubio» y «Usar dato ARCA / Mantener
      // Xubio» en «Error» (si el par está en «Subir a Xubio», son la misma elección).
      const grupoDe = (el: Element) => el.closest<HTMLElement>('.ve-grupo');
      const sincronizar = (grupo: HTMLElement | null) => {
        if (!grupo) return;
        const cajas = [...grupo.querySelectorAll<HTMLInputElement>('input[data-incluir]')];
        for (const c of cajas) c.closest('tbody')?.classList.toggle('ve-excluida', !c.checked);
        const tildadas = cajas.filter((c) => c.checked).length;
        const cuenta = grupo.querySelector('[data-cuenta]');
        if (cuenta) cuenta.textContent = `${tildadas} de ${cajas.length} para subir`;
        for (const tabla of grupo.querySelectorAll<HTMLTableElement>('table')) actualizarTotales(tabla);
        const todas = grupo.querySelector<HTMLInputElement>('input[data-incluir-todas]');
        if (todas) {
          todas.checked = tildadas === cajas.length;
          todas.indeterminate = tildadas > 0 && tildadas < cajas.length;
        }
        if (canEdit) {
          for (const b of grupo.querySelectorAll<HTMLButtonElement>('button[data-subir-op]')) {
            b.disabled = !cajas.some((c) => c.checked && c.dataset['op'] === b.dataset['subirOp']);
          }
        }
      };
      const tildar = (caja: HTMLInputElement) => {
        const cliente = grupoDe(caja)?.dataset['cliente'] ?? '';
        incluir(ejecucionId, cliente, caja.dataset['op'] ?? '', caja.dataset['fila'] ?? '', caja.checked);
      };
      for (const caja of popup.querySelectorAll<HTMLInputElement>('input[data-incluir]')) {
        caja.addEventListener('change', () => {
          if (!canEdit) return;
          tildar(caja);
          sincronizar(grupoDe(caja));
          if (caja.checked && caja.hasAttribute('data-liquidacion')) {
            avisoMail(`Ojo: es una liquidación bancaria, ${POR_QUE_LIQUIDACION}.`, 'error');
          } else if (caja.checked && caja.hasAttribute('data-sin-extracto')) {
            avisoMail(`Ojo: es una liquidación bancaria, ${POR_QUE_SIN_EXTRACTO}.`, 'error');
          }
        });
      }
      for (const todas of popup.querySelectorAll<HTMLInputElement>('input[data-incluir-todas]')) {
        todas.addEventListener('change', () => {
          if (!canEdit) return;
          const porOp = new Map<string, string[]>();
          for (const caja of todas.closest('table')?.querySelectorAll<HTMLInputElement>('input[data-incluir]') ?? []) {
            caja.checked = todas.checked;
            const op = caja.dataset['op'] ?? '';
            porOp.set(op, [...(porOp.get(op) ?? []), caja.dataset['fila'] ?? '']);
          }
          const cliente = grupoDe(todas)?.dataset['cliente'] ?? '';
          for (const [op, filas] of porOp) incluirVarias(ejecucionId, cliente, op, filas, todas.checked);
          sincronizar(grupoDe(todas));
          const liq = todas.closest('table')?.querySelectorAll('input[data-liquidacion]').length ?? 0;
          if (todas.checked && liq) {
            avisoMail(`Ojo: tildaste ${liq === 1 ? 'una liquidación bancaria' : `${liq} liquidaciones bancarias`}: ${POR_QUE_LIQUIDACION}.`, 'error');
          } else if (todas.checked && todas.closest('table')?.querySelector('input[data-sin-extracto]')) {
            avisoMail(`Ojo: tildaste liquidaciones bancarias: ${POR_QUE_SIN_EXTRACTO}.`, 'error');
          }
        });
      }
      // «Aplicar cambios»: tildar solo elige; el cambio lo hace el servidor al tocar el botón.
      const contarAplicar = () => {
        const n = aplicar?.contar() ?? 0;
        for (const cuenta of popup.querySelectorAll('[data-aplicar-cuenta]')) {
          cuenta.textContent = n ? `${n} ${n === 1 ? 'tildado' : 'tildados'}` : 'Ninguno tildado';
        }
        for (const b of popup.querySelectorAll<HTMLButtonElement>('button[data-aplicar-btn]')) {
          b.textContent = n ? `Aplicar cambios (${n})` : 'Aplicar cambios';
          if (canEdit) b.disabled = !n;
        }
        for (const tabla of popup.querySelectorAll('table')) {
          const cajas = [...tabla.querySelectorAll<HTMLInputElement>('input[data-aplicar]')];
          const todos = tabla.querySelector<HTMLInputElement>('input[data-aplicar-todos]');
          if (!todos || !cajas.length) continue;
          const k = cajas.filter((c) => c.checked).length;
          todos.checked = k === cajas.length;
          todos.indeterminate = k > 0 && k < cajas.length;
        }
      };
      const elegir = (cajas: HTMLInputElement[], si: boolean) => {
        elegirParaAplicar(ejecucionId, cajas.map((c) => c.dataset['aplicar'] ?? ''), si);
        for (const c of cajas) {
          c.checked = si;
          c.closest('tbody')?.classList.toggle('ve-elegido', si);
        }
        contarAplicar();
      };
      for (const caja of popup.querySelectorAll<HTMLInputElement>('input[data-aplicar]')) {
        caja.addEventListener('change', () => {
          if (canEdit) elegir([caja], caja.checked);
        });
      }
      for (const todos of popup.querySelectorAll<HTMLInputElement>('input[data-aplicar-todos]')) {
        todos.addEventListener('change', () => {
          if (canEdit) elegir([...(todos.closest('table')?.querySelectorAll<HTMLInputElement>('input[data-aplicar]') ?? [])], todos.checked);
        });
      }
      for (const b of popup.querySelectorAll<HTMLButtonElement>('button[data-aplicar-btn]')) {
        b.addEventListener('click', (ev) => {
          ev.preventDefault();
          if (!canEdit || !aplicar?.contar()) return;
          Swal.close();
          aplicar.alAplicar();
        });
      }
      contarAplicar();
      for (const grupo of popup.querySelectorAll<HTMLElement>('.ve-grupo')) sincronizar(grupo);
      // «Consultar al cliente»: el mail con la tabla queda copiado mientras se abre Gmail.
      // La opción manual (`copiarSinAbrir`) hace lo mismo pero sin abrir Gmail.
      popup.addEventListener('click', (ev) => {
        const boton = (ev.target as HTMLElement).closest<HTMLElement>('a[data-mail], button[data-mail-copiar]');
        const id = boton?.dataset['mail'] ?? boton?.dataset['mailCopiar'] ?? '';
        const m = boton ? mailsArmados.get(id) : undefined;
        if (!boton || !m) return;
        ev.preventDefault();
        const adjunto = adjuntos.get(id);
        const aBorradores = contexto.guardarBorrador;
        if (aBorradores && !boton.dataset['mailCopiar']) {
          void guardarEnBorradores(m, boton, () => aBorradores(m, adjunto));
          return;
        }
        if (contexto.conectarYGuardar && !boton.dataset['mailCopiar']) {
          Swal.close();
          contexto.conectarYGuardar(m, adjunto);
          return;
        }
        const descargar = adjunto && contexto.descargarExcelFaltantes;
        const avisoAdjunto = descargar ? ' El Excel de las partidas se descargó: adjuntalo al mail.' : '';
        if (boton.dataset['mailCopiar']) void copiarSinAbrir(m, avisoAdjunto);
        else void abrirMail(m, contexto.pegarEnGmail, avisoAdjunto);
        if (descargar) {
          descargar(adjunto.cliente, adjunto.operacion).catch(() =>
            avisoMail('No se pudo descargar el Excel de las partidas para adjuntar.', 'error'),
          );
        }
      });
      // «Todo en un solo mail»: con más de un mail en el cliente, todos juntos en uno.
      for (const grupo of popup.querySelectorAll<HTMLElement>('.ve-grupo')) {
        const linea = grupo.querySelector<HTMLElement>('[data-mails]');
        const boton = linea?.querySelector<HTMLButtonElement>('button[data-mail-todos-btn]');
        if (!linea || !boton) continue;
        boton.hidden = mailsDelGrupo(grupo).length < 2;
        linea.hidden = !grupo.querySelector('a[data-mail]') || (boton.hidden && !contexto.configurarGmail);
        boton.addEventListener('click', (ev) => {
          ev.preventDefault();
          const mails = mailsDelGrupo(grupo)
            .map((a) => mailsArmados.get(a.dataset['mail'] ?? ''))
            .filter((m): m is MailArmado => !!m);
          const m = unirMails(mails, contexto);
          const aBorradores = contexto.guardarBorrador;
          if (m && aBorradores) void guardarEnBorradores(m, boton, () => aBorradores(m));
          else if (m && contexto.conectarYGuardar) {
            Swal.close();
            contexto.conectarYGuardar(m);
          } else if (m) void abrirMail(m, contexto.pegarEnGmail, ` Van ${mails.length} avisos en un solo mail.`);
        });
      }
      // Copia rápida: clic en el comprobante o la CUIT.
      popup.addEventListener('click', (ev) => {
        const celda = (ev.target as HTMLElement).closest<HTMLElement>('[data-copiar]');
        if (!celda) return;
        void navigator.clipboard
          ?.writeText(celda.dataset['copiar'] ?? '')
          .then(() => {
            celda.classList.add('ve-copiado');
            setTimeout(() => celda.classList.remove('ve-copiado'), 900);
          })
          .catch(() => undefined);
      });
    },
    // Sin animación: si la pestaña está atrás (mirando el Chrome del bot), el
    // navegador congela las animaciones y la ventana quedaba transparente.
    showClass: { popup: '', backdrop: 'swal2-backdrop-show', icon: '' },
    hideClass: { popup: '', backdrop: '', icon: '' },
  });
}
