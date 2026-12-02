import { Component, effect, inject, input, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { Router, RouterLink } from '@angular/router';
import { MatCardModule } from '@angular/material/card';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
import { MatTabsModule } from '@angular/material/tabs';
import { MatTableModule } from '@angular/material/table';
import { MatTooltipModule } from '@angular/material/tooltip';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatDialog } from '@angular/material/dialog';
import { PageEvent } from '@angular/material/paginator';
import { TasksApi } from '../../core/api/api.services';
import { AuthService } from '../../core/auth/auth.service';
import { NotifyService } from '../../core/notify.service';
import { ApiProblem, AuditLog, PagedResult, Perm, Task, TaskDetails, TaskStatus, TaskTreeNode } from '../../core/models';
import { ChipComponent, LabelPipe } from '../../shared/shared';
import { ConfirmDialogComponent, ConfirmData } from '../../shared/confirm-dialog.component';
import { HistoryListComponent } from '../../shared/history-list.component';
import { TaskFormDialogComponent, TaskFormData } from './task-form.dialog';
import { TaskTreeComponent } from './task-tree.component';

const STATUS_ICON: Record<TaskStatus, string> = {
  ToDo: 'radio_button_unchecked', InProgress: 'play_arrow', Blocked: 'block', Done: 'check_circle', Cancelled: 'cancel',
};

