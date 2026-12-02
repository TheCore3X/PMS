import { AfterViewInit, Component, DestroyRef, inject, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { DatePipe } from '@angular/common';
import { FormBuilder, ReactiveFormsModule } from '@angular/forms';
import { Subject, catchError, debounceTime, merge, of, startWith, switchMap, tap } from 'rxjs';
import { MatTableModule } from '@angular/material/table';
import { MatSort, MatSortModule } from '@angular/material/sort';
import { MatPaginator, MatPaginatorModule } from '@angular/material/paginator';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatDialog } from '@angular/material/dialog';
import { UsersApi } from '../../core/api/api.services';
import { SYSTEM_ROLES, User } from '../../core/models';
import { LabelPipe } from '../../shared/shared';
import { UserFormDialogComponent } from './user-form.dialog';

@Component({
  standalone: true,
  imports: [
    ReactiveFormsModule, DatePipe, MatTableModule, MatSortModule, MatPaginatorModule, MatFormFieldModule, MatInputModule,
    MatSelectModule, MatButtonModule, MatIconModule, LabelPipe,
  ],
  template: `
    <div class="page-head">
      <h1>Users</h1>
      <button mat-flat-button color="primary" (click)="openForm()"><mat-icon>person_add</mat-icon> New user</button>
    </div>

    <form class="filters" [formGroup]="filters">
      <mat-form-field class="grow">
        <mat-label>Search name, user name or email</mat-label>
        <input matInput formControlName="search" />
        <mat-icon matSuffix>search</mat-icon>
      </mat-form-field>
      <mat-form-field>
        <mat-label>Role</mat-label>
        <mat-select formControlName="role">
          <mat-option [value]="null">All</mat-option>
          @for (r of roles; track r) { <mat-option [value]="r">{{ r | label }}</mat-option> }
        </mat-select>
      </mat-form-field>
      <mat-form-field>
        <mat-label>State</mat-label>
        <mat-select formControlName="isActive">
          <mat-option [value]="null">All</mat-option>
          <mat-option [value]="true">Active</mat-option>
          <mat-option [value]="false">Inactive</mat-option>
        </mat-select>
      </mat-form-field>
    </form>

    <div class="table-wrap mat-elevation-z1">
      <table mat-table [dataSource]="rows()" matSort matSortActive="fullName" matSortDirection="asc" matSortDisableClear>
        <ng-container matColumnDef="fullName">
          <th mat-header-cell *matHeaderCellDef mat-sort-header>Name</th>
          <td mat-cell *matCellDef="let u">{{ u.fullName }}<div class="small muted">{{ u.userName }}</div></td>
        </ng-container>
        <ng-container matColumnDef="email">
          <th mat-header-cell *matHeaderCellDef mat-sort-header>Email</th>
          <td mat-cell *matCellDef="let u">{{ u.email }}</td>
        </ng-container>
        <ng-container matColumnDef="department">
          <th mat-header-cell *matHeaderCellDef mat-sort-header>Department</th>
          <td mat-cell *matCellDef="let u">{{ u.department ?? '—' }}</td>
        </ng-container>
        <ng-container matColumnDef="roles">
          <th mat-header-cell *matHeaderCellDef>Roles</th>
          <td mat-cell *matCellDef="let u">
            @for (r of u.roles; track r) { <span class="chip c-blue role">{{ r | label }}</span> }
          </td>
        </ng-container>
        <ng-container matColumnDef="state">
          <th mat-header-cell *matHeaderCellDef>State</th>
          <td mat-cell *matCellDef="let u"><span class="chip" [class.c-green]="u.isActive" [class.c-grey]="!u.isActive">{{ u.isActive ? 'Active' : 'Inactive' }}</span></td>
        </ng-container>
        <ng-container matColumnDef="createdDate">
          <th mat-header-cell *matHeaderCellDef mat-sort-header>Created</th>
          <td mat-cell *matCellDef="let u">{{ u.createdDate + 'Z' | date: 'mediumDate' }}</td>
        </ng-container>
        <tr mat-header-row *matHeaderRowDef="columns"></tr>
        <tr mat-row *matRowDef="let row; columns: columns" class="clickable" (click)="openForm(row)"></tr>
        <tr class="mat-row" *matNoDataRow><td class="mat-cell empty" [attr.colspan]="columns.length">No users found.</td></tr>
      </table>
      <mat-paginator [length]="total()" [pageSize]="20" [pageSizeOptions]="[10, 20, 50]" showFirstLastButtons />
    </div>
  `,
  styles: [`.role { margin-right: 4px; }`],
})
export class UserListComponent implements AfterViewInit {
  private api = inject(UsersApi);
  private dialog = inject(MatDialog);
  private destroyRef = inject(DestroyRef);
  roles = SYSTEM_ROLES;
  columns = ['fullName', 'email', 'department', 'roles', 'state', 'createdDate'];
  rows = signal<User[]>([]);
  total = signal(0);
  private refresh$ = new Subject<void>();
  sort = viewChild.required(MatSort);
  paginator = viewChild.required(MatPaginator);

  filters = inject(FormBuilder).group({ search: [''], role: [null as string | null], isActive: [null as boolean | null] });

  ngAfterViewInit() {
    const sort = this.sort(), paginator = this.paginator();
    sort.sortChange.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => paginator.firstPage());
    merge(sort.sortChange, paginator.page, this.refresh$, this.filters.valueChanges.pipe(debounceTime(300), tap(() => paginator.firstPage())))
      .pipe(
        startWith(null),
        switchMap(() => {
          const f = this.filters.getRawValue();
          return this.api.list({
            page: paginator.pageIndex + 1, pageSize: paginator.pageSize, sortBy: sort.active, sortDir: sort.direction,
            search: f.search, role: f.role, isActive: f.isActive,
          }).pipe(catchError(() => of(null)));
        }),
        takeUntilDestroyed(this.destroyRef),
      ).subscribe(r => { this.rows.set(r?.items ?? []); this.total.set(r?.totalCount ?? 0); });
  }

  openForm(user?: User) {
    this.dialog.open(UserFormDialogComponent, { width: '560px', data: user ?? null })
      .afterClosed().subscribe(saved => saved && this.refresh$.next());
  }
}
