// Mirrors the API contracts (enums are serialised as strings).

export type ProjectStatus = 'Draft' | 'Planning' | 'InProgress' | 'OnHold' | 'Completed' | 'Cancelled';
export type TaskStatus = 'ToDo' | 'InProgress' | 'Blocked' | 'Done' | 'Cancelled';
export type Priority = 'Low' | 'Medium' | 'High' | 'Critical';
export type TeamRole = 'Developer' | 'Tester' | 'Designer' | 'Analyst' | 'TechLead' | 'Other';
export type AuditAction = 'Created' | 'Updated' | 'Deleted' | 'StatusChanged';

export const PROJECT_STATUSES: ProjectStatus[] = ['Draft', 'Planning', 'InProgress', 'OnHold', 'Completed', 'Cancelled'];
export const TASK_STATUSES: TaskStatus[] = ['ToDo', 'InProgress', 'Blocked', 'Done', 'Cancelled'];
export const PRIORITIES: Priority[] = ['Low', 'Medium', 'High', 'Critical'];
export const TEAM_ROLES: TeamRole[] = ['Developer', 'Tester', 'Designer', 'Analyst', 'TechLead', 'Other'];
export const SYSTEM_ROLES = ['Admin', 'ProjectManager', 'Member'] as const;

export const Perm = {
  ProjectsView: 'projects.view',
  ProjectsCreate: 'projects.create',
  ProjectsManage: 'projects.manage',
  TasksManage: 'tasks.manage',
  UsersView: 'users.view',
  UsersManage: 'users.manage',
  DashboardView: 'dashboard.view',
  AuditView: 'audit.view',
} as const;

export interface PagedResult<T> {
  items: T[];
  totalCount: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export interface PageQuery {
  page?: number;
  pageSize?: number;
  search?: string | null;
  sortBy?: string | null;
  sortDir?: 'asc' | 'desc' | '' | null;
  [key: string]: string | number | boolean | null | undefined;
}

export interface UserRef { id: number; fullName: string; userName: string; }

export interface CurrentUser {
  id: number; userName: string; fullName: string; email: string;
  roles: string[]; permissions: string[];
}

export interface LoginResponse { accessToken: string; expiresAt: string; user: CurrentUser; }

export interface ProjectListItem {
  id: number; projectCode: string; projectName: string; status: ProjectStatus; priority: Priority;
  startDate: string; endDate: string | null; projectManager: UserRef;
  memberCount: number; taskCount: number; completedTaskCount: number; progress: number; createdDate: string;
}

export interface ProjectDetails {
  id: number; projectCode: string; projectName: string; description: string | null;
  startDate: string; endDate: string | null; status: ProjectStatus; priority: Priority;
  projectManager: UserRef; createdBy: number | null; createdDate: string; modifiedDate: string | null;
  memberCount: number; taskCount: number; completedTaskCount: number; overdueTaskCount: number; progress: number;
  allowedTransitions: ProjectStatus[]; canManage: boolean; rowVersion: string;
}

export interface ProjectMember {
  userId: number; fullName: string; userName: string; email: string; teamRole: TeamRole;
  isActive: boolean; assignedDate: string; removedDate: string | null; openTaskCount: number;
}

export interface Task {
  id: number; projectId: number; parentTaskId: number | null; depth: number;
  title: string; description: string | null; assignee: UserRef | null; priority: Priority; status: TaskStatus;
  startDate: string | null; dueDate: string | null; completedDate: string | null;
  createdBy: number | null; createdDate: string; modifiedDate: string | null;
  subTaskCount: number; completedSubTaskCount: number; isOverdue: boolean; rowVersion: string;
}

export interface TaskTreeNode {
  id: number; parentTaskId: number | null; depth: number; title: string; assignee: UserRef | null;
  priority: Priority; status: TaskStatus; dueDate: string | null; isOverdue: boolean;
  descendantCount: number; completedDescendantCount: number; rowVersion: string;
  children: TaskTreeNode[];
}

export interface TaskDetails {
  task: Task; projectCode: string; projectName: string;
  ancestors: { id: number; title: string; status: TaskStatus }[];
  subTasks: Task[]; allowedTransitions: TaskStatus[]; canEdit: boolean;
}

export interface MyTask { task: Task; projectCode: string; projectName: string; }

export interface AuditLog {
  id: number; entityName: string; entityId: number; action: AuditAction; changes: string | null;
  userId: number | null; userName: string | null; timestamp: string;
}

export interface User {
  id: number; userName: string; email: string; fullName: string; department: string | null;
  isActive: boolean; roles: string[]; createdDate: string; rowVersion: string;
}

export interface UserLookup { id: number; fullName: string; userName: string; email: string; }

export interface Role { id: number; name: string; description: string; permissions: string[]; userCount: number; }

export interface StatusCount { status: string; count: number; }

export interface Dashboard {
  totalProjects: number; activeProjects: number; totalTasks: number; completedTasks: number;
  overdueTasks: number; myOpenTasks: number;
  projectsByStatus: StatusCount[]; tasksByStatus: StatusCount[]; tasksByPriority: StatusCount[];
  activeProjectProgress: {
    id: number; projectCode: string; projectName: string; status: ProjectStatus; endDate: string | null;
    taskCount: number; completedTaskCount: number; overdueTaskCount: number; progress: number;
  }[];
  upcomingTasks: {
    id: number; projectId: number; projectCode: string; title: string; status: TaskStatus; priority: Priority;
    dueDate: string | null; isOverdue: boolean; assigneeName: string | null;
  }[];
}

/** RFC 7807 problem details as returned by the API. */
export interface ApiProblem {
  status: number; title?: string; detail?: string; code?: string; traceId?: string;
  errors?: Record<string, string[]>;
}