@Component({
  standalone: true,
  imports: [
    RouterLink, DatePipe, MatCardModule, MatButtonModule, MatIconModule, MatMenuModule, MatTabsModule, MatTableModule,
    MatTooltipModule, MatProgressBarModule, ChipComponent, LabelPipe, HistoryListComponent, TaskTreeComponent,
  ],
  template: `
    @if (details(); as d) {
      <nav class="crumbs small" aria-label="Breadcrumb">
        <a [routerLink]="['/projects', d.task.projectId]">{{ d.projectCode }}</a>
        @for (a of d.ancestors; track a.id) { <mat-icon inline>chevron_right</mat-icon><a [routerLink]="['/tasks', a.id]">{{ a.title }}</a> }
        <mat-icon inline>chevron_right</mat-icon><span>{{ d.task.title }}</span>
      </nav>

      <div class="page-head">
        <div>
          <h1 class="title">{{ d.task.title }}</h1>
          <div class="chips">
            <app-chip [value]="d.task.status" /><app-chip [value]="d.task.priority" />
            @if (d.task.isOverdue) { <span class="chip c-red">Overdue</span> }
            @if (d.task.depth > 0) { <span class="chip c-grey">Level {{ d.task.depth }} subtask</span> }
          </div>
        </div>
        @if (d.canEdit) {
          <div class="actions-top">
            @for (s of d.allowedTransitions; track s) {
              <button mat-stroked-button (click)="changeStatus(d.task, s)"><mat-icon>{{ icon(s) }}</mat-icon> {{ s | label }}</button>
            }
            <button mat-icon-button matTooltip="Edit" (click)="edit(d)"><mat-icon>edit</mat-icon></button>
            <button mat-icon-button matTooltip="Delete" color="warn" (click)="remove(d)"><mat-icon>delete</mat-icon></button>
          </div>
        }
      </div>

      <div class="grid-2 top">
        <mat-card class="pad">
          <div class="facts">
            <div><div class="muted small">Assignee</div>{{ d.task.assignee?.fullName ?? 'Unassigned' }}</div>
            <div><div class="muted small">Start</div>{{ d.task.startDate ? (d.task.startDate | date: 'mediumDate') : '—' }}</div>
            <div><div class="muted small">Due</div><span [class.c-red-t]="d.task.isOverdue">{{ d.task.dueDate ? (d.task.dueDate | date: 'mediumDate') : '—' }}</span></div>
            <div><div class="muted small">Completed</div>{{ d.task.completedDate ? (d.task.completedDate + 'Z' | date: 'medium') : '—' }}</div>
            <div><div class="muted small">Created</div>{{ d.task.createdDate + 'Z' | date: 'medium' }}</div>
          </div>
          <p class="desc">{{ d.task.description || 'No description.' }}</p>
        </mat-card>
        <mat-card class="pad">
          <div class="muted small">Subtask progress (all levels)</div>
          @if (subtree(); as s) {
            <div class="big">{{ s.completedDescendantCount }}/{{ s.descendantCount }}</div>
            <mat-progress-bar mode="determinate" [value]="s.descendantCount ? s.completedDescendantCount * 100 / s.descendantCount : 0" />
          }
          @if (d.task.status === 'Done' || d.task.status === 'Cancelled') {
            <p class="small muted">Re-open this task to add or change subtasks.</p>
          } @else {
            <p class="small muted">A task can only be marked Done when all its subtasks are done or cancelled.</p>
          }
        </mat-card>
      </div>

      <mat-tab-group animationDuration="0ms" (selectedIndexChange)="$event === 2 && loadHistory()">
        <mat-tab label="Subtasks ({{ d.subTasks.length }})">
          <div class="tab-body">
            <div class="toolbar-row">
              <span class="muted small">Direct subtasks — change status inline or open one to manage deeper levels.</span>
              <span class="spacer"></span>
              @if (canAddSubtask(d)) {
                <button mat-flat-button color="primary" (click)="addSubtask(d.task.id, d.task.title, d.task.dueDate)"><mat-icon>add</mat-icon> Add subtask</button>
              }
            </div>
            <div class="table-wrap mat-elevation-z1">
              <table mat-table [dataSource]="d.subTasks">
                <ng-container matColumnDef="title">
                  <th mat-header-cell *matHeaderCellDef>Title</th>
                  <td mat-cell *matCellDef="let s"><a [routerLink]="['/tasks', s.id]">{{ s.title }}</a>
                    @if (s.subTaskCount) { <span class="small muted"> · {{ s.completedSubTaskCount }}/{{ s.subTaskCount }} subtasks</span> }</td>
                </ng-container>
                <ng-container matColumnDef="assignee">
                  <th mat-header-cell *matHeaderCellDef>Assignee</th>
                  <td mat-cell *matCellDef="let s">{{ s.assignee?.fullName ?? '—' }}</td>
                </ng-container>
                <ng-container matColumnDef="due">
                  <th mat-header-cell *matHeaderCellDef>Due</th>
                  <td mat-cell *matCellDef="let s" [class.c-red-t]="s.isOverdue">{{ s.dueDate ? (s.dueDate | date: 'mediumDate') : '—' }}</td>
                </ng-container>
                <ng-container matColumnDef="status">
                  <th mat-header-cell *matHeaderCellDef>Status</th>
                  <td mat-cell *matCellDef="let s">
                    <button mat-button [matMenuTriggerFor]="m" [disabled]="d.task.status === 'Done' || d.task.status === 'Cancelled'"
                            [attr.aria-label]="'Change status of ' + s.title">
                      <app-chip [value]="s.status" /> <mat-icon iconPositionEnd>arrow_drop_down</mat-icon>
                    </button>
                    <mat-menu #m="matMenu">
                      @for (st of nextStatuses(s.status); track st) {
                        <button mat-menu-item (click)="changeStatus(s, st)"><mat-icon>{{ icon(st) }}</mat-icon>{{ st | label }}</button>
                      }
                    </mat-menu>
                  </td>
                </ng-container>
                <tr mat-header-row *matHeaderRowDef="subColumns"></tr>
                <tr mat-row *matRowDef="let row; columns: subColumns"></tr>
                <tr class="mat-row" *matNoDataRow><td class="mat-cell empty" [attr.colspan]="subColumns.length">No subtasks.</td></tr>
              </table>
            </div>
          </div>
        </mat-tab>
        <mat-tab label="Hierarchy">
          <div class="tab-body mat-elevation-z1 pad surface">
            @if (subtree(); as s) {
              <app-task-tree [nodes]="s.children" [canAdd]="canAddSubtask(d)" (addChild)="addSubtask($event.id, $event.title, $event.dueDate)" />
            }
          </div>
        </mat-tab>
        @if (canSeeHistory) {
          <mat-tab label="History">
            <div class="tab-body mat-elevation-z1 pad surface">
              <app-history-list [page]="history()" (pageChange)="loadHistory($event)" />
            </div>
          </mat-tab>
        }
      </mat-tab-group>
    } @else if (notFound()) {
      <mat-card class="pad"><h2>Task not found</h2><p class="muted">It may have been deleted or you don't have access.</p>
        <a mat-button routerLink="/tasks">Back to my tasks</a></mat-card>
    }
  `,
  styles: [`
    .crumbs { display: flex; align-items: center; flex-wrap: wrap; gap: 2px; margin-bottom: 8px; }
    .crumbs a { color: var(--primary); text-decoration: none; }
    .title { margin: 0 0 8px; }
    .chips { display: flex; gap: 6px; flex-wrap: wrap; }
    .actions-top { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
    .top { margin-bottom: 16px; }
    .facts { display: grid; grid-template-columns: repeat(auto-fit, minmax(140px, 1fr)); gap: 12px; }
    .desc { margin: 16px 0 0; white-space: pre-line; }
    .big { font-size: 28px; font-weight: 600; margin: 4px 0 10px; }
    .tab-body { padding-top: 16px; }
    .toolbar-row { display: flex; align-items: center; gap: 12px; margin-bottom: 12px; flex-wrap: wrap; }
    .spacer { flex: 1; }
  `],
})
export class TaskDetailsComponent {
  private api = inject(TasksApi);
  private dialog = inject(MatDialog);
  private notify = inject(NotifyService);
  private router = inject(Router);
  private auth = inject(AuthService);

