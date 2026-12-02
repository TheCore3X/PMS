using FluentValidation;
using Microsoft.AspNetCore.Diagnostics;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Data.SqlClient;
using Microsoft.EntityFrameworkCore;
using Pms.Domain.Common;

namespace Pms.Api.Infrastructure;

/// <summary>
/// Maps every exception to an RFC 7807 ProblemDetails response. Expected failures (validation,
/// business rules, conflicts) keep their message; anything unexpected is logged with the trace id
/// and returned as a generic 500 so internals never leak to the client.
/// </summary>
public class GlobalExceptionHandler(ILogger<GlobalExceptionHandler> log, IProblemDetailsService problems) : IExceptionHandler
{
    public async ValueTask<bool> TryHandleAsync(HttpContext ctx, Exception ex, CancellationToken ct)
    {
        var (status, title, detail, code) = ex switch
        {
            ValidationException => (400, "Validation failed", "One or more fields are invalid.", "validation"),
            BusinessRuleException b => (422, "Business rule violated", b.Message, b.Code),
            NotFoundException => (404, "Not found", ex.Message, "not_found"),
            ForbiddenException => (403, "Forbidden", ex.Message, "forbidden"),
            UnauthorizedAccessException => (401, "Unauthorized", ex.Message, "unauthorized"),
            ConflictException => (409, "Conflict", ex.Message, "conflict"),
            ConcurrencyException => (409, "Concurrency conflict", ex.Message, "concurrency"),
            DbUpdateConcurrencyException => (409, "Concurrency conflict",
                "This record was changed by someone else after you loaded it. Reload and try again.", "concurrency"),
            DbUpdateException { InnerException: SqlException { Number: 2601 or 2627 } } =>
                (409, "Conflict", "A record with the same unique value already exists.", "duplicate"),
            BadHttpRequestException bad => (bad.StatusCode, "Bad request", bad.Message, "bad_request"),
            OperationCanceledException when ctx.RequestAborted.IsCancellationRequested => (499, "Client closed request", "", "cancelled"),
            _ => (500, "Server error", "An unexpected error occurred.", "server_error")
        };

        if (status >= 500) log.LogError(ex, "Unhandled exception for {Method} {Path}", ctx.Request.Method, ctx.Request.Path);
        else log.LogInformation("Request failed with {Status} ({Code}): {Message}", status, code, ex.Message);

        ctx.Response.StatusCode = status;
        var pd = new ProblemDetails { Status = status, Title = title, Detail = detail, Instance = ctx.Request.Path };
        pd.Extensions["code"] = code;
        if (ex is ValidationException ve)
        {
            pd.Extensions["errors"] = ve.Errors
                .GroupBy(e => string.IsNullOrEmpty(e.PropertyName) ? "" : char.ToLowerInvariant(e.PropertyName[0]) + e.PropertyName[1..])
                .ToDictionary(g => g.Key, g => g.Select(e => e.ErrorMessage).Distinct().ToArray());
        }
        return await problems.TryWriteAsync(new ProblemDetailsContext { HttpContext = ctx, ProblemDetails = pd, Exception = ex });
    }
}
