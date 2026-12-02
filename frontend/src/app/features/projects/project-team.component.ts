import { Component, computed, effect, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormBuilder, FormControl, ReactiveFormsModule, Validators } from '@angular/forms';
import { debounceTime, distinctUntilChanged, filter, switchMap } from 'rxjs';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatTableModule } from '@angular/material/table';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { MatAutocompleteModule } from '@angular/material/autocomplete';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { MatTooltipModule } from '@angular/material/tooltip';
import { MatCardModule } from '@angular/material/card';
import { MatDialog } from '@angular/material/dialog';
import { ProjectsApi, UsersApi } from '../../core/api/api.services';
import { NotifyService } from '../../core/notify.service';
import { ApiProblem, ProjectMember, TEAM_ROLES, TeamRole, UserLookup } from '../../core/models';
import { LabelPipe } from '../../shared/shared';
import { ConfirmDialogComponent, ConfirmData } from '../../shared/confirm-dialog.component';
import { ProjectStore } from './project-store';

@Component({
  standalone: true,
  imports: [
    ReactiveFormsModule, DatePipe, MatTableModule, MatFormFieldModule, MatInputModule, MatSelectModule, MatAutocompleteModule,
    MatButtonModule, MatIconModule, MatSlideToggleModule, MatTooltipModule, MatCardModule, LabelPipe,
  ],
  template: `
    @if (canManage()) {
      <mat-card class="pad add-card">
        <form class="filters" [formGroup]="addForm" (ngSubmit)="add()">
          <mat-form-field class="grow">
            <mat-label>Add member</mat-label>
            <input matInput [formControl]="userSearch" [matAutocomplete]="auto" placeholder="Search by name, user name or email" />
            <mat-autocomplete #auto="matAutocomplete" [displayWith]="display" (optionSelected)="addForm.controls.userId.setValue($event.option.value.id)">
              @for (u of candidates(); track u.id) {
                <mat-option [value]="u">{{ u.fullName }} <span class="muted small">· {{ u.userName }}</span></mat-option>
              }
            </mat-autocomplete>
          </mat-form-field>
          <mat-form-field>
            <mat-label>Team role</mat-label>
            <mat-select formControlName="teamRole">
              @for (r of roles; track r) { <mat-option [value]="r">{{ r | label }}</mat-option> }
            </mat-select>
          </mat-form-field>
          <button mat-flat-button color="primary" [disabled]="!addForm.valid"><mat-icon>person_add</mat-icon> Add</button>
        </form>
      </mat-card>
    }

    <div class="toolbar-row">
      <mat-slide-toggle [checked]="includeInactive()" (change)="includeInactive.set($event.checked)">Show former members</mat-slide-toggle>
    </div>

    <div class="table-wrap mat-elevation-z1">
      <table mat-table [dataSource]="members()">
        <ng-container matColumnDef="name">
          <th mat-header-cell *matHeaderCellDef>Member</th>
          <td mat-cell *matCellDef="let m">{{ m.fullName }}<div class="small muted">{{ m.email }}</div></td>
        </ng-container>
        <ng-container matColumnDef="role">
          <th mat-header-cell *matHeaderCellDef>Team role</th>
          <td mat-cell *matCellDef="let m">
            @if (canManage()) {
              <mat-select class="inline-select" [value]="m.teamRole" (selectionChange)="update(m, $event.value, m.isActive)" aria-label="Team role">
                @for (r of roles; track r) { <mat-option [value]="r">{{ r | label }}</mat-option> }
              </mat-select>
            } @else { {{ m.teamRole | label }} }
          </td>
        </ng-container>
        <ng-container matColumnDef="tasks">
          <th mat-header-cell *matHeaderCellDef>Open tasks</th>
          <td mat-cell *matCellDef="let m">{{ m.openTaskCount }}</td>
        </ng-container>
        <ng-container matColumnDef="assigned">
          <th mat-header-cell *matHeaderCellDef>Assigned</th>
          <td mat-cell *matCellDef="let m">
            {{ m.assignedDate + 'Z' | date: 'mediumDate' }}
            @if (m.removedDate) { <div class="small muted">removed {{ m.removedDate + 'Z' | date: 'mediumDate' }}</div> }
          </td>
        </ng-container>
        <ng-container matColumnDef="active">
          <th mat-header-cell *matHeaderCellDef>Active</th>
          <td mat-cell *matCellDef="let m">
            @if (canManage()) {
              <mat-slide-toggle [checked]="m.isActive" (change)="m.isActive ? remove(m) : update(m, m.teamRole, true)"
                                [attr.aria-label]="'Active: ' + m.fullName" />
            } @else { {{ m.isActive ? 'Yes' : 'No' }} }
          </td>
        </ng-container>
        <tr mat-header-row *matHeaderRowDef="columns"></tr>
        <tr mat-row *matRowDef="let row; columns: columns" [class.inactive]="!row.isActive"></tr>
        <tr class="mat-row" *matNoDataRow><td class="mat-cell empty" [attr.colspan]="columns.length">No team members yet.</td></tr>
      </table>
    </div>
  `,
  styles: [`
    .add-card { margin-bottom: 16px; }
    .add-card .filters { margin: 0; }
    .toolbar-row { margin-bottom: 12px; }
    .inline-select { width: 130px; }
    .inactive td { color: var(--muted); }
  `],
})
export class ProjectTeamComponent {
  private store = inject(ProjectStore);
  private api = inject(ProjectsApi);
  private usersApi = inject(UsersApi);
  private notify = inject(NotifyService);
  private dialog = inject(MatDialog);

