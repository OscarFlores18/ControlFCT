"""Hoja «Resumen» del AUX: todo el período en una planilla, con el formato que usa
el estudio para liquidar.

1. Los comprobantes de ARCA que están en el Libro IVA, con sus columnas
   originales. Todos los importes (cada alícuota y los totales) van en pesos
   (USD × tipo de cambio) y con signo: las notas de crédito restan.
2. «Partidas de ARCA no encontradas en el Libro IVA <operación>».
3. «Partidas del Libro IVA <operación> no encontradas en ARCA», sin los
   extractos bancarios (no van en el resumen).
4. TOTAL (SUMA) de cada columna de importes.

Mismos títulos y colores que las otras hojas del AUX: las secciones en naranja,
los totales en pesos en amarillo (como «IVA/Total Ajustado»).
"""

from __future__ import annotations

import math
import re

import pandas as pd
from openpyxl.styles import Font, PatternFill
from openpyxl.utils import get_column_letter

from . import libro_iva_flexible

HOJA = "Resumen"
FORMATO_IMPORTE = '_-* #,##0.00_-;\\-* #,##0.00_-;_-* "-"??_-;_-@_-'
NARANJA = PatternFill(start_color="FCE4D6", end_color="FCE4D6", fill_type="solid")
AMARILLO = PatternFill(start_color="FFFF00", end_color="FFFF00", fill_type="solid")
ROJO_NC = Font(color="C00000")


def titulo_arca_no_en_libro(operacion: str) -> str:
    return f"Partidas de ARCA no encontradas en el Libro IVA {operacion}"


def titulo_libro_no_en_arca(operacion: str) -> str:
    return f"Partidas del Libro IVA {operacion} no encontradas en ARCA"


# Las seis columnas de totales de ARCA, en orden.
TOTALES = (
    "neto gravado total",
    "neto no gravado",
    "op. exentas",
    "otros tributos",
    "total iva",
    "imp. total",
)
_TRIBUTOS_LIBRO = (
    "retención iva", "retencion iva", "percepción iva", "percepcion iva",
    "percepción iibb", "percepcion iibb", "impuestos internos",
)


# Libro propio (MATERIALES): un solo neto («ImpNeto») y otros nombres de percepciones.
_NETO_PROPIO = libro_iva_flexible.COLUMNAS["neto"].lower()
_IMPORTES_PROPIO = {libro_iva_flexible.COLUMNAS[c].lower() for c in libro_iva_flexible.IMPORTES}


def _vacio(valor) -> bool:
    if valor is None:
        return True
    if isinstance(valor, float) and math.isnan(valor):
        return True
    try:
        return bool(pd.isna(valor))
    except (TypeError, ValueError):
        return False


def _num(valor) -> float:
    if _vacio(valor) or str(valor).strip() in ("", "-"):
        return 0.0
    if isinstance(valor, (int, float)):
        return float(valor)
    texto = re.sub(r"[^\d,.\-]", "", str(valor))
    if "," in texto and "." in texto:
        texto = texto.replace(".", "").replace(",", ".")
    elif "," in texto:
        texto = texto.replace(",", ".")
    try:
        return float(texto)
    except ValueError:
        return 0.0


def _celda(valor):
    """Para escribir en Excel: sin NaN, y 30715188321.0 como entero."""
    if _vacio(valor):
        return None
    if hasattr(valor, "item"):  # tipos de numpy
        valor = valor.item()
    if isinstance(valor, float) and valor.is_integer() and abs(valor) < 1e15:
        return int(valor)
    return valor


def _es_nota_credito(tipo) -> bool:
    t = str(tipo or "").lower()
    return bool(re.search(r"\bnc\b", t) or (("crédito" in t or "credito" in t) and "factura" not in t))


def _col(columnas: list[str], *claves: str) -> int | None:
    """Índice (0) de la primera columna cuyo título contiene alguna clave."""
    for i, c in enumerate(columnas):
        t = str(c).lower().strip()
        if any(k in t for k in claves):
            return i
    return None


def _col_exacta(columnas: list[str], nombre: str) -> int | None:
    return next((i for i, c in enumerate(columnas) if str(c).lower().strip() == nombre), None)


def _cols_totales(columnas: list[str]) -> list[int | None]:
    return [_col_exacta(columnas, k) for k in TOTALES]


def _alicuota(titulo) -> tuple[str, float] | None:
    """«Neto Grav. IVA 10,5%» -> («neto», 10.5); «IVA 21%» -> («iva», 21.0)."""
    t = str(titulo).lower().strip()
    m = re.search(r"(\d+(?:[.,]\d+)?)\s*%$", t)
    if not m:
        return None
    pct = float(m.group(1).replace(",", "."))
    if "neto" in t and "grav" in t:
        return "neto", pct
    return ("iva", pct) if re.match(r"(imp\.?\s*)?iva\s*\d", t) else None


