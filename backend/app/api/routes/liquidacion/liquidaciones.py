"""La liquidación del mes: sus archivos, sus datos a mano y lo que sale (Excel, borrador, comparación)."""

from __future__ import annotations

from typing import Annotated

from fastapi import File, HTTPException, Response, UploadFile

from ....liquidacion import almacen, borrador, calculo, comparar, excel, vistas
from ....liquidacion.lectores import CLASES, SIRCAR, ArchivoInvalido, Lectura, NoHaceFalta, verificar
from ....liquidacion.modelos import Cliente, Manual, Nueva
from ._comun import completa, en_excel, en_json, nuevo_router, recibir

router = nuevo_router()


@router.get("/liquidaciones")
def ver_liquidaciones():
    return en_json(almacen.liquidaciones())


@router.post("/liquidaciones")
def crear(datos: Nueva):
    return completa(almacen.crear_liquidacion(datos.cliente_id, datos.periodo))


@router.post("/liquidaciones/importar")
async def importar_papel(archivo: Annotated[UploadFile, File()]):
    """Crea la liquidación (y el cliente, si no está) a partir del FO 04-03 completo."""
    lectura, contenido = await recibir(archivo)
    papel = lectura.papel
    if not papel:
        raise ArchivoInvalido("Ese archivo no es el papel de trabajo FO 04-03 completo. Para cargarlo, creá primero la liquidación del mes.")
    if not papel["cuit"]:
        raise ArchivoInvalido("El papel de trabajo no tiene el CUIT del cliente.")
    with almacen.candado:
        cliente = next((c for c in almacen.clientes() if c["cuit"] == papel["cuit"]), None)
        if not cliente:
            datos = Cliente(nombre=papel["cliente"] or papel["cuit"], cuit=papel["cuit"], jurisdicciones=[
                {k: j[k] for k in ("codigo", "coeficiente", "alicuota", "nueva") if k in j} for j in papel["jurisdicciones"]])
            cliente = almacen.guardar_cliente(datos.model_dump())
        liq = almacen.crear_liquidacion(cliente["id"], papel["periodo"])
        nombre = archivo.filename or "FO 04-03.xlsx"
        almacen.aplicar_papel(almacen.incorporar(liq, nombre, lectura, almacen.guardar_original(liq, nombre, contenido)), papel)
        return completa(almacen.guardar_liquidacion(liq))


@router.get("/liquidaciones/{id_}")
def ver(id_: str):
    return completa(almacen.liquidacion(id_))


@router.delete("/liquidaciones/{id_}", status_code=204)
def borrar(id_: str):
    almacen.borrar_liquidacion(id_)


@router.put("/liquidaciones/{id_}/manual")
def cambiar(id_: str, datos: Manual):
    with almacen.candado:
        liq = almacen.liquidacion(id_)
        liq.update(datos.model_dump())
        return completa(almacen.guardar_liquidacion(liq))


@router.post("/liquidaciones/{id_}/rearmar")
def rearmar(id_: str):
    return completa(almacen.rearmar_liquidacion(id_))


# --- Archivos del mes ----------------------------------------------------------------


def _mismos_datos(a: Lectura, b: Lectura, clase: str) -> bool:
    """El mismo detalle bajado en dos formatos, por ejemplo el TXT y el Excel de ARBA."""
    def firma(x: Lectura):
        if clase in ("ventas", "compras"):
            return sorted((c["cuit"], c["numero"], c["total"]) for c in getattr(x, clase))
        if clase == "ventas_provincia":
            return sorted((p["clave"], p["provincia"], p["neto"]) for p in x.provincias)
        return sorted((m["cuit"], m["impuesto"], m["importe"]) for m in x.movimientos if m["clase"] == clase)
    return firma(a) == firma(b)


@router.post("/liquidaciones/{id_}/archivos")
async def cargar(id_: str, archivos: Annotated[list[UploadFile], File()]):
    actual = almacen.liquidacion(id_)
    lecturas: list[tuple[str, Lectura, bytes]] = []
    vistas: dict[str, tuple[str, Lectura]] = {}
    omitidos: list[str] = []
    for archivo in archivos:
        nombre = archivo.filename or ""
        try:
            lectura, contenido = await recibir(archivo)
        except NoHaceFalta:
            if len(archivos) == 1:
                raise
            omitidos.append(nombre)
            continue
        if not lectura.papel:
            try:
                verificar(lectura, actual["cuit"], actual["periodo"])
            except ArchivoInvalido as e:
                raise ArchivoInvalido(f"{nombre}: {e}") from None
        # De SIRCAR hay un archivo por provincia: dos provincias distintas no se pisan.
        repetidas = [c for c in lectura.clases if c in vistas and not (c in SIRCAR and lectura.sircar and not lectura.sircar & vistas[c][1].sircar)]
        for clase in repetidas:
            # Dos archivos distintos del mismo tipo se pisarían: que la persona decida cuál va.
            if not _mismos_datos(vistas[clase][1], lectura, clase):
                raise ArchivoInvalido(f"«{vistas[clase][0]}» y «{nombre}» son los dos de {CLASES[clase]} y no dicen lo mismo. Cargá uno solo.")
        if repetidas and len(repetidas) == len(lectura.clases) and not lectura.papel:
            omitidos.append(nombre)
            continue
        vistas.update({c: (nombre, lectura) for c in lectura.clases})
        lecturas.append((nombre, lectura, contenido))
    with almacen.candado:
        liq = almacen.liquidacion(id_)
        for nombre, lectura, contenido in lecturas:
            papel = lectura.papel
            if papel:
                if papel["cuit"] and papel["cuit"] != liq["cuit"]:
                    raise ArchivoInvalido(f"{nombre}: es de otro CUIT ({papel['cuit']}).")
                if papel["periodo"] != liq["periodo"]:
                    raise ArchivoInvalido(f"{nombre}: es de otro mes ({papel['periodo'][5:]}/{papel['periodo'][:4]}).")
                almacen.aplicar_papel(liq, papel)
            almacen.incorporar(liq, nombre, lectura, almacen.guardar_original(liq, nombre, contenido))
        return completa(almacen.guardar_liquidacion(liq), omitidos)


