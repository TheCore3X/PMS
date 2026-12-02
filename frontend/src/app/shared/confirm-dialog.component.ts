import { Component, inject } from '@angular/core';
import { FormControl, ReactiveFormsModule, Validators } from '@angular/forms';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';

export interface ConfirmData {
  title: string;
  message: string;
  confirmText?: string;
  danger?: boolean;
  /** Ask for an optional/required comment (stored in the audit log). */
  comment?: 'optional' | 'required';
}

/** Returns `false` when cancelled, otherwise `{ comment }`. */
@Component({
  standalone: true,
  imports: [MatDialogModule, MatButtonModule, MatFormFieldModule, MatInputModule, ReactiveFormsModule],
  template: `
    <h2 mat-dialog-title>{{ data.title }}</h2>
    <mat-dialog-content>
      <p>{{ data.message }}</p>
      @if (data.comment) {
        <mat-form-field class="full">
          <mat-label>Comment {{ data.comment === 'optional' ? '(optional)' : '' }}</mat-label>
          <textarea matInput rows="3" [formControl]="comment" maxlength="1000"></textarea>
          @if (comment.hasError('required')) { <mat-error>Please give a reason.</mat-error> }
        </mat-form-field>
      }
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button mat-button [mat-dialog-close]="false">Cancel</button>
      <button mat-flat-button [color]="data.danger ? 'warn' : 'primary'" (click)="confirm()">
        {{ data.confirmText ?? 'Confirm' }}
      </button>
    </mat-dialog-actions>
  `,
})
export class ConfirmDialogComponent {
  data = inject<ConfirmData>(MAT_DIALOG_DATA);
  private ref = inject(MatDialogRef<ConfirmDialogComponent>);
  comment = new FormControl('', this.data.comment === 'required' ? [Validators.required] : []);

  confirm() {
    if (this.comment.invalid) { this.comment.markAsTouched(); return; }
    this.ref.close({ comment: this.comment.value || null });
  }
}
