using System.IdentityModel.Tokens.Jwt;
using System.Security.Claims;
using Pms.Application;
using Pms.Application.Security;
using Pms.Infrastructure.Security;

namespace Pms.Api.Infrastructure;

public class HttpCurrentUser(IHttpContextAccessor accessor) : ICurrentUser
{
    private ClaimsPrincipal? Principal => accessor.HttpContext?.User;

    public int? UserId =>
        int.TryParse(Principal?.FindFirstValue(JwtRegisteredClaimNames.Sub) ?? Principal?.FindFirstValue(ClaimTypes.NameIdentifier), out var id)
            ? id : null;

    public string? UserName => Principal?.FindFirstValue(JwtRegisteredClaimNames.UniqueName);
    public bool IsAuthenticated => Principal?.Identity?.IsAuthenticated == true;
    public bool IsAdmin => Principal?.IsInRole(Roles.Admin) == true;
    public bool HasPermission(string permission) => Principal?.HasClaim(AppClaims.Permission, permission) == true;
}
