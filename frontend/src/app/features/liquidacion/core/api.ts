import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, firstValueFrom } from 'rxjs';
import { environment } from '../../../../environments/environment';
import { Cliente, Clientes, CuentasAsiento, BotPadron, BotSifere, Deducciones, ClientesLeidos, Comparacion, DatosCliente, Descarga, HojaPapel, Liquidacion, Manual, OrigenClientes, Provision, Proyeccion, PruebaXubio, TraidoXubio, Resumen, ResumenProyeccion, Sistema, VistaArchivo } from './modelos';

/** Control de Facturas cuelga acá la API de Liquidación. */
export const API = `${environment.apiUrl}/liquidacion`;

@Injectable({ providedIn: 'root' })
export class Api {
  private readonly http = inject(HttpClient);

  liquidaciones = () => this.pedir(this.http.get<Resumen[]>(`${API}/liquidaciones`));
  deducciones = (periodo?: string) => this.pedir(this.http.get<Deducciones>(`${API}/deducciones`, { params: periodo ? { periodo } : {} }));
  loteSifere = (periodo: string, cliente: string, lote: string) =>
    this.pedir(this.http.get(`${API}/deducciones/${periodo}/${cliente}/${lote}`, { responseType: 'blob' }));
  traerDeducciones = (periodo: string, cliente: string) => this.pedir(this.http.post<Descarga>(`${API}/deducciones/${periodo}/${cliente}/traer`, {}));
  llevarASifere = (tarea: 'probar' | 'importar', periodo: string, cliente: string, cortar: boolean) =>
    this.pedir(this.http.post<BotSifere>(`${API}/deducciones/${periodo}/${cliente}/sifere/${tarea}`, { cortar }));
  botSifere = () => this.pedir(this.http.get<BotSifere>(`${API}/deducciones-sifere`));
  cancelarSifere = () => this.pedir(this.http.post<BotSifere>(`${API}/deducciones-sifere/cancelar`, {}));
  provision = (periodo?: string, ids?: string[]) =>
    this.pedir(this.http.get<Provision>(`${API}/provision`, { params: { ...(periodo ? { periodo } : {}), ...(ids ? { ids: ids.join(',') } : {}) } }));
  provisionExcel = (periodo: string, ids: string[]) =>
    this.pedir(this.http.get(`${API}/provision/${periodo}/excel`, { params: { ids: ids.join(',') }, responseType: 'blob' }));
  provisionTraido = (periodo: string, cliente: string) => this.pedir(this.http.get<TraidoXubio>(`${API}/provision/${periodo}/ventas/${cliente}`));
  provisionCuentas = (cliente: string, debe: string, haber: string) =>
    this.pedir(this.http.put<CuentasAsiento>(`${API}/provision/cuentas/${cliente}`, { debe, haber }));
  provisionXubio = (tarea: 'bajar' | 'cuentas' | 'probar' | 'subir', periodo: string, ids: string[]) =>
    this.pedir(this.http.post<PruebaXubio>(`${API}/provision/${periodo}/xubio/${tarea}`, { ids }));
  pruebaXubio = () => this.pedir(this.http.get<PruebaXubio>(`${API}/provision-xubio`));
  cancelarPruebaXubio = () => this.pedir(this.http.post<PruebaXubio>(`${API}/provision-xubio/cancelar`, {}));
  liquidacion = (id: string) => this.pedir(this.http.get<Liquidacion>(`${API}/liquidaciones/${id}`));
  crear = (cliente_id: string, periodo: string) =>
    this.pedir(this.http.post<Liquidacion>(`${API}/liquidaciones`, { cliente_id, periodo }));
  importarPapel = (archivo: File) =>
    this.pedir(this.http.post<Liquidacion>(`${API}/liquidaciones/importar`, formulario('archivo', [archivo])));
  borrar = (id: string) => this.pedir(this.http.delete<void>(`${API}/liquidaciones/${id}`));
  guardar = (id: string, manual: Manual) =>
    this.pedir(this.http.put<Liquidacion>(`${API}/liquidaciones/${id}/manual`, manual));
  /** De nuevo con los datos de la ficha del cliente; los archivos quedan. */
  rearmar = (id: string) => this.pedir(this.http.post<Liquidacion>(`${API}/liquidaciones/${id}/rearmar`, {}));
  proyecciones = () => this.pedir(this.http.get<ResumenProyeccion[]>(`${API}/proyecciones`));
  /** La de ese cliente y ese mes; si no hay, la empieza. */
  abrirProyeccion = (cliente_id: string, periodo: string) => this.pedir(this.http.post<Proyeccion>(`${API}/proyecciones`, { cliente_id, periodo }));
  proyeccion = (id: string) => this.pedir(this.http.get<Proyeccion>(`${API}/proyecciones/${id}`));
  cambiarProyeccion = (id: string, datos: Partial<Pick<Proyeccion, 'hasta' | 'saldo_tecnico' | 'saldo_libre'>>) =>
    this.pedir(this.http.put<Proyeccion>(`${API}/proyecciones/${id}`, datos));
  traerProyeccion = (id: string) => this.pedir(this.http.post<Descarga>(`${API}/proyecciones/${id}/traer`, {}));
  proyeccionExcel = (id: string) => this.pedir(this.http.get(`${API}/proyecciones/${id}/excel`, { responseType: 'blob' }));
  borrarProyeccion = (id: string) => this.pedir(this.http.delete<void>(`${API}/proyecciones/${id}`));
  cargar = (id: string, archivos: File[]) =>
    this.pedir(this.http.post<Liquidacion>(`${API}/liquidaciones/${id}/archivos`, formulario('archivos', archivos)));
  quitar = (id: string, clase: string) =>
    this.pedir(this.http.delete<Liquidacion>(`${API}/liquidaciones/${id}/archivos/${clase}`));
  sinMovimientos = (id: string, clase: string) =>
    this.pedir(this.http.put<Liquidacion>(`${API}/liquidaciones/${id}/archivos/${clase}/vacio`, {}));
  vista = (id: string, clase: string) => this.pedir(this.http.get<VistaArchivo>(`${API}/liquidaciones/${id}/archivos/${clase}/vista`));
  original = (id: string, clase: string) =>
    this.pedir(this.http.get(`${API}/liquidaciones/${id}/archivos/${clase}/original`, { responseType: 'blob' }));
  /** La hoja «Liq» del FO 04-03, con las fórmulas resueltas. */
  hojaLiq = (id: string) => this.pedir(this.http.get<HojaPapel[]>(`${API}/liquidaciones/${id}/liq`));
  comparar = (id: string, archivo: File) =>
    this.pedir(this.http.post<Comparacion>(`${API}/liquidaciones/${id}/comparar`, formulario('archivo', [archivo])));
  /** Arma la «Liq» solo con los datos de un FO 04-03, sin guardar nada. */
  probar = (archivo: File) => this.pedir(this.http.post<Comparacion>(`${API}/prueba`, formulario('archivo', [archivo])));
  probarExcel = (archivo: File) => this.pedir(this.http.post(`${API}/prueba/excel`, formulario('archivo', [archivo]), { responseType: 'blob' }));
  borrador = (id: string) => this.pedir(this.http.get<HojaPapel[]>(`${API}/liquidaciones/${id}/borrador`));
  borradorExcel = (id: string) => this.pedir(this.http.get(`${API}/liquidaciones/${id}/borrador/excel`, { responseType: 'blob' }));
  excel = (id: string) => this.pedir(this.http.get(`${API}/liquidaciones/${id}/excel`, { responseType: 'blob' }));

