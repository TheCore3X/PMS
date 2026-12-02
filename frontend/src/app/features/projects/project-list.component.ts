import { AfterViewInit, Component, DestroyRef, inject, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { DatePipe, DecimalPipe } from '@angular/common';
import { FormBuilder, ReactiveFormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { catchError, debounceTime, distinctUntilChanged, merge, of, startWith, switchMap, tap } from 'rxjs';
import { MatTableModule } from '@angular/material/table';
import { MatSort, MatSortModule } from '@angular/material/sort';
import { MatPaginator, MatPaginatorModule } from '@angular/material/paginator';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { ProjectsApi } from '../../core/api/api.services';
import { PRIORITIES, PROJECT_STATUSES, Perm, ProjectListItem } from '../../core/models';
import { CanDirective, ChipComponent, LabelPipe } from '../../shared/shared';

@Component({
  standalone: true,
  imports: [
    ReactiveFormsModule, RouterLink, DatePipe, DecimalPipe, MatTableModule, MatSortModule, MatPaginatorModule,
    MatFormFieldModule, MatInputModule, MatSelectModule, MatButtonModule, MatIconModule, MatProgressBarModule,
    MatSlideToggleModule, ChipComponent, LabelPipe, CanDirective,
  ],
  template: `
    <div class="page-head">
      <h1>Projects</h1>
      <a mat-flat-button color="primary" *appCan="perm.ProjectsCreate" routerLink="/projects/new">
        <mat-icon>add</mat-icon> New project
      </a>
    </div>

    <form class="filters" [formGroup]="filters">
      <mat-form-field class="grow">
        <mat-label>Search code or name</mat-label>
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
      <mat-slide-toggle formControlName="mine">Only mine</mat-slide-toggle>
    </form>

    <div class="table-wrap mat-elevation-z1">
      <table mat-table [dataSource]="rows()" matSort matSortActive="createdDate" matSortDirection="desc" matSortDisableClear>
        <ng-container matColumnDef="projectCode">
          <th mat-header-cell *matHeaderCellDef mat-sort-header>Code</th>
          <td mat-cell *matCellDef="let p"><strong>{{ p.projectCode }}</strong></td>
        </ng-container>
        <ng-container matColumnDef="projectName">
          <th mat-header-cell *matHeaderCellDef mat-sort-header>Name</th>
          <td mat-cell *matCellDef="let p">
            {{ p.projectName }}
            <div class="small muted">PM: {{ p.projectManager.fullName }} · {{ p.memberCount }} members</div>
          </td>
        </ng-container>
        <ng-container matColumnDef="status">
          <th mat-header-cell *matHeaderCellDef mat-sort-header>Status</th>
          <td mat-cell *matCellDef="let p"><app-chip [value]="p.status" /></td>
        </ng-container>
        <ng-container matColumnDef="priority">
          <th mat-header-cell *matHeaderCellDef mat-sort-header>Priority</th>
          <td mat-cell *matCellDef="let p"><app-chip [value]="p.priority" /></td>
        </ng-container>
        <ng-container matColumnDef="progress">
          <th mat-header-cell *matHeaderCellDef>Progress</th>
          <td mat-cell *matCellDef="let p" class="progress-cell">
            <mat-progress-bar mode="determinate" [value]="p.progress" />
            <span class="small muted">{{ p.progress | number: '1.0-0' }}% ({{ p.completedTaskCount }}/{{ p.taskCount }})</span>
          </td>
        </ng-container>
        <ng-container matColumnDef="startDate">
          <th mat-header-cell *matHeaderCellDef mat-sort-header>Start</th>
          <td mat-cell *matCellDef="let p">{{ p.startDate | date: 'mediumDate' }}</td>
        </ng-container>
        <ng-container matColumnDef="endDate">
          <th mat-header-cell *matHeaderCellDef mat-sort-header>End</th>
          <td mat-cell *matCellDef="let p">{{ p.endDate ? (p.endDate | date: 'mediumDate') : '—' }}</td>
        </ng-container>
        <ng-container matColumnDef="createdDate">
          <th mat-header-cell *matHeaderCellDef mat-sort-header>Created</th>
          <td mat-cell *matCellDef="let p">{{ p.createdDate + 'Z' | date: 'mediumDate' }}</td>
        </ng-container>

        <tr mat-header-row *matHeaderRowDef="columns; sticky: true"></tr>
        <tr mat-row *matRowDef="let row; columns: columns" class="clickable" (click)="open(row)"></tr>
        <tr class="mat-row" *matNoDataRow>
          <td class="mat-cell empty" [attr.colspan]="columns.length">{{ loading() ? 'Loading…' : 'No projects match the filters.' }}</td>
        </tr>
      </table>
      <mat-paginator [length]="total()" [pageSize]="10" [pageSizeOptions]="[10, 20, 50]" showFirstLastButtons />
    </div>
  `,
  styles: [`
    .progress-cell { min-width: 140px; }
    .progress-cell span { display: block; margin-top: 4px; }
  `],
})
export class ProjectListComponent implements AfterViewInit {
  private api = inject(ProjectsApi);
  private router = inject(Router);
  private destroyRef = inject(DestroyRef);
  perm = Perm;
  statuses = PROJECT_STATUSES;
  priorities = PRIORITIES;
  columns = ['projectCode', 'projectName', 'status', 'priority', 'progress', 'startDate', 'endDate', 'createdDate'];

  sort = viewChild.required(MatSort);
  paginator = viewChild.required(MatPaginator);

  rows = signal<ProjectListItem[]>([]);
  total = signal(0);
  loading = signal(true);

  filters = inject(FormBuilder).group({
    search: [''],
    status: [null as string | null],
    priority: [null as string | null],
    mine: [false],
  });

  ngAfterViewInit() {
    const sort = this.sort();
    const paginator = this.paginator();
    const filterChanges = this.filters.valueChanges.pipe(
      debounceTime(300), distinctUntilChanged((a, b) => JSON.stringify(a) === JSON.stringify(b)),
      tap(() => paginator.firstPage()));
    sort.sortChange.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => paginator.firstPage());

    // Server-side paging/sorting/filtering. switchMap cancels stale requests while the user types.
    merge(sort.sortChange, paginator.page, filterChanges).pipe(
      startWith({}),
      tap(() => this.loading.set(true)),
      switchMap(() => {
        const f = this.filters.getRawValue();
        return this.api.list({
          page: paginator.pageIndex + 1, pageSize: paginator.pageSize,
          sortBy: sort.active, sortDir: sort.direction,
          search: f.search, status: f.status, priority: f.priority, mine: f.mine || null,
        }).pipe(catchError(() => of(null)));
      }),
      takeUntilDestroyed(this.destroyRef),
    ).subscribe(res => {
      this.loading.set(false);
      this.rows.set(res?.items ?? []);
      this.total.set(res?.totalCount ?? 0);
    });
  }

  open(p: ProjectListItem) { this.router.navigate(['/projects', p.id]); }
}
