namespace Pms.Domain.Common;

/// <summary>Base type for expected, client-caused failures. Mapped to ProblemDetails by the API.</summary>
public abstract class AppException(string message) : Exception(message);

/// <summary>A business rule was violated (HTTP 422).</summary>
public sealed class BusinessRuleException(string message, string? code = null) : AppException(message)
{
    public string Code { get; } = code ?? "business_rule";
}

/// <summary>Resource missing or not visible to the caller (HTTP 404).</summary>
public sealed class NotFoundException(string entity, object key)
    : AppException($"{entity} '{key}' was not found.");

/// <summary>Caller is authenticated but not allowed to do this (HTTP 403).</summary>
public sealed class ForbiddenException(string message = "You are not allowed to perform this action.")
    : AppException(message);

/// <summary>Duplicate / uniqueness conflict, e.g. a project code already in use (HTTP 409).</summary>
public sealed class ConflictException(string message) : AppException(message);

/// <summary>The client edited a stale version of the record (HTTP 409, code "concurrency").</summary>
public sealed class ConcurrencyException()
    : AppException("This record was changed by someone else after you loaded it. Reload and try again.");
