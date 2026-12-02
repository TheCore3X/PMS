using Pms.Domain.Common;
using Pms.Domain.Entities;

namespace Pms.Tests;

public class WorkflowTests
{
    [Theory]
    [InlineData(ProjectStatus.Draft, ProjectStatus.Planning, true)]
    [InlineData(ProjectStatus.Planning, ProjectStatus.InProgress, true)]
    [InlineData(ProjectStatus.InProgress, ProjectStatus.Completed, true)]
    [InlineData(ProjectStatus.InProgress, ProjectStatus.OnHold, true)]
    [InlineData(ProjectStatus.OnHold, ProjectStatus.InProgress, true)]
    [InlineData(ProjectStatus.Draft, ProjectStatus.Cancelled, true)]
    [InlineData(ProjectStatus.Planning, ProjectStatus.Cancelled, true)]
    [InlineData(ProjectStatus.InProgress, ProjectStatus.Cancelled, true)]
    [InlineData(ProjectStatus.Draft, ProjectStatus.InProgress, false)]
    [InlineData(ProjectStatus.Draft, ProjectStatus.Completed, false)]
    [InlineData(ProjectStatus.Planning, ProjectStatus.Completed, false)]
    [InlineData(ProjectStatus.OnHold, ProjectStatus.Completed, false)]
    [InlineData(ProjectStatus.OnHold, ProjectStatus.Cancelled, false)]
    [InlineData(ProjectStatus.Completed, ProjectStatus.InProgress, false)]
    [InlineData(ProjectStatus.Cancelled, ProjectStatus.Draft, false)]
    public void Project_transitions_follow_the_workflow(ProjectStatus from, ProjectStatus to, bool allowed)
        => Assert.Equal(allowed, ProjectStatusWorkflow.CanTransition(from, to));

    [Fact]
    public void Invalid_project_transition_throws_business_rule()
    {
        var p = new Project();
        var ex = Assert.Throws<BusinessRuleException>(() => p.ChangeStatus(ProjectStatus.Completed, false));
        Assert.Equal("invalid_status_transition", ex.Code);
        Assert.Equal(ProjectStatus.Draft, p.Status);
    }

    [Fact]
    public void Project_cannot_complete_with_unfinished_tasks()
    {
        var p = new Project();
        p.ChangeStatus(ProjectStatus.Planning, false);
        p.ChangeStatus(ProjectStatus.InProgress, false);
        var ex = Assert.Throws<BusinessRuleException>(() => p.ChangeStatus(ProjectStatus.Completed, hasUnfinishedTasks: true));
        Assert.Equal("unfinished_tasks", ex.Code);
    }

    [Fact]
    public void Task_completion_sets_and_reopen_clears_completed_date()
    {
        var t = new TaskItem();
        var now = DateTime.UtcNow;
        t.ChangeStatus(TaskItemStatus.InProgress, false, now);
        Assert.Equal(DateOnly.FromDateTime(now), t.StartDate);
        t.ChangeStatus(TaskItemStatus.Done, false, now);
        Assert.Equal(now, t.CompletedDate);
        t.ChangeStatus(TaskItemStatus.InProgress, false, now);
        Assert.Null(t.CompletedDate);
    }

    [Theory]
    [InlineData(TaskItemStatus.ToDo, TaskItemStatus.Done)]
    [InlineData(TaskItemStatus.Blocked, TaskItemStatus.Done)]
    [InlineData(TaskItemStatus.Done, TaskItemStatus.Cancelled)]
    public void Invalid_task_transitions_are_rejected(TaskItemStatus from, TaskItemStatus to)
        => Assert.False(TaskStatusWorkflow.CanTransition(from, to));
}
