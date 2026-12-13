using System.Text;
using Hrms.Api.Common;
using Hrms.Api.Data;
using Microsoft.EntityFrameworkCore;

namespace Hrms.Api.Features;

/// <summary>
/// Shifts &amp; roster, attendance requests (OD / late coming / late sitting / missed punch), HR attendance tools and attendance reports.
/// </summary>
public static class AttendanceOpsEndpoints
{
    public static readonly string[] LateSittingReasons =
        ["Live Support", "Release", "Release & monitoring", "Unexpected live issue", "Immediate delivery", "Scope change", "Environment issue"];

    public const int LateSittingMinMinutes = 90;
    public const int NextDayGraceMinutes = 90;
    public const int FullDayMinutes = 480;

    // ---------- DTOs ----------
    public record UpsertShift(string Name, string Code, TimeOnly StartTime, TimeOnly EndTime, int GraceMinutes, int BreakMinutes, string? Color, bool IsDefault, bool IsActive);
    public record AssignShift(int[] EmployeeIds, int ShiftId, DateOnly FromDate, DateOnly ToDate);
    public record WeekOffChange(int[]? EmployeeIds, bool AllEmployees, int? DepartmentId, DateOnly[] Dates, string Mode, string? Reason);
    public record CreateRequest(AttendanceRequestType Type, DateOnly Date, TimeOnly? FromTime, TimeOnly? ToTime, string? Place, string? Purpose,
        TimeOnly? ExpectedArrival, TimeOnly? InformedAt, TimeOnly? WorkedTill, TimeOnly? NextDayReporting, string? Task, string? ReasonCategory,
        PunchKind? MissingPunch, TimeOnly? ActualTime, string? Reason);
    public record ResolveNoOut(long[] RecordIds, TimeOnly? OutTime, bool MarkHalfDay, string? Reason);
    public record MissingLeaveApply(int EmployeeId, DateOnly[] Dates, int LeaveTypeId, HalfDaySession HalfDay, string? Reason);
    public record ManualEntry(int EmployeeId, string Kind, int? LeaveTypeId, DateOnly? FromDate, DateOnly? ToDate, HalfDaySession HalfDay,
        DateOnly? Date, TimeOnly? FromTime, TimeOnly? ToTime, PermissionType? PermissionType, string? Reason);
    public record WaiverCreate(int EmployeeId, DateOnly[] Dates, string? Reason);
    public record PunchEdit(int EmployeeId, DateOnly Date, TimeOnly? ClockIn, TimeOnly? ClockOut, WorkMode? WorkMode, string? Reason);

    public record Col(string Key, string Label, string Kind = "text");
    public record ReportTable(string Title, DateOnly From, DateOnly To, List<Col> Columns, List<Dictionary<string, object?>> Rows,
        Dictionary<string, object?>? Totals, object? Summary = null);

    public static void MapAttendanceOps(this IEndpointRouteBuilder app)
    {
        MapShifts(app);
        MapRequests(app);
        MapTools(app);
        MapReports(app);
    }

    // =====================================================================================
    // Shifts & roster
    // =====================================================================================
    private static object ShiftDto(Shift s) => new
    {
        s.Id, s.Name, s.Code, StartTime = s.StartTime.ToString("HH:mm"), EndTime = s.EndTime.ToString("HH:mm"), s.GraceMinutes, s.BreakMinutes,
        s.Color, s.IsDefault, s.IsActive, s.CrossesMidnight, NetMinutes = Math.Max(0, s.SpanMinutes - s.BreakMinutes)
    };

    private static void MapShifts(IEndpointRouteBuilder app)
    {
        var g = app.MapGroup("/api/shifts").WithTags("Shifts").RequireAuthorization();

        g.MapGet("/", async (HrmsDbContext db, CancellationToken ct) =>
        {
            var list = await db.Set<Shift>().AsNoTracking().OrderByDescending(s => s.IsDefault).ThenBy(s => s.StartTime).ToListAsync(ct);
            var today = DateOnly.FromDateTime(DateTime.UtcNow);
            var counts = await db.Set<ShiftAssignment>().AsNoTracking().Where(a => a.ToDate >= today)
                .GroupBy(a => a.ShiftId).Select(x => new { ShiftId = x.Key, Employees = x.Select(a => a.EmployeeId).Distinct().Count() }).ToListAsync(ct);
            return Results.Ok(list.Select(s => new
            {
                s.Id, s.Name, s.Code, StartTime = s.StartTime.ToString("HH:mm"), EndTime = s.EndTime.ToString("HH:mm"), s.GraceMinutes, s.BreakMinutes,
                s.Color, s.IsDefault, s.IsActive, s.CrossesMidnight, NetMinutes = Math.Max(0, s.SpanMinutes - s.BreakMinutes),
                AssignedEmployees = counts.FirstOrDefault(c => c.ShiftId == s.Id)?.Employees ?? 0
            }));
        });

        g.MapPost("/", async (UpsertShift r, HrmsDbContext db, Audit audit, CancellationToken ct) =>
        {
            if (ValidateShift(r) is { } err) return err;
            var code = r.Code.Trim().ToUpperInvariant();
            if (await db.Set<Shift>().AnyAsync(s => s.Code == code, ct)) return ApiErrors.Validation("code", "A shift with this code already exists.");
            var s = new Shift { Name = r.Name.Trim(), Code = code };
            Apply(s, r);
            if (s.IsDefault) await db.Set<Shift>().Where(x => x.IsDefault).ExecuteUpdateAsync(x => x.SetProperty(p => p.IsDefault, false), ct);
            else if (!await db.Set<Shift>().AnyAsync(ct)) s.IsDefault = true;
            db.Add(s);
            audit.Log("Create", "Shift", null, $"{s.Code} {s.StartTime:HH:mm}-{s.EndTime:HH:mm}");
            await db.SaveChangesAsync(ct);
            return Results.Created($"/api/shifts/{s.Id}", ShiftDto(s));
        }).RequireAuthorization(Policies.Hr);

        g.MapPut("/{id:int}", async (int id, UpsertShift r, HrmsDbContext db, Audit audit, CancellationToken ct) =>
        {
            var s = await db.Set<Shift>().FirstOrDefaultAsync(x => x.Id == id, ct);
            if (s is null) return ApiErrors.NotFound("Shift");
            if (ValidateShift(r) is { } err) return err;
            var code = r.Code.Trim().ToUpperInvariant();
            if (await db.Set<Shift>().AnyAsync(x => x.Code == code && x.Id != id, ct)) return ApiErrors.Validation("code", "A shift with this code already exists.");
            if (s.IsDefault && !r.IsDefault) return ApiErrors.Validation("isDefault", "Make another shift the default instead.");
            if (s.IsDefault && !r.IsActive) return ApiErrors.Validation("isActive", "The default shift cannot be deactivated.");
            s.Name = r.Name.Trim(); s.Code = code;
            Apply(s, r);
            if (r.IsDefault) await db.Set<Shift>().Where(x => x.IsDefault && x.Id != id).ExecuteUpdateAsync(x => x.SetProperty(p => p.IsDefault, false), ct);
            audit.Log("Update", "Shift", id, $"{s.Code} {s.StartTime:HH:mm}-{s.EndTime:HH:mm}");
            await db.SaveChangesAsync(ct);
            return Results.Ok(ShiftDto(s));
        }).RequireAuthorization(Policies.Hr);

        g.MapDelete("/{id:int}", async (int id, HrmsDbContext db, Audit audit, CancellationToken ct) =>
        {
            var s = await db.Set<Shift>().FirstOrDefaultAsync(x => x.Id == id, ct);
            if (s is null) return ApiErrors.NotFound("Shift");
            if (s.IsDefault) return ApiErrors.Problem("The default shift cannot be deleted.", 409);
            if (await db.Set<ShiftAssignment>().AnyAsync(a => a.ShiftId == id, ct))
            {
                s.IsActive = false;
                audit.Log("Deactivate", "Shift", id, s.Code);
                await db.SaveChangesAsync(ct);
                return Results.Ok(new { deactivated = true });
            }
            db.Remove(s);
            audit.Log("Delete", "Shift", id, s.Code);
            await db.SaveChangesAsync(ct);
            return Results.Ok(new { deleted = true });
        }).RequireAuthorization(Policies.Hr);

        // Shift for an employee on a date (fallback: default shift) + week-off status.
        g.MapGet("/resolve", async (int? employeeId, DateOnly? date, HrmsDbContext db, CurrentUser me, AccessPolicy access, CompanyOptions co, Clock clock, CancellationToken ct) =>
        {
            var empId = employeeId ?? me.EmployeeId;
            if (!await access.CanViewEmployeeAsync(empId, ct)) return ApiErrors.Forbidden();
            var d = date ?? clock.Today;
            var book = await ShiftBook.LoadAsync(db, co, [empId], d, d, ct);
            var s = book.For(empId, d);
            return Results.Ok(new
            {
                employeeId = empId, date = d, shift = ShiftDto(s), assigned = book.AssignmentFor(empId, d) is not null,
                weekOff = book.IsWeekOff(empId, d), overridden = book.OverrideFor(empId, d) is not null,
                holiday = book.HolidayNames.GetValueOrDefault(d)
            });
        });

        // Month roster grid: employees × days.
        g.MapGet("/roster", async (int year, int month, int? departmentId, string? search, HrmsDbContext db, CurrentUser me, AccessPolicy access,
            CompanyOptions co, CancellationToken ct) =>
        {
            if (month is < 1 or > 12 || year is < 2000 or > 2100) return ApiErrors.Validation("month", "Invalid month.");
            var from = new DateOnly(year, month, 1);
            var to = from.AddMonths(1).AddDays(-1);
            var emps = await ScopedEmployeesAsync(db, me, access, departmentId, null, includeSelf: true, ct);
            emps = emps.Where(e => e.Joined <= to && (e.Exit is null || e.Exit >= from)).ToList();
            if (!string.IsNullOrWhiteSpace(search))
            {
                var t = search.Trim();
                emps = emps.Where(e => e.Name.Contains(t, StringComparison.OrdinalIgnoreCase) || e.Code.Contains(t, StringComparison.OrdinalIgnoreCase)).ToList();
            }
            var book = await ShiftBook.LoadAsync(db, co, emps.Select(e => e.Id).ToList(), from, to, ct);
            var days = new List<DateOnly>();
            for (var d = from; d <= to; d = d.AddDays(1)) days.Add(d);
            var rows = emps.OrderBy(e => e.Department).ThenBy(e => e.Name).Select(e => new
            {
                e.Id, e.Name, e.Code, e.Department, e.Designation,
                Cells = days.Select(d => new
                {
                    ShiftId = book.For(e.Id, d).Id,
                    WeekOff = book.IsWeekOff(e.Id, d),
                    Overridden = book.OverrideFor(e.Id, d) is not null,
                    Assigned = book.AssignmentFor(e.Id, d) is not null
                })
            }).ToList();
            var shifts = await db.Set<Shift>().AsNoTracking().OrderByDescending(s => s.IsDefault).ThenBy(s => s.StartTime).ToListAsync(ct);
            if (shifts.Count == 0) shifts.Add(book.Default);
            return Results.Ok(new
            {
                year, month, days, defaultShiftId = book.Default.Id,
                shifts = shifts.Select(ShiftDto),
                holidays = book.HolidayNames.Select(h => new { date = h.Key, name = h.Value }),
                canEdit = me.IsHr, rows
            });
        }).RequireAuthorization(Policies.Manager);

        g.MapGet("/assignments", async (int? employeeId, int? departmentId, HrmsDbContext db, Clock clock, CancellationToken ct) =>
        {
            var q = db.Set<ShiftAssignment>().AsNoTracking().Where(a => a.ToDate >= clock.Today.AddDays(-60));
            if (employeeId is not null) q = q.Where(a => a.EmployeeId == employeeId);
            if (departmentId is not null) q = q.Where(a => a.Employee!.DepartmentId == departmentId);
            return Results.Ok(await q.OrderByDescending(a => a.Id).Take(300).Select(a => new
            {
                a.Id, a.EmployeeId, Employee = a.Employee!.FirstName + " " + a.Employee.LastName, a.Employee.EmployeeCode, Department = a.Employee.Department!.Name,
                a.ShiftId, Shift = a.Shift!.Name, a.Shift.Color, a.FromDate, a.ToDate, a.CreatedAt,
                CreatedBy = a.CreatedBy != null ? a.CreatedBy.FirstName + " " + a.CreatedBy.LastName : null
            }).ToListAsync(ct));
        }).RequireAuthorization(Policies.Hr);

        g.MapPost("/assignments", async (AssignShift r, HrmsDbContext db, CurrentUser me, Audit audit, CancellationToken ct) =>
        {
            if (r.EmployeeIds is null || r.EmployeeIds.Length == 0) return ApiErrors.Validation("employeeIds", "Select at least one employee.");
            if (r.ToDate < r.FromDate) return ApiErrors.Validation("toDate", "End date must be on or after the start date.");
            if (r.ToDate.DayNumber - r.FromDate.DayNumber > 366) return ApiErrors.Validation("toDate", "An assignment cannot exceed one year.");
            var shift = await db.Set<Shift>().AsNoTracking().FirstOrDefaultAsync(s => s.Id == r.ShiftId && s.IsActive, ct);
            if (shift is null) return ApiErrors.Validation("shiftId", "Select an active shift.");
            var ids = r.EmployeeIds.Distinct().ToList();
            var valid = await db.Employees.Where(e => ids.Contains(e.Id) && e.Status != EmployeeStatus.Exited).Select(e => e.Id).ToListAsync(ct);
            if (valid.Count == 0) return ApiErrors.Validation("employeeIds", "No active employees selected.");
            foreach (var id in valid)
            {
                db.Add(new ShiftAssignment { EmployeeId = id, ShiftId = shift.Id, FromDate = r.FromDate, ToDate = r.ToDate, CreatedById = me.EmployeeId });
                audit.Notify(id, "Shift assigned", $"You are on {shift.Name} ({shift.StartTime:HH:mm}–{shift.EndTime:HH:mm}) from {r.FromDate:dd MMM} to {r.ToDate:dd MMM}.", "/attendance/requests");
            }
            audit.Log("Assign", "Shift", shift.Id, $"{shift.Code} {r.FromDate}..{r.ToDate} to {valid.Count} employee(s)");
            await db.SaveChangesAsync(ct);
            return Results.Ok(new { assigned = valid.Count });
        }).RequireAuthorization(Policies.Hr);

        g.MapDelete("/assignments/{id:int}", async (int id, HrmsDbContext db, Audit audit, CancellationToken ct) =>
        {
            var a = await db.Set<ShiftAssignment>().FirstOrDefaultAsync(x => x.Id == id, ct);
            if (a is null) return ApiErrors.NotFound("Assignment");
            db.Remove(a);
            audit.Log("Delete", "ShiftAssignment", id, $"emp {a.EmployeeId} shift {a.ShiftId} {a.FromDate}..{a.ToDate}");
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        }).RequireAuthorization(Policies.Hr);

        // Week-off overrides: mark dates as week-off / working, or clear the override.
        g.MapPost("/week-offs", async (WeekOffChange r, HrmsDbContext db, CurrentUser me, Audit audit, CancellationToken ct) =>
        {
            if (r.Dates is null || r.Dates.Length == 0) return ApiErrors.Validation("dates", "Pick at least one date.");
            if (r.Dates.Length > 62) return ApiErrors.Validation("dates", "Too many dates at once (max 62).");
            var mode = r.Mode?.Trim();
            if (mode is not ("WeekOff" or "Working" or "Clear")) return ApiErrors.Validation("mode", "Mode must be WeekOff, Working or Clear.");
            if (mode != "Clear" && (string.IsNullOrWhiteSpace(r.Reason) || r.Reason.Trim().Length < 3)) return ApiErrors.Validation("reason", "Add a short reason.");
            List<int> ids;
            if (r.AllEmployees)
            {
                var q = db.Employees.Where(e => e.Status != EmployeeStatus.Exited);
                if (r.DepartmentId is not null) q = q.Where(e => e.DepartmentId == r.DepartmentId);
                ids = await q.Select(e => e.Id).ToListAsync(ct);
            }
            else
            {
                if (r.EmployeeIds is null || r.EmployeeIds.Length == 0) return ApiErrors.Validation("employeeIds", "Select employees or choose everyone.");
                var wanted = r.EmployeeIds.Distinct().ToList();
                ids = await db.Employees.Where(e => wanted.Contains(e.Id)).Select(e => e.Id).ToListAsync(ct);
            }
            var dates = r.Dates.Distinct().ToList();
            var existing = await db.Set<WeekOffOverride>().Where(o => ids.Contains(o.EmployeeId) && dates.Contains(o.Date)).ToListAsync(ct);
            var map = existing.ToDictionary(o => (o.EmployeeId, o.Date));
            var changed = 0;
            foreach (var id in ids)
                foreach (var d in dates)
                {
                    map.TryGetValue((id, d), out var o);
                    if (mode == "Clear") { if (o is not null) { db.Remove(o); changed++; } continue; }
                    var m = mode == "WeekOff" ? WeekOffMode.WeekOff : WeekOffMode.Working;
                    if (o is null) db.Add(new WeekOffOverride { EmployeeId = id, Date = d, Mode = m, Reason = r.Reason?.Trim(), CreatedById = me.EmployeeId });
                    else { o.Mode = m; o.Reason = r.Reason?.Trim(); }
                    changed++;
                }
            audit.Log("WeekOff", "Roster", null, $"{mode} {dates.Count} date(s) for {ids.Count} employee(s)");
            await db.SaveChangesAsync(ct);
            return Results.Ok(new { changed, employees = ids.Count });
        }).RequireAuthorization(Policies.Hr);
    }

