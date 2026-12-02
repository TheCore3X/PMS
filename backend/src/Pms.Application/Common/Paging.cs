using System.Linq.Expressions;
using Microsoft.EntityFrameworkCore;
using Pms.Domain.Common;
using Pms.Domain.Entities;

namespace Pms.Application.Common;

public record PagedResult<T>(IReadOnlyList<T> Items, int TotalCount, int Page, int PageSize)
{
    public int TotalPages => PageSize == 0 ? 0 : (int)Math.Ceiling(TotalCount / (double)PageSize);
}

public class PageQuery
{
    public const int MaxPageSize = 100;
    private int _page = 1;
    private int _pageSize = 20;

    public int Page { get => _page; set => _page = Math.Max(1, value); }
    public int PageSize { get => _pageSize; set => _pageSize = Math.Clamp(value, 1, MaxPageSize); }
    public string? Search { get; set; }
    public string? SortBy { get; set; }
    /// <summary>"asc" or "desc".</summary>
    public string? SortDir { get; set; }

    public bool Descending => string.Equals(SortDir, "desc", StringComparison.OrdinalIgnoreCase);
}

public static class QueryableExtensions
{
    public static async Task<PagedResult<T>> ToPagedAsync<T>(this IQueryable<T> query, PageQuery q, CancellationToken ct)
    {
        var total = await query.CountAsync(ct);
        var items = await query.Skip((q.Page - 1) * q.PageSize).Take(q.PageSize).ToListAsync(ct);
        return new PagedResult<T>(items, total, q.Page, q.PageSize);
    }

    /// <summary>Sort using a whitelist of allowed columns, so clients cannot sort by arbitrary expressions.</summary>
    public static IQueryable<T> SortBy<T>(this IQueryable<T> query, PageQuery q,
        IReadOnlyDictionary<string, Expression<Func<T, object?>>> columns, string defaultColumn)
    {
        var key = q.SortBy is not null && columns.ContainsKey(q.SortBy) ? q.SortBy : defaultColumn;
        var expr = columns[key];
        return q.Descending ? query.OrderByDescending(expr) : query.OrderBy(expr);
    }
}

public static class RowVersionExtensions
{
    public static string ToToken(this byte[]? rowVersion) =>
        rowVersion is null || rowVersion.Length == 0 ? "" : Convert.ToBase64String(rowVersion);

    /// <summary>
    /// Optimistic concurrency: the client sends back the rowVersion it loaded. A mismatch with the
    /// current row, or a concurrent write between load and save, yields a 409.
    /// </summary>
    public static void ApplyClientRowVersion(this IAppDbContext db, AuditableEntity entity, string? token)
    {
        if (string.IsNullOrWhiteSpace(token)) return;
        byte[] bytes;
        try { bytes = Convert.FromBase64String(token); }
        catch (FormatException) { throw new BusinessRuleException("Invalid rowVersion.", "invalid_row_version"); }
        // Fail fast when the client's copy is already stale (also covers saves that change nothing).
        if (!bytes.AsSpan().SequenceEqual(entity.RowVersion)) throw new ConcurrencyException();
        // Covers the race between this read and the write: UPDATE ... WHERE RowVersion = @original.
        db.Entry(entity).Property(e => e.RowVersion).OriginalValue = bytes;
    }
}
