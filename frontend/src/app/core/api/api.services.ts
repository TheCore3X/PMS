import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import {
  AuditLog, Dashboard, LoginResponse, CurrentUser, MyTask, PageQuery, PagedResult, Priority, ProjectDetails,
  ProjectListItem, ProjectMember, ProjectStatus, Role, Task, TaskDetails, TaskStatus, TaskTreeNode, TeamRole,
  User, UserLookup,
} from '../models';

/** Drops empty values so the API receives only meaningful filters. */
export function toParams(q: object = {}): HttpParams {
  let params = new HttpParams();
  for (const [k, v] of Object.entries(q)) {
    if (v !== null && v !== undefined && v !== '') params = params.set(k, String(v));
  }
  return params;
}

export interface ProjectInput {
  projectCode?: string; projectName: string; description: string | null;
  startDate: string; endDate: string | null; priority: Priority; projectManagerId: number;
  rowVersion?: string;
}

export interface TaskInput {
  title: string; description: string | null; assignedTo: number | null; priority: Priority;
  startDate: string | null; dueDate: string | null; rowVersion?: string;
}

@Injectable({ providedIn: 'root' })
export class AuthApi {
  private http = inject(HttpClient);
  login(userName: string, password: string) {
    return this.http.post<LoginResponse>('/api/auth/login', { userName, password });
  }
  me() { return this.http.get<CurrentUser>('/api/auth/me'); }
  changePassword(currentPassword: string, newPassword: string) {
    return this.http.put<void>('/api/auth/password', { currentPassword, newPassword });
  }
}

@Injectable({ providedIn: 'root' })
export class ProjectsApi {
  private http = inject(HttpClient);
  private base = '/api/projects';

  list(q: PageQuery) { return this.http.get<PagedResult<ProjectListItem>>(this.base, { params: toParams(q) }); }
  get(id: number) { return this.http.get<ProjectDetails>(`${this.base}/${id}`); }
  create(body: ProjectInput) { return this.http.post<ProjectDetails>(this.base, body); }
  update(id: number, body: ProjectInput) { return this.http.put<ProjectDetails>(`${this.base}/${id}`, body); }
  changeStatus(id: number, status: ProjectStatus, rowVersion: string, comment?: string | null) {
    return this.http.put<ProjectDetails>(`${this.base}/${id}/status`, { status, rowVersion, comment });
  }
  delete(id: number) { return this.http.delete<void>(`${this.base}/${id}`); }
  history(id: number, q: PageQuery) {
    return this.http.get<PagedResult<AuditLog>>(`${this.base}/${id}/history`, { params: toParams(q) });
  }

  members(id: number, includeInactive = false) {
    return this.http.get<ProjectMember[]>(`${this.base}/${id}/members`, { params: toParams({ includeInactive }) });
  }
  addMember(id: number, userId: number, teamRole: TeamRole) {
    return this.http.post<ProjectMember>(`${this.base}/${id}/members`, { userId, teamRole });
  }
  updateMember(id: number, userId: number, teamRole: TeamRole, isActive: boolean) {
    return this.http.put<ProjectMember>(`${this.base}/${id}/members/${userId}`, { teamRole, isActive });
  }
  removeMember(id: number, userId: number, unassignTasks = false) {
    return this.http.delete<void>(`${this.base}/${id}/members/${userId}`, { params: toParams({ unassignTasks }) });
  }

  tasks(id: number, q: PageQuery) {
    return this.http.get<PagedResult<Task>>(`${this.base}/${id}/tasks`, { params: toParams(q) });
  }
  taskTree(id: number) { return this.http.get<TaskTreeNode[]>(`${this.base}/${id}/tasks/tree`); }
  createTask(id: number, body: TaskInput) { return this.http.post<Task>(`${this.base}/${id}/tasks`, body); }
}

@Injectable({ providedIn: 'root' })
export class TasksApi {
  private http = inject(HttpClient);
  private base = '/api/tasks';

  my(q: PageQuery) { return this.http.get<PagedResult<MyTask>>(`${this.base}/my`, { params: toParams(q) }); }
  get(id: number) { return this.http.get<TaskDetails>(`${this.base}/${id}`); }
  tree(id: number) { return this.http.get<TaskTreeNode>(`${this.base}/${id}/tree`); }
  update(id: number, body: TaskInput) { return this.http.put<Task>(`${this.base}/${id}`, body); }
  changeStatus(id: number, status: TaskStatus, rowVersion: string, comment?: string | null) {
    return this.http.put<Task>(`${this.base}/${id}/status`, { status, rowVersion, comment });
  }
  createSubtask(id: number, body: TaskInput) { return this.http.post<Task>(`${this.base}/${id}/subtasks`, body); }
  delete(id: number) { return this.http.delete<void>(`${this.base}/${id}`); }
  history(id: number, q: PageQuery) {
    return this.http.get<PagedResult<AuditLog>>(`${this.base}/${id}/history`, { params: toParams(q) });
  }
}

@Injectable({ providedIn: 'root' })
export class UsersApi {
  private http = inject(HttpClient);
  private base = '/api/users';

  list(q: PageQuery) { return this.http.get<PagedResult<User>>(this.base, { params: toParams(q) }); }
  lookup(search: string | null, role?: string, take = 20) {
    return this.http.get<UserLookup[]>(`${this.base}/lookup`, { params: toParams({ search, role, take }) });
  }
  create(body: unknown) { return this.http.post<User>(this.base, body); }
  update(id: number, body: unknown) { return this.http.put<User>(`${this.base}/${id}`, body); }
  resetPassword(id: number, newPassword: string) {
    return this.http.put<void>(`${this.base}/${id}/password`, { newPassword });
  }
  roles() { return this.http.get<Role[]>('/api/roles'); }
}

@Injectable({ providedIn: 'root' })
export class DashboardApi {
  private http = inject(HttpClient);
  get() { return this.http.get<Dashboard>('/api/dashboard'); }
}
