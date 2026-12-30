"""Los bots que bajan los archivos del mes y el que busca jurisdicciones nuevas en el Padrón Web."""

from __future__ import annotations

from ....liquidacion import descargas, padron
from ....liquidacion.modelos import BuscarJurisdicciones, Sitios
from ._comun import completa, en_foto, nuevo_router, sin_busqueda

router = nuevo_router()


@router.post("/liquidaciones/{id_}/descargar")
def descargar(id_: str, datos: Sitios):
    sin_busqueda()
    descargas.iniciar(id_, datos.sitios)
    return descargas.estado()


@router.get("/descarga")
def ver_descarga():
    return descargas.estado()


@router.get("/descarga/captura/{sitio}")
def ver_captura(sitio: str):
    """La pantalla del sitio en el momento en que frenó el bot."""
    return en_foto(descargas.captura(sitio), "No quedó una captura.")


@router.post("/descarga/cancelar")
def cancelar_descarga():
    descargas.cancelar()
    return descargas.estado()


# --- Jurisdicciones nuevas, según el Padrón Web --------------------------------------


@router.post("/padron")
def buscar_jurisdicciones(datos: BuscarJurisdicciones):
    padron.iniciar(datos.cliente_id, datos.periodo)
    return padron.estado()


@router.get("/padron")
def ver_padron():
    return padron.estado()


@router.post("/padron/cancelar")
def cancelar_padron():
    padron.cancelar()
    return padron.estado()


@router.get("/padron/foto")
def ver_foto_padron():
    return en_foto(padron.foto(), "No quedó una captura.")


@router.post("/liquidaciones/{id_}/padron")
def aplicar_padron(id_: str):
    return completa(padron.aplicar(id_))