def _cols_alicuotas(columnas: list[str]) -> dict[tuple[str, float], int]:
    return {a: i for i, c in enumerate(columnas) if (a := _alicuota(c))}


def _alicuotas_del_libro(r, claves: dict, neto_unico: float | None) -> dict[tuple[str, float], float]:
    """El neto y el IVA de cada alícuota de una fila del Libro IVA. Con un solo neto
    para todas, el de cada una sale de su IVA y la principal (21% si hay) se queda con
    el resto, así entre todas dan el neto."""
    valores = {a: v for k in claves.values() if (a := _alicuota(k)) and (v := _num(r[k]))}
    if neto_unico is None:
        return valores
    pcts = [p for (que, p) in valores if que == "iva" and p]
    if pcts:
        principal = 21.0 if 21.0 in pcts else max(pcts, key=lambda p: abs(valores["iva", p]))
        otros = {p: valores["iva", p] / (p / 100) for p in pcts if p != principal}
        valores.update({("neto", p): v for p, v in otros.items()})
        valores["neto", principal] = neto_unico - sum(otros.values())
    return valores


def _filas_arca(df_arca: pd.DataFrame, columnas: list[str]) -> list[list]:
    i_tipo = _col_exacta(columnas, "tipo")
    i_tc = _col(columnas, "tipo cambio")
    i_tot = [i for i in _cols_totales(columnas) if i is not None]
    i_montos = [*_cols_alicuotas(columnas).values(), *i_tot]
    filas = []
    for _, r in df_arca.iterrows():
        fila = [_celda(r.get(c)) for c in columnas]
        signo = -1 if i_tipo is not None and _es_nota_credito(fila[i_tipo]) else 1
        tc = _num(fila[i_tc]) if i_tc is not None else 1.0
        tc = tc if tc > 1 else 1.0
        # ARCA informa las notas de crédito en positivo: se dan vuelta enteras. En una
        # factura cada importe va con su signo (el no gravado puede restar).
        total = _num(fila[i_tot[-1]]) if i_tot else 0.0
        if total < 0:
            signo = 1
        for i in i_montos:
            if fila[i] is not None:
                fila[i] = _celda(round(_num(fila[i]) * tc * signo, 2))
        filas.append(fila)
    return filas


def _filas_libro(df_libro: pd.DataFrame, columnas: list[str]) -> list[list]:
    """Lo del Libro IVA que no está en ARCA, en las columnas de ARCA, sin los
    extractos bancarios."""
    i_fecha = _col(columnas, "fecha")
    i_tipo = _col_exacta(columnas, "tipo")
    i_num = _col(columnas, "número desde", "numero desde")
    i_doc = _col(columnas, "nro. doc")
    i_den = _col(columnas, "denominaci")
    i_tot = _cols_totales(columnas)
    i_alic = _cols_alicuotas(columnas)

    filas = []
    for _, r in df_libro.iterrows():
        claves = {str(k).lower().strip(): k for k in r.index}

        def suma(filtro) -> float:
            return sum(_num(r[k]) for kl, k in claves.items() if filtro(kl))

        tipo = str(r.get("Tipo", "") or "")
        if "extracto" in tipo.lower():
            continue
        # La nota de crédito puede venir ya en negativo: no se invierte dos veces.
        signo = -1 if _es_nota_credito(tipo) and _num(r.get("Total")) > 0 else 1

        def es_exento(k: str) -> bool:
            return "exent" in k or "no gravado" in k

        def es_iva(k: str) -> bool:
            return k.startswith("iva") and "%" in k

        propio = _NETO_PROPIO in claves
        neto_unico = _num(r[claves[_NETO_PROPIO]]) if propio else None
        valores = (
            neto_unico if propio else suma(lambda k: k.startswith("neto gravado")),
            suma(es_exento),
            0.0,
            # Del libro propio, todo lo demás que suma el total (percepciones, IVA no deducible…).
            suma(lambda k: k in _IMPORTES_PROPIO and k != _NETO_PROPIO and k != "total" and not es_exento(k) and not es_iva(k))
            if propio else suma(lambda k: k in _TRIBUTOS_LIBRO),
            suma(es_iva),
            _num(r.get("Total")),
        )
        fila: list = [None] * len(columnas)
        if i_fecha is not None:
            fila[i_fecha] = _celda(r.get("Fecha"))
        if i_tipo is not None:
            fila[i_tipo] = tipo or None
        if i_num is not None:
            comp = _celda(r.get("Comprobante"))
            fila[i_num] = str(comp).replace("-", "") if comp is not None else None
        if i_doc is not None:
            fila[i_doc] = _celda(r.get("CUIT"))
        if i_den is not None:
            fila[i_den] = _celda(r.get("Proveedor", r.get("Cliente")))
        for i, v in zip(i_tot, valores):
            if i is not None and v:
                fila[i] = round(v * signo, 2)
        for (que, pct), v in _alicuotas_del_libro(r, claves, neto_unico).items():
            # ARCA no separa el 5,25%: va con el 5%, como en «Mis Comprobantes».
            i = i_alic.get((que, pct), i_alic.get((que, 5.0)) if pct == 5.25 else None)
            if i is not None:
                fila[i] = round((fila[i] or 0) + v * signo, 2)
        filas.append(fila)
    return filas


