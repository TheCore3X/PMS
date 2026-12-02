import { Component, computed, input, output } from '@angular/core';
import { DatePipe, LowerCasePipe } from '@angular/common';
import { MatPaginatorModule, PageEvent } from '@angular/material/paginator';
import { MatIconModule } from '@angular/material/icon';
import { AuditLog, PagedResult } from '../core/models';
import { LabelPipe } from './shared';

interface Row { log: AuditLog; lines: string[]; comment: string | null; }

/** Renders audit entries ("who changed what, from → to, when"). */
@Component({
  selector: 'app-history-list',
  standalone: true,
  imports: [DatePipe, LowerCasePipe, MatPaginatorModule, MatIconModule, LabelPipe],
  template: `
    @if (rows().length === 0) {
      <p class="muted">No history yet.</p>
    }
    <ul class="timeline">
      @for (r of rows(); track r.log.id) {
        <li>
          <mat-icon class="tl-icon">{{ icon(r.log.action) }}</mat-icon>
          <div>
            <div><strong>{{ r.log.userName ?? 'system' }}</strong>
              {{ verb(r.log.action) }} {{ r.log.entityName === 'TaskItem' ? 'task' : (r.log.entityName | label | lowercase) }}
              <span class="muted">#{{ r.log.entityId }}</span>
              <span class="muted small"> · {{ r.log.timestamp + 'Z' | date: 'medium' }}</span>
            </div>
            @for (l of r.lines; track $index) { <div class="small change">{{ l }}</div> }
            @if (r.comment) { <div class="small comment">“{{ r.comment }}”</div> }
          </div>
        </li>
      }
    </ul>
    @if (page(); as p) {
      @if (p.totalCount > p.pageSize) {
        <mat-paginator [length]="p.totalCount" [pageSize]="p.pageSize" [pageIndex]="p.page - 1"
                       [hidePageSize]="true" (page)="pageChange.emit($event)" />
      }
    }
  `,
  styles: [`
    .timeline { list-style: none; padding: 0; margin: 0; }
    .timeline li { display: flex; gap: 12px; padding: 10px 0; border-bottom: 1px solid var(--border); }
    .tl-icon { color: var(--muted); flex: none; }
    .change { color: var(--muted); font-family: ui-monospace, monospace; word-break: break-word; }
    .comment { font-style: italic; }
  `],
})
export class HistoryListComponent {
  page = input<PagedResult<AuditLog> | null>(null);
  pageChange = output<PageEvent>();

  rows = computed<Row[]>(() => (this.page()?.items ?? []).map(log => this.toRow(log)));

  icon(a: string) {
    return { Created: 'add_circle', Updated: 'edit', Deleted: 'delete', StatusChanged: 'swap_horiz' }[a] ?? 'history';
  }
  verb(a: string) {
    return { Created: 'created', Updated: 'updated', Deleted: 'deleted', StatusChanged: 'changed status of' }[a] ?? a;
  }

  private toRow(log: AuditLog): Row {
    let lines: string[] = [];
    let comment: string | null = null;
    try {
      const changes = JSON.parse(log.changes ?? '{}') as Record<string, any>;
      comment = changes['_comment'] ?? null;
      delete changes['_comment'];
      lines = Object.entries(changes).map(([k, v]) =>
        v && typeof v === 'object' && 'old' in v ? `${k}: ${fmt(v.old)} → ${fmt(v.new)}` : `${k}: ${fmt(v)}`);
      if (log.action === 'Created') lines = lines.filter(l => !/^(CreatedDate|CreatedBy|IsDeleted|Depth|IsActive)/.test(l)).slice(0, 6);
    } catch { /* malformed json: show nothing */ }
    return { log, lines, comment };
  }
}

function fmt(v: unknown): string {
  if (v === null || v === undefined || v === '') return '∅';
  return String(v);
}