    private static IResult? ValidateShift(UpsertShift r)
    {
        if (string.IsNullOrWhiteSpace(r.Name) || r.Name.Trim().Length > 100) return ApiErrors.Validation("name", "Name is required (max 100 characters).");
        var code = r.Code?.Trim() ?? "";
        if (code.Length is < 2 or > 20) return ApiErrors.Validation("code", "Code must be 2–20 characters.");
        if (r.StartTime == r.EndTime) return ApiErrors.Validation("endTime", "Start and end cannot be the same.");
        if (r.GraceMinutes is < 0 or > 120) return ApiErrors.Validation("graceMinutes", "Grace must be 0–120 minutes.");
        if (r.BreakMinutes is < 0 or > 180) return ApiErrors.Validation("breakMinutes", "Break must be 0–180 minutes.");
        if (r.Color is { Length: > 0 } c && !System.Text.RegularExpressions.Regex.IsMatch(c, "^#[0-9a-fA-F]{6}$")) return ApiErrors.Validation("color", "Use a hex colour like #6366f1.");
        return null;
    }

    private static void Apply(Shift s, UpsertShift r)
    {
        s.StartTime = r.StartTime; s.EndTime = r.EndTime; s.GraceMinutes = r.GraceMinutes; s.BreakMinutes = r.BreakMinutes;
        s.Color = string.IsNullOrWhiteSpace(r.Color) ? s.Color : r.Color; s.IsDefault = r.IsDefault; s.IsActive = r.IsActive || r.IsDefault;
    }

    /// <summary>Employees the caller may report on: HR everyone; managers their reporting line (optionally + self).</summary>
    private static async Task<List<OpsEmp>> ScopedEmployeesAsync(HrmsDbContext db, CurrentUser me, AccessPolicy access, int? departmentId, int? employeeId,
        bool includeSelf, CancellationToken ct)
    {
        var q = db.Employees.AsNoTracking().AsQueryable();
        var scope = await access.ApprovableEmployeeIdsAsync(ct);
        if (scope is not null)
        {
            if (includeSelf) scope.Add(me.EmployeeId);
            q = q.Where(e => scope.Contains(e.Id));
        }
        if (departmentId is not null) q = q.Where(e => e.DepartmentId == departmentId);
        if (employeeId is not null) q = q.Where(e => e.Id == employeeId);
        return await OpsDataset.Project(q).ToListAsync(ct);
    }

    // =====================================================================================
    // Attendance requests
    // =====================================================================================
    private static System.Linq.Expressions.Expression<Func<AttendanceRequest, object>> RequestProjection() => r => new
    {
        r.Id, r.EmployeeId, Employee = r.Employee!.FirstName + " " + r.Employee.LastName, r.Employee.EmployeeCode, Department = r.Employee.Department!.Name,
        Type = r.Type.ToString(), r.Date, r.FromTime, r.ToTime, r.Place, r.Purpose, r.ExpectedArrival, r.InformedAt, r.WorkedTill, r.NextDayReporting,
        r.Task, r.ReasonCategory, r.MissingPunch, r.ActualTime, r.Reason,
        Status = r.Status.ToString(), Approver = r.Approver != null ? r.Approver.FirstName + " " + r.Approver.LastName : null,
        r.ApproverComment, r.ActionedAt, r.CreatedAt
    };

    private static string TypeLabel(AttendanceRequestType t) => t switch
    {
        AttendanceRequestType.OnDuty => "On duty", AttendanceRequestType.LateComing => "Late coming",
        AttendanceRequestType.LateSitting => "Late sitting", _ => "Missed punch"
    };