def _clase(clase: str) -> str:
    if clase not in CLASES:
        raise HTTPException(404, "No existe ese tipo de archivo.")
    return clase


@router.delete("/liquidaciones/{id_}/archivos/{clase}")
def quitar_archivo(id_: str, clase: str):
    with almacen.candado:
        return completa(almacen.guardar_liquidacion(almacen.quitar(almacen.liquidacion(id_), _clase(clase))))


@router.put("/liquidaciones/{id_}/archivos/{clase}/vacio")
def sin_movimientos(id_: str, clase: str):
    """La persona confirma que ese organismo no informó nada en el mes."""
    with almacen.candado:
        liq = almacen.incorporar(almacen.liquidacion(id_), "Sin movimientos", Lectura(clases={_clase(clase)}))
        return completa(almacen.guardar_liquidacion(liq))


@router.get("/liquidaciones/{id_}/archivos/{clase}/vista")
def ver_archivo(id_: str, clase: str):
    liq = almacen.liquidacion(id_)
    if not any(a["clase"] == _clase(clase) for a in liq["archivos"]):
        raise HTTPException(404, "Ese archivo no está cargado.")
    return en_json(vistas.ver(liq, clase, almacen.original(liq, clase)))


@router.get("/liquidaciones/{id_}/archivos/{clase}/original")
def bajar_original(id_: str, clase: str):
    guardado = almacen.original(almacen.liquidacion(id_), _clase(clase))
    if not guardado:
        raise HTTPException(404, "No quedó una copia de ese archivo.")
    # Siempre como descarga: lo que vino de afuera no se abre dentro de la página.
    return Response(guardado[1], media_type="application/octet-stream", headers={"Content-Disposition": "attachment"})


# --- Lo que sale ---------------------------------------------------------------------


def _con_archivos(id_: str) -> dict:
    """La liquidación, si tiene todos los archivos obligatorios: sin ellos el Excel saldría mal."""
    liq = almacen.liquidacion(id_)
    faltan = calculo.faltantes(liq)
    if faltan:
        raise ValueError(f"Todavía no se puede armar el Excel. Falta cargar: {', '.join(CLASES[c] for c in faltan)}.")
    return liq


@router.get("/liquidaciones/{id_}/liq")
def ver_liq(id_: str):
    liq = almacen.con_detalle(_con_archivos(id_))
    return en_json(excel.vista(liq))


@router.get("/liquidaciones/{id_}/excel")
def bajar_excel(id_: str):
    liq = almacen.con_detalle(_con_archivos(id_))
    return en_excel(excel.generar(liq))


@router.get("/liquidaciones/{id_}/borrador")
def ver_borrador(id_: str):
    liq = _con_archivos(id_)
    return en_json(borrador.vista(liq, calculo.calcular(liq)))


@router.get("/liquidaciones/{id_}/borrador/excel")
def bajar_borrador(id_: str):
    liq = _con_archivos(id_)
    return en_excel(borrador.excel(liq, calculo.calcular(liq)))


@router.post("/liquidaciones/{id_}/comparar")
async def comparar_con(id_: str, archivo: Annotated[UploadFile, File()]):
    """Contra un FO 04-03 ya hecho. No guarda nada."""
    lectura, contenido = await recibir(archivo)
    return en_json(comparar.comparar(_con_archivos(id_), archivo.filename or "el Excel", contenido, lectura))


@router.post("/prueba")
async def probar(archivo: Annotated[UploadFile, File()]):
    """La hoja «Liq» armada solo con los datos de un FO 04-03, al lado de la que trae. No guarda nada."""
    lectura, contenido = await recibir(archivo)
    return en_json(comparar.probar(archivo.filename or "el Excel", contenido, lectura))


@router.post("/prueba/excel")
async def bajar_prueba(archivo: Annotated[UploadFile, File()]):
    lectura, _ = await recibir(archivo)
    liq = comparar.solo_del_archivo(archivo.filename or "el Excel", lectura)
    return en_excel(excel.generar(liq))
