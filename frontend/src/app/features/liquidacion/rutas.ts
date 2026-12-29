import { Routes } from '@angular/router';

const titulo = (pantalla: string) => `${pantalla} · Control de Facturas`;

export const RUTAS_LIQUIDACION: Routes = [
  {
    path: '',
    loadComponent: () => import('./seccion').then((m) => m.SeccionLiquidacion),
    children: [
      { path: 'liquidaciones', title: titulo('Liquidaciones'), loadComponent: () => import('./liquidaciones').then((m) => m.Liquidaciones) },
      { path: 'liquidaciones/:id', title: titulo('Liquidación'), loadComponent: () => import('./liquidacion').then((m) => m.PantallaLiquidacion) },
      { path: 'proyecciones', title: titulo('Proyecciones de IVA'), loadComponent: () => import('./proyecciones').then((m) => m.Proyecciones) },
      { path: 'proyecciones/:id', title: titulo('Proyección de IVA'), loadComponent: () => import('./proyeccion').then((m) => m.PantallaProyeccion) },
      { path: 'provision', title: titulo('Provisión de IIBB'), loadComponent: () => import('./provision').then((m) => m.PantallaProvision) },
      { path: 'deducciones', title: titulo('Deducciones ARCA'), loadComponent: () => import('./deducciones').then((m) => m.PantallaDeducciones) },
      { path: 'clientes', title: titulo('Clientes de Liquidación'), loadComponent: () => import('./clientes').then((m) => m.PantallaClientes) },
      { path: '**', redirectTo: 'liquidaciones' },
    ],
  },
];