    private static void MapRequests(IEndpointRouteBuilder app)
    {
        var g = app.MapGroup("/api/attendance-requests").WithTags("Attendance requests").RequireAuthorization();

        g.MapGet("/meta", () => Results.Ok(new
        {
            lateSittingReasons = LateSittingReasons, lateSittingMinMinutes = LateSittingMinMinutes, nextDayGraceMinutes = NextDayGraceMinutes
        }));

        g.MapGet("/mine", async (int? year, int? month, AttendanceRequestType? type, HrmsDbContext db, CurrentUser me, Clock clock, CompanyOptions co, CancellationToken ct) =>
        {
            var y = year ?? clock.Today.Year;
            var m = month ?? clock.Today.Month;
            if (m is < 1 or > 12) return ApiErrors.Validation("month", "Invalid month.");
            var q = db.Set<AttendanceRequest>().AsNoTracking().Where(r => r.EmployeeId == me.EmployeeId && r.Date.Year == y && r.Date.Month == m);
            var all = await q.Select(r => new { r.Type, r.Status, r.Date, r.WorkedTill }).ToListAsync(ct);
            if (type is not null) q = q.Where(r => r.Type == type);
            var items = await q.OrderByDescending(r => r.Date).ThenByDescending(r => r.Id).Select(RequestProjection()).ToListAsync(ct);

            var from = new DateOnly(y, m, 1);
            var to = from.AddMonths(1).AddDays(-1);
            var emp = await OpsDataset.Project(db.Employees.AsNoTracking().Where(e => e.Id == me.EmployeeId)).ToListAsync(ct);
            var ds = await OpsDataset.LoadAsync(db, co, clock, emp, from, to, ct);
            var facts = ds.Facts(emp[0], clock).ToList();
            var late = LateRule.Compute(facts);
            int Count(AttendanceRequestType t) => all.Count(x => x.Type == t && x.Status is RequestStatus.Pending or RequestStatus.Approved);
            return Results.Ok(new
            {
                items,
                counters = new
                {
                    onDuty = Count(AttendanceRequestType.OnDuty), lateComing = Count(AttendanceRequestType.LateComing),
                    lateSitting = Count(AttendanceRequestType.LateSitting), missedPunch = Count(AttendanceRequestType.MissedPunch),
                    pending = all.Count(x => x.Status == RequestStatus.Pending), approved = all.Count(x => x.Status == RequestStatus.Approved),
                    rejected = all.Count(x => x.Status == RequestStatus.Rejected)
                },
                late = new { late.Late, late.Waived, late.LateLeave, late.Residual },
                lateDays = facts.Where(f => f.Late).Select(f => new { f.Date, In = f.InMin is { } i ? ShiftBook.Hm(i) : null, f.LateBy, f.Waived })
            });
        });

        g.MapPost("/", async (CreateRequest r, HrmsDbContext db, CurrentUser me, Clock clock, CompanyOptions co, Audit audit, CancellationToken ct) =>
        {
            var today = clock.Today;
            var reason = r.Reason?.Trim() ?? "";
            if (reason.Length < 5) return ApiErrors.Validation("reason", "Please describe the reason (at least 5 characters).");
            if (reason.Length > 1000) return ApiErrors.Validation("reason", "Reason is too long.");
            if (r.Date < today.AddDays(-30)) return ApiErrors.Validation("date", "Requests older than 30 days must be raised with HR.");
            var book = await ShiftBook.LoadAsync(db, co, [me.EmployeeId], r.Date, r.Date.AddDays(1), ct);
            var shift = book.For(me.EmployeeId, r.Date);

            var req = new AttendanceRequest { EmployeeId = me.EmployeeId, Type = r.Type, Date = r.Date, Reason = reason, Status = RequestStatus.Pending };
            switch (r.Type)
            {
                case AttendanceRequestType.OnDuty:
                    if (r.Date > today.AddDays(60)) return ApiErrors.Validation("date", "Too far in the future.");
                    if (r.FromTime is null || r.ToTime is null) return ApiErrors.Validation("fromTime", "From and to times are required.");
                    if (r.ToTime <= r.FromTime) return ApiErrors.Validation("toTime", "End time must be after start time.");
                    if (string.IsNullOrWhiteSpace(r.Place)) return ApiErrors.Validation("place", "Where were you on duty (place / client)?");
                    if (string.IsNullOrWhiteSpace(r.Purpose)) return ApiErrors.Validation("purpose", "Add the purpose of the visit.");
                    req.FromTime = r.FromTime; req.ToTime = r.ToTime; req.Place = r.Place.Trim(); req.Purpose = r.Purpose.Trim();
                    break;
                case AttendanceRequestType.LateComing:
                    if (r.Date > today.AddDays(14)) return ApiErrors.Validation("date", "Late coming can be informed at most 14 days ahead.");
                    if (r.ExpectedArrival is null) return ApiErrors.Validation("expectedArrival", "Expected arrival time is required.");
                    if (r.ExpectedArrival <= shift.StartTime.AddMinutes(shift.GraceMinutes) && !shift.CrossesMidnight)
                        return ApiErrors.Validation("expectedArrival", $"Arrival within the grace period ({shift.StartTime.AddMinutes(shift.GraceMinutes):HH:mm}) isn't late.");
                    if (r.InformedAt is null) return ApiErrors.Validation("informedAt", "When did you inform your manager?");
                    req.ExpectedArrival = r.ExpectedArrival; req.InformedAt = r.InformedAt;
                    break;
                case AttendanceRequestType.LateSitting:
                {
                    if (r.Date > today) return ApiErrors.Validation("date", "Late sitting can only be claimed for today or earlier.");
                    if (r.WorkedTill is null) return ApiErrors.Validation("workedTill", "Worked-till time is required.");
                    if (r.NextDayReporting is null) return ApiErrors.Validation("nextDayReporting", "Next-day reporting time is required.");
                    if (string.IsNullOrWhiteSpace(r.Task)) return ApiErrors.Validation("task", "Describe the task you worked on.");
                    if (r.ReasonCategory is null || !LateSittingReasons.Contains(r.ReasonCategory)) return ApiErrors.Validation("reasonCategory", "Pick a reason from the list.");
                    var endMin = ShiftBook.EndMin(shift);
                    var tillMin = (int)r.WorkedTill.Value.ToTimeSpan().TotalMinutes;
                    if (tillMin <= ShiftBook.StartMin(shift) || (shift.CrossesMidnight && tillMin < 1440)) tillMin += 1440; // after midnight
                    if (tillMin - endMin < LateSittingMinMinutes)
                        return ApiErrors.Validation("workedTill", $"Late sitting must be at least {LateSittingMinMinutes} min past shift end ({ShiftBook.Hm(endMin + LateSittingMinMinutes)}).");
                    var next = book.For(me.EmployeeId, r.Date.AddDays(1));
                    var limit = next.StartTime.AddMinutes(NextDayGraceMinutes);
                    if (r.NextDayReporting > limit || r.NextDayReporting < next.StartTime.AddHours(-4))
                        return ApiErrors.Validation("nextDayReporting", $"Next-day reporting must be by {limit:HH:mm} (shift start + {NextDayGraceMinutes} min).");
                    req.WorkedTill = r.WorkedTill; req.NextDayReporting = r.NextDayReporting; req.Task = r.Task.Trim(); req.ReasonCategory = r.ReasonCategory;
                    break;
                }
                case AttendanceRequestType.MissedPunch:
                    if (r.Date > today) return ApiErrors.Validation("date", "Missed punch can only be raised for today or earlier.");
                    if (r.MissingPunch is null) return ApiErrors.Validation("missingPunch", "Which punch is missing — in or out?");
                    if (r.ActualTime is null) return ApiErrors.Validation("actualTime", "Enter the actual time.");
                    var rec = await db.Attendance.AsNoTracking().FirstOrDefaultAsync(a => a.EmployeeId == me.EmployeeId && a.Date == r.Date, ct);
                    if (r.MissingPunch == PunchKind.In && rec?.ClockIn is not null) return ApiErrors.Validation("missingPunch", "You already have an in-punch that day; ask HR for a punch correction.");
                    if (r.MissingPunch == PunchKind.Out && rec?.ClockOut is not null) return ApiErrors.Validation("missingPunch", "You already have an out-punch that day; ask HR for a punch correction.");
                    if (r.MissingPunch == PunchKind.Out && r.Date == today && clock.ToUtc(today, r.ActualTime.Value) > clock.UtcNow)
                        return ApiErrors.Validation("actualTime", "That time hasn't happened yet.");
                    if (r.MissingPunch == PunchKind.In && rec?.ClockOut is { } outUtc && clock.ToUtc(r.Date, r.ActualTime.Value) >= outUtc)
                        return ApiErrors.Validation("actualTime", "In-time must be before your out-punch.");
                    req.MissingPunch = r.MissingPunch; req.ActualTime = r.ActualTime;
                    break;
                default:
                    return ApiErrors.Validation("type", "Unknown request type.");
            }
            var dup = await db.Set<AttendanceRequest>().AnyAsync(x => x.EmployeeId == me.EmployeeId && x.Type == r.Type && x.Date == r.Date
                && (r.Type != AttendanceRequestType.MissedPunch || x.MissingPunch == r.MissingPunch)
                && (x.Status == RequestStatus.Pending || x.Status == RequestStatus.Approved), ct);
            if (dup) return ApiErrors.Validation("date", $"You already have a {TypeLabel(r.Type).ToLower()} request for that date.");
            if (r.Type is AttendanceRequestType.OnDuty or AttendanceRequestType.LateComing && await db.LeaveRequests.AnyAsync(l => l.EmployeeId == me.EmployeeId
                    && l.Status == RequestStatus.Approved && l.HalfDay == HalfDaySession.None && l.FromDate <= r.Date && l.ToDate >= r.Date, ct))
                return ApiErrors.Validation("date", "You are on approved leave that day.");

            var managerId = await db.Employees.Where(e => e.Id == me.EmployeeId).Select(e => e.ManagerId).FirstOrDefaultAsync(ct);
            req.ApproverId = managerId;
            db.Add(req);
            if (managerId is { } mgr) audit.Notify(mgr, $"{TypeLabel(r.Type)} request", $"{TypeLabel(r.Type)} for {r.Date:dd MMM} needs your approval.", "/approvals?tab=attendance");
            await db.SaveChangesAsync(ct);
            audit.Log("Apply", "AttendanceRequest", req.Id, $"{r.Type} {r.Date:yyyy-MM-dd}");
            await db.SaveChangesAsync(ct);
            return Results.Created($"/api/attendance-requests/{req.Id}", new { req.Id });
        });

        g.MapPost("/{id:int}/cancel", async (int id, HrmsDbContext db, CurrentUser me, Audit audit, CancellationToken ct) =>
        {
            var r = await db.Set<AttendanceRequest>().FirstOrDefaultAsync(x => x.Id == id && x.EmployeeId == me.EmployeeId, ct);
            if (r is null) return ApiErrors.NotFound("Request");
            if (r.Status != RequestStatus.Pending) return ApiErrors.Problem("Only pending requests can be cancelled.", 409);
            r.Status = RequestStatus.Cancelled;
            r.ActionedAt = DateTime.UtcNow;
            audit.Log("Cancel", "AttendanceRequest", id);
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        });

        g.MapGet("/approvals", async (RequestStatus? status, AttendanceRequestType? type, HrmsDbContext db, AccessPolicy access, CurrentUser me, CancellationToken ct) =>
        {
            var scope = await access.ApprovableEmployeeIdsAsync(ct);
            var q = db.Set<AttendanceRequest>().AsNoTracking().Where(r => r.Status == (status ?? RequestStatus.Pending) && r.EmployeeId != me.EmployeeId);
            if (scope is not null) q = q.Where(r => scope.Contains(r.EmployeeId));
            if (type is not null) q = q.Where(r => r.Type == type);
            q = (status ?? RequestStatus.Pending) == RequestStatus.Pending ? q.OrderBy(r => r.Date) : q.OrderByDescending(r => r.ActionedAt);
            return Results.Ok(await q.Take(300).Select(RequestProjection()).ToListAsync(ct));
        }).RequireAuthorization(Policies.Manager);

        g.MapPost("/{id:int}/review", async (int id, LeaveEndpoints.ReviewRequest r, HrmsDbContext db, CurrentUser me, AccessPolicy access, Clock clock,
            CompanyOptions co, Audit audit, CancellationToken ct) =>
        {
            var req = await db.Set<AttendanceRequest>().FirstOrDefaultAsync(x => x.Id == id, ct);
            if (req is null) return ApiErrors.NotFound("Request");
            if (!await access.CanApproveForAsync(req.EmployeeId, ct)) return ApiErrors.Forbidden("You cannot act on this request.");
            if (req.Status != RequestStatus.Pending) return ApiErrors.Problem("This request has already been actioned.", 409);
            if (!r.Approve && string.IsNullOrWhiteSpace(r.Comment)) return ApiErrors.Validation("comment", "Add a reason for rejecting.");
            req.Status = r.Approve ? RequestStatus.Approved : RequestStatus.Rejected;
            req.ApproverId = me.EmployeeId;
            req.ApproverComment = r.Comment?.Trim();
            req.ActionedAt = DateTime.UtcNow;
            if (r.Approve) await ApplyApprovalAsync(db, clock, co, req, me.EmployeeId, ct);
            audit.Notify(req.EmployeeId, $"{TypeLabel(req.Type)} {(r.Approve ? "approved" : "rejected")}",
                $"Your {TypeLabel(req.Type).ToLower()} request for {req.Date:dd MMM} was {(r.Approve ? "approved" : "rejected")}.", "/attendance/requests");
            audit.Log(r.Approve ? "Approve" : "Reject", "AttendanceRequest", id, r.Comment);
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        }).RequireAuthorization(Policies.Manager);
    }

    /// <summary>Side effects of approving an attendance request.</summary>
    private static async Task ApplyApprovalAsync(HrmsDbContext db, Clock clock, CompanyOptions co, AttendanceRequest req, int approverId, CancellationToken ct)
    {
        var book = await ShiftBook.LoadAsync(db, co, [req.EmployeeId], req.Date, req.Date, ct);
        var shift = book.For(req.EmployeeId, req.Date);
        switch (req.Type)
        {
            case AttendanceRequestType.OnDuty:
            {
                // Future OD days are counted by reports from the approved request; only past/today days get an attendance record.
                if (req.Date > clock.Today) break;
                var rec = await db.Attendance.FirstOrDefaultAsync(a => a.EmployeeId == req.EmployeeId && a.Date == req.Date, ct);
                var note = $"On duty: {req.Place}";
                if (rec is null)
                {
                    rec = new AttendanceRecord
                    {
                        EmployeeId = req.EmployeeId, Date = req.Date, ClockIn = clock.ToUtc(req.Date, req.FromTime!.Value),
                        ClockOut = req.Date < clock.Today || clock.ToUtc(req.Date, req.ToTime!.Value) <= clock.UtcNow ? clock.ToUtc(req.Date, req.ToTime!.Value) : null,
                        WorkMode = WorkMode.Office, Status = AttendanceStatus.Present, Notes = note
                    };
                    db.Attendance.Add(rec);
                }
                else
                {
                    if (rec.Status == AttendanceStatus.Absent) rec.Status = AttendanceStatus.Present;
                    rec.Notes = string.IsNullOrWhiteSpace(rec.Notes) ? note : $"{rec.Notes} · {note}";
                }
                if (rec.Notes is { Length: > 400 }) rec.Notes = rec.Notes[..400];
                break;
            }
            case AttendanceRequestType.MissedPunch:
            {
                var rec = await db.Attendance.FirstOrDefaultAsync(a => a.EmployeeId == req.EmployeeId && a.Date == req.Date, ct);
                if (rec is null)
                {
                    var mode = await db.Employees.Where(e => e.Id == req.EmployeeId).Select(e => e.WorkMode).FirstAsync(ct);
                    rec = new AttendanceRecord { EmployeeId = req.EmployeeId, Date = req.Date, WorkMode = mode == WorkMode.Remote ? WorkMode.Remote : WorkMode.Office, Status = AttendanceStatus.Present };
                    db.Attendance.Add(rec);
                }
                if (req.MissingPunch == PunchKind.In) rec.ClockIn = clock.ToUtc(req.Date, req.ActualTime!.Value);
                else rec.ClockOut = ShiftBook.PunchUtc(clock, req.Date, req.ActualTime!.Value, rec.ClockIn);
                ShiftBook.Recompute(rec, shift, co, clock);
                rec.Notes = $"Missed {req.MissingPunch?.ToString().ToLower()}-punch regularised";
                break;
            }
            case AttendanceRequestType.LateComing:
            {
                var w = await db.Set<LateWaiver>().FirstOrDefaultAsync(x => x.EmployeeId == req.EmployeeId && x.Date == req.Date, ct);
                var reason = $"Late coming approved: {req.Reason}";
                if (reason.Length > 1000) reason = reason[..1000];
                if (w is null) db.Add(new LateWaiver { EmployeeId = req.EmployeeId, Date = req.Date, Reason = reason, Source = "Late coming request", AttendanceRequestId = req.Id, CreatedById = approverId });
                else { w.Reason = reason; w.Source = "Late coming request"; w.AttendanceRequestId = req.Id; }
                break;
            }
            case AttendanceRequestType.LateSitting:
                break; // recorded; reported as overtime
        }
    }

