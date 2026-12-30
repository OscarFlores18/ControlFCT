"""Deducciones de IIBB: los lotes de ARBA y AGIP de cada cliente y el bot que los lleva a SIFERE."""

from __future__ import annotations

from fastapi import HTTPException, Response

from ....liquidacion import almacen, deducciones, deducciones_sifere, descargas
from ....liquidacion.modelos import EnSifere
from ._comun import en_foto, en_json, mes_pedido, nuevo_router, sin_busqueda

router = nuevo_router()


@router.get("/deducciones")
def ver_deducciones(periodo: str | None = None):
    """Carga de deducciones en SIFERE: los lotes de percepciones y retenciones de ARBA y AGIP de cada cliente."""
    return en_json(deducciones.vista(mes_pedido(periodo)))


@router.get("/deducciones/{periodo}/{cliente_id}/{lote}")
def bajar_lote(periodo: str, cliente_id: str, lote: str):
    liq = almacen.liquidacion(f"{cliente_id}_{mes_pedido(periodo)}")
    try:
        nombre, datos = deducciones.archivo(liq, lote)
    except KeyError as e:
        raise HTTPException(404, str(e.args[0])) from e
    return Response(datos, media_type="text/plain", headers={"Content-Disposition": f'attachment; filename="{nombre}"'})


@router.post("/deducciones/{periodo}/{cliente_id}/traer")
def traer_deducciones(periodo: str, cliente_id: str):
    """Los bots de ARBA y AGIP (según las jurisdicciones del cliente) bajan lo del mes a su liquidación."""
    cliente = almacen.cliente(cliente_id)
    sitios = deducciones.cliente_del_mes(cliente, mes_pedido(periodo))["sitios"]
    if not sitios:
        raise ValueError("El cliente no tiene CABA ni Buenos Aires entre sus jurisdicciones: no hay nada que traer de AGIP ni de ARBA.")
    liq = deducciones.preparar(cliente_id, mes_pedido(periodo))
    sin_busqueda()
    descargas.iniciar(liq["id"], sitios)
    return descargas.estado()


# --- El bot de SIFERE ----------------------------------------------------------------


@router.post("/deducciones/{periodo}/{cliente_id}/sifere/{tarea}")
def deducciones_en_sifere(periodo: str, cliente_id: str, tarea: str, datos: EnSifere):
    """Probar el recorrido en SIFERE sin importar, o importar los lotes en el borrador del mes. Solo desde los botones."""
    sin_busqueda()
    deducciones_sifere.iniciar(tarea, mes_pedido(periodo), cliente_id, datos.cortar)
    return deducciones_sifere.estado()


@router.get("/deducciones-sifere")
def ver_deducciones_sifere():
    return deducciones_sifere.estado()


@router.post("/deducciones-sifere/cancelar")
def cancelar_deducciones_sifere():
    deducciones_sifere.cancelar()
    return deducciones_sifere.estado()


@router.get("/deducciones-sifere/foto")
def ver_foto_sifere():
    return en_foto(deducciones_sifere.foto(), "No quedó una foto.")
