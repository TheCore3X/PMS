import { Component, OnInit, inject, input, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { MatCardModule } from '@angular/material/card';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { MatDatepickerModule } from '@angular/material/datepicker';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { ProjectInput, ProjectsApi, UsersApi } from '../../core/api/api.services';
import { AuthService } from '../../core/auth/auth.service';
import { NotifyService } from '../../core/notify.service';
import { ApiProblem, PRIORITIES, Priority, ProjectDetails, UserLookup } from '../../core/models';
import { applyServerErrors, dateRangeValidator, errorMessage, fromIsoDate, toIsoDate } from '../../shared/shared';

@Component({
  standalone: true,
  imports: [
    ReactiveFormsModule, RouterLink, MatCardModule, MatFormFieldModule, MatInputModule, MatSelectModule,
    MatDatepickerModule, MatButtonModule, MatIconModule,
  ],
  template: `
    <div class="page-head">
      <div>
        <a mat-button [routerLink]="id() ? ['/projects', id()] : ['/projects']"><mat-icon>arrow_back</mat-icon> Back</a>
        <h1>{{ id() ? 'Edit project' : 'New project' }}</h1>
      </div>
    </div>

    <mat-card class="form-card">
      <form [formGroup]="form" (ngSubmit)="save()" novalidate>
        <div class="form-grid">
          <mat-form-field>
            <mat-label>Project code</mat-label>
            <input matInput formControlName="projectCode" maxlength="20" style="text-transform: uppercase" />
            <mat-hint>Unique, e.g. CRM-2026. Cannot be changed later.</mat-hint>
            <mat-error>{{ err('projectCode', 'Project code') }}</mat-error>
          </mat-form-field>

          <mat-form-field>
            <mat-label>Project name</mat-label>
            <input matInput formControlName="projectName" maxlength="200" />
            <mat-error>{{ err('projectName', 'Project name') }}</mat-error>
          </mat-form-field>

          <mat-form-field class="span-2">
            <mat-label>Description</mat-label>
            <textarea matInput formControlName="description" rows="4" maxlength="4000"></textarea>
            <mat-hint align="end">{{ form.controls.description.value?.length ?? 0 }}/4000</mat-hint>
            <mat-error>{{ err('description', 'Description') }}</mat-error>
          </mat-form-field>

          <mat-form-field>
            <mat-label>Start date</mat-label>
            <input matInput [matDatepicker]="sd" formControlName="startDate" />
            <mat-datepicker-toggle matIconSuffix [for]="sd" />
            <mat-datepicker #sd />
            <mat-error>{{ err('startDate', 'Start date') }}</mat-error>
          </mat-form-field>

          <mat-form-field>
            <mat-label>End date</mat-label>
            <input matInput [matDatepicker]="ed" formControlName="endDate" [min]="form.controls.startDate.value" />
            <mat-datepicker-toggle matIconSuffix [for]="ed" />
            <mat-datepicker #ed />
            <mat-error>{{ err('endDate', 'End date') }}</mat-error>
          </mat-form-field>

          <mat-form-field>
            <mat-label>Priority</mat-label>
            <mat-select formControlName="priority">
              @for (p of priorities; track p) { <mat-option [value]="p">{{ p }}</mat-option> }
            </mat-select>
          </mat-form-field>

          <mat-form-field>
            <mat-label>Project manager</mat-label>
            <mat-select formControlName="projectManagerId">
              @for (u of managers(); track u.id) { <mat-option [value]="u.id">{{ u.fullName }} ({{ u.userName }})</mat-option> }
            </mat-select>
            @if (!isAdmin) { <mat-hint>Only administrators can assign another manager.</mat-hint> }
            <mat-error>{{ err('projectManagerId', 'Project manager') }}</mat-error>
          </mat-form-field>
        </div>

        @if (formError()) { <div class="form-error" role="alert">{{ formError() }}</div> }

        <div class="actions">
          <a mat-button [routerLink]="id() ? ['/projects', id()] : ['/projects']">Cancel</a>
          <button mat-flat-button color="primary" [disabled]="busy()">{{ id() ? 'Save changes' : 'Create project' }}</button>
        </div>
      </form>
    </mat-card>
  `,
  styles: [`.form-card { max-width: 900px; padding: 8px 8px 0; }`],
})
export class ProjectFormComponent implements OnInit {
  private api = inject(ProjectsApi);
  private usersApi = inject(UsersApi);
  private router = inject(Router);
  private notify = inject(NotifyService);
  private auth = inject(AuthService);

  /** Bound from the route (:id) thanks to withComponentInputBinding(). */
  id = input<string>();
  isAdmin = this.auth.hasRole('Admin');
  priorities = PRIORITIES;
  managers = signal<UserLookup[]>([]);
  busy = signal(false);
  formError = signal<string | null>(null);
  private rowVersion = '';

  form = inject(FormBuilder).group({
    projectCode: ['', [Validators.required, Validators.maxLength(20), Validators.pattern(/^[A-Za-z0-9][A-Za-z0-9\-_]*$/)]],
    projectName: ['', [Validators.required, Validators.maxLength(200)]],
    description: ['' as string | null, [Validators.maxLength(4000)]],
    startDate: [new Date() as Date | null, Validators.required],
    endDate: [null as Date | null],
    priority: ['Medium' as Priority, Validators.required],
    projectManagerId: [null as number | null, Validators.required],
  }, { validators: dateRangeValidator('startDate', 'endDate') });

  ngOnInit() {
    const me = this.auth.user()!;
    this.usersApi.lookup(null, 'ProjectManager,Admin', 50).subscribe(list => this.managers.set(list));
    if (!this.isAdmin) this.form.controls.projectManagerId.disable();

    if (this.id()) {
      this.form.controls.projectCode.disable();
      this.api.get(+this.id()!).subscribe(p => this.patch(p));
    } else {
      this.form.controls.projectManagerId.setValue(me.id);
    }
  }

  private patch(p: ProjectDetails) {
    this.rowVersion = p.rowVersion;
    this.form.patchValue({
      projectCode: p.projectCode, projectName: p.projectName, description: p.description,
      startDate: fromIsoDate(p.startDate), endDate: fromIsoDate(p.endDate),
      priority: p.priority, projectManagerId: p.projectManager.id,
    });
    // Make sure the current PM is selectable even if the lookup didn't return them.
    if (!this.managers().some(m => m.id === p.projectManager.id)) {
      this.managers.update(list => [...list, { ...p.projectManager, email: '' }]);
    }
  }

  err(name: string, label: string) {
    const c = this.form.get(name);
    if (c?.hasError('pattern')) return 'Use letters, digits, "-" or "_" only.';
    return errorMessage(c, label);
  }

  save() {
    if (this.form.invalid) { this.form.markAllAsTouched(); return; }
    const v = this.form.getRawValue();
    const body: ProjectInput = {
      projectCode: v.projectCode!, projectName: v.projectName!.trim(), description: v.description || null,
      startDate: toIsoDate(v.startDate)!, endDate: toIsoDate(v.endDate), priority: v.priority!,
      projectManagerId: v.projectManagerId!, rowVersion: this.rowVersion,
    };
    this.busy.set(true);
    this.formError.set(null);
    const req = this.id() ? this.api.update(+this.id()!, body) : this.api.create(body);
    req.subscribe({
      next: p => {
        this.notify.success(this.id() ? 'Project updated.' : 'Project created.');
        this.router.navigate(['/projects', p.id]);
      },
      error: (p: ApiProblem) => {
        this.busy.set(false);
        if (p.status === 409 && p.code === 'concurrency') {
          this.formError.set('Someone else changed this project while you were editing. The form now shows the latest version — re-apply your changes and save again.');
          this.api.get(+this.id()!).subscribe(x => this.patch(x));
          return;
        }
        const rest = applyServerErrors(this.form, p);
        this.formError.set(rest.join(' ') || (p.status === 409 ? p.detail ?? null : null));
      },
    });
  }
}
