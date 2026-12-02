import { Component, inject, signal } from '@angular/core';
import { FormBuilder, FormControl, ReactiveFormsModule, Validators } from '@angular/forms';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { MatButtonModule } from '@angular/material/button';
import { MatExpansionModule } from '@angular/material/expansion';
import { UsersApi } from '../../core/api/api.services';
import { AuthService } from '../../core/auth/auth.service';
import { NotifyService } from '../../core/notify.service';
import { ApiProblem, SYSTEM_ROLES, User } from '../../core/models';
import { LabelPipe, applyServerErrors, errorMessage } from '../../shared/shared';
import { STRONG_PASSWORD } from '../auth/change-password.dialog';

@Component({
  standalone: true,
  imports: [
    ReactiveFormsModule, MatDialogModule, MatFormFieldModule, MatInputModule, MatSelectModule, MatSlideToggleModule,
    MatButtonModule, MatExpansionModule, LabelPipe,
  ],
  template: `
    <h2 mat-dialog-title>{{ user ? 'Edit user' : 'New user' }}</h2>
    <form [formGroup]="form" (ngSubmit)="save()" novalidate>
      <mat-dialog-content>
        <div class="form-grid">
          <mat-form-field>
            <mat-label>User name</mat-label>
            <input matInput formControlName="userName" autocomplete="off" />
            <mat-error>{{ err('userName', 'User name') }}</mat-error>
          </mat-form-field>
          <mat-form-field>
            <mat-label>Full name</mat-label>
            <input matInput formControlName="fullName" />
            <mat-error>{{ err('fullName', 'Full name') }}</mat-error>
          </mat-form-field>
          <mat-form-field>
            <mat-label>Email</mat-label>
            <input matInput type="email" formControlName="email" />
            <mat-error>{{ err('email', 'Email') }}</mat-error>
          </mat-form-field>
          <mat-form-field>
            <mat-label>Department</mat-label>
            <input matInput formControlName="department" />
            <mat-error>{{ err('department', 'Department') }}</mat-error>
          </mat-form-field>
          <mat-form-field>
            <mat-label>Roles</mat-label>
            <mat-select formControlName="roles" multiple>
              @for (r of roles; track r) { <mat-option [value]="r">{{ r | label }}</mat-option> }
            </mat-select>
            <mat-error>{{ err('roles', 'Roles') }}</mat-error>
          </mat-form-field>
          @if (!user) {
            <mat-form-field>
              <mat-label>Initial password</mat-label>
              <input matInput type="password" formControlName="password" autocomplete="new-password" />
              <mat-error>{{ err('password', 'Password') }}</mat-error>
            </mat-form-field>
          } @else {
            <mat-slide-toggle formControlName="isActive" class="toggle">Active</mat-slide-toggle>
          }
        </div>

        @if (user) {
          <mat-expansion-panel class="reset">
            <mat-expansion-panel-header><mat-panel-title>Reset password</mat-panel-title></mat-expansion-panel-header>
            <div class="reset-row">
              <mat-form-field class="grow">
                <mat-label>New password</mat-label>
                <input matInput type="password" [formControl]="newPassword" autocomplete="new-password" />
                <mat-error>Use 8+ characters with upper-case, lower-case and a digit.</mat-error>
              </mat-form-field>
              <button mat-stroked-button type="button" (click)="resetPassword()" [disabled]="newPassword.invalid">Reset</button>
            </div>
          </mat-expansion-panel>
        }
        @if (formError()) { <div class="form-error" role="alert">{{ formError() }}</div> }
      </mat-dialog-content>
      <mat-dialog-actions align="end">
        <button mat-button type="button" mat-dialog-close>Cancel</button>
        <button mat-flat-button color="primary" [disabled]="busy()">{{ user ? 'Save' : 'Create' }}</button>
      </mat-dialog-actions>
    </form>
  `,
  styles: [`
    .toggle { align-self: center; }
    .reset { margin-top: 8px; }
    .reset-row { display: flex; gap: 12px; align-items: flex-start; }
    .grow { flex: 1; }
  `],
})
export class UserFormDialogComponent {
  user = inject<User | null>(MAT_DIALOG_DATA);
  private api = inject(UsersApi);
  private ref = inject(MatDialogRef<UserFormDialogComponent>);
  private notify = inject(NotifyService);
  private auth = inject(AuthService);
  roles = SYSTEM_ROLES;
  busy = signal(false);
  formError = signal<string | null>(null);

  form = inject(FormBuilder).group({
    userName: [this.user?.userName ?? '', [Validators.required, Validators.maxLength(100), Validators.pattern(/^[a-zA-Z0-9._-]+$/)]],
    fullName: [this.user?.fullName ?? '', [Validators.required, Validators.maxLength(200)]],
    email: [this.user?.email ?? '', [Validators.required, Validators.email, Validators.maxLength(256)]],
    department: [this.user?.department ?? '', Validators.maxLength(100)],
    roles: [this.user?.roles ?? ['Member'], Validators.required],
    password: ['', this.user ? [] : [Validators.required, Validators.pattern(STRONG_PASSWORD)]],
    isActive: [this.user?.isActive ?? true],
  });
  newPassword = new FormControl('', [Validators.required, Validators.pattern(STRONG_PASSWORD)]);

  constructor() {
    if (this.user) this.form.controls.userName.disable();
  }

  err(n: string, l: string) {
    const c = this.form.get(n);
    if (c?.hasError('pattern')) return n === 'password' ? 'Use 8+ characters with upper-case, lower-case and a digit.' : `${l} has invalid characters.`;
    return errorMessage(c, l);
  }

  save() {
    if (this.form.invalid) { this.form.markAllAsTouched(); return; }
    const v = this.form.getRawValue();
    const req = this.user
      ? this.api.update(this.user.id, {
          email: v.email, fullName: v.fullName, department: v.department || null, isActive: v.isActive,
          roles: v.roles, rowVersion: this.user.rowVersion,
        })
      : this.api.create({
          userName: v.userName, email: v.email, fullName: v.fullName, department: v.department || null,
          password: v.password, roles: v.roles,
        });
    this.busy.set(true);
    this.formError.set(null);
    req.subscribe({
      next: () => {
        this.notify.success(this.user ? 'User updated.' : 'User created.');
        if (this.user?.id === this.auth.user()?.id) this.auth.refreshProfile().subscribe();
        this.ref.close(true);
      },
      error: (p: ApiProblem) => {
        this.busy.set(false);
        this.formError.set(applyServerErrors(this.form, p).join(' ') || (p.status === 409 || p.status === 422 ? p.detail ?? null : null));
      },
    });
  }

  resetPassword() {
    this.api.resetPassword(this.user!.id, this.newPassword.value!).subscribe(() => {
      this.notify.success('Password reset.');
      this.newPassword.reset();
    });
  }
}
