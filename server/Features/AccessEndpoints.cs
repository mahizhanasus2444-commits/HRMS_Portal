using Hrms.Api.Common;
using Hrms.Api.Data;
using Microsoft.EntityFrameworkCore;

namespace Hrms.Api.Features;

/// <summary>User accounts, account locks and login history (replaces legacy RoleMaster / UserAccess / ViewHistory).</summary>
public static class AccessEndpoints
{
    public static void MapAccess(this WebApplication app)
    {
        var g = app.MapGroup("/api/access").WithTags("Access").RequireAuthorization(Policies.Hr);

        g.MapGet("/users", async (HrmsDbContext db, string? search, string? role, CancellationToken ct) =>
        {
            var q = db.Users.AsNoTracking().Where(u => u.Employee!.Status != EmployeeStatus.Exited || u.IsActive);
            if (!string.IsNullOrWhiteSpace(search))
            {
                var s = search.Trim();
                q = q.Where(u => u.Email.Contains(s) || u.Employee!.FirstName.Contains(s) || u.Employee.LastName.Contains(s) || u.Employee.EmployeeCode.Contains(s));
            }
            if (Enum.TryParse<Role>(role, true, out var r)) q = q.Where(u => u.Role == r);
            var now = DateTime.UtcNow;
            var rows = await q.OrderBy(u => u.Employee!.FirstName).Select(u => new
            {
                u.Id, u.EmployeeId, login = u.Email, name = u.Employee!.FirstName + " " + u.Employee.LastName, u.Employee.EmployeeCode,
                department = u.Employee.Department!.Name, designation = u.Employee.Designation!.Title, role = u.Role.ToString(),
                u.IsActive, u.FailedLogins, locked = u.LockedUntil != null && u.LockedUntil > now, u.LockedUntil, u.LastLoginAt, u.MustChangePassword
            }).ToListAsync(ct);
            return Results.Ok(rows);
        });

        g.MapGet("/summary", async (HrmsDbContext db, Clock clock, CancellationToken ct) =>
        {
            var now = DateTime.UtcNow;
            var since = clock.ToUtc(clock.Today.AddDays(-29), TimeOnly.MinValue);
            var todayStart = clock.ToUtc(clock.Today, TimeOnly.MinValue);
            var byRole = await db.Users.AsNoTracking().Where(u => u.IsActive).GroupBy(u => u.Role).Select(x => new { role = x.Key.ToString(), count = x.Count() }).ToListAsync(ct);
            var logins = await db.AuditLogs.AsNoTracking().Where(a => a.At >= since && (a.Action == "Login" || a.Action == "LoginFailed"))
                .Select(a => new { a.At, a.Action }).ToListAsync(ct);
            var daily = Enumerable.Range(0, 30).Select(i => clock.Today.AddDays(-29 + i)).Select(d => new
            {
                date = d,
                success = logins.Count(l => l.Action == "Login" && DateOnly.FromDateTime(clock.ToLocal(l.At)) == d),
                failed = logins.Count(l => l.Action == "LoginFailed" && DateOnly.FromDateTime(clock.ToLocal(l.At)) == d),
            });
            return Results.Ok(new
            {
                active = await db.Users.CountAsync(u => u.IsActive, ct),
                locked = await db.Users.CountAsync(u => u.LockedUntil != null && u.LockedUntil > now, ct),
                mustChange = await db.Users.CountAsync(u => u.IsActive && u.MustChangePassword, ct),
                activeToday = await db.Users.CountAsync(u => u.LastLoginAt != null && u.LastLoginAt >= todayStart, ct),
                byRole, daily
            });
        });

        g.MapGet("/logins", async (HrmsDbContext db, Clock clock, DateOnly? from, DateOnly? to, int? userId, string? result, int page = 1, int pageSize = 50, CancellationToken ct = default) =>
        {
            pageSize = Math.Clamp(pageSize, 10, 200);
            var f = clock.ToUtc(from ?? clock.Today.AddDays(-6), TimeOnly.MinValue);
            var t = clock.ToUtc((to ?? clock.Today).AddDays(1), TimeOnly.MinValue);
            var q = db.AuditLogs.AsNoTracking().Where(a => a.At >= f && a.At < t && (a.Action == "Login" || a.Action == "LoginFailed"));
            if (result == "success") q = q.Where(a => a.Action == "Login");
            if (result == "failed") q = q.Where(a => a.Action == "LoginFailed");
            if (userId is not null) { var id = userId.Value.ToString(); q = q.Where(a => a.EntityId == id); }
            var total = await q.CountAsync(ct);
            var items = await q.OrderByDescending(a => a.At).Skip((Math.Max(1, page) - 1) * pageSize).Take(pageSize)
                .Select(a => new { a.Id, a.Action, a.EntityId, a.IpAddress, a.At }).ToListAsync(ct);
            var ids = items.Select(i => int.TryParse(i.EntityId, out var n) ? n : 0).Distinct().ToList();
            var users = await db.Users.AsNoTracking().Where(u => ids.Contains(u.Id))
                .Select(u => new { u.Id, u.EmployeeId, u.Email, name = u.Employee!.FirstName + " " + u.Employee.LastName, role = u.Role.ToString() }).ToDictionaryAsync(u => u.Id, ct);
            return Results.Ok(new
            {
                total, page, pageSize,
                items = items.Select(i =>
                {
                    users.TryGetValue(int.TryParse(i.EntityId, out var n) ? n : 0, out var u);
                    return new { i.Id, success = i.Action == "Login", i.At, ip = i.IpAddress, userId = u?.Id, employeeId = u?.EmployeeId, name = u?.name ?? "Unknown", login = u?.Email, role = u?.role };
                })
            });
        });

        g.MapPost("/users/{id:int}/unlock", async (int id, HrmsDbContext db, Audit audit, CancellationToken ct) =>
        {
            var u = await db.Users.FindAsync([id], ct);
            if (u is null) return ApiErrors.NotFound("User");
            u.LockedUntil = null; u.FailedLogins = 0;
            audit.Log("AccountUnlocked", "User", id);
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        });

        g.MapPost("/users/{id:int}/active", async (int id, SetActive req, HrmsDbContext db, CurrentUser me, Audit audit, CancellationToken ct) =>
        {
            var u = await db.Users.FindAsync([id], ct);
            if (u is null) return ApiErrors.NotFound("User");
            if (u.EmployeeId == me.EmployeeId) return ApiErrors.Problem("You can't deactivate your own account.");
            if (u.Role == Role.Admin && me.Role != Role.Admin) return ApiErrors.Forbidden("Only an Admin can change an Admin account.");
            u.IsActive = req.Active;
            if (!req.Active)   // sign the user out everywhere
                await db.RefreshTokens.Where(r => r.UserId == id && r.RevokedAt == null).ExecuteUpdateAsync(s => s.SetProperty(r => r.RevokedAt, DateTime.UtcNow), ct);
            audit.Log(req.Active ? "AccountActivated" : "AccountDeactivated", "User", id);
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        });
    }

    public record SetActive(bool Active);
}
