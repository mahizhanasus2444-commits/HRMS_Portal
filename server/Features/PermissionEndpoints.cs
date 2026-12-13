using Hrms.Api.Common;
using Hrms.Api.Data;
using Microsoft.EntityFrameworkCore;

namespace Hrms.Api.Features;

/// <summary>Short-duration "permission" (a few hours off during the work day), with a monthly allowance.</summary>
public static class PermissionEndpoints
{
    public record ApplyPermission(DateOnly Date, TimeOnly FromTime, TimeOnly ToTime, PermissionType Type, string Reason);

    public static void MapPermissions(this IEndpointRouteBuilder app)
    {
        var g = app.MapGroup("/api/permissions").WithTags("Permissions").RequireAuthorization();

        g.MapGet("/mine", async (int? year, int? month, HrmsDbContext db, CurrentUser me, Clock clock, CompanyOptions co, CancellationToken ct) =>
        {
            var y = year ?? clock.Today.Year;
            var m = month ?? clock.Today.Month;
            var items = await db.PermissionRequests.AsNoTracking().Where(p => p.EmployeeId == me.EmployeeId && p.Date.Year == y && p.Date.Month == m)
                .OrderByDescending(p => p.Date).ThenByDescending(p => p.FromTime).Select(Projection()).ToListAsync(ct);
            var used = await UsedMinutesAsync(db, me.EmployeeId, y, m, null, ct);
            return Results.Ok(new { items, usedMinutes = used, limitMinutes = co.MonthlyPermissionMinutes, maxPerRequest = co.MaxPermissionMinutesPerRequest });
        });

        g.MapPost("/", async (ApplyPermission r, HrmsDbContext db, CurrentUser me, Clock clock, CompanyOptions co, WorkCalendar cal, Audit audit, CancellationToken ct) =>
        {
            if (r.ToTime <= r.FromTime) return ApiErrors.Validation("toTime", "End time must be after start time.");
            if (string.IsNullOrWhiteSpace(r.Reason) || r.Reason.Trim().Length < 3) return ApiErrors.Validation("reason", "Please give a reason.");
            if (r.Date < clock.Today.AddDays(-7)) return ApiErrors.Validation("date", "Permission can be raised up to 7 days after the date.");
            if (r.Date > clock.Today.AddDays(60)) return ApiErrors.Validation("date", "Too far in the future.");
            if (cal.IsWeekend(r.Date) || (await cal.HolidaysAsync(r.Date, r.Date, ct)).Count > 0) return ApiErrors.Validation("date", "That is not a working day.");
            if (r.FromTime < co.ShiftStart.AddHours(-1) || r.ToTime > co.ShiftEnd.AddHours(1))
                return ApiErrors.Validation("fromTime", $"Permission must be within working hours ({co.ShiftStart:HH:mm}-{co.ShiftEnd:HH:mm}).");

            var minutes = (int)(r.ToTime - r.FromTime).TotalMinutes;
            if (minutes < 15) return ApiErrors.Validation("toTime", "Minimum permission is 15 minutes.");
            if (minutes > co.MaxPermissionMinutesPerRequest)
                return ApiErrors.Validation("toTime", $"A single permission cannot exceed {co.MaxPermissionMinutesPerRequest / 60.0:0.#} hours. Apply for half-day leave instead.");

            var used = await UsedMinutesAsync(db, me.EmployeeId, r.Date.Year, r.Date.Month, null, ct);
            if (r.Type != PermissionType.Official && used + minutes > co.MonthlyPermissionMinutes)
                return ApiErrors.Validation("toTime", $"Monthly permission limit reached: {co.MonthlyPermissionMinutes - used} minute(s) left this month.");

            var overlap = await db.PermissionRequests.AnyAsync(p => p.EmployeeId == me.EmployeeId && p.Date == r.Date
                && (p.Status == RequestStatus.Pending || p.Status == RequestStatus.Approved) && p.FromTime < r.ToTime && p.ToTime > r.FromTime, ct);
            if (overlap) return ApiErrors.Validation("fromTime", "Overlaps with another permission on that day.");
            var onLeave = await db.LeaveRequests.AnyAsync(l => l.EmployeeId == me.EmployeeId && l.Status == RequestStatus.Approved
                && l.HalfDay == HalfDaySession.None && l.FromDate <= r.Date && l.ToDate >= r.Date, ct);
            if (onLeave) return ApiErrors.Validation("date", "You are on leave that day.");

            var managerId = await db.Employees.Where(e => e.Id == me.EmployeeId).Select(e => e.ManagerId).FirstOrDefaultAsync(ct);
            var p = new PermissionRequest
            {
                EmployeeId = me.EmployeeId, Date = r.Date, FromTime = r.FromTime, ToTime = r.ToTime, Minutes = minutes, Type = r.Type,
                Reason = r.Reason.Trim(), Status = RequestStatus.Pending, ApproverId = managerId
            };
            db.PermissionRequests.Add(p);
            if (managerId is { } m) audit.Notify(m, "Permission request", $"{minutes} min on {r.Date:dd MMM} ({r.FromTime:HH:mm}-{r.ToTime:HH:mm}) needs approval.", "/approvals?tab=permissions");
            await db.SaveChangesAsync(ct);
            audit.Log("Apply", "Permission", p.Id, $"{r.Date} {r.FromTime}-{r.ToTime}");
            await db.SaveChangesAsync(ct);
            return Results.Created($"/api/permissions/{p.Id}", new { p.Id, p.Minutes });
        });

        g.MapPost("/{id:int}/cancel", async (int id, HrmsDbContext db, CurrentUser me, Clock clock, Audit audit, CancellationToken ct) =>
        {
            var p = await db.PermissionRequests.FirstOrDefaultAsync(x => x.Id == id && x.EmployeeId == me.EmployeeId, ct);
            if (p is null) return ApiErrors.NotFound("Permission");
            if (p.Status is RequestStatus.Rejected or RequestStatus.Cancelled) return ApiErrors.Problem("This request is already closed.", 409);
            if (p.Status == RequestStatus.Approved && p.Date < clock.Today) return ApiErrors.Problem("Past approved permissions cannot be cancelled.", 409);
            p.Status = RequestStatus.Cancelled;
            p.ActionedAt = DateTime.UtcNow;
            audit.Log("Cancel", "Permission", id);
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        });

        g.MapGet("/approvals", async (RequestStatus? status, HrmsDbContext db, AccessPolicy access, CurrentUser me, CancellationToken ct) =>
        {
            var scope = await access.ApprovableEmployeeIdsAsync(ct);
            var q = db.PermissionRequests.AsNoTracking().Where(p => p.Status == (status ?? RequestStatus.Pending) && p.EmployeeId != me.EmployeeId);
            if (scope is not null) q = q.Where(p => scope.Contains(p.EmployeeId));
            return Results.Ok(await q.OrderBy(p => p.Date).ThenBy(p => p.FromTime).Take(300).Select(Projection()).ToListAsync(ct));
        }).RequireAuthorization(Policies.Manager);

        g.MapPost("/{id:int}/review", async (int id, LeaveEndpoints.ReviewRequest r, HrmsDbContext db, CurrentUser me, AccessPolicy access, Audit audit, CancellationToken ct) =>
        {
            var p = await db.PermissionRequests.FirstOrDefaultAsync(x => x.Id == id, ct);
            if (p is null) return ApiErrors.NotFound("Permission");
            if (!await access.CanApproveForAsync(p.EmployeeId, ct)) return ApiErrors.Forbidden("You cannot act on this request.");
            if (p.Status != RequestStatus.Pending) return ApiErrors.Problem("This request has already been actioned.", 409);
            if (!r.Approve && string.IsNullOrWhiteSpace(r.Comment)) return ApiErrors.Validation("comment", "Add a reason for rejecting.");
            p.Status = r.Approve ? RequestStatus.Approved : RequestStatus.Rejected;
            p.ApproverId = me.EmployeeId;
            p.ApproverComment = r.Comment;
            p.ActionedAt = DateTime.UtcNow;
            audit.Notify(p.EmployeeId, $"Permission {(r.Approve ? "approved" : "rejected")}",
                $"Your permission on {p.Date:dd MMM} ({p.FromTime:HH:mm}-{p.ToTime:HH:mm}) was {(r.Approve ? "approved" : "rejected")}.", "/permissions");
            audit.Log(r.Approve ? "Approve" : "Reject", "Permission", id, r.Comment);
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        }).RequireAuthorization(Policies.Manager);
    }

    private static async Task<int> UsedMinutesAsync(HrmsDbContext db, int empId, int y, int m, int? excludeId, CancellationToken ct) =>
        await db.PermissionRequests.Where(p => p.EmployeeId == empId && p.Date.Year == y && p.Date.Month == m && p.Type != PermissionType.Official
                                               && (p.Status == RequestStatus.Pending || p.Status == RequestStatus.Approved) && p.Id != excludeId)
            .SumAsync(p => (int?)p.Minutes, ct) ?? 0;

    private static System.Linq.Expressions.Expression<Func<PermissionRequest, object>> Projection() => p => new
    {
        p.Id, p.EmployeeId, Employee = p.Employee!.FirstName + " " + p.Employee.LastName, p.Employee.EmployeeCode, Department = p.Employee.Department!.Name,
        p.Date, p.FromTime, p.ToTime, p.Minutes, Type = p.Type.ToString(), p.Reason, Status = p.Status.ToString(),
        Approver = p.Approver != null ? p.Approver.FirstName + " " + p.Approver.LastName : null, p.ApproverComment, p.ActionedAt, p.CreatedAt
    };
}
