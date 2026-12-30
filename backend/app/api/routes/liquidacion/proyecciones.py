"""Proyección de IVA: va aparte de la liquidación del mes."""

from __future__ import annotations

from fastapi import Response

from ....liquidacion import almacen, descargas, proyeccion
from ....liquidacion.modelos import CambioProyeccion, Nueva
from ._comun import en_json, nuevo_router, sin_busqueda

router = nuevo_router()


@router.get("/proyecciones")
def ver_proyecciones():
    return en_json(proyeccion.lista())


@router.post("/proyecciones")
def abrir_proyeccion(datos: Nueva):
    return en_json(proyeccion.ver(proyeccion.abrir(datos.cliente_id, datos.periodo)))


@router.get("/proyecciones/{id_}")
def ver_proyeccion(id_: str):
    return en_json(proyeccion.ver(proyeccion.proyeccion(id_)))


@router.put("/proyecciones/{id_}")
def cambiar_proyeccion(id_: str, datos: CambioProyeccion):
    return en_json(proyeccion.ver(proyeccion.cambiar(id_, datos.model_dump())))


@router.delete("/proyecciones/{id_}", status_code=204)
def borrar_proyeccion(id_: str):
    proyeccion.proyeccion(id_)
    almacen.borrar_liquidacion(id_)


@router.post("/proyecciones/{id_}/traer")
def traer_proyeccion(id_: str):
    sin_busqueda()
    proyeccion.traer(id_)
    return descargas.estado()


@router.get("/proyecciones/{id_}/pdf")
def bajar_proyeccion(id_: str):
    return Response(proyeccion.en_pdf(proyeccion.proyeccion(id_)), media_type="application/pdf")
