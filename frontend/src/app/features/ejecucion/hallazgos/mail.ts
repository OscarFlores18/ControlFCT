/** El mail al cliente: el texto y la tabla de lo que falta, y cómo se manda, se copia o queda en borradores. */

import { importeAr } from '../../../core/formato';
import { Advertencia, CeldaVista, FilaConError, IvaAlicuota, mensajeDeError } from '../../../core/models';
import { sinXubio } from '../sin-xubio';
import { aCorregir } from '../tareas';
import { COLUMNA_ALICUOTA, desgloseDeFila, signoDe } from './faltantes';
import { BLOQUEADO } from './grilla';
import { aNumero, esc, texto } from './hallazgos-formato';

/** Lo que la ventana necesita para armar el mail de «Consultar al cliente». */
export interface ContextoVentana {
  /** Mail de cada cliente (por nombre), cargado en Clientes. */
  emails: Record<string, string>;
  /** «01/11/2026 al 17/11/2026». */
  periodo: string;
  /** Cuenta de Gmail con la que se redacta (`authuser`): el usuario de Xubio del control. */
  cuenta?: string;
  /** Con el backend en esta PC: le pide que apriete Ctrl+V en Gmail cuando se abra. */
  pegarEnGmail?: () => Promise<void>;
  /** Con Gmail conectado: deja el mail en «Borradores» (con el Excel, si va) y devuelve la cuenta. */
  guardarBorrador?: (m: MailArmado, adjunto?: { cliente: string; operacion: string | null }) => Promise<{ cuenta: string; aviso: string }>;
  /** La cuenta donde quedan los borradores (vacía si no está conectada). */
  cuentaBorradores?: string;
  /** Con el backend en esta PC y Gmail sin conectar: abre la ventana para conectarlo y después guarda ese mail en «Borradores». */
  conectarYGuardar?: (m: MailArmado, adjunto?: { cliente: string; operacion: string | null }) => void;
  /** Abre la ventana para conectar Gmail (solo con el backend en esta PC). */
  configurarGmail?: () => void;
  /** El momento con el que se arman los saludos: la hora para el de arriba, el día para el final (por defecto, ahora). */
  hoy?: Date;
  /**
   * «Pedir que las carguen»: descarga el Excel de las partidas de ARCA no encontradas
   * (formato «Mis Comprobantes») para adjuntarlo; con operación, solo esa.
   */
  descargarExcelFaltantes?: (cliente: string, operacion: string | null) => Promise<void>;
  /** «Descargar hallazgos»: baja los avisos en un Excel (del cliente elegido, o de todos). */
  descargarHallazgos?: (cliente: string | null) => Promise<void>;
  /** Clientes que no usan Xubio (MATERIALES): los textos hablan de su Libro IVA. */
  libroPropio?: (cliente: string) => boolean;
}

/**
 * Las facturas de ARCA que no estaban en Xubio, dos avisos al cliente:
 * - `cargadas`: el estudio ya las subió; faltan percepciones, centro de costo y pago.
 * - `a_cargar`: el cliente las carga él mismo; se le dice cuáles.
 */
export type AvisoCarga = 'cargadas' | 'a_cargar';

/** El saludo de arriba según la hora: días hasta las 12:59, tardes hasta las 19:59, noches desde las 20 (y de madrugada). */
export function saludoInicial(ahora: Date = new Date()): string {
  const hora = ahora.getHours();
  const momento = hora >= 5 && hora < 13 ? 'buenos días' : hora >= 13 && hora < 20 ? 'buenas tardes' : 'buenas noches';
  return `Estimados ${momento}, ¿cómo están?`;
}

/** El saludo final según el día: lunes, comienzo de semana; viernes a domingo, fin de semana. */
export function saludoFinal(hoy: Date = new Date()): string {
  const dia = hoy.getDay(); // 0 domingo … 6 sábado
  if (dia === 1) return 'Saludos cordiales y buen comienzo de semana!!';
  if (dia === 5 || dia === 6 || dia === 0) return 'Saludos cordiales y buen fin de semana!!';
  return 'Saludos cordiales y buena semana!!';
}

/** El de la ventana abierta (se fija al abrirla). */
export let contexto: ContextoVentana = { emails: {}, periodo: '' };

/** Con qué datos trabajan los botones del mail: los de la ventana abierta. */
export function usarContexto(ctx: ContextoVentana): void {
  contexto = ctx;
}

/**
 * «Consultar al cliente»: arma el mail con la estructura del estudio (saludo,
 * pedido, tabla de comprobantes con bordes y cierre) y abre el compose de Gmail
 * con la cuenta de la empresa (`authuser`), el destinatario y el asunto.
 *
 * El cuerpo NO va en la URL: Gmail solo acepta texto plano ahí y la tabla
 * llegaba como «a | b | c». El mail con la tabla (HTML) se copia al
 * portapapeles y se pega con Ctrl+V; Gmail abierto vacío pone la firma debajo.
 * Solo si no se puede copiar, el texto plano va en la URL (si entra).
 *
 * Se usa el compose de Gmail y no `mailto:` porque Windows resuelve `mailto:`
 * con la aplicación de correo predeterminada del sistema (en esta PC, Outlook),
 * y Gmail en el navegador nunca llegaba a abrirse.
 */
