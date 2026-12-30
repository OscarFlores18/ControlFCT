"""Corrige el Libro IVA bajado de Xubio con los datos de ARCA que se eligieron.

El control encuentra pares ARCA / Xubio del mismo comprobante con la letra, el tipo,
el importe o la CUIT distintos. Si el usuario lo pide, se corrigen con el dato
de ARCA que se elijan («Aplicar cambios»): acá se reescriben esas celdas en el Libro
IVA de la carpeta del control. Con ese libro se vuelve a correr el cruce sobre el mismo AUX:
lo corregido deja de ser un error (y de estar en rojo). En Xubio no se toca nada.

También sirve para el Libro IVA de los clientes sin Xubio (MATERIALES), que se guarda
con los títulos de `libro_iva_flexible`: se corrige esa copia, no su sistema.
"""
from __future__ import annotations

import re
from collections import Counter
from pathlib import Path

import openpyxl

from ..core.archivos_excel import guardar_excel
from .cruce_fo import _clase_comprobante, tolerancia_importe
from .libro_iva_flexible import IMPORTES, TITULOS_GUARDADO

CAMPOS = ("letra", "tipo", "importe", "cuit")

# Si el Libro IVA no trae ningún comprobante de esa clase para copiar cómo se escribe.
_TIPO_XUBIO = {"FC": "Factura", "NC": "Nota Crédito", "ND": "Nota Débito"}

_COMPROBANTE = re.compile(r"([A-Za-z])[-\s]*(\d+)[-\s]*(\d+)")


class LibroIlegible(Exception):
    pass


def _digitos(valor) -> str:
    return re.sub(r"\D", "", str(valor or ""))


def _partes(comprobante) -> tuple[str, int, int] | None:
    m = _COMPROBANTE.search(str(comprobante or ""))
    return (m.group(1).upper(), int(m.group(2)), int(m.group(3))) if m else None


def _numero(valor) -> float | None:
    if isinstance(valor, (int, float)):
        return float(valor)
    texto = str(valor or "").replace("$", "").replace(" ", "").strip()
    if not texto:
        return None
    if "," in texto and "." in texto:
        texto = texto.replace(".", "").replace(",", ".")
    elif "," in texto:
        texto = texto.replace(",", ".")
    try:
        return float(texto)
    except ValueError:
        return None


def _cuit_como(valor: str, modelo) -> str:
    d = re.sub(r"\D", "", valor)
    if len(d) == 11 and "-" in str(modelo or ""):
        return f"{d[:2]}-{d[2:10]}-{d[10]}"
    return d


def _cabecera(ws) -> tuple[int, dict[str, int]]:
    """La fila de títulos del Libro IVA (Xubio deja arriba «Fecha desde:», etc.)."""
    for fila in range(1, min(ws.max_row, 20) + 1):
        titulos = {
            str(ws.cell(fila, c).value or "").strip().lower(): c
            for c in range(1, ws.max_column + 1)
        }
        propio = TITULOS_GUARDADO["comprobante"].lower()
        if "fecha" in titulos and ("comprobante" in titulos or propio in titulos):
            col = {
                "tipo": titulos.get("tipo", 2),
                "comprobante": titulos.get("comprobante") or titulos[propio],
                "cuit": titulos.get("cuit", 5),
                "total": titulos.get("total", 22),
            }
            return fila, col
    raise LibroIlegible("No se encontró la fila de títulos del Libro IVA (Fecha, Comprobante…).")


def _signo_de_nota(ws, fila: int, fila_tit: int, es_nc: bool) -> None:
    """En el Libro IVA propio las notas de crédito van en negativo: si cambia el tipo,
    cambia el signo de todos los importes de la fila (si no, la factura restaría).

    Se invierte la fila entera en vez de forzar cada importe a positivo/negativo:
    una factura puede traer un no gravado negativo y tiene que seguir restando."""
    titulos = {TITULOS_GUARDADO[c].lower() for c in IMPORTES}
    celdas = [
        ws.cell(fila, c) for c in range(1, ws.max_column + 1)
        if str(ws.cell(fila_tit, c).value or "").strip().lower() in titulos
        and isinstance(ws.cell(fila, c).value, (int, float))
    ]
    # Hoy es NC si la fila suma en negativo (el total manda; sin total, la suma).
    total_tit = TITULOS_GUARDADO.get("total", "total").lower()
    total = next((c.value for c in celdas if str(ws.cell(fila_tit, c.column).value or "").strip().lower() == total_tit), None)
    hoy_nc = (total if total is not None else sum(c.value for c in celdas)) < 0
    if hoy_nc != es_nc:
        for celda in celdas:
            celda.value = -celda.value or 0


_IVAS = {"iva_21": "iva 21%", "iva_105": "iva 10,5%", "iva_27": "iva 27%", "iva_525": "iva 5%", "iva_25": "iva 2,5%"}
_PERCEPCIONES = ("iva_no_d", "perc_iva", "perc_ib", "percepciones")
NO_CIERRA = (
    "Con el total de ARCA, el neto, el IVA y las percepciones de la fila no suman. "
    "Mirá la factura y corregí esas columnas en el sistema del cliente."
)


