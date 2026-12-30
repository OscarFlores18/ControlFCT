"""Liquidación de IVA e IIBB: todo lo que cuelga de `/api/liquidacion`.

Una pantalla, un archivo. Los cálculos, los datos y los bots están en `app/liquidacion`.
"""

from __future__ import annotations

from fastapi import APIRouter

from . import bots, clientes, deducciones, liquidaciones, provision, proyecciones

router = APIRouter(prefix="/liquidacion", tags=["liquidacion"])
for tema in (clientes, liquidaciones, proyecciones, provision, deducciones, bots):
    router.include_router(tema.router)
