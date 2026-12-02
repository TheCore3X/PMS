using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Pms.Application.Common;
using Pms.Application.Dashboard;
using Pms.Application.Projects;
using Pms.Application.Security;
using Pms.Application.Tasks;
using Pms.Application.Users;

namespace Pms.Api.Controllers;

[ApiController]
[Authorize]
[Produces("application/json")]
[ProducesResponseType(typeof(ProblemDetails), 401)]
[ProducesResponseType(typeof(ProblemDetails), 403)]
public abstract class ApiControllerBase : ControllerBase;

[Route("api/auth")]
public class AuthController(AuthService auth) : ApiControllerBase
{
    /// <summary>Exchange credentials for a JWT access token. Rate limited per client IP.</summary>
    [HttpPost("login"), AllowAnonymous, EnableRateLimiting("login")]
    public Task<LoginResponse> Login(LoginRequest request, CancellationToken ct) => auth.LoginAsync(request, ct);

    [HttpGet("me")]
    public Task<CurrentUserDto> Me(CancellationToken ct) => auth.MeAsync(ct);

    [HttpPut("password")]
    public async Task<IActionResult> ChangePassword(ChangeOwnPasswordRequest request, CancellationToken ct)
    {
        await auth.ChangeOwnPasswordAsync(request, ct);
        return NoContent();
    }
}

[Route("api/projects")]
public class ProjectsController(ProjectService projects, TaskService tasks) : ApiControllerBase
{
    [HttpGet, Authorize(Policy = Permissions.ProjectsView)]
    public Task<PagedResult<ProjectListItemDto>> List([FromQuery] ProjectListQuery query, CancellationToken ct)
        => projects.ListAsync(query, ct);

    [HttpGet("{id:int}"), Authorize(Policy = Permissions.ProjectsView)]
    public Task<ProjectDetailsDto> Get(int id, CancellationToken ct) => projects.GetAsync(id, ct);

    [HttpPost, Authorize(Policy = Permissions.ProjectsCreate)]
    [ProducesResponseType(typeof(ProjectDetailsDto), 201)]
    public async Task<IActionResult> Create(CreateProjectRequest request, CancellationToken ct)
    {
        var created = await projects.CreateAsync(request, ct);
        return CreatedAtAction(nameof(Get), new { id = created.Id }, created);
    }

    [HttpPut("{id:int}"), Authorize(Policy = Permissions.ProjectsManage)]
    public Task<ProjectDetailsDto> Update(int id, UpdateProjectRequest request, CancellationToken ct)
        => projects.UpdateAsync(id, request, ct);

    [HttpPut("{id:int}/status"), Authorize(Policy = Permissions.ProjectsManage)]
    public Task<ProjectDetailsDto> ChangeStatus(int id, ChangeProjectStatusRequest request, CancellationToken ct)
        => projects.ChangeStatusAsync(id, request, ct);

    [HttpDelete("{id:int}"), Authorize(Policy = Permissions.ProjectsManage)]
    public async Task<IActionResult> Delete(int id, CancellationToken ct)
    {
        await projects.DeleteAsync(id, ct);
        return NoContent();
    }

    [HttpGet("{id:int}/history"), Authorize(Policy = Permissions.AuditView)]
    public Task<PagedResult<AuditLogDto>> History(int id, [FromQuery] PageQuery query, CancellationToken ct)
        => projects.GetHistoryAsync(id, query, ct);

    // ----- Team -----

    [HttpGet("{id:int}/members"), Authorize(Policy = Permissions.ProjectsView)]
    public Task<IReadOnlyList<ProjectMemberDto>> Members(int id, [FromQuery] bool includeInactive, CancellationToken ct)
        => projects.GetMembersAsync(id, includeInactive, ct);

    [HttpPost("{id:int}/members"), Authorize(Policy = Permissions.ProjectsManage)]
    public Task<ProjectMemberDto> AddMember(int id, AddMemberRequest request, CancellationToken ct)
        => projects.AddMemberAsync(id, request, ct);

    [HttpPut("{id:int}/members/{userId:int}"), Authorize(Policy = Permissions.ProjectsManage)]
    public Task<ProjectMemberDto> UpdateMember(int id, int userId, UpdateMemberRequest request, CancellationToken ct)
        => projects.UpdateMemberAsync(id, userId, request, ct);

    /// <summary>Deactivates the membership. Fails with 422 if the member has open tasks unless unassignTasks=true.</summary>
    [HttpDelete("{id:int}/members/{userId:int}"), Authorize(Policy = Permissions.ProjectsManage)]
    public async Task<IActionResult> RemoveMember(int id, int userId, [FromQuery] bool unassignTasks, CancellationToken ct)
    {
        await projects.RemoveMemberAsync(id, userId, unassignTasks, ct);
        return NoContent();
    }

    // ----- Tasks -----

    [HttpGet("{id:int}/tasks"), Authorize(Policy = Permissions.ProjectsView)]
    public Task<PagedResult<TaskDto>> Tasks(int id, [FromQuery] TaskListQuery query, CancellationToken ct)
        => tasks.ListAsync(id, query, ct);

    /// <summary>Full nested task hierarchy of the project (all levels, one query).</summary>
    [HttpGet("{id:int}/tasks/tree"), Authorize(Policy = Permissions.ProjectsView)]
    public Task<IReadOnlyList<TaskTreeNodeDto>> TaskTree(int id, CancellationToken ct) => tasks.GetProjectTreeAsync(id, ct);

