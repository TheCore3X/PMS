using FluentValidation;
using Microsoft.Extensions.DependencyInjection;
using Pms.Application.Common;
using Pms.Application.Dashboard;
using Pms.Application.Projects;
using Pms.Application.Tasks;
using Pms.Application.Users;

namespace Pms.Application;

public static class DependencyInjection
{
    public static IServiceCollection AddApplication(this IServiceCollection services)
    {
        services.AddValidatorsFromAssembly(typeof(DependencyInjection).Assembly, includeInternalTypes: true);
        services.AddSingleton(TimeProvider.System);
        services.AddScoped<AuditContext>();
        services.AddScoped<ProjectAccess>();
        services.AddScoped<ProjectService>();
        services.AddScoped<TaskService>();
        services.AddScoped<AuthService>();
        services.AddScoped<UserService>();
        services.AddScoped<DashboardService>();
        return services;
    }
}
