import { Routes } from '@angular/router';
import { authGuard, guestGuard, permissionGuard } from './core/auth/guards';
import { Perm } from './core/models';

/**
 * Every feature area is lazy-loaded. `canMatch: [permissionGuard]` keeps unauthorised users
 * from even downloading a feature's code; the API still re-checks every request.
 */
export const routes: Routes = [
  {
    path: 'login',
    canActivate: [guestGuard],
    loadComponent: () => import('./features/auth/login.component').then(m => m.LoginComponent),
    title: 'Sign in · PMS',
  },
  {
    path: '',
    canActivate: [authGuard],
    loadComponent: () => import('./layout/shell.component').then(m => m.ShellComponent),
    children: [
      { path: '', pathMatch: 'full', redirectTo: 'dashboard' },
      {
        path: 'dashboard',
        canMatch: [permissionGuard], data: { permissions: [Perm.DashboardView] },
        loadComponent: () => import('./features/dashboard/dashboard.component').then(m => m.DashboardComponent),
        title: 'Dashboard · PMS',
      },
      {
        path: 'projects',
        canMatch: [permissionGuard], data: { permissions: [Perm.ProjectsView] },
        loadChildren: () => import('./features/projects/projects.routes').then(m => m.PROJECT_ROUTES),
      },
      {
        path: 'tasks',
        canMatch: [permissionGuard], data: { permissions: [Perm.ProjectsView] },
        loadChildren: () => import('./features/tasks/tasks.routes').then(m => m.TASK_ROUTES),
      },
      {
        path: 'users',
        canMatch: [permissionGuard], data: { permissions: [Perm.UsersManage] },
        loadChildren: () => import('./features/users/users.routes').then(m => m.USER_ROUTES),
      },
    ],
  },
  { path: '**', redirectTo: 'dashboard' },
];
