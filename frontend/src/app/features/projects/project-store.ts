import { Injectable, inject, signal } from '@angular/core';
import { ProjectsApi } from '../../core/api/api.services';
import { ProjectDetails } from '../../core/models';

/**
 * Provided by ProjectDetailsComponent, so the routed tabs (tasks / team / history) share one copy
 * of the project and can ask the header to refresh after they change something.
 */
@Injectable()
export class ProjectStore {
  private api = inject(ProjectsApi);
  readonly project = signal<ProjectDetails | null>(null);
  readonly notFound = signal(false);

  load(id: number) {
    this.api.get(id).subscribe({
      next: p => { this.project.set(p); this.notFound.set(false); },
      error: () => this.notFound.set(true),
    });
  }

  reload() {
    const p = this.project();
    if (p) this.load(p.id);
  }

  set(p: ProjectDetails) { this.project.set(p); }
}
