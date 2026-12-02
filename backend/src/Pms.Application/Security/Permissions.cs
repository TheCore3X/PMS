namespace Pms.Application.Security;

public static class Roles
{
    public const string Admin = "Admin";
    public const string ProjectManager = "ProjectManager";
    public const string Member = "Member";

    public static readonly string[] All = [Admin, ProjectManager, Member];
}

/// <summary>
/// Coarse-grained permissions. They are issued as JWT claims and each one is an ASP.NET Core
/// authorization policy. Resource-level rules ("is this caller the PM of *this* project?")
/// are enforced inside the application services on top of these.
/// </summary>
public static class Permissions
{
    public const string ProjectsView = "projects.view";
    public const string ProjectsCreate = "projects.create";
    public const string ProjectsManage = "projects.manage";
    public const string TasksManage = "tasks.manage";
    public const string UsersView = "users.view";
    public const string UsersManage = "users.manage";
    public const string DashboardView = "dashboard.view";
    public const string AuditView = "audit.view";

    public static readonly string[] All =
        [ProjectsView, ProjectsCreate, ProjectsManage, TasksManage, UsersView, UsersManage, DashboardView, AuditView];

    private static readonly Dictionary<string, string[]> ByRole = new()
    {
        [Roles.Admin] = All,
        [Roles.ProjectManager] =
            [ProjectsView, ProjectsCreate, ProjectsManage, TasksManage, UsersView, DashboardView, AuditView],
        [Roles.Member] = [ProjectsView, TasksManage, UsersView, DashboardView, AuditView]
    };

    public static IReadOnlyList<string> ForRole(string role) =>
        ByRole.TryGetValue(role, out var p) ? p : [];

    public static IReadOnlyCollection<string> ForRoles(IEnumerable<string> roles) =>
        roles.SelectMany(ForRole).Distinct().OrderBy(x => x).ToArray();
}