const COMPOSE_GMAIL = 'https://mail.google.com/mail/?view=cm&fs=1';

/** Hasta cuántos caracteres de cuerpo van en la URL del compose (respaldo sin portapapeles). */
export const MAX_CUERPO_URL = 1800;

/** El mail listo: link al compose de Gmail, el cuerpo con la tabla (HTML) y en texto. */
export interface MailArmado {
  /** Compose de Gmail: cuenta, destinatario y asunto (sin cuerpo). */
  url: string;
  /** Destinatarios («a@b.com,c@d.com»); vacío si el cliente no tiene mail. */
  para: string;
  /** Respaldo si no se pudo copiar: el mismo compose con el texto plano, o null si es largo. */
  urlConTexto: string | null;
  html: string;
  texto: string;
  /** Las partes, para juntar varios mails en uno («Subir todos a Gmail»). */
  partes?: PartesMail;
}

/** Un mail por partes: el saludo y el cierre van una vez; la sección (pedido + tabla), por aviso. */
interface PartesMail {
  saludo: string;
  cierre: string[];
  seccionHtml: string;
  seccionTexto: string[];
  cliente: string;
  libroPropio: boolean;
}

const MAIL_VALIDO = /^[^@\s,]+@[^@\s,]+\.[^@\s,]+$/;

/** URL del compose de Gmail; `URLSearchParams` codifica saltos de línea y acentos. */
export function urlComposeGmail(p: { cuenta?: string; para?: string; asunto: string; cuerpo?: string }): string {
  const q = new URLSearchParams();
  // authuser: Gmail redacta con esa cuenta (la de la empresa, con su firma)
  // aunque el navegador tenga otras abiertas. Solo si es un mail.
  const cuenta = (p.cuenta ?? '').trim();
  if (MAIL_VALIDO.test(cuenta)) q.set('authuser', cuenta);
  if (p.para) q.set('to', p.para);
  q.set('su', p.asunto);
  if (p.cuerpo) q.set('body', p.cuerpo);
  // URLSearchParams pasa los espacios a «+»; con %20 no hay dudas al decodificar.
  return `${COMPOSE_GMAIL}&${q.toString().replace(/\+/g, '%20')}`;
}

/** Los mails armados de la ventana abierta, por id del botón. */
export const mailsArmados = new Map<string, MailArmado>();

/** Los que van con el Excel de partidas de ARCA no encontradas: de qué cliente y operación. */
export const adjuntos = new Map<string, { cliente: string; operacion: string | null }>();

/** Columnas de importe: «62.502,25»; en cero, vacías o nulas (Factura C) «-». */
const COLUMNAS_IMPORTE = /neto|exent|iva|total|suma|diferencia|tributo/i;

/** Códigos y documentos: centrados en la tabla del mail. */
const COLUMNAS_CODIGO = /punto de venta|número desde|numero desde|nro\. doc|cuit|comprobante/i;

export function celdaMail(columna: string, v: CeldaVista['valor'] | undefined): string {
  if (v === null || v === undefined || v === '') return COLUMNAS_IMPORTE.test(columna) ? '-' : '';
  if (COLUMNAS_IMPORTE.test(columna)) {
    const n = aNumero(v);
    if (n === null) return String(v);
    return n === 0 ? '-' : importeAr(n);
  }
  // Punto de venta, número, CAE y CUIT: enteros, sin separadores de miles.
  if (typeof v === 'number') return String(v);
  return String(v);
}

/** El cuadro del mail: títulos y, por fila, cada celda ya como texto. */
export interface TablaMail {
  columnas: string[];
  datos: string[][];
  /** Las filas de total al pie. */
  totales: string[][];
  /** Un segundo cuadro, solo para avisar: lo que no figura en ARCA por un motivo conocido. */
  informativo?: Omit<TablaMail, 'informativo'>;
}

const PIE_INFORMATIVO =
  'Además, les informamos estos otros comprobantes que tampoco figuran en ARCA, por el motivo que se indica en cada uno. Es solo para su conocimiento: no hace falta que los confirmen.';

/**
 * El total al pie: la suma directa de cada columna de importes, tal como se ve (las notas de
 * crédito ya van en negativo). `grupos`: de qué moneda u operación es cada fila; si hay más
 * de uno, un total por cada uno (sumar pesos con dólares, o ventas con compras, no dice nada).
 */
export function totalesMail(columnas: readonly string[], datos: readonly string[][], grupos: readonly string[]): string[][] {
  const distintos = [...new Set(grupos)];
  return distintos.map((g) =>
    columnas.map((c, i) => {
      if (COLUMNAS_IMPORTE.test(c)) {
        const centavos = datos.reduce((s, fila, n) => s + (grupos[n] === g ? Math.round((aNumero(fila[i]) ?? 0) * 100) : 0), 0);
        return celdaMail(c, centavos / 100);
      }
      return i ? '' : distintos.length > 1 ? `TOTAL ${g}` : 'TOTAL';
    }),
  );
}

