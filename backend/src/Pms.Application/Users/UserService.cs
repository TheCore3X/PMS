using System.Linq.Expressions;
using Microsoft.EntityFrameworkCore;
using Pms.Application.Common;
using Pms.Application.Security;
using Pms.Domain.Common;
using Pms.Domain.Entities;

namespace Pms.Application.Users;

public class AuthService(IAppDbContext db, ITokenService tokens, IPasswordService passwords, ICurrentUser current)
{
    public async Task<LoginResponse> LoginAsync(LoginRequest r, CancellationToken ct)
    {
        var name = r.UserName.Trim();
        var user = await db.Users.Include(u => u.UserRoles).ThenInclude(ur => ur.Role)
            .FirstOrDefaultAsync(u => u.UserName == name, ct);

        // Same message for unknown user, wrong password and inactive account: no user enumeration.
        if (user is null || !user.IsActive || !passwords.Verify(user, r.Password))
            throw new UnauthorizedAccessException("Invalid user name or password.");

        var me = ToCurrentUser(user);
        var (token, expires) = tokens.CreateToken(user, me.Roles, me.Permissions);
        return new LoginResponse(token, expires, me);
    }

    public async Task<CurrentUserDto> MeAsync(CancellationToken ct)
    {
        var id = current.RequiredUserId;
        var user = await db.Users.AsNoTracking().Include(u => u.UserRoles).ThenInclude(ur => ur.Role)
            .FirstOrDefaultAsync(u => u.Id == id, ct) ?? throw new NotFoundException("User", id);
        return ToCurrentUser(user);
    }

    public async Task ChangeOwnPasswordAsync(ChangeOwnPasswordRequest r, CancellationToken ct)
    {
        var id = current.RequiredUserId;
        var user = await db.Users.FirstAsync(u => u.Id == id, ct);
        if (!passwords.Verify(user, r.CurrentPassword))
            throw new BusinessRuleException("Current password is incorrect.", "wrong_password");
        user.PasswordHash = passwords.Hash(user, r.NewPassword);
        await db.SaveChangesAsync(ct);
    }

    private static CurrentUserDto ToCurrentUser(User u)
    {
        var roles = u.UserRoles.Select(ur => ur.Role.Name).OrderBy(x => x).ToArray();
        return new CurrentUserDto(u.Id, u.UserName, u.FullName, u.Email, roles, Permissions.ForRoles(roles));
    }
}

public class UserService(IAppDbContext db, IPasswordService passwords, ICurrentUser current)
{
    private static readonly IReadOnlyDictionary<string, Expression<Func<User, object?>>> SortColumns =
        new Dictionary<string, Expression<Func<User, object?>>>(StringComparer.OrdinalIgnoreCase)
        {
            ["userName"] = u => u.UserName,
            ["fullName"] = u => u.FullName,
            ["email"] = u => u.Email,
            ["department"] = u => u.Department,
            ["createdDate"] = u => u.CreatedDate
        };

    public async Task<PagedResult<UserDto>> ListAsync(UserListQuery q, CancellationToken ct)
    {
        var query = db.Users.AsNoTracking();
        if (!string.IsNullOrWhiteSpace(q.Search))
        {
            var s = q.Search.Trim();
            query = query.Where(u => u.FullName.Contains(s) || u.UserName.Contains(s) || u.Email.Contains(s));
        }
        if (q.IsActive is { } active) query = query.Where(u => u.IsActive == active);
        if (!string.IsNullOrWhiteSpace(q.Role)) query = query.Where(u => u.UserRoles.Any(r => r.Role.Name == q.Role));

        var page = await query.SortBy(q, SortColumns, "fullName").Select(u => new
        {
            u.Id, u.UserName, u.Email, u.FullName, u.Department, u.IsActive, u.CreatedDate, u.RowVersion,
            Roles = u.UserRoles.Select(r => r.Role.Name).ToList()
        }).ToPagedAsync(q, ct);

        return new PagedResult<UserDto>(page.Items.Select(u => new UserDto(u.Id, u.UserName, u.Email, u.FullName,
            u.Department, u.IsActive, u.Roles, u.CreatedDate, u.RowVersion.ToToken())).ToList(),
            page.TotalCount, page.Page, page.PageSize);
    }

    /// <summary>Lightweight active-user search for pickers (assignee, team member, PM).</summary>
    public async Task<IReadOnlyList<UserLookupDto>> LookupAsync(string? search, string? role, int take, CancellationToken ct)
    {
        var query = db.Users.AsNoTracking().Where(u => u.IsActive);
        if (!string.IsNullOrWhiteSpace(search))
        {
            var s = search.Trim();
            query = query.Where(u => u.FullName.Contains(s) || u.UserName.Contains(s) || u.Email.Contains(s));
        }
        if (!string.IsNullOrWhiteSpace(role))
        {
            var roles = role.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
            query = query.Where(u => u.UserRoles.Any(r => roles.Contains(r.Role.Name)));
        }
        return await query.OrderBy(u => u.FullName).Take(Math.Clamp(take, 1, 50))
            .Select(u => new UserLookupDto(u.Id, u.FullName, u.UserName, u.Email)).ToListAsync(ct);
    }

