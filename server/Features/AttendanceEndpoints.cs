using Hrms.Api.Common;
using Hrms.Api.Data;
using Microsoft.EntityFrameworkCore;

namespace Hrms.Api.Features;

public static class AttendanceEndpoints
{
    public record ClockRequest(WorkMode? WorkMode, string? Notes);
    public record DayDto(DateOnly Date, string Status, DateTime? ClockIn, DateTime? ClockOut, int WorkedMinutes, string? WorkMode, string? Notes, string? HolidayName, string? LeaveType);
    public record TodayDto(DateOnly Date, DateTime? ClockIn, DateTime? ClockOut, int WorkedMinutes, string? Status, string? WorkMode,
        string ShiftStart, string ShiftEnd, bool IsWorkingDay, string? HolidayName, string? OnLeave);
    public record MonthSummary(int Present, int Late, int HalfDay, int Absent, int Leave, int Holidays, int WorkingDays, int TotalWorkedMinutes, int AvgWorkedMinutes);
    public record CorrectionRequest(DateOnly Date, TimeOnly? ClockIn, TimeOnly? ClockOut, AttendanceStatus Status, string? Notes);

    public static void MapAttendance(this IEndpointRouteBuilder app)
    {
        var g = app.MapGroup("/api/attendance").WithTags("Attendance").RequireAuthorization();

        g.MapGet("/today", async (HrmsDbContext db, CurrentUser me, Clock clock, CompanyOptions co, WorkCalendar cal, CancellationToken ct) =>
        {
            var today = clock.Today;
            var rec = await db.Attendance.AsNoTracking().FirstOrDefaultAsync(a => a.EmployeeId == me.EmployeeId && a.Date == today, ct);
            var holiday = await db.Holidays.AsNoTracking().Where(h => h.Date == today && !h.IsOptional).Select(h => h.Name).FirstOrDefaultAsync(ct);
            var leave = await db.LeaveRequests.AsNoTracking().Where(l => l.EmployeeId == me.EmployeeId && l.Status == RequestStatus.Approved && l.FromDate <= today && l.ToDate >= today)
                .Select(l => l.LeaveType!.Name).FirstOrDefaultAsync(ct);
            var worked = rec?.ClockIn is { } i ? (int)((rec.ClockOut ?? clock.UtcNow) - i).TotalMinutes : 0;
            return Results.Ok(new TodayDto(today, rec?.ClockIn, rec?.ClockOut, Math.Max(0, worked), rec?.Status.ToString(), rec?.WorkMode.ToString(),
                co.ShiftStart.ToString("HH:mm"), co.ShiftEnd.ToString("HH:mm"), !cal.IsWeekend(today) && holiday is null, holiday, leave));
        });

        g.MapPost("/clock-in", async (ClockRequest req, HrmsDbContext db, CurrentUser me, Clock clock, CompanyOptions co, CancellationToken ct) =>
        {
            var today = clock.Today;
            var rec = await db.Attendance.FirstOrDefaultAsync(a => a.EmployeeId == me.EmployeeId && a.Date == today, ct);
            if (rec?.ClockIn is not null) return ApiErrors.Problem("You have already clocked in today.", 409);

            var empMode = await db.Employees.Where(e => e.Id == me.EmployeeId).Select(e => e.WorkMode).FirstAsync(ct);
            var late = TimeOnly.FromDateTime(clock.LocalNow) > co.ShiftStart.AddMinutes(co.GraceMinutes);
            rec ??= db.Attendance.Add(new AttendanceRecord { EmployeeId = me.EmployeeId, Date = today }).Entity;
            rec.ClockIn = clock.UtcNow;
            rec.WorkMode = req.WorkMode ?? (empMode == WorkMode.Hybrid ? WorkMode.Office : empMode);
            rec.Status = late ? AttendanceStatus.Late : AttendanceStatus.Present;
            rec.Notes = req.Notes;
            await db.SaveChangesAsync(ct);
            return Results.Ok(new { rec.ClockIn, Status = rec.Status.ToString() });
        });

        g.MapPost("/clock-out", async (ClockRequest req, HrmsDbContext db, CurrentUser me, Clock clock, CompanyOptions co, CancellationToken ct) =>
        {
            var today = clock.Today;
            var rec = await db.Attendance.FirstOrDefaultAsync(a => a.EmployeeId == me.EmployeeId && a.Date == today, ct);
            if (rec?.ClockIn is null) return ApiErrors.Problem("Clock in first.", 409);
            if (rec.ClockOut is not null) return ApiErrors.Problem("You have already clocked out today.", 409);
            rec.ClockOut = clock.UtcNow;
            if (rec.WorkedMinutes < co.HalfDayMinutes) rec.Status = AttendanceStatus.HalfDay;
            if (!string.IsNullOrWhiteSpace(req.Notes)) rec.Notes = req.Notes;
            await db.SaveChangesAsync(ct);
            return Results.Ok(new { rec.ClockOut, rec.WorkedMinutes, Status = rec.Status.ToString() });
        });

        // Month view for self, or for someone the caller may view.
        g.MapGet("/month", async (int year, int month, int? employeeId, HrmsDbContext db, CurrentUser me, AccessPolicy access,
            WorkCalendar cal, Clock clock, CancellationToken ct) =>
        {
            var empId = employeeId ?? me.EmployeeId;
            if (!await access.CanViewEmployeeAsync(empId, ct)) return ApiErrors.Forbidden();
            if (month is < 1 or > 12) return ApiErrors.Validation("month", "Invalid month.");
            var from = new DateOnly(year, month, 1);
            var to = from.AddMonths(1).AddDays(-1);
            var days = await BuildDaysAsync(db, cal, clock, empId, from, to, ct);
            var working = days.Count(d => d.Status is not ("Weekend" or "Holiday" or "Upcoming"));
            var workedDays = days.Where(d => d.WorkedMinutes > 0).ToList();
            var summary = new MonthSummary(
                days.Count(d => d.Status == "Present"), days.Count(d => d.Status == "Late"), days.Count(d => d.Status == "HalfDay"),
                days.Count(d => d.Status == "Absent"), days.Count(d => d.Status == "OnLeave"), days.Count(d => d.Status == "Holiday"),
                working, workedDays.Sum(d => d.WorkedMinutes), workedDays.Count == 0 ? 0 : (int)workedDays.Average(d => d.WorkedMinutes));
            return Results.Ok(new { days, summary });
        });

        // Who is in today — team (manager) or whole company (HR).
        g.MapGet("/board", async (DateOnly? date, int? departmentId, HrmsDbContext db, AccessPolicy access, Clock clock, CancellationToken ct) =>
        {
            var d = date ?? clock.Today;
            var scope = await access.ApprovableEmployeeIdsAsync(ct);
            var emps = db.Employees.AsNoTracking().Where(e => e.Status != EmployeeStatus.Exited && e.DateOfJoining <= d);
            if (scope is not null) emps = emps.Where(e => scope.Contains(e.Id));
            if (departmentId is not null) emps = emps.Where(e => e.DepartmentId == departmentId);

            var rows = await emps.OrderBy(e => e.FirstName).Select(e => new
            {
                e.Id, e.EmployeeCode, Name = e.FirstName + " " + e.LastName, Department = e.Department!.Name, Designation = e.Designation!.Title,
                Rec = db.Attendance.Where(a => a.EmployeeId == e.Id && a.Date == d).Select(a => new { a.ClockIn, a.ClockOut, a.Status, a.WorkMode }).FirstOrDefault(),
                Leave = db.LeaveRequests.Where(l => l.EmployeeId == e.Id && l.Status == RequestStatus.Approved && l.FromDate <= d && l.ToDate >= d).Select(l => l.LeaveType!.Name).FirstOrDefault()
            }).ToListAsync(ct);

            var list = rows.Select(r => new
            {
                r.Id, r.EmployeeCode, r.Name, r.Department, r.Designation,
                r.Rec?.ClockIn, r.Rec?.ClockOut,
                WorkMode = r.Rec?.WorkMode.ToString(),
                Status = r.Rec is not null ? r.Rec.Status.ToString() : r.Leave is not null ? "OnLeave" : (d < clock.Today ? "Absent" : "NotIn"),
                LeaveType = r.Leave
            }).ToList();
            return Results.Ok(new
            {
                date = d,
                total = list.Count,
                present = list.Count(x => x.Status is "Present" or "Late" or "HalfDay"),
                late = list.Count(x => x.Status == "Late"),
                onLeave = list.Count(x => x.Status == "OnLeave"),
                remote = list.Count(x => x.WorkMode == "Remote"),
                notIn = list.Count(x => x.Status is "NotIn" or "Absent"),
                rows = list
            });
        }).RequireAuthorization(Policies.Manager);

        // HR correction of an attendance day (audited).
        g.MapPut("/{employeeId:int}", async (int employeeId, CorrectionRequest r, HrmsDbContext db, Clock clock, Audit audit, CancellationToken ct) =>
        {
            if (r.Date > clock.Today) return ApiErrors.Validation("date", "Cannot correct a future date.");
            var rec = await db.Attendance.FirstOrDefaultAsync(a => a.EmployeeId == employeeId && a.Date == r.Date, ct)
                      ?? db.Attendance.Add(new AttendanceRecord { EmployeeId = employeeId, Date = r.Date }).Entity;
            rec.ClockIn = r.ClockIn is { } i ? clock.ToUtc(r.Date, i) : null;
            rec.ClockOut = r.ClockOut is { } o ? clock.ToUtc(r.Date, o) : null;
            if (rec.ClockIn is not null && rec.ClockOut is not null && rec.ClockOut < rec.ClockIn) return ApiErrors.Validation("clockOut", "Clock-out must be after clock-in.");
            rec.Status = r.Status;
            rec.Notes = r.Notes;
            audit.Log("Correct", "Attendance", employeeId, $"{r.Date:yyyy-MM-dd} {r.Status} {r.ClockIn}-{r.ClockOut}");
            audit.Notify(employeeId, "Attendance updated", $"HR updated your attendance for {r.Date:dd MMM yyyy}.", "/attendance");
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        }).RequireAuthorization(Policies.Hr);

        g.MapGet("/export", async (int year, int month, HrmsDbContext db, WorkCalendar cal, Clock clock, Audit audit, CancellationToken ct) =>
        {
            var from = new DateOnly(year, month, 1);
            var to = from.AddMonths(1).AddDays(-1);
            var emps = await db.Employees.AsNoTracking().Where(e => e.Status != EmployeeStatus.Exited).OrderBy(e => e.EmployeeCode)
                .Select(e => new { e.Id, e.EmployeeCode, Name = e.FirstName + " " + e.LastName, Dept = e.Department!.Name }).ToListAsync(ct);
            var sb = new System.Text.StringBuilder("Code,Name,Department,Present,Late,HalfDay,Absent,Leave,WorkingDays,HoursWorked\n");
            foreach (var e in emps)
            {
                var days = await BuildDaysAsync(db, cal, clock, e.Id, from, to, ct);
                sb.AppendLine(string.Join(',', new object[]
                {
                    e.EmployeeCode, e.Name, e.Dept, days.Count(d => d.Status == "Present"), days.Count(d => d.Status == "Late"),
                    days.Count(d => d.Status == "HalfDay"), days.Count(d => d.Status == "Absent"), days.Count(d => d.Status == "OnLeave"),
                    days.Count(d => d.Status is not ("Weekend" or "Holiday" or "Upcoming")), Math.Round(days.Sum(d => d.WorkedMinutes) / 60.0, 1)
                }.Select(EmployeeEndpoints.Csv)));
            }
            audit.Log("Export", "Attendance", null, $"{year}-{month:D2}");
            await db.SaveChangesAsync(ct);
            return Results.File(System.Text.Encoding.UTF8.GetBytes(sb.ToString()), "text/csv", $"attendance-{year}-{month:D2}.csv");
        }).RequireAuthorization(Policies.Hr);
    }

