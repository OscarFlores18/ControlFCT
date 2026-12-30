"""Provisión de IIBB: la hoja del asiento y los bots de Xubio que la completan y la suben."""

from __future__ import annotations

from fastapi import HTTPException

from ....liquidacion import provision, provision_xubio
from ....liquidacion.modelos import CuentasAsiento, Elegidos
from ._comun import en_excel, en_foto, en_json, ids_elegidos, mes_pedido, nuevo_router

router = nuevo_router()


@router.get("/provision")
def ver_provision(periodo: str | None = None, ids: str | None = None):
    """La hoja del asiento de provisión de IIBB del mes: un bloque por cliente elegido."""
    return en_json(provision.vista(mes_pedido(periodo), ids_elegidos(ids)))


@router.get("/provision/{periodo}/excel")
def bajar_provision(periodo: str, ids: str | None = None):
    return en_excel(provision.excel(mes_pedido(periodo), ids_elegidos(ids)))


@router.get("/provision/{periodo}/ventas/{cliente_id}")
def ver_ventas_de_provision(periodo: str, cliente_id: str):
    """Lo que trajo el bot de Xubio para ese cliente, para la vista previa."""
    try:
        return en_json(provision.traido(mes_pedido(periodo), cliente_id))
    except KeyError as e:
        raise HTTPException(404, e.args[0]) from e


@router.put("/provision/cuentas/{cliente_id}")
def elegir_cuentas_provision(cliente_id: str, datos: CuentasAsiento):
    """Las cuentas del asiento de provisión de un cliente (por código), de las que se trajeron de Xubio."""
    return provision.guardar_cuentas(cliente_id, debe=datos.debe, haber=datos.haber)


# --- Los bots de Xubio ---------------------------------------------------------------


@router.post("/provision/{periodo}/xubio/{tarea}")
def provision_en_xubio(periodo: str, tarea: str, datos: Elegidos):
    """Bajar las ventas de Xubio, probar el asiento sin guardarlo o subirlo. Solo desde los botones."""
    provision_xubio.iniciar(tarea, mes_pedido(periodo), datos.ids)
    return provision_xubio.estado()


@router.get("/provision-xubio")
def ver_prueba_provision():
    return provision_xubio.estado()


@router.post("/provision-xubio/cancelar")
def cancelar_prueba_provision():
    provision_xubio.cancelar()
    return provision_xubio.estado()


@router.get("/provision-xubio/foto/{id_}")
def ver_foto_provision(id_: str):
    return en_foto(provision_xubio.foto(id_), "No quedó una foto.")
