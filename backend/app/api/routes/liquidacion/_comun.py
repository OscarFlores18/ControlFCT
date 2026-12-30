"""Lo que comparten las rutas de Liquidación: errores, archivos que llegan y respuestas."""

from __future__ import annotations

import json
import re
from collections.abc import Callable
from datetime import date
from decimal import Decimal

from fastapi import APIRouter, Depends, HTTPException, Request, Response, UploadFile
from fastapi.exceptions import RequestValidationError
from fastapi.routing import APIRoute
from pydantic import ValidationError

from ....liquidacion import almacen, calculo, padron
from ....liquidacion.lectores import CLASES, ArchivoInvalido, Lectura, leer
from ....liquidacion.periodos import mes_anterior
from .._local import misma_pagina

MAX_ARCHIVO = 25 * 1024 * 1024
_PERIODO = re.compile(r"^\d{4}-(0[1-9]|1[0-2])$")


def _explicar(e: Exception) -> str:
    if not isinstance(e, (ValidationError, RequestValidationError)):
        return str(e)
    error = e.errors()[0]
    # Los mensajes propios ya están en castellano; los de pydantic, no.
    if error["type"] == "value_error":
        return error["msg"].removeprefix("Value error, ")
    return f"Revisá el dato «{error['loc'][-1]}»: no es válido."


class RutaLiquidacion(APIRoute):
    """Lo que falla vuelve como `{"detail": texto}`, listo para mostrar: 404 si no existe, 400 si el dato no sirve."""

    def get_route_handler(self) -> Callable:
        atender = super().get_route_handler()

        async def con_errores(request: Request) -> Response:
            try:
                return await atender(request)
            except almacen.NoExiste as e:
                raise HTTPException(404, e.args[0]) from e
            except (RequestValidationError, ValueError) as e:
                raise HTTPException(400, _explicar(e)) from e

        return con_errores


def nuevo_router() -> APIRouter:
    return APIRouter(route_class=RutaLiquidacion, dependencies=[Depends(misma_pagina)])


# --- Respuestas ----------------------------------------------------------------------


def en_json(datos) -> Response:
    """Los importes son Decimal: salen como número, ya redondeados a centavos."""
    texto = json.dumps(datos, ensure_ascii=False, default=lambda v: float(v) if isinstance(v, Decimal) else str(v))
    return Response(texto, media_type="application/json")


def en_excel(datos: bytes) -> Response:
    return Response(datos, media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")


def en_foto(imagen: bytes | None, falta: str) -> Response:
    """La pantalla donde frenó un bot. Muestra datos del cliente: no queda guardada en el navegador."""
    if not imagen:
        raise HTTPException(404, falta)
    return Response(imagen, media_type="image/jpeg", headers={"Cache-Control": "no-store"})


def completa(liq: dict, omitidos: list[str] | None = None) -> Response:
    """La liquidación sin el detalle de comprobantes, con su resultado y lo que falta cargar."""
    cargadas = {a["clase"]: a for a in liq["archivos"]}
    return en_json({
        **{k: v for k, v in liq.items() if k not in ("comprobantes", "movimientos", "archivos")},
        "archivos": [{"clase": c, "titulo": t, "cargado": cargadas.get(c)} for c, t in CLASES.items()],
        "saldos_previos": almacen.saldos_del_mes_anterior(liq["cliente_id"], liq["periodo"]),
        "resultado": calculo.calcular(liq),
        "omitidos": omitidos or [],
    })


# --- Pedidos -------------------------------------------------------------------------


async def recibir(archivo: UploadFile) -> tuple[Lectura, bytes]:
    contenido = await archivo.read(MAX_ARCHIVO + 1)
    if len(contenido) > MAX_ARCHIVO:
        raise ArchivoInvalido(f"{archivo.filename}: pesa más de 25 MB.")
    try:
        return leer(archivo.filename or "", contenido), contenido
    except ArchivoInvalido as e:
        raise type(e)(f"{archivo.filename}: {e}") from e


def mes_pedido(periodo: str | None) -> str:
    if periodo is None:
        # El mes anterior: la provisión se hace cuando terminó el mes.
        return mes_anterior(date.today().isoformat()[:7])
    if not _PERIODO.match(periodo):
        raise HTTPException(400, "El mes tiene que ser AAAA-MM.")
    return periodo


def ids_elegidos(ids: str | None) -> list[str] | None:
    """Los clientes elegidos (ids separados por coma); sin el parámetro, todos."""
    return None if ids is None else [x for x in ids.split(",") if x]


def sin_busqueda() -> None:
    """SIFERE deja una sola sesión por CUIT: los bots que entran ahí van de a uno."""
    if padron.estado()["activa"]:
        raise ValueError("Se están buscando jurisdicciones nuevas: esperá a que termine.")