/** Las tres columnas de ARCA que en el mail van juntas en «Comprobante». */
const PARTES_COMPROBANTE = ['Tipo', 'Punto de Venta', 'Número Desde'] as const;

/** Columnas de ARCA que al cliente no le sirven: no van en el mail. */
const FUERA_DEL_MAIL = /autoriz|^tipo doc/i;

/** Una fila de ARCA con las notas de crédito en negativo, como en el Libro IVA de Xubio. */
function restarNc(fila: readonly CeldaVista[]): CeldaVista[] {
  const tipo = fila.find((c) => c.columna === 'Tipo')?.valor;
  const total = aNumero(fila.find((c) => /^(imp\. )?total$/i.test(c.columna))?.valor ?? null) ?? 0;
  if (signoDe(tipo) === 1 || total <= 0) return [...fila];
  return fila.map((c) => {
    const n = COLUMNAS_IMPORTE.test(c.columna) ? aNumero(c.valor) : null;
    return n ? { ...c, valor: -n } : c;
  });
}

/**
 * El IVA del mail, con una columna por alícuota («IVA 10,5%», «IVA 21%»…), solo las que
 * alguna fila tenga. Lo que vino sin discriminar queda en «IVA», que va si hace falta.
 */
export function columnasIva(filas: readonly { detalle: readonly IvaAlicuota[]; total: CeldaVista['valor'] | undefined }[]): { columnas: string[]; celdas: string[][] } {
  const numero = (a: string) => parseFloat(a.replace(',', '.'));
  const detalles = filas.map((f) => f.detalle.filter((d) => d.monto));
  const alicuotas = [...new Set(detalles.flat().map((d) => d.alicuota))].sort((a, b) => numero(a) - numero(b));
  const suelto = filas.map((f, i) => (detalles[i].length ? null : f.total));
  const conSuelto = !alicuotas.length || suelto.some((v) => aNumero(v ?? null));
  return {
    columnas: [...alicuotas.map((a) => `IVA ${a}`), ...(conSuelto ? ['IVA'] : [])],
    celdas: filas.map((_, i) => [
      ...alicuotas.map((a) => celdaMail('IVA', detalles[i].find((d) => d.alicuota === a)?.monto)),
      ...(conSuelto ? [celdaMail('IVA', suelto[i])] : []),
    ]),
  };
}

/** «30707310657» → «30-70731065-7». Lo que no tiene 11 dígitos (un DNI) queda igual. */
function cuitConGuiones(v: CeldaVista['valor'] | undefined): string {
  const t = v === null || v === undefined ? '' : String(v).trim();
  const d = t.replace(/\D/g, '');
  return d.length === 11 ? `${d.slice(0, 2)}-${d.slice(2, 10)}-${d.slice(10)}` : t;
}

/** «11 - Factura C», 1, 7 → «Factura C-00001-00000007». */
function comprobanteMail(tipo: CeldaVista['valor'] | undefined, pv: CeldaVista['valor'] | undefined, numero: CeldaVista['valor'] | undefined): string {
  const nombre = String(tipo ?? '').replace(/^\s*\d+\s*-\s*/, '').trim();
  const digitos = (v: CeldaVista['valor'] | undefined, largo: number) => {
    const d = String(v ?? '').replace(/\D/g, '');
    return d ? d.padStart(largo, '0') : '';
  };
  const p = digitos(pv, 5);
  const n = digitos(numero, 8);
  return p && n ? `${nombre}-${p}-${n}` : nombre;
}

/**
 * La tabla del mail: las columnas de ARCA si vinieron; si no (controles viejos), las de la vista.
 * Con las de ARCA: Tipo, Punto de Venta y Número Desde van juntas en «Comprobante»; el
 * documento, con guiones; el IVA, en una columna por alícuota; y no van el código de
 * autorización ni el tipo de documento. Las notas de crédito restan, y al pie va el total.
 */
export function tablaMail(filas: FilaConError[]): TablaMail {
  const conMail = filas.find((f) => f.mail?.length);
  const base = (conMail?.mail ?? filas[0]?.fila ?? []).map((c) => c.columna);
  const alicuotas = base.filter((c) => COLUMNA_ALICUOTA.test(c));
  const juntar = PARTES_COMPROBANTE.every((c) => base.includes(c));
  const celdas = filas.map((f) => restarNc((conMail ? f.mail : undefined) ?? f.fila));
  // «Moneda» solo se muestra si hay alguna que no sea pesos.
  const monedas = celdas.map((fila) => texto(fila.find((c) => c.columna === 'Moneda')?.valor).trim()).map((m) => (/^(|\$|-|pes|ars)$/i.test(m) ? '$' : m));
  const conMoneda = monedas.some((m) => m !== '$');
  const columnas = base.flatMap((c) => {
    if (alicuotas.includes(c) || FUERA_DEL_MAIL.test(c) || (c === 'Moneda' && !conMoneda)) return [];
    if (juntar && c === 'Tipo') return ['Comprobante'];
    if (juntar && (PARTES_COMPROBANTE as readonly string[]).includes(c)) return [];
    return [c];
  });
  const iva = columnasIva(celdas.map((fila) => ({ detalle: desgloseDeFila(fila), total: fila.find((c) => c.columna === 'IVA')?.valor })));
  const datos = celdas.map((fila, i) => {
    const valores: Record<string, CeldaVista['valor']> = {};
    for (const c of fila) valores[c.columna] = c.valor;
    return columnas.flatMap((col) => {
      if (juntar && col === 'Comprobante') return comprobanteMail(valores['Tipo'], valores['Punto de Venta'], valores['Número Desde']);
      if (/^nro\. doc/i.test(col)) return cuitConGuiones(valores[col]);
      if (col === 'IVA') return iva.celdas[i];
      return celdaMail(col, valores[col]);
    });
  });
  const titulos = columnas.flatMap((c) => (c === 'IVA' ? iva.columnas : [c]));
  return { columnas: titulos, datos, totales: totalesMail(titulos, datos, monedas) };
}

