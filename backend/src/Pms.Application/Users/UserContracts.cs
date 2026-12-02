using FluentValidation;
using Pms.Application.Common;
using Pms.Application.Security;

namespace Pms.Application.Users;

public record LoginRequest(string UserName, string Password);

public record CurrentUserDto(int Id, string UserName, string FullName, string Email,
    IReadOnlyCollection<string> Roles, IReadOnlyCollection<string> Permissions);

public record LoginResponse(string AccessToken, DateTime ExpiresAt, CurrentUserDto User);

public record UserDto(int Id, string UserName, string Email, string FullName, string? Department,
    bool IsActive, IReadOnlyList<string> Roles, DateTime CreatedDate, string RowVersion);

public record UserLookupDto(int Id, string FullName, string UserName, string Email);

public record CreateUserRequest(string UserName, string Email, string FullName, string? Department,
    string Password, IReadOnlyList<string> Roles);

public record UpdateUserRequest(string Email, string FullName, string? Department, bool IsActive,
    IReadOnlyList<string> Roles, string RowVersion);

public record ResetPasswordRequest(string NewPassword);

public record ChangeOwnPasswordRequest(string CurrentPassword, string NewPassword);

public record RoleDto(int Id, string Name, string Description, IReadOnlyList<string> Permissions, int UserCount);

public class UserListQuery : PageQuery
{
    public string? Role { get; set; }
    public bool? IsActive { get; set; }
}

internal static class PasswordRules
{
    public static IRuleBuilderOptions<T, string> StrongPassword<T>(this IRuleBuilder<T, string> rule) =>
        rule.NotEmpty().MinimumLength(8).MaximumLength(128)
            .Matches("[A-Z]").WithMessage("Password must contain an upper-case letter.")
            .Matches("[a-z]").WithMessage("Password must contain a lower-case letter.")
            .Matches("[0-9]").WithMessage("Password must contain a digit.");

    public static IRuleBuilderOptions<T, IReadOnlyList<string>> ValidRoles<T>(this IRuleBuilder<T, IReadOnlyList<string>> rule) =>
        rule.NotEmpty().WithMessage("At least one role is required.")
            .Must(r => r.All(x => Roles.All.Contains(x))).WithMessage($"Roles must be among: {string.Join(", ", Roles.All)}.");
}

public class LoginValidator : AbstractValidator<LoginRequest>
{
    public LoginValidator()
    {
        RuleFor(x => x.UserName).NotEmpty().MaximumLength(100);
        RuleFor(x => x.Password).NotEmpty().MaximumLength(128);
    }
}

public class CreateUserValidator : AbstractValidator<CreateUserRequest>
{
    public CreateUserValidator()
    {
        RuleFor(x => x.UserName).NotEmpty().MaximumLength(100).Matches("^[a-zA-Z0-9._-]+$")
            .WithMessage("User name may contain letters, digits, '.', '_' and '-' only.");
        RuleFor(x => x.Email).NotEmpty().EmailAddress().MaximumLength(256);
        RuleFor(x => x.FullName).NotEmpty().MaximumLength(200);
        RuleFor(x => x.Department).MaximumLength(100);
        RuleFor(x => x.Password).StrongPassword();
        RuleFor(x => x.Roles).ValidRoles();
    }
}

public class UpdateUserValidator : AbstractValidator<UpdateUserRequest>
{
    public UpdateUserValidator()
    {
        RuleFor(x => x.Email).NotEmpty().EmailAddress().MaximumLength(256);
        RuleFor(x => x.FullName).NotEmpty().MaximumLength(200);
        RuleFor(x => x.Department).MaximumLength(100);
        RuleFor(x => x.Roles).ValidRoles();
        RuleFor(x => x.RowVersion).NotEmpty();
    }
}

public class ResetPasswordValidator : AbstractValidator<ResetPasswordRequest>
{
    public ResetPasswordValidator() => RuleFor(x => x.NewPassword).StrongPassword();
}

public class ChangeOwnPasswordValidator : AbstractValidator<ChangeOwnPasswordRequest>
{
    public ChangeOwnPasswordValidator()
    {
        RuleFor(x => x.CurrentPassword).NotEmpty();
        RuleFor(x => x.NewPassword).StrongPassword().NotEqual(x => x.CurrentPassword)
            .WithMessage("New password must differ from the current one.");
    }
}
