namespace Pms.Application.Common;

/// <summary>
/// Request-scoped extra information attached to the audit entries written by the next SaveChanges
/// (for example the reason a user gave for a status change).
/// </summary>
public class AuditContext
{
    public string? Comment { get; set; }
}
