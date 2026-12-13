using System.IdentityModel.Tokens.Jwt;
using System.Security.Claims;
using System.Security.Cryptography;
using System.Text;
using Hrms.Api.Common;
using Hrms.Api.Data;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.IdentityModel.Tokens;

namespace Hrms.Api.Features;

public sealed class JwtOptions
{
    public string Issuer { get; set; } = "sts-hrms";
    public string Audience { get; set; } = "sts-hrms-web";
    public string Key { get; set; } = "";
    public int AccessTokenMinutes { get; set; } = 15;
    public int RefreshTokenDays { get; set; } = 7;
}

public sealed class TokenService(JwtOptions options)
{
    public string CreateAccessToken(AppUser user, Employee emp)
    {
        var claims = new[]
        {
            new Claim(ClaimTypes.NameIdentifier, user.Id.ToString()),
            new Claim("emp", emp.Id.ToString()),
            new Claim(ClaimTypes.Role, user.Role.ToString()),
            new Claim(ClaimTypes.Name, emp.FullName),
            new Claim(ClaimTypes.Email, user.Email),
        };
        var creds = new SigningCredentials(new SymmetricSecurityKey(Encoding.UTF8.GetBytes(options.Key)), SecurityAlgorithms.HmacSha256);
        var token = new JwtSecurityToken(options.Issuer, options.Audience, claims,
            expires: DateTime.UtcNow.AddMinutes(options.AccessTokenMinutes), signingCredentials: creds);
        return new JwtSecurityTokenHandler().WriteToken(token);
    }

    public static string NewRefreshToken() => Convert.ToBase64String(RandomNumberGenerator.GetBytes(48));
    public static string Hash(string token) => Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(token)));
}

public static class AuthEndpoints
{
    private const string RefreshCookie = "hrms_rt";
    private const int MaxFailedLogins = 5;

    public record LoginRequest(string Email, string Password, string? Company = null);
    public record ChangePasswordRequest(string CurrentPassword, string NewPassword);
    public record MeDto(int UserId, int EmployeeId, string Name, string Email, string Role, string Designation, string Department, bool MustChangePassword, string? CompanyCode);
    public record AuthResponse(string AccessToken, int ExpiresIn, MeDto User);