    // =====================================================================================
    // HR attendance tools
    // =====================================================================================
    private static void MapTools(IEndpointRouteBuilder app)
    {
        var g = app.MapGroup("/api/attendance-tools").WithTags("Attendance tools").RequireAuthorization(Policies.Hr);

        // ---- No out-punch ----
        g.MapGet("/no-out-punch", async (DateOnly? from, DateOnly? to, int? departmentId, HrmsDbContext db, Clock clock, CompanyOptions co, CancellationToken ct) =>
        {
            var t = to ?? clock.Today.AddDays(-1);
            if (t >= clock.Today) t = clock.Today.AddDays(-1);
            var f = from ?? t.AddDays(-45);
            var q = db.Attendance.AsNoTracking().Where(a => a.Date >= f && a.Date <= t && a.ClockIn != null && a.ClockOut == null);
            if (departmentId is not null) q = q.Where(a => a.Employee!.DepartmentId == departmentId);
            var rows = await q.OrderByDescending(a => a.Date).Take(500).Select(a => new
            {
                a.Id, a.EmployeeId, Employee = a.Employee!.FirstName + " " + a.Employee.LastName, a.Employee.EmployeeCode, Department = a.Employee.Department!.Name,
                a.Date, a.ClockIn, Status = a.Status.ToString(), WorkMode = a.WorkMode.ToString(), a.Notes
            }).ToListAsync(ct);
            var book = await ShiftBook.LoadAsync(db, co, rows.Select(r => r.EmployeeId).Distinct().ToList(), f, t, ct);
            return Results.Ok(rows.Select(r =>
            {
                var s = book.For(r.EmployeeId, r.Date);
                return new { r.Id, r.EmployeeId, r.Employee, r.EmployeeCode, r.Department, r.Date, r.ClockIn, r.Status, r.WorkMode, r.Notes, Shift = s.Name, ShiftEnd = s.EndTime.ToString("HH:mm"), s.Color };
            }));
        });

        g.MapPost("/no-out-punch/resolve", async (ResolveNoOut r, HrmsDbContext db, Clock clock, CompanyOptions co, Audit audit, CancellationToken ct) =>
        {
            if (r.RecordIds is null || r.RecordIds.Length == 0) return ApiErrors.Validation("recordIds", "Select at least one record.");
            if (r.OutTime is null && !r.MarkHalfDay) return ApiErrors.Validation("outTime", "Enter an out time or mark as half day.");
            if (string.IsNullOrWhiteSpace(r.Reason) || r.Reason.Trim().Length < 3) return ApiErrors.Validation("reason", "Add a reason.");
            var ids = r.RecordIds.Distinct().ToList();
            var recs = await db.Attendance.Where(a => ids.Contains(a.Id) && a.ClockIn != null && a.ClockOut == null && a.Date < clock.Today).ToListAsync(ct);
            if (recs.Count == 0) return ApiErrors.Problem("Nothing to update — the records may already be fixed.", 409);
            var minDate = recs.Min(x => x.Date); var maxDate = recs.Max(x => x.Date);
            var book = await ShiftBook.LoadAsync(db, co, recs.Select(x => x.EmployeeId).Distinct().ToList(), minDate, maxDate, ct);
            foreach (var rec in recs)
            {
                if (r.MarkHalfDay)
                {
                    rec.ClockOut = r.OutTime is { } ot ? ShiftBook.PunchUtc(clock, rec.Date, ot, rec.ClockIn) : rec.ClockIn!.Value.AddMinutes(co.HalfDayMinutes);
                    rec.Status = AttendanceStatus.HalfDay;
                }
                else
                {
                    rec.ClockOut = ShiftBook.PunchUtc(clock, rec.Date, r.OutTime!.Value, rec.ClockIn);
                    ShiftBook.Recompute(rec, book.For(rec.EmployeeId, rec.Date), co, clock);
                }
                rec.Notes = Trim400($"No out-punch: {r.Reason!.Trim()}");
                audit.Log("NoOutPunch", "Attendance", rec.EmployeeId, $"{rec.Date:yyyy-MM-dd} out={r.OutTime?.ToString("HH:mm") ?? "-"} halfDay={r.MarkHalfDay}");
                audit.Notify(rec.EmployeeId, "Attendance updated", $"HR updated your missing out-punch for {rec.Date:dd MMM}.", "/attendance");
            }
            await db.SaveChangesAsync(ct);
            return Results.Ok(new { updated = recs.Count });
        });

        // ---- Missing leave: absent working days with no attendance, leave or OD ----
        g.MapGet("/missing-leave", async (DateOnly? from, DateOnly? to, int? departmentId, int? employeeId, HrmsDbContext db, Clock clock, CompanyOptions co, CancellationToken ct) =>
        {
            var t = to ?? clock.Today.AddDays(-1);
            if (t >= clock.Today) t = clock.Today.AddDays(-1);
            var f = from ?? new DateOnly(t.Year, t.Month, 1).AddMonths(-1);
            if (t.DayNumber - f.DayNumber > 92) return ApiErrors.Validation("from", "Pick a range of at most 3 months.");
            var q = db.Employees.AsNoTracking().Where(e => e.Status != EmployeeStatus.Exited);
            if (departmentId is not null) q = q.Where(e => e.DepartmentId == departmentId);
            if (employeeId is not null) q = q.Where(e => e.Id == employeeId);
            var emps = await OpsDataset.Project(q).ToListAsync(ct);
            var ds = await OpsDataset.LoadAsync(db, co, clock, emps, f, t, ct);
            var rows = new List<object>();
            foreach (var e in emps.OrderBy(e => e.Name))
                foreach (var fact in ds.Facts(e, clock))
                    if (fact.Absent)
                        rows.Add(new { employeeId = e.Id, employee = e.Name, employeeCode = e.Code, department = e.Department, date = fact.Date, shift = fact.Shift.Name, color = fact.Shift.Color });
            return Results.Ok(new { from = f, to = t, rows });
        });

        g.MapPost("/missing-leave", async (MissingLeaveApply r, HrmsDbContext db, CurrentUser me, Clock clock, CompanyOptions co, Audit audit, CancellationToken ct) =>
        {
            if (r.Dates is null || r.Dates.Length == 0) return ApiErrors.Validation("dates", "Select at least one date.");
            var reason = r.Reason?.Trim() ?? "";
            if (reason.Length < 3) return ApiErrors.Validation("reason", "Add a reason.");
            var type = await db.LeaveTypes.AsNoTracking().FirstOrDefaultAsync(t => t.Id == r.LeaveTypeId && t.IsActive, ct);
            if (type is null) return ApiErrors.Validation("leaveTypeId", "Select a valid leave type.");
            if (r.HalfDay != HalfDaySession.None && !type.AllowHalfDay) return ApiErrors.Validation("halfDay", $"{type.Name} cannot be taken as half day.");
            var dates = r.Dates.Distinct().OrderBy(d => d).ToList();
            if (dates.Any(d => d >= clock.Today)) return ApiErrors.Validation("dates", "Missing leave can only be applied to past dates.");
            if (dates.Select(d => d.Year).Distinct().Count() > 1) return ApiErrors.Validation("dates", "Apply dates from one year at a time.");
            var emp = await OpsDataset.Project(db.Employees.AsNoTracking().Where(e => e.Id == r.EmployeeId)).ToListAsync(ct);
            if (emp.Count == 0) return ApiErrors.NotFound("Employee");
            var ds = await OpsDataset.LoadAsync(db, co, clock, emp, dates[0], dates[^1], ct);
            var usable = dates.Where(d => ds.Fact(emp[0], d, clock).Absent).ToList();
            if (usable.Count == 0) return ApiErrors.Problem("None of the selected dates are unaccounted absences any more.", 409);
            var per = r.HalfDay == HalfDaySession.None ? 1m : 0.5m;
            var bal = (await LeaveEndpoints.BalancesAsync(db, r.EmployeeId, usable[0].Year, ct)).FirstOrDefault(b => b.LeaveTypeId == type.Id);
            if (bal is not null && !bal.Unlimited && bal.Available < per * usable.Count)
                return ApiErrors.Validation("leaveTypeId", $"Insufficient {type.Name} balance ({bal.Available} available, {per * usable.Count} needed). Use Loss of Pay instead.");
            foreach (var d in usable)
                db.LeaveRequests.Add(new LeaveRequest
                {
                    EmployeeId = r.EmployeeId, LeaveTypeId = type.Id, FromDate = d, ToDate = d, HalfDay = r.HalfDay, Days = per, Reason = reason,
                    Status = RequestStatus.Approved, ApproverId = me.EmployeeId, ApproverComment = "Recorded by HR (missing leave update)", ActionedAt = DateTime.UtcNow
                });
            audit.Log("MissingLeave", "Leave", r.EmployeeId, $"{type.Code} x{usable.Count}: {string.Join(", ", usable.Select(d => d.ToString("yyyy-MM-dd")))}");
            audit.Notify(r.EmployeeId, "Leave recorded by HR", $"HR recorded {type.Name} for {usable.Count} day(s) you were absent without leave.", "/leave");
            await db.SaveChangesAsync(ct);
            return Results.Ok(new { applied = usable.Count, skipped = dates.Count - usable.Count });
        });

        // ---- Manual leave / permission entry ----
        g.MapPost("/manual-entry", async (ManualEntry r, HrmsDbContext db, CurrentUser me, Clock clock, CompanyOptions co, Audit audit, CancellationToken ct) =>
        {
            var reason = r.Reason?.Trim() ?? "";
            if (reason.Length <= 10) return ApiErrors.Validation("reason", "Reason must be more than 10 characters.");
            var empOk = await db.Employees.AnyAsync(e => e.Id == r.EmployeeId && e.Status != EmployeeStatus.Exited, ct);
            if (!empOk) return ApiErrors.Validation("employeeId", "Select an active employee.");
            if (r.EmployeeId == me.EmployeeId) return ApiErrors.Validation("employeeId", "You cannot record your own leave here.");

            if (string.Equals(r.Kind, "Permission", StringComparison.OrdinalIgnoreCase))
            {
                if (r.Date is null || r.FromTime is null || r.ToTime is null) return ApiErrors.Validation("date", "Date, from and to times are required.");
                if (r.ToTime <= r.FromTime) return ApiErrors.Validation("toTime", "End time must be after start time.");
                var minutes = (int)(r.ToTime.Value - r.FromTime.Value).TotalMinutes;
                if (minutes < 15) return ApiErrors.Validation("toTime", "Minimum permission is 15 minutes.");
                if (minutes > 120) return ApiErrors.Validation("toTime", "Permission cannot exceed 2 hours.");
                var overlap = await db.PermissionRequests.AnyAsync(p => p.EmployeeId == r.EmployeeId && p.Date == r.Date
                    && (p.Status == RequestStatus.Pending || p.Status == RequestStatus.Approved) && p.FromTime < r.ToTime && p.ToTime > r.FromTime, ct);
                if (overlap) return ApiErrors.Validation("fromTime", "Overlaps with another permission that day.");
                var p = new PermissionRequest
                {
                    EmployeeId = r.EmployeeId, Date = r.Date.Value, FromTime = r.FromTime.Value, ToTime = r.ToTime.Value, Minutes = minutes,
                    Type = r.PermissionType ?? PermissionType.Personal, Reason = reason, Status = RequestStatus.Approved, ApproverId = me.EmployeeId,
                    ApproverComment = "Recorded by HR", ActionedAt = DateTime.UtcNow
                };
                db.PermissionRequests.Add(p);
                audit.Notify(r.EmployeeId, "Permission recorded by HR", $"HR recorded a {minutes}-minute permission on {r.Date:dd MMM}.", "/permissions");
                await db.SaveChangesAsync(ct);
                audit.Log("ManualEntry", "Permission", p.Id, $"emp {r.EmployeeId} {r.Date:yyyy-MM-dd} {r.FromTime:HH:mm}-{r.ToTime:HH:mm}");
                await db.SaveChangesAsync(ct);
                return Results.Ok(new { kind = "Permission", p.Id, minutes });
            }

            if (r.LeaveTypeId is null || r.FromDate is null) return ApiErrors.Validation("leaveTypeId", "Leave type and dates are required.");
            var from = r.FromDate.Value;
            var to = r.ToDate ?? from;
            if (to < from) return ApiErrors.Validation("toDate", "End date must be on or after the start date.");
            if (from.Year != to.Year) return ApiErrors.Validation("toDate", "Split leave that crosses the year end.");
            if (to.DayNumber - from.DayNumber > 90) return ApiErrors.Validation("toDate", "A single entry cannot exceed 90 days.");
            var type = await db.LeaveTypes.AsNoTracking().FirstOrDefaultAsync(t => t.Id == r.LeaveTypeId && t.IsActive, ct);
            if (type is null) return ApiErrors.Validation("leaveTypeId", "Select a valid leave type.");
            if (r.HalfDay != HalfDaySession.None && (!type.AllowHalfDay || from != to)) return ApiErrors.Validation("halfDay", "Half-day leave must be a single day and allowed for this type.");
            var book = await ShiftBook.LoadAsync(db, co, [r.EmployeeId], from, to, ct);
            decimal days = 0;
            for (var d = from; d <= to; d = d.AddDays(1)) if (book.IsWorkingDay(r.EmployeeId, d)) days++;
            if (r.HalfDay != HalfDaySession.None) days = days > 0 ? 0.5m : 0;
            if (days <= 0) return ApiErrors.Validation("fromDate", "The selected dates are week-offs or holidays only.");
            var clash = await db.LeaveRequests.AnyAsync(l => l.EmployeeId == r.EmployeeId && (l.Status == RequestStatus.Pending || l.Status == RequestStatus.Approved)
                && l.FromDate <= to && l.ToDate >= from && !(l.HalfDay != HalfDaySession.None && r.HalfDay != HalfDaySession.None && l.HalfDay != r.HalfDay), ct);
            if (clash) return ApiErrors.Validation("fromDate", "The employee already has leave on one or more of these dates.");
            var bal = (await LeaveEndpoints.BalancesAsync(db, r.EmployeeId, from.Year, ct)).FirstOrDefault(b => b.LeaveTypeId == type.Id);
            if (bal is not null && !bal.Unlimited && bal.Available < days)
                return ApiErrors.Validation("leaveTypeId", $"Insufficient {type.Name} balance ({bal.Available} available, {days} needed). Use Loss of Pay instead.");
            var l = new LeaveRequest
            {
                EmployeeId = r.EmployeeId, LeaveTypeId = type.Id, FromDate = from, ToDate = to, HalfDay = r.HalfDay, Days = days, Reason = reason,
                Status = RequestStatus.Approved, ApproverId = me.EmployeeId, ApproverComment = "Recorded by HR (manual entry)", ActionedAt = DateTime.UtcNow
            };
            db.LeaveRequests.Add(l);
            audit.Notify(r.EmployeeId, "Leave recorded by HR", $"HR recorded {type.Name} ({days} day(s)) from {from:dd MMM}.", "/leave");
            await db.SaveChangesAsync(ct);
            audit.Log("ManualEntry", "Leave", l.Id, $"emp {r.EmployeeId} {type.Code} {from:yyyy-MM-dd}..{to:yyyy-MM-dd} ({days}d)");
            await db.SaveChangesAsync(ct);
            return Results.Ok(new { kind = "Leave", l.Id, days });
        });

        // ---- Omit late (waivers) ----
        g.MapGet("/late-days", async (int employeeId, DateOnly? from, DateOnly? to, HrmsDbContext db, Clock clock, CompanyOptions co, CancellationToken ct) =>
        {
            var t = to ?? clock.Today;
            var f = from ?? new DateOnly(t.Year, t.Month, 1);
            if (t < f) return ApiErrors.Validation("to", "End must be after start.");
            if (t.DayNumber - f.DayNumber > 186) return ApiErrors.Validation("from", "Pick a range of at most 6 months.");
            var emp = await OpsDataset.Project(db.Employees.AsNoTracking().Where(e => e.Id == employeeId)).ToListAsync(ct);
            if (emp.Count == 0) return ApiErrors.NotFound("Employee");
            var ds = await OpsDataset.LoadAsync(db, co, clock, emp, f, t, ct);
            var facts = ds.Facts(emp[0], clock).ToList();
            var waivers = await db.Set<LateWaiver>().AsNoTracking().Where(w => w.EmployeeId == employeeId && w.Date >= f && w.Date <= t)
                .Select(w => new { w.Id, w.Date, w.Reason, w.Source, w.CreatedAt, By = w.CreatedBy != null ? w.CreatedBy.FirstName + " " + w.CreatedBy.LastName : null })
                .ToListAsync(ct);
            var rule = LateRule.Compute(facts);
            return Results.Ok(new
            {
                employee = emp[0], from = f, to = t,
                summary = new { rule.Late, rule.Waived, rule.LateLeave, rule.Residual },
                days = facts.Where(x => x.Late).Select(x =>
                {
                    var w = waivers.FirstOrDefault(v => v.Date == x.Date);
                    return new
                    {
                        x.Date, Shift = x.Shift.Name, ShiftStart = x.Shift.StartTime.ToString("HH:mm"), In = x.InMin is { } i ? ShiftBook.Hm(i) : null, x.LateBy,
                        Waived = w is not null, WaiverId = w?.Id, WaiverReason = w?.Reason, WaiverSource = w?.Source, WaivedBy = w?.By
                    };
                })
            });
        });

        g.MapPost("/waivers", async (WaiverCreate r, HrmsDbContext db, CurrentUser me, Audit audit, CancellationToken ct) =>
        {
            var reason = r.Reason?.Trim() ?? "";
            if (reason.Length < 5) return ApiErrors.Validation("reason", "Add a reason (at least 5 characters).");
            if (r.Dates is null || r.Dates.Length == 0) return ApiErrors.Validation("dates", "Tick at least one late day.");
            if (!await db.Employees.AnyAsync(e => e.Id == r.EmployeeId, ct)) return ApiErrors.NotFound("Employee");
            var dates = r.Dates.Distinct().ToList();
            var existing = await db.Set<LateWaiver>().Where(w => w.EmployeeId == r.EmployeeId && dates.Contains(w.Date)).Select(w => w.Date).ToListAsync(ct);
            var added = 0;
            foreach (var d in dates.Except(existing))
            {
                db.Add(new LateWaiver { EmployeeId = r.EmployeeId, Date = d, Reason = reason, Source = "HR omit late", CreatedById = me.EmployeeId });
                added++;
            }
            audit.Log("OmitLate", "LateWaiver", r.EmployeeId, $"{added} day(s): {string.Join(", ", dates.Select(d => d.ToString("yyyy-MM-dd")))} — {reason}");
            if (added > 0) audit.Notify(r.EmployeeId, "Late arrivals waived", $"HR waived {added} late arrival(s).", "/attendance/requests");
            await db.SaveChangesAsync(ct);
            return Results.Ok(new { added });
        });

        g.MapDelete("/waivers/{id:int}", async (int id, HrmsDbContext db, Audit audit, CancellationToken ct) =>
        {
            var w = await db.Set<LateWaiver>().FirstOrDefaultAsync(x => x.Id == id, ct);
            if (w is null) return ApiErrors.NotFound("Waiver");
            db.Remove(w);
            audit.Log("Delete", "LateWaiver", id, $"emp {w.EmployeeId} {w.Date:yyyy-MM-dd}");
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        });

        // ---- Punch correction ----
        g.MapGet("/punch", async (int employeeId, DateOnly date, HrmsDbContext db, Clock clock, CompanyOptions co, CancellationToken ct) =>
        {
            var emp = await db.Employees.AsNoTracking().Where(e => e.Id == employeeId)
                .Select(e => new { e.Id, Name = e.FirstName + " " + e.LastName, e.EmployeeCode, Department = e.Department!.Name, e.WorkMode }).FirstOrDefaultAsync(ct);
            if (emp is null) return ApiErrors.NotFound("Employee");
            var book = await ShiftBook.LoadAsync(db, co, [employeeId], date, date, ct);
            var s = book.For(employeeId, date);
            var rec = await db.Attendance.AsNoTracking().FirstOrDefaultAsync(a => a.EmployeeId == employeeId && a.Date == date, ct);
            var leave = await db.LeaveRequests.AsNoTracking().Where(l => l.EmployeeId == employeeId && l.Status == RequestStatus.Approved && l.FromDate <= date && l.ToDate >= date)
                .Select(l => new { Type = l.LeaveType!.Name, HalfDay = l.HalfDay.ToString() }).FirstOrDefaultAsync(ct);
            var history = await db.AuditLogs.AsNoTracking().Where(a => a.Entity == "Attendance" && a.EntityId == employeeId.ToString() && a.Details != null && a.Details.StartsWith(date.ToString("yyyy-MM-dd")))
                .OrderByDescending(a => a.Id).Take(10).Select(a => new { a.Action, a.Details, a.At }).ToListAsync(ct);
            return Results.Ok(new
            {
                employee = emp, date, shift = ShiftDto(s), weekOff = book.IsWeekOff(employeeId, date), holiday = book.HolidayNames.GetValueOrDefault(date), leave,
                record = rec is null ? null : new
                {
                    rec.Id, rec.ClockIn, rec.ClockOut, In = rec.ClockIn is { } i ? ShiftBook.Hm(ShiftBook.MinutesOf(clock, date, i)) : null,
                    Out = rec.ClockOut is { } o ? ShiftBook.Hm(ShiftBook.MinutesOf(clock, date, o)) : null,
                    rec.WorkedMinutes, Status = rec.Status.ToString(), WorkMode = rec.WorkMode.ToString(), rec.Notes
                },
                history
            });
        });

        g.MapPut("/punch", async (PunchEdit r, HrmsDbContext db, Clock clock, CompanyOptions co, Audit audit, CancellationToken ct) =>
        {
            var reason = r.Reason?.Trim() ?? "";
            if (reason.Length < 5) return ApiErrors.Validation("reason", "A reason is required for punch corrections (at least 5 characters).");
            if (r.Date > clock.Today) return ApiErrors.Validation("date", "Cannot correct a future date.");
            if (r.ClockIn is null && r.ClockOut is not null) return ApiErrors.Validation("clockIn", "Enter the in-time too.");
            if (!await db.Employees.AnyAsync(e => e.Id == r.EmployeeId, ct)) return ApiErrors.NotFound("Employee");
            var rec = await db.Attendance.FirstOrDefaultAsync(a => a.EmployeeId == r.EmployeeId && a.Date == r.Date, ct);
            var before = rec is null ? "none" : $"{Fmt(clock, rec.Date, rec.ClockIn)}-{Fmt(clock, rec.Date, rec.ClockOut)} {rec.Status}";
            if (r.ClockIn is null)
            {
                if (rec is null) return ApiErrors.Problem("There is no record to clear.", 409);
                db.Attendance.Remove(rec);
                audit.Log("PunchCorrection", "Attendance", r.EmployeeId, $"{r.Date:yyyy-MM-dd} cleared (was {before}) — {reason}");
            }
            else
            {
                var book = await ShiftBook.LoadAsync(db, co, [r.EmployeeId], r.Date, r.Date, ct);
                rec ??= db.Attendance.Add(new AttendanceRecord { EmployeeId = r.EmployeeId, Date = r.Date, WorkMode = r.WorkMode ?? WorkMode.Office }).Entity;
                rec.ClockIn = clock.ToUtc(r.Date, r.ClockIn.Value);
                rec.ClockOut = r.ClockOut is { } o ? ShiftBook.PunchUtc(clock, r.Date, o, rec.ClockIn) : null;
                if (rec.ClockOut is { } co2 && (co2 - rec.ClockIn.Value).TotalHours > 20) return ApiErrors.Validation("clockOut", "That makes a shift longer than 20 hours.");
                if (r.WorkMode is { } wm) rec.WorkMode = wm;
                ShiftBook.Recompute(rec, book.For(r.EmployeeId, r.Date), co, clock);
                rec.Notes = Trim400($"Corrected by HR: {reason}");
                audit.Log("PunchCorrection", "Attendance", r.EmployeeId, $"{r.Date:yyyy-MM-dd} {before} -> {r.ClockIn:HH:mm}-{r.ClockOut?.ToString("HH:mm") ?? "--"} {rec.Status} — {reason}");
            }
            audit.Notify(r.EmployeeId, "Attendance corrected", $"HR corrected your punches for {r.Date:dd MMM yyyy}.", "/attendance");
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        });
    }

