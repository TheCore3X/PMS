namespace Pms.Domain.Common;

public enum ProjectStatus
{
    Draft = 0,
    Planning = 1,
    InProgress = 2,
    OnHold = 3,
    Completed = 4,
    Cancelled = 5
}

/// <summary>Named TaskItemStatus to avoid clashing with System.Threading.Tasks.TaskStatus.</summary>
public enum TaskItemStatus
{
    ToDo = 0,
    InProgress = 1,
    Blocked = 2,
    Done = 3,
    Cancelled = 4
}

public enum Priority
{
    Low = 0,
    Medium = 1,
    High = 2,
    Critical = 3
}

/// <summary>Role a user plays inside a specific project team (not a system role).</summary>
public enum TeamRole
{
    Developer = 0,
    Tester = 1,
    Designer = 2,
    Analyst = 3,
    TechLead = 4,
    Other = 5
}

public enum AuditAction
{
    Created = 0,
    Updated = 1,
    Deleted = 2,
    StatusChanged = 3
}
