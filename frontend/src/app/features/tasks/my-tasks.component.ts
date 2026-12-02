import { AfterViewInit, Component, DestroyRef, inject, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { DatePipe } from '@angular/common';
import { FormBuilder, ReactiveFormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { catchError, debounceTime, merge, of, startWith, switchMap, tap } from 'rxjs';
import { MatTableModule } from '@angular/material/table';
import { MatSort, MatSortModule } from '@angular/material/sort';
import { MatPaginator, MatPaginatorModule } from '@angular/material/paginator';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { MatIconModule } from '@angular/material/icon';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { TasksApi } from '../../core/api/api.services';
import { MyTask, TASK_STATUSES } from '../../core/models';
import { ChipComponent, LabelPipe } from '../../shared/shared';

/** Task list across all visible projects, assigned to the current user. */
@Component({
  standalone: true,
  imports: [
    ReactiveFormsModule, DatePipe, MatTableModule, MatSortModule, MatPaginatorModule, MatFormFieldModule, MatInputModule,
    MatSelectModule, MatIconModule, MatSlideToggleModule, ChipComponent, LabelPipe,
  ],
  template: `
    <div class="page-head"><h1>My tasks</h1></div>

    <form class="filters" [formGroup]="filters">
      <mat-form-field class="grow">
        <mat-label>Search</mat-label>
        <input matInput formControlName="search" />
        <mat-icon matSuffix>search</mat-icon>
      </mat-form-field>
      <mat-form-field>
        <mat-label>Status</mat-label>
        <mat-select formControlName="status">
          <mat-option [value]="null">Open (not done)</mat-option>
          @for (s of statuses; track s) { <mat-option [value]="s">{{ s | label }}</mat-option> }
        </mat-select>
      </mat-form-field>
      <mat-slide-toggle formControlName="includeFinished">Include finished</mat-slide-toggle>
    </form>

    <div class="table-wrap mat-elevation-z1">
      <table mat-table [dataSource]="rows()" matSort matSortActive="dueDate" matSortDirection="asc" matSortDisableClear>
        <ng-container matColumnDef="title">
          <th mat-header-cell *matHeaderCellDef mat-sort-header>Task</th>
          <td mat-cell *matCellDef="let r">{{ r.task.title }}
            <div class="small muted">{{ r.projectCode }} · {{ r.projectName }}</div></td>
        </ng-container>
        <ng-container matColumnDef="priority">
          <th mat-header-cell *matHeaderCellDef mat-sort-header>Priority</th>
          <td mat-cell *matCellDef="let r"><app-chip [value]="r.task.priority" /></td>
        </ng-container>
        <ng-container matColumnDef="status">
          <th mat-header-cell *matHeaderCellDef mat-sort-header>Status</th>
          <td mat-cell *matCellDef="let r"><app-chip [value]="r.task.status" /></td>
        </ng-container>
        <ng-container matColumnDef="dueDate">
          <th mat-header-cell *matHeaderCellDef mat-sort-header>Due</th>
          <td mat-cell *matCellDef="let r" [class.c-red-t]="r.task.isOverdue">
            {{ r.task.dueDate ? (r.task.dueDate | date: 'mediumDate') : '—' }}
            @if (r.task.isOverdue) { <mat-icon inline>warning</mat-icon> }
          </td>
        </ng-container>
        <tr mat-header-row *matHeaderRowDef="columns"></tr>
        <tr mat-row *matRowDef="let row; columns: columns" class="clickable" (click)="open(row)"></tr>
        <tr class="mat-row" *matNoDataRow><td class="mat-cell empty" [attr.colspan]="columns.length">No tasks assigned to you.</td></tr>
      </table>
      <mat-paginator [length]="total()" [pageSize]="20" [pageSizeOptions]="[10, 20, 50]" showFirstLastButtons />
    </div>
  `,
})
export class MyTasksComponent implements AfterViewInit {
  private api = inject(TasksApi);
  private router = inject(Router);
  private destroyRef = inject(DestroyRef);
  statuses = TASK_STATUSES;
  columns = ['title', 'priority', 'status', 'dueDate'];
  rows = signal<MyTask[]>([]);
  total = signal(0);
  sort = viewChild.required(MatSort);
  paginator = viewChild.required(MatPaginator);

  filters = inject(FormBuilder).group({ search: [''], status: [null as string | null], includeFinished: [false] });

  ngAfterViewInit() {
    const sort = this.sort(), paginator = this.paginator();
    sort.sortChange.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => paginator.firstPage());
    merge(sort.sortChange, paginator.page, this.filters.valueChanges.pipe(debounceTime(300), tap(() => paginator.firstPage())))
      .pipe(
        startWith(null),
        switchMap(() => {
          const f = this.filters.getRawValue();
          return this.api.my({
            page: paginator.pageIndex + 1, pageSize: paginator.pageSize, sortBy: sort.active, sortDir: sort.direction,
            search: f.search, status: f.status, includeFinished: f.includeFinished || null,
          }).pipe(catchError(() => of(null)));
        }),
        takeUntilDestroyed(this.destroyRef),
      ).subscribe(r => { this.rows.set(r?.items ?? []); this.total.set(r?.totalCount ?? 0); });
  }

  open(r: MyTask) { this.router.navigate(['/tasks', r.task.id]); }
}