    private static string Trim400(string s) => s.Length > 400 ? s[..400] : s;
    private static string Fmt(Clock clock, DateOnly d, DateTime? utc) => utc is { } u ? ShiftBook.Hm(ShiftBook.MinutesOf(clock, d, u)) : "--";

    // =====================================================================================
    // Reports
    // =====================================================================================
    public static readonly string[] ReportKeys = ["monthly", "late", "early", "below-hours", "overtime", "lop", "service-age", "birthdays"];

    private static void MapReports(IEndpointRouteBuilder app)
    {
        app.MapGet("/api/attendance-reports/{report}", async (string report, DateOnly? from, DateOnly? to, int? year, int? month, int? departmentId, int? employeeId,
            string? format, HrmsDbContext db, CurrentUser me, AccessPolicy access, Clock clock, CompanyOptions co, Audit audit, CancellationToken ct) =>
        {
            if (!ReportKeys.Contains(report)) return ApiErrors.NotFound("Report");
            var today = clock.Today;
            DateOnly f, t;
            if (report == "lop")
            {
                var y = year ?? today.Year;
                f = new DateOnly(y, 1, 1); t = new DateOnly(y, 12, 31);
            }
            else if (year is not null && month is not null && from is null)
            {
                if (month is < 1 or > 12) return ApiErrors.Validation("month", "Invalid month.");
                f = new DateOnly(year.Value, month.Value, 1); t = f.AddMonths(1).AddDays(-1);
            }
            else
            {
                f = from ?? new DateOnly(today.Year, today.Month, 1);
                t = to ?? f.AddMonths(1).AddDays(-1);
            }
            if (t < f) return ApiErrors.Validation("to", "End date must be after the start date.");
            if (t.DayNumber - f.DayNumber > 370) return ApiErrors.Validation("from", "Pick a range of at most one year.");

            if (employeeId is not null && !me.IsHr && !await access.CanApproveForAsync(employeeId.Value, ct)) return ApiErrors.Forbidden();
            var emps = await ScopedEmployeesAsync(db, me, access, departmentId, employeeId, includeSelf: false, ct);
            var dataEnd = t > today ? today : t;

            ReportTable table;
            if (report is "service-age") table = ServiceAge(emps.Where(e => e.Exit is null || e.Exit > today).ToList(), today);
            else if (report is "birthdays") table = Birthdays(emps.Where(e => e.Exit is null || e.Exit > today).ToList(), month ?? f.Month, today);
            else
            {
                var active = emps.Where(e => e.Joined <= t && (e.Exit is null || e.Exit >= f)).OrderBy(e => e.Name).ToList();
                var ds = await OpsDataset.LoadAsync(db, co, clock, active, f, dataEnd < f ? f : dataEnd, ct);
                table = report switch
                {
                    "monthly" => Monthly(ds, active, clock, f, t),
                    "late" => LateReport(ds, active, clock, f, t),
                    "early" => EarlyReport(ds, active, clock, f, t),
                    "below-hours" => BelowHours(ds, active, clock, f, t),
                    "overtime" => Overtime(ds, active, clock, f, t),
                    _ => Lop(ds, active, clock, f.Year)
                };
            }

            if (string.Equals(format, "csv", StringComparison.OrdinalIgnoreCase))
            {
                var sb = new StringBuilder();
                sb.AppendLine(string.Join(',', table.Columns.Select(c => EmployeeEndpoints.Csv(c.Label))));
                foreach (var row in table.Rows) sb.AppendLine(string.Join(',', table.Columns.Select(c => EmployeeEndpoints.Csv(CsvValue(row.GetValueOrDefault(c.Key), c.Kind)))));
                if (table.Totals is { } tot) sb.AppendLine(string.Join(',', table.Columns.Select(c => EmployeeEndpoints.Csv(CsvValue(tot.GetValueOrDefault(c.Key), c.Kind)))));
                audit.Log("Export", "AttendanceReport", report, $"{f:yyyy-MM-dd}..{t:yyyy-MM-dd} rows={table.Rows.Count}");
                await db.SaveChangesAsync(ct);
                return Results.File(Encoding.UTF8.GetPreamble().Concat(Encoding.UTF8.GetBytes(sb.ToString())).ToArray(), "text/csv",
                    $"attendance-{report}-{f:yyyyMMdd}-{t:yyyyMMdd}.csv");
            }
            return Results.Ok(table);
        }).WithTags("Attendance reports").RequireAuthorization(Policies.Manager);
    }

