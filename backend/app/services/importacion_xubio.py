<<<<<<< HEAD
"""«Subir a Xubio»: carga comprobantes en la empresa del cliente por la API de Xubio.

Entran el .zip con el CSV de ARCA (de un control o de «Convertir AUX») o el .xls del
Conversor. Se leen, se revisa cuáles ya están y se crean los que faltan, uno por uno.
Lo que la API no acepta lo importa el bot al final (ver ``carga_hibrida``). Volver a
subir el mismo archivo no repite nada.

El archivo se usa en memoria: no queda copia en el servidor.
=======
"""Botón «Subir a Xubio» de la pestaña Subir a Xubio.

Abre Xubio en la PC del backend, entra a la empresa del cliente y, en
Compras/Ventas > Comprobantes > Acciones > Importar > Desde Mis Comprobantes
(ARCA), carga el .zip con el CSV de esa operación, aprieta «Importar» y lee lo
que contesta Xubio (si dice que importó, Chrome se cierra solo; si no, la ventana
queda abierta para que la persona mire).

Solo con ``MODULONUEVO_XUBIO_IMPORTAR=0`` frena antes de «Importar» y deja que lo
apriete la persona (se cierra cuando la cierra o a los 15 minutos).
>>>>>>> def3c07f482f4b70b1830d2b8f3e66f92b4294bf
"""

from __future__ import annotations

import io
import logging
<<<<<<< HEAD
import re
import threading
import zipfile
from functools import partial
from pathlib import Path

from ..auditor.csv_arca import PREFIJO_CSV
from ..core.errors import BotError
from ..core.storage import ClientesRepository, CredencialesXubioRepository
from ..xubio_api.lectura import ArchivoInvalido, Comprobante, leer_csv_arca, leer_xls, recortar_csv_arca, recortar_xls
from . import ejecuciones as ejecuciones_srv
from .carga_hibrida import CargaHibrida, Recorte
from .credenciales import ServicioCredenciales

logger = logging.getLogger("modulonuevo.xubio")  # va a backend.log
_candado = threading.Lock()
_en_curso: set[str] = set()  # clientes
=======
import os
import tempfile
import threading
import zipfile
from pathlib import Path

from ..auditor.csv_arca import PREFIJO_CSV
from ..bots.xubio import SesionXubio
from ..core.storage import ClientesRepository, CredencialesXubioRepository
from . import ejecuciones as ejecuciones_srv
from .credenciales import ServicioCredenciales

logger = logging.getLogger(__name__)

# Login, empresa, carga del archivo y la importación (hasta 2 minutos).
ESPERA_RESULTADO_S = 360
VENTANA_ABIERTA_S = 15 * 60
# Importó bien: Chrome queda unos segundos con la respuesta de Xubio y se cierra.
VER_RESULTADO_S = 5
_en_curso = threading.Lock()


def importa_solo() -> bool:
    """¿El bot aprieta «Importar»? Sí, siempre; solo con la variable en 0 frena con el archivo cargado."""
    return os.getenv("MODULONUEVO_XUBIO_IMPORTAR", "").strip().lower() not in ("0", "false", "no")
>>>>>>> def3c07f482f4b70b1830d2b8f3e66f92b4294bf


class ErrorImportacion(Exception):
    def __init__(self, mensaje: str, status: int = 422):
        super().__init__(mensaje)
        self.mensaje = mensaje
        self.status = status


def csv_de_operacion(zip_bytes: bytes, operacion: str) -> tuple[str, bytes]:
    """Del .zip del cliente (Ventas y/o Compras), el CSV de esa operación."""
    try:
        with zipfile.ZipFile(io.BytesIO(zip_bytes)) as z:
            for nombre in z.namelist():
                if Path(nombre).name.startswith(f"{PREFIJO_CSV} {operacion} "):
                    return Path(nombre).name, z.read(nombre)
    except zipfile.BadZipFile as exc:
        raise ErrorImportacion("El archivo no es un .zip válido.") from exc
    raise ErrorImportacion(f"El .zip no tiene el CSV de {operacion}.")


<<<<<<< HEAD
def nombre_original(nombre: str, contenido: bytes) -> str:
    """El nombre que le puso ARCA a lo que exportó. Solo los controles viejos lo
    guardaban renombrado («Mis comprobantes - … .csv»): ahí se recupera el de ARCA,
    que es el del CSV de adentro con .zip."""
=======
def zip_para_xubio(nombre_csv: str, contenido: bytes) -> bytes:
    """Como el .zip de ARCA: un solo CSV en la raíz (lo que pide Xubio)."""
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr(nombre_csv, contenido)
    return buffer.getvalue()


def preparar(
    cliente: str,
    operacion: str,
    zip_bytes: bytes,
    clientes: ClientesRepository,
    credenciales: CredencialesXubioRepository,
    log=logger.info,
) -> dict:
    """Corre el bot hasta importar en Xubio. Devuelve el resultado o lanza
    ErrorImportacion. Si no quedó claro que importó, la ventana de Chrome queda
    abierta en otro hilo para que la persona revise."""
    _validar(cliente, operacion, clientes)
    nombre_csv, contenido = csv_de_operacion(zip_bytes, operacion)
    return _correr(cliente, operacion, f"{Path(nombre_csv).stem}.zip", zip_para_xubio(nombre_csv, contenido),
                   "importar_arca", clientes, credenciales, log)


def nombre_original(nombre: str, contenido: bytes) -> str:
    """El nombre con que se sube lo que exportó ARCA: el mismo que le puso ARCA. Solo
    los controles viejos lo guardaban renombrado («Mis comprobantes - … .csv»): ahí
    se recupera el de ARCA, que es el del CSV de adentro con .zip."""
>>>>>>> def3c07f482f4b70b1830d2b8f3e66f92b4294bf
    nombre = Path(nombre).name
    if nombre.lower().startswith("comprobantes_consulta_csv_"):
        return nombre
    try:
        with zipfile.ZipFile(io.BytesIO(contenido)) as z:
            adentro = [n for n in z.namelist() if n.lower().endswith(".csv")]
    except zipfile.BadZipFile as exc:
        raise ErrorImportacion("El archivo de ARCA no es un .zip válido: volvé a correr el control.") from exc
    if len(adentro) != 1:
        raise ErrorImportacion("El .zip de ARCA tiene que traer un solo CSV: volvé a correr el control.")
    return f"{Path(adentro[0]).stem}.zip"


<<<<<<< HEAD
def preparar(
    cliente: str, operacion: str, zip_bytes: bytes,
    clientes: ClientesRepository, credenciales: CredencialesXubioRepository, log=logger.info, repetir: bool = False,
) -> dict:
    """El .zip que armó la app (Convertir AUX o comprobantes revisados)."""
    _validar(cliente, operacion, clientes)
    nombre, contenido = csv_de_operacion(zip_bytes, operacion)
    return _cargar(
        cliente, operacion, nombre, _leer(leer_csv_arca, contenido), partial(recortar_csv_arca, nombre, contenido),
        clientes, credenciales, repetir, log,
    )


def subir_original(
    cliente: str, operacion: str, nombre: str, contenido: bytes,
    clientes: ClientesRepository, credenciales: CredencialesXubioRepository, log=logger.info, repetir: bool = False,
) -> dict:
    """El .zip que exportó ARCA en el control (solo con los comprobantes tildados)."""
    _validar(cliente, operacion, clientes)
    nombre = nombre_original(nombre, contenido)
    return _cargar(
        cliente, operacion, nombre, _leer(leer_csv_arca, contenido), partial(recortar_csv_arca, nombre, contenido),
        clientes, credenciales, repetir, log,
    )


def subir_excel(
    cliente: str, operacion: str, nombre: str, xls: bytes,
    clientes: ClientesRepository, credenciales: CredencialesXubioRepository, log=logger.info, repetir: bool = False,
) -> dict:
    """El .xls del Conversor de facturas."""
    _validar(cliente, operacion, clientes)
    if not xls.startswith(bytes.fromhex("D0CF11E0")):
        raise ErrorImportacion("El Excel no es el .xls del Conversor: generalo de nuevo.")
    nombre = f"{Path(nombre).stem or operacion}.xls"  # el bot distingue el archivo por la extensión
    return _cargar(
        cliente, operacion, nombre, _leer(leer_xls, xls, operacion), partial(recortar_xls, nombre, xls, operacion),
        clientes, credenciales, repetir, log,
    )
=======
def subir_original(
    cliente: str,
    operacion: str,
    nombre: str,
    contenido: bytes,
    clientes: ClientesRepository,
    credenciales: CredencialesXubioRepository,
    log=logger.info,
) -> dict:
    """El .zip que exportó ARCA en el control, sin abrirlo ni rearmarlo (Xubio no
    acepta otro), en «Importar desde Mis Comprobantes (ARCA)»."""
    _validar(cliente, operacion, clientes)
    return _correr(cliente, operacion, nombre_original(nombre, contenido), contenido,
                   "importar_arca", clientes, credenciales, log)


def subir_excel(
    cliente: str,
    operacion: str,
    nombre: str,
    xls: bytes,
    clientes: ClientesRepository,
    credenciales: CredencialesXubioRepository,
    log=logger.info,
) -> dict:
    """El .xls del Conversor (modelo de Xubio) en Compras o Ventas > Importar >
    Desde Excel, en la empresa del cliente. Como la carga de ARCA: aprieta «Importar»
    (salvo con MODULONUEVO_XUBIO_IMPORTAR=0)."""
    _validar(cliente, operacion, clientes)
    if not xls.startswith(bytes.fromhex("D0CF11E0")):
        raise ErrorImportacion("Xubio pide el Excel en formato 2003 (.xls): generalo de nuevo desde el Conversor.")
    nombre = Path(nombre).name or f"{operacion}.xls"
    if not nombre.lower().endswith(".xls"):
        nombre = f"{Path(nombre).stem}.xls"
    return _correr(cliente, operacion, nombre, xls, "importar_excel", clientes, credenciales, log)
>>>>>>> def3c07f482f4b70b1830d2b8f3e66f92b4294bf


def _validar(cliente: str, operacion: str, clientes: ClientesRepository) -> None:
    if operacion not in ("Ventas", "Compras"):
        raise ErrorImportacion("Operación inválida: Ventas o Compras.")
    if cliente not in clientes.listar_publico():
        raise ErrorImportacion(f"«{cliente}» no está en Clientes.", 404)
<<<<<<< HEAD
    # Un control en curso está leyendo de Xubio: si se carga en el medio, sale a medias.
    if ejecuciones_srv.activa() is not None:
        raise ErrorImportacion("Hay un control en curso: esperá a que termine para subir a Xubio.", 409)


def _leer(lector, *args) -> list[Comprobante]:
    try:
        comprobantes = lector(*args)
    except ArchivoInvalido as exc:
        raise ErrorImportacion(str(exc)) from exc
    if not comprobantes:
        raise ErrorImportacion("El archivo no tiene comprobantes para subir.")
    return comprobantes


def mensaje_de_xubio(exc: BaseException) -> str:
    """El error, con los textos del control adaptados a una acción suelta."""
    motivo = ejecuciones_srv._mensaje_de_error(str(exc) or type(exc).__name__, "Xubio")
    return re.sub("(v|V)olvé a correr(?: el control|lo)", lambda m: f"{m[1]}olvé a intentar", motivo)


def _cargar(
    cliente: str, operacion: str, archivo: str, comprobantes: list[Comprobante], recortar: Recorte,
    clientes: ClientesRepository, credenciales: CredencialesXubioRepository, repetir: bool, log,
) -> dict:
    # Una carga por cliente a la vez: dos del mismo podrían crear lo mismo dos veces.
    with _candado:
        if cliente in _en_curso:
            raise ErrorImportacion(f"Ya hay una carga en Xubio de «{cliente}» en curso: esperá a que termine.", 409)
        _en_curso.add(cliente)
=======
    if ejecuciones_srv.activa() is not None:
        raise ErrorImportacion("Hay un control en curso: esperá a que termine para usar Xubio.", 409)


def _correr(
    cliente: str,
    operacion: str,
    nombre_archivo: str,
    contenido: bytes,
    accion: str,
    clientes: ClientesRepository,
    credenciales: CredencialesXubioRepository,
    log,
) -> dict:
    cred = ServicioCredenciales(clientes, credenciales).xubio()

    # Se suelta el mismo objeto que se tomó (aunque después se reemplace el global).
    bloqueo = _en_curso
    if not bloqueo.acquire(blocking=False):
        raise ErrorImportacion("Ya hay una carga en Xubio abierta: cerrá esa ventana de Chrome primero.", 409)

    try:
        carpeta = Path(tempfile.mkdtemp(prefix="xubio-importar-"))
        ruta_zip = carpeta / nombre_archivo
        ruta_zip.write_bytes(contenido)
    except OSError as exc:
        # Sin esto el bloqueo quedaba tomado y ninguna carga más andaba hasta reiniciar.
        bloqueo.release()
        raise ErrorImportacion(f"No se pudo preparar el archivo para Xubio: {exc}", 500) from exc

    listo = threading.Event()
    salida: dict = {}
>>>>>>> def3c07f482f4b70b1830d2b8f3e66f92b4294bf
    registro: list[str] = []

    def anotar(m: str) -> None:
        registro.append(m)
        log(m)

<<<<<<< HEAD
    try:
        servicio = ServicioCredenciales(clientes, credenciales)
        carga = CargaHibrida(
            cliente, operacion, archivo, servicio.sesion_xubio(cliente, anotar), lambda: servicio.bot_xubio(anotar), recortar,
            explicar=mensaje_de_xubio, repetir=repetir, log=anotar,
        )
        salida = carga.correr(comprobantes)
    except BotError as exc:
        logger.warning("Subir a Xubio: %s", exc)
        # Falla antes de crear nada: mientras se cargan, los errores van por comprobante.
        raise ErrorImportacion(f"No se cargó nada en Xubio: {mensaje_de_xubio(exc)}", 502) from exc
    finally:
        with _candado:
            _en_curso.discard(cliente)
    return {"cliente": cliente, "operacion": operacion, "archivo": archivo, **salida, "log": registro[-8:]}
=======
    importar = importa_solo()

    def trabajar() -> None:
        try:
            # En la PC la ventana de Chrome siempre se ve: la persona mira cómo el bot
            # sube a Xubio. En el servidor de la página no hay pantalla: va oculto.
            with SesionXubio(cred.usuario, cred.clave, log=anotar, visible=True if os.name == "nt" else None) as sesion:
                sesion.cambiar_empresa(cliente)
                if importar:
                    salida.update(getattr(sesion, accion)(operacion, str(ruta_zip)))
                else:
                    # Freno: el archivo queda cargado y «Importar» lo aprieta la persona.
                    preparar_accion = {"importar_arca": "preparar_importacion_arca", "importar_excel": "preparar_importacion_excel"}[accion]
                    salida.update(getattr(sesion, preparar_accion)(operacion, str(ruta_zip)))
                    salida.update(importado=None, frenado=True, mensaje=(
                        "Archivo cargado en Xubio. Revisalo en la ventana de Chrome y apretá «Importar»."
                        if salida.get("boton_importar_habilitado")
                        else "Xubio no habilitó «Importar» con este archivo: revisalo en la ventana de Chrome."
                    ))
                    anotar(f"      [INFO]: {salida['mensaje']}")
                listo.set()
                if salida.get("importado") is True:
                    # Que se alcance a ver lo que contestó Xubio antes de cerrar.
                    try:
                        sesion._page.wait_for_timeout(VER_RESULTADO_S * 1000)
                    except Exception:
                        pass
                else:
                    # Freno, error o respuesta dudosa: la ventana queda para que la persona mire.
                    try:
                        sesion._page.wait_for_event("close", timeout=VENTANA_ABIERTA_S * 1000)
                    except Exception:
                        pass
        except Exception as exc:
            salida["error"] = str(exc) or exc.__class__.__name__
        finally:
            listo.set()
            try:
                ruta_zip.unlink(missing_ok=True)
                carpeta.rmdir()
            except OSError:
                pass
            bloqueo.release()

    try:
        threading.Thread(target=trabajar, name="xubio-importar", daemon=True).start()
    except RuntimeError:
        bloqueo.release()
        raise
    if not listo.wait(ESPERA_RESULTADO_S):
        raise ErrorImportacion("Xubio tardó demasiado en importar: revisá en Xubio si se importó antes de volver a subirlo.", 504)
    if "error" in salida:
        raise ErrorImportacion(f"No se pudo cargar en Xubio: {salida['error']}", 502)
    return {
        "cliente": cliente,
        "operacion": operacion,
        "archivo": ruta_zip.name,
        "archivo_cargado": bool(salida.get("archivo_cargado")),
        "boton_importar_habilitado": bool(salida.get("boton_importar_habilitado")),
        # True: Xubio dijo que importó · False: no importó · None: no se sabe (mirar en Xubio).
        "importado": salida.get("importado"),
        # True: el bot cargó el archivo y frenó antes de «Importar».
        "frenado": bool(salida.get("frenado")),
        "mensaje": salida.get("mensaje") or "",
        "log": registro[-8:],
    }
>>>>>>> def3c07f482f4b70b1830d2b8f3e66f92b4294bf