    public static async Task<List<DayDto>> BuildDaysAsync(HrmsDbContext db, WorkCalendar cal, Clock clock, int empId, DateOnly from, DateOnly to, CancellationToken ct)
    {
        var records = await db.Attendance.AsNoTracking().Where(a => a.EmployeeId == empId && a.Date >= from && a.Date <= to).ToDictionaryAsync(a => a.Date, ct);
        var holidays = await db.Holidays.AsNoTracking().Where(h => !h.IsOptional && h.Date >= from && h.Date <= to).ToDictionaryAsync(h => h.Date, h => h.Name, ct);
        var leaves = await db.LeaveRequests.AsNoTracking()
            .Where(l => l.EmployeeId == empId && l.Status == RequestStatus.Approved && l.FromDate <= to && l.ToDate >= from)
            .Select(l => new { l.FromDate, l.ToDate, Type = l.LeaveType!.Name }).ToListAsync(ct);
        var joined = await db.Employees.Where(e => e.Id == empId).Select(e => e.DateOfJoining).FirstAsync(ct);
        var today = clock.Today;

        var list = new List<DayDto>();
        for (var d = from; d <= to; d = d.AddDays(1))
        {
            records.TryGetValue(d, out var r);
            holidays.TryGetValue(d, out var hol);
            var leave = leaves.FirstOrDefault(l => l.FromDate <= d && l.ToDate >= d)?.Type;
            string status;
            if (r is not null) status = r.Status.ToString();
            else if (cal.IsWeekend(d)) status = "Weekend";
            else if (hol is not null) status = "Holiday";
            else if (leave is not null) status = "OnLeave";
            else if (d >= today || d < joined) status = "Upcoming"; // future, today-not-yet-in, or before joining: not counted
            else status = "Absent";
            list.Add(new DayDto(d, status, r?.ClockIn, r?.ClockOut, r?.WorkedMinutes ?? 0, r?.WorkMode.ToString(), r?.Notes, hol, leave));
        }
        return list;
    }
}