def agregar_hoja_resumen(
    wb,
    operacion: str,
    df_arca: pd.DataFrame,
    df_arca_no_en_libro: pd.DataFrame,
    df_libro_no_en_arca: pd.DataFrame,
):
    """Agrega (o reemplaza) la hoja «Resumen» al final del AUX.

    `df_arca`: los comprobantes de ARCA tal cual (fecha dd/mm/aaaa).
    `df_arca_no_en_libro`: los de ARCA sin par en el Libro IVA (mismo índice que
    `df_arca`).
    `df_libro_no_en_arca`: las filas del Libro IVA sin par en ARCA (los extractos
    bancarios se dejan afuera).
    """
    columnas = [c for c in df_arca.columns if c not in ("Clave_Conciliacion", "Clave_Py", "Clave_Unica")]
    no_en_libro = df_arca.index.isin(df_arca_no_en_libro.index)
    encontradas = _filas_arca(df_arca[~no_en_libro], columnas)
    faltan_en_libro = _filas_arca(df_arca[no_en_libro], columnas)
    no_en_arca = _filas_libro(df_libro_no_en_arca, columnas)
    i_tot = [i + 1 for i in _cols_totales(columnas) if i is not None]
    i_montos = [i + 1 for i in _cols_alicuotas(columnas).values()] + i_tot

    if HOJA in wb.sheetnames:
        del wb[HOJA]
    ws = wb.create_sheet(HOJA)
    negrita = Font(bold=True)

    def encabezado(relleno) -> None:
        ws.append(columnas)
        for c, celda in enumerate(ws[ws.max_row], start=1):
            celda.font = negrita
            celda.fill = AMARILLO if c in i_tot else relleno

    i_tipo = _col_exacta(columnas, "tipo")

    def renglones(filas: list[list], relleno) -> None:
        for fila in filas:
            ws.append(fila)
            if relleno is not None:
                for celda in ws[ws.max_row]:
                    celda.fill = relleno
            # Notas de crédito: letra roja, como en «Mis Comprobantes» (ya restan).
            if i_tipo is not None and _es_nota_credito(fila[i_tipo]):
                for celda in ws[ws.max_row]:
                    celda.font = ROJO_NC
            for c in i_tot:
                ws.cell(ws.max_row, c).fill = AMARILLO

    ws.append(columnas)
    for c, celda in enumerate(ws[1], start=1):
        celda.font = negrita
        if c in i_tot:
            celda.fill = AMARILLO
    renglones(encontradas, None)
    for titulo, bloque in (
        (titulo_arca_no_en_libro(operacion), faltan_en_libro),
        (titulo_libro_no_en_arca(operacion), no_en_arca),
    ):
        if not bloque:
            continue
        ws.append([])
        ws.append([titulo])
        ws.cell(ws.max_row, 1).font = negrita
        encabezado(NARANJA)
        renglones(bloque, NARANJA)

    ultima = ws.max_row
    ws.append([])
    ws.append(["TOTAL"])
    fila_total = ws.max_row
    ws.cell(fila_total, 1).font = negrita
    for col in i_montos:
        letra = get_column_letter(col)
        # SUMA salta los títulos repetidos de cada sección (son texto).
        celda = ws.cell(fila_total, col, f"=SUM({letra}2:{letra}{ultima})")
        celda.font = negrita
        celda.fill = AMARILLO
        for r in range(1, fila_total + 1):
            ws.cell(r, col).number_format = FORMATO_IMPORTE

    for i, c in enumerate(columnas, start=1):
        t = str(c).lower()
        ancho = 40 if "denominaci" in t else 16 if i in i_montos else max(12, min(len(str(c)) + 2, 22))
        ws.column_dimensions[get_column_letter(i)].width = ancho
    ws.freeze_panes = "A2"
    ws.sheet_view.zoomScale = 80
    return ws
