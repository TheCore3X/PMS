using Microsoft.EntityFrameworkCore;
using Pms.Application.Projects;
using Pms.Application.Tasks;
using Pms.Domain.Common;
using Pms.Domain.Entities;

namespace Pms.Tests;

public class ServiceTests : IDisposable
{
    private readonly TestDb _t = new();
    public void Dispose() => _t.Dispose();

    private static CreateTaskRequest Req(string title, int? assignee = null) =>
        new(title, null, assignee, Priority.Medium, null, null);

    [Fact]
    public async Task Builds_unlimited_depth_hierarchy_and_retrieves_it_with_cte_and_tree()
    {
        var p = await _t.CreateActiveProjectAsync();
        var (_, tasks, _) = _t.Services();

        var root = await tasks.CreateAsync(p.Id, Req("root"), default);
        var current = root;
        for (var i = 1; i <= 12; i++) current = await tasks.CreateSubtaskAsync(current.Id, Req($"level {i}"), default);
        Assert.Equal(12, current.Depth);

        var subtree = await tasks.GetSubtreeAsync(root.Id, default);
        Assert.Equal(12, subtree.DescendantCount);

        var tree = await tasks.GetProjectTreeAsync(p.Id, default);
        var node = Assert.Single(tree);
        var depth = 0;
        while (node.Children.Count > 0) { node = node.Children.Single(); depth++; }
        Assert.Equal(12, depth);

        var details = await tasks.GetDetailsAsync(current.Id, default);
        Assert.Equal(12, details.Ancestors.Count);
        Assert.Equal("root", details.Ancestors[0].Title);
    }

    [Fact]
    public async Task Task_cannot_be_completed_while_subtasks_are_open()
    {
        var p = await _t.CreateActiveProjectAsync();
        var (_, tasks, _) = _t.Services();
        var parent = await tasks.CreateAsync(p.Id, Req("parent"), default);
        await tasks.CreateSubtaskAsync(parent.Id, Req("child"), default);

        parent = await tasks.ChangeStatusAsync(parent.Id, new ChangeTaskStatusRequest(TaskItemStatus.InProgress, parent.RowVersion, null), default);
        var ex = await Assert.ThrowsAsync<BusinessRuleException>(() =>
            tasks.ChangeStatusAsync(parent.Id, new ChangeTaskStatusRequest(TaskItemStatus.Done, parent.RowVersion, null), default));
        Assert.Equal("unfinished_subtasks", ex.Code);
    }

    [Fact]
    public async Task Project_cannot_complete_while_tasks_are_open_enforced_by_api_layer()
    {
        var p = await _t.CreateActiveProjectAsync();
        var (projects, tasks, _) = _t.Services();
        await tasks.CreateAsync(p.Id, Req("open task"), default);
        p = await projects.GetAsync(p.Id, default);

        var ex = await Assert.ThrowsAsync<BusinessRuleException>(() =>
            projects.ChangeStatusAsync(p.Id, new ChangeProjectStatusRequest(ProjectStatus.Completed, p.RowVersion, null), default));
        Assert.Equal("unfinished_tasks", ex.Code);
    }

    [Fact]
    public async Task Cancelling_a_task_cancels_its_open_subtree()
    {
        var p = await _t.CreateActiveProjectAsync();
        var (_, tasks, db) = _t.Services();
        var root = await tasks.CreateAsync(p.Id, Req("root"), default);
        var child = await tasks.CreateSubtaskAsync(root.Id, Req("child"), default);
        await tasks.CreateSubtaskAsync(child.Id, Req("grandchild"), default);

        await tasks.ChangeStatusAsync(root.Id, new ChangeTaskStatusRequest(TaskItemStatus.Cancelled, root.RowVersion, "descoped"), default);

        var statuses = await _t.NewContext().Tasks.Select(t => t.Status).ToListAsync();
        Assert.All(statuses, s => Assert.Equal(TaskItemStatus.Cancelled, s));
    }