def desgloses_de_arca(ruta: Path | str) -> dict[tuple[str, str, int, int], dict]:
    """Los importes en pesos de cada comprobante de «Mis Comprobantes», por (CUIT, clase,
    punto de venta, número). Los repetidos no van: no se sabe cuál es."""
    wb = openpyxl.load_workbook(ruta, read_only=True, data_only=True)
    try:
        filas = list(wb.active.iter_rows(values_only=True))
    finally:
        wb.close()
    inicio = next((i for i, f in enumerate(filas[:20]) if "Punto de Venta" in f and "Imp. Total" in f), None)
    if inicio is None:
        return {}
    titulos = [str(t or "").strip().lower() for t in filas[inicio]]
    doc = "nro. doc. emisor" if "Recibidos" in Path(ruta).name else "nro. doc. receptor"
    salida: dict[tuple, dict] = {}
    repetidos = set()
    for valores in filas[inicio + 1:]:
        f = dict(zip(titulos, valores))
        try:
            clave = (_digitos(f.get(doc)), _clase_comprobante(f.get("tipo")), int(f["punto de venta"]), int(f["número desde"]))
        except (KeyError, TypeError, ValueError):
            continue
        if clave in salida:
            repetidos.add(clave)
        tc = _numero(f.get("tipo cambio")) or 1.0
        tc = tc if tc > 1 else 1.0

        def pesos(titulo, f=f, tc=tc):
            return round(abs(_numero(f.get(titulo)) or 0.0) * tc, 2)

        salida[clave] = {
            "neto": pesos("neto gravado total"),
            "exento": round(pesos("neto no gravado") + pesos("op. exentas"), 2),
            **{campo: pesos(titulo) for campo, titulo in _IVAS.items()},
            "otros": pesos("otros tributos"),
            "tolerancia": tolerancia_importe(tc) if tc > 1 else 0.05,
        }
    return {k: v for k, v in salida.items() if k not in repetidos}


def _importes_que_cierran(actual: dict[str, float], total: float, arca: dict | None) -> dict[str, float] | None:
    """Los importes de la fila (todos en positivo) para que sumen el total de ARCA; None
    si no hay forma segura: no se inventa a qué columna va una diferencia."""
    partes = {c: v for c, v in actual.items() if c != "total"}
    if abs(sum(partes.values()) - total) <= 0.05:
        return {**partes, "total": total}
    usadas = [c for c, v in partes.items() if v]
    if len(usadas) == 1 and usadas[0] in ("neto", "exento"):  # una factura C: todo en una columna
        return {**partes, usadas[0]: total, "total": total}
    if arca is None:
        return None
    nuevo = {**partes, "neto": arca["neto"], "exento": arca["exento"], **{c: arca[c] for c in _IVAS}}
    percepciones = {c: partes.get(c, 0.0) for c in _PERCEPCIONES}
    if abs(sum(percepciones.values()) - arca["otros"]) > arca["tolerancia"]:
        # ARCA no dice qué percepción es: solo se sabe si la fila usa una sola columna.
        con_valor = [c for c, v in percepciones.items() if v]
        if len(con_valor) != 1:
            return None
        nuevo[con_valor[0]] = arca["otros"]
    if any(v and c not in actual for c, v in nuevo.items()):
        return None  # el libro no tiene esa columna
    suma = round(sum(nuevo.values()), 2)
    if abs(suma - total) > arca["tolerancia"]:
        return None
    # En otra moneda los centavos no dan justo: manda la suma, así la fila cierra.
    return {**{c: v for c, v in nuevo.items() if c in actual}, "total": suma}


