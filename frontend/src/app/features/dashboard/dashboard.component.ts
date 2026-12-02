import { Component, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { DatePipe, DecimalPipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { MatCardModule } from '@angular/material/card';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatButtonModule } from '@angular/material/button';
import { DashboardApi } from '../../core/api/api.services';
import { AuthService } from '../../core/auth/auth.service';
import { StatusCount } from '../../core/models';
import { ChipComponent, LabelPipe } from '../../shared/shared';

@Component({
  standalone: true,
  imports: [RouterLink, DatePipe, DecimalPipe, MatCardModule, MatIconModule, MatProgressBarModule, MatButtonModule, ChipComponent, LabelPipe],
  template: `
    <div class="page-head">
      <div>
        <h1>Dashboard</h1>
        <p class="muted">Welcome back, {{ auth.user()?.fullName }}</p>
      </div>
    </div>

    @if (data(); as d) {
      <div class="kpis">
        <mat-card class="kpi"><mat-icon>folder_open</mat-icon><div><div class="kpi-v">{{ d.totalProjects }}</div><div class="muted">Projects</div></div></mat-card>
        <mat-card class="kpi"><mat-icon class="c-indigo-t">play_circle</mat-icon><div><div class="kpi-v">{{ d.activeProjects }}</div><div class="muted">In progress</div></div></mat-card>
        <mat-card class="kpi"><mat-icon class="c-green-t">task_alt</mat-icon><div><div class="kpi-v">{{ d.completedTasks }}/{{ d.totalTasks }}</div><div class="muted">Tasks done</div></div></mat-card>
        <mat-card class="kpi"><mat-icon class="c-red-t">schedule</mat-icon><div><div class="kpi-v">{{ d.overdueTasks }}</div><div class="muted">Overdue tasks</div></div></mat-card>
        <mat-card class="kpi link" routerLink="/tasks"><mat-icon class="c-amber-t">person_pin</mat-icon><div><div class="kpi-v">{{ d.myOpenTasks }}</div><div class="muted">My open tasks</div></div></mat-card>
      </div>

      <div class="grid-2">
        <mat-card>
          <mat-card-header><mat-card-title>Active project progress</mat-card-title></mat-card-header>
          <mat-card-content>
            @for (p of d.activeProjectProgress; track p.id) {
              <a class="prog-row" [routerLink]="['/projects', p.id]">
                <div class="prog-head">
                  <span><strong>{{ p.projectCode }}</strong> {{ p.projectName }}</span>
                  <app-chip [value]="p.status" />
                </div>
                <mat-progress-bar mode="determinate" [value]="p.progress" />
                <div class="small muted prog-meta">
                  <span>{{ p.progress | number: '1.0-1' }}% · {{ p.completedTaskCount }}/{{ p.taskCount }} tasks</span>
                  @if (p.overdueTaskCount) { <span class="c-red-t">{{ p.overdueTaskCount }} overdue</span> }
                  @if (p.endDate) { <span>due {{ p.endDate | date: 'mediumDate' }}</span> }
                </div>
              </a>
            } @empty { <p class="muted">No active projects.</p> }
          </mat-card-content>
        </mat-card>

        <mat-card>
          <mat-card-header><mat-card-title>Upcoming deadlines</mat-card-title></mat-card-header>
          <mat-card-content>
            @for (t of d.upcomingTasks; track t.id) {
              <a class="task-row" [routerLink]="['/tasks', t.id]">
                <div>
                  <div>{{ t.title }}</div>
                  <div class="small muted">{{ t.projectCode }} · {{ t.assigneeName ?? 'Unassigned' }}</div>
                </div>
                <div class="right">
                  <app-chip [value]="t.status" />
                  <div class="small" [class.c-red-t]="t.isOverdue">{{ t.dueDate | date: 'mediumDate' }}</div>
                </div>
              </a>
            } @empty { <p class="muted">Nothing due.</p> }
          </mat-card-content>
        </mat-card>
      </div>

      <div class="grid-3">
        @for (block of breakdowns(); track block.title) {
          <mat-card>
            <mat-card-header><mat-card-title>{{ block.title }}</mat-card-title></mat-card-header>
            <mat-card-content>
              @for (s of block.items; track s.status) {
                <div class="bar-row">
                  <span class="bar-label">{{ s.status | label }}</span>
                  <div class="bar"><div class="bar-fill" [class]="'bar-fill ' + barClass(s.status)" [style.width.%]="pct(s, block.items)"></div></div>
                  <span class="bar-v">{{ s.count }}</span>
                </div>
              }
            </mat-card-content>
          </mat-card>
        }
      </div>
    }
  `,
  styles: [`
    .kpis { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 16px; margin-bottom: 16px; }
    .kpi { display: flex; flex-direction: row; align-items: center; gap: 14px; padding: 18px; text-decoration: none; color: inherit; }
    .kpi mat-icon { font-size: 34px; width: 34px; height: 34px; color: var(--primary); }
    .kpi-v { font-size: 26px; font-weight: 600; }
    .prog-row { display: block; padding: 10px 0; border-bottom: 1px solid var(--border); text-decoration: none; color: inherit; }
    .prog-head { display: flex; justify-content: space-between; align-items: center; gap: 8px; margin-bottom: 6px; }
    .prog-meta { display: flex; gap: 12px; margin-top: 4px; flex-wrap: wrap; }
    .task-row { display: flex; justify-content: space-between; gap: 8px; padding: 10px 0; border-bottom: 1px solid var(--border); text-decoration: none; color: inherit; }
    .right { text-align: right; display: flex; flex-direction: column; align-items: flex-end; gap: 4px; }
    .bar-row { display: grid; grid-template-columns: 90px 1fr 32px; align-items: center; gap: 8px; margin: 8px 0; }
    .bar { background: var(--border); border-radius: 4px; height: 10px; overflow: hidden; }
    .bar-fill { height: 100%; border-radius: 4px; }
    .bar-v { text-align: right; font-weight: 500; }
    .bar-label { font-size: 13px; }
  `],
})
export class DashboardComponent {
  auth = inject(AuthService);
  data = toSignal(inject(DashboardApi).get());

  breakdowns = computed(() => {
    const d = this.data();
    if (!d) return [];
    return [
      { title: 'Projects by status', items: d.projectsByStatus },
      { title: 'Tasks by status', items: d.tasksByStatus },
      { title: 'Open tasks by priority', items: d.tasksByPriority },
    ];
  });

  pct(s: StatusCount, all: StatusCount[]) {
    const max = Math.max(1, ...all.map(x => x.count));
    return (s.count / max) * 100;
  }

  barClass(status: string) {
    return ({
      Draft: 'bg-grey', Planning: 'bg-blue', InProgress: 'bg-indigo', OnHold: 'bg-amber', Completed: 'bg-green',
      Cancelled: 'bg-red', ToDo: 'bg-grey', Blocked: 'bg-red', Done: 'bg-green',
      Low: 'bg-grey', Medium: 'bg-blue', High: 'bg-amber', Critical: 'bg-red',
    } as Record<string, string>)[status] ?? 'bg-grey';
  }
}