  roles = TEAM_ROLES;
  columns = ['name', 'role', 'tasks', 'assigned', 'active'];
  members = signal<ProjectMember[]>([]);
  includeInactive = signal(false);
  candidates = signal<UserLookup[]>([]);
  canManage = computed(() => {
    const p = this.store.project();
    return !!p?.canManage && p.status !== 'Completed' && p.status !== 'Cancelled';
  });
  private projectId = computed(() => this.store.project()?.id);

  userSearch = new FormControl<string | UserLookup>('');
  addForm = inject(FormBuilder).group({
    userId: [null as number | null, Validators.required],
    teamRole: ['Developer' as TeamRole, Validators.required],
  });

  display = (u: UserLookup | string | null) => (u && typeof u === 'object' ? u.fullName : u ?? '');

  constructor() {
    effect(() => {
      const id = this.projectId();
      const inactive = this.includeInactive();
      if (id) this.load(id, inactive);
    }, { allowSignalWrites: true });

    this.userSearch.valueChanges.pipe(
      filter(v => typeof v === 'string'),
      debounceTime(250), distinctUntilChanged(),
      switchMap(v => { this.addForm.controls.userId.setValue(null); return this.usersApi.lookup(v as string); }),
      takeUntilDestroyed(),
    ).subscribe(list => {
      const existing = new Set(this.members().filter(m => m.isActive).map(m => m.userId));
      this.candidates.set(list.filter(u => !existing.has(u.id)));
    });
  }

  private load(id = this.projectId()!, inactive = this.includeInactive()) {
    this.api.members(id, inactive).subscribe(m => this.members.set(m));
  }

  add() {
    const v = this.addForm.getRawValue();
    this.api.addMember(this.projectId()!, v.userId!, v.teamRole!).subscribe(m => {
      this.notify.success(`${m.fullName} added to the team.`);
      this.userSearch.setValue('');
      this.addForm.reset({ userId: null, teamRole: 'Developer' });
      this.load();
      this.store.reload();
    });
  }

  update(m: ProjectMember, teamRole: TeamRole, isActive: boolean) {
    this.api.updateMember(this.projectId()!, m.userId, teamRole, isActive).subscribe({
      next: () => { this.notify.success('Member updated.'); this.load(); this.store.reload(); },
      error: () => this.load(),
    });
  }

  remove(m: ProjectMember, unassignTasks = false) {
    this.api.removeMember(this.projectId()!, m.userId, unassignTasks).subscribe({
      next: () => { this.notify.success(`${m.fullName} removed from the team.`); this.load(); this.store.reload(); },
      error: (p: ApiProblem) => {
        this.load();
        if (p.code !== 'member_has_open_tasks') return;
        this.dialog.open<ConfirmDialogComponent, ConfirmData>(ConfirmDialogComponent, {
          data: {
            title: 'Member has open tasks', danger: true, confirmText: 'Unassign & remove',
            message: `${m.fullName} has ${m.openTaskCount} open task(s). Remove anyway and leave those tasks unassigned?`,
          },
        }).afterClosed().subscribe(ok => ok && this.remove(m, true));
      },
    });
  }
}
