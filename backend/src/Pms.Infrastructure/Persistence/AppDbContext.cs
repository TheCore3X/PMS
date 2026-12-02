using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.ChangeTracking;
using Pms.Application;
using Pms.Application.Common;
using Pms.Domain.Common;
using Pms.Domain.Entities;

namespace Pms.Infrastructure.Persistence;

public class AppDbContext(
    DbContextOptions<AppDbContext> options, ICurrentUser currentUser, AuditContext auditContext, TimeProvider clock)
    : DbContext(options), IAppDbContext
{
    public DbSet<User> Users => Set<User>();
    public DbSet<Role> Roles => Set<Role>();
    public DbSet<UserRole> UserRoles => Set<UserRole>();
    public DbSet<Project> Projects => Set<Project>();
    public DbSet<ProjectMember> ProjectMembers => Set<ProjectMember>();
    public DbSet<TaskItem> Tasks => Set<TaskItem>();
    public DbSet<AuditLog> AuditLogs => Set<AuditLog>();

    private static readonly HashSet<string> NotAudited =
        [nameof(AuditableEntity.RowVersion), nameof(AuditableEntity.ModifiedDate), nameof(User.PasswordHash)];

    protected override void ConfigureConventions(ModelConfigurationBuilder b)
    {
        // Enums stored as readable strings: safer to reorder enum members and easier to report on.
        b.Properties<ProjectStatus>().HaveConversion<string>().HaveMaxLength(20);
        b.Properties<TaskItemStatus>().HaveConversion<string>().HaveMaxLength(20);
        b.Properties<Priority>().HaveConversion<string>().HaveMaxLength(20);
        b.Properties<TeamRole>().HaveConversion<string>().HaveMaxLength(20);
        b.Properties<AuditAction>().HaveConversion<string>().HaveMaxLength(20);
    }

    protected override void OnModelCreating(ModelBuilder b)
    {
        b.ApplyConfigurationsFromAssembly(typeof(AppDbContext).Assembly);

        // SQL Server generates rowversion itself. Other providers (SQLite in tests) get an
        // application-managed concurrency token instead, refreshed in SaveChanges.
        var isSqlServer = Database.ProviderName == "Microsoft.EntityFrameworkCore.SqlServer";
        foreach (var et in b.Model.GetEntityTypes().Where(t => typeof(AuditableEntity).IsAssignableFrom(t.ClrType)))
        {
            var prop = b.Entity(et.ClrType).Property(nameof(AuditableEntity.RowVersion));
            if (isSqlServer) prop.IsRowVersion();
            else prop.IsConcurrencyToken();
        }
    }

    public override int SaveChanges() => SaveChangesAsync().GetAwaiter().GetResult();

    public override async Task<int> SaveChangesAsync(CancellationToken ct = default)
    {
        var now = clock.GetUtcNow().UtcDateTime;
        StampEntities(now);
        var pending = CaptureAudit(now);
        if (pending.Count == 0) return await base.SaveChangesAsync(ct);

        // Entity changes and their audit rows commit atomically. Two SaveChanges are needed because
        // ids of newly inserted rows are only known after the first one.
        var ownsTransaction = Database.CurrentTransaction is null && Database.IsRelational();
        await using var tx = ownsTransaction ? await Database.BeginTransactionAsync(ct) : null;

        var result = await base.SaveChangesAsync(ct);
        foreach (var p in pending)
        {
            p.Log.EntityId = (int)p.Entry.Property("Id").CurrentValue!;
            if (p.Entry.Entity is Project proj) p.Log.ProjectId = proj.Id;
            AuditLogs.Add(p.Log);
        }
        await base.SaveChangesAsync(ct);
        if (tx is not null) await tx.CommitAsync(ct);
        auditContext.Comment = null;
        return result;
    }

    private void StampEntities(DateTime now)
    {
        var isSqlServer = Database.ProviderName == "Microsoft.EntityFrameworkCore.SqlServer";
        foreach (var e in ChangeTracker.Entries<AuditableEntity>())
        {
            if (e.State == EntityState.Added)
            {
                e.Entity.CreatedDate = now;
                e.Entity.CreatedBy ??= currentUser.UserId;
            }
            else if (e.State == EntityState.Modified)
            {
                e.Entity.ModifiedDate = now;
            }
            if (!isSqlServer && e.State is EntityState.Added or EntityState.Modified)
                e.Entity.RowVersion = Guid.NewGuid().ToByteArray();
        }
    }

    private sealed record PendingAudit(EntityEntry Entry, AuditLog Log);

    private List<PendingAudit> CaptureAudit(DateTime now)
    {
        var list = new List<PendingAudit>();
        foreach (var entry in ChangeTracker.Entries().Where(e => e.Entity is IAudited &&
                     e.State is EntityState.Added or EntityState.Modified or EntityState.Deleted))
        {
            var changes = new Dictionary<string, object?>();
            var action = entry.State switch
            {
                EntityState.Added => AuditAction.Created,
                EntityState.Deleted => AuditAction.Deleted,
                _ => AuditAction.Updated
            };

            foreach (var p in entry.Properties)
            {
                var name = p.Metadata.Name;
                if (NotAudited.Contains(name) || p.Metadata.IsShadowProperty()) continue;
                if (entry.State == EntityState.Added)
                {
                    if (p.CurrentValue is not null && name != "Id") changes[name] = p.CurrentValue;
                }
                else if (entry.State == EntityState.Modified && p.IsModified && !Equals(p.OriginalValue, p.CurrentValue))
                {
                    changes[name] = new { old = p.OriginalValue, @new = p.CurrentValue };
                    if (name == nameof(ISoftDelete.IsDeleted) && Equals(p.CurrentValue, true)) action = AuditAction.Deleted;
                    else if (name == "Status" && action != AuditAction.Deleted) action = AuditAction.StatusChanged;
                }
            }
            if (entry.State == EntityState.Modified && changes.Count == 0) continue;
            if (!string.IsNullOrWhiteSpace(auditContext.Comment)) changes["_comment"] = auditContext.Comment;

            list.Add(new PendingAudit(entry, new AuditLog
            {
                EntityName = entry.Metadata.ClrType.Name,
                ProjectId = entry.Entity switch
                {
                    TaskItem t => t.ProjectId,
                    ProjectMember m => m.ProjectId,
                    Project p => p.Id == 0 ? null : p.Id,
                    _ => null
                },
                Action = action,
                Changes = JsonSerializer.Serialize(changes, JsonOptions),
                UserId = currentUser.UserId,
                UserName = currentUser.UserName ?? "system",
                Timestamp = now
            }));
        }
        return list;
    }

    private static readonly JsonSerializerOptions JsonOptions = new()
    {
        Converters = { new System.Text.Json.Serialization.JsonStringEnumConverter() }
    };
}
