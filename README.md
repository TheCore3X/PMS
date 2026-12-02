# Project Management System — Angular + ASP.NET Core + SQL Server

A multi-user project management system: projects, teams, tasks with unlimited nested subtasks,
enforced status workflows, audit history, role/permission-based access, and a dashboard.

| Layer | Stack |
|---|---|
| Frontend | Angular 18 (standalone components, signals), Angular Material (M3), reactive forms, lazy-loaded routes |
| Backend | ASP.NET Core 8 Web API, EF Core 8, FluentValidation, JWT bearer, Serilog, Swagger |
| Database | SQL Server 2022 |
| Runtime | Docker Compose: `db` (SQL Server) · `api` (.NET) · `web` (nginx serving the SPA and proxying `/api`) |

## Quick start (Docker)

```bash
cp .env.example .env        # then set SA_PASSWORD and JWT_KEY
docker compose up -d --build
```

| URL | What |
|---|---|
| http://localhost:8080 | Web app |
| http://localhost:8080/swagger | Swagger UI (also at http://localhost:5080/swagger) |
| http://localhost:8080/health | Health check (API + database) |

The API waits for SQL Server, applies EF migrations and seeds demo data on first start.
The API image only builds if the test suite passes (tests run inside the Dockerfile).

**Demo accounts** (password `Passw0rd!`, set via `SEED_PASSWORD`):

| User | Roles | Notes |
|---|---|---|
| `admin` | Admin | Sees and manages everything, manages users |
| `sara.pm` | ProjectManager | Manages CP-2026, HR-ONB, INFRA-K8S, MKT-SITE |
| `omar.pm` | ProjectManager, Member | Manages MOB-V2, DWH-MIG |
| `lina.dev`, `khaled.dev`, `mona.qa`, `yousef.ux`, `rania.ba` | Member | See only the projects they belong to |
| `tariq.dev` | Member (inactive) | Cannot sign in |

On Apple Silicon, SQL Server runs as `linux/amd64` under Rosetta (Docker Desktop → “Use Rosetta” must be on).

## Local development (without containers for api/web)

```bash
docker compose up -d db                      # just the database
cd backend && dotnet run --project src/Pms.Api   # http://localhost:5080/swagger
cd frontend && npm start                     # http://localhost:4200, proxies /api → :5080
```

`backend/src/Pms.Api/appsettings.json` holds dev-only defaults (connection string uses `SA_PASSWORD`
`Your_strong_Passw0rd`; change it to match your `.env`). Tests: `cd backend && dotnet test`.

---

## Architecture

```
backend/
  src/Pms.Domain          Entities, enums, status workflows, domain exceptions. No dependencies.
  src/Pms.Application     Use-case services, DTOs, validators, authorization rules (ProjectAccess), paging.
  src/Pms.Infrastructure  EF Core DbContext + migrations, audit capture, recursive CTE queries, JWT, hashing, seeding.
  src/Pms.Api             Controllers, auth/policies, exception → ProblemDetails, validation filter, Swagger, Serilog.
  tests/Pms.Tests         xUnit against a real relational DB (SQLite in-memory).
frontend/src/app
  core/                   models, API clients, auth service, guards, interceptors, global error handler
  shared/                 chips, label pipe, *appCan directive, confirm dialog, history list, form helpers
  layout/                 responsive shell (sidenav + toolbar + global progress bar)
  features/               auth, dashboard, projects, tasks, users — each lazy-loaded
```

**Why this shape.** It is a pragmatic Clean Architecture: dependencies point inward (Api → Infrastructure →
Application → Domain). Business rules that belong to a single entity (status transitions, "cannot complete with
open subtasks") live *on the entity*, so no caller can bypass them. Rules that need queries (visibility, membership,
date limits, cascades) live in application services. I deliberately did **not** add a generic repository or
MediatR: EF Core's `DbSet`/`IQueryable` already is a repository + unit of work, and services exposing it behind
`IAppDbContext` keep queries composable (projection, paging, sub-counts in one SQL statement) while still being
testable. Infrastructure-specific SQL (recursive CTEs) is behind `ITaskHierarchyQueries`.

### Security

- **Authentication:** JWT bearer (HMAC-SHA256, issuer/audience/lifetime validated, 1-minute clock skew).
  Passwords hashed with ASP.NET Core Identity's PBKDF2 `PasswordHasher`. Login is rate-limited (10/min per IP)
  and returns the same error for unknown user, wrong password or inactive account.
