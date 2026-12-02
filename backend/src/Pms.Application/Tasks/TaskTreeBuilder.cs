using Pms.Application.Common;
using Pms.Application.Projects;
using Pms.Domain.Common;

namespace Pms.Application.Tasks;

/// <summary>
/// Turns a flat list of (Id, ParentTaskId) rows into a nested tree in O(n):
/// one pass groups rows by parent, a second (iterative, so deep trees cannot overflow the stack)
/// post-order pass builds nodes bottom-up and rolls up descendant counts.
/// </summary>
public static class TaskTreeBuilder
{
    public record Row(
        int Id, int? ParentTaskId, int Depth, string Title, UserRef? Assignee, Priority Priority,
        TaskItemStatus Status, DateOnly? DueDate, DateTime CreatedDate, byte[] RowVersion);

    public static IReadOnlyList<TaskTreeNodeDto> Build(IReadOnlyCollection<Row> rows, int? rootParentId, DateOnly today)
    {
        var ids = rows.Select(r => r.Id).ToHashSet();
        // Rows whose parent is not in the set are treated as roots (e.g. a subtree's root).
        var byParent = rows.ToLookup(r => r.ParentTaskId is { } p && ids.Contains(p) ? r.ParentTaskId : rootParentId);

        var built = new Dictionary<int, TaskTreeNodeDto>(rows.Count);
        var stack = new Stack<(Row Row, bool Expanded)>();
        foreach (var root in Ordered(byParent[rootParentId]).Reverse()) stack.Push((root, false));

        while (stack.Count > 0)
        {
            var (row, expanded) = stack.Pop();
            var children = Ordered(byParent[row.Id]).ToList();
            if (!expanded)
            {
                stack.Push((row, true));
                foreach (var c in Enumerable.Reverse(children)) stack.Push((c, false));
                continue;
            }

            var childNodes = children.Select(c => built[c.Id]).ToList();
            var descendants = childNodes.Sum(c => c.DescendantCount + (c.Status == TaskItemStatus.Cancelled ? 0 : 1));
            var completed = childNodes.Sum(c => c.CompletedDescendantCount + (c.Status == TaskItemStatus.Done ? 1 : 0));
            var overdue = row.DueDate < today && !TaskStatusWorkflow.IsFinished(row.Status);

            built[row.Id] = new TaskTreeNodeDto(row.Id, row.ParentTaskId, row.Depth, row.Title, row.Assignee,
                row.Priority, row.Status, row.DueDate, overdue, descendants, completed, row.RowVersion.ToToken(), childNodes);
        }

        return Ordered(byParent[rootParentId]).Select(r => built[r.Id]).ToList();
    }

    private static IEnumerable<Row> Ordered(IEnumerable<Row> rows) => rows.OrderBy(r => r.CreatedDate).ThenBy(r => r.Id);
}
