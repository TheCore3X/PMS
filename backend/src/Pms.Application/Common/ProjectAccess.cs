using Microsoft.EntityFrameworkCore;
using Pms.Domain.Common;
using Pms.Domain.Entities;

namespace Pms.Application.Common;

/// <summary>
/// Resource-level authorization for projects. Permission claims say *what kind* of action a user
/// may perform; this class decides *on which projects*.
///  - Admin: every project.
///  - Project manager of the project: full management.
///  - Active team member: read access, and may work on tasks.
/// Projects a caller cannot see are reported as 404 (not 403) so ids cannot be probed.
/// </summary>
public class ProjectAccess(IAppDbContext db, ICurrentUser user)
{
    public IQueryable<Project> VisibleProjects()
    {
        if (user.IsAdmin) return db.Projects;
        var me = user.RequiredUserId;
        return db.Projects.Where(p => p.ProjectManagerId == me ||
                                      p.Members.Any(m => m.UserId == me && m.IsActive));
    }

    public async Task<Project> GetVisibleAsync(int projectId, CancellationToken ct)
        => await VisibleProjects().FirstOrDefaultAsync(p => p.Id == projectId, ct)
           ?? throw new NotFoundException("Project", projectId);

    public bool CanManage(Project project) => user.IsAdmin || project.ProjectManagerId == user.UserId;

    public async Task<Project> GetManageableAsync(int projectId, CancellationToken ct)
    {
        var project = await GetVisibleAsync(projectId, ct);
        if (!CanManage(project))
            throw new ForbiddenException("Only the project manager or an administrator can manage this project.");
        return project;
    }

    public async Task<bool> IsActiveMemberAsync(int projectId, int userId, CancellationToken ct)
        => await db.ProjectMembers.AnyAsync(m => m.ProjectId == projectId && m.UserId == userId && m.IsActive, ct);

    /// <summary>Can the caller create/edit/move this task? PM/admin always; members only their own tasks.</summary>
    public bool CanEditTask(Project project, TaskItem task)
    {
        if (CanManage(project)) return true;
        var me = user.UserId;
        return task.AssignedTo == me || task.CreatedBy == me;
    }
}
