using Hrms.Api.Common;
using Hrms.Api.Data;
using Microsoft.EntityFrameworkCore;

namespace Hrms.Api.Features;

public static class LeaveEndpoints
{
    public record BalanceDto(int LeaveTypeId, string Name, string Code, string Color, bool IsPaid, bool AllowHalfDay, decimal Allocated, decimal CarriedForward, decimal Used, decimal Pending, decimal Available, bool Unlimited);
    public record ApplyLeave(int LeaveTypeId, DateOnly FromDate, DateOnly ToDate, HalfDaySession HalfDay, string Reason);
    public record ReviewRequest(bool Approve, string? Comment);
    public record AdjustAllocation(int EmployeeId, int LeaveTypeId, int Year, decimal Allocated, decimal CarriedForward);
    public record UpsertLeaveType(string Name, string Code, decimal AnnualQuota, bool IsPaid, bool AllowHalfDay, string? Color, bool IsActive);

    public static void MapLeave(this IEndpointRouteBuilder app)
    {
        var g = app.MapGroup("/api/leave").WithTags("Leave").RequireAuthorization();

        g.MapGet("/types", async (HrmsDbContext db, CancellationToken ct) =>
            Results.Ok(await db.LeaveTypes.AsNoTracking().OrderBy(t => t.Name).ToListAsync(ct)));

        g.MapPost("/types", async (UpsertLeaveType r, HrmsDbContext db, Audit audit, CancellationToken ct) =>
        {
            var code = r.Code.Trim().ToUpperInvariant();
            if (string.IsNullOrWhiteSpace(r.Name) || code.Length == 0) return ApiErrors.Problem("Name and code are required.");
            if (await db.LeaveTypes.AnyAsync(t => t.Code == code, ct)) return ApiErrors.Validation("code", "Code already exists.");
            var t = new LeaveType { Name = r.Name.Trim(), Code = code, AnnualQuota = r.AnnualQuota, IsPaid = r.IsPaid, AllowHalfDay = r.AllowHalfDay, Color = r.Color ?? "#22c55e", IsActive = r.IsActive };
            db.LeaveTypes.Add(t);
            audit.Log("Create", "LeaveType", null, t.Name);
            await db.SaveChangesAsync(ct);
            return Results.Created($"/api/leave/types/{t.Id}", t);
        }).RequireAuthorization(Policies.Hr);

        g.MapPut("/types/{id:int}", async (int id, UpsertLeaveType r, HrmsDbContext db, Audit audit, CancellationToken ct) =>
        {
            var t = await db.LeaveTypes.FindAsync([id], ct);
            if (t is null) return ApiErrors.NotFound("Leave type");
            t.Name = r.Name.Trim(); t.AnnualQuota = r.AnnualQuota; t.IsPaid = r.IsPaid; t.AllowHalfDay = r.AllowHalfDay; t.Color = r.Color ?? t.Color; t.IsActive = r.IsActive;
            audit.Log("Update", "LeaveType", id);
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        }).RequireAuthorization(Policies.Hr);

        g.MapGet("/balances", async (int? employeeId, int? year, HrmsDbContext db, CurrentUser me, AccessPolicy access, Clock clock, CancellationToken ct) =>
        {
            var empId = employeeId ?? me.EmployeeId;
            if (!await access.CanViewEmployeeAsync(empId, ct)) return ApiErrors.Forbidden();
            return Results.Ok(await BalancesAsync(db, empId, year ?? clock.Today.Year, ct));
        });

        g.MapGet("/requests", async (int? employeeId, RequestStatus? status, int? year, HrmsDbContext db, CurrentUser me, AccessPolicy access, Clock clock, CancellationToken ct) =>
        {
            var empId = employeeId ?? me.EmployeeId;
            if (!await access.CanViewEmployeeAsync(empId, ct)) return ApiErrors.Forbidden();
            var y = year ?? clock.Today.Year;
            var q = db.LeaveRequests.AsNoTracking().Where(l => l.EmployeeId == empId && (l.FromDate.Year == y || l.ToDate.Year == y));
            if (status is not null) q = q.Where(l => l.Status == status);
            return Results.Ok(await q.OrderByDescending(l => l.FromDate).Select(Projection()).ToListAsync(ct));
        });

        g.MapPost("/requests", async (ApplyLeave r, HrmsDbContext db, CurrentUser me, WorkCalendar cal, Clock clock, Audit audit, CancellationToken ct) =>
        {
            if (r.ToDate < r.FromDate) return ApiErrors.Validation("toDate", "End date must be on or after the start date.");
            if (r.FromDate < clock.Today.AddDays(-30)) return ApiErrors.Validation("fromDate", "Leave older than 30 days must be raised with HR.");
            if (r.ToDate.DayNumber - r.FromDate.DayNumber > 90) return ApiErrors.Validation("toDate", "A single request cannot exceed 90 days.");
            if (string.IsNullOrWhiteSpace(r.Reason) || r.Reason.Trim().Length < 3) return ApiErrors.Validation("reason", "Please give a reason.");
            if (r.FromDate.Year != r.ToDate.Year) return ApiErrors.Validation("toDate", "Split leave that crosses the year end into two requests.");

            var type = await db.LeaveTypes.AsNoTracking().FirstOrDefaultAsync(t => t.Id == r.LeaveTypeId && t.IsActive, ct);
            if (type is null) return ApiErrors.Validation("leaveTypeId", "Select a valid leave type.");
            if (r.HalfDay != HalfDaySession.None && (!type.AllowHalfDay || r.FromDate != r.ToDate))
                return ApiErrors.Validation("halfDay", "Half-day leave must be a single day and allowed for this leave type.");

            var days = await cal.WorkingDaysAsync(r.FromDate, r.ToDate, r.HalfDay, ct);
            if (days <= 0) return ApiErrors.Validation("fromDate", "The selected dates are weekends or holidays only.");

            var overlap = await db.LeaveRequests.AnyAsync(l => l.EmployeeId == me.EmployeeId && (l.Status == RequestStatus.Pending || l.Status == RequestStatus.Approved)
                                                              && l.FromDate <= r.ToDate && l.ToDate >= r.FromDate
                                                              && !(l.HalfDay != HalfDaySession.None && r.HalfDay != HalfDaySession.None && l.HalfDay != r.HalfDay), ct);
            if (overlap) return ApiErrors.Validation("fromDate", "You already have leave on one or more of these dates.");

            var bal = (await BalancesAsync(db, me.EmployeeId, r.FromDate.Year, ct)).First(b => b.LeaveTypeId == type.Id);
            if (!bal.Unlimited && bal.Available < days)
                return ApiErrors.Validation("leaveTypeId", $"Insufficient {type.Name} balance: {bal.Available} day(s) available, {days} requested.");

            var managerId = await db.Employees.Where(e => e.Id == me.EmployeeId).Select(e => e.ManagerId).FirstOrDefaultAsync(ct);
            var req = new LeaveRequest
            {
                EmployeeId = me.EmployeeId, LeaveTypeId = type.Id, FromDate = r.FromDate, ToDate = r.ToDate, HalfDay = r.HalfDay,
                Days = days, Reason = r.Reason.Trim(), Status = RequestStatus.Pending, ApproverId = managerId
            };
            db.LeaveRequests.Add(req);
            if (managerId is { } m) audit.Notify(m, "Leave request", $"{type.Name} for {days} day(s) from {r.FromDate:dd MMM} needs your approval.", "/approvals?tab=leave");
            await db.SaveChangesAsync(ct);
            audit.Log("Apply", "Leave", req.Id, $"{type.Code} {r.FromDate}..{r.ToDate} ({days}d)");
            await db.SaveChangesAsync(ct);
            return Results.Created($"/api/leave/requests/{req.Id}", new { req.Id, req.Days });
        });

        g.MapPost("/requests/{id:int}/cancel", async (int id, HrmsDbContext db, CurrentUser me, Clock clock, Audit audit, CancellationToken ct) =>
        {
            var l = await db.LeaveRequests.FirstOrDefaultAsync(x => x.Id == id && x.EmployeeId == me.EmployeeId, ct);
            if (l is null) return ApiErrors.NotFound("Leave request");
            if (l.Status is RequestStatus.Rejected or RequestStatus.Cancelled) return ApiErrors.Problem("This request is already closed.", 409);
            if (l.Status == RequestStatus.Approved && l.FromDate <= clock.Today) return ApiErrors.Problem("Leave that has started can only be cancelled by HR.", 409);
            var wasApproved = l.Status == RequestStatus.Approved;
            l.Status = RequestStatus.Cancelled;
            l.ActionedAt = DateTime.UtcNow;
            if (wasApproved && l.ApproverId is { } a) audit.Notify(a, "Leave cancelled", $"An approved leave from {l.FromDate:dd MMM} was cancelled.", "/leave");
            audit.Log("Cancel", "Leave", id);
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        });

        g.MapGet("/approvals", async (RequestStatus? status, HrmsDbContext db, AccessPolicy access, CurrentUser me, CancellationToken ct) =>
        {
            var scope = await access.ApprovableEmployeeIdsAsync(ct);
            var q = db.LeaveRequests.AsNoTracking().Where(l => l.Status == (status ?? RequestStatus.Pending) && l.EmployeeId != me.EmployeeId);
            if (scope is not null) q = q.Where(l => scope.Contains(l.EmployeeId));
            return Results.Ok(await q.OrderBy(l => l.FromDate).Take(300).Select(Projection()).ToListAsync(ct));
        }).RequireAuthorization(Policies.Manager);

        g.MapPost("/requests/{id:int}/review", async (int id, ReviewRequest r, HrmsDbContext db, CurrentUser me, AccessPolicy access, Audit audit, CancellationToken ct) =>
        {
            var l = await db.LeaveRequests.Include(x => x.LeaveType).FirstOrDefaultAsync(x => x.Id == id, ct);
            if (l is null) return ApiErrors.NotFound("Leave request");
            if (!await access.CanApproveForAsync(l.EmployeeId, ct)) return ApiErrors.Forbidden("You cannot act on this request.");
            if (l.Status != RequestStatus.Pending) return ApiErrors.Problem("This request has already been actioned.", 409);
            if (!r.Approve && string.IsNullOrWhiteSpace(r.Comment)) return ApiErrors.Validation("comment", "Add a reason for rejecting.");
            if (r.Approve)
            {
                var bal = (await BalancesAsync(db, l.EmployeeId, l.FromDate.Year, ct)).First(b => b.LeaveTypeId == l.LeaveTypeId);
                // Pending already includes this request, so available must stay >= 0 after it moves to Used.
                if (!bal.Unlimited && bal.Available < 0) return ApiErrors.Problem("The employee no longer has enough balance for this leave.", 409);
            }
            l.Status = r.Approve ? RequestStatus.Approved : RequestStatus.Rejected;
            l.ApproverId = me.EmployeeId;
            l.ApproverComment = r.Comment;
            l.ActionedAt = DateTime.UtcNow;
            audit.Notify(l.EmployeeId, $"Leave {(r.Approve ? "approved" : "rejected")}",
                $"Your {l.LeaveType!.Name} from {l.FromDate:dd MMM} to {l.ToDate:dd MMM} was {(r.Approve ? "approved" : "rejected")}.", "/leave");
            audit.Log(r.Approve ? "Approve" : "Reject", "Leave", id, r.Comment);
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        }).RequireAuthorization(Policies.Manager);

        // Team / company leave calendar.
        g.MapGet("/calendar", async (int year, int month, int? departmentId, HrmsDbContext db, CurrentUser me, AccessPolicy access, CancellationToken ct) =>
        {
            var from = new DateOnly(year, month, 1);
            var to = from.AddMonths(1).AddDays(-1);
            var q = db.LeaveRequests.AsNoTracking().Where(l => (l.Status == RequestStatus.Approved || l.Status == RequestStatus.Pending) && l.FromDate <= to && l.ToDate >= from);
            if (me.IsHr)
            {
                if (departmentId is not null) q = q.Where(l => l.Employee!.DepartmentId == departmentId);
            }
            else
            {
                var myDept = await db.Employees.Where(e => e.Id == me.EmployeeId).Select(e => e.DepartmentId).FirstAsync(ct);
                var scope = await access.ApprovableEmployeeIdsAsync(ct) ?? [];
                q = q.Where(l => l.Employee!.DepartmentId == myDept || scope.Contains(l.EmployeeId));
            }
            var items = await q.Select(l => new
            {
                l.Id, l.EmployeeId, Employee = l.Employee!.FirstName + " " + l.Employee.LastName, Department = l.Employee.Department!.Name,
                l.FromDate, l.ToDate, l.Days, HalfDay = l.HalfDay.ToString(), Status = l.Status.ToString(),
                LeaveType = l.LeaveType!.Name, l.LeaveType.Color
            }).ToListAsync(ct);
            var holidays = await db.Holidays.AsNoTracking().Where(h => h.Date >= from && h.Date <= to).ToListAsync(ct);
            return Results.Ok(new { leaves = items, holidays });
        });

        g.MapPut("/allocations", async (AdjustAllocation r, HrmsDbContext db, Audit audit, CancellationToken ct) =>
        {
            if (r.Allocated < 0 || r.CarriedForward < 0) return ApiErrors.Problem("Values cannot be negative.");
            var a = await db.LeaveAllocations.FirstOrDefaultAsync(x => x.EmployeeId == r.EmployeeId && x.LeaveTypeId == r.LeaveTypeId && x.Year == r.Year, ct);
            if (a is null) db.LeaveAllocations.Add(a = new LeaveAllocation { EmployeeId = r.EmployeeId, LeaveTypeId = r.LeaveTypeId, Year = r.Year });
            audit.Log("Adjust", "LeaveAllocation", r.EmployeeId, $"type {r.LeaveTypeId} {r.Year}: {a.Allocated}+{a.CarriedForward} -> {r.Allocated}+{r.CarriedForward}");
            a.Allocated = r.Allocated;
            a.CarriedForward = r.CarriedForward;
            audit.Notify(r.EmployeeId, "Leave balance updated", "HR adjusted your leave balance.", "/leave");
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        }).RequireAuthorization(Policies.Hr);
    }

