"""Liquidación de IVA e IIBB: el apartado «Liquidación» de Control de Facturas.

Es un módulo aparte: sus rutas, sus datos y sus bots no se mezclan con los del control.
Solo funciona en la PC: guarda las claves en el Administrador de credenciales de Windows.
"""

from __future__ import annotations

import shutil
from pathlib import Path

# Donde guardaba todo la app «Liquidación IVA e IIBB», cuando era un programa aparte.
APP_ANTERIOR = Path.home() / "Documents" / "LiquidacionIVA" / "datos"


def montar(app) -> None:
    from .main import app as liquidacion

    app.mount("/api/liquidacion", liquidacion)


def traer_lo_anterior(origen: Path, destino: Path) -> bool:
    """La primera vez, copia lo que había en la app aparte. No borra nada de allá ni pisa lo de acá."""
    if destino.exists() or not (origen / "clientes.json").is_file():
        return False
    # Primero a una carpeta temporal: si se corta, la próxima vez empieza de nuevo.
    temporal = destino.with_name(destino.name + ".tmp")
    shutil.rmtree(temporal, ignore_errors=True)
    shutil.copytree(origen, temporal)
    temporal.rename(destino)
    return True


def detener() -> None:
    """Al cerrar la app: que no quede una ventana de Chrome abierta con una sesión iniciada."""
    for bot in _bots():
        bot.cancelar()


def ocupada() -> bool:
    """Hay un bot de Liquidación trabajando."""
    return any(bot.estado()["activa"] for bot in _bots())


def _bots():
    from . import deducciones_sifere, descargas, padron, provision_xubio

    return descargas, provision_xubio, deducciones_sifere, padron