- **Authorization, two levels:**
  1. *Permissions* (`projects.manage`, `tasks.manage`, `users.manage`, …) are derived from roles, issued as claims,
     and each is an ASP.NET Core policy (`[Authorize(Policy = Permissions.ProjectsManage)]`). A fallback policy
     requires authentication on every endpoint.
  2. *Resource scope* (`ProjectAccess`): admins see everything; PMs manage only their own projects; members only
     see projects where they are active members and may edit only tasks assigned to/created by them. Invisible
     resources return **404**, not 403, so ids cannot be probed.
- The Angular guards, `*appCan` directive and hidden buttons are UX only; every rule is re-checked by the API.
- Errors are returned as RFC 7807 ProblemDetails with a stable `code` and `traceId`; unexpected exceptions are
  logged and returned as a generic 500 without internals.
- In compose, the SPA and API are same-origin through nginx (no CORS needed); nginx adds basic security headers.
  The API container runs as a non-root user. Secrets come from `.env`, never from the images.

### Status workflows (enforced by the API)

Project: `Draft → Planning → InProgress → Completed`, `InProgress ↔ OnHold`, `Draft/Planning/InProgress → Cancelled`.
Completed and Cancelled projects are read-only. A project cannot be **Completed** while any task is unfinished.

Task: `ToDo → InProgress → Done`, `InProgress ↔ Blocked`, `InProgress → ToDo`, `ToDo/InProgress/Blocked → Cancelled`,
`Done → InProgress` (re-open), `Cancelled → ToDo` (restore). Additional rules:
a task cannot be **Done** while a subtask is unfinished; cancelling a task cancels its unfinished subtree;
work can only progress (InProgress/Done) while the project is InProgress; a subtask can't change while its parent
is finished; subtasks can't be due after their parent or outside the project dates; assignees must be active members.

The transition tables live in one place (`Pms.Domain/Common/StatusWorkflows.cs`); the API returns
`allowedTransitions` per resource so the UI shows only valid buttons.

### Why `PUT /api/tasks/{id}/status` instead of a generic update

A dedicated status operation carries only the *intent* ("move to Done"), so the server can:
validate it against the workflow and the task's current state; apply side effects atomically (StartDate,
CompletedDate, cascading cancellation, parent/child checks); authorize it separately from editing other fields;
record it as a distinct `StatusChanged` audit event with an optional reason; and avoid lost updates where a client
re-sends a stale copy of the whole entity. A generic `PUT /api/tasks/{id}` with a `status` field would let any
client write any value and mix unrelated changes with workflow transitions. Here, `PUT /api/tasks/{id}`
deliberately has no status field.

### Task hierarchy: storage, retrieval, API shape

- **Storage:** adjacency list (`Tasks.ParentTaskId` self-FK) plus a denormalised `Depth` and the `ProjectId` on
  every row. Indexes: `(ProjectId, ParentTaskId)`, `(ParentTaskId)`, `(AssignedTo, Status)`, `(ProjectId, Status, DueDate)`.
