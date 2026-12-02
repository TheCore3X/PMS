using FluentValidation;
using Pms.Application.Common;
using Pms.Application.Projects;
using Pms.Domain.Common;

namespace Pms.Application.Tasks;

public record TaskDto(
    int Id, int ProjectId, int? ParentTaskId, int Depth, string Title, string? Description,
    UserRef? Assignee, Priority Priority, TaskItemStatus Status,
    DateOnly? StartDate, DateOnly? DueDate, DateTime? CompletedDate,
    int? CreatedBy, DateTime CreatedDate, DateTime? ModifiedDate,
    int SubTaskCount, int CompletedSubTaskCount, bool IsOverdue, string RowVersion);

/// <summary>
/// Nested representation of the hierarchy. Each node carries its own children plus a
/// roll-up of the whole subtree so the UI can show progress without walking the tree.
/// </summary>
public record TaskTreeNodeDto(
    int Id, int? ParentTaskId, int Depth, string Title, UserRef? Assignee, Priority Priority,
    TaskItemStatus Status, DateOnly? DueDate, bool IsOverdue,
    int DescendantCount, int CompletedDescendantCount, string RowVersion,
    IReadOnlyList<TaskTreeNodeDto> Children);

public record TaskDetailsDto(
    TaskDto Task, string ProjectCode, string ProjectName,
    IReadOnlyList<TaskBreadcrumbDto> Ancestors,
    IReadOnlyList<TaskDto> SubTasks,
    IReadOnlyList<TaskItemStatus> AllowedTransitions,
    bool CanEdit);

public record TaskBreadcrumbDto(int Id, string Title, TaskItemStatus Status);

public record CreateTaskRequest(
    string Title, string? Description, int? AssignedTo, Priority Priority,
    DateOnly? StartDate, DateOnly? DueDate);

public record UpdateTaskRequest(
    string Title, string? Description, int? AssignedTo, Priority Priority,
    DateOnly? StartDate, DateOnly? DueDate, string RowVersion);

public record ChangeTaskStatusRequest(TaskItemStatus Status, string RowVersion, string? Comment);

public class TaskListQuery : PageQuery
{
    public TaskItemStatus? Status { get; set; }
    public Priority? Priority { get; set; }
    public int? AssignedTo { get; set; }
    /// <summary>null: all levels; set: only direct children of that task.</summary>
    public int? ParentTaskId { get; set; }
    public bool TopLevelOnly { get; set; }
    public bool OverdueOnly { get; set; }
}

public class MyTasksQuery : PageQuery
{
    public TaskItemStatus? Status { get; set; }
    public bool IncludeFinished { get; set; }
}

public record MyTaskDto(TaskDto Task, string ProjectCode, string ProjectName);

public abstract class TaskRequestValidatorBase<T> : AbstractValidator<T>
{
    protected void Common(
        System.Linq.Expressions.Expression<Func<T, string>> title,
        System.Linq.Expressions.Expression<Func<T, string?>> description,
        System.Linq.Expressions.Expression<Func<T, Priority>> priority,
        Func<T, DateOnly?> start, Func<T, DateOnly?> due)
    {
        RuleFor(title).NotEmpty().MaximumLength(300);
        RuleFor(description).MaximumLength(4000);
        RuleFor(priority).IsInEnum();
        RuleFor(x => x).Must(x => start(x) is null || due(x) is null || due(x) >= start(x))
            .WithName("DueDate").WithMessage("Due date must be on or after the start date.");
    }
}

public class CreateTaskValidator : TaskRequestValidatorBase<CreateTaskRequest>
{
    public CreateTaskValidator() => Common(x => x.Title, x => x.Description, x => x.Priority, x => x.StartDate, x => x.DueDate);
}

public class UpdateTaskValidator : TaskRequestValidatorBase<UpdateTaskRequest>
{
    public UpdateTaskValidator()
    {
        Common(x => x.Title, x => x.Description, x => x.Priority, x => x.StartDate, x => x.DueDate);
        RuleFor(x => x.RowVersion).NotEmpty();
    }
}

public class ChangeTaskStatusValidator : AbstractValidator<ChangeTaskStatusRequest>
{
    public ChangeTaskStatusValidator()
    {
        RuleFor(x => x.Status).IsInEnum();
        RuleFor(x => x.RowVersion).NotEmpty();
        RuleFor(x => x.Comment).MaximumLength(1000);
    }
}
