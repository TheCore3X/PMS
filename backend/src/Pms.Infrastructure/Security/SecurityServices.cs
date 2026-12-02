using System.IdentityModel.Tokens.Jwt;
using System.Security.Claims;
using System.Text;
using Microsoft.AspNetCore.Identity;
using Microsoft.Extensions.Options;
using Microsoft.IdentityModel.Tokens;
using Pms.Application;
using Pms.Domain.Entities;

namespace Pms.Infrastructure.Security;

public class JwtOptions
{
    public const string Section = "Jwt";
    public string Issuer { get; set; } = "pms-api";
    public string Audience { get; set; } = "pms-web";
    /// <summary>HMAC-SHA256 signing key; at least 32 bytes. Supplied via environment/secret store in production.</summary>
    public string Key { get; set; } = "";
    public int ExpiryMinutes { get; set; } = 480;
}

public static class AppClaims
{
    public const string Permission = "perm";
    public const string Role = "role";
}

public class TokenService(IOptions<JwtOptions> options, TimeProvider clock) : ITokenService
{
    public (string Token, DateTime ExpiresAt) CreateToken(User user, IReadOnlyCollection<string> roles, IReadOnlyCollection<string> permissions)
    {
        var o = options.Value;
        var now = clock.GetUtcNow().UtcDateTime;
        var expires = now.AddMinutes(o.ExpiryMinutes);

        var claims = new List<Claim>
        {
            new(JwtRegisteredClaimNames.Sub, user.Id.ToString()),
            new(JwtRegisteredClaimNames.UniqueName, user.UserName),
            new(JwtRegisteredClaimNames.Name, user.FullName),
            new(JwtRegisteredClaimNames.Jti, Guid.NewGuid().ToString("N"))
        };
        // Short "role" claim type: matches RoleClaimType in the JWT bearer setup (MapInboundClaims = false).
        claims.AddRange(roles.Select(r => new Claim(AppClaims.Role, r)));
        claims.AddRange(permissions.Select(p => new Claim(AppClaims.Permission, p)));

        var creds = new SigningCredentials(new SymmetricSecurityKey(Encoding.UTF8.GetBytes(o.Key)), SecurityAlgorithms.HmacSha256);
        var token = new JwtSecurityToken(o.Issuer, o.Audience, claims, now, expires, creds);
        return (new JwtSecurityTokenHandler().WriteToken(token), expires);
    }
}

/// <summary>ASP.NET Core Identity's PBKDF2 hasher (salted, versioned, iteration count upgradeable).</summary>
public class PasswordService : IPasswordService
{
    private readonly PasswordHasher<User> _hasher = new();

    public string Hash(User user, string password) => _hasher.HashPassword(user, password);

    public bool Verify(User user, string password) =>
        !string.IsNullOrEmpty(user.PasswordHash) &&
        _hasher.VerifyHashedPassword(user, user.PasswordHash, password) != PasswordVerificationResult.Failed;
}