    private static System.Linq.Expressions.Expression<Func<LeaveRequest, object>> Projection() => l => new
    {
        l.Id, l.EmployeeId, Employee = l.Employee!.FirstName + " " + l.Employee.LastName, l.Employee.EmployeeCode, Department = l.Employee.Department!.Name,
        l.LeaveTypeId, LeaveType = l.LeaveType!.Name, l.LeaveType.Color, l.FromDate, l.ToDate, HalfDay = l.HalfDay.ToString(), l.Days, l.Reason,
        Status = l.Status.ToString(), Approver = l.Approver != null ? l.Approver.FirstName + " " + l.Approver.LastName : null,
        l.ApproverComment, l.ActionedAt, l.CreatedAt
    };

    public static async Task<List<BalanceDto>> BalancesAsync(HrmsDbContext db, int empId, int year, CancellationToken ct)
    {
        var types = await db.LeaveTypes.AsNoTracking().Where(t => t.IsActive).OrderBy(t => t.Name).ToListAsync(ct);
        var allocs = await db.LeaveAllocations.AsNoTracking().Where(a => a.EmployeeId == empId && a.Year == year).ToListAsync(ct);
        var usage = await db.LeaveRequests.AsNoTracking()
            .Where(l => l.EmployeeId == empId && l.FromDate.Year == year && (l.Status == RequestStatus.Approved || l.Status == RequestStatus.Pending))
            .GroupBy(l => new { l.LeaveTypeId, l.Status }).Select(g => new { g.Key.LeaveTypeId, g.Key.Status, Days = g.Sum(x => x.Days) }).ToListAsync(ct);

        return types.Select(t =>
        {
            var a = allocs.FirstOrDefault(x => x.LeaveTypeId == t.Id);
            var used = usage.Where(u => u.LeaveTypeId == t.Id && u.Status == RequestStatus.Approved).Sum(u => u.Days);
            var pending = usage.Where(u => u.LeaveTypeId == t.Id && u.Status == RequestStatus.Pending).Sum(u => u.Days);
            var allocated = a?.Allocated ?? t.AnnualQuota;
            var carried = a?.CarriedForward ?? 0;
            var unlimited = t.AnnualQuota == 0 && !t.IsPaid; // e.g. Loss of Pay
            return new BalanceDto(t.Id, t.Name, t.Code, t.Color, t.IsPaid, t.AllowHalfDay, allocated, carried, used, pending,
                unlimited ? 0 : allocated + carried - used - pending, unlimited);
        }).ToList();
    }
}
