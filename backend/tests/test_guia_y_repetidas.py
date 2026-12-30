"""Lo que salió al revisar el 4.º control de MATERIALES: facturas en dólares marcadas por
el redondeo, la misma factura con un centavo de diferencia o con otro tipo, y filas que
dejaban de sumar al aplicar un importe. Datos inventados."""

from __future__ import annotations

from datetime import datetime

import openpyxl
import pytest
from openpyxl import Workbook

from backend.app.auditor.corregir_libro import corregir_libro, desgloses_de_arca

from .test_estado_conciliacion import _cruzar, _libro
from .test_libro_propio import TITULOS_ARCA, TITULOS_LIBRO, _fila_arca

CUIT, CUIT_G = 30111111118, "30-11111111-8"


def _arca(tipo="1 - Factura A", num=10, neto=1000.0, iva=210.0, total=1210.0, fecha="03/11/2026", **otros):
    f = dict(zip(TITULOS_ARCA, _fila_arca(fecha, tipo, 3, num, CUIT, "UNO SA", neto, iva, total)))
    f.update(otros)
    return [f[t] for t in TITULOS_ARCA]


def _en_libro(comp="A0003-00000010", tipo="FC", neto=1000.0, iva=210.0, total=1210.0, dia=3):
    return _libro(datetime(2026, 11, dia), tipo, comp, CUIT_G, "UNO SA", neto, iva, total)


@pytest.mark.parametrize(("total_libro", "distinto"), [(434897.53, False), (434950.00, True)])
def test_el_redondeo_del_dolar_no_es_importe_distinto(tmp_path, total_libro, distinto):
    dolar = {"Tipo Cambio": 1580, "Moneda": "USD", "Otros Tributos": 4.7}
    errores, estados = _cruzar(
        tmp_path, [_arca(neto=223.6, iva=46.96, total=275.26, **dolar)],
        [[*_en_libro(neto=353288, iva=74190.48)[:15], total_libro - 353288 - 74190.48, 0, total_libro]],
    )
    assert ("importe_distinto" in errores) is distinto
    assert estados["A-00003-00000010"] == ("Importe distinto" if distinto else "Ok (redondeo)")


def test_un_centavo_de_diferencia_es_la_misma_factura(tmp_path):
    errores, estados = _cruzar(tmp_path, [_arca()], [_en_libro("A0001-00026511", total=1210.01)])
    assert errores["numero_distinto"]["a_corregir"] == 1
    assert "faltante_en_xubio" not in errores and "faltante_en_arca" not in errores
    assert estados["A-00003-00000010"].startswith("Número distinto: ya está")


def test_nota_de_debito_cargada_como_factura_el_mismo_dia(tmp_path):
    errores, estados = _cruzar(tmp_path, [_arca("2 - Nota de Débito A")], [_en_libro("A1793-13856488")])
    assert "también cambia el tipo" in errores["numero_distinto"]["detalle"]
    assert estados["A-01793-13856488"] == "Número distinto: en ARCA es A-00003-00000010 (Nota de Débito)"


@pytest.mark.parametrize(("arca", "libro"), [
    ([_arca("2 - Nota de Débito A")], [_en_libro("A0001-00000099", dia=4)]),  # otro tipo y otro día
    ([_arca("3 - Nota de Crédito A")], [_en_libro("A0001-00000099")]),  # una nota de crédito resta
    ([_arca(), _arca(num=11, total=1210.02)], [_en_libro("A0001-00000099", total=1210.01)]),  # dos candidatas
])
def test_si_hay_duda_no_las_empareja(tmp_path, arca, libro):
    errores, _ = _cruzar(tmp_path, arca, libro)
    assert "numero_distinto" not in errores


def test_avisa_la_fila_del_libro_que_no_suma(tmp_path):
    # El total coincide con ARCA, pero al libro le falta parte del neto.
    errores, _ = _cruzar(tmp_path, [_arca()], [_en_libro(neto=900)])
    e = errores["libro_no_cierra"]
    fila = {c["columna"]: c["valor"] for c in e["comprobantes"][0]["fila"]}
    assert (e["total"], fila["Suma de las columnas"], fila["Diferencia"]) == (1, 1110, 100)
    assert "Xubio" not in str({k: v for k, v in e.items() if k != "comprobantes"})


def _aplicar(tmp_path, arca, libro, valor):
    wa, wl = Workbook(), Workbook()
    wa.active.append(["Mis Comprobantes Recibidos"])
    wa.active.append(TITULOS_ARCA)
    wa.active.append(arca)
    wl.active.append(TITULOS_LIBRO)
    wl.active.append(libro)
    ruta = tmp_path / "Mis comprobantes - Recibidos - X.xlsx"
    wa.save(ruta)
    wl.save(tmp_path / "libro.xlsx")
    r = corregir_libro(tmp_path / "libro.xlsx", tmp_path / "copia.xlsx", [
        {"campo": "importe", "cuit": str(CUIT), "pv": 3, "numero": 10, "valor_arca": valor},
    ], desgloses_de_arca(ruta))
    fila = [c.value for c in openpyxl.load_workbook(tmp_path / "copia.xlsx").active[2]]
    return r, fila


def test_corregir_el_importe_corrige_neto_e_iva(tmp_path):
    r, fila = _aplicar(tmp_path, _arca(), _en_libro(neto=900, iva=189, total=1089), 1210)
    assert len(r["aplicados"]) == 1
    assert (fila[6], fila[8], fila[-1]) == (1000, 210, 1210)


def test_nota_de_credito_mantiene_el_signo(tmp_path):
    r, fila = _aplicar(
        tmp_path, _arca("3 - Nota de Crédito A"), _en_libro(tipo="NC", neto=-900, iva=-189, total=-1089), 1210,
    )
    assert r["aplicados"] and (fila[6], fila[8], fila[-1]) == (-1000, -210, -1210)


def test_si_no_llega_a_sumar_no_se_aplica(tmp_path):
    # ARCA trae $50 de otros tributos y el libro no dice qué percepción es.
    original = _en_libro(neto=900, iva=189, total=1089)
    r, fila = _aplicar(tmp_path, _arca(total=1260, **{"Otros Tributos": 50}), original, 1260)
    assert r["aplicados"] == [] and "no suman" in r["no_aplicados"][0]["motivo"]
    assert fila[5:] == original[5:]
