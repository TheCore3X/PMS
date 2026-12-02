import { Routes } from '@angular/router';
import { permissionGuard } from '../../core/auth/guards';
import { Perm } from '../../core/models';

export const PROJECT_ROUTES: Routes = [
  {
    path: '',
    loadComponent: () => import('./project-list.component').then(m => m.ProjectListComponent),
    title: 'Projects · PMS',
  },
  {
    path: 'new',
    canMatch: [permissionGuard], data: { permissions: [Perm.ProjectsCreate] },
    loadComponent: () => import('./project-form.component').then(m => m.ProjectFormComponent),
    title: 'New project · PMS',
  },
  {
    path: ':id/edit',
    canMatch: [permissionGuard], data: { permissions: [Perm.ProjectsManage] },
    loadComponent: () => import('./project-form.component').then(m => m.ProjectFormComponent),
    title: 'Edit project · PMS',
  },
  {
    path: ':id',
    loadComponent: () => import('./project-details.component').then(m => m.ProjectDetailsComponent),
    title: 'Project · PMS',
    children: [
      { path: '', pathMatch: 'full', redirectTo: 'tasks' },
      { path: 'tasks', loadComponent: () => import('./project-tasks.component').then(m => m.ProjectTasksComponent) },
      { path: 'team', loadComponent: () => import('./project-team.component').then(m => m.ProjectTeamComponent) },
      {
        path: 'history',
        canMatch: [permissionGuard], data: { permissions: [Perm.AuditView] },
        loadComponent: () => import('./project-history.component').then(m => m.ProjectHistoryComponent),
      },
    ],
  },
];
