using Microsoft.EntityFrameworkCore;
using Pms.Application.Common;
using Pms.Domain.Common;

namespace Pms.Application.Dashboard;

public record StatusCount(string Status, int Count);

public record ProjectProgressDto(int Id, string ProjectCode, string ProjectName, ProjectStatus Status,
    DateOnly? EndDate, int TaskCount, int CompletedTaskCount, int OverdueTaskCount, double Progress);

public record UpcomingTaskDto(int Id, int ProjectId, string ProjectCode, string Title, TaskItemStatus Status,
    Priority Priority, DateOnly? DueDate, bool IsOverdue, string? AssigneeName);

public record DashboardDto(
    int TotalProjects, int ActiveProjects, int TotalTasks, int CompletedTasks, int OverdueTasks, int MyOpenTasks,
    IReadOnlyList<StatusCount> ProjectsByStatus, IReadOnlyList<StatusCount> TasksByStatus,
    IReadOnlyList<StatusCount> TasksByPriority, IReadOnlyList<ProjectProgressDto> ActiveProjectProgress,
    IReadOnlyList<UpcomingTaskDto> UpcomingTasks);

/// <summary>
/// Dashboard figures are computed with GROUP BY / COUNT on the server, scoped to the projects the
/// caller can see. For very large tenants this is the place to add caching or a reporting replica.
/// </summary>
public class DashboardService(IAppDbContext db, ICurrentUser user, ProjectAccess access, TimeProvider clock)
{
    public async Task<DashboardDto> GetAsync(CancellationToken ct)
    {
        var today = DateOnly.FromDateTime(clock.GetUtcNow().UtcDateTime);
        var me = user.RequiredUserId;
        var projects = access.VisibleProjects().AsNoTracking();
        var projectIds = projects.Select(p => p.Id);
        var tasks = db.Tasks.AsNoTracking().Where(t => projectIds.Contains(t.ProjectId));
        var open = tasks.Where(t => t.Status != TaskItemStatus.Done && t.Status != TaskItemStatus.Cancelled);

        var projectsByStatus = await projects.GroupBy(p => p.Status)
            .Select(g => new { g.Key, Count = g.Count() }).ToListAsync(ct);
        var tasksByStatus = await tasks.GroupBy(t => t.Status)
            .Select(g => new { g.Key, Count = g.Count() }).ToListAsync(ct);
        var tasksByPriority = await open.GroupBy(t => t.Priority)
            .Select(g => new { g.Key, Count = g.Count() }).ToListAsync(ct);

        var overdue = await open.CountAsync(t => t.DueDate != null && t.DueDate < today, ct);
        var myOpen = await open.CountAsync(t => t.AssignedTo == me, ct);

        var progress = await projects
            .Where(p => p.Status == ProjectStatus.InProgress || p.Status == ProjectStatus.Planning || p.Status == ProjectStatus.OnHold)
            .OrderBy(p => p.EndDate == null).ThenBy(p => p.EndDate).Take(8)
            .Select(p => new
            {
                p.Id, p.ProjectCode, p.ProjectName, p.Status, p.EndDate,
                Total = p.Tasks.Count(t => t.Status != TaskItemStatus.Cancelled),
                Done = p.Tasks.Count(t => t.Status == TaskItemStatus.Done),
                Overdue = p.Tasks.Count(t => t.DueDate != null && t.DueDate < today && t.Status != TaskItemStatus.Done && t.Status != TaskItemStatus.Cancelled)
            }).ToListAsync(ct);

        var upcoming = await open.Where(t => t.DueDate != null && (t.AssignedTo == me || user.IsAdmin || t.Project.ProjectManagerId == me))
            .OrderBy(t => t.DueDate).Take(10)
            .Select(t => new UpcomingTaskDto(t.Id, t.ProjectId, t.Project.ProjectCode, t.Title, t.Status, t.Priority,
                t.DueDate, t.DueDate != null && t.DueDate < today, t.Assignee == null ? null : t.Assignee.FullName))
            .ToListAsync(ct);

        int ProjCount(params ProjectStatus[] s) => projectsByStatus.Where(x => s.Contains(x.Key)).Sum(x => x.Count);
        int TaskCount(params TaskItemStatus[] s) => tasksByStatus.Where(x => s.Contains(x.Key)).Sum(x => x.Count);

        return new DashboardDto(
            TotalProjects: projectsByStatus.Sum(x => x.Count),
            ActiveProjects: ProjCount(ProjectStatus.InProgress),
            TotalTasks: tasksByStatus.Where(x => x.Key != TaskItemStatus.Cancelled).Sum(x => x.Count),
            CompletedTasks: TaskCount(TaskItemStatus.Done),
            OverdueTasks: overdue,
            MyOpenTasks: myOpen,
            ProjectsByStatus: Enum.GetValues<ProjectStatus>()
                .Select(s => new StatusCount(s.ToString(), ProjCount(s))).ToList(),
            TasksByStatus: Enum.GetValues<TaskItemStatus>()
                .Select(s => new StatusCount(s.ToString(), TaskCount(s))).ToList(),
            TasksByPriority: Enum.GetValues<Priority>()
                .Select(p => new StatusCount(p.ToString(), tasksByPriority.Where(x => x.Key == p).Sum(x => x.Count))).ToList(),
            ActiveProjectProgress: progress.Select(p => new ProjectProgressDto(p.Id, p.ProjectCode, p.ProjectName, p.Status,
                p.EndDate, p.Total, p.Done, p.Overdue, p.Total == 0 ? 0 : Math.Round(p.Done * 100.0 / p.Total, 1))).ToList(),
            UpcomingTasks: upcoming);
    }
}
