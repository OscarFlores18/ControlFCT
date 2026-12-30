"""Grupos de clientes de «Controles»."""

import pytest


@pytest.fixture
def tres(entorno):
    client, _ = entorno
    for n in ("Uno", "Dos", "Tres"):
        assert client.post("/api/clientes", json={"nombre": n}).status_code == 201
    return client


def _por_nombre(client):
    return {g["nombre"]: g["clientes"] for g in client.get("/api/grupos").json()}


def test_crear_y_mover_de_grupo(tres):
    r = tres.put("/api/grupos", json={"nombre": " Los  lunes ", "clientes": ["Uno", "Dos", "No existe"], "color": "#1D4ED8"})
    assert r.json() == [{"nombre": "Los lunes", "color": "#1d4ed8", "clientes": ["Uno", "Dos"]}]
    # Un cliente está en un solo grupo: al sumarlo a otro sale del que tenía.
    tres.put("/api/grupos", json={"nombre": "Martes", "clientes": ["Dos", "Tres"]})
    assert _por_nombre(tres) == {"Los lunes": ["Uno"], "Martes": ["Dos", "Tres"]}


def test_cambiar_el_nombre_conserva_el_color(tres):
    tres.put("/api/grupos", json={"nombre": "A", "clientes": ["Uno"], "color": "#c2410c"})
    r = tres.put("/api/grupos", json={"nombre": "B", "anterior": "A", "clientes": ["Uno", "Dos"]})
    assert r.json() == [{"nombre": "B", "color": "#c2410c", "clientes": ["Uno", "Dos"]}]


def test_nombre_repetido_o_vacio(tres):
    tres.put("/api/grupos", json={"nombre": "A", "clientes": ["Uno"]})
    tres.put("/api/grupos", json={"nombre": "B", "clientes": ["Dos"]})
    assert tres.put("/api/grupos", json={"nombre": "a", "anterior": "B", "clientes": ["Dos"]}).status_code == 422
    assert tres.put("/api/grupos", json={"nombre": "  ", "clientes": ["Dos"]}).status_code == 422
    assert _por_nombre(tres) == {"A": ["Uno"], "B": ["Dos"]}


def test_sin_clientes_se_borra(tres):
    tres.put("/api/grupos", json={"nombre": "A", "clientes": ["Uno"]})
    assert tres.put("/api/grupos", json={"nombre": "A", "clientes": []}).json() == []
    assert len(tres.get("/api/clientes").json()) == 3


def test_sigue_al_cliente_que_cambia_de_nombre_y_suelta_al_borrado(tres):
    tres.put("/api/grupos", json={"nombre": "A", "clientes": ["Uno", "Dos"]})
    assert tres.put("/api/clientes/Uno", json={"nombre": "Uno SA"}).status_code == 200
    assert tres.delete("/api/clientes/Dos").status_code == 204
    assert _por_nombre(tres) == {"A": ["Uno SA"]}
    tres.post("/api/clientes", json={"nombre": "Dos"})
    assert _por_nombre(tres) == {"A": ["Uno SA"]}


def test_archivo_roto_no_rompe_la_pantalla(tres):
    from backend.app.core import config

    (config.DATA_DIR / "grupos_clientes.json").write_text('{"grupos": [1, {"nombre": "X"}]}', encoding="utf-8")
    assert tres.get("/api/grupos").json() == []
