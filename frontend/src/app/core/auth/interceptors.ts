import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { Router } from '@angular/router';
import { catchError, finalize, throwError } from 'rxjs';
import { AuthService } from './auth.service';
import { NotifyService } from '../notify.service';
import { LoadingService } from '../loading.service';
import { ApiProblem } from '../models';

/** Attaches the bearer token to API calls only (never to third-party URLs). */
export const authInterceptor: HttpInterceptorFn = (req, next) => {
  const token = inject(AuthService).token();
  if (token && req.url.startsWith('/api/')) {
    req = req.clone({ setHeaders: { Authorization: `Bearer ${token}` } });
  }
  return next(req);
};

/** Tracks in-flight requests for the global progress bar. */
export const loadingInterceptor: HttpInterceptorFn = (req, next) => {
  const loading = inject(LoadingService);
  loading.start();
  return next(req).pipe(finalize(() => loading.stop()));
};

/**
 * Central HTTP error handling:
 *  401 → session expired, go to login;  400 with field errors → left to the form;
 *  everything else → user-friendly snackbar built from the ProblemDetails body.
 * The error is re-thrown as an ApiProblem so components can react (e.g. reload on 409).
 */
export const errorInterceptor: HttpInterceptorFn = (req, next) => {
  const auth = inject(AuthService);
  const notify = inject(NotifyService);
  const router = inject(Router);

  return next(req).pipe(catchError((err: unknown) => {
    if (!(err instanceof HttpErrorResponse)) return throwError(() => err);
    const problem = toProblem(err);

    if (err.status === 401 && !req.url.endsWith('/auth/login')) {
      notify.error('Your session has expired. Please sign in again.');
      auth.logout(router.url);
    } else if (err.status === 400 && problem.errors) {
      notify.error('Please correct the highlighted fields.');
    } else if (err.status === 401) {
      // login failure: the login form shows the message itself
    } else {
      notify.error(problem.detail || problem.title || 'Something went wrong.');
    }
    return throwError(() => problem);
  }));
};

export function toProblem(err: HttpErrorResponse): ApiProblem {
  if (err.status === 0) return { status: 0, title: 'Network error', detail: 'Cannot reach the server. Check your connection.' };
  if (err.status === 429) return { status: 429, title: 'Too many requests', detail: 'Too many attempts. Please wait a minute and try again.' };
  const body = typeof err.error === 'object' && err.error ? err.error : {};
  return { status: err.status, title: body.title ?? err.statusText, detail: body.detail, code: body.code, errors: body.errors, traceId: body.traceId };
}
