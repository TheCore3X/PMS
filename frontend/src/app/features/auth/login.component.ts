import { Component, inject, input, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router } from '@angular/router';
import { MatCardModule } from '@angular/material/card';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { AuthService } from '../../core/auth/auth.service';
import { ApiProblem } from '../../core/models';
import { errorMessage } from '../../shared/shared';

@Component({
  standalone: true,
  imports: [ReactiveFormsModule, MatCardModule, MatFormFieldModule, MatInputModule, MatButtonModule, MatIconModule, MatProgressSpinnerModule],
  template: `
    <div class="login-page">
      <mat-card class="login-card">
        <div class="brand"><mat-icon>dashboard_customize</mat-icon> Project Management System</div>
        <p class="muted">Sign in to continue</p>

        <form [formGroup]="form" (ngSubmit)="submit()" novalidate>
          <mat-form-field class="full">
            <mat-label>User name</mat-label>
            <input matInput formControlName="userName" autocomplete="username" autofocus />
            <mat-icon matSuffix>person</mat-icon>
            <mat-error>{{ err('userName', 'User name') }}</mat-error>
          </mat-form-field>

          <mat-form-field class="full">
            <mat-label>Password</mat-label>
            <input matInput [type]="showPassword() ? 'text' : 'password'" formControlName="password" autocomplete="current-password" />
            <button mat-icon-button matSuffix type="button" (click)="showPassword.set(!showPassword())"
                    [attr.aria-label]="showPassword() ? 'Hide password' : 'Show password'">
              <mat-icon>{{ showPassword() ? 'visibility_off' : 'visibility' }}</mat-icon>
            </button>
            <mat-error>{{ err('password', 'Password') }}</mat-error>
          </mat-form-field>

          @if (error()) { <div class="form-error" role="alert">{{ error() }}</div> }

          <button mat-flat-button color="primary" class="full submit" [disabled]="busy()">
            @if (busy()) { <mat-spinner diameter="20" /> } @else { Sign in }
          </button>
        </form>

        <div class="demo muted small">
          Demo accounts (password <code>Passw0rd!</code>):
          <code>admin</code>, <code>sara.pm</code>, <code>lina.dev</code>
        </div>
      </mat-card>
    </div>
  `,
  styles: [`
    .login-page { min-height: 100vh; display: grid; place-items: center; padding: 16px;
      background: linear-gradient(135deg, var(--primary-weak), var(--bg)); }
    .login-card { width: 100%; max-width: 400px; padding: 28px; }
    .brand { display: flex; align-items: center; gap: 8px; font-size: 20px; font-weight: 600; color: var(--primary); }
    .submit { height: 44px; margin-top: 8px; }
    .submit mat-spinner { margin: 0 auto; }
    .demo { margin-top: 20px; line-height: 1.8; }
  `],
})
export class LoginComponent {
  private auth = inject(AuthService);
  private router = inject(Router);
  returnUrl = input<string>();

  busy = signal(false);
  error = signal<string | null>(null);
  showPassword = signal(false);

  form = inject(FormBuilder).nonNullable.group({
    userName: ['', [Validators.required, Validators.maxLength(100)]],
    password: ['', [Validators.required, Validators.maxLength(128)]],
  });

  err(name: string, label: string) { return errorMessage(this.form.get(name), label); }

  submit() {
    if (this.form.invalid) { this.form.markAllAsTouched(); return; }
    this.busy.set(true);
    this.error.set(null);
    const { userName, password } = this.form.getRawValue();
    this.auth.login(userName, password).subscribe({
      next: () => this.router.navigateByUrl(this.returnUrl() || '/dashboard'),
      error: (p: ApiProblem) => {
        this.busy.set(false);
        this.error.set(p.status === 401 ? 'Invalid user name or password.' : (p.detail ?? 'Sign in failed.'));
      },
    });
  }
}
