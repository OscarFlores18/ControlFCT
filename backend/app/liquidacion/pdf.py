"""La hoja para el cliente, en PDF: la misma de la vista previa. La arma Chrome, el mismo que usan los bots."""

from __future__ import annotations

import base64
from html import escape

from playwright.sync_api import Error, sync_playwright

from .borrador import LOGO, Hoja, pintar

_ESTILO = """
@page { size: A4; margin: 16mm 15mm; }
* { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
body { margin: 0; color: #000; font: 13px Calibri, Carlito, 'Segoe UI', sans-serif; }
img { display: block; height: 58px; margin-bottom: 16px; }
table { width: 100%; border-collapse: collapse; table-layout: fixed; }
tr { height: 21px; break-inside: avoid; }
td { padding: 2px 6px; vertical-align: middle; overflow-wrap: break-word; }
.num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
.ytitulo { height: 34px; padding-left: 10px; border: 1px solid #c9bfbf; background: #f1ebeb; font-size: 19px; font-weight: 700; }
.yrotulo { font-weight: 700; }
.ycab, .ycabd { height: 28px; border: solid #8fd3ee; border-width: 1px 0 1px 1px; background: #dff3fc; font-weight: 700; }
.ycabd { border-width: 1px 1px 1px 0; text-align: right; }
.yfila { height: 29px; border-bottom: 1px solid #a6a6a6; }
.yrespagar, .yresfavor, .yresimportepagar, .yresimportefavor { height: 42px; padding: 2px 12px; border: solid; border-width: 1px 0 1px 1px; font-size: 17px; font-weight: 700; }
.yresimportepagar, .yresimportefavor { border-width: 1px 1px 1px 0; font-size: 21px; }
.yrespagar, .yresimportepagar { border-color: #b42318; background: #fef3f2; color: #b42318; }
.yresfavor, .yresimportefavor { border-color: #1f7a4d; background: #eef8f2; color: #1f7a4d; }
.ynota { color: #556274; font-size: 11.5px; font-style: italic; }
.yfalta { color: #9b2c2c; font-size: 11.5px; font-weight: 700; }
"""


def _texto(celda: dict) -> str:
    v = celda.get("v")
    if not isinstance(v, (int, float)):
        return escape(str(v or ""))
    n = f"{v:,.2f}".translate(str.maketrans(",.", ".,"))
    return f"$ {n}" if celda.get("f") == "grande" else n


def pagina(hoja: Hoja, titulo: str) -> str:
    h = pintar([hoja])[0]
    filas = h["filas"]
    while filas and not any("ref" in c for c in filas[0]):
        filas = filas[1:]  # El lugar que la planilla deja para el logo.
    cuerpo = "".join("<tr>" + "".join(
        f'<td colspan="{c.get("c", 1)}" class="{c.get("e", "")}{" num" if c.get("f") else ""}">{_texto(c)}</td>' for c in fila) + "</tr>" for fila in filas)
    columnas = "".join(f'<col style="width:{100 * a / sum(h["anchos"]):.2f}%">' for a in h["anchos"])
    logo = f'<img alt="" src="data:image/jpeg;base64,{base64.b64encode(LOGO.read_bytes()).decode()}">' if LOGO.exists() else ""
    return (f'<!doctype html><html lang="es"><meta charset="utf-8"><title>{escape(titulo)}</title><style>{_ESTILO}</style>'
            f"{logo}<table><colgroup>{columnas}</colgroup><tbody>{cuerpo}</tbody></table></html>")


def armar(hoja: Hoja, titulo: str) -> bytes:
    try:
        with sync_playwright() as p:
            chrome = p.chromium.launch(channel="chrome", headless=True)
            try:
                hoja_web = chrome.new_page()
                hoja_web.set_content(pagina(hoja, titulo))
                return hoja_web.pdf(prefer_css_page_size=True, print_background=True)
            finally:
                chrome.close()
    except Error as e:
        raise ValueError("No se pudo armar el PDF: hace falta Google Chrome instalado. Probá de nuevo.") from e
