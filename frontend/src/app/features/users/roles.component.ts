import { Component, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { MatCardModule } from '@angular/material/card';
import { MatIconModule } from '@angular/material/icon';
import { UsersApi } from '../../core/api/api.services';
import { LabelPipe } from '../../shared/shared';

/** Role → permission matrix (read-only; roles are assigned per user on the Users screen). */
@Component({
  standalone: true,
  imports: [MatCardModule, MatIconModule, LabelPipe],
  template: `
    <div class="page-head"><h1>Roles &amp; permissions</h1></div>
    <p class="muted">System roles grant permissions. Project-level access is further limited: project managers manage
      only their own projects, and members only see projects they belong to.</p>

    <div class="table-wrap mat-elevation-z1">
      <table class="matrix">
        <thead>
          <tr><th>Permission</th>
            @for (r of roles(); track r.id) { <th>{{ r.name | label }}<div class="small muted">{{ r.userCount }} users</div></th> }
          </tr>
        </thead>
        <tbody>
          @for (p of permissions(); track p) {
            <tr><td><code>{{ p }}</code></td>
              @for (r of roles(); track r.id) {
                <td class="center">@if (r.permissions.includes(p)) { <mat-icon class="c-green-t" aria-label="granted">check_circle</mat-icon> } @else { <span class="muted">—</span> }</td>
              }
            </tr>
          }
        </tbody>
      </table>
    </div>

    <div class="grid-3 descs">
      @for (r of roles(); track r.id) {
        <mat-card class="pad"><strong>{{ r.name | label }}</strong><p class="muted">{{ r.description }}</p></mat-card>
      }
    </div>
  `,
  styles: [`
    .matrix { width: 100%; border-collapse: collapse; background: var(--surface); }
    .matrix th, .matrix td { padding: 10px 14px; border-bottom: 1px solid var(--border); text-align: left; }
    .center { text-align: center !important; }
    .matrix th:not(:first-child) { text-align: center; }
    .descs { margin-top: 16px; }
  `],
})
export class RolesComponent {
  roles = toSignal(inject(UsersApi).roles(), { initialValue: [] });
  permissions = computed(() => [...new Set(this.roles().flatMap(r => r.permissions))].sort());
}