  id = input.required<string>();
  details = signal<TaskDetails | null>(null);
  subtree = signal<TaskTreeNode | null>(null);
  history = signal<PagedResult<AuditLog> | null>(null);
  notFound = signal(false);
  subColumns = ['title', 'assignee', 'due', 'status'];
  canSeeHistory = this.auth.hasPermission(Perm.AuditView);

  constructor() {
    effect(() => this.load(+this.id()), { allowSignalWrites: true });
  }

  load(id = +this.id()) {
    this.api.get(id).subscribe({
      next: d => { this.details.set(d); this.notFound.set(false); },
      error: () => { this.details.set(null); this.notFound.set(true); },
    });
    this.api.tree(id).subscribe({ next: t => this.subtree.set(t), error: () => this.subtree.set(null) });
    if (this.history()) this.loadHistory();
  }

  loadHistory(e?: PageEvent) {
    this.api.history(+this.id(), { page: (e?.pageIndex ?? 0) + 1, pageSize: 20 }).subscribe(h => this.history.set(h));
  }

  icon(s: TaskStatus) { return STATUS_ICON[s]; }

  /** Mirrors the server workflow for the inline menu; the server re-validates. */
  nextStatuses(s: TaskStatus): TaskStatus[] {
    return ({
      ToDo: ['InProgress', 'Cancelled'], InProgress: ['ToDo', 'Blocked', 'Done', 'Cancelled'],
      Blocked: ['InProgress', 'Cancelled'], Done: ['InProgress'], Cancelled: ['ToDo'],
    } as Record<TaskStatus, TaskStatus[]>)[s];
  }

  canAddSubtask(d: TaskDetails) {
    return this.auth.hasPermission(Perm.TasksManage) && d.task.status !== 'Done' && d.task.status !== 'Cancelled';
  }

  changeStatus(t: Task, status: TaskStatus) {
    const run = (comment: string | null) => this.api.changeStatus(t.id, status, t.rowVersion, comment).subscribe({
      next: () => { this.notify.success(`"${t.title}" is now ${status === 'ToDo' ? 'To Do' : status}.`); this.load(); },
      error: (p: ApiProblem) => { if (p.code === 'concurrency') this.load(); },
    });
    if (status === 'Cancelled' || status === 'Blocked') {
      this.dialog.open<ConfirmDialogComponent, ConfirmData>(ConfirmDialogComponent, {
        width: '440px',
        data: {
          title: status === 'Cancelled' ? 'Cancel task?' : 'Mark as blocked?',
          message: status === 'Cancelled' ? 'All unfinished subtasks will be cancelled too.' : 'Describe what is blocking this task.',
          comment: status === 'Blocked' ? 'required' : 'optional', danger: status === 'Cancelled',
          confirmText: status === 'Cancelled' ? 'Cancel task' : 'Mark blocked',
        },
      }).afterClosed().subscribe(r => r && run(r.comment));
    } else {
      run(null);
    }
  }

  addSubtask(parentId: number, title: string, dueDate: string | null) {
    const d = this.details()!;
    this.dialog.open<TaskFormDialogComponent, TaskFormData>(TaskFormDialogComponent, {
      width: '640px', data: { projectId: d.task.projectId, parent: { id: parentId, title, dueDate } },
    }).afterClosed().subscribe(saved => saved && this.load());
  }

  edit(d: TaskDetails) {
    this.dialog.open<TaskFormDialogComponent, TaskFormData>(TaskFormDialogComponent, {
      width: '640px', data: { projectId: d.task.projectId, task: d.task },
    }).afterClosed().subscribe(saved => saved && this.load());
  }

  remove(d: TaskDetails) {
    const count = this.subtree()?.descendantCount ?? 0;
    this.dialog.open<ConfirmDialogComponent, ConfirmData>(ConfirmDialogComponent, {
      data: {
        title: 'Delete task?', danger: true, confirmText: 'Delete',
        message: count ? `This also deletes ${count} subtask(s) below it.` : 'The task will be removed.',
      },
    }).afterClosed().subscribe(ok => {
      if (!ok) return;
      this.api.delete(d.task.id).subscribe(() => {
        this.notify.success('Task deleted.');
        this.router.navigate(d.task.parentTaskId ? ['/tasks', d.task.parentTaskId] : ['/projects', d.task.projectId]);
      });
    });
  }
}
