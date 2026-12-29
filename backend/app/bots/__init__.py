<<<<<<< HEAD
"""El bot de ARCA (Playwright). Xubio va por su API (``xubio_api``); el bot de
``xubio.py`` se abre solo para lo que ella no acepta."""
=======
"""Bots de scraping (ARCA y Xubio)."""
>>>>>>> def3c07f482f4b70b1830d2b8f3e66f92b4294bf

from .arca import SesionArca
from .arca import ejecutar_extraccion as extraer_arca
from .sesiones import GestorSesiones
<<<<<<< HEAD
=======
from .xubio import SesionXubio
from .xubio import ejecutar_extraccion as extraer_xubio
>>>>>>> def3c07f482f4b70b1830d2b8f3e66f92b4294bf

__all__ = [
    "GestorSesiones",
    "SesionArca",
<<<<<<< HEAD
    "extraer_arca",
=======
    "SesionXubio",
    "extraer_arca",
    "extraer_xubio",
>>>>>>> def3c07f482f4b70b1830d2b8f3e66f92b4294bf
]
