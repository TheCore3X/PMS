using System.Linq.Expressions;
using Microsoft.EntityFrameworkCore;
using Pms.Application.Common;
using Pms.Application.Projects;
using Pms.Domain.Common;
using Pms.Domain.Entities;

namespace Pms.Application.Tasks;

public class TaskService(
    IAppDbContext db, ICurrentUser user, ProjectAccess access, ITaskHierarchyQueries hierarchy,
    AuditContext auditContext, TimeProvider clock)
{
    private DateTime Now => clock.GetUtcNow().UtcDateTime;
    private DateOnly Today => DateOnly.FromDateTime(Now);

    private static readonly IReadOnlyDictionary<string, Expression<Func<TaskItem, object?>>> SortColumns =
        new Dictionary<string, Expression<Func<TaskItem, object?>>>(StringComparer.OrdinalIgnoreCase)
        {
            ["title"] = t => t.Title,
            ["status"] = t => t.Status,
            ["priority"] = t => t.Priority,
            ["dueDate"] = t => t.DueDate,
            ["startDate"] = t => t.StartDate,
            ["createdDate"] = t => t.CreatedDate,
            ["depth"] = t => t.Depth
        };

    // ---------- Queries ----------

    public async Task<PagedResult<TaskDto>> ListAsync(int projectId, TaskListQuery q, CancellationToken ct)
    {
        await access.GetVisibleAsync(projectId, ct);
        var query = db.Tasks.AsNoTracking().Where(t => t.ProjectId == projectId);

        if (q.TopLevelOnly) query = query.Where(t => t.ParentTaskId == null);
        if (q.ParentTaskId is { } parent) query = query.Where(t => t.ParentTaskId == parent);
        if (q.Status is { } s) query = query.Where(t => t.Status == s);
        if (q.Priority is { } p) query = query.Where(t => t.Priority == p);
        if (q.AssignedTo is { } a) query = a == 0 ? query.Where(t => t.AssignedTo == null) : query.Where(t => t.AssignedTo == a);
        if (q.OverdueOnly)
        {
            var today = Today;
            query = query.Where(t => t.DueDate != null && t.DueDate < today && t.Status != TaskItemStatus.Done && t.Status != TaskItemStatus.Cancelled);
        }
        if (!string.IsNullOrWhiteSpace(q.Search))
        {
            var term = q.Search.Trim();
            query = query.Where(t => t.Title.Contains(term) || (t.Description != null && t.Description.Contains(term)));
        }

        var page = await query.SortBy(q, SortColumns, "createdDate").Select(RowProjection(Today)).ToPagedAsync(q, ct);
        return new PagedResult<TaskDto>(page.Items.Select(ToDto).ToList(), page.TotalCount, page.Page, page.PageSize);
    }

    public async Task<PagedResult<MyTaskDto>> MyTasksAsync(MyTasksQuery q, CancellationToken ct)
    {
        var me = user.RequiredUserId;
        var visibleProjectIds = access.VisibleProjects().Select(p => p.Id);
        var query = db.Tasks.AsNoTracking().Where(t => t.AssignedTo == me && visibleProjectIds.Contains(t.ProjectId));
        if (q.Status is { } s) query = query.Where(t => t.Status == s);
        else if (!q.IncludeFinished)
            query = query.Where(t => t.Status != TaskItemStatus.Done && t.Status != TaskItemStatus.Cancelled);
        if (!string.IsNullOrWhiteSpace(q.Search)) query = query.Where(t => t.Title.Contains(q.Search.Trim()));

        var today = Today;
        var rows = query.SortBy(q, SortColumns, "dueDate").Select(t => new
        {
            Row = new TaskRow(t.Id, t.ProjectId, t.ParentTaskId, t.Depth, t.Title, t.Description,
                t.Assignee == null ? null : new UserRef(t.Assignee.Id, t.Assignee.FullName, t.Assignee.UserName),
                t.Priority, t.Status, t.StartDate, t.DueDate, t.CompletedDate, t.CreatedBy, t.CreatedDate, t.ModifiedDate,
                t.SubTasks.Count(c => c.Status != TaskItemStatus.Cancelled),
                t.SubTasks.Count(c => c.Status == TaskItemStatus.Done),
                t.DueDate != null && t.DueDate < today && t.Status != TaskItemStatus.Done && t.Status != TaskItemStatus.Cancelled,
                t.RowVersion),
            t.Project.ProjectCode,
            t.Project.ProjectName
        });
        var page = await rows.ToPagedAsync(q, ct);
        return new PagedResult<MyTaskDto>(
            page.Items.Select(x => new MyTaskDto(ToDto(x.Row), x.ProjectCode, x.ProjectName)).ToList(),
            page.TotalCount, page.Page, page.PageSize);
    }

    /// <summary>
    /// Whole project hierarchy. Every task row carries ProjectId, so all levels come back in ONE
    /// indexed query (IX_Tasks_ProjectId_ParentTaskId); the tree is then assembled in O(n) in memory.
    /// </summary>
    public async Task<IReadOnlyList<TaskTreeNodeDto>> GetProjectTreeAsync(int projectId, CancellationToken ct)
    {
        await access.GetVisibleAsync(projectId, ct);
        var rows = await db.Tasks.AsNoTracking().Where(t => t.ProjectId == projectId)
            .Select(TreeRowProjection()).ToListAsync(ct);
        return TaskTreeBuilder.Build(rows, rootParentId: null, Today);
    }

    /// <summary>Subtree of one task, resolved with a recursive CTE (one round trip for any depth).</summary>
    public async Task<TaskTreeNodeDto> GetSubtreeAsync(int taskId, CancellationToken ct)
    {
        var task = await GetVisibleTaskAsync(taskId, ct);
        var ids = await hierarchy.GetSubtreeIdsAsync(taskId, ct);
        var rows = await db.Tasks.AsNoTracking().Where(t => ids.Contains(t.Id)).Select(TreeRowProjection()).ToListAsync(ct);
        return TaskTreeBuilder.Build(rows, task.ParentTaskId, Today).Single(n => n.Id == taskId);
    }

    public async Task<TaskDetailsDto> GetDetailsAsync(int taskId, CancellationToken ct)
    {
        var task = await GetVisibleTaskAsync(taskId, ct);
        var project = task.Project;
        var today = Today;

        var row = await db.Tasks.AsNoTracking().Where(t => t.Id == taskId).Select(RowProjection(today)).SingleAsync(ct);
        var children = await db.Tasks.AsNoTracking().Where(t => t.ParentTaskId == taskId)
            .OrderBy(t => t.CreatedDate).Select(RowProjection(today)).ToListAsync(ct);

        var ancestorIds = await hierarchy.GetAncestorIdsAsync(taskId, ct);
        var ancestors = await db.Tasks.AsNoTracking().Where(t => ancestorIds.Contains(t.Id))
            .OrderBy(t => t.Depth).Select(t => new TaskBreadcrumbDto(t.Id, t.Title, t.Status)).ToListAsync(ct);

        var canEdit = access.CanEditTask(project, task) && !project.IsClosed;
        return new TaskDetailsDto(ToDto(row), project.ProjectCode, project.ProjectName, ancestors,
            children.Select(ToDto).ToList(),
            canEdit ? TaskStatusWorkflow.AllowedNext(task.Status) : [], canEdit);
    }

    public async Task<PagedResult<AuditLogDto>> GetHistoryAsync(int taskId, PageQuery q, CancellationToken ct)
    {
        await GetVisibleTaskAsync(taskId, ct);
        return await db.AuditLogs.AsNoTracking()
            .Where(a => a.EntityName == nameof(TaskItem) && a.EntityId == taskId)
            .OrderByDescending(a => a.Timestamp).ThenByDescending(a => a.Id)
            .Select(a => new AuditLogDto(a.Id, a.EntityName, a.EntityId, a.Action, a.Changes, a.UserId, a.UserName, a.Timestamp))
            .ToPagedAsync(q, ct);
    }

    // ---------- Commands ----------

    public async Task<TaskDto> CreateAsync(int projectId, CreateTaskRequest r, CancellationToken ct)
    {
        var project = await access.GetVisibleAsync(projectId, ct);
        await EnsureCanContributeAsync(project, ct);
        return await CreateInternalAsync(project, parent: null, r, ct);
    }

    public async Task<TaskDto> CreateSubtaskAsync(int parentTaskId, CreateTaskRequest r, CancellationToken ct)
    {
        var parent = await GetVisibleTaskAsync(parentTaskId, ct, track: true);
        await EnsureCanContributeAsync(parent.Project, ct);
        if (TaskStatusWorkflow.IsFinished(parent.Status))
            throw new BusinessRuleException($"Cannot add a subtask to a {parent.Status} task. Re-open it first.", "parent_finished");
        if (parent.DueDate is { } parentDue && r.DueDate > parentDue)
            throw new BusinessRuleException($"A subtask cannot be due after its parent task ({parentDue:yyyy-MM-dd}).", "due_after_parent");
        return await CreateInternalAsync(parent.Project, parent, r, ct);
    }

    private async Task<TaskDto> CreateInternalAsync(Project project, TaskItem? parent, CreateTaskRequest r, CancellationToken ct)
    {
        project.EnsureEditable();
        EnsureWithinProjectDates(project, r.DueDate);
        await EnsureAssignableAsync(project, r.AssignedTo, ct);

        var task = new TaskItem
        {
            ProjectId = project.Id,
            ParentTaskId = parent?.Id,
            Depth = parent is null ? 0 : parent.Depth + 1,
            Title = r.Title.Trim(),
            Description = r.Description?.Trim(),
            AssignedTo = r.AssignedTo,
            Priority = r.Priority,
            StartDate = r.StartDate,
            DueDate = r.DueDate
        };
        db.Tasks.Add(task);
        await db.SaveChangesAsync(ct);
        return await GetDtoAsync(task.Id, ct);
    }

    public async Task<TaskDto> UpdateAsync(int taskId, UpdateTaskRequest r, CancellationToken ct)
    {
        var task = await GetVisibleTaskAsync(taskId, ct, track: true);
        var project = task.Project;
        project.EnsureEditable();
        EnsureCanEdit(project, task);
        db.ApplyClientRowVersion(task, r.RowVersion);

        EnsureWithinProjectDates(project, r.DueDate);
        if (r.AssignedTo != task.AssignedTo) await EnsureAssignableAsync(project, r.AssignedTo, ct);

        if (task.ParentTaskId is { } parentId && r.DueDate is { } due)
        {
            var parentDue = await db.Tasks.Where(t => t.Id == parentId).Select(t => t.DueDate).SingleAsync(ct);
            if (parentDue is { } pd && due > pd)
                throw new BusinessRuleException($"A subtask cannot be due after its parent task ({pd:yyyy-MM-dd}).", "due_after_parent");
        }
        if (r.DueDate is { } newDue &&
            await db.Tasks.AnyAsync(t => t.ParentTaskId == taskId && t.DueDate > newDue, ct))
            throw new BusinessRuleException("Some subtasks are due after this date. Adjust them first.", "subtasks_due_later");

        task.Title = r.Title.Trim();
        task.Description = r.Description?.Trim();
        task.AssignedTo = r.AssignedTo;
        task.Priority = r.Priority;
        task.StartDate = r.StartDate;
        task.DueDate = r.DueDate;
        await db.SaveChangesAsync(ct);
        return await GetDtoAsync(taskId, ct);
    }

    /// <summary>
    /// Dedicated status operation: it carries only the intent ("move to X"), so the server can apply the
    /// workflow and its side effects (dates, cascades, parent/child rules) atomically, and it can be
    /// authorised separately from editing the rest of the task.
    /// </summary>
    public async Task<TaskDto> ChangeStatusAsync(int taskId, ChangeTaskStatusRequest r, CancellationToken ct)
    {
        var task = await GetVisibleTaskAsync(taskId, ct, track: true);
        var project = task.Project;
        project.EnsureEditable();
        EnsureCanEdit(project, task);
        db.ApplyClientRowVersion(task, r.RowVersion);

        if (r.Status is TaskItemStatus.InProgress or TaskItemStatus.Done && project.Status != ProjectStatus.InProgress)
            throw new BusinessRuleException(
                $"Work on tasks can only progress while the project is In Progress (currently {project.Status}).", "project_not_active");

        if (task.ParentTaskId is { } parentId)
        {
            var parentStatus = await db.Tasks.Where(t => t.Id == parentId).Select(t => t.Status).SingleAsync(ct);
            if (TaskStatusWorkflow.IsFinished(parentStatus))
                throw new BusinessRuleException($"The parent task is {parentStatus}. Re-open it first.", "parent_finished");
        }

        var unfinishedChildren = r.Status == TaskItemStatus.Done && await db.Tasks.AnyAsync(t =>
            t.ParentTaskId == taskId && t.Status != TaskItemStatus.Done && t.Status != TaskItemStatus.Cancelled, ct);

        task.ChangeStatus(r.Status, unfinishedChildren, Now);

        // Cancelling a task cancels its whole unfinished subtree (one CTE query for the ids).
        if (r.Status == TaskItemStatus.Cancelled)
        {
            var ids = await hierarchy.GetSubtreeIdsAsync(taskId, ct);
            var descendants = await db.Tasks.Where(t => ids.Contains(t.Id) && t.Id != taskId &&
                                                        t.Status != TaskItemStatus.Done && t.Status != TaskItemStatus.Cancelled)
                .ToListAsync(ct);
            foreach (var d in descendants) d.ChangeStatus(TaskItemStatus.Cancelled, false, Now);
        }

        auditContext.Comment = r.Comment;
        await db.SaveChangesAsync(ct);
        return await GetDtoAsync(taskId, ct);
    }

    public async Task DeleteAsync(int taskId, CancellationToken ct)
    {
        var task = await GetVisibleTaskAsync(taskId, ct, track: true);
        task.Project.EnsureEditable();
        if (!access.CanManage(task.Project) && task.CreatedBy != user.UserId)
            throw new ForbiddenException("Only the project manager or the task creator can delete a task.");

        var ids = await hierarchy.GetSubtreeIdsAsync(taskId, ct);
        var subtree = await db.Tasks.Where(t => ids.Contains(t.Id)).ToListAsync(ct);
        foreach (var t in subtree) t.IsDeleted = true;
        await db.SaveChangesAsync(ct);
    }

    // ---------- Helpers ----------

    private async Task<TaskItem> GetVisibleTaskAsync(int taskId, CancellationToken ct, bool track = false)
    {
        var visibleProjectIds = access.VisibleProjects().Select(p => p.Id);
        var q = db.Tasks.Include(t => t.Project).Where(t => t.Id == taskId && visibleProjectIds.Contains(t.ProjectId));
        if (!track) q = q.AsNoTracking();
        return await q.FirstOrDefaultAsync(ct) ?? throw new NotFoundException("Task", taskId);
    }

    private async Task EnsureCanContributeAsync(Project project, CancellationToken ct)
    {
        if (access.CanManage(project)) return;
        if (!await access.IsActiveMemberAsync(project.Id, user.RequiredUserId, ct))
            throw new ForbiddenException("Only active project members can add tasks.");
    }

    private void EnsureCanEdit(Project project, TaskItem task)
    {
        if (!access.CanEditTask(project, task))
            throw new ForbiddenException("You can only change tasks assigned to or created by you.");
    }

    private static void EnsureWithinProjectDates(Project project, DateOnly? due)
    {
        if (due is null) return;
        if (due < project.StartDate)
            throw new BusinessRuleException("Due date cannot be before the project start date.", "due_before_project_start");
        if (project.EndDate is { } end && due > end)
            throw new BusinessRuleException($"Due date cannot be after the project end date ({end:yyyy-MM-dd}).", "due_after_project_end");
    }

    private async Task EnsureAssignableAsync(Project project, int? userId, CancellationToken ct)
    {
        if (userId is null) return;
        if (userId == project.ProjectManagerId) return;
        if (!await access.IsActiveMemberAsync(project.Id, userId.Value, ct))
            throw new BusinessRuleException("Tasks can only be assigned to active members of the project.", "assignee_not_member");
    }

    private async Task<TaskDto> GetDtoAsync(int id, CancellationToken ct)
        => ToDto(await db.Tasks.AsNoTracking().Where(t => t.Id == id).Select(RowProjection(Today)).SingleAsync(ct));

    // Projections are expression trees so EF translates them to a single SELECT with sub-counts.
    internal record TaskRow(
        int Id, int ProjectId, int? ParentTaskId, int Depth, string Title, string? Description, UserRef? Assignee,
        Priority Priority, TaskItemStatus Status, DateOnly? StartDate, DateOnly? DueDate, DateTime? CompletedDate,
        int? CreatedBy, DateTime CreatedDate, DateTime? ModifiedDate, int SubTaskCount, int CompletedSubTaskCount,
        bool IsOverdue, byte[] RowVersion);

    private static Expression<Func<TaskItem, TaskRow>> RowProjection(DateOnly today) => t => new TaskRow(
        t.Id, t.ProjectId, t.ParentTaskId, t.Depth, t.Title, t.Description,
        t.Assignee == null ? null : new UserRef(t.Assignee.Id, t.Assignee.FullName, t.Assignee.UserName),
        t.Priority, t.Status, t.StartDate, t.DueDate, t.CompletedDate, t.CreatedBy, t.CreatedDate, t.ModifiedDate,
        t.SubTasks.Count(c => c.Status != TaskItemStatus.Cancelled),
        t.SubTasks.Count(c => c.Status == TaskItemStatus.Done),
        t.DueDate != null && t.DueDate < today && t.Status != TaskItemStatus.Done && t.Status != TaskItemStatus.Cancelled,
        t.RowVersion);

    private static TaskDto ToDto(TaskRow r) => new(
        r.Id, r.ProjectId, r.ParentTaskId, r.Depth, r.Title, r.Description, r.Assignee, r.Priority, r.Status,
        r.StartDate, r.DueDate, r.CompletedDate, r.CreatedBy, r.CreatedDate, r.ModifiedDate,
        r.SubTaskCount, r.CompletedSubTaskCount, r.IsOverdue, r.RowVersion.ToToken());

    private static Expression<Func<TaskItem, TaskTreeBuilder.Row>> TreeRowProjection() => t => new TaskTreeBuilder.Row(
        t.Id, t.ParentTaskId, t.Depth, t.Title,
        t.Assignee == null ? null : new UserRef(t.Assignee.Id, t.Assignee.FullName, t.Assignee.UserName),
        t.Priority, t.Status, t.DueDate, t.CreatedDate, t.RowVersion);
}