    public async Task<UserDto> GetAsync(int id, CancellationToken ct)
    {
        var u = await db.Users.AsNoTracking().Include(x => x.UserRoles).ThenInclude(x => x.Role)
            .FirstOrDefaultAsync(x => x.Id == id, ct) ?? throw new NotFoundException("User", id);
        return ToDto(u);
    }

    public async Task<UserDto> CreateAsync(CreateUserRequest r, CancellationToken ct)
    {
        var userName = r.UserName.Trim().ToLowerInvariant();
        var email = r.Email.Trim().ToLowerInvariant();
        if (await db.Users.AnyAsync(u => u.UserName == userName, ct))
            throw new ConflictException($"User name '{userName}' is already taken.");
        if (await db.Users.AnyAsync(u => u.Email == email, ct))
            throw new ConflictException($"Email '{email}' is already registered.");

        var user = new User
        {
            UserName = userName, Email = email, FullName = r.FullName.Trim(), Department = r.Department?.Trim(), IsActive = true
        };
        user.PasswordHash = passwords.Hash(user, r.Password);
        await SetRolesAsync(user, r.Roles, ct);
        db.Users.Add(user);
        await db.SaveChangesAsync(ct);
        return await GetAsync(user.Id, ct);
    }

    public async Task<UserDto> UpdateAsync(int id, UpdateUserRequest r, CancellationToken ct)
    {
        var user = await db.Users.Include(u => u.UserRoles).ThenInclude(ur => ur.Role)
            .FirstOrDefaultAsync(u => u.Id == id, ct) ?? throw new NotFoundException("User", id);
        db.ApplyClientRowVersion(user, r.RowVersion);

        var email = r.Email.Trim().ToLowerInvariant();
        if (email != user.Email && await db.Users.AnyAsync(u => u.Email == email && u.Id != id, ct))
            throw new ConflictException($"Email '{email}' is already registered.");

        if (id == current.UserId && (!r.IsActive || !r.Roles.Contains(Roles.Admin)))
            throw new BusinessRuleException("You cannot deactivate yourself or remove your own Admin role.", "self_lockout");

        if (!r.IsActive && user.IsActive)
        {
            var managed = await db.Projects.CountAsync(p => p.ProjectManagerId == id &&
                p.Status != ProjectStatus.Completed && p.Status != ProjectStatus.Cancelled, ct);
            if (managed > 0)
                throw new BusinessRuleException($"User manages {managed} open project(s). Reassign them before deactivating.", "user_manages_projects");
        }

        user.Email = email;
        user.FullName = r.FullName.Trim();
        user.Department = r.Department?.Trim();
        user.IsActive = r.IsActive;
        await SetRolesAsync(user, r.Roles, ct);
        // Role changes are a change to the user: touch ModifiedDate so the rowversion moves too.
        user.ModifiedDate = DateTime.UtcNow;
        await db.SaveChangesAsync(ct);
        return await GetAsync(id, ct);
    }

    public async Task ResetPasswordAsync(int id, ResetPasswordRequest r, CancellationToken ct)
    {
        var user = await db.Users.FirstOrDefaultAsync(u => u.Id == id, ct) ?? throw new NotFoundException("User", id);
        user.PasswordHash = passwords.Hash(user, r.NewPassword);
        await db.SaveChangesAsync(ct);
    }

    public async Task<IReadOnlyList<RoleDto>> GetRolesAsync(CancellationToken ct)
    {
        var roles = await db.Roles.AsNoTracking().OrderBy(r => r.Id)
            .Select(r => new { r.Id, r.Name, r.Description, Count = r.UserRoles.Count }).ToListAsync(ct);
        return roles.Select(r => new RoleDto(r.Id, r.Name, r.Description, Permissions.ForRole(r.Name), r.Count)).ToList();
    }

    private async Task SetRolesAsync(User user, IReadOnlyList<string> roleNames, CancellationToken ct)
    {
        var roles = await db.Roles.Where(r => roleNames.Contains(r.Name)).ToListAsync(ct);
        var wanted = roles.Select(r => r.Id).ToHashSet();
        foreach (var ur in user.UserRoles.Where(ur => !wanted.Contains(ur.RoleId)).ToList()) user.UserRoles.Remove(ur);
        foreach (var role in roles.Where(r => user.UserRoles.All(ur => ur.RoleId != r.Id)))
            user.UserRoles.Add(new UserRole { User = user, Role = role });
    }

    private static UserDto ToDto(User u) => new(u.Id, u.UserName, u.Email, u.FullName, u.Department, u.IsActive,
        u.UserRoles.Select(r => r.Role.Name).OrderBy(x => x).ToList(), u.CreatedDate, u.RowVersion.ToToken());
}