    [HttpPost("{id:int}/tasks"), Authorize(Policy = Permissions.TasksManage)]
    [ProducesResponseType(typeof(TaskDto), 201)]
    public async Task<IActionResult> CreateTask(int id, CreateTaskRequest request, CancellationToken ct)
    {
        var created = await tasks.CreateAsync(id, request, ct);
        return CreatedAtAction(nameof(TasksController.Get), "Tasks", new { id = created.Id }, created);
    }
}

[Route("api/tasks")]
public class TasksController(TaskService tasks) : ApiControllerBase
{
    [HttpGet("my"), Authorize(Policy = Permissions.ProjectsView)]
    public Task<PagedResult<MyTaskDto>> My([FromQuery] MyTasksQuery query, CancellationToken ct) => tasks.MyTasksAsync(query, ct);

    [HttpGet("{id:int}"), Authorize(Policy = Permissions.ProjectsView)]
    public Task<TaskDetailsDto> Get(int id, CancellationToken ct) => tasks.GetDetailsAsync(id, ct);

    /// <summary>Nested subtree rooted at this task (recursive CTE).</summary>
    [HttpGet("{id:int}/tree"), Authorize(Policy = Permissions.ProjectsView)]
    public Task<TaskTreeNodeDto> Tree(int id, CancellationToken ct) => tasks.GetSubtreeAsync(id, ct);

    [HttpPut("{id:int}"), Authorize(Policy = Permissions.TasksManage)]
    public Task<TaskDto> Update(int id, UpdateTaskRequest request, CancellationToken ct) => tasks.UpdateAsync(id, request, ct);

    [HttpPut("{id:int}/status"), Authorize(Policy = Permissions.TasksManage)]
    public Task<TaskDto> ChangeStatus(int id, ChangeTaskStatusRequest request, CancellationToken ct)
        => tasks.ChangeStatusAsync(id, request, ct);

    [HttpPost("{id:int}/subtasks"), Authorize(Policy = Permissions.TasksManage)]
    [ProducesResponseType(typeof(TaskDto), 201)]
    public async Task<IActionResult> CreateSubtask(int id, CreateTaskRequest request, CancellationToken ct)
    {
        var created = await tasks.CreateSubtaskAsync(id, request, ct);
        return CreatedAtAction(nameof(Get), new { id = created.Id }, created);
    }

    [HttpDelete("{id:int}"), Authorize(Policy = Permissions.TasksManage)]
    public async Task<IActionResult> Delete(int id, CancellationToken ct)
    {
        await tasks.DeleteAsync(id, ct);
        return NoContent();
    }

    [HttpGet("{id:int}/history"), Authorize(Policy = Permissions.AuditView)]
    public Task<PagedResult<AuditLogDto>> History(int id, [FromQuery] PageQuery query, CancellationToken ct)
        => tasks.GetHistoryAsync(id, query, ct);
}

[Route("api/users")]
public class UsersController(UserService users) : ApiControllerBase
{
    [HttpGet, Authorize(Policy = Permissions.UsersManage)]
    public Task<PagedResult<UserDto>> List([FromQuery] UserListQuery query, CancellationToken ct) => users.ListAsync(query, ct);

    /// <summary>Active users for pickers. role may be a comma-separated list.</summary>
    [HttpGet("lookup"), Authorize(Policy = Permissions.UsersView)]
    public Task<IReadOnlyList<UserLookupDto>> Lookup([FromQuery] string? search, [FromQuery] string? role,
        [FromQuery] int take = 20, CancellationToken ct = default) => users.LookupAsync(search, role, take, ct);

    [HttpGet("{id:int}"), Authorize(Policy = Permissions.UsersManage)]
    public Task<UserDto> Get(int id, CancellationToken ct) => users.GetAsync(id, ct);

    [HttpPost, Authorize(Policy = Permissions.UsersManage)]
    [ProducesResponseType(typeof(UserDto), 201)]
    public async Task<IActionResult> Create(CreateUserRequest request, CancellationToken ct)
    {
        var created = await users.CreateAsync(request, ct);
        return CreatedAtAction(nameof(Get), new { id = created.Id }, created);
    }

    [HttpPut("{id:int}"), Authorize(Policy = Permissions.UsersManage)]
    public Task<UserDto> Update(int id, UpdateUserRequest request, CancellationToken ct) => users.UpdateAsync(id, request, ct);

    [HttpPut("{id:int}/password"), Authorize(Policy = Permissions.UsersManage)]
    public async Task<IActionResult> ResetPassword(int id, ResetPasswordRequest request, CancellationToken ct)
    {
        await users.ResetPasswordAsync(id, request, ct);
        return NoContent();
    }
}

[Route("api/roles")]
public class RolesController(UserService users) : ApiControllerBase
{
    [HttpGet, Authorize(Policy = Permissions.UsersView)]
    public Task<IReadOnlyList<RoleDto>> List(CancellationToken ct) => users.GetRolesAsync(ct);
}

[Route("api/dashboard")]
public class DashboardController(DashboardService dashboard) : ApiControllerBase
{
    [HttpGet, Authorize(Policy = Permissions.DashboardView)]
    public Task<DashboardDto> Get(CancellationToken ct) => dashboard.GetAsync(ct);
}