// Plantilla oficial del estudio: todas las celdas con borde, para que al pegar
// en Gmail las columnas no queden sueltas.
const ESTILO_TABLA = 'border-collapse:collapse;border:1px solid #64748b;font-family:Calibri,Arial,sans-serif;font-size:13px';

const ESTILO_CELDA = 'border:1px solid #94a3b8;padding:5px 8px';

const ESTILO_TH = `${ESTILO_CELDA};background-color:#e2e8f0;font-weight:bold;text-align:center;white-space:nowrap`;

/** Filas alternadas, como una tabla de Excel. */
const FONDO_PAR = 'background-color:#f8fafc';

/** Importes a la derecha (el total en negrita), códigos y CUIT al centro. */
function estiloTd(columna: string): string {
  if (COLUMNAS_IMPORTE.test(columna)) {
    return `${ESTILO_CELDA};text-align:right;white-space:nowrap${/^(imp\. )?total$/i.test(columna.trim()) ? ';font-weight:bold' : ''}`;
  }
  if (COLUMNAS_CODIGO.test(columna)) return `${ESTILO_CELDA};text-align:center;white-space:nowrap`;
  return `${ESTILO_CELDA};text-align:left`;
}

/**
 * `tabla`: el cuadro ya armado (por ejemplo, el de «A revisar», igual que la
 * grilla de la ventana). Sin ella, se arma con los comprobantes del hallazgo.
 */
export function armarMail(e: Advertencia, ctx: ContextoVentana, tabla?: TablaMail, aviso: AvisoCarga = 'cargadas'): MailArmado {
  // Sin operación (el mail de «Todos» en «A revisar»): van las dos juntas.
  const operacion = e.operacion ? e.operacion.toLowerCase() : 'ventas y compras';
  const pedido =
    e.tipo === 'total_no_cierra'
      ? [
          `Enviamos detalles de facturas de ${operacion} en las que, en ARCA, el neto, el IVA y los demás conceptos no suman el total. Por favor, indicarnos a qué corresponde la diferencia (impuestos internos, combustibles u otro concepto) y enviarnos las facturas en cuanto las tengan.`,
        ]
      : e.tipo === 'faltante_en_arca'
        ? [
            `Enviamos detalles de comprobantes de ${operacion} que tenemos registrados y que no figuran en ARCA. Por favor, confirmarnos si corresponden y, si es así, enviarnos los comprobantes en cuanto los tengan.`,
          ]
        : aviso === 'a_cargar'
          ? [
              `Enviamos detalles de facturas de ${operacion} que están en Arca y que todavía no figuran en Xubio. Por favor cargarlas en cuanto puedan, junto con sus percepciones.`,
              'Al cargarlas, tener en cuenta a qué centro de costo corresponden y, en el caso que fueron abonadas, de qué forma fueron canceladas.',
            ]
          : [
              'Enviamos detalles de facturas que están en Arca y que fueron cargadas a Xubio; falta cargar las percepciones. Por favor enviarlas en cuanto las tengan.',
              'También aclarar en la factura a qué centro de costo imputamos y, en el caso que fueron abonadas, aclarar de qué forma fueron canceladas.',
            ];
  if (ctx.libroPropio?.(e.cliente)) pedido.splice(0, pedido.length, ...pedido.map(sinXubio));
  const saludo = saludoInicial(ctx.hoy);
  const cierre = ['Quedamos a la espera, muchas gracias.', saludoFinal(ctx.hoy)];
  const cuadroMail: TablaMail = tabla ?? tablaMail((e.comprobantes as FilaConError[]).filter((f) => 'fila' in f && !f.motivo));

  const parrafo = (t: string) => `<p style="margin:0 0 12px">${esc(t)}</p>`;
  // border="1" además del estilo: si Gmail descarta algún estilo al pegar, los bordes quedan.
  const cuadro = ({ columnas, datos, totales }: TablaMail, estilos = columnas.map(estiloTd)) =>
    `<table border="1" cellspacing="0" cellpadding="5" style="${ESTILO_TABLA}"><thead><tr>` +
    columnas.map((c) => `<th style="${ESTILO_TH}">${esc(c)}</th>`).join('') +
    '</tr></thead><tbody>' +
    datos
      .map((fila, n) => `<tr${n % 2 ? ` style="${FONDO_PAR}"` : ''}>` + fila.map((v, i) => `<td style="${estilos[i]}">${esc(v).replace(/\n/g, '<br>')}</td>`).join('') + '</tr>')
      .join('') +
    totales
      .map((fila) => '<tr style="background-color:#e2e8f0">' + fila.map((v, i) => `<td style="${estilos[i]};font-weight:bold">${esc(v)}</td>`).join('') + '</tr>')
      .join('') +
    '</tbody></table>';
  const enTexto = ({ columnas, datos, totales }: TablaMail) => [
    columnas.join(' | '),
    ...[...datos, ...totales].map((f) => f.map((v) => v.replace(/\n/g, ' / ') || ' ').join(' | ')),
    '',
  ];
  const { informativo } = cuadroMail;
  const seccionHtml =
    pedido.map(parrafo).join('') + cuadro(cuadroMail) + '<br>' + (informativo ? parrafo(PIE_INFORMATIVO) + cuadro(informativo) + '<br>' : '');
  const seccionTexto = [
    ...pedido.flatMap((t) => [t, '']),
    ...enTexto(cuadroMail),
    ...(informativo ? [PIE_INFORMATIVO, '', ...enTexto(informativo)] : []),
  ];
  const partes: PartesMail = { saludo, cierre, seccionHtml, seccionTexto, cliente: e.cliente, libroPropio: !!ctx.libroPropio?.(e.cliente) };
  const { html, texto } = cuerpoMail(partes.saludo, [partes], partes.cierre);

  const asuntoBase =
    aviso === 'a_cargar' && e.tipo !== 'total_no_cierra' && e.tipo !== 'faltante_en_arca'
      ? `Comprobantes de ${operacion} para cargar en Xubio · ${ctx.periodo} · ${e.cliente}`
      : `Consulta de comprobantes de ${operacion} · ${ctx.periodo} · ${e.cliente}`;
  const asunto = ctx.libroPropio?.(e.cliente) ? sinXubio(asuntoBase) : asuntoBase;
  const para = (ctx.emails[e.cliente] ?? '').split(',').map((m) => m.trim()).filter(Boolean).join(',');
  const base = { cuenta: ctx.cuenta, para, asunto };
  const url = urlComposeGmail(base);
  const urlConTexto = texto.length <= MAX_CUERPO_URL ? urlComposeGmail({ ...base, cuerpo: texto }) : null;
  return { url, para, urlConTexto, html, texto, partes };
}

