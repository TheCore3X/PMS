import { Injectable, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { tap } from 'rxjs';
import { AuthApi } from '../api/api.services';
import { CurrentUser, LoginResponse } from '../models';

const STORAGE_KEY = 'pms.session';

interface Session { token: string; expiresAt: string; user: CurrentUser; }

/**
 * Holds the session in a signal so templates, guards and the permission directive react to
 * login/logout instantly. Token is kept in sessionStorage (cleared when the tab closes).
 * UI checks are a convenience only — the API enforces every permission again.
 */
@Injectable({ providedIn: 'root' })
export class AuthService {
  private api = inject(AuthApi);
  private router = inject(Router);
  private session = signal<Session | null>(this.restore());

  readonly user = computed(() => this.session()?.user ?? null);
  readonly isLoggedIn = computed(() => this.session() !== null);
  readonly token = computed(() => this.session()?.token ?? null);

  login(userName: string, password: string) {
    return this.api.login(userName, password).pipe(tap(r => this.store(r)));
  }

  logout(returnUrl?: string) {
    this.session.set(null);
    sessionStorage.removeItem(STORAGE_KEY);
    this.router.navigate(['/login'], { queryParams: returnUrl ? { returnUrl } : undefined });
  }

  hasPermission(...perms: string[]): boolean {
    const p = this.user()?.permissions ?? [];
    return perms.every(x => p.includes(x));
  }

  hasAnyPermission(...perms: string[]): boolean {
    const p = this.user()?.permissions ?? [];
    return perms.some(x => p.includes(x));
  }

  hasRole(role: string): boolean {
    return this.user()?.roles.includes(role) ?? false;
  }

  /** Refreshes roles/permissions from the server (e.g. after an admin changed them). */
  refreshProfile() {
    return this.api.me().pipe(tap(user => {
      const s = this.session();
      if (s) this.persist({ ...s, user });
    }));
  }

  private store(r: LoginResponse) {
    this.persist({ token: r.accessToken, expiresAt: r.expiresAt, user: r.user });
  }

  private persist(s: Session) {
    this.session.set(s);
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(s));
  }

  private restore(): Session | null {
    try {
      const raw = sessionStorage.getItem(STORAGE_KEY);
      if (!raw) return null;
      const s = JSON.parse(raw) as Session;
      if (new Date(s.expiresAt).getTime() <= Date.now()) {
        sessionStorage.removeItem(STORAGE_KEY);
        return null;
      }
      return s;
    } catch {
      return null;
    }
  }
}
