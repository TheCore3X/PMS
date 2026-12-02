using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Pms.Application;
using Pms.Application.Common;
using Pms.Application.Projects;
using Pms.Application.Security;
using Pms.Application.Tasks;
using Pms.Domain.Common;
using Pms.Domain.Entities;
using Pms.Infrastructure.Persistence;
using Pms.Infrastructure.Security;

namespace Pms.Tests;

public class FakeCurrentUser : ICurrentUser
{
    public int? UserId { get; set; }
    public string? UserName { get; set; }
    public bool IsAuthenticated => UserId is not null;
    public bool IsAdmin { get; set; }
    public HashSet<string> Permissions { get; } = [];
    public bool HasPermission(string permission) => IsAdmin || Permissions.Contains(permission);
}

/// <summary>
/// Real relational database (SQLite in-memory) so query translation, constraints, concurrency tokens
/// and the recursive CTE are exercised — the EF in-memory provider would hide those.
/// </summary>
public sealed class TestDb : IDisposable
{
    private readonly SqliteConnection _conn;
    public FakeCurrentUser User { get; } = new();
    public AuditContext Audit { get; } = new();
    public TimeProvider Clock { get; } = TimeProvider.System;

    public User Admin { get; private set; } = null!;
    public User Pm { get; private set; } = null!;
    public User Dev { get; private set; } = null!;
    public User Outsider { get; private set; } = null!;

    public TestDb()
    {
        _conn = new SqliteConnection("DataSource=:memory:");
        _conn.Open();
        using var db = NewContext();
        db.Database.EnsureCreated();
        SeedUsers(db);
    }

    public AppDbContext NewContext() =>
        new(new DbContextOptionsBuilder<AppDbContext>().UseSqlite(_conn).Options, User, Audit, Clock);

    private void SeedUsers(AppDbContext db)
    {
        var roles = Roles.All.Select(r => new Role { Name = r, Description = r }).ToDictionary(r => r.Name);
        db.Roles.AddRange(roles.Values);
        var hasher = new PasswordService();
        User U(string name, string role)
        {
            var u = new User { UserName = name, FullName = name, Email = $"{name}@t.local" };
            u.PasswordHash = hasher.Hash(u, "Passw0rd!");
            u.UserRoles.Add(new UserRole { User = u, Role = roles[role] });
            db.Users.Add(u);
            return u;
        }
        Admin = U("admin", Roles.Admin);
        Pm = U("pm", Roles.ProjectManager);
        Dev = U("dev", Roles.Member);
        Outsider = U("outsider", Roles.Member);
        db.SaveChanges();
    }

    public void ActAs(User u)
    {
        User.UserId = u.Id;
        User.UserName = u.UserName;
        User.IsAdmin = u == Admin;
    }

    public (ProjectService Projects, TaskService Tasks, AppDbContext Db) Services()
    {
        var db = NewContext();
        var access = new ProjectAccess(db, User);
        return (new ProjectService(db, User, access, Audit, Clock),
                new TaskService(db, User, access, new TaskHierarchyQueries(db), Audit, Clock),
                db);
    }

    /// <summary>Creates a project managed by <see cref="Pm"/> with <see cref="Dev"/> as member, moved to InProgress.</summary>
    public async Task<ProjectDetailsDto> CreateActiveProjectAsync(string code = "P1")
    {
        ActAs(Pm);
        var (projects, _, _) = Services();
        var p = await projects.CreateAsync(new CreateProjectRequest(code, "Test project", null,
            DateOnly.FromDateTime(DateTime.UtcNow).AddDays(-10), null, Priority.Medium, Pm.Id), default);
        await projects.AddMemberAsync(p.Id, new AddMemberRequest(Dev.Id, TeamRole.Developer), default);
        p = await projects.ChangeStatusAsync(p.Id, new ChangeProjectStatusRequest(ProjectStatus.Planning, p.RowVersion, null), default);
        p = await projects.ChangeStatusAsync(p.Id, new ChangeProjectStatusRequest(ProjectStatus.InProgress, p.RowVersion, null), default);
        return p;
    }

    public void Dispose() => _conn.Dispose();
}
