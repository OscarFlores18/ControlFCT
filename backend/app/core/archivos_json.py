"""Leer y guardar un JSON sin dejarlo a medias. Lo usa toda la app.

Se escribe primero un temporal y después se reemplaza el destino: si se corta la luz,
queda el archivo anterior entero.
"""

from __future__ import annotations

import json
import os
import stat
import time
from pathlib import Path
from typing import Any

# En Windows, un antivirus u OneDrive puede tener tomado el archivo un instante.
_ESPERAS_S = (0.02, 0.05, 0.1, 0.2, 0.4, 0.8)


def leer_json(ruta: Path, defecto: Any = None) -> Any:
    """Lo guardado, o ``defecto`` si todavía no hay archivo. Uno dañado da error: así nadie
    lo toma por vacío y lo pisa."""
    try:
        return json.loads(ruta.read_text(encoding="utf-8"))
    except FileNotFoundError:
        return defecto


def escribir_json(ruta: Path, datos: Any, *, indent: int | None = None, privado: bool = False) -> None:
    """``privado``: que solo lo pueda leer el usuario de la PC (claves, sesiones)."""
    ruta.parent.mkdir(parents=True, exist_ok=True)
    temporal = ruta.with_name(ruta.name + ".tmp")
    temporal.write_text(json.dumps(datos, ensure_ascii=False, indent=indent), encoding="utf-8")
    if privado:
        try:
            os.chmod(temporal, stat.S_IRUSR | stat.S_IWUSR)
        except OSError:
            pass
    for espera in _ESPERAS_S:
        try:
            temporal.replace(ruta)
            return
        except PermissionError:
            time.sleep(espera)
    temporal.replace(ruta)
