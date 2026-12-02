import { Component, computed, inject, viewChild } from '@angular/core';
import { BreakpointObserver } from '@angular/cdk/layout';
import { toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { filter, map } from 'rxjs';
import { MatSidenav, MatSidenavModule } from '@angular/material/sidenav';
import { MatToolbarModule } from '@angular/material/toolbar';
import { MatListModule } from '@angular/material/list';
import { MatIconModule } from '@angular/material/icon';
import { MatButtonModule } from '@angular/material/button';
import { MatMenuModule } from '@angular/material/menu';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatDialog } from '@angular/material/dialog';
import { AuthService } from '../core/auth/auth.service';
import { LoadingService } from '../core/loading.service';
import { Perm } from '../core/models';
import { CanDirective } from '../shared/shared';
import { ChangePasswordDialogComponent } from '../features/auth/change-password.dialog';

@Component({
  selector: 'app-shell',
  standalone: true,
  imports: [
    RouterOutlet, RouterLink, RouterLinkActive, MatSidenavModule, MatToolbarModule, MatListModule,
    MatIconModule, MatButtonModule, MatMenuModule, MatProgressBarModule, CanDirective,
  ],
  template: `
    <mat-sidenav-container class="shell">
      <mat-sidenav #nav [mode]="isMobile() ? 'over' : 'side'" [opened]="!isMobile()" class="sidenav">
        <div class="brand"><mat-icon>dashboard_customize</mat-icon><span>PMS</span></div>
        <mat-nav-list>
          <a mat-list-item *appCan="perm.DashboardView" routerLink="/dashboard" routerLinkActive="active">
            <mat-icon matListItemIcon>space_dashboard</mat-icon><span matListItemTitle>Dashboard</span></a>
          <a mat-list-item *appCan="perm.ProjectsView" routerLink="/projects" routerLinkActive="active">
            <mat-icon matListItemIcon>folder</mat-icon><span matListItemTitle>Projects</span></a>
          <a mat-list-item *appCan="perm.ProjectsView" routerLink="/tasks" routerLinkActive="active">
            <mat-icon matListItemIcon>task_alt</mat-icon><span matListItemTitle>My Tasks</span></a>
          <a mat-list-item *appCan="perm.UsersManage" routerLink="/users" routerLinkActive="active"
             [routerLinkActiveOptions]="{ exact: true }">
            <mat-icon matListItemIcon>group</mat-icon><span matListItemTitle>Users</span></a>
          <a mat-list-item *appCan="perm.UsersManage" routerLink="/users/roles" routerLinkActive="active">
            <mat-icon matListItemIcon>admin_panel_settings</mat-icon><span matListItemTitle>Roles</span></a>
        </mat-nav-list>
      </mat-sidenav>

      <mat-sidenav-content>
        <mat-toolbar class="topbar">
          @if (isMobile()) {
            <button mat-icon-button (click)="nav.toggle()" aria-label="Toggle menu"><mat-icon>menu</mat-icon></button>
          }
          <span class="title">Project Management System</span>
          <span class="spacer"></span>
          @if (auth.user(); as u) {
            <button mat-button [matMenuTriggerFor]="menu" class="user-btn">
              <mat-icon>account_circle</mat-icon>
              <span class="hide-sm">{{ u.fullName }}</span>
            </button>
            <mat-menu #menu="matMenu">
              <div class="menu-head">
                <div><strong>{{ u.fullName }}</strong></div>
                <div class="muted small">{{ u.roles.join(', ') }}</div>
              </div>
              <button mat-menu-item (click)="changePassword()"><mat-icon>key</mat-icon>Change password</button>
              <button mat-menu-item (click)="auth.logout()"><mat-icon>logout</mat-icon>Sign out</button>
            </mat-menu>
          }
        </mat-toolbar>
        @if (loading.busy()) { <mat-progress-bar mode="indeterminate" class="global-progress" /> }
        <main class="content"><router-outlet /></main>
      </mat-sidenav-content>
    </mat-sidenav-container>
  `,
  styles: [`
    .shell { height: 100vh; }
    .sidenav { width: 230px; border-right: 1px solid var(--border); }
    .brand { display: flex; align-items: center; gap: 8px; padding: 18px 20px; font-weight: 600; font-size: 20px; color: var(--primary); }
    .topbar { position: sticky; top: 0; z-index: 3; background: var(--surface); border-bottom: 1px solid var(--border); }
    .title { font-size: 17px; font-weight: 500; }
    .spacer { flex: 1; }
    .content { padding: 24px; max-width: 1400px; margin: 0 auto; }
    .global-progress { position: sticky; top: 64px; z-index: 3; }
    .active { background: var(--primary-weak) !important; }
    .menu-head { padding: 8px 16px 12px; }
    @media (max-width: 600px) { .content { padding: 12px; } .hide-sm { display: none; } .title { font-size: 15px; } }
  `],
})
export class ShellComponent {
  auth = inject(AuthService);
  loading = inject(LoadingService);
  private dialog = inject(MatDialog);
  perm = Perm;
  private nav = viewChild.required<MatSidenav>('nav');

  isMobile = toSignal(inject(BreakpointObserver).observe('(max-width: 959px)').pipe(map(r => r.matches)), { initialValue: false });

  constructor() {
    // Close the overlay menu after navigating on small screens.
    inject(Router).events.pipe(filter(e => e instanceof NavigationEnd)).subscribe(() => {
      if (this.isMobile()) this.nav().close();
    });
  }

  changePassword() { this.dialog.open(ChangePasswordDialogComponent, { width: '420px' }); }
}
