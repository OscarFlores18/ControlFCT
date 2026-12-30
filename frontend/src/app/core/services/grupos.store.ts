import { Injectable, computed, inject, signal } from '@angular/core';
import { GrupoClientes } from '../models';
import { ApiService } from './api.service';

/** Todos con contraste de sobra para texto blanco. */
export const COLORES_GRUPO: readonly { valor: string; nombre: string }[] = [
  { valor: '#1d4ed8', nombre: 'Azul' },
  { valor: '#c2410c', nombre: 'Naranja' },
  { valor: '#0f766e', nombre: 'Verde azulado' },
  { valor: '#a21caf', nombre: 'Violeta rojizo' },
  { valor: '#4d7c0f', nombre: 'Verde' },
  { valor: '#be185d', nombre: 'Rosa' },
  { valor: '#0369a1', nombre: 'Celeste' },
  { valor: '#854d0e', nombre: 'Marrón' },
  { valor: '#6d28d9', nombre: 'Violeta' },
  { valor: '#334155', nombre: 'Gris' },
];

/** Los grupos de clientes: cada cliente está en uno solo, o en ninguno. */
@Injectable({ providedIn: 'root' })
export class GruposStore {
  private readonly api = inject(ApiService);

  readonly lista = signal<GrupoClientes[]>([]);
  private readonly porCliente = computed(() => new Map(this.lista().flatMap((g) => g.clientes.map((c) => [c, g] as const))));

  de(cliente: string): GrupoClientes | undefined {
    return this.porCliente().get(cliente);
  }

  async cargar(): Promise<void> {
    try {
      this.poner(await this.api.grupos());
    } catch {
      // Sin los grupos se eligen los clientes igual; el aviso de conexión lo da la lista de clientes.
    }
  }

  /** Deja el grupo con esos clientes; sin ninguno, lo borra. Con `anterior`, le cambia el nombre a ese. */
  async guardar(nombre: string, clientes: string[], color = '', anterior = ''): Promise<void> {
    this.poner(await this.api.guardarGrupo({ nombre, clientes, color, anterior }));
  }

  /** Pasa un cliente a otro grupo (null: a ninguno). */
  async mover(cliente: string, destino: string | null): Promise<void> {
    const actual = this.de(cliente);
    if (destino !== null) {
      const g = this.lista().find((x) => x.nombre === destino);
      if (g) await this.guardar(g.nombre, [...g.clientes, cliente]);
    } else if (actual) await this.guardar(actual.nombre, actual.clientes.filter((c) => c !== cliente));
  }

  private poner(lista: GrupoClientes[]): void {
    this.lista.set(lista.map((g, i) => ({ ...g, color: g.color || COLORES_GRUPO[i % COLORES_GRUPO.length].valor })));
  }
}
