"""Lo que solo funciona con el backend en la PC de quien usa la app."""

from __future__ import annotations

import re

from fastapi import HTTPException, Request, status

from ...core import config

_ESTA_PAGINA = re.compile(r"http://(localhost|127\.0\.0\.1)(:\d+)?")


def misma_pagina(request: Request) -> None:
    """Liquidación no le contesta a otra página abierta en el navegador, ni siquiera para mirar."""
    origen = request.headers.get("origin")
    if origen and not _ESTA_PAGINA.fullmatch(origen):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Origen no permitido.")


def solo_local() -> None:
    """Las ventanas de Windows abren en la PC del backend: en un servidor no."""
    if not config.DIALOGOS_LOCALES:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={"mensaje": "Guardar con ventana de Windows solo funciona con el backend en esta PC."},
        )
