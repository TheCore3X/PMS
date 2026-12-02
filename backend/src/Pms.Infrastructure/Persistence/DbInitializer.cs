using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging;
using Pms.Application;
using Pms.Application.Security;
using Pms.Domain.Common;
using Pms.Domain.Entities;

namespace Pms.Infrastructure.Persistence;

/// <summary>Applies migrations (waiting for the database container) and seeds demo data once.</summary>
public class DbInitializer(AppDbContext db, IPasswordService passwords, IConfiguration config,
    TimeProvider clock, ILogger<DbInitializer> log)
{
    public async Task InitializeAsync(CancellationToken ct = default)
    {
        for (var attempt = 1; ; attempt++)
        {
            try
            {
                await db.Database.MigrateAsync(ct);
                break;
            }
            catch (Exception ex) when (attempt < 30)
            {
                log.LogWarning("Database not ready (attempt {Attempt}): {Message}", attempt, ex.Message);
                await Task.Delay(TimeSpan.FromSeconds(3), ct);
            }
        }

        if (await db.Roles.AnyAsync(ct)) return;
        if (!config.GetValue("Seed:Enabled", true)) { await SeedRolesAsync(ct); return; }

        log.LogInformation("Seeding demo data");
        await SeedAsync(ct);
    }

    private async Task<Dictionary<string, Role>> SeedRolesAsync(CancellationToken ct)
    {
        var roles = new Dictionary<string, Role>
        {
            [Roles.Admin] = new() { Name = Roles.Admin, Description = "Full system access, user administration" },
            [Roles.ProjectManager] = new() { Name = Roles.ProjectManager, Description = "Creates and manages own projects and teams" },
            [Roles.Member] = new() { Name = Roles.Member, Description = "Works on tasks in assigned projects" }
        };
        db.Roles.AddRange(roles.Values);
        var adminPassword = config["Seed:AdminPassword"] ?? config["Seed:DefaultPassword"] ?? "Passw0rd!";
        var admin = NewUser("admin", "System Administrator", "IT", adminPassword, roles[Roles.Admin]);
        db.Users.Add(admin);
        await db.SaveChangesAsync(ct);
        return roles;
    }

    private User NewUser(string userName, string fullName, string dept, string password, params Role[] roles)
    {
        var u = new User
        {
            UserName = userName, FullName = fullName, Department = dept,
            Email = $"{userName}@pms.local", IsActive = true
        };
        u.PasswordHash = passwords.Hash(u, password);
        foreach (var r in roles) u.UserRoles.Add(new UserRole { User = u, Role = r });
        return u;
    }

    private async Task SeedAsync(CancellationToken ct)
    {
        var roles = await SeedRolesAsync(ct);
        var pwd = config["Seed:DefaultPassword"] ?? "Passw0rd!";
        var pm = roles[Roles.ProjectManager];
        var mem = roles[Roles.Member];

        var sara = NewUser("sara.pm", "Sara Haddad", "PMO", pwd, pm);
        var omar = NewUser("omar.pm", "Omar Nasser", "PMO", pwd, pm, mem);
        var lina = NewUser("lina.dev", "Lina Khalil", "Engineering", pwd, mem);
        var khaled = NewUser("khaled.dev", "Khaled Mansour", "Engineering", pwd, mem);
        var mona = NewUser("mona.qa", "Mona Saleh", "Quality", pwd, mem);
        var yousef = NewUser("yousef.ux", "Yousef Amin", "Design", pwd, mem);
        var rania = NewUser("rania.ba", "Rania Fares", "Business Analysis", pwd, mem);
        var tariq = NewUser("tariq.dev", "Tariq Aziz", "Engineering", pwd, mem);
        tariq.IsActive = false;
        db.Users.AddRange(sara, omar, lina, khaled, mona, yousef, rania, tariq);
        await db.SaveChangesAsync(ct);

        var now = clock.GetUtcNow().UtcDateTime;
        var today = DateOnly.FromDateTime(now);
        DateOnly D(int days) => today.AddDays(days);

        Project P(string code, string name, string desc, int start, int? end, Priority prio, User manager,
            ProjectStatus[] path, params (User u, TeamRole r)[] members)
        {
            var p = new Project
            {
                ProjectCode = code, ProjectName = name, Description = desc, StartDate = D(start),
                EndDate = end is null ? null : D(end.Value), Priority = prio, ProjectManagerId = manager.Id
            };
            foreach (var s in path) p.ChangeStatus(s, false);
            foreach (var (u, r) in members)
                p.Members.Add(new ProjectMember { UserId = u.Id, TeamRole = r, IsActive = true, AssignedDate = now.AddDays(start) });
            db.Projects.Add(p);
            return p;
        }

        TaskItem T(Project p, string title, User? who, Priority prio, int? due, TaskItemStatus status, params TaskItem[] children)
        {
            var t = new TaskItem
            {
                Project = p, Title = title, AssignedTo = who?.Id, Priority = prio,
                DueDate = due is null ? null : D(due.Value),
                Description = $"{title} — part of {p.ProjectName}."
            };
            foreach (var c in children) { c.ParentTask = t; t.SubTasks.Add(c); }
            var steps = status switch
            {
                TaskItemStatus.InProgress => new[] { TaskItemStatus.InProgress },
                TaskItemStatus.Blocked => [TaskItemStatus.InProgress, TaskItemStatus.Blocked],
                TaskItemStatus.Done => [TaskItemStatus.InProgress, TaskItemStatus.Done],
                TaskItemStatus.Cancelled => [TaskItemStatus.Cancelled],
                _ => []
            };
            foreach (var s in steps) t.ChangeStatus(s, false, now);
            p.Tasks.Add(t);
            return t;
        }

        void FixDepth(TaskItem t, int depth) { t.Depth = depth; foreach (var c in t.SubTasks) FixDepth(c, depth + 1); }

        var portal = P("CP-2026", "Customer Portal Redesign", "Rebuild the self-service customer portal with a modern UX and SSO.",
            -45, 60, Priority.High, sara, [ProjectStatus.Planning, ProjectStatus.InProgress],
            (lina, TeamRole.TechLead), (khaled, TeamRole.Developer), (mona, TeamRole.Tester), (yousef, TeamRole.Designer));
        var mobile = P("MOB-V2", "Mobile App v2", "Second major release of the field-service mobile app.",
            10, 120, Priority.Medium, omar, [ProjectStatus.Planning], (khaled, TeamRole.Developer), (rania, TeamRole.Analyst));
        var dwh = P("DWH-MIG", "Data Warehouse Migration", "Move reporting workloads to the new cloud data warehouse.",
            -30, 40, Priority.Critical, omar, [ProjectStatus.Planning, ProjectStatus.InProgress],
            (lina, TeamRole.Developer), (rania, TeamRole.Analyst), (mona, TeamRole.Tester));
        var hr = P("HR-ONB", "HR Onboarding Workflow", "Digitise the new-joiner onboarding checklist.",
            -120, -20, Priority.Low, sara, [ProjectStatus.Planning, ProjectStatus.InProgress, ProjectStatus.Completed],
            (rania, TeamRole.Analyst), (khaled, TeamRole.Developer));
        var infra = P("INFRA-K8S", "Infrastructure Modernisation", "Containerise legacy services onto Kubernetes.",
            -60, 90, Priority.High, sara, [ProjectStatus.Planning, ProjectStatus.InProgress, ProjectStatus.OnHold],
            (lina, TeamRole.TechLead), (tariq, TeamRole.Developer));
        P("MKT-SITE", "Marketing Website Refresh", "Refresh brand pages and the CMS templates.",
            30, 100, Priority.Low, sara, [], (yousef, TeamRole.Designer));
        infra.Members.First(m => m.UserId == tariq.Id).IsActive = false;

        var roots = new List<TaskItem>
        {
            T(portal, "Discovery & requirements", rania, Priority.High, -30, TaskItemStatus.Done,
                T(portal, "Stakeholder interviews", rania, Priority.Medium, -38, TaskItemStatus.Done),
                T(portal, "Current-state UX audit", yousef, Priority.Medium, -35, TaskItemStatus.Done)),
            T(portal, "UI design system", yousef, Priority.High, 5, TaskItemStatus.InProgress,
                T(portal, "Component library tokens", yousef, Priority.Medium, -2, TaskItemStatus.Done),
                T(portal, "Responsive page templates", yousef, Priority.High, 4, TaskItemStatus.InProgress,
                    T(portal, "Dashboard template", yousef, Priority.Medium, 2, TaskItemStatus.InProgress),
                    T(portal, "Account settings template", yousef, Priority.Low, 4, TaskItemStatus.ToDo))),
            T(portal, "Authentication & SSO", lina, Priority.Critical, 20, TaskItemStatus.InProgress,
                T(portal, "OIDC provider integration", lina, Priority.Critical, 10, TaskItemStatus.InProgress,
                    T(portal, "Token refresh flow", khaled, Priority.High, 8, TaskItemStatus.Blocked,
                        T(portal, "Clarify refresh-token lifetime with security", lina, Priority.High, -1, TaskItemStatus.ToDo))),
                T(portal, "Role mapping from identity provider", khaled, Priority.Medium, 18, TaskItemStatus.ToDo)),
            T(portal, "Billing pages", khaled, Priority.Medium, 40, TaskItemStatus.ToDo,
                T(portal, "Invoice list with filters", khaled, Priority.Medium, 35, TaskItemStatus.ToDo),
                T(portal, "PDF invoice download", null, Priority.Low, 38, TaskItemStatus.ToDo)),
            T(portal, "Regression test plan", mona, Priority.Medium, 50, TaskItemStatus.ToDo),
            T(portal, "Legacy chat widget", null, Priority.Low, null, TaskItemStatus.Cancelled),

            T(mobile, "Feature scoping workshop", rania, Priority.High, 15, TaskItemStatus.ToDo),
            T(mobile, "Offline sync architecture spike", khaled, Priority.Medium, 25, TaskItemStatus.ToDo),

            T(dwh, "Source system inventory", rania, Priority.High, -20, TaskItemStatus.Done),
            T(dwh, "ETL pipelines", lina, Priority.Critical, 25, TaskItemStatus.InProgress,
                T(dwh, "Sales pipeline", lina, Priority.High, -3, TaskItemStatus.InProgress),
                T(dwh, "Finance pipeline", lina, Priority.High, 12, TaskItemStatus.ToDo),
                T(dwh, "HR pipeline", lina, Priority.Medium, 20, TaskItemStatus.ToDo)),
            T(dwh, "Report reconciliation", mona, Priority.High, 35, TaskItemStatus.ToDo),

            T(hr, "Checklist workflow", khaled, Priority.Medium, -40, TaskItemStatus.Done,
                T(hr, "Approval step", khaled, Priority.Medium, -50, TaskItemStatus.Done)),
            T(hr, "User acceptance testing", rania, Priority.Medium, -25, TaskItemStatus.Done),

            T(infra, "Cluster provisioning", lina, Priority.High, -10, TaskItemStatus.Done),
            T(infra, "Migrate billing service", lina, Priority.High, 30, TaskItemStatus.Blocked)
        };
        foreach (var r in roots) FixDepth(r, 0);
        await db.SaveChangesAsync(ct);
        log.LogInformation("Seeded {Users} users, {Projects} projects, {Tasks} tasks",
            await db.Users.CountAsync(ct), await db.Projects.CountAsync(ct), await db.Tasks.CountAsync(ct));
    }
}
