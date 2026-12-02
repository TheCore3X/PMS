using FluentValidation;
using Pms.Application.Common;
using Pms.Domain.Common;

namespace Pms.Application.Projects;

public record UserRef(int Id, string FullName, string UserName);

public record ProjectListItemDto(
    int Id, string ProjectCode, string ProjectName, ProjectStatus Status, Priority Priority,
    DateOnly StartDate, DateOnly? EndDate, UserRef ProjectManager,
    int MemberCount, int TaskCount, int CompletedTaskCount, double Progress, DateTime CreatedDate);

public record ProjectDetailsDto(
    int Id, string ProjectCode, string ProjectName, string? Description,
    DateOnly StartDate, DateOnly? EndDate, ProjectStatus Status, Priority Priority,
    UserRef ProjectManager, int? CreatedBy, DateTime CreatedDate, DateTime? ModifiedDate,
    int MemberCount, int TaskCount, int CompletedTaskCount, int OverdueTaskCount, double Progress,
    IReadOnlyList<ProjectStatus> AllowedTransitions, bool CanManage, string RowVersion);

public record CreateProjectRequest(
    string ProjectCode, string ProjectName, string? Description,
    DateOnly StartDate, DateOnly? EndDate, Priority Priority, int ProjectManagerId);

public record UpdateProjectRequest(
    string ProjectName, string? Description, DateOnly StartDate, DateOnly? EndDate,
    Priority Priority, int ProjectManagerId, string RowVersion);

public record ChangeProjectStatusRequest(ProjectStatus Status, string RowVersion, string? Comment);

public class ProjectListQuery : PageQuery
{
    public ProjectStatus? Status { get; set; }
    public Priority? Priority { get; set; }
    public int? ProjectManagerId { get; set; }
    /// <summary>Only projects where the caller is PM or active member (useful for admins).</summary>
    public bool Mine { get; set; }
}

public record ProjectMemberDto(
    int UserId, string FullName, string UserName, string Email, TeamRole TeamRole,
    bool IsActive, DateTime AssignedDate, DateTime? RemovedDate, int OpenTaskCount);

public record AddMemberRequest(int UserId, TeamRole TeamRole);

public record UpdateMemberRequest(TeamRole TeamRole, bool IsActive);

public record AuditLogDto(
    int Id, string EntityName, int EntityId, AuditAction Action, string? Changes,
    int? UserId, string? UserName, DateTime Timestamp);

public class CreateProjectValidator : AbstractValidator<CreateProjectRequest>
{
    public CreateProjectValidator()
    {
        RuleFor(x => x.ProjectCode).NotEmpty().MaximumLength(20)
            .Matches("^[A-Za-z0-9][A-Za-z0-9-_]*$").WithMessage("Project code may contain letters, digits, '-' and '_' only.");
        RuleFor(x => x.ProjectName).NotEmpty().MaximumLength(200);
        RuleFor(x => x.Description).MaximumLength(4000);
        RuleFor(x => x.Priority).IsInEnum();
        RuleFor(x => x.ProjectManagerId).GreaterThan(0);
        RuleFor(x => x.EndDate).GreaterThanOrEqualTo(x => x.StartDate)
            .When(x => x.EndDate.HasValue).WithMessage("End date must be on or after the start date.");
    }
}

public class UpdateProjectValidator : AbstractValidator<UpdateProjectRequest>
{
    public UpdateProjectValidator()
    {
        RuleFor(x => x.ProjectName).NotEmpty().MaximumLength(200);
        RuleFor(x => x.Description).MaximumLength(4000);
        RuleFor(x => x.Priority).IsInEnum();
        RuleFor(x => x.ProjectManagerId).GreaterThan(0);
        RuleFor(x => x.RowVersion).NotEmpty();
        RuleFor(x => x.EndDate).GreaterThanOrEqualTo(x => x.StartDate)
            .When(x => x.EndDate.HasValue).WithMessage("End date must be on or after the start date.");
    }
}

public class ChangeProjectStatusValidator : AbstractValidator<ChangeProjectStatusRequest>
{
    public ChangeProjectStatusValidator()
    {
        RuleFor(x => x.Status).IsInEnum();
        RuleFor(x => x.RowVersion).NotEmpty();
        RuleFor(x => x.Comment).MaximumLength(1000);
    }
}

public class AddMemberValidator : AbstractValidator<AddMemberRequest>
{
    public AddMemberValidator()
    {
        RuleFor(x => x.UserId).GreaterThan(0);
        RuleFor(x => x.TeamRole).IsInEnum();
    }
}

public class UpdateMemberValidator : AbstractValidator<UpdateMemberRequest>
{
    public UpdateMemberValidator() => RuleFor(x => x.TeamRole).IsInEnum();
}