/** Saludo, una o más secciones (pedido + tabla) y cierre: en HTML y en texto. */
function cuerpoMail(saludo: string, secciones: readonly Pick<PartesMail, 'seccionHtml' | 'seccionTexto'>[], cierre: readonly string[]) {
  const parrafo = (t: string) => `<p style="margin:0 0 12px">${esc(t)}</p>`;
  const html =
    '<div style="font-family:Arial,sans-serif;font-size:13px">' +
    parrafo(saludo) +
    secciones.map((s) => s.seccionHtml).join('') +
    cierre.map(parrafo).join('') +
    '</div>';
  const texto = [saludo, '', ...secciones.flatMap((s) => s.seccionTexto), ...cierre.flatMap((t) => [t, ''])].join('\n').trimEnd();
  return { html, texto };
}

/**
 * «Subir todos a Gmail»: los mails de un cliente en uno solo, con un saludo, cada
 * pedido con su tabla y un cierre. Null si no hay mails para juntar.
 */
export function unirMails(mails: readonly MailArmado[], ctx: ContextoVentana): MailArmado | null {
  const partes = mails.map((m) => m.partes).filter((p): p is PartesMail => !!p);
  const primera = partes[0];
  if (!primera) return null;
  if (partes.length === 1) return mails.find((m) => m.partes === primera) ?? null;
  const { html, texto } = cuerpoMail(primera.saludo, partes, primera.cierre);
  const asuntoBase = `Consulta de comprobantes · ${ctx.periodo} · ${primera.cliente}`;
  const asunto = primera.libroPropio ? sinXubio(asuntoBase) : asuntoBase;
  const para = mails[0].para;
  const base = { cuenta: ctx.cuenta, para, asunto };
  const urlConTexto = texto.length <= MAX_CUERPO_URL ? urlComposeGmail({ ...base, cuerpo: texto }) : null;
  return { url: urlComposeGmail(base), para, urlConTexto, html, texto };
}

/**
 * Copia sincrónica del mail (con la tabla), el respaldo de `copiarMailConFormato`.
 * Antes era la única: con el `navigator.clipboard` asincrónico Gmail se abría
 * antes de terminar de copiar y quedaba vacío, solo con la firma. Ahora Gmail
 * se abre recién cuando la copia terminó.
 */
