"""Los grupos de clientes de «Controles»: para elegir a varios de un solo clic.

Viven en ``DATA_DIR/grupos_clientes.json``, aparte de config.json: no tienen nada
secreto y no hace falta la contraseña de Clientes para armarlos. Cada cliente está
en un solo grupo.
"""

from __future__ import annotations

import re
import threading
from pathlib import Path

from . import config
from .storage import JsonStore

_lock = threading.RLock()
_COLOR = re.compile(r"#[0-9a-f]{6}", re.IGNORECASE)
LARGO_NOMBRE = 30


class GrupoInvalido(ValueError):
    """El mensaje se le muestra a la persona."""


def _store() -> JsonStore:
    return JsonStore(Path(config.DATA_DIR) / "grupos_clientes.json")


def _leer() -> list[dict]:
    """Un archivo tocado a mano no puede romper la pantalla: lo que no sirve se ignora."""
    lista = _store().read().get("grupos")
    return [
        {
            "nombre": g["nombre"],
            "color": str(g.get("color") or ""),
            "clientes": [str(c) for c in g["clientes"]],
        }
        for g in (lista if isinstance(lista, list) else [])
        if isinstance(g, dict) and isinstance(g.get("nombre"), str) and isinstance(g.get("clientes"), list)
    ]


def _escribir(grupos: list[dict]) -> None:
    """Un grupo sin clientes deja de existir."""
    quedan = sorted((g for g in grupos if g["clientes"]), key=lambda g: g["nombre"].casefold())
    _store().write({"grupos": quedan})


def listar(existentes: set[str]) -> list[dict]:
    """Los grupos con los clientes que siguen existiendo."""
    with _lock:
        grupos = [{**g, "clientes": [c for c in g["clientes"] if c in existentes]} for g in _leer()]
    return [g for g in grupos if g["clientes"]]


def guardar(nombre: str, clientes: list[str], color: str = "", anterior: str = "") -> None:
    """Deja el grupo con esos clientes y ninguno más (salen del que tenían). Con
    ``anterior`` le cambia el nombre a ese; sin clientes, lo borra."""
    nombre = " ".join((nombre or "").split())
    if not nombre:
        raise GrupoInvalido("Poné un nombre para el grupo.")
    if len(nombre) > LARGO_NOMBRE:
        raise GrupoInvalido(f"El nombre del grupo puede tener hasta {LARGO_NOMBRE} letras.")
    with _lock:
        grupos = _leer()
        otros = [g for g in grupos if g["nombre"] != (anterior or nombre)]
        if any(g["nombre"].casefold() == nombre.casefold() for g in otros):
            raise GrupoInvalido(f"Ya hay un grupo «{nombre}».")
        previo = next((g for g in grupos if g["nombre"] == (anterior or nombre)), None)
        dentro = list(dict.fromkeys(clientes))
        for g in otros:
            g["clientes"] = [c for c in g["clientes"] if c not in dentro]
        if not _COLOR.fullmatch(color or ""):
            color = previo["color"] if previo else ""
        _escribir([*otros, {"nombre": nombre, "color": color.lower(), "clientes": dentro}])


def renombrar_cliente(viejo: str, nuevo: str) -> None:
    """El cliente cambió de nombre: sigue en su grupo."""
    with _lock:
        grupos = _leer()
        if viejo == nuevo or not any(viejo in g["clientes"] for g in grupos):
            return
        for g in grupos:
            g["clientes"] = [nuevo if c == viejo else c for c in g["clientes"]]
        _escribir(grupos)


def quitar_cliente(nombre: str) -> None:
    """El cliente se borró: si después se crea otro con ese nombre, no hereda el grupo."""
    with _lock:
        grupos = _leer()
        if not any(nombre in g["clientes"] for g in grupos):
            return
        for g in grupos:
            g["clientes"] = [c for c in g["clientes"] if c != nombre]
        _escribir(grupos)
