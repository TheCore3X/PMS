import { Component, effect, inject, input } from '@angular/core';
import { DatePipe, DecimalPipe } from '@angular/common';
import { Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { MatCardModule } from '@angular/material/card';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
import { MatTabsModule } from '@angular/material/tabs';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatTooltipModule } from '@angular/material/tooltip';
import { MatDialog } from '@angular/material/dialog';
import { ProjectsApi } from '../../core/api/api.services';
import { NotifyService } from '../../core/notify.service';
import { ApiProblem, Perm, ProjectStatus } from '../../core/models';
import { CanDirective, ChipComponent, LabelPipe } from '../../shared/shared';
import { ConfirmDialogComponent, ConfirmData } from '../../shared/confirm-dialog.component';
import { ProjectStore } from './project-store';

@Component({
  standalone: true,
  providers: [ProjectStore],
  imports: [
    RouterOutlet, RouterLink, RouterLinkActive, DatePipe, DecimalPipe, MatCardModule, MatButtonModule, MatIconModule,
    MatMenuModule, MatTabsModule, MatProgressBarModule, MatTooltipModule, ChipComponent, LabelPipe, CanDirective,
  ],
  template: `
    <a mat-button routerLink="/projects"><mat-icon>arrow_back</mat-icon> Projects</a>

    @if (store.notFound()) {
      <mat-card class="pad"><h2>Project not found</h2><p class="muted">It may have been deleted or you no longer have access.</p></mat-card>
    }

    @if (store.project(); as p) {
      <div class="page-head">
        <div>
          <div class="muted small">{{ p.projectCode }}</div>
          <h1 class="title">{{ p.projectName }}</h1>
          <div class="chips"><app-chip [value]="p.status" /><app-chip [value]="p.priority" /></div>
        </div>
        @if (p.canManage) {
          <div class="actions-top">
            @if (p.allowedTransitions.length) {
              <button mat-stroked-button [matMenuTriggerFor]="statusMenu"><mat-icon>swap_horiz</mat-icon> Change status</button>
              <mat-menu #statusMenu="matMenu">
                @for (s of p.allowedTransitions; track s) {
                  <button mat-menu-item (click)="changeStatus(s)">{{ s | label }}</button>
                }
              </mat-menu>
            }
            @if (p.status !== 'Completed' && p.status !== 'Cancelled') {
              <a mat-stroked-button [routerLink]="['/projects', p.id, 'edit']"><mat-icon>edit</mat-icon> Edit</a>
            }
            @if (p.status === 'Draft' || p.status === 'Planning' || p.status === 'Cancelled') {
              <button mat-icon-button color="warn" matTooltip="Delete project" (click)="remove()"><mat-icon>delete</mat-icon></button>
            }
          </div>
        }
      </div>

      <div class="summary">
        <mat-card class="pad">
          <div class="facts">
            <div><div class="muted small">Project manager</div>{{ p.projectManager.fullName }}</div>
            <div><div class="muted small">Start</div>{{ p.startDate | date: 'mediumDate' }}</div>
            <div><div class="muted small">End</div>{{ p.endDate ? (p.endDate | date: 'mediumDate') : '—' }}</div>
            <div><div class="muted small">Team</div>{{ p.memberCount }} active members</div>
            <div><div class="muted small">Last modified</div>{{ (p.modifiedDate ?? p.createdDate) + 'Z' | date: 'medium' }}</div>
          </div>
          @if (p.description) { <p class="desc">{{ p.description }}</p> }
        </mat-card>
        <mat-card class="pad progress-card">
          <div class="muted small">Progress</div>
          <div class="big">{{ p.progress | number: '1.0-1' }}%</div>
          <mat-progress-bar mode="determinate" [value]="p.progress" />
          <div class="small muted stats">
            <span>{{ p.completedTaskCount }}/{{ p.taskCount }} tasks done</span>
            @if (p.overdueTaskCount) { <span class="c-red-t">{{ p.overdueTaskCount }} overdue</span> }
          </div>
        </mat-card>
      </div>

      <nav mat-tab-nav-bar [tabPanel]="panel">
        <a mat-tab-link routerLink="tasks" routerLinkActive #t1="routerLinkActive" [active]="t1.isActive">Tasks</a>
        <a mat-tab-link routerLink="team" routerLinkActive #t2="routerLinkActive" [active]="t2.isActive">Team</a>
        <a mat-tab-link *appCan="perm.AuditView" routerLink="history" routerLinkActive #t3="routerLinkActive" [active]="t3.isActive">History</a>
      </nav>
      <mat-tab-nav-panel #panel><div class="tab-body"><router-outlet /></div></mat-tab-nav-panel>
    }
  `,
  styles: [`
    .title { margin: 2px 0 8px; }
    .chips { display: flex; gap: 6px; }
    .actions-top { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
    .summary { display: grid; grid-template-columns: 1fr 280px; gap: 16px; margin-bottom: 16px; }
    .facts { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 12px; }
    .desc { margin: 16px 0 0; white-space: pre-line; }
    .big { font-size: 32px; font-weight: 600; margin: 4px 0 10px; }
    .stats { display: flex; justify-content: space-between; margin-top: 8px; }
    .tab-body { padding-top: 16px; }
    @media (max-width: 800px) { .summary { grid-template-columns: 1fr; } }
  `],
})
export class ProjectDetailsComponent {
  store = inject(ProjectStore);
  private api = inject(ProjectsApi);
  private dialog = inject(MatDialog);
  private notify = inject(NotifyService);
  private router = inject(Router);
  perm = Perm;
  id = input.required<string>();

  constructor() {
    effect(() => this.store.load(+this.id()), { allowSignalWrites: true });
  }

  changeStatus(status: ProjectStatus) {
    const p = this.store.project()!;
    const needsReason = status === 'Cancelled' || status === 'OnHold';
    this.dialog.open<ConfirmDialogComponent, ConfirmData>(ConfirmDialogComponent, {
      width: '440px',
      data: {
        title: `Move to ${status.replace(/([a-z])([A-Z])/g, '$1 $2')}?`,
        message: status === 'Completed'
          ? 'All tasks must be done or cancelled. Completed projects become read-only.'
          : status === 'Cancelled' ? 'Cancelled projects become read-only.' : `The project will move from ${p.status} to ${status}.`,
        comment: needsReason ? 'required' : 'optional',
        danger: status === 'Cancelled',
        confirmText: 'Change status',
      },
    }).afterClosed().subscribe(res => {
      if (!res) return;
      this.api.changeStatus(p.id, status, p.rowVersion, res.comment).subscribe({
        next: updated => { this.store.set(updated); this.notify.success(`Project is now ${status}.`); },
        error: (e: ApiProblem) => { if (e.status === 409 || e.status === 422) this.store.reload(); },
      });
    });
  }

  remove() {
    const p = this.store.project()!;
    this.dialog.open<ConfirmDialogComponent, ConfirmData>(ConfirmDialogComponent, {
      data: { title: 'Delete project?', message: `${p.projectCode} and all its tasks will be removed from lists. History is kept.`, danger: true, confirmText: 'Delete' },
    }).afterClosed().subscribe(ok => {
      if (!ok) return;
      this.api.delete(p.id).subscribe(() => { this.notify.success('Project deleted.'); this.router.navigate(['/projects']); });
    });
  }
}
