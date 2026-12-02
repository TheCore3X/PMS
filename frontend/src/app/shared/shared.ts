import {
  ChangeDetectionStrategy, Component, Directive, Pipe, PipeTransform, TemplateRef, ViewContainerRef,
  effect, inject, input,
} from '@angular/core';
import { AbstractControl, FormGroup } from '@angular/forms';
import { AuthService } from '../core/auth/auth.service';
import { ApiProblem } from '../core/models';

/** "InProgress" → "In Progress", "ToDo" → "To Do", "TechLead" → "Tech Lead". */
@Pipe({ name: 'label', standalone: true })
export class LabelPipe implements PipeTransform {
  transform(value: string | null | undefined): string {
    if (!value) return '';
    if (value === 'ToDo') return 'To Do';
    return value.replace(/([a-z])([A-Z])/g, '$1 $2');
  }
}

/**
 * Structural directive for role-based UI: `*appCan="'projects.manage'"` or `*appCan="['a','b']"`.
 * Reacts to login/logout via signals.
 */
@Directive({ selector: '[appCan]', standalone: true })
export class CanDirective {
  private auth = inject(AuthService);
  private tpl = inject(TemplateRef<unknown>);
  private vcr = inject(ViewContainerRef);
  appCan = input.required<string | string[]>();
  private shown = false;

  constructor() {
    effect(() => {
      const perms = this.appCan();
      const ok = this.auth.hasPermission(...(Array.isArray(perms) ? perms : [perms]));
      if (ok && !this.shown) { this.vcr.createEmbeddedView(this.tpl); this.shown = true; }
      else if (!ok && this.shown) { this.vcr.clear(); this.shown = false; }
    });
  }
}

const STATUS_CLASS: Record<string, string> = {
  Draft: 'c-grey', Planning: 'c-blue', InProgress: 'c-indigo', OnHold: 'c-amber', Completed: 'c-green', Cancelled: 'c-red',
  ToDo: 'c-grey', Blocked: 'c-red', Done: 'c-green',
  Low: 'c-grey', Medium: 'c-blue', High: 'c-amber', Critical: 'c-red',
};

@Component({
  selector: 'app-chip',
  standalone: true,
  imports: [LabelPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<span class="chip" [class]="'chip ' + cls()">{{ value() | label }}</span>`,
})
export class ChipComponent {
  value = input.required<string>();
  cls = () => STATUS_CLASS[this.value()] ?? 'c-grey';
}

// ---------------- Form helpers ----------------

const MESSAGES: Record<string, (e: any, label: string) => string> = {
  required: (_e, l) => `${l} is required.`,
  maxlength: (e, l) => `${l} must be at most ${e.requiredLength} characters.`,
  minlength: (e, l) => `${l} must be at least ${e.requiredLength} characters.`,
  email: () => 'Enter a valid email address.',
  pattern: (_e, l) => `${l} has an invalid format.`,
  matDatepickerParse: () => 'Enter a valid date.',
  dateRange: () => 'End date must be on or after the start date.',
  server: e => e,
};

/** Human readable message for the first error on a control. */
export function errorMessage(control: AbstractControl | null, label: string): string {
  if (!control?.errors) return '';
  const [key, value] = Object.entries(control.errors)[0];
  return MESSAGES[key]?.(value, label) ?? `${label} is invalid.`;
}

/**
 * Maps API validation errors (ProblemDetails.errors, camelCase keys) onto form controls as `server`
 * errors, so they render in the same mat-error slot as client-side validation.
 * Returns the messages that matched no control (shown as a form-level error).
 */
export function applyServerErrors(form: FormGroup, problem: ApiProblem): string[] {
  const unmatched: string[] = [];
  for (const [key, messages] of Object.entries(problem.errors ?? {})) {
    const control = form.get(key);
    if (control) {
      control.setErrors({ ...(control.errors ?? {}), server: messages[0] });
      control.markAsTouched();
    } else {
      unmatched.push(...messages);
    }
  }
  if (!problem.errors && problem.status === 422 && problem.detail) unmatched.push(problem.detail);
  return unmatched;
}

// ---------------- Dates ----------------

/** API uses ISO calendar dates (yyyy-MM-dd). Build them from local parts to avoid timezone shifts. */
export function toIsoDate(d: Date | string | null | undefined): string | null {
  if (!d) return null;
  if (typeof d === 'string') return d.substring(0, 10);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function fromIsoDate(s: string | null | undefined): Date | null {
  if (!s) return null;
  const [y, m, d] = s.substring(0, 10).split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function dateRangeValidator(startKey: string, endKey: string) {
  return (group: AbstractControl) => {
    const start = group.get(startKey)?.value as Date | null;
    const endCtrl = group.get(endKey);
    const end = endCtrl?.value as Date | null;
    if (start && end && end < start) {
      endCtrl?.setErrors({ ...(endCtrl.errors ?? {}), dateRange: true });
      return { dateRange: true };
    }
    if (endCtrl?.hasError('dateRange')) {
      const { dateRange, ...rest } = endCtrl.errors!;
      endCtrl.setErrors(Object.keys(rest).length ? rest : null);
    }
    return null;
  };
}
