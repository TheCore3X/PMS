using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.ChangeTracking;
using Pms.Domain.Entities;

namespace Pms.Application;

/// <summary>
/// Persistence port. Application services work against EF Core's IQueryable directly
/// (no generic repository on top of a repository) but stay unaware of SQL Server.
/// </summary>
public interface IAppDbContext
{
    DbSet<User> Users { get; }
    DbSet<Role> Roles { get; }
    DbSet<UserRole> UserRoles { get; }
    DbSet<Project> Projects { get; }
    DbSet<ProjectMember> ProjectMembers { get; }
    DbSet<TaskItem> Tasks { get; }
    DbSet<AuditLog> AuditLogs { get; }

    EntityEntry<TEntity> Entry<TEntity>(TEntity entity) where TEntity : class;
    Task<int> SaveChangesAsync(CancellationToken ct = default);
}

public interface ICurrentUser
{
    int? UserId { get; }
    string? UserName { get; }
    bool IsAuthenticated { get; }
    bool IsAdmin { get; }
    bool HasPermission(string permission);

    int RequiredUserId => UserId ?? throw new UnauthorizedAccessException();
}

public interface ITokenService
{
    (string Token, DateTime ExpiresAt) CreateToken(User user, IReadOnlyCollection<string> roles, IReadOnlyCollection<string> permissions);
}

public interface IPasswordService
{
    string Hash(User user, string password);
    bool Verify(User user, string password);
}

/// <summary>
/// Recursive hierarchy queries. Implemented in Infrastructure with recursive CTEs so the
/// whole subtree / ancestor chain comes back in a single round trip regardless of depth.
/// </summary>
public interface ITaskHierarchyQueries
{
    Task<IReadOnlyList<int>> GetSubtreeIdsAsync(int rootTaskId, CancellationToken ct = default);
    Task<IReadOnlyList<int>> GetAncestorIdsAsync(int taskId, CancellationToken ct = default);
}
