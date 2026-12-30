"""Router raíz de la API."""

from __future__ import annotations

from fastapi import APIRouter

from ..core import config
from .routes import health, imputacion, jobs, web


def armar_router() -> APIRouter:
    """Todas las rutas: las de Control de Facturas y las de Liquidación."""
    api = APIRouter()
    api.include_router(health.router)
    # Contrato del frontend Angular (clientes, ajustes, ejecuciones, identidad).
    api.include_router(web.router, prefix="/api")
    api.include_router(jobs.router, prefix="/api")
    api.include_router(imputacion.router, prefix="/api")
    if config.SOLO_LOCAL:
        # Guarda las claves en Windows: en un servidor no se ofrece (ni se carga).
        from .routes import liquidacion

        api.include_router(liquidacion.router, prefix="/api")
    return api