export function copiarMail(m: Pick<MailArmado, 'html' | 'texto'>): boolean {
  const alCopiar = (ev: ClipboardEvent) => {
    ev.clipboardData?.setData('text/html', m.html);
    ev.clipboardData?.setData('text/plain', m.texto);
    ev.preventDefault();
  };
  // execCommand('copy') necesita algo seleccionado para disparar el evento.
  const apoyo = document.createElement('textarea');
  apoyo.value = m.texto;
  apoyo.setAttribute('readonly', '');
  apoyo.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0';
  document.body.appendChild(apoyo);
  apoyo.select();
  document.addEventListener('copy', alCopiar);
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch {
    ok = false;
  } finally {
    document.removeEventListener('copy', alCopiar);
    apoyo.remove();
  }
  return ok;
}

/**
 * Copia el mail con formato (`text/html` con la tabla y `text/plain`) con
 * `navigator.clipboard.write`. Se espera a que termine ANTES de abrir Gmail: si
 * el navegador se abre primero, la app pierde el foco y la copia falla. Si el
 * portapapeles asincrónico no está (o no deja), se usa la copia sincrónica.
 */
export async function copiarMailConFormato(m: Pick<MailArmado, 'html' | 'texto'>): Promise<boolean> {
  try {
    if (navigator.clipboard?.write && typeof ClipboardItem !== 'undefined') {
      await navigator.clipboard.write([
        new ClipboardItem({
          'text/html': new Blob([m.html], { type: 'text/html' }),
          'text/plain': new Blob([m.texto], { type: 'text/plain' }),
        }),
      ]);
      return true;
    }
  } catch {
    // Sin permiso o sin foco: se prueba la copia sincrónica.
  }
  return copiarMail(m);
}

/** Aviso discreto abajo a la derecha, por encima de la ventana de hallazgos. */
export function avisoMail(texto: string, tipo: 'ok' | 'error' = 'ok', enlace?: { texto: string; url: string }): HTMLElement {
  document.querySelector('.ve-aviso-mail')?.remove();
  const aviso = document.createElement('div');
  aviso.className = 've-aviso-mail';
  aviso.setAttribute('role', 'status');
  aviso.textContent = texto;
  aviso.style.cssText =
    'position:fixed;right:20px;bottom:20px;z-index:2000;max-width:min(420px,calc(100vw / var(--zoom) - 40px));padding:12px 16px;' +
    'border-radius:10px;font:600 14px/1.4 system-ui,sans-serif;color:#fff;box-shadow:0 8px 24px rgba(15,23,42,.3);' +
    `background:${tipo === 'ok' ? 'var(--color-ok)' : 'var(--color-error-texto)'}`;
  if (enlace) {
    const a = document.createElement('a');
    a.textContent = enlace.texto;
    a.href = enlace.url;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.style.cssText = 'display:inline-block;margin-left:10px;color:#fff;text-decoration:underline;white-space:nowrap';
    aviso.append(a);
  }
  document.body.appendChild(aviso);
  setTimeout(() => aviso.remove(), enlace ? 12000 : 6000);
  return aviso;
}

/**
 * Clic en «Consultar al cliente»: copia el mail con la tabla y recién después
 * abre Gmail (cuenta, destinatario y asunto). Si Gmail se abre primero, la app
 * pierde el foco y la copia falla.
 *
 * `pegar`: con el backend en esta PC, él aprieta Ctrl+V cuando Gmail queda
 * adelante. Solo con destinatario: sin él, Gmail deja el cursor en «Para» y el
 * mail se pegaría ahí.
 */
export async function abrirMail(m: MailArmado, pegar?: () => Promise<void>, adjunto = ''): Promise<void> {
  if (await copiarMailConFormato(m)) {
    let solo = false;
    if (pegar && m.para) {
      try {
        await pegar();
        solo = true;
      } catch {
        // Sin backend local: queda el Ctrl+V a mano.
      }
    }
    avisoMail(
      solo
        ? `Correo con tabla copiado: se pega solo en Gmail en unos segundos (no cambies de ventana).${adjunto}`
        : `Correo con tabla copiado al portapapeles. Presiona Ctrl + V en Gmail${adjunto ? `.${adjunto}` : ''}`,
    );
    window.open(m.url, '_blank', 'noopener,noreferrer');
    return;
  }
  // Sin portapapeles: el texto plano en la URL (sin bordes, pero completo), si entra.
  avisoMail(
    m.urlConTexto
      ? 'No se pudo copiar la tabla: Gmail se abre con el texto del correo.'
      : 'No se pudo copiar el correo: Gmail se abre sin el texto.',
    'error',
  );
  window.open(m.urlConTexto ?? m.url, '_blank', 'noopener,noreferrer');
}

/** El asunto con el que se armó el mail. */
export function asuntoDe(m: Pick<MailArmado, 'url'>): string {
  return new URL(m.url).searchParams.get('su') ?? '';
}

/** Los «Borradores» de esa casilla en Gmail. */
function urlBorradores(cuenta: string): string {
  return `https://mail.google.com/mail/?authuser=${encodeURIComponent(cuenta)}#drafts`;
}

/** Avisa que el mail quedó en «Borradores», con el enlace para ir. */
export function avisarBorrador(m: Pick<MailArmado, 'para'>, { cuenta, aviso }: { cuenta: string; aviso: string }): void {
  const listo = m.para ? `Borrador guardado para ${m.para}.` : 'Borrador guardado sin destinatario: completalo en Gmail (o cargá el email en Clientes).';
  avisoMail(aviso ? `${listo} ${aviso}` : listo, aviso ? 'error' : 'ok', { texto: 'Abrir Borradores', url: urlBorradores(cuenta) });
}

