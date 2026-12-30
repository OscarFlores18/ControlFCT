"""«Subir a Xubio» con el CSV que bajó ARCA, sin reescribirlo.

Xubio no acepta un CSV rearmado por la app: se sube el que exportó ARCA («Mis
comprobantes - Recibidos/Emitidos - … .csv», bajado en el mismo control). Como ese
CSV trae todo el período, se dejan solo las líneas de las partidas que no están en
el Libro IVA (la hoja «Faltantes en Libro IVA» del AUX), copiadas byte por byte: el
encabezado, la codificación, los separadores y los finales de línea quedan como
los mandó ARCA.

Una línea se reconoce por CUIT de la contraparte + código de tipo + punto de venta
+ número, igual en el CSV de ARCA y en la hoja del AUX.
"""

from __future__ import annotations

import csv
import io
import re
import zipfile
from datetime import datetime

import openpyxl
import pandas as pd

from ..extraccion.modelo import TIPOS
from .csv_arca import _IMPORTES, _codigo_tipo, _columna, _entero, _norm, clave_fila

Clave = tuple[str, str, int, int]


def _texto(contenido: bytes) -> str:
    for codificacion in ("utf-8-sig", "cp1252", "latin-1"):
        try:
            return contenido.decode(codificacion)
        except UnicodeDecodeError:
            continue
    return contenido.decode("latin-1", errors="replace")


def _celdas(linea: str) -> list[str]:
    separador = ";" if linea.count(";") >= linea.count(",") else ","
    return next(csv.reader([linea], delimiter=separador), [])


def _digitos(v) -> str:
    return re.sub(r"\D", "", str(v or ""))


def _numero(v) -> int | None:
    """«00014», 14, 14.0 → 14 (el Excel puede traer el número como float)."""
    d = _entero(v)
    return int(d) if d.lstrip("-").isdigit() else None


def clave(cuit, tipo, punto_venta, numero) -> Clave | None:
    pv, nro, tp = _numero(punto_venta), _numero(numero), _codigo_tipo(tipo)
    if pv is None or nro is None or not tp.isdigit():
        return None
    return (_digitos(_entero(cuit) or cuit).lstrip("0"), str(int(tp)), pv, nro)


def _indices(encabezado: list[str], operacion: str) -> dict[str, int] | None:
    parte = "emisor" if operacion == "Compras" else "receptor"
    pos = {_norm(c): i for i, c in enumerate(encabezado)}
    buscados = {
        "tipo": ("tipo de comprobante", "tipo"),
        "pv": ("punto de venta",),
        "nro": ("numero desde", "numero de comprobante", "numero"),
        "cuit": (f"nro. doc. {parte}", f"nro doc {parte}", f"cuit {parte}"),
    }
    indices = {}
    for k, nombres in buscados.items():
        i = next((pos[n] for n in nombres if n in pos), None)
        if i is None:
            return None
        indices[k] = i
    return indices


def claves_de_faltantes(tabla: pd.DataFrame, operacion: str, excluir: set[str] | None = None) -> dict[Clave, str]:
    """Las partidas de la hoja del AUX que van (sin las destildadas): clave → «CUIT|comprobante»."""
    parte = "Emisor" if operacion == "Compras" else "Receptor"
    salida: dict[Clave, str] = {}
    for _, fila in tabla.iterrows():
        visible = clave_fila(fila, operacion)
        if excluir and visible in excluir:
            continue
        k = clave(
            _entero(_columna(fila, f"Nro. Doc. {parte}")),
            _columna(fila, "Tipo", "Tipo de Comprobante"),
            _columna(fila, "Punto de Venta"),
            _columna(fila, "Número Desde"),
        )
        if k:
            salida[k] = visible
    return salida


class CsvArcaIlegible(ValueError):
    """El archivo no tiene el encabezado del CSV de Mis Comprobantes."""


def contenido_csv(contenido: bytes) -> bytes:
    """ARCA exporta el CSV dentro de un .zip: devuelve el CSV de adentro tal cual.
    Si ya es un CSV suelto, lo devuelve sin cambios."""
    if not contenido.startswith(b"PK"):
        return contenido
    try:
        with zipfile.ZipFile(io.BytesIO(contenido)) as z:
            nombres = [n for n in z.namelist() if n.lower().endswith(".csv")] or z.namelist()
            if not nombres:
                raise CsvArcaIlegible("El .zip que bajó ARCA está vacío.")
            return z.read(nombres[0])
    except zipfile.BadZipFile as e:
        raise CsvArcaIlegible("El archivo que bajó ARCA no es un CSV ni un .zip válido.") from e


def filtrar_csv_arca(contenido: bytes, operacion: str, buscadas: dict[Clave, str]) -> tuple[bytes, list[str]]:
    """El CSV de ARCA con el encabezado y solo las líneas de `buscadas`, sin tocar
    nada de cada línea. Devuelve (csv, las «CUIT|comprobante» que no se encontraron)."""
    lineas = contenido_csv(contenido).splitlines(keepends=True)
    encabezado_i = None
    indices = None
    for i, crudo in enumerate(lineas[:10]):
        indices = _indices(_celdas(_texto(crudo).strip("\r\n")), operacion)
        if indices:
            encabezado_i = i
            break
    if encabezado_i is None or indices is None:
        raise CsvArcaIlegible("El CSV de ARCA no tiene el encabezado de Mis Comprobantes.")

    salida = lineas[: encabezado_i + 1]
    encontradas: set[Clave] = set()
    for crudo in lineas[encabezado_i + 1 :]:
        celdas = _celdas(_texto(crudo).strip("\r\n"))
        if len(celdas) <= max(indices.values()):
            continue  # vacía o el encabezado repetido de otra parte de la descarga
        k = clave(celdas[indices["cuit"]], celdas[indices["tipo"]], celdas[indices["pv"]], celdas[indices["nro"]])
        if k in buscadas and k not in encontradas:
            encontradas.add(k)
            salida.append(crudo)
    # La última línea copiada puede no tener salto (era la última del archivo).
    if len(salida) > encabezado_i + 1 and not salida[-1].endswith((b"\n", b"\r")):
        fin = re.search(rb"\r?\n", salida[0])
        salida[-1] += fin.group(0) if fin else b"\n"
    faltan = [v for k, v in buscadas.items() if k not in encontradas]
    return b"".join(salida), faltan


