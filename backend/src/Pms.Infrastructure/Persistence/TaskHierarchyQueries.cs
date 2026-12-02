using Microsoft.EntityFrameworkCore;
using Pms.Application;

namespace Pms.Infrastructure.Persistence;

/// <summary>
/// Recursive CTEs over the adjacency list (Tasks.ParentTaskId). One round trip for any depth,
/// each recursion step is an index seek on IX_Tasks_ParentTaskId.
/// </summary>
public class TaskHierarchyQueries(AppDbContext db) : ITaskHierarchyQueries
{
    private bool IsSqlServer => db.Database.IsSqlServer();

    public async Task<IReadOnlyList<int>> GetSubtreeIdsAsync(int rootTaskId, CancellationToken ct = default)
    {
        // MAXRECURSION 0 lifts SQL Server's default 100-level limit ("unlimited" nesting).
        FormattableString sql;
        if (IsSqlServer) sql = $"""
               WITH Tree AS (
                   SELECT Id FROM Tasks WHERE Id = {rootTaskId} AND IsDeleted = 0
                   UNION ALL
                   SELECT t.Id FROM Tasks t INNER JOIN Tree p ON t.ParentTaskId = p.Id WHERE t.IsDeleted = 0
               )
               SELECT Id AS Value FROM Tree OPTION (MAXRECURSION 0)
               """;
        else sql = $"""
               WITH RECURSIVE Tree(Id) AS (
                   SELECT Id FROM Tasks WHERE Id = {rootTaskId} AND IsDeleted = 0
                   UNION ALL
                   SELECT t.Id FROM Tasks t INNER JOIN Tree p ON t.ParentTaskId = p.Id WHERE t.IsDeleted = 0
               )
               SELECT Id AS Value FROM Tree
               """;
        return await db.Database.SqlQuery<int>(sql).ToListAsync(ct);
    }

    public async Task<IReadOnlyList<int>> GetAncestorIdsAsync(int taskId, CancellationToken ct = default)
    {
        FormattableString sql;
        if (IsSqlServer) sql = $"""
               WITH Anc AS (
                   SELECT Id, ParentTaskId FROM Tasks WHERE Id = {taskId}
                   UNION ALL
                   SELECT t.Id, t.ParentTaskId FROM Tasks t INNER JOIN Anc a ON t.Id = a.ParentTaskId
               )
               SELECT Id AS Value FROM Anc WHERE Id <> {taskId} OPTION (MAXRECURSION 0)
               """;
        else sql = $"""
               WITH RECURSIVE Anc(Id, ParentTaskId) AS (
                   SELECT Id, ParentTaskId FROM Tasks WHERE Id = {taskId}
                   UNION ALL
                   SELECT t.Id, t.ParentTaskId FROM Tasks t INNER JOIN Anc a ON t.Id = a.ParentTaskId
               )
               SELECT Id AS Value FROM Anc WHERE Id <> {taskId}
               """;
        return await db.Database.SqlQuery<int>(sql).ToListAsync(ct);
    }
}