def corregir_libro(
    origen: Path | str, destino: Path | str, cambios: list[dict], arca: dict[tuple, dict] | None = None,
) -> dict:
    """Escribe en ``destino`` el Libro IVA de ``origen`` con los ``cambios`` aplicados.

    Cada cambio: ``campo`` (letra, tipo, importe o cuit), ``cuit`` (la del Libro IVA),
    ``pv``, ``numero``, ``valor_arca`` y, opcional, ``comprobante`` (como está en el
    Libro IVA, para elegir si hay dos con el mismo número). La fila se busca por
    CUIT + punto de venta + número.

    ``arca`` (`desgloses_de_arca`): en el Libro IVA propio, al corregir el importe se
    corrigen también el neto y el IVA. Si la fila no llega a sumar, no se aplica.

    Devuelve ``{"aplicados": [...], "no_aplicados": [{..., "motivo"}]}``.
    """
    wb = openpyxl.load_workbook(origen)
    ws = wb.active
    fila_tit, col = _cabecera(ws)
    # «Nro comprobante»: el Libro IVA de un cliente sin Xubio (escribe FC, NC, ND).
    propio = str(ws.cell(fila_tit, col["comprobante"]).value).strip() == TITULOS_GUARDADO["comprobante"]

    titulos_col = {str(ws.cell(fila_tit, c).value or "").strip().lower(): c for c in range(1, ws.max_column + 1)}

    filas: list[tuple[int, str, tuple[str, int, int]]] = []
    tipos_por_clase: dict[str, Counter] = {}
    for r in range(fila_tit + 1, ws.max_row + 1):
        partes = _partes(ws.cell(r, col["comprobante"]).value)
        if not partes:
            continue
        filas.append((r, _digitos(ws.cell(r, col["cuit"]).value), partes))
        tipo = str(ws.cell(r, col["tipo"]).value or "").strip()
        if tipo:
            tipos_por_clase.setdefault(_clase_comprobante(tipo), Counter())[tipo] += 1

    aplicados: list[dict] = []
    no_aplicados: list[dict] = []
    for cambio in cambios:
        campo = cambio.get("campo")
        if campo not in CAMPOS:
            no_aplicados.append({**cambio, "motivo": "Campo que no se puede corregir."})
            continue
        cuit = _digitos(cambio.get("cuit"))
        try:
            pv, numero = int(cambio.get("pv")), int(cambio.get("numero"))
        except (TypeError, ValueError):
            no_aplicados.append({**cambio, "motivo": "Punto de venta o número inválido."})
            continue
        candidatas = [r for r, c, (_, p, n) in filas if c == cuit and p == pv and n == numero]
        if len(candidatas) > 1 and cambio.get("comprobante"):
            letra = (_partes(cambio["comprobante"]) or ("",))[0]
            candidatas = [r for r in candidatas if (_partes(ws.cell(r, col["comprobante"]).value) or ("",))[0] == letra]
        if not candidatas:
            no_aplicados.append({**cambio, "motivo": "No está en el Libro IVA (CUIT + punto de venta + número)."})
            continue
        if len(candidatas) > 1:
            no_aplicados.append({**cambio, "motivo": "Hay más de un comprobante con ese número: corregilo a mano."})
            continue
        r = candidatas[0]
        valor = cambio.get("valor_arca")
        if campo == "letra":
            letra = str(valor or "").strip().upper()[:1]
            celda = ws.cell(r, col["comprobante"])
            if not letra.isalpha():
                no_aplicados.append({**cambio, "motivo": "La letra de ARCA no es válida."})
                continue
            antes = celda.value
            celda.value = re.sub(r"^\s*[A-Za-z]", letra, str(antes or ""), count=1)
        elif campo == "tipo":
            clase = _clase_comprobante(valor)
            usados = tipos_por_clase.get(clase)
            celda = ws.cell(r, col["tipo"])
            antes = celda.value
            if propio:
                celda.value = clase
                _signo_de_nota(ws, r, fila_tit, clase == "NC")
            else:
                celda.value = usados.most_common(1)[0][0] if usados else _TIPO_XUBIO[clase]
        elif campo == "importe":
            nuevo = _numero(valor)
            celda = ws.cell(r, col["total"])
            if nuevo is None:
                no_aplicados.append({**cambio, "motivo": "El importe de ARCA no es un número."})
                continue
            antes = celda.value
            previo = _numero(antes)
            if propio:
                col_de = {
                    c: titulos_col[TITULOS_GUARDADO[c].lower()] for c in IMPORTES if TITULOS_GUARDADO[c].lower() in titulos_col
                }
                signo = -1 if previo is not None and previo < 0 else 1
                actual = {c: signo * (_numero(ws.cell(r, k).value) or 0.0) for c, k in col_de.items()}
                clase = _clase_comprobante(ws.cell(r, col["tipo"]).value)
                importes = _importes_que_cierran(actual, abs(nuevo), (arca or {}).get((cuit, clase, pv, numero)))
                if importes is None:
                    no_aplicados.append({**cambio, "motivo": NO_CIERRA})
                    continue
                for c, v in importes.items():
                    if v != actual[c]:
                        ws.cell(r, col_de[c]).value = signo * v
                aplicados.append({**cambio, "fila": r, "antes": antes, "despues": celda.value})
                continue
            # Xubio puede guardar las notas de crédito en negativo: se respeta el signo.
            celda.value = -abs(nuevo) if previo is not None and previo < 0 else abs(nuevo)
        else:  # cuit
            d = re.sub(r"\D", "", str(valor or ""))
            celda = ws.cell(r, col["cuit"])
            if len(d) != 11:
                no_aplicados.append({**cambio, "motivo": "La CUIT de ARCA no es válida."})
                continue
            antes = celda.value
            celda.value = _cuit_como(d, antes)
        aplicados.append({**cambio, "fila": r, "antes": antes, "despues": celda.value})

    guardar_excel(wb, destino)
    return {"aplicados": aplicados, "no_aplicados": no_aplicados}

