import { ErrorHandler, Injectable, NgZone, inject } from '@angular/core';
import { MatSnackBar } from '@angular/material/snack-bar';

@Injectable({ providedIn: 'root' })
export class NotifyService {
  private snack = inject(MatSnackBar);
  private zone = inject(NgZone);

  success(message: string) { this.open(message, 'snack-success', 3000); }
  error(message: string) { this.open(message, 'snack-error', 6000); }
  info(message: string) { this.open(message, 'snack-info', 4000); }

  private open(message: string, panelClass: string, duration: number) {
    this.zone.run(() => this.snack.open(message, 'Dismiss', { duration, panelClass, horizontalPosition: 'end', verticalPosition: 'bottom' }));
  }
}

/** Catches anything not handled elsewhere (template errors, unhandled promises) and tells the user. */
@Injectable()
export class GlobalErrorHandler implements ErrorHandler {
  private notify = inject(NotifyService);

  handleError(error: unknown): void {
    // HTTP failures were already reported by the error interceptor.
    if (error && typeof error === 'object' && 'status' in error) return;
    console.error(error);
    this.notify.error('An unexpected error occurred. Please try again.');
  }
}
