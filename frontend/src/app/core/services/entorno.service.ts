import { Injectable, inject, signal } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { Ajustes } from '../models';
import { ApiService } from './api.service';
import { SesionService } from './sesion.service';

/** Dónde corre el backend. Se pregunta una sola vez al abrir la app. */
@Injectable({ providedIn: 'root' })
export class EntornoService {
  private readonly api = inject(ApiService);
  private pedido: Promise<Ajustes> | null = null;

  /** El backend corre en esta PC (app de escritorio o local), no en un servidor: hay Liquidación. */
  readonly enEstaPc = signal(true);

  ajustes(): Promise<Ajustes> {
    this.pedido ??= this.api.ajustes().then(
      (a) => {
        this.enEstaPc.set(a.dialogos_locales);
        return a;
      },
      (e) => {
        this.pedido = null; // la próxima vez se vuelve a preguntar
        throw e;
      },
    );
    return this.pedido;
  }
}

/** La portada elige entre Control de Facturas y Liquidación: sin Liquidación (en la web) no hace falta. */
export const soloConLiquidacion: CanActivateFn = async () => {
  const router = inject(Router);
  const directo = router.parseUrl('/tablero');
  if (inject(SesionService).necesitaIngresar()) return directo;
  try {
    return (await inject(EntornoService).ajustes()).dialogos_locales || directo;
  } catch {
    return directo;
  }
};
