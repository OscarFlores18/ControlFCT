"""Liquidación, adentro de Control de Facturas."""

import io

import openpyxl
import pytest
from fastapi.testclient import TestClient

from backend import liquidacion
from backend.app.core import config
from backend.app.main import create_app
from backend.liquidacion import almacen, deducciones_sifere, descargas, provision_xubio

from . import test_jurisdicciones as j, test_proyeccion as p

RAIZ = "/api/liquidacion"


@pytest.fixture
def web(monkeypatch):
    """La app entera, como la abre la página."""
    monkeypatch.setattr(config, "SOLO_LOCAL", True)
    return TestClient(create_app(), base_url="http://127.0.0.1")


def test_las_dos_partes_atienden_sin_pisarse(monkeypatch):
    monkeypatch.setattr(config, "SOLO_LOCAL", True)
    web = TestClient(create_app(), base_url="http://127.0.0.1")
    assert web.get("/api/sesion/modo").status_code == 200
    assert web.get("/api/liquidacion/liquidaciones").json() == []
    assert web.get("/api/liquidacion/liquidaciones/0123456789_2026-11").status_code == 404
    # La protección de Control de Facturas también cubre a Liquidación.
    assert web.get("/api/liquidacion/clientes", headers={"host": "otro.com"}).status_code == 400
    assert web.post("/api/liquidacion/liquidaciones", json={}, headers={"origin": "https://otro.com"}).status_code == 403


def test_en_la_web_no_esta(monkeypatch):
    """Guarda las claves en Windows: en un servidor no se ofrece."""
    monkeypatch.setattr(config, "SOLO_LOCAL", False)
    web = TestClient(create_app(), base_url="http://127.0.0.1")
    r = web.get("/api/liquidacion/liquidaciones")
    assert r.status_code == 404


def test_trae_una_vez_lo_de_la_app_anterior(tmp_path):
    viejo, nuevo = tmp_path / "viejo", tmp_path / "datos" / "liquidacion"
    nuevo.parent.mkdir()
    assert not liquidacion.traer_lo_anterior(viejo, nuevo) and not nuevo.exists()
    (viejo / "liquidaciones").mkdir(parents=True)
    (viejo / "clientes.json").write_text("[]", encoding="utf-8")
    (viejo / "liquidaciones" / "a.json").write_text("{}", encoding="utf-8")
    assert liquidacion.traer_lo_anterior(viejo, nuevo)
    assert (nuevo / "liquidaciones" / "a.json").is_file() and (viejo / "clientes.json").is_file()
    # Ya hay datos acá: no los pisa.
    (nuevo / "clientes.json").write_text("[1]", encoding="utf-8")
    assert not liquidacion.traer_lo_anterior(viejo, nuevo)
    assert (nuevo / "clientes.json").read_text(encoding="utf-8") == "[1]"


def _bien(r):
    assert r.status_code == 200, r.text
    return r


def test_una_liquidacion_de_punta_a_punta(web):
    c = _bien(web.post(f"{RAIZ}/clientes", json={"nombre": "PRUEBA SRL", "cuit": j.CUIT, "jurisdicciones": j.JURISDICCIONES[:2]})).json()
    liq = _bien(web.post(f"{RAIZ}/liquidaciones", json={"cliente_id": c["id"], "periodo": "2026-10"})).json()
    url = f"{RAIZ}/liquidaciones/{liq['id']}"
    libro = j.libro_iva("Proveedor", [j.fila_libro("06/10/2026", "A-00002-00000009", 40000.0, 8400.0)])
    r = _bien(web.post(f"{url}/archivos", files=[("archivos", ("ventas.xlsx", j.ventas())), ("archivos", ("compras.xlsx", libro))])).json()
    for clase in r["resultado"]["faltan"]:
        r = _bien(web.put(f"{url}/archivos/{clase}/vacio")).json()
    assert r["resultado"]["faltan"] == [] and r["resultado"]["base"] == 100000
    # 21.000 de ventas menos 8.400 de compras.
    assert float(r["resultado"]["iva"]["a_pagar"]) == 12600
    assert _bien(web.get(f"{url}/liq")).json() and _bien(web.get(f"{url}/borrador")).json()
    hojas = openpyxl.load_workbook(io.BytesIO(_bien(web.get(f"{url}/excel")).content)).sheetnames
    assert any("Liq" in h for h in hojas)
    assert [x["id"] for x in web.get(f"{RAIZ}/liquidaciones").json()] == [liq["id"]]
    # Con liquidaciones, el cliente no se puede borrar.
    assert web.delete(f"{RAIZ}/clientes/{c['id']}").status_code == 400


def test_proyeccion_provision_y_deducciones(web):
    liq = p.crear()
    x = _bien(web.post(f"{RAIZ}/proyecciones", json={"cliente_id": liq["cliente_id"], "periodo": "2026-11"})).json()
    url = f"{RAIZ}/proyecciones/{x['id']}"
    r = _bien(web.put(url, json={"hasta": "2026-11-10"})).json()
    assert p.renglon(r, "IVA Saldo del impuesto a favor de la ARCA") == 196149.25
    hoja = openpyxl.load_workbook(io.BytesIO(_bien(web.get(f"{url}/excel")).content)).active
    assert any(f[0].value == "Tiene que pagar de IVA" and f[2].value == 196149.25 for f in hoja.iter_rows())
    assert [y["id"] for y in _bien(web.get(f"{RAIZ}/proyecciones")).json()] == [x["id"]]
    _bien(web.get(f"{RAIZ}/provision", params={"periodo": "2026-11"}))
    _bien(web.get(f"{RAIZ}/deducciones", params={"periodo": "2026-11"}))


def test_las_dos_listas_de_clientes_no_se_mezclan(monkeypatch, tmp_path):
    from backend.app.core import acceso_clientes

    monkeypatch.setattr(acceso_clientes, "_clave_env", lambda: "")
    for nombre, valor in (("DATA_DIR", tmp_path / "d"), ("OUTPUT_DIR", tmp_path / "s"), ("LOG_DIR", tmp_path / "l"),
                          ("CONFIG_PATH", tmp_path / "d" / "config.json"), ("XUBIO_CRED_PATH", tmp_path / "d" / "x.json"), ("SOLO_LOCAL", True)):
        monkeypatch.setattr(config, nombre, valor)
    monkeypatch.setattr(almacen, "DATOS", tmp_path / "d" / "liquidacion")
    with TestClient(create_app(), base_url="http://127.0.0.1") as web:
        antes = _bien(web.get("/api/clientes")).json()
        _bien(web.post(f"{RAIZ}/clientes", json={"nombre": "PRUEBA SRL", "cuit": j.CUIT, "jurisdicciones": j.JURISDICCIONES[:1]}))
        assert web.get("/api/clientes").json() == antes
        assert len(web.get(f"{RAIZ}/clientes").json()["clientes"]) == 1
    assert (tmp_path / "d" / "liquidacion" / "clientes.json").is_file()


def test_no_se_actualiza_con_un_bot_trabajando_y_al_cerrar_se_frenan(monkeypatch):
    frenados = []
    for bot in (descargas, provision_xubio, deducciones_sifere):
        assert not liquidacion.ocupada()
        with monkeypatch.context() as m:
            m.setitem(bot._estado, "activa", True)
            assert liquidacion.ocupada()
        monkeypatch.setattr(bot, "cancelar", lambda b=bot: frenados.append(b))
    liquidacion.detener()
    assert len(frenados) == 3
