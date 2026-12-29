"""Router raíz de la API."""

from __future__ import annotations

from fastapi import APIRouter

<<<<<<< HEAD
from .routes import health, imputacion, jobs, web
=======
from .routes import clientes, health, imputacion, jobs, web
>>>>>>> def3c07f482f4b70b1830d2b8f3e66f92b4294bf

api_router = APIRouter()
api_router.include_router(health.router)
# Contrato del frontend Angular (clientes, ajustes, ejecuciones, identidad).
api_router.include_router(web.router, prefix="/api")
<<<<<<< HEAD
=======
api_router.include_router(clientes.router, prefix="/api")
>>>>>>> def3c07f482f4b70b1830d2b8f3e66f92b4294bf
api_router.include_router(jobs.router, prefix="/api")
api_router.include_router(imputacion.router, prefix="/api")