    public static void MapAuth(this IEndpointRouteBuilder app)
    {
        var g = app.MapGroup("/api/auth").WithTags("Auth");

        g.MapPost("/login", async (LoginRequest req, HrmsDbContext db, TokenService tokens, JwtOptions jwt, HttpContext http, Audit audit, CancellationToken ct) =>
        {
            if (string.IsNullOrWhiteSpace(req.Email) || string.IsNullOrWhiteSpace(req.Password))
                return ApiErrors.Problem("Email/username and password are required.");

            var email = req.Email.Trim().ToLowerInvariant();
            var user = await db.Users.Include(u => u.Employee).ThenInclude(e => e!.Designation)
                .Include(u => u.Employee).ThenInclude(e => e!.Department)
                .Include(u => u.Employee).ThenInclude(e => e!.Company)
                .FirstOrDefaultAsync(u => u.Email == email, ct);

            const string invalid = "Invalid email/username or password.";
            if (user is null || !user.IsActive) return ApiErrors.Problem(invalid, 401);
            if (user.LockedUntil > DateTime.UtcNow)
                return ApiErrors.Problem($"Account locked after repeated failed attempts. Try again after {user.LockedUntil:HH:mm} UTC.", 423);

            var hasher = new PasswordHasher<AppUser>();
            var result = hasher.VerifyHashedPassword(user, user.PasswordHash, req.Password);
            if (result == PasswordVerificationResult.Failed)
            {
                user.FailedLogins++;
                if (user.FailedLogins >= MaxFailedLogins) { user.LockedUntil = DateTime.UtcNow.AddMinutes(15); user.FailedLogins = 0; }
                audit.Log("LoginFailed", "User", user.Id);   // never log the password
                await db.SaveChangesAsync(ct);
                return ApiErrors.Problem(invalid, 401);
            }
            // Signing in on another company's branded login page: answer exactly like a wrong password.
            if (!string.IsNullOrWhiteSpace(req.Company))
            {
                var code = user.Employee!.Company?.Code ?? await db.Set<Company>().Where(c => c.IsDefault).Select(c => c.Code).FirstOrDefaultAsync(ct);
                if (code is not null && !string.Equals(code, req.Company.Trim(), StringComparison.OrdinalIgnoreCase)) return ApiErrors.Problem(invalid, 401);
            }
            if (result == PasswordVerificationResult.SuccessRehashNeeded) user.PasswordHash = hasher.HashPassword(user, req.Password);

            user.FailedLogins = 0;
            user.LockedUntil = null;
            user.LastLoginAt = DateTime.UtcNow;
            var refresh = await IssueRefreshAsync(db, user, jwt, http, ct);
            audit.Log("Login", "User", user.Id);
            await db.SaveChangesAsync(ct);
            return Results.Ok(new AuthResponse(tokens.CreateAccessToken(user, user.Employee!), jwt.AccessTokenMinutes * 60, ToMe(user)));
        }).RequireRateLimiting("login").AllowAnonymous();

        g.MapPost("/refresh", async (HrmsDbContext db, TokenService tokens, JwtOptions jwt, HttpContext http, CancellationToken ct) =>
        {
            if (!http.Request.Cookies.TryGetValue(RefreshCookie, out var raw) || string.IsNullOrEmpty(raw)) return Results.Unauthorized();
            var hash = TokenService.Hash(raw);
            var stored = await db.RefreshTokens.Include(t => t.User).ThenInclude(u => u!.Employee).ThenInclude(e => e!.Designation)
                .Include(t => t.User).ThenInclude(u => u!.Employee).ThenInclude(e => e!.Department)
                .Include(t => t.User).ThenInclude(u => u!.Employee).ThenInclude(e => e!.Company)
                .FirstOrDefaultAsync(t => t.TokenHash == hash, ct);
            if (stored is null || stored.User is null || !stored.User.IsActive || stored.ExpiresAt < DateTime.UtcNow)
                return Results.Unauthorized();
            // A token rotated in the last 30s may legitimately be replayed (two tabs refreshing at once): allow it.
            if (stored.RevokedAt is not null && stored.RevokedAt < DateTime.UtcNow.AddSeconds(-30))
            {
                // Reuse of an old rotated token: likely stolen â€” revoke the whole family for this user.
                await db.RefreshTokens.Where(t => t.UserId == stored.UserId && t.RevokedAt == null)
                    .ExecuteUpdateAsync(s => s.SetProperty(t => t.RevokedAt, DateTime.UtcNow), ct);
                return Results.Unauthorized();
            }
            stored.RevokedAt ??= DateTime.UtcNow;
            await IssueRefreshAsync(db, stored.User, jwt, http, ct);
            await db.SaveChangesAsync(ct);
            return Results.Ok(new AuthResponse(tokens.CreateAccessToken(stored.User, stored.User.Employee!), jwt.AccessTokenMinutes * 60, ToMe(stored.User)));
        }).AllowAnonymous();

        g.MapPost("/logout", async (HrmsDbContext db, HttpContext http, CancellationToken ct) =>
        {
            if (http.Request.Cookies.TryGetValue(RefreshCookie, out var raw) && !string.IsNullOrEmpty(raw))
            {
                var hash = TokenService.Hash(raw);
                await db.RefreshTokens.Where(t => t.TokenHash == hash)
                    .ExecuteUpdateAsync(s => s.SetProperty(t => t.RevokedAt, DateTime.UtcNow), ct);
            }
            http.Response.Cookies.Delete(RefreshCookie, new CookieOptions { Path = "/api/auth" });
            return Results.NoContent();
        }).AllowAnonymous();

        g.MapGet("/me", async (HrmsDbContext db, CurrentUser me, CancellationToken ct) =>
        {
            var user = await db.Users.AsNoTracking().Include(u => u.Employee).ThenInclude(e => e!.Designation)
                .Include(u => u.Employee).ThenInclude(e => e!.Department)
                .Include(u => u.Employee).ThenInclude(e => e!.Company)
                .FirstOrDefaultAsync(u => u.Id == me.UserId, ct);
            return user is null ? Results.Unauthorized() : Results.Ok(ToMe(user));
        }).RequireAuthorization();

        g.MapPost("/change-password", async (ChangePasswordRequest req, HrmsDbContext db, CurrentUser me, Audit audit, CancellationToken ct) =>
        {
            var user = await db.Users.FirstAsync(u => u.Id == me.UserId, ct);
            var hasher = new PasswordHasher<AppUser>();
            if (hasher.VerifyHashedPassword(user, user.PasswordHash, req.CurrentPassword) == PasswordVerificationResult.Failed)
                return ApiErrors.Validation("currentPassword", "Current password is incorrect.");
            var policyError = PasswordPolicy.Check(req.NewPassword);
            if (policyError is not null) return ApiErrors.Validation("newPassword", policyError);
            user.PasswordHash = hasher.HashPassword(user, req.NewPassword);
            user.MustChangePassword = false;
            audit.Log("PasswordChanged", "User", user.Id);
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        }).RequireAuthorization();
    }

    private static async Task<string> IssueRefreshAsync(HrmsDbContext db, AppUser user, JwtOptions jwt, HttpContext http, CancellationToken ct)
    {
        var raw = TokenService.NewRefreshToken();
        var expires = DateTime.UtcNow.AddDays(jwt.RefreshTokenDays);
        db.RefreshTokens.Add(new RefreshToken { UserId = user.Id, TokenHash = TokenService.Hash(raw), ExpiresAt = expires });
        // Housekeeping: drop this user's expired tokens.
        await db.RefreshTokens.Where(t => t.UserId == user.Id && t.ExpiresAt < DateTime.UtcNow).ExecuteDeleteAsync(ct);
        http.Response.Cookies.Append(RefreshCookie, raw, new CookieOptions
        {
            HttpOnly = true,
            Secure = http.Request.IsHttps,
            SameSite = SameSiteMode.Strict,
            Path = "/api/auth",
            Expires = expires
        });
        return raw;
    }

    private static MeDto ToMe(AppUser u) => new(u.Id, u.EmployeeId, u.Employee!.FullName, u.Email, u.Role.ToString(),
        u.Employee.Designation?.Title ?? "", u.Employee.Department?.Name ?? "", u.MustChangePassword, u.Employee.Company?.Code);
}

public static class PasswordPolicy
{
    public static string? Check(string? pwd)
    {
        if (string.IsNullOrEmpty(pwd) || pwd.Length < 8) return "Password must be at least 8 characters.";
        if (!pwd.Any(char.IsUpper) || !pwd.Any(char.IsLower) || !pwd.Any(char.IsDigit))
            return "Password must contain upper-case, lower-case letters and a digit.";
        return null;
    }
}
