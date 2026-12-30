import { Routes } from '@angular/router';
import { soloConLiquidacion } from './core/services/entorno.service';
import { soloAccesoTotal, soloAdministrador } from './core/services/perspectiva.service';

/**
 * Quién es y si tiene que ingresar lo resuelve core/services/sesion.service.ts.
 * Quien solo mira no tiene Controles; el resto lo ve con las acciones bloqueadas.
 */
export const routes: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'inicio' },
  {
    // La portada: Control de Facturas o Liquidación. En la web (sin Liquidación) sigue de largo.
    path: 'inicio',
    canActivate: [soloConLiquidacion],
    title: 'Inicio · Control de Facturas',
    loadComponent: () => import('./features/inicio/inicio').then((m) => m.Inicio),
  },
  {
    path: 'tablero',
    title: 'Tablero · Control de Facturas',
    loadComponent: () => import('./features/tablero/tablero').then((m) => m.Tablero),
  },
  {
    path: 'control',
    canActivate: [soloAccesoTotal],
    title: 'Controles · Control de Facturas',
    loadComponent: () => import('./features/control/control').then((m) => m.NuevoControl),
  },
  {
    path: 'ejecuciones',
    title: 'Ejecuciones · Control de Facturas',
    loadComponent: () => import('./features/ejecucion/ejecucion').then((m) => m.EjecucionPantalla),
  },
  {
    path: 'ejecuciones/:id',
    title: 'Ejecución · Control de Facturas',
    loadComponent: () => import('./features/ejecucion/ejecucion').then((m) => m.EjecucionPantalla),
  },
  {
    // Liquidación de IVA e IIBB: solo en la PC (ver backend/liquidacion).
    path: 'liquidacion',
    loadChildren: () => import('./features/liquidacion/rutas').then((m) => m.RUTAS_LIQUIDACION),
  },
  {
    path: 'clientes',
    title: 'Clientes · Control de Facturas',
    loadComponent: () => import('./features/clientes/clientes').then((m) => m.ClientesPantalla),
  },
  {
    path: 'convertir-aux',
    title: 'Subir a Xubio · Control de Facturas',
    loadComponent: () => import('./features/convertir/convertir').then((m) => m.ConvertirPantalla),
  },
  {
    path: 'pasar-a-excel',
    // Sigue leyendo (y conserva lo leído) al ir a otra pantalla.
    data: { mantener: true },
    title: 'Conversor de facturas · Control de Facturas',
    loadComponent: () => import('./features/a-excel/a-excel').then((m) => m.PasarAExcel),
  },
  {
    path: 'usuarios',
    canActivate: [soloAdministrador],
    title: 'Usuarios · Control de Facturas',
    loadComponent: () => import('./features/perfil/usuarios').then((m) => m.UsuariosPantalla),
  },
  // Directo a la pantalla de inicio: un redirect a '' no vuelve a evaluar la ruta '' y quedaba en blanco.
  { path: '**', redirectTo: 'inicio' },
];