def zip_como_arca(zip_original: bytes, csv_nuevo: bytes) -> bytes | None:
    """El .zip de ARCA con otro contenido en su CSV: mismo nombre de adentro, misma
    fecha y misma compresión. Antes se rearmaba con otro nombre («Partidas de ARCA…»)
    y Xubio no lo tomaba; así lo único que cambia son las líneas que no van.
    None si lo que bajó ARCA no es un .zip (se sube entero)."""
    if not zip_original.startswith(b"PK"):
        return None
    try:
        with zipfile.ZipFile(io.BytesIO(zip_original)) as z:
            infos = [i for i in z.infolist() if i.filename.lower().endswith(".csv")]
            if len(infos) != 1:
                return None
            original = infos[0]
    except zipfile.BadZipFile:
        return None
    info = zipfile.ZipInfo(original.filename, date_time=original.date_time)
    info.compress_type = original.compress_type
    info.external_attr = original.external_attr
    info.create_system = original.create_system
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as z:
        z.writestr(info, csv_nuevo)
    return buffer.getvalue()


def unir_partes(partes: list[bytes]) -> bytes:
    """Las partes que bajó ARCA (un período largo se pide en tramos) en un solo
    CSV: el encabezado una vez y las filas de cada parte tal cual."""
    partes = [contenido_csv(p) for p in partes]
    if not partes:
        return b""
    unido = partes[0]
    primera = partes[0].splitlines(keepends=True)
    encabezado = primera[0].strip() if primera else b""
    for parte in partes[1:]:
        lineas = parte.splitlines(keepends=True)
        if lineas and lineas[0].strip() == encabezado:
            lineas = lineas[1:]
        if unido and not unido.endswith((b"\n", b"\r")) and lineas:
            unido += b"\r\n" if b"\r\n" in unido else b"\n"
        unido += b"".join(lineas)
    return unido


# --- El CSV como Excel ------------------------------------------------------------------

# Títulos del CSV que en el Excel de ARCA se llaman distinto (el resto es igual y en el mismo orden).
_TITULOS_EXCEL = {"Fecha de Emisión": "Fecha", "Tipo de Comprobante": "Tipo", **_IMPORTES}
# Como los escribe ARCA en su Excel, donde difiere de `TIPOS` o no está.
_TIPOS_ARCA = {
    **TIPOS,
    51: "Factura A con leyenda Operación Sujeta a Retención",
    63: "Liquidaciónes A",
    64: "Liquidaciónes B",
}
_DOCUMENTOS = {80: "CUIT", 86: "CUIL", 87: "CDI", 94: "Pasaporte", 96: "DNI", 99: "Consumidor Final"}


def _numero_ar(v: str) -> int | float | None:
    """«1234,50» → 1234.5; «100,00» → 100, como lo guarda el Excel de ARCA."""
    if not v.strip():
        return None
    n = float(v.replace(",", "."))
    return int(n) if n.is_integer() else n


def excel_de_csv(contenido: bytes, titulo: str) -> openpyxl.Workbook:
    """El CSV de Mis Comprobantes (o su .zip) con la forma del Excel que baja ARCA.

    Ante algo que no se reconoce falla en vez de adivinar: un tipo de comprobante mal
    leído puede sumar una nota de crédito.
    """
    filas = list(csv.reader(io.StringIO(_texto(contenido_csv(contenido))), delimiter=";"))
    encabezado = [c.strip() for c in filas[0]] if filas else []
    if not {"Fecha de Emisión", "Tipo de Comprobante", "Punto de Venta", "Número Desde", "Imp. Total"} <= set(encabezado):
        raise CsvArcaIlegible("El CSV de ARCA no tiene el encabezado de Mis Comprobantes.")

    def celda(columna: str, v: str):
        if columna == "Fecha de Emisión":
            return datetime.strptime(v, "%Y-%m-%d").strftime("%d/%m/%Y")
        if columna == "Tipo de Comprobante":
            if int(v) not in _TIPOS_ARCA:
                raise CsvArcaIlegible(f"El CSV de ARCA trae un tipo de comprobante desconocido ({v}).")
            return f"{int(v)} - {_TIPOS_ARCA[int(v)]}"
        if columna.startswith("Tipo Doc."):
            return _DOCUMENTOS.get(int(v), v) if v.strip() else None
        if columna.startswith("Denominación") or columna == "Moneda":
            return v or None
        return _numero_ar(v)

    wb = openpyxl.Workbook()
    ws = wb.active
    ws.append([titulo])
    ws.append([_TITULOS_EXCEL.get(c, c) for c in encabezado])
    for fila in filas[1:]:
        if not any(v.strip() for v in fila):
            continue
        if len(fila) != len(encabezado):
            raise CsvArcaIlegible("Una línea del CSV de ARCA no tiene todas las columnas.")
        try:
            ws.append([celda(c, v) for c, v in zip(encabezado, fila)])
        except CsvArcaIlegible:
            raise
        except ValueError as exc:
            raise CsvArcaIlegible("Una línea del CSV de ARCA no se pudo leer.") from exc
    return wb