  descargar = (id: string, sitios: string[]) =>
    this.pedir(this.http.post<Descarga>(`${API}/liquidaciones/${id}/descargar`, { sitios }));
  descarga = () => this.pedir(this.http.get<Descarga>(`${API}/descarga`));
  captura = (sitio: string) => this.pedir(this.http.get(`${API}/descarga/captura/${sitio}`, { responseType: 'blob' }));
  buscarJurisdicciones = (cliente_id: string, periodo?: string) => this.pedir(this.http.post<BotPadron>(`${API}/padron`, { cliente_id, periodo }));
  padron = () => this.pedir(this.http.get<BotPadron>(`${API}/padron`));
  cancelarPadron = () => this.pedir(this.http.post<BotPadron>(`${API}/padron/cancelar`, {}));
  fotoPadron = () => this.pedir(this.http.get(`${API}/padron/foto`, { responseType: 'blob' }));
  aplicarPadron = (id: string) => this.pedir(this.http.post<Liquidacion>(`${API}/liquidaciones/${id}/padron`, {}));
  cancelarDescarga = () => this.pedir(this.http.post<Descarga>(`${API}/descarga/cancelar`, {}));

  clientes = () => this.pedir(this.http.get<Clientes>(`${API}/clientes`));
  guardarCliente = (datos: DatosCliente, id?: string) =>
    this.pedir(id ? this.http.put<Cliente>(`${API}/clientes/${id}`, datos) : this.http.post<Cliente>(`${API}/clientes`, datos));
  borrarCliente = (id: string) => this.pedir(this.http.delete<void>(`${API}/clientes/${id}`));
  guardarClave = (id: string, sistema: Sistema, usuario: string, clave: string) =>
    this.pedir(this.http.put<void>(`${API}/clientes/${id}/claves/${sistema}`, { usuario, clave }));
  guardarXubio = (usuario: string, clave: string) => this.pedir(this.http.put<void>(`${API}/xubio`, { usuario, clave }));
  /** Sin `guardar`, solo dice qué leyó y qué cambiaría. */
  importarClientes = (origen: OrigenClientes, guardar: boolean) => {
    const datos = typeof origen === 'string' ? new FormData() : formulario('archivo', [origen]);
    if (typeof origen === 'string') datos.append('texto', origen);
    datos.append('guardar', String(guardar));
    return this.pedir(this.http.post<ClientesLeidos>(`${API}/clientes/importar`, datos));
  };
  /** En la app instalada, además, empieza a bajar la versión nueva. */
  modeloClientes = () => this.pedir(this.http.get(`${API}/clientes/modelo`, { responseType: 'blob' }));

  /** Los errores salen como Error con un texto para mostrar. */
  private async pedir<T>(pedido: Observable<T>): Promise<T> {
    try {
      return await firstValueFrom(pedido, { defaultValue: undefined as T });
    } catch (e) {
      const r = e as HttpErrorResponse;
      const detalle: unknown = r.error?.detail;
      if (typeof detalle === 'string') throw new Error(detalle);
      throw new Error(
        r.status === 0 || r.status >= 500
          ? 'No se pudo hablar con el programa. Fijate que el backend esté prendido.'
          : 'No se pudo completar el pedido.',
      );
    }
  }
}

function formulario(campo: string, archivos: File[]): FormData {
  const datos = new FormData();
  for (const a of archivos) datos.append(campo, a, a.name);
  return datos;
}
