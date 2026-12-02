import { Routes } from '@angular/router';

export const TASK_ROUTES: Routes = [
  { path: '', loadComponent: () => import('./my-tasks.component').then(m => m.MyTasksComponent), title: 'My tasks · PMS' },
  { path: ':id', loadComponent: () => import('./task-details.component').then(m => m.TaskDetailsComponent), title: 'Task · PMS' },
];
