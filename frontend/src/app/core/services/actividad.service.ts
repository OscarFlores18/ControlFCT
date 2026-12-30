import { Injectable, signal } from '@angular/core';

/** Lo que está trabajando en cada sección (por su ruta), para el puntito verde de la barra. */
@Injectable({ providedIn: 'root' })
export class ActividadService {
  private readonly tareas = signal<readonly { ruta: string; texto: string }[]>([]);

  /** Qué está haciendo esa sección, o null si nada. */
  en(ruta: string): string | null {
    return this.tareas().find((t) => t.ruta === ruta)?.texto ?? null;
  }

  /** Avisa que empezó algo; lo que devuelve avisa que terminó (aunque se haya cambiado de pantalla). */
  empezar(ruta: string, texto: string): () => void {
    const tarea = { ruta, texto };
    this.tareas.update((l) => [...l, tarea]);
    return () => this.tareas.update((l) => l.filter((t) => t !== tarea));
  }
}
