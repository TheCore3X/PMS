using System.Linq.Expressions;
using Microsoft.EntityFrameworkCore;
using Pms.Application.Common;
using Pms.Application.Security;
using Pms.Domain.Common;
using Pms.Domain.Entities;

namespace Pms.Application.Projects;

public class ProjectService(
    IAppDbContext db, ICurrentUser user, ProjectAccess access, AuditContext auditContext, TimeProvider clock)
{
    private static readonly IReadOnlyDictionary<string, Expression<Func<Project, object?>>> SortColumns =
        new Dictionary<string, Expression<Func<Project, object?>>>(StringComparer.OrdinalIgnoreCase)
        {
            ["projectCode"] = p => p.ProjectCode,
            ["projectName"] = p => p.ProjectName,
            ["status"] = p => p.Status,
            ["priority"] = p => p.Priority,
            ["startDate"] = p => p.StartDate,
            ["endDate"] = p => p.EndDate,
            ["createdDate"] = p => p.CreatedDate
        };

    public async Task<PagedResult<ProjectListItemDto>> ListAsync(ProjectListQuery q, CancellationToken ct)
    {
        var query = access.VisibleProjects().AsNoTracking();

        if (q.Mine)
        {
            var me = user.RequiredUserId;
            query = query.Where(p => p.ProjectManagerId == me || p.Members.Any(m => m.UserId == me && m.IsActive));
        }
        if (!string.IsNullOrWhiteSpace(q.Search))
        {
            var s = q.Search.Trim();
            query = query.Where(p => p.ProjectName.Contains(s) || p.ProjectCode.Contains(s));
        }
        if (q.Status is { } status) query = query.Where(p => p.Status == status);
        if (q.Priority is { } priority) query = query.Where(p => p.Priority == priority);
        if (q.ProjectManagerId is { } pm) query = query.Where(p => p.ProjectManagerId == pm);

        // Aggregates are computed by SQL Server in the same query (correlated sub-selects), not in memory.
        var projected = query.SortBy(q, SortColumns, "createdDate").Select(p => new
        {
            p.Id, p.ProjectCode, p.ProjectName, p.Status, p.Priority, p.StartDate, p.EndDate, p.CreatedDate,
            Pm = new UserRef(p.ProjectManager.Id, p.ProjectManager.FullName, p.ProjectManager.UserName),
            MemberCount = p.Members.Count(m => m.IsActive),
            TaskCount = p.Tasks.Count(t => t.Status != TaskItemStatus.Cancelled),
            Completed = p.Tasks.Count(t => t.Status == TaskItemStatus.Done)
        });

        var page = await projected.ToPagedAsync(q, ct);
        var items = page.Items.Select(p => new ProjectListItemDto(
            p.Id, p.ProjectCode, p.ProjectName, p.Status, p.Priority, p.StartDate, p.EndDate, p.Pm,
            p.MemberCount, p.TaskCount, p.Completed, Progress(p.Completed, p.TaskCount), p.CreatedDate)).ToList();
        return new PagedResult<ProjectListItemDto>(items, page.TotalCount, page.Page, page.PageSize);
    }

    public async Task<ProjectDetailsDto> GetAsync(int id, CancellationToken ct)
    {
        var today = DateOnly.FromDateTime(clock.GetUtcNow().UtcDateTime);
        var p = await access.VisibleProjects().AsNoTracking().Where(p => p.Id == id).Select(p => new
        {
            Project = p,
            Pm = new UserRef(p.ProjectManager.Id, p.ProjectManager.FullName, p.ProjectManager.UserName),
            MemberCount = p.Members.Count(m => m.IsActive),
            TaskCount = p.Tasks.Count(t => t.Status != TaskItemStatus.Cancelled),
            Completed = p.Tasks.Count(t => t.Status == TaskItemStatus.Done),
            Overdue = p.Tasks.Count(t => t.DueDate != null && t.DueDate < today &&
                                         t.Status != TaskItemStatus.Done && t.Status != TaskItemStatus.Cancelled)
        }).FirstOrDefaultAsync(ct) ?? throw new NotFoundException("Project", id);

        var pr = p.Project;
        var canManage = access.CanManage(pr);
        return new ProjectDetailsDto(pr.Id, pr.ProjectCode, pr.ProjectName, pr.Description, pr.StartDate, pr.EndDate,
            pr.Status, pr.Priority, p.Pm, pr.CreatedBy, pr.CreatedDate, pr.ModifiedDate,
            p.MemberCount, p.TaskCount, p.Completed, p.Overdue, Progress(p.Completed, p.TaskCount),
            canManage ? ProjectStatusWorkflow.AllowedNext(pr.Status) : [], canManage, pr.RowVersion.ToToken());
    }

    public async Task<ProjectDetailsDto> CreateAsync(CreateProjectRequest r, CancellationToken ct)
    {
        if (!user.IsAdmin && r.ProjectManagerId != user.UserId)
            throw new ForbiddenException("Only administrators can create projects on behalf of another project manager.");

        await EnsureValidManagerAsync(r.ProjectManagerId, ct);
        var code = r.ProjectCode.Trim().ToUpperInvariant();
        if (await db.Projects.IgnoreQueryFilters().AnyAsync(p => p.ProjectCode == code, ct))
            throw new ConflictException($"Project code '{code}' is already in use.");

        var project = new Project
        {
            ProjectCode = code,
            ProjectName = r.ProjectName.Trim(),
            Description = r.Description?.Trim(),
            StartDate = r.StartDate,
            EndDate = r.EndDate,
            Priority = r.Priority,
            ProjectManagerId = r.ProjectManagerId
        };
        db.Projects.Add(project);
        await db.SaveChangesAsync(ct); // unique index still guards against a race on ProjectCode
        return await GetAsync(project.Id, ct);
    }

    public async Task<ProjectDetailsDto> UpdateAsync(int id, UpdateProjectRequest r, CancellationToken ct)
    {
        var project = await access.GetManageableAsync(id, ct);
        project.EnsureEditable();
        db.ApplyClientRowVersion(project, r.RowVersion);

        if (project.ProjectManagerId != r.ProjectManagerId)
        {
            if (!user.IsAdmin)
                throw new ForbiddenException("Only administrators can reassign the project manager.");
            await EnsureValidManagerAsync(r.ProjectManagerId, ct);
        }

        if (r.EndDate is { } end)
        {
            var lateTask = await db.Tasks.AnyAsync(t => t.ProjectId == id && t.DueDate > end, ct);
            if (lateTask)
                throw new BusinessRuleException("Some tasks are due after the new end date. Adjust them first.", "tasks_after_end_date");
        }

        project.ProjectName = r.ProjectName.Trim();
        project.Description = r.Description?.Trim();
        project.StartDate = r.StartDate;
        project.EndDate = r.EndDate;
        project.Priority = r.Priority;
        project.ProjectManagerId = r.ProjectManagerId;
        await db.SaveChangesAsync(ct);
        return await GetAsync(id, ct);
    }

    public async Task<ProjectDetailsDto> ChangeStatusAsync(int id, ChangeProjectStatusRequest r, CancellationToken ct)
    {
        var project = await access.GetManageableAsync(id, ct);
        db.ApplyClientRowVersion(project, r.RowVersion);

        var unfinished = r.Status == ProjectStatus.Completed && await db.Tasks.AnyAsync(t =>
            t.ProjectId == id && t.Status != TaskItemStatus.Done && t.Status != TaskItemStatus.Cancelled, ct);

        project.ChangeStatus(r.Status, unfinished);
        auditContext.Comment = r.Comment;
        await db.SaveChangesAsync(ct);
        return await GetAsync(id, ct);
    }

    public async Task DeleteAsync(int id, CancellationToken ct)
    {
        var project = await access.GetManageableAsync(id, ct);
        if (project.Status is not (ProjectStatus.Draft or ProjectStatus.Planning or ProjectStatus.Cancelled))
            throw new BusinessRuleException(
                "Only Draft, Planning or Cancelled projects can be deleted. Cancel the project first.", "project_not_deletable");

        // Soft delete: history and audit trail stay intact; global query filters hide the rows.
        project.IsDeleted = true;
        var tasks = await db.Tasks.Where(t => t.ProjectId == id).ToListAsync(ct);
        foreach (var t in tasks) t.IsDeleted = true;
        await db.SaveChangesAsync(ct);
    }

    // ---------- Team ----------

    public async Task<IReadOnlyList<ProjectMemberDto>> GetMembersAsync(int projectId, bool includeInactive, CancellationToken ct)
    {
        await access.GetVisibleAsync(projectId, ct);
        var q = db.ProjectMembers.AsNoTracking().Where(m => m.ProjectId == projectId);
        if (!includeInactive) q = q.Where(m => m.IsActive);

        return await q.OrderByDescending(m => m.IsActive).ThenBy(m => m.User.FullName)
            .Select(m => new ProjectMemberDto(
                m.UserId, m.User.FullName, m.User.UserName, m.User.Email, m.TeamRole, m.IsActive,
                m.AssignedDate, m.RemovedDate,
                db.Tasks.Count(t => t.ProjectId == projectId && t.AssignedTo == m.UserId &&
                                    t.Status != TaskItemStatus.Done && t.Status != TaskItemStatus.Cancelled)))
            .ToListAsync(ct);
    }

    public async Task<ProjectMemberDto> AddMemberAsync(int projectId, AddMemberRequest r, CancellationToken ct)
    {
        var project = await access.GetManageableAsync(projectId, ct);
        project.EnsureEditable();

        var target = await db.Users.FirstOrDefaultAsync(u => u.Id == r.UserId, ct)
                     ?? throw new NotFoundException("User", r.UserId);
        if (!target.IsActive) throw new BusinessRuleException("Inactive users cannot be added to a project.", "user_inactive");

        var existing = await db.ProjectMembers.FirstOrDefaultAsync(m => m.ProjectId == projectId && m.UserId == r.UserId, ct);
        var now = clock.GetUtcNow().UtcDateTime;
        if (existing is null)
        {
            db.ProjectMembers.Add(new ProjectMember
            {
                ProjectId = projectId, UserId = r.UserId, TeamRole = r.TeamRole, IsActive = true, AssignedDate = now
            });
        }
        else if (existing.IsActive)
        {
            throw new ConflictException($"{target.FullName} is already a member of this project.");
        }
        else
        {
            // Re-activate the existing assignment instead of creating duplicates: keeps one row per (project,user).
            existing.IsActive = true;
            existing.TeamRole = r.TeamRole;
            existing.AssignedDate = now;
            existing.RemovedDate = null;
        }
        await db.SaveChangesAsync(ct);
        return (await GetMembersAsync(projectId, true, ct)).First(m => m.UserId == r.UserId);
    }

    public async Task<ProjectMemberDto> UpdateMemberAsync(int projectId, int userId, UpdateMemberRequest r, CancellationToken ct)
    {
        var project = await access.GetManageableAsync(projectId, ct);
        project.EnsureEditable();
        var member = await db.ProjectMembers.FirstOrDefaultAsync(m => m.ProjectId == projectId && m.UserId == userId, ct)
                     ?? throw new NotFoundException("Project member", userId);

        if (member.IsActive && !r.IsActive) await DeactivateAsync(member, unassignTasks: false, ct);
        else if (!member.IsActive && r.IsActive)
        {
            member.IsActive = true;
            member.RemovedDate = null;
            member.AssignedDate = clock.GetUtcNow().UtcDateTime;
        }
        member.TeamRole = r.TeamRole;
        await db.SaveChangesAsync(ct);
        return (await GetMembersAsync(projectId, true, ct)).First(m => m.UserId == userId);
    }

    public async Task RemoveMemberAsync(int projectId, int userId, bool unassignTasks, CancellationToken ct)
    {
        var project = await access.GetManageableAsync(projectId, ct);
        project.EnsureEditable();
        var member = await db.ProjectMembers.FirstOrDefaultAsync(m => m.ProjectId == projectId && m.UserId == userId && m.IsActive, ct)
                     ?? throw new NotFoundException("Project member", userId);
        await DeactivateAsync(member, unassignTasks, ct);
        await db.SaveChangesAsync(ct);
    }

    /// <summary>
    /// Removal is a soft deactivation so assignment history survives. A member with open tasks
    /// is only removed when the caller explicitly asks for those tasks to be unassigned.
    /// </summary>
    private async Task DeactivateAsync(ProjectMember member, bool unassignTasks, CancellationToken ct)
    {
        var openTasks = await db.Tasks.Where(t => t.ProjectId == member.ProjectId && t.AssignedTo == member.UserId &&
                                                  t.Status != TaskItemStatus.Done && t.Status != TaskItemStatus.Cancelled)
            .ToListAsync(ct);
        if (openTasks.Count > 0 && !unassignTasks)
            throw new BusinessRuleException(
                $"The member still has {openTasks.Count} open task(s). Reassign them or remove with unassignTasks=true.",
                "member_has_open_tasks");
        foreach (var t in openTasks) t.AssignedTo = null;

        member.IsActive = false;
        member.RemovedDate = clock.GetUtcNow().UtcDateTime;
    }

    // ---------- History ----------

    public async Task<PagedResult<AuditLogDto>> GetHistoryAsync(int projectId, PageQuery q, CancellationToken ct)
    {
        await access.GetVisibleAsync(projectId, ct);
        return await db.AuditLogs.AsNoTracking().Where(a => a.ProjectId == projectId)
            .OrderByDescending(a => a.Timestamp).ThenByDescending(a => a.Id)
            .Select(a => new AuditLogDto(a.Id, a.EntityName, a.EntityId, a.Action, a.Changes, a.UserId, a.UserName, a.Timestamp))
            .ToPagedAsync(q, ct);
    }

    private async Task EnsureValidManagerAsync(int userId, CancellationToken ct)
    {
        var ok = await db.Users.AnyAsync(u => u.Id == userId && u.IsActive &&
            u.UserRoles.Any(ur => ur.Role.Name == Roles.ProjectManager || ur.Role.Name == Roles.Admin), ct);
        if (!ok)
            throw new BusinessRuleException("The project manager must be an active user with the ProjectManager or Admin role.", "invalid_manager");
    }

    internal static double Progress(int completed, int total) =>
        total == 0 ? 0 : Math.Round(completed * 100.0 / total, 1);
}
