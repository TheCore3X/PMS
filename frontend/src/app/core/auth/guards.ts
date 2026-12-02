import { inject } from '@angular/core';
import { CanActivateFn, CanMatchFn, Router } from '@angular/router';
import { AuthService } from './auth.service';
import { NotifyService } from '../notify.service';

export const authGuard: CanActivateFn = (_route, state) => {
  const auth = inject(AuthService);
  if (auth.isLoggedIn()) return true;
  return inject(Router).createUrlTree(['/login'], { queryParams: { returnUrl: state.url } });
};

export const guestGuard: CanActivateFn = () => {
  const auth = inject(AuthService);
  return auth.isLoggedIn() ? inject(Router).createUrlTree(['/dashboard']) : true;
};

/**
 * Route-level permission check: `canMatch: [permissionGuard]` with `data: { permissions: [...] }`.
 * canMatch also prevents the lazy chunk from being downloaded for users who cannot use it.
 */
export const permissionGuard: CanMatchFn = (route) => {
  const auth = inject(AuthService);
  const required = (route.data?.['permissions'] as string[] | undefined) ?? [];
  if (!auth.isLoggedIn()) return inject(Router).createUrlTree(['/login']);
  if (auth.hasPermission(...required)) return true;
  inject(NotifyService).error('You do not have access to that page.');
  return inject(Router).createUrlTree(['/dashboard']);
};