    [Fact]
    public async Task Stale_row_version_is_rejected()
    {
        var p = await _t.CreateActiveProjectAsync();
        var (_, tasks, _) = _t.Services();
        var task = await tasks.CreateAsync(p.Id, Req("t"), default);
        var staleToken = task.RowVersion;

        await tasks.UpdateAsync(task.Id, new UpdateTaskRequest("first edit", null, null, Priority.High, null, null, staleToken), default);

        var (_, tasks2, _) = _t.Services();
        await Assert.ThrowsAsync<ConcurrencyException>(() =>
            tasks2.UpdateAsync(task.Id, new UpdateTaskRequest("second edit", null, null, Priority.Low, null, null, staleToken), default));
    }

    [Fact]
    public async Task Concurrent_write_between_load_and_save_is_detected_by_the_database()
    {
        var p = await _t.CreateActiveProjectAsync();
        var (_, tasks, _) = _t.Services();
        var task = await tasks.CreateAsync(p.Id, Req("t"), default);

        // User A loads the entity...
        var dbA = _t.NewContext();
        var entityA = await dbA.Tasks.SingleAsync(x => x.Id == task.Id);
        // ...user B saves in the meantime...
        await tasks.UpdateAsync(task.Id, new UpdateTaskRequest("B wins", null, null, Priority.High, null, null, task.RowVersion), default);
        // ...A's write must not silently overwrite B's.
        entityA.Title = "A loses";
        await Assert.ThrowsAsync<DbUpdateConcurrencyException>(() => dbA.SaveChangesAsync());
    }

    [Fact]
    public async Task Tasks_can_only_be_assigned_to_active_members()
    {
        var p = await _t.CreateActiveProjectAsync();
        var (_, tasks, _) = _t.Services();
        var ex = await Assert.ThrowsAsync<BusinessRuleException>(() => tasks.CreateAsync(p.Id, Req("t", _t.Outsider.Id), default));
        Assert.Equal("assignee_not_member", ex.Code);

        var ok = await tasks.CreateAsync(p.Id, Req("t", _t.Dev.Id), default);
        Assert.Equal(_t.Dev.Id, ok.Assignee!.Id);
    }

    [Fact]
    public async Task Non_members_cannot_see_the_project_and_members_cannot_manage_it()
    {
        var p = await _t.CreateActiveProjectAsync();

        _t.ActAs(_t.Outsider);
        var (projects, _, _) = _t.Services();
        await Assert.ThrowsAsync<NotFoundException>(() => projects.GetAsync(p.Id, default));
        Assert.Equal(0, (await projects.ListAsync(new ProjectListQuery(), default)).TotalCount);

        _t.ActAs(_t.Dev);
        (projects, _, _) = _t.Services();
        Assert.Equal(p.Id, (await projects.GetAsync(p.Id, default)).Id);
        await Assert.ThrowsAsync<ForbiddenException>(() =>
            projects.UpdateAsync(p.Id, new UpdateProjectRequest("x", null, p.StartDate, null, Priority.Low, _t.Pm.Id, p.RowVersion), default));
    }

    [Fact]
    public async Task Removing_member_with_open_tasks_requires_explicit_unassign()
    {
        var p = await _t.CreateActiveProjectAsync();
        var (projects, tasks, _) = _t.Services();
        var task = await tasks.CreateAsync(p.Id, Req("t", _t.Dev.Id), default);

        var ex = await Assert.ThrowsAsync<BusinessRuleException>(() => projects.RemoveMemberAsync(p.Id, _t.Dev.Id, false, default));
        Assert.Equal("member_has_open_tasks", ex.Code);

        await projects.RemoveMemberAsync(p.Id, _t.Dev.Id, unassignTasks: true, default);
        var (_, tasks2, _) = _t.Services();
        Assert.Null((await tasks2.GetDetailsAsync(task.Id, default)).Task.Assignee);
    }

    [Fact]
    public async Task Status_changes_are_written_to_the_audit_log_with_comment()
    {
        var p = await _t.CreateActiveProjectAsync();
        var (projects, _, _) = _t.Services();
        await projects.ChangeStatusAsync(p.Id, new ChangeProjectStatusRequest(ProjectStatus.OnHold, p.RowVersion, "waiting for budget"), default);

        var history = await projects.GetHistoryAsync(p.Id, new Application.Common.PageQuery(), default);
        var last = history.Items.First();
        Assert.Equal(AuditAction.StatusChanged, last.Action);
        Assert.Contains("OnHold", last.Changes);
        Assert.Contains("waiting for budget", last.Changes);
        Assert.Equal("pm", last.UserName);
    }
}
