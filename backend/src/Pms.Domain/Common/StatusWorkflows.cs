namespace Pms.Domain.Common;

/// <summary>
/// Single source of truth for allowed status transitions. The API enforces these;
/// the UI only uses the exposed list to decide which buttons to show.
/// </summary>
public static class ProjectStatusWorkflow
{
    private static readonly IReadOnlyDictionary<ProjectStatus, ProjectStatus[]> Transitions =
        new Dictionary<ProjectStatus, ProjectStatus[]>
        {
            [ProjectStatus.Draft] = [ProjectStatus.Planning, ProjectStatus.Cancelled],
            [ProjectStatus.Planning] = [ProjectStatus.InProgress, ProjectStatus.Cancelled],
            [ProjectStatus.InProgress] = [ProjectStatus.Completed, ProjectStatus.OnHold, ProjectStatus.Cancelled],
            [ProjectStatus.OnHold] = [ProjectStatus.InProgress],
            [ProjectStatus.Completed] = [],
            [ProjectStatus.Cancelled] = []
        };

    public static IReadOnlyList<ProjectStatus> AllowedNext(ProjectStatus from) => Transitions[from];

    public static bool CanTransition(ProjectStatus from, ProjectStatus to) => Transitions[from].Contains(to);

    public static bool IsClosed(ProjectStatus s) => s is ProjectStatus.Completed or ProjectStatus.Cancelled;
}

public static class TaskStatusWorkflow
{
    private static readonly IReadOnlyDictionary<TaskItemStatus, TaskItemStatus[]> Transitions =
        new Dictionary<TaskItemStatus, TaskItemStatus[]>
        {
            [TaskItemStatus.ToDo] = [TaskItemStatus.InProgress, TaskItemStatus.Cancelled],
            [TaskItemStatus.InProgress] = [TaskItemStatus.ToDo, TaskItemStatus.Blocked, TaskItemStatus.Done, TaskItemStatus.Cancelled],
            [TaskItemStatus.Blocked] = [TaskItemStatus.InProgress, TaskItemStatus.Cancelled],
            [TaskItemStatus.Done] = [TaskItemStatus.InProgress], // re-open
            [TaskItemStatus.Cancelled] = [TaskItemStatus.ToDo]   // restore
        };

    public static IReadOnlyList<TaskItemStatus> AllowedNext(TaskItemStatus from) => Transitions[from];

    public static bool CanTransition(TaskItemStatus from, TaskItemStatus to) => Transitions[from].Contains(to);

    public static bool IsFinished(TaskItemStatus s) => s is TaskItemStatus.Done or TaskItemStatus.Cancelled;
}
