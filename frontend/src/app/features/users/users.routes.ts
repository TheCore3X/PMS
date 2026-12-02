import { Routes } from '@angular/router';

export const USER_ROUTES: Routes = [
  { path: '', loadComponent: () => import('./user-list.component').then(m => m.UserListComponent), title: 'Users · PMS' },
  { path: 'roles', loadComponent: () => import('./roles.component').then(m => m.RolesComponent), title: 'Roles · PMS' },
];