    private static object? CsvValue(object? v, string kind) => v switch
    {
        null => "",
        int m when kind == "minutes" => $"{m / 60}:{m % 60:D2}",
        DateOnly d => d.ToString("yyyy-MM-dd"),
        bool b => b ? "Yes" : "No",
        _ => v
    };

    private static Dictionary<string, object?> Row(OpsEmp e) => new()
    {
        ["employeeId"] = e.Id, ["code"] = e.Code, ["employee"] = e.Name, ["department"] = e.Department
    };

    private static readonly Col[] EmpCols = [new("code", "Code"), new("employee", "Employee", "employee"), new("department", "Department")];

    private static ReportTable Monthly(OpsDataset ds, List<OpsEmp> emps, Clock clock, DateOnly f, DateOnly t)
    {
        var rows = new List<Dictionary<string, object?>>();
        foreach (var e in emps)
        {
            var facts = ds.Facts(e, clock).Where(x => x.Counted).ToList();
            var working = facts.Count(x => x.Working);
            decimal present = 0, leave = 0, lop = 0, absent = 0;
            int remote = 0, od = 0, worked = 0, workedDays = 0, perm = 0;
            foreach (var x in facts)
            {
                perm += x.PermissionMinutes;
                if (x.Present) { worked += x.Worked; if (x.Worked > 0) workedDays++; }
                if (!x.Working) continue;
                if (x.OnDuty is not null) od++;
                if (x.Present)
                {
                    present += x.Rec!.Status == AttendanceStatus.HalfDay ? 0.5m : 1;
                    if (x.Rec.WorkMode == WorkMode.Remote) remote++;
                    if (x.Leave is { Half: not HalfDaySession.None } hl) { leave += 0.5m; if (hl.IsLop) lop += 0.5m; }
                }
                else if (x.Leave is { } l)
                {
                    var amt = l.Half == HalfDaySession.None ? 1m : 0.5m;
                    leave += amt; if (l.IsLop) lop += amt;
                    if (l.Half != HalfDaySession.None && x.OnDuty is null) { absent += 0.5m; lop += 0.5m; }
                }
                else if (x.OnDuty is null) { absent++; lop++; }
            }
            var late = LateRule.Compute(facts);
            var r = Row(e);
            r["workingDays"] = working; r["present"] = present; r["absent"] = absent; r["leave"] = leave; r["lop"] = lop; r["remote"] = remote;
            r["late"] = late.Late; r["waived"] = late.Waived; r["lateLeave"] = late.LateLeave; r["residualLate"] = late.Residual;
            r["permission"] = perm; r["od"] = od; r["worked"] = worked; r["avgWorked"] = workedDays == 0 ? 0 : worked / workedDays;
            rows.Add(r);
        }
        var cols = new List<Col>(EmpCols)
        {
            new("workingDays", "Working days", "number"), new("present", "Present", "number"), new("absent", "Absent", "number"),
            new("leave", "Leave", "number"), new("lop", "LOP", "number"), new("remote", "WFH / remote", "number"), new("late", "Late", "number"),
            new("waived", "Waived", "number"), new("lateLeave", "Late leave", "number"), new("residualLate", "Residual late", "number"),
            new("permission", "Permission", "minutes"), new("od", "OD days", "number"), new("worked", "Total worked", "minutes"), new("avgWorked", "Avg / day", "minutes")
        };
        var totals = SumTotals(rows, cols, $"{rows.Count} employees");
        if (rows.Count > 0)
        {
            var wd = rows.Sum(r => Convert.ToInt32(r["worked"]));
            totals["avgWorked"] = rows.Count == 0 ? 0 : (int)rows.Average(r => Convert.ToInt32(r["avgWorked"]));
            totals["worked"] = wd;
        }
        return new ReportTable("Monthly attendance summary", f, t, cols, rows, totals);
    }

    private static ReportTable LateReport(OpsDataset ds, List<OpsEmp> emps, Clock clock, DateOnly f, DateOnly t)
    {
        var rows = new List<Dictionary<string, object?>>();
        foreach (var e in emps)
            foreach (var x in ds.Facts(e, clock).Where(x => x.Counted && x.Late))
            {
                var r = Row(e);
                r["date"] = x.Date; r["shift"] = x.Shift.Name; r["shiftStart"] = x.Shift.StartTime.ToString("HH:mm"); r["in"] = ShiftBook.Hm(x.InMin!.Value);
                r["lateBy"] = x.LateBy; r["waived"] = x.Waived;
                rows.Add(r);
            }
        rows = rows.OrderByDescending(r => (DateOnly)r["date"]!).ThenBy(r => (string)r["employee"]!).ToList();
        var cols = new List<Col> { new("date", "Date", "date") };
        cols.AddRange(EmpCols);
        cols.AddRange([new("shift", "Shift", "shift"), new("shiftStart", "Shift start", "time"), new("in", "In time", "time"), new("lateBy", "Late by", "minutes"), new("waived", "Waived", "bool")]);
        var totals = new Dictionary<string, object?> { ["date"] = $"{rows.Count} late arrivals", ["lateBy"] = rows.Sum(r => (int)r["lateBy"]!), ["waived"] = $"{rows.Count(r => (bool)r["waived"]!)} waived" };
        var people = emps.Select(e => (e, LateRule.Compute(ds.Facts(e, clock)))).Where(p => p.Item2.Late > 0)
            .OrderByDescending(p => p.Item2.Late).Take(10).Select(p => new { employee = p.e.Name, p.Item2.Late, p.Item2.Waived, p.Item2.LateLeave, p.Item2.Residual }).ToList();
        return new ReportTable("Late coming", f, t, cols, rows, totals, new { topLate = people });
    }

    private static ReportTable EarlyReport(OpsDataset ds, List<OpsEmp> emps, Clock clock, DateOnly f, DateOnly t)
    {
        var rows = new List<Dictionary<string, object?>>();
        foreach (var e in emps)
            foreach (var x in ds.Facts(e, clock).Where(x => x.Counted && x.OutMin is not null))
            {
                var end = ShiftBook.EndMin(x.Shift);
                var early = end - x.OutMin!.Value;
                if (early <= 0) continue;
                var r = Row(e);
                r["date"] = x.Date; r["shift"] = x.Shift.Name; r["shiftEnd"] = x.Shift.EndTime.ToString("HH:mm"); r["out"] = ShiftBook.Hm(x.OutMin.Value);
                r["earlyBy"] = early; r["permission"] = x.PermissionMinutes; r["context"] = x.Leave is { Half: not HalfDaySession.None } l ? $"{l.Type} (half day)" : x.Rec?.Status == AttendanceStatus.HalfDay ? "Half day" : null;
                rows.Add(r);
            }
        rows = rows.OrderByDescending(r => (DateOnly)r["date"]!).ThenBy(r => (string)r["employee"]!).ToList();
        var cols = new List<Col> { new("date", "Date", "date") };
        cols.AddRange(EmpCols);
        cols.AddRange([new("shift", "Shift", "shift"), new("shiftEnd", "Shift end", "time"), new("out", "Out time", "time"), new("earlyBy", "Early by", "minutes"),
            new("permission", "Permission", "minutes"), new("context", "Context")]);
        var totals = new Dictionary<string, object?> { ["date"] = $"{rows.Count} early exits", ["earlyBy"] = rows.Sum(r => (int)r["earlyBy"]!), ["permission"] = rows.Sum(r => (int)r["permission"]!) };
        return new ReportTable("Early going", f, t, cols, rows, totals);
    }

