import { Component, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatButtonModule } from '@angular/material/button';
import { AuthApi } from '../../core/api/api.services';
import { NotifyService } from '../../core/notify.service';
import { ApiProblem } from '../../core/models';
import { applyServerErrors, errorMessage } from '../../shared/shared';

export const STRONG_PASSWORD = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d).{8,128}$/;

@Component({
  standalone: true,
  imports: [ReactiveFormsModule, MatDialogModule, MatFormFieldModule, MatInputModule, MatButtonModule],
  template: `
    <h2 mat-dialog-title>Change password</h2>
    <form [formGroup]="form" (ngSubmit)="save()">
      <mat-dialog-content>
        <mat-form-field class="full">
          <mat-label>Current password</mat-label>
          <input matInput type="password" formControlName="currentPassword" autocomplete="current-password" />
          <mat-error>{{ err('currentPassword', 'Current password') }}</mat-error>
        </mat-form-field>
        <mat-form-field class="full">
          <mat-label>New password</mat-label>
          <input matInput type="password" formControlName="newPassword" autocomplete="new-password" />
          <mat-hint>At least 8 characters with upper-case, lower-case and a digit.</mat-hint>
          <mat-error>{{ err('newPassword', 'New password') }}</mat-error>
        </mat-form-field>
        @if (formError()) { <div class="form-error">{{ formError() }}</div> }
      </mat-dialog-content>
      <mat-dialog-actions align="end">
        <button mat-button type="button" mat-dialog-close>Cancel</button>
        <button mat-flat-button color="primary" [disabled]="busy()">Change</button>
      </mat-dialog-actions>
    </form>
  `,
})
export class ChangePasswordDialogComponent {
  private api = inject(AuthApi);
  private ref = inject(MatDialogRef<ChangePasswordDialogComponent>);
  private notify = inject(NotifyService);
  busy = signal(false);
  formError = signal<string | null>(null);

  form = inject(FormBuilder).nonNullable.group({
    currentPassword: ['', Validators.required],
    newPassword: ['', [Validators.required, Validators.pattern(STRONG_PASSWORD)]],
  });

  err(n: string, l: string) {
    const c = this.form.get(n);
    return c?.hasError('pattern') ? 'Use 8+ characters with upper-case, lower-case and a digit.' : errorMessage(c, l);
  }

  save() {
    if (this.form.invalid) { this.form.markAllAsTouched(); return; }
    this.busy.set(true);
    const v = this.form.getRawValue();
    this.api.changePassword(v.currentPassword, v.newPassword).subscribe({
      next: () => { this.notify.success('Password changed.'); this.ref.close(true); },
      error: (p: ApiProblem) => { this.busy.set(false); this.formError.set(applyServerErrors(this.form, p).join(' ') || null); },
    });
  }
}
