import { Component, OnInit, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { forkJoin } from 'rxjs';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { MatDatepickerModule } from '@angular/material/datepicker';
import { MatButtonModule } from '@angular/material/button';
import { ProjectsApi, TaskInput, TasksApi } from '../../core/api/api.services';
import { NotifyService } from '../../core/notify.service';
import { ApiProblem, PRIORITIES, Priority, Task } from '../../core/models';
import { applyServerErrors, dateRangeValidator, errorMessage, fromIsoDate, toIsoDate } from '../../shared/shared';

export interface TaskFormData {
  projectId: number;
  /** Create a subtask under this task. */
  parent?: { id: number; title: string; dueDate: string | null };
  /** Edit this task. */
  task?: Task;
}

interface Assignee { id: number; name: string; }

/** Create task / create subtask / edit task. Returns the saved Task. */
@Component({
  standalone: true,
  imports: [ReactiveFormsModule, MatDialogModule, MatFormFieldModule, MatInputModule, MatSelectModule, MatDatepickerModule, MatButtonModule],
  template: `
    <h2 mat-dialog-title>{{ title }}</h2>
    <form [formGroup]="form" (ngSubmit)="save()" novalidate>
      <mat-dialog-content>
        @if (data.parent) { <p class="muted small">Subtask of <strong>{{ data.parent.title }}</strong></p> }
        <mat-form-field class="full">
          <mat-label>Title</mat-label>
          <input matInput formControlName="title" maxlength="300" cdkFocusInitial />
          <mat-error>{{ err('title', 'Title') }}</mat-error>
        </mat-form-field>
        <mat-form-field class="full">
          <mat-label>Description</mat-label>
          <textarea matInput formControlName="description" rows="3" maxlength="4000"></textarea>
          <mat-error>{{ err('description', 'Description') }}</mat-error>
        </mat-form-field>
        <div class="form-grid">
          <mat-form-field>
            <mat-label>Assignee</mat-label>
            <mat-select formControlName="assignedTo">
              <mat-option [value]="null">Unassigned</mat-option>
              @for (a of assignees(); track a.id) { <mat-option [value]="a.id">{{ a.name }}</mat-option> }
            </mat-select>
            <mat-hint>Only active project members can be assigned.</mat-hint>
            <mat-error>{{ err('assignedTo', 'Assignee') }}</mat-error>
          </mat-form-field>
          <mat-form-field>
            <mat-label>Priority</mat-label>
            <mat-select formControlName="priority">
              @for (p of priorities; track p) { <mat-option [value]="p">{{ p }}</mat-option> }
            </mat-select>
          </mat-form-field>
          <mat-form-field>
            <mat-label>Start date</mat-label>
            <input matInput [matDatepicker]="sd" formControlName="startDate" />
            <mat-datepicker-toggle matIconSuffix [for]="sd" /><mat-datepicker #sd />
            <mat-error>{{ err('startDate', 'Start date') }}</mat-error>
          </mat-form-field>
          <mat-form-field>
            <mat-label>Due date</mat-label>
            <input matInput [matDatepicker]="dd" formControlName="dueDate" [min]="form.controls.startDate.value" [max]="maxDue" />
            <mat-datepicker-toggle matIconSuffix [for]="dd" /><mat-datepicker #dd />
            @if (maxDue) { <mat-hint>No later than {{ maxDueLabel }}</mat-hint> }
            <mat-error>{{ err('dueDate', 'Due date') }}</mat-error>
          </mat-form-field>
        </div>
        @if (formError()) { <div class="form-error" role="alert">{{ formError() }}</div> }
      </mat-dialog-content>
      <mat-dialog-actions align="end">
        <button mat-button type="button" mat-dialog-close>Cancel</button>
        <button mat-flat-button color="primary" [disabled]="busy()">{{ data.task ? 'Save' : 'Create' }}</button>
      </mat-dialog-actions>
    </form>
  `,
})
export class TaskFormDialogComponent implements OnInit {
  data = inject<TaskFormData>(MAT_DIALOG_DATA);
  private ref = inject(MatDialogRef<TaskFormDialogComponent>);
  private projects = inject(ProjectsApi);
  private tasks = inject(TasksApi);
  private notify = inject(NotifyService);

  priorities = PRIORITIES;
  assignees = signal<Assignee[]>([]);
  busy = signal(false);
  formError = signal<string | null>(null);
  title = this.data.task ? 'Edit task' : this.data.parent ? 'New subtask' : 'New task';
  maxDue: Date | null = null;
  maxDueLabel = '';

  form = inject(FormBuilder).group({
    title: ['', [Validators.required, Validators.maxLength(300)]],
    description: ['' as string | null, Validators.maxLength(4000)],
    assignedTo: [null as number | null],
    priority: ['Medium' as Priority, Validators.required],
    startDate: [null as Date | null],
    dueDate: [null as Date | null],
  }, { validators: dateRangeValidator('startDate', 'dueDate') });

  ngOnInit() {
    const t = this.data.task;
    if (t) {
      this.form.patchValue({
        title: t.title, description: t.description, assignedTo: t.assignee?.id ?? null, priority: t.priority,
        startDate: fromIsoDate(t.startDate), dueDate: fromIsoDate(t.dueDate),
      });
    }
    // Default/limit the due date to the parent's (server enforces the same rule).
    if (this.data.parent?.dueDate) {
      this.maxDue = fromIsoDate(this.data.parent.dueDate);
      this.maxDueLabel = this.data.parent.dueDate;
    }

    forkJoin([this.projects.get(this.data.projectId), this.projects.members(this.data.projectId)]).subscribe(([p, members]) => {
      const list: Assignee[] = [{ id: p.projectManager.id, name: `${p.projectManager.fullName} (PM)` }];
      for (const m of members) if (m.userId !== p.projectManager.id) list.push({ id: m.userId, name: `${m.fullName} · ${m.teamRole}` });
      // Keep the current assignee selectable even if they are no longer an active member.
      if (t?.assignee && !list.some(a => a.id === t.assignee!.id)) list.push({ id: t.assignee.id, name: `${t.assignee.fullName} (inactive)` });
      this.assignees.set(list);
      if (!this.maxDue && p.endDate) { this.maxDue = fromIsoDate(p.endDate); this.maxDueLabel = p.endDate; }
    });
  }

  err(n: string, l: string) { return errorMessage(this.form.get(n), l); }

  save() {
    if (this.form.invalid) { this.form.markAllAsTouched(); return; }
    const v = this.form.getRawValue();
    const body: TaskInput = {
      title: v.title!.trim(), description: v.description || null, assignedTo: v.assignedTo, priority: v.priority!,
      startDate: toIsoDate(v.startDate), dueDate: toIsoDate(v.dueDate), rowVersion: this.data.task?.rowVersion,
    };
    const req = this.data.task ? this.tasks.update(this.data.task.id, body)
      : this.data.parent ? this.tasks.createSubtask(this.data.parent.id, body)
      : this.projects.createTask(this.data.projectId, body);

    this.busy.set(true);
    this.formError.set(null);
    req.subscribe({
      next: saved => { this.notify.success(this.data.task ? 'Task saved.' : 'Task created.'); this.ref.close(saved); },
      error: (p: ApiProblem) => {
        this.busy.set(false);
        if (p.code === 'concurrency') { this.formError.set('This task was changed by someone else. Close and reopen it to get the latest version.'); return; }
        this.formError.set(applyServerErrors(this.form, p).join(' ') || null);
      },
    });
  }
}
