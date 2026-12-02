import { Component, computed, input, output, signal } from '@angular/core';
import { DatePipe, NgTemplateOutlet } from '@angular/common';
import { RouterLink } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import { MatButtonModule } from '@angular/material/button';
import { MatTooltipModule } from '@angular/material/tooltip';
import { TaskTreeNode } from '../../core/models';
import { ChipComponent } from '../../shared/shared';

/**
 * Recursive tree renderer for the nested API representation. Uses an ng-template that calls itself,
 * so depth is unlimited. Expansion state is kept per node id.
 */
@Component({
  selector: 'app-task-tree',
  standalone: true,
  imports: [NgTemplateOutlet, RouterLink, DatePipe, MatIconModule, MatButtonModule, MatTooltipModule, ChipComponent],
  template: `
    <div class="tree-tools">
      <button mat-button type="button" (click)="expandAll()"><mat-icon>unfold_more</mat-icon> Expand all</button>
      <button mat-button type="button" (click)="collapsed.set(allIds())"><mat-icon>unfold_less</mat-icon> Collapse all</button>
    </div>
    <div role="tree">
      <ng-container *ngTemplateOutlet="level; context: { $implicit: nodes() }" />
    </div>

    <ng-template #level let-items>
      @for (n of items; track n.id) {
        <div class="node" role="treeitem" [attr.aria-expanded]="n.children.length ? !isCollapsed(n.id) : null"
             [style.padding-left.px]="(n.depth - baseDepth()) * 22">
          @if (n.children.length) {
            <button mat-icon-button class="twisty" (click)="toggle(n.id)" [attr.aria-label]="isCollapsed(n.id) ? 'Expand' : 'Collapse'">
              <mat-icon>{{ isCollapsed(n.id) ? 'chevron_right' : 'expand_more' }}</mat-icon>
            </button>
          } @else { <span class="twisty-space"></span> }

          <a class="node-title" [routerLink]="['/tasks', n.id]" [class.done]="n.status === 'Done'" [class.cancelled]="n.status === 'Cancelled'">
            {{ n.title }}
          </a>
          @if (n.descendantCount) {
            <span class="small muted" matTooltip="Completed / total subtasks (all levels)">{{ n.completedDescendantCount }}/{{ n.descendantCount }}</span>
          }
          <span class="spacer"></span>
          <span class="small muted hide-sm">{{ n.assignee?.fullName ?? 'Unassigned' }}</span>
          @if (n.dueDate) { <span class="small hide-sm" [class.c-red-t]="n.isOverdue">{{ n.dueDate | date: 'd MMM' }}</span> }
          <app-chip [value]="n.priority" class="hide-sm" />
          <app-chip [value]="n.status" />
          @if (canAdd()) {
            <button mat-icon-button matTooltip="Add subtask" (click)="addChild.emit(n)"
                    [disabled]="n.status === 'Done' || n.status === 'Cancelled'"><mat-icon>add</mat-icon></button>
          }
        </div>
        @if (n.children.length && !isCollapsed(n.id)) {
          <ng-container *ngTemplateOutlet="level; context: { $implicit: n.children }" />
        }
      } @empty {
        <p class="muted">No tasks yet.</p>
      }
    </ng-template>
  `,
  styles: [`
    .tree-tools { display: flex; gap: 4px; margin-bottom: 4px; }
    .node { display: flex; align-items: center; gap: 8px; min-height: 44px; border-bottom: 1px solid var(--border); }
    .node:hover { background: var(--hover); }
    .twisty-space { width: 40px; flex: none; }
    .node-title { text-decoration: none; color: inherit; font-weight: 500; overflow: hidden; text-overflow: ellipsis; }
    .node-title:hover { text-decoration: underline; }
    .done { color: var(--muted); }
    .cancelled { color: var(--muted); text-decoration: line-through; }
    .spacer { flex: 1; }
  `],
})
export class TaskTreeComponent {
  nodes = input.required<TaskTreeNode[]>();
  canAdd = input(false);
  addChild = output<TaskTreeNode>();

  collapsed = signal<Set<number>>(new Set());
  baseDepth = computed(() => this.nodes()[0]?.depth ?? 0);
  allIds = computed(() => {
    const ids = new Set<number>();
    const walk = (ns: TaskTreeNode[]) => ns.forEach(n => { if (n.children.length) ids.add(n.id); walk(n.children); });
    walk(this.nodes());
    return ids;
  });

  isCollapsed(id: number) { return this.collapsed().has(id); }
  toggle(id: number) {
    this.collapsed.update(s => { const c = new Set(s); c.has(id) ? c.delete(id) : c.add(id); return c; });
  }
  expandAll() { this.collapsed.set(new Set()); }
}
