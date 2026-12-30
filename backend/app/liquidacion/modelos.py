"""Lo que manda la pantalla de Liquidación, ya revisado: clientes, saldos y elecciones."""

from __future__ import annotations

from typing import Annotated, Literal

from pydantic import BaseModel, Field, field_validator, model_validator

from . import almacen
from .lectores import cuit as limpiar_cuit

PERIODO = r"^20\d{2}-(0[1-9]|1[0-2])$"  # AAAA-MM
Importe = Annotated[float, Field(ge=-1e13, le=1e13, allow_inf_nan=False)]


# Responsable Inscripto o Monotributista: cambia cuál es la base de IIBB.
Categoria = Literal["ri", "mono"]


class Variable(BaseModel):
    """Un porcentaje que se le suma o se le resta al impuesto de una jurisdicción."""
    signo: Literal["suma", "resta"]
    porcentaje: float = Field(ge=0, le=100)
    sobre: Literal["impuesto", "base"] = "impuesto"
    motivo: str = Field(default="", max_length=80)


class JurisdiccionCliente(BaseModel):
    codigo: int = Field(ge=901, le=924)
    coeficiente: float = Field(ge=0, le=1)
    alicuota: float = Field(ge=0, le=100)
    # Sin coeficiente hasta la declaración anual: tributa por lo vendido en esa provincia. `alta`: AAAA-MM, si se sabe.
    nueva: bool = False
    alta: str | None = Field(default=None, pattern=PERIODO)

    # None: todavía no se contestó si tiene; lista vacía: no tiene.
    variables: list[Variable] | None = Field(default=None, max_length=4)

    @model_validator(mode="after")
    def _sin_coeficiente(self):
        if self.nueva:
            self.coeficiente = 0
        else:
            self.alta = None
        return self


class Jurisdiccion(JurisdiccionCliente):
    ajuste_base: Importe = 0
    saldo_anterior: Importe = 0


def _sin_repetidas(lista):
    if len({j.codigo for j in lista}) != len(lista):
        raise ValueError("Hay una jurisdicción repetida.")
    return lista


class Cliente(BaseModel):
    nombre: str = Field(min_length=1, max_length=120)
    cuit: str
    categoria: Categoria = "ri"
    # Si le hacen retenciones de tarjetas (SIRTAC): suma la hoja «Sirtac» al Excel.
    sirtac: bool = False
    jurisdicciones: list[JurisdiccionCliente] = []

    _repetidas = field_validator("jurisdicciones")(_sin_repetidas)

    @field_validator("cuit")
    @classmethod
    def _cuit(cls, valor: str) -> str:
        limpio = limpiar_cuit(valor)
        if not limpio:
            raise ValueError("El CUIT tiene que tener 11 números.")
        suma = sum(int(d) * p for d, p in zip(limpio, (5, 4, 3, 2, 7, 6, 5, 4, 3, 2)))
        if (11 - suma % 11) % 11 != int(limpio[10]):
            raise ValueError("El CUIT no es válido: revisá los números.")
        return limpio


class Clave(BaseModel):
    usuario: str = Field(min_length=1, max_length=120)
    clave: str = Field(min_length=1, max_length=200)


class Nueva(BaseModel):
    cliente_id: str
    periodo: str = Field(pattern=PERIODO)


class Transporte(BaseModel):
    base: Importe = 0
    alicuota: float = Field(default=2, ge=0, le=100)


class Iva(BaseModel):
    ajuste_cf: Importe = 0
    saldo_tecnico: Importe = 0
    saldo_libre: Importe = 0
    compensaciones: Importe = 0


class Manual(BaseModel):
    """Lo que carga la persona; lo demás sale de los archivos."""

    categoria: Categoria = "ri"
    sirtac: bool = False
    jurisdicciones: list[Jurisdiccion]
    transporte: Transporte
    iva: Iva
    vencimiento: str | None = None

    _repetidas = field_validator("jurisdicciones")(_sin_repetidas)

    @field_validator("vencimiento")
    @classmethod
    def _fecha(cls, valor: str | None) -> str | None:
        if not almacen.fecha_valida(valor or None):
            raise ValueError("La fecha no es válida.")
        return valor or None


class Sitios(BaseModel):
    sitios: list[str]


class Elegidos(BaseModel):
    ids: list[str]


class CuentasAsiento(BaseModel):
    debe: str
    haber: str


class EnSifere(BaseModel):
    cortar: bool = False  # Cerrar la sesión que ya esté abierta en SIFERE con ese CUIT.


class CambioProyeccion(BaseModel):
    hasta: str | None = None
    saldo_tecnico: Importe | None = None
    saldo_libre: Importe | None = None


class BuscarJurisdicciones(BaseModel):
    cliente_id: str
    periodo: str | None = Field(default=None, pattern=PERIODO)