    private static ReportTable BelowHours(OpsDataset ds, List<OpsEmp> emps, Clock clock, DateOnly f, DateOnly t)
    {
        var rows = new List<Dictionary<string, object?>>();
        foreach (var e in emps)
            foreach (var x in ds.Facts(e, clock).Where(x => x.Counted && x.Rec?.ClockIn is not null && x.Rec.ClockOut is not null && x.Worked < FullDayMinutes))
            {
                var r = Row(e);
                r["date"] = x.Date; r["in"] = ShiftBook.Hm(x.InMin!.Value); r["out"] = ShiftBook.Hm(x.OutMin!.Value); r["worked"] = x.Worked;
                r["shortfall"] = FullDayMinutes - x.Worked; r["permission"] = x.PermissionMinutes;
                r["leave"] = x.Leave is { } l ? $"{l.Type}{(l.Half != HalfDaySession.None ? " (half)" : "")}" : null;
                r["status"] = x.Rec!.Status.ToString();
                r["explained"] = x.Leave is not null || x.PermissionMinutes >= FullDayMinutes - x.Worked || x.OnDuty is not null;
                rows.Add(r);
            }
        rows = rows.OrderByDescending(r => (DateOnly)r["date"]!).ThenBy(r => (string)r["employee"]!).ToList();
        var cols = new List<Col> { new("date", "Date", "date") };
        cols.AddRange(EmpCols);
        cols.AddRange([new("in", "In", "time"), new("out", "Out", "time"), new("worked", "Worked", "minutes"), new("shortfall", "Short by", "minutes"),
            new("permission", "Permission", "minutes"), new("leave", "Leave"), new("status", "Status", "status"), new("explained", "Explained", "bool")]);
        var totals = new Dictionary<string, object?>
        {
            ["date"] = $"{rows.Count} days", ["worked"] = rows.Sum(r => (int)r["worked"]!), ["shortfall"] = rows.Sum(r => (int)r["shortfall"]!),
            ["permission"] = rows.Sum(r => (int)r["permission"]!), ["explained"] = $"{rows.Count(r => (bool)r["explained"]!)} explained"
        };
        return new ReportTable("Below working hours (< 8h)", f, t, cols, rows, totals);
    }

    private static ReportTable Overtime(OpsDataset ds, List<OpsEmp> emps, Clock clock, DateOnly f, DateOnly t)
    {
        var rows = new List<Dictionary<string, object?>>();
        var byEmp = emps.ToDictionary(e => e.Id);
        foreach (var req in ds.LateSittings)
        {
            if (!byEmp.TryGetValue(req.EmployeeId, out var e)) continue;
            var s = ds.Book.For(e.Id, req.Date);
            var end = ShiftBook.EndMin(s);
            var till = (int)req.WorkedTill!.Value.ToTimeSpan().TotalMinutes;
            if (till <= ShiftBook.StartMin(s) || (s.CrossesMidnight && till < 1440)) till += 1440;
            var r = Row(e);
            r["date"] = req.Date; r["shift"] = s.Name; r["shiftEnd"] = s.EndTime.ToString("HH:mm"); r["till"] = ShiftBook.Hm(till); r["extra"] = Math.Max(0, till - end);
            r["source"] = "Approved late sitting"; r["detail"] = $"{req.ReasonCategory}: {req.Task}"; r["nextDay"] = req.NextDayReporting?.ToString("HH:mm");
            rows.Add(r);
        }
        var claimed = ds.LateSittings.Select(x => (x.EmployeeId, x.Date)).ToHashSet();
        foreach (var e in emps)
            foreach (var x in ds.Facts(e, clock).Where(x => x.Counted && x.OutMin is not null && !claimed.Contains((e.Id, x.Date))))
            {
                var end = ShiftBook.EndMin(x.Shift);
                if (x.OutMin!.Value - end < LateSittingMinMinutes) continue;
                var r = Row(e);
                r["date"] = x.Date; r["shift"] = x.Shift.Name; r["shiftEnd"] = x.Shift.EndTime.ToString("HH:mm"); r["till"] = ShiftBook.Hm(x.OutMin.Value);
                r["extra"] = x.OutMin.Value - end; r["source"] = "Punch (not claimed)"; r["detail"] = null; r["nextDay"] = null;
                rows.Add(r);
            }
        rows = rows.OrderByDescending(r => (DateOnly)r["date"]!).ThenBy(r => (string)r["employee"]!).ToList();
        var cols = new List<Col> { new("date", "Date", "date") };
        cols.AddRange(EmpCols);
        cols.AddRange([new("shift", "Shift", "shift"), new("shiftEnd", "Shift end", "time"), new("till", "Worked till", "time"), new("extra", "Beyond shift", "minutes"),
            new("nextDay", "Next-day report", "time"), new("source", "Source", "badge"), new("detail", "Reason / task")]);
        var totals = new Dictionary<string, object?> { ["date"] = $"{rows.Count} days", ["extra"] = rows.Sum(r => (int)r["extra"]!), ["source"] = $"{ds.LateSittings.Count(x => byEmp.ContainsKey(x.EmployeeId))} approved" };
        return new ReportTable("Late sitting / overtime", f, t, cols, rows, totals);
    }

    private static readonly string[] MonthKeys = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

    private static ReportTable Lop(OpsDataset ds, List<OpsEmp> emps, Clock clock, int year)
    {
        var rows = new List<Dictionary<string, object?>>();
        foreach (var e in emps)
        {
            var months = new decimal[12];
            decimal fromLeave = 0, fromAbsence = 0;
            foreach (var x in ds.Facts(e, clock).Where(x => x.Working))
            {
                decimal leaveLop = 0, absentLop = 0;
                if (x.Leave is { IsLop: true } l) leaveLop = l.Half == HalfDaySession.None ? 1 : 0.5m;
                if (!x.Present && x.OnDuty is null)
                {
                    if (x.Leave is null) absentLop = 1;
                    else if (x.Leave.Half != HalfDaySession.None) absentLop = 0.5m;
                }
                months[x.Date.Month - 1] += leaveLop + absentLop;
                fromLeave += leaveLop; fromAbsence += absentLop;
            }
            var total = months.Sum();
            if (total == 0) continue;
            var r = Row(e);
            for (var i = 0; i < 12; i++) r[MonthKeys[i]] = months[i];
            r["lopLeave"] = fromLeave; r["absence"] = fromAbsence; r["total"] = total;
            rows.Add(r);
        }
        rows = rows.OrderByDescending(r => (decimal)r["total"]!).ToList();
        var cols = new List<Col>(EmpCols);
        cols.AddRange(MonthKeys.Select((k, i) => new Col(k, new DateOnly(year, i + 1, 1).ToString("MMM"), "number")));
        cols.AddRange([new("lopLeave", "LOP leave", "number"), new("absence", "Unpaid absence", "number"), new("total", "Total LOP", "number")]);
        var totals = SumTotals(rows, cols, $"{rows.Count} employees with LOP");
        return new ReportTable($"Loss of pay — {year}", new DateOnly(year, 1, 1), new DateOnly(year, 12, 31), cols, rows, totals);
    }

    private static ReportTable ServiceAge(List<OpsEmp> emps, DateOnly today)
    {
        static string ServiceBucket(double y) => y < 1 ? "< 1 yr" : y < 3 ? "1–3 yrs" : y < 5 ? "3–5 yrs" : y < 10 ? "5–10 yrs" : "10+ yrs";
        static string AgeBucket(int a) => a < 25 ? "< 25" : a < 30 ? "25–29" : a < 35 ? "30–34" : a < 40 ? "35–39" : a < 50 ? "40–49" : "50+";
        static int Age(DateOnly dob, DateOnly today) { var a = today.Year - dob.Year; if (dob.AddYears(a) > today) a--; return a; }
        var rows = emps.OrderBy(e => e.Joined).Select(e =>
        {
            var years = Math.Round((today.DayNumber - e.Joined.DayNumber) / 365.25, 1);
            int? age = e.Dob is { } d ? Age(d, today) : null;
            var r = Row(e);
            r["designation"] = e.Designation; r["joined"] = e.Joined; r["service"] = years; r["serviceBucket"] = ServiceBucket(years);
            r["dob"] = e.Dob; r["age"] = age; r["ageBucket"] = age is { } a ? AgeBucket(a) : "Unknown";
            return r;
        }).ToList();
        var cols = new List<Col>(EmpCols)
        {
            new("designation", "Designation"), new("joined", "Joined", "date"), new("service", "Service (yrs)", "number"), new("serviceBucket", "Service band", "badge"),
            new("dob", "Date of birth", "date"), new("age", "Age", "number"), new("ageBucket", "Age band", "badge")
        };
        string[] sOrder = ["< 1 yr", "1–3 yrs", "3–5 yrs", "5–10 yrs", "10+ yrs"];
        string[] aOrder = ["< 25", "25–29", "30–34", "35–39", "40–49", "50+", "Unknown"];
        var summary = new
        {
            service = sOrder.Select(b => new { bucket = b, count = rows.Count(r => (string)r["serviceBucket"]! == b) }),
            age = aOrder.Select(b => new { bucket = b, count = rows.Count(r => (string)r["ageBucket"]! == b) }).Where(x => x.bucket != "Unknown" || x.count > 0),
            avgService = rows.Count == 0 ? 0 : Math.Round(rows.Average(r => (double)r["service"]!), 1),
            avgAge = rows.Any(r => r["age"] is not null) ? Math.Round(rows.Where(r => r["age"] is not null).Average(r => (int)r["age"]!), 1) : 0
        };
        var totals = new Dictionary<string, object?> { ["code"] = $"{rows.Count} employees", ["service"] = summary.avgService, ["age"] = summary.avgAge, ["serviceBucket"] = "avg", ["ageBucket"] = "avg" };
        return new ReportTable("Service & age", today, today, cols, rows, totals, summary);
    }

    private static ReportTable Birthdays(List<OpsEmp> emps, int month, DateOnly today)
    {
        if (month is < 1 or > 12) month = today.Month;
        var y = today.Year;
        var rows = new List<Dictionary<string, object?>>();
        foreach (var e in emps)
        {
            if (e.Dob is { } dob && dob.Month == month)
            {
                var r = Row(e);
                var d = new DateOnly(y, month, Math.Min(dob.Day, DateTime.DaysInMonth(y, month)));
                r["date"] = d; r["type"] = "Birthday"; r["detail"] = $"Turns {y - dob.Year}"; r["day"] = d.ToString("ddd"); r["upcoming"] = d >= today;
                rows.Add(r);
            }
            if (e.Joined.Month == month && e.Joined.Year < y)
            {
                var r = Row(e);
                var d = new DateOnly(y, month, Math.Min(e.Joined.Day, DateTime.DaysInMonth(y, month)));
                var yrs = y - e.Joined.Year;
                r["date"] = d; r["type"] = "Work anniversary"; r["detail"] = $"{yrs} year{(yrs == 1 ? "" : "s")}"; r["day"] = d.ToString("ddd"); r["upcoming"] = d >= today;
                rows.Add(r);
            }
        }
        rows = rows.OrderBy(r => (DateOnly)r["date"]!).ThenBy(r => (string)r["employee"]!).ToList();
        var cols = new List<Col> { new("date", "Date", "date"), new("day", "Day") };
        cols.AddRange(EmpCols);
        cols.AddRange([new("type", "Occasion", "badge"), new("detail", "Milestone")]);
        var totals = new Dictionary<string, object?>
        {
            ["date"] = $"{rows.Count} occasions", ["type"] = $"{rows.Count(r => (string)r["type"]! == "Birthday")} birthdays · {rows.Count(r => (string)r["type"]! != "Birthday")} anniversaries"
        };
        var from = new DateOnly(y, month, 1);
        return new ReportTable($"Birthdays & anniversaries — {from:MMMM}", from, from.AddMonths(1).AddDays(-1), cols, rows, totals);
    }

    private static Dictionary<string, object?> SumTotals(List<Dictionary<string, object?>> rows, List<Col> cols, string label)
    {
        var totals = new Dictionary<string, object?> { [cols[0].Key] = label };
        foreach (var c in cols.Where(c => c.Kind is "number" or "minutes"))
        {
            decimal sum = 0;
            foreach (var r in rows) if (r.GetValueOrDefault(c.Key) is { } v) sum += Convert.ToDecimal(v);
            totals[c.Key] = c.Kind == "minutes" ? (object)(int)sum : sum;
        }
        return totals;
    }
}

// ============================== Engine: shift resolution, bulk attendance facts, late rule ==============================
/// <summary>
/// Resolves shifts and week-offs per employee per date.
/// Rule: the latest assignment (highest Id) covering the date wins; otherwise the default shift.
/// Week-off: per-date override first, otherwise the company weekend pattern.
/// </summary>
public sealed class ShiftBook
{
    public required Shift Default { get; init; }
    public required Dictionary<int, Shift> Shifts { get; init; }
    public required Dictionary<int, List<ShiftAssignment>> Assignments { get; init; } // per employee, newest first
    public required Dictionary<(int, DateOnly), WeekOffOverride> Overrides { get; init; }
    public required HashSet<DateOnly> Holidays { get; init; }
    public required Dictionary<DateOnly, string> HolidayNames { get; init; }
    public required DayOfWeek[] Weekend { get; init; }

    public ShiftAssignment? AssignmentFor(int empId, DateOnly d) =>
        Assignments.TryGetValue(empId, out var list) ? list.FirstOrDefault(a => a.FromDate <= d && a.ToDate >= d) : null;

    public Shift For(int empId, DateOnly d) =>
        AssignmentFor(empId, d) is { } a && Shifts.TryGetValue(a.ShiftId, out var s) ? s : Default;