/**
 * Con Gmail conectado: deja el mail en «Borradores» sin salir de la app. Una vez
 * guardado, el mismo botón pasa a abrir los Borradores de Gmail.
 */
export async function guardarEnBorradores(m: MailArmado, boton: HTMLElement, guardar: () => Promise<{ cuenta: string; aviso: string }>): Promise<void> {
  if (boton.getAttribute('aria-busy') === 'true') return;
  const guardado = boton.dataset['borradorEn'];
  if (guardado) {
    window.open(urlBorradores(guardado), '_blank', 'noopener,noreferrer');
    return;
  }
  const texto = boton.textContent ?? '';
  boton.setAttribute('aria-busy', 'true');
  boton.textContent = 'Guardando borrador…';
  try {
    const hecho = await guardar();
    boton.dataset['borradorEn'] = hecho.cuenta;
    boton.textContent = `✓ Abrir en Borradores · ${texto.replace(/^✉ /, '')}`;
    boton.title = `Ya está guardado: abre los Borradores de ${hecho.cuenta} en Gmail.`;
    boton.classList.add('ve-boton-guardado');
    avisarBorrador(m, hecho);
  } catch (e) {
    boton.textContent = texto;
    avisoMail(`${mensajeDeError(e, 'No se pudo guardar el borrador.')} Mientras tanto podés usar «Solo copiar».`, 'error');
  } finally {
    boton.removeAttribute('aria-busy');
  }
}

/**
 * La opción manual, para los casos especiales: copia el mail con la tabla y NO abre
 * Gmail. Se pega donde haga falta (otra cuenta, Outlook, un mail ya empezado) y se
 * edita antes de mandarlo. El aviso dice a quién y con qué asunto iba.
 */
export async function copiarSinAbrir(m: MailArmado, adjunto = ''): Promise<boolean> {
  if (!(await copiarMailConFormato(m))) {
    avisoMail('No se pudo copiar el correo. Probá con «Consultar al cliente», que abre Gmail con el texto.', 'error');
    return false;
  }
  const asunto = asuntoDe(m);
  const datos = [m.para && `Para: ${m.para}`, asunto && `Asunto: ${asunto}`].filter(Boolean).join(' · ');
  avisoMail(`Correo con tabla copiado. Pegalo con Ctrl + V donde lo vayas a mandar y editalo antes de enviarlo.${datos ? ` ${datos.replace(/\.?$/, '.')}` : ''}${adjunto}`);
  return true;
}

/** «✉ Consultar al cliente»: abre Gmail con el mail armado (o bloqueado en Empleado). */
export function botonMail(e: Advertencia, canEdit: boolean, tabla?: TablaMail, conOperacion = false, aviso?: AvisoCarga): string {
  // Con Ventas y Compras en el mismo bloque hay un mail por operación: el botón dice cuál.
  const nombre = aviso === 'cargadas' ? 'Avisar que se cargaron' : aviso === 'a_cargar' ? 'Pedir que las carguen' : 'Consultar al cliente';
  const texto = `✉ ${nombre}${conOperacion && e.operacion ? ` · ${esc(e.operacion)}` : ''}`;
  if (!canEdit) return `<button type="button" class="ve-boton ve-boton-gmail" disabled title="${BLOQUEADO}">${texto}</button>`;
  const email = contexto.emails[e.cliente];
  const aBorradores = !!(contexto.guardarBorrador ?? contexto.conectarYGuardar);
  const destino = aBorradores
    ? email
      ? `Guarda en Borradores de Gmail un mail para ${email}`
      : 'Guarda el mail en Borradores de Gmail, sin destinatario: el cliente no tiene email cargado (cargalo en Clientes)'
    : email
      ? `Abre Gmail con un mail a ${email}`
      : 'El cliente no tiene email cargado: se abre Gmail sin destinatario (cargalo en Clientes)';
  const m = armarMail(e, contexto, tabla, aviso);
  const queDice =
    aviso === 'cargadas'
      ? 'Avisa que ya las cargamos en Xubio y pide percepciones, centro de costo y forma de pago'
      : aviso === 'a_cargar'
        ? `Le pide al cliente que las cargue él en Xubio${aBorradores ? ', con el Excel de las partidas adjunto' : ' y descarga el Excel de las partidas para adjuntarlo'}`
        : '';
  const ayudaBase = `${queDice ? `${queDice}. ` : ''}${destino}. ${aBorradores ? 'No se envía: lo revisás y lo mandás vos.' : 'El mail con la tabla queda copiado: pegalo en Gmail con Ctrl + V.'}`;
  // Con otros clientes en la ventana, el de MATERIALES igual habla de su Libro IVA.
  const ayuda = contexto.libroPropio?.(e.cliente) ? sinXubio(ayudaBase) : ayudaBase;
  const id = String(mailsArmados.size + 1);
  mailsArmados.set(id, m);
  // Al pedir que las carguen, va con el Excel de las partidas (se descarga para adjuntarlo).
  if (aviso === 'a_cargar') adjuntos.set(id, { cliente: e.cliente, operacion: e.operacion ?? null });
  // Debajo, cómo sigue: Gmail se abre adelante y tapa el aviso de «copiado».
  return (
    `<span class="ve-mail-con-pista"><a class="ve-boton ve-boton-gmail" data-mail="${id}"${aviso ? ` data-aviso="${aviso}"` : ''} href="${esc(m.url)}" target="_blank" rel="noopener noreferrer" title="${esc(ayuda)}">${texto}</a>` +
    `<button type="button" class="ve-mail-manual" data-mail-copiar="${id}" title="Caso especial: copia el mail con la tabla sin abrir Gmail, para mandarlo desde otro lado o cambiarlo antes">Solo copiar</button></span>`
  );
}

