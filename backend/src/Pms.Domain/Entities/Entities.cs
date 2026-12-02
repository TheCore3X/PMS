using Pms.Domain.Common;

namespace Pms.Domain.Entities;

/// <summary>Marker for entities whose changes are written to the audit log.</summary>
public interface IAudited;

public interface ISoftDelete
{
    bool IsDeleted { get; set; }
}

public abstract class Entity
{
    public int Id { get; set; }
}

public abstract class AuditableEntity : Entity
{
    public int? CreatedBy { get; set; }
    public DateTime CreatedDate { get; set; }
    public DateTime? ModifiedDate { get; set; }

    /// <summary>SQL Server rowversion used for optimistic concurrency.</summary>
    public byte[] RowVersion { get; set; } = [];
}

public class User : AuditableEntity, IAudited
{
    public string UserName { get; set; } = "";
    public string Email { get; set; } = "";
    public string FullName { get; set; } = "";
    public string PasswordHash { get; set; } = "";
    public bool IsActive { get; set; } = true;
    public string? Department { get; set; }

    public ICollection<UserRole> UserRoles { get; set; } = new List<UserRole>();
}

public class Role : Entity
{
    public string Name { get; set; } = "";
    public string Description { get; set; } = "";
    public ICollection<UserRole> UserRoles { get; set; } = new List<UserRole>();
}

public class UserRole
{
    public int UserId { get; set; }
    public User User { get; set; } = null!;
    public int RoleId { get; set; }
    public Role Role { get; set; } = null!;
}

public class Project : AuditableEntity, IAudited, ISoftDelete
{
    public string ProjectCode { get; set; } = "";
    public string ProjectName { get; set; } = "";
    public string? Description { get; set; }
    public DateOnly StartDate { get; set; }
    public DateOnly? EndDate { get; set; }
    public ProjectStatus Status { get; private set; } = ProjectStatus.Draft;
    public Priority Priority { get; set; } = Priority.Medium;
    public int ProjectManagerId { get; set; }
    public User ProjectManager { get; set; } = null!;
    public bool IsDeleted { get; set; }

    public ICollection<ProjectMember> Members { get; set; } = new List<ProjectMember>();
    public ICollection<TaskItem> Tasks { get; set; } = new List<TaskItem>();

    public bool IsClosed => ProjectStatusWorkflow.IsClosed(Status);

    public void ChangeStatus(ProjectStatus to, bool hasUnfinishedTasks)
    {
        if (Status == to) return;
        if (!ProjectStatusWorkflow.CanTransition(Status, to))
            throw new BusinessRuleException(
                $"Project status cannot change from {Status} to {to}.", "invalid_status_transition");
        if (to == ProjectStatus.Completed && hasUnfinishedTasks)
            throw new BusinessRuleException(
                "A project cannot be completed while it has unfinished tasks.", "unfinished_tasks");
        Status = to;
    }

    public void EnsureEditable()
    {
        if (IsClosed)
            throw new BusinessRuleException($"Project is {Status} and can no longer be modified.", "project_closed");
    }
}

public class ProjectMember : Entity, IAudited
{
    public int ProjectId { get; set; }
    public Project Project { get; set; } = null!;
    public int UserId { get; set; }
    public User User { get; set; } = null!;
    public TeamRole TeamRole { get; set; }
    public bool IsActive { get; set; } = true;
    public DateTime AssignedDate { get; set; }
    public DateTime? RemovedDate { get; set; }
}

public class TaskItem : AuditableEntity, IAudited, ISoftDelete
{
    public int ProjectId { get; set; }
    public Project Project { get; set; } = null!;
    public int? ParentTaskId { get; set; }
    public TaskItem? ParentTask { get; set; }
    public ICollection<TaskItem> SubTasks { get; set; } = new List<TaskItem>();

    public string Title { get; set; } = "";
    public string? Description { get; set; }
    public int? AssignedTo { get; set; }
    public User? Assignee { get; set; }
    public Priority Priority { get; set; } = Priority.Medium;
    public TaskItemStatus Status { get; private set; } = TaskItemStatus.ToDo;
    public DateOnly? StartDate { get; set; }
    public DateOnly? DueDate { get; set; }
    public DateTime? CompletedDate { get; private set; }
    /// <summary>0 for top-level tasks; denormalised to make depth queries and indentation cheap.</summary>
    public int Depth { get; set; }
    public bool IsDeleted { get; set; }

    public void ChangeStatus(TaskItemStatus to, bool hasUnfinishedChildren, DateTime now)
    {
        if (Status == to) return;
        if (!TaskStatusWorkflow.CanTransition(Status, to))
            throw new BusinessRuleException(
                $"Task status cannot change from {Status} to {to}.", "invalid_status_transition");
        if (to == TaskItemStatus.Done && hasUnfinishedChildren)
            throw new BusinessRuleException(
                "A task cannot be completed while it has unfinished subtasks.", "unfinished_subtasks");

        Status = to;
        if (to == TaskItemStatus.InProgress && StartDate is null) StartDate = DateOnly.FromDateTime(now);
        CompletedDate = to == TaskItemStatus.Done ? now : null;
    }
}

public class AuditLog : Entity
{
    public string EntityName { get; set; } = "";
    public int EntityId { get; set; }
    /// <summary>Project the change belongs to, so a project's history is one indexed query.</summary>
    public int? ProjectId { get; set; }
    public AuditAction Action { get; set; }
    /// <summary>JSON: { "Field": { "old": ..., "new": ... } }</summary>
    public string? Changes { get; set; }
    public int? UserId { get; set; }
    public string? UserName { get; set; }
    public DateTime Timestamp { get; set; }
}
