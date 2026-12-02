import { AfterViewInit, Component, DestroyRef, computed, inject, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { DatePipe } from '@angular/common';
import { FormBuilder, ReactiveFormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { Subject, catchError, debounceTime, filter, merge, of, startWith, switchMap, tap } from 'rxjs';
import { MatTableModule } from '@angular/material/table';
import { MatSort, MatSortModule } from '@angular/material/sort';
import { MatPaginator, MatPaginatorModule } from '@angular/material/paginator';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { MatButtonModule } from '@angular/material/button';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatIconModule } from '@angular/material/icon';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { MatDialog } from '@angular/material/dialog';
import { ProjectsApi } from '../../core/api/api.services';
import { PRIORITIES, Perm, ProjectMember, TASK_STATUSES, Task, TaskTreeNode } from '../../core/models';
import { AuthService } from '../../core/auth/auth.service';
import { ChipComponent, LabelPipe } from '../../shared/shared';
import { TaskTreeComponent } from '../tasks/task-tree.component';
import { TaskFormDialogComponent, TaskFormData } from '../tasks/task-form.dialog';
import { ProjectStore } from './project-store';

/** Project task list: hierarchical tree view, or a flat paged/sortable/filterable table. */
@Component({
  standalone: true,
  imports: [
    ReactiveFormsModule, DatePipe, MatTableModule, MatSortModule, MatPaginatorModule, MatFormFieldModule, MatInputModule,
    MatSelectModule, MatButtonModule, MatButtonToggleModule, MatIconModule, MatSlideToggleModule, ChipComponent, LabelPipe,
    TaskTreeComponent,
  ],
  template: `
    <div class="toolbar-row">
      <mat-button-toggle-group [value]="view()" (change)="view.set($event.value)" aria-label="View">
        <mat-button-toggle value="tree"><mat-icon>account_tree</mat-icon> Tree</mat-button-toggle>
        <mat-button-toggle value="table"><mat-icon>table_rows</mat-icon> List</mat-button-toggle>
      </mat-button-toggle-group>
      <span class="spacer"></span>
      @if (canAddTasks()) {
        <button mat-flat-button color="primary" (click)="addTask()"><mat-icon>add</mat-icon> New task</button>
      }
    </div>

    @if (view() === 'tree') {
      <div class="mat-elevation-z1 pad tree-box">
        <app-task-tree [nodes]="tree()" [canAdd]="canAddTasks()" (addChild)="addSubtask($event)" />
      </div>
    }

    <div [hidden]="view() !== 'table'">
      <form class="filters" [formGroup]="filters">
        <mat-form-field class="grow">
          <mat-label>Search</mat-label>
          <input matInput formControlName="search" />
          <mat-icon matSuffix>search</mat-icon>
        </mat-form-field>
        <mat-form-field>
          <mat-label>Status</mat-label>
          <mat-select formControlName="status">
            <mat-option [value]="null">All</mat-option>
            @for (s of statuses; track s) { <mat-option [value]="s">{{ s | label }}</mat-option> }
          </mat-select>
        </mat-form-field>
        <mat-form-field>
          <mat-label>Priority</mat-label>
          <mat-select formControlName="priority">
            <mat-option [value]="null">All</mat-option>
            @for (p of priorities; track p) { <mat-option [value]="p">{{ p }}</mat-option> }
          </mat-select>
        </mat-form-field>
        <mat-form-field>
          <mat-label>Assignee</mat-label>
          <mat-select formControlName="assignedTo">
            <mat-option [value]="null">Anyone</mat-option>
            <mat-option [value]="0">Unassigned</mat-option>
            @for (m of members(); track m.userId) { <mat-option [value]="m.userId">{{ m.fullName }}</mat-option> }
          </mat-select>
        </mat-form-field>
        <mat-slide-toggle formControlName="topLevelOnly">Top-level only</mat-slide-toggle>
        <mat-slide-toggle formControlName="overdueOnly">Overdue</mat-slide-toggle>
      </form>

      <div class="table-wrap mat-elevation-z1">
        <table mat-table [dataSource]="rows()" matSort matSortActive="dueDate" matSortDirection="asc" matSortDisableClear>
          <ng-container matColumnDef="title">
            <th mat-header-cell *matHeaderCellDef mat-sort-header>Title</th>
            <td mat-cell *matCellDef="let t">
              {{ t.title }}
              <div class="small muted">
                {{ t.depth === 0 ? 'Top-level' : 'Level ' + t.depth }}
                @if (t.subTaskCount) { · {{ t.completedSubTaskCount }}/{{ t.subTaskCount }} subtasks }
              </div>
            </td>
          </ng-container>
          <ng-container matColumnDef="assignee">
            <th mat-header-cell *matHeaderCellDef>Assignee</th>
            <td mat-cell *matCellDef="let t">{{ t.assignee?.fullName ?? '—' }}</td>
          </ng-container>
          <ng-container matColumnDef="priority">
            <th mat-header-cell *matHeaderCellDef mat-sort-header>Priority</th>
            <td mat-cell *matCellDef="let t"><app-chip [value]="t.priority" /></td>
          </ng-container>
          <ng-container matColumnDef="status">
            <th mat-header-cell *matHeaderCellDef mat-sort-header>Status</th>
            <td mat-cell *matCellDef="let t"><app-chip [value]="t.status" /></td>
          </ng-container>
          <ng-container matColumnDef="dueDate">
            <th mat-header-cell *matHeaderCellDef mat-sort-header>Due</th>
            <td mat-cell *matCellDef="let t" [class.c-red-t]="t.isOverdue">{{ t.dueDate ? (t.dueDate | date: 'mediumDate') : '—' }}</td>
          </ng-container>
          <tr mat-header-row *matHeaderRowDef="columns"></tr>
          <tr mat-row *matRowDef="let row; columns: columns" class="clickable" (click)="open(row)"></tr>
          <tr class="mat-row" *matNoDataRow><td class="mat-cell empty" [attr.colspan]="columns.length">No tasks match the filters.</td></tr>
        </table>
        <mat-paginator [length]="total()" [pageSize]="20" [pageSizeOptions]="[10, 20, 50, 100]" showFirstLastButtons />
      </div>
    </div>
  `,
  styles: [`
    .toolbar-row { display: flex; align-items: center; gap: 12px; margin-bottom: 16px; flex-wrap: wrap; }
    .spacer { flex: 1; }
    .tree-box { background: var(--surface); border-radius: 8px; }
  `],
})
export class ProjectTasksComponent implements AfterViewInit {
  private store = inject(ProjectStore);
  private api = inject(ProjectsApi);
  private dialog = inject(MatDialog);
  private router = inject(Router);
  private auth = inject(AuthService);
  private destroyRef = inject(DestroyRef);

  statuses = TASK_STATUSES;
  priorities = PRIORITIES;
  columns = ['title', 'assignee', 'priority', 'status', 'dueDate'];
  view = signal<'tree' | 'table'>('tree');
  tree = signal<TaskTreeNode[]>([]);
  rows = signal<Task[]>([]);
  total = signal(0);
  members = signal<ProjectMember[]>([]);
  private refresh$ = new Subject<void>();

  sort = viewChild.required(MatSort);
  paginator = viewChild.required(MatPaginator);

  private projectId = computed(() => this.store.project()?.id);
  // Created in the injection context; reused by the tree loader and the table stream.
  private projectId$ = toObservable(this.projectId).pipe(filter(Boolean));
  /** UI hint only — the API decides. Members and the PM can add tasks while the project is open. */
  canAddTasks = computed(() => {
    const p = this.store.project();
    return !!p && this.auth.hasPermission(Perm.TasksManage) && p.status !== 'Completed' && p.status !== 'Cancelled';
  });

  filters = inject(FormBuilder).group({
    search: [''], status: [null as string | null], priority: [null as string | null],
    assignedTo: [null as number | null], topLevelOnly: [false], overdueOnly: [false],
  });

  constructor() {
    this.projectId$.pipe(takeUntilDestroyed()).subscribe(id => {
      this.loadTree(id);
      this.api.members(id).subscribe(m => this.members.set(m));
    });
  }

  ngAfterViewInit() {
    const sort = this.sort(), paginator = this.paginator();
    sort.sortChange.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => paginator.firstPage());
    merge(sort.sortChange, paginator.page, this.refresh$,
      this.filters.valueChanges.pipe(debounceTime(300), tap(() => paginator.firstPage())),
      this.projectId$,
    ).pipe(
      startWith(null),
      filter(() => !!this.projectId()),
      switchMap(() => {
        const f = this.filters.getRawValue();
        return this.api.tasks(this.projectId()!, {
          page: paginator.pageIndex + 1, pageSize: paginator.pageSize, sortBy: sort.active, sortDir: sort.direction,
          search: f.search, status: f.status, priority: f.priority, assignedTo: f.assignedTo,
          topLevelOnly: f.topLevelOnly || null, overdueOnly: f.overdueOnly || null,
        }).pipe(catchError(() => of(null)));
      }),
      takeUntilDestroyed(this.destroyRef),
    ).subscribe(res => { this.rows.set(res?.items ?? []); this.total.set(res?.totalCount ?? 0); });
  }

  private loadTree(id: number) { this.api.taskTree(id).subscribe(t => this.tree.set(t)); }

  private afterChange() {
    this.loadTree(this.projectId()!);
    this.refresh$.next();
    this.store.reload();
  }

  addTask() {
    this.dialog.open<TaskFormDialogComponent, TaskFormData>(TaskFormDialogComponent, { width: '640px', data: { projectId: this.projectId()! } })
      .afterClosed().subscribe(saved => saved && this.afterChange());
  }

  addSubtask(n: TaskTreeNode) {
    this.dialog.open<TaskFormDialogComponent, TaskFormData>(TaskFormDialogComponent, {
      width: '640px', data: { projectId: this.projectId()!, parent: { id: n.id, title: n.title, dueDate: n.dueDate } },
    }).afterClosed().subscribe(saved => saved && this.afterChange());
  }

  open(t: Task) { this.router.navigate(['/tasks', t.id]); }
}
