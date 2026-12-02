import { Component, computed, effect, inject, signal } from '@angular/core';
import { PageEvent } from '@angular/material/paginator';
import { ProjectsApi } from '../../core/api/api.services';
import { AuditLog, PagedResult } from '../../core/models';
import { HistoryListComponent } from '../../shared/history-list.component';
import { ProjectStore } from './project-store';

@Component({
  standalone: true,
  imports: [HistoryListComponent],
  template: `<div class="mat-elevation-z1 pad surface"><app-history-list [page]="page()" (pageChange)="go($event)" /></div>`,
})
export class ProjectHistoryComponent {
  private store = inject(ProjectStore);
  private api = inject(ProjectsApi);
  private projectId = computed(() => this.store.project()?.id);
  private pageIndex = signal(1);
  page = signal<PagedResult<AuditLog> | null>(null);

  constructor() {
    effect(() => {
      const id = this.projectId();
      const page = this.pageIndex();
      // Re-read when the project's rowVersion changes (status change etc.).
      this.store.project()?.rowVersion;
      if (id) this.api.history(id, { page, pageSize: 25 }).subscribe(r => this.page.set(r));
    }, { allowSignalWrites: true });
  }

  go(e: PageEvent) { this.pageIndex.set(e.pageIndex + 1); }
}