- **Whole project tree** (`GET /api/projects/{id}/tasks/tree`): because every task, at any depth, carries
  `ProjectId`, the full hierarchy is **one indexed query**; it's assembled into a tree in O(n) in memory
  (`TaskTreeBuilder`, iterative so deep trees can't overflow the stack), with completed/total roll-ups per node.
- **Subtree / ancestors** (`GET /api/tasks/{id}/tree`, breadcrumbs in `GET /api/tasks/{id}`): a **recursive CTE**
  (`OPTION (MAXRECURSION 0)` for unlimited depth), each step an index seek on `ParentTaskId`. Used also for
  cascading cancel and soft-deleting a subtree.
- **API representation:** nested DTOs — `TaskTreeNodeDto { id, parentTaskId, depth, …, descendantCount,
  completedDescendantCount, children: [...] }`. Flat, paged lists remain available (`GET /api/projects/{id}/tasks`,
  with `parentTaskId` / `topLevelOnly` filters) for tables and very large projects, where the client can lazy-load
  children per node instead of fetching the full tree.
- Alternatives considered: `hierarchyid` or a materialised path make subtree reads cheaper but complicate moves and
  EF mapping; a closure table is fastest for reads but adds a write-amplifying table. Adjacency list + CTE is the
  simplest correct option at this scale and can be swapped behind `ITaskHierarchyQueries`.

### Concurrency

Projects, tasks and users have a SQL Server `rowversion`. Every read DTO returns it as `rowVersion`; every update
and status change must send it back. The service rejects a stale token immediately, and EF adds
`WHERE RowVersion = @original` to the UPDATE to catch a write that happens between read and save. Both cases return
**409** with `code: "concurrency"`; the UI tells the user and reloads the latest version (the project form
re-populates itself; task screens refresh, and the task dialog asks the user to reopen it).
Uniqueness (project code, user name, email) is checked up front and guarded by unique indexes (→ 409 `duplicate`).

### Audit / history

`AppDbContext.SaveChangesAsync` captures every Added/Modified/soft-Deleted entity marked `IAudited`
(User, Project, ProjectMember, TaskItem) and writes an `AuditLogs` row in the **same transaction**: entity, action
(`Created`/`Updated`/`StatusChanged`/`Deleted`), changed fields as `{ old, new }` JSON, user, timestamp, and the
project id so a project's full history (including its tasks and team) is one indexed query. Status changes can
carry a reason (required for Cancel/On Hold/Blocked in the UI). Projects and tasks are soft-deleted (global query
filters) so history stays intact.

### Scalability notes

- All lists are server-side paged, filtered and sorted against a whitelist of columns; aggregates (progress,
  counts, dashboard) are computed by SQL (`COUNT`/`GROUP BY`) in the same query, never by loading rows.
- Read queries use `AsNoTracking` and projections to DTOs; split queries avoid cartesian explosions.
- The API is stateless (JWT), so it scales horizontally behind a load balancer; next steps would be a shared
  data-protection key ring, Redis for caching dashboard figures, a read replica for reporting, and refresh tokens.
- Structured JSON logs (Serilog) with request logging and user name enrichment, ready for a log pipeline.

## API overview

| Method | Path | Notes |
|---|---|---|
| POST | `/api/auth/login` | → `{ accessToken, expiresAt, user{roles, permissions} }` |
| GET | `/api/auth/me` · PUT `/api/auth/password` | current user · change own password |
| GET/POST | `/api/projects` | paged list (`search,status,priority,projectManagerId,mine,sortBy,sortDir,page,pageSize`) · create |
| GET/PUT/DELETE | `/api/projects/{id}` | details (progress, allowedTransitions, rowVersion) · edit · soft delete |
| PUT | `/api/projects/{id}/status` | workflow transition `{ status, rowVersion, comment? }` |
| GET | `/api/projects/{id}/history` | audit trail (paged) |
| GET/POST | `/api/projects/{id}/members` | team (`includeInactive`) · add |
| PUT/DELETE | `/api/projects/{id}/members/{userId}` | change team role/active · remove (`unassignTasks=true` if they have open tasks) |
| GET/POST | `/api/projects/{id}/tasks` | flat paged tasks (`status,priority,assignedTo,parentTaskId,topLevelOnly,overdueOnly`) · create top-level task |
| GET | `/api/projects/{id}/tasks/tree` | full nested hierarchy |
| GET | `/api/tasks/my` | tasks assigned to me across projects |
| GET/PUT/DELETE | `/api/tasks/{id}` | details (ancestors, direct subtasks, allowedTransitions) · edit · delete subtree |
| PUT | `/api/tasks/{id}/status` | workflow transition |
| POST | `/api/tasks/{id}/subtasks` | create subtask at any depth |
| GET | `/api/tasks/{id}/tree` · `/api/tasks/{id}/history` | nested subtree (CTE) · audit trail |
| GET/POST | `/api/users` · GET `/api/users/lookup` | admin user list/create · active-user picker |
| PUT | `/api/users/{id}` · `/api/users/{id}/password` | update (roles, active) · reset password |
| GET | `/api/roles` · `/api/dashboard` | role → permission matrix · dashboard figures |

Status codes: 400 validation (`errors` per field), 401, 403, 404, 409 (`concurrency` / `duplicate` / `conflict`),
422 business rule (`code` such as `invalid_status_transition`, `unfinished_subtasks`, `assignee_not_member`), 429 login throttling.

## Frontend notes

- Angular 18 standalone components, signals for state, `withComponentInputBinding()` for route params.
- Every feature is lazy-loaded; `canMatch` permission guards stop unauthorised users from even downloading a
  feature chunk. `*appCan="'projects.manage'"` hides UI the user can't use.
- Interceptors: bearer token (only for `/api/*`), global loading bar, and error handling (401 → back to login with
  return URL; 400 → field errors mapped onto the form via `applyServerErrors`; others → snackbar). A global
  `ErrorHandler` catches anything else.
- Reactive forms with client validation mirroring the server (lengths, patterns, date ranges, password rules) and
  server-side errors displayed in the same `mat-error` slots.
- Screens: Login, Dashboard, Project list, Create/Edit project, Project details (Tasks · Team · History tabs),
  Task list (project table + My tasks), Task details with subtask management and hierarchy, Users, Roles.

## Tests

`cd backend && dotnet test` — 31 tests: status workflow tables; and service tests against SQLite in-memory
(real SQL, constraints and the recursive CTE) covering 12-level nesting and tree retrieval, "can't complete with
open subtasks/tasks", cascading cancel, stale-rowVersion and concurrent-write conflicts, assignee membership,
project visibility (404) and manage rights (403), member removal with open tasks, and audit entries with comments.