    public WeekOffOverride? OverrideFor(int empId, DateOnly d) => Overrides.GetValueOrDefault((empId, d));

    public bool IsWeekOff(int empId, DateOnly d) =>
        OverrideFor(empId, d) is { } o ? o.Mode == WeekOffMode.WeekOff : Weekend.Contains(d.DayOfWeek);

    public bool IsHoliday(DateOnly d) => Holidays.Contains(d);
    public bool IsWorkingDay(int empId, DateOnly d) => !IsWeekOff(empId, d) && !IsHoliday(d);

    public static Shift Fallback(CompanyOptions co) => new()
    {
        Id = 0, Name = "General", Code = "GEN", StartTime = co.ShiftStart, EndTime = co.ShiftEnd, GraceMinutes = co.GraceMinutes,
        BreakMinutes = 60, IsDefault = true, Color = "#6366f1"
    };

    public static async Task<ShiftBook> LoadAsync(HrmsDbContext db, CompanyOptions co, List<int>? empIds, DateOnly from, DateOnly to, CancellationToken ct)
    {
        var shifts = await db.Set<Shift>().AsNoTracking().ToListAsync(ct);
        var def = shifts.FirstOrDefault(s => s.IsDefault && s.IsActive) ?? shifts.FirstOrDefault(s => s.IsActive) ?? Fallback(co);
        var aq = db.Set<ShiftAssignment>().AsNoTracking().Where(a => a.FromDate <= to && a.ToDate >= from);
        var oq = db.Set<WeekOffOverride>().AsNoTracking().Where(o => o.Date >= from && o.Date <= to);
        if (empIds is not null)
        {
            aq = aq.Where(a => empIds.Contains(a.EmployeeId));
            oq = oq.Where(o => empIds.Contains(o.EmployeeId));
        }
        var assignments = await aq.ToListAsync(ct);
        var overrides = await oq.ToListAsync(ct);
        var holidays = await db.Holidays.AsNoTracking().Where(h => !h.IsOptional && h.Date >= from && h.Date <= to).ToListAsync(ct);
        return new ShiftBook
        {
            Default = def,
            Shifts = shifts.ToDictionary(s => s.Id),
            Assignments = assignments.GroupBy(a => a.EmployeeId).ToDictionary(g => g.Key, g => g.OrderByDescending(a => a.Id).ToList()),
            Overrides = overrides.GroupBy(o => (o.EmployeeId, o.Date)).ToDictionary(g => g.Key, g => g.First()),
            Holidays = holidays.Select(h => h.Date).ToHashSet(),
            HolidayNames = holidays.GroupBy(h => h.Date).ToDictionary(g => g.Key, g => g.First().Name),
            Weekend = co.WeekendDays
        };
    }

    // ---- time helpers (all "minutes" are measured from local midnight of the attendance date) ----
    public static int StartMin(Shift s) => (int)s.StartTime.ToTimeSpan().TotalMinutes;
    public static int EndMin(Shift s) => (int)s.EndTime.ToTimeSpan().TotalMinutes + (s.CrossesMidnight ? 1440 : 0);
    public static int MinutesOf(Clock clock, DateOnly date, DateTime utc) => (int)Math.Round((clock.ToLocal(utc) - date.ToDateTime(TimeOnly.MinValue)).TotalMinutes);
    public static string Hm(int minutesFromMidnight)
    {
        var m = ((minutesFromMidnight % 1440) + 1440) % 1440;
        return $"{m / 60:D2}:{m % 60:D2}" + (minutesFromMidnight >= 1440 ? " (+1)" : "");
    }

    /// <summary>Recomputes Present / Late / HalfDay for a record from its punches and the employee's shift.</summary>
    public static void Recompute(AttendanceRecord r, Shift s, CompanyOptions co, Clock clock)
    {
        if (r.ClockIn is null)
        {
            if (r.ClockOut is not null && r.Status is AttendanceStatus.Absent) r.Status = AttendanceStatus.Present;
            return;
        }
        var late = MinutesOf(clock, r.Date, r.ClockIn.Value) > StartMin(s) + s.GraceMinutes;
        r.Status = r.ClockOut is not null && r.WorkedMinutes < co.HalfDayMinutes ? AttendanceStatus.HalfDay
            : late ? AttendanceStatus.Late : AttendanceStatus.Present;
    }

    /// <summary>UTC instant for a local wall-clock time on/after the attendance date (adds a day when earlier than `after`).</summary>
    public static DateTime PunchUtc(Clock clock, DateOnly date, TimeOnly time, DateTime? afterUtc = null)
    {
        var utc = clock.ToUtc(date, time);
        if (afterUtc is { } a && utc <= a) utc = clock.ToUtc(date.AddDays(1), time);
        return utc;
    }
}

public sealed record OpsEmp(int Id, string Code, string Name, string Department, int DepartmentId, string Designation,
    DateOnly Joined, DateOnly? Exit, DateOnly? Dob, int? ManagerId);

public sealed record OpsLeave(DateOnly From, DateOnly To, HalfDaySession Half, string Type, string Code, bool IsLop);

public sealed class DayFact
{
    public DateOnly Date { get; init; }
    public required Shift Shift { get; init; }
    public bool Counted { get; init; }        // within employment & not in the future
    public bool WeekOff { get; init; }
    public bool Holiday { get; init; }
    public bool Working => Counted && !WeekOff && !Holiday;
    public AttendanceRecord? Rec { get; init; }
    public OpsLeave? Leave { get; init; }
    public AttendanceRequest? OnDuty { get; init; }
    public int? InMin { get; init; }
    public int? OutMin { get; init; }
    public int LateBy { get; init; }          // minutes after shift start, only when beyond grace
    public bool Late => LateBy > 0;
    public bool Waived { get; init; }
    public int PermissionMinutes { get; init; }
    public int Worked => Rec?.WorkedMinutes ?? 0;
    public bool Present => Rec?.ClockIn is not null || Rec?.ClockOut is not null;
    public bool Absent => Working && !Present && Leave is null && OnDuty is null;
}

/// <summary>Bulk-loaded attendance facts for a set of employees and a date range (one round-trip per table, no N+1).</summary>
public sealed class OpsDataset
{
    public required List<OpsEmp> Emps { get; init; }
    public required ShiftBook Book { get; init; }
    public required Dictionary<(int, DateOnly), AttendanceRecord> Recs { get; init; }
    public required Dictionary<int, List<OpsLeave>> Leaves { get; init; }
    public required Dictionary<(int, DateOnly), int> Permission { get; init; }
    public required HashSet<(int, DateOnly)> Waivers { get; init; }
    public required Dictionary<(int, DateOnly), AttendanceRequest> OnDuty { get; init; }
    public required List<AttendanceRequest> LateSittings { get; init; }
    public DateOnly From { get; init; }
    public DateOnly To { get; init; }
    public DateOnly Today { get; init; }

    public static IQueryable<OpsEmp> Project(IQueryable<Employee> q) => q.Select(e => new OpsEmp(e.Id, e.EmployeeCode, e.FirstName + " " + e.LastName,
        e.Department!.Name, e.DepartmentId, e.Designation!.Title, e.DateOfJoining, e.DateOfExit, e.DateOfBirth, e.ManagerId));

    public static async Task<OpsDataset> LoadAsync(HrmsDbContext db, CompanyOptions co, Clock clock, List<OpsEmp> emps, DateOnly from, DateOnly to, CancellationToken ct)
    {
        var ids = emps.Select(e => e.Id).ToList();
        var book = await ShiftBook.LoadAsync(db, co, ids, from, to.AddDays(1), ct);
        var recs = await db.Attendance.AsNoTracking().Where(a => a.Date >= from && a.Date <= to && ids.Contains(a.EmployeeId)).ToListAsync(ct);
        var leaves = await db.LeaveRequests.AsNoTracking()
            .Where(l => l.Status == RequestStatus.Approved && l.FromDate <= to && l.ToDate >= from && ids.Contains(l.EmployeeId))
            .Select(l => new { l.EmployeeId, Leave = new OpsLeave(l.FromDate, l.ToDate, l.HalfDay, l.LeaveType!.Name, l.LeaveType.Code, l.LeaveType.Code == "LOP" || !l.LeaveType.IsPaid) })
            .ToListAsync(ct);
        var perms = await db.PermissionRequests.AsNoTracking()
            .Where(p => p.Status == RequestStatus.Approved && p.Date >= from && p.Date <= to && ids.Contains(p.EmployeeId))
            .GroupBy(p => new { p.EmployeeId, p.Date }).Select(g => new { g.Key.EmployeeId, g.Key.Date, Minutes = g.Sum(x => x.Minutes) }).ToListAsync(ct);
        var waivers = await db.Set<LateWaiver>().AsNoTracking().Where(w => w.Date >= from && w.Date <= to && ids.Contains(w.EmployeeId))
            .Select(w => new { w.EmployeeId, w.Date }).ToListAsync(ct);
        var reqs = await db.Set<AttendanceRequest>().AsNoTracking()
            .Where(r => r.Status == RequestStatus.Approved && r.Date >= from && r.Date <= to && ids.Contains(r.EmployeeId)
                        && (r.Type == AttendanceRequestType.OnDuty || r.Type == AttendanceRequestType.LateSitting)).ToListAsync(ct);
        return new OpsDataset
        {
            Emps = emps, Book = book, From = from, To = to, Today = clock.Today,
            Recs = recs.ToDictionary(r => (r.EmployeeId, r.Date)),
            Leaves = leaves.GroupBy(l => l.EmployeeId).ToDictionary(g => g.Key, g => g.Select(x => x.Leave).ToList()),
            Permission = perms.ToDictionary(p => (p.EmployeeId, p.Date), p => p.Minutes),
            Waivers = waivers.Select(w => (w.EmployeeId, w.Date)).ToHashSet(),
            OnDuty = reqs.Where(r => r.Type == AttendanceRequestType.OnDuty).GroupBy(r => (r.EmployeeId, r.Date)).ToDictionary(g => g.Key, g => g.First()),
            LateSittings = reqs.Where(r => r.Type == AttendanceRequestType.LateSitting).ToList()
        };
    }

    public DayFact Fact(OpsEmp e, DateOnly d, Clock clock)
    {
        var shift = Book.For(e.Id, d);
        Recs.TryGetValue((e.Id, d), out var rec);
        var counted = d >= e.Joined && (e.Exit is null || d <= e.Exit) && (d < Today || (d == Today && rec is not null));
        var leave = Leaves.TryGetValue(e.Id, out var ls) ? ls.FirstOrDefault(l => l.From <= d && l.To >= d) : null;
        int? inMin = rec?.ClockIn is { } ci ? ShiftBook.MinutesOf(clock, d, ci) : null;
        int? outMin = rec?.ClockOut is { } co ? ShiftBook.MinutesOf(clock, d, co) : null;
        var start = ShiftBook.StartMin(shift);
        var lateBy = inMin is { } im && im > start + shift.GraceMinutes ? im - start : 0;
        // A first-half leave or a late-arrival permission explains a late start.
        if (lateBy > 0 && leave is { Half: HalfDaySession.FirstHalf }) lateBy = 0;
        return new DayFact
        {
            Date = d, Shift = shift, Counted = counted, WeekOff = Book.IsWeekOff(e.Id, d), Holiday = Book.IsHoliday(d), Rec = rec, Leave = leave,
            OnDuty = OnDuty.GetValueOrDefault((e.Id, d)), InMin = inMin, OutMin = outMin, LateBy = lateBy,
            Waived = lateBy > 0 && Waivers.Contains((e.Id, d)), PermissionMinutes = Permission.GetValueOrDefault((e.Id, d))
        };
    }

    public IEnumerable<DayFact> Facts(OpsEmp e, Clock clock)
    {
        for (var d = From; d <= To; d = d.AddDays(1)) yield return Fact(e, d, clock);
    }
}

/// <summary>Late rule: every 3 un-waived late arrivals in a calendar month = 0.5 day "late leave"; the remainder is residual.</summary>
public static class LateRule
{
    public record Result(int Late, int Waived, decimal LateLeave, int Residual);

    public static Result Compute(IEnumerable<DayFact> facts)
    {
        int late = 0, waived = 0, residual = 0;
        decimal leave = 0;
        foreach (var month in facts.Where(f => f.Counted && f.Late).GroupBy(f => (f.Date.Year, f.Date.Month)))
        {
            var l = month.Count();
            var w = month.Count(f => f.Waived);
            late += l; waived += w;
            var counted = l - w;
            leave += counted / 3 * 0.5m;
            residual += counted % 3;
        }
        return new Result(late, waived, leave, residual);
    }
}