/**
 * La línea de mails de cada cliente: dónde quedan (y cómo cambiarlo) y, si hay más de uno,
 * «Todo en un solo mail», que los junta (un saludo, cada pedido con su tabla y un cierre).
 */
export function lineaMails(ctx: ContextoVentana): string {
  const donde = !ctx.configurarGmail
    ? '<span></span>'
    : ctx.cuentaBorradores
      ? `<span>✉ Los mails quedan en <strong>Borradores de ${esc(ctx.cuentaBorradores)}</strong>, sin enviarse. <button type="button" class="ve-enlace" data-gmail>Cambiar</button></span>`
      : '<span>✉ Los mails se guardan en Borradores de Gmail. La primera vez hay que <button type="button" class="ve-enlace" data-gmail>conectar Gmail</button>.</span>';
  return (
    `<div class="ve-mails" data-mails hidden>${donde}` +
    '<button type="button" class="ve-boton ve-boton-gmail" data-mail-todos-btn title="Junta todos los avisos del cliente en un solo mail (salvo «Partidas de ARCA no encontradas», que van con sus botones)">✉ Todo en un solo mail</button>' +
    '</div>'
  );
}

/**
 * Los mails de un cliente que entran en «Todo en un solo mail». Quedan afuera los de
 * «Partidas de ARCA no encontradas» (se mandan con sus propios botones) y, en «A revisar»
 * con pills, los de la operación no elegida.
 */
export function mailsDelGrupo(grupo: HTMLElement): HTMLElement[] {
  return [...grupo.querySelectorAll<HTMLElement>('a[data-mail]')].filter(
    (a) => !a.closest('[data-bloque="subir"]') && !a.closest('.ve-mail-op[hidden]'),
  );
}

function destinoDe(accion: string, canEdit: boolean): { href: string } | null {
  const a = accion.toLowerCase();
  if (a.includes('clave de arca') || a.includes('cuit del cliente')) return { href: '/clientes' };
  // Nuevo control no existe para el empleado: «Volver a correr» queda como etiqueta.
  if (a.includes('volver a correr')) return canEdit ? { href: '/control' } : null;
  // «Convertir AUX» es el nombre viejo (controles guardados antes del cambio).
  if (a.includes('faltantes a xubio') || a.includes('convertir aux')) return { href: '/convertir-aux' };
  return null;
}

export function botonesYEtiquetas(e: Advertencia, canEdit: boolean): { botones: string; etiquetas: string } {
  const botones: string[] = [];
  const etiquetas: string[] = [];
  for (const accion of e.acciones) {
    if (accion.toLowerCase().includes('xubio')) continue;
    if (accion === 'Sin acción') continue;
    if (accion === 'Consultar al cliente') {
      botones.push(botonMail(e, canEdit));
      continue;
    }
    const destino = destinoDe(accion, canEdit);
    if (destino && canEdit) {
      botones.push(`<a class="ve-boton" href="${esc(destino.href)}">${esc(accion)} →</a>`);
    } else if (destino) {
      botones.push(`<button type="button" class="ve-boton" disabled title="${BLOQUEADO}">${esc(accion)}</button>`);
    } else {
      etiquetas.push(`<span class="ve-etiqueta">${esc(accion)}</span>`);
    }
  }
  return { botones: botones.join(''), etiquetas: etiquetas.join('') };
}

/** «Subir a Xubio» de un clic en las partidas de ARCA no encontradas en el Libro IVA. */
export function botonSubir(e: Advertencia, indice: number, canEdit: boolean, conOp: boolean, tildadas = aCorregir(e)): string {
  const texto = `⬆ Subir${conOp && e.operacion ? ` ${e.operacion}` : ''} a Xubio`;
  const op = esc(e.operacion ?? '');
  if (!canEdit) return `<button type="button" class="ve-boton ve-boton-chico" data-subir-op="${op}" disabled title="${BLOQUEADO}">${esc(texto)}</button>`;
  return `<button type="button" class="ve-boton ve-boton-chico" data-subir="${indice}" data-subir-op="${op}"${tildadas ? '' : ' disabled'} title="Lleva los comprobantes tildados a «Subir a Xubio», listos para cargar">${esc(texto)}</button>`;
}
