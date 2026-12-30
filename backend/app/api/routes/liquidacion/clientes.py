"""Clientes de Liquidación, sus claves y la importación desde un Excel o un texto."""

from __future__ import annotations

from typing import Annotated

from fastapi import File, Form, HTTPException, UploadFile
from pydantic import ValidationError

from ....liquidacion import almacen, clientes_archivo, credenciales
from ....liquidacion.modelos import Clave, Cliente
from ._comun import MAX_ARCHIVO, en_excel, nuevo_router

router = nuevo_router()


def con_claves(c: dict) -> dict:
    return {**c, "claves": {s: credenciales.estado(s, c["id"]) for s in credenciales.SISTEMAS}}


@router.get("/clientes")
def ver_clientes():
    return {"clientes": [con_claves(c) for c in almacen.clientes()], "xubio": credenciales.estado(credenciales.XUBIO)}


@router.post("/clientes")
def crear_cliente(datos: Cliente):
    return con_claves(almacen.guardar_cliente(datos.model_dump()))


@router.put("/clientes/{id_}")
def cambiar_cliente(id_: str, datos: Cliente):
    return con_claves(almacen.guardar_cliente(datos.model_dump(), id_))


@router.delete("/clientes/{id_}", status_code=204)
def borrar_cliente(id_: str):
    almacen.borrar_cliente(id_)
    for sistema in credenciales.SISTEMAS:
        credenciales.borrar(sistema, id_)


@router.get("/clientes/modelo")
def modelo_clientes():
    return en_excel(clientes_archivo.modelo([con_claves(c) for c in almacen.clientes()]))


@router.put("/clientes/{id_}/claves/{sistema}")
def guardar_clave(id_: str, sistema: str, datos: Clave):
    almacen.cliente(id_)
    if sistema not in credenciales.SISTEMAS:
        raise HTTPException(404, "No existe ese sistema.")
    credenciales.guardar(sistema, datos.usuario.strip(), datos.clave, id_)
    return credenciales.estado(sistema, id_)


@router.put("/xubio")
def guardar_xubio(datos: Clave):
    credenciales.guardar(credenciales.XUBIO, datos.usuario.strip(), datos.clave)
    return credenciales.estado(credenciales.XUBIO)


def _importar(traido: dict, guardar: bool) -> dict:
    previo, datos, avisos = clientes_archivo.combinar(traido, almacen.clientes())
    fila = {**datos, "renglon": traido["renglon"], "avisos": avisos, "cambios": [], "claves": [], "error": None, "estado": "error", "id": None}
    try:
        if not datos["nombre"]:
            raise ValueError("Falta el nombre.")
        if not datos["cuit"]:
            raise ValueError("Falta el CUIT.")
        datos = Cliente(**datos).model_dump()
    except ValueError as e:
        error = e.errors()[0] if isinstance(e, ValidationError) else None
        fila["error"] = str(e) if not error else error["msg"].removeprefix("Value error, ") if error["type"] == "value_error" \
            else "Hay un coeficiente, una alícuota o un nombre que no es válido."
        return fila
    cuentas = {}
    for sistema, cuenta in traido["claves"].items():
        if not cuenta.get("clave"):
            if not (previo and credenciales.estado(sistema, previo["id"])["cargada"]):
                avisos.append(f"{sistema.upper()}: está el usuario pero falta la clave.")
            continue
        usuario = cuenta.get("usuario") or (credenciales.estado(sistema, previo["id"])["usuario"] if previo else "")
        if usuario:
            cuentas[sistema] = Clave(usuario=usuario, clave=cuenta["clave"])
        else:
            avisos.append(f"La clave de {sistema.upper()} no se guarda: falta el usuario.")
    fila["claves"] = list(cuentas)
    fila["cambios"] = clientes_archivo.diferencias(previo, datos) if previo else []
    fila["estado"] = "nuevo" if not previo else "cambia" if fila["cambios"] or cuentas else "igual"
    fila["id"] = previo["id"] if previo else None
    if guardar:
        if not previo or fila["cambios"]:
            fila["id"] = almacen.guardar_cliente(datos, fila["id"])["id"]
        for sistema, cuenta in cuentas.items():
            credenciales.guardar(sistema, cuenta.usuario, cuenta.clave, fila["id"])
    return fila


@router.post("/clientes/importar")
async def importar_clientes(archivo: Annotated[UploadFile | None, File()] = None, texto: Annotated[str, Form()] = "",
                            guardar: Annotated[bool, Form()] = False):
    """Clientes de un Excel o de un texto. Sin `guardar` solo muestra qué haría. Las claves no vuelven."""
    contenido = await archivo.read(MAX_ARCHIVO) if archivo else None
    traidos, avisos = clientes_archivo.leer(archivo.filename or "" if archivo else "", contenido, texto)
    return {"clientes": [_importar(t, guardar) for t in traidos], "avisos": avisos}
