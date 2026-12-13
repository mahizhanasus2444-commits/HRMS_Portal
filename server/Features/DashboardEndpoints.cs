using Hrms.Api.Common;
using Hrms.Api.Data;
using Microsoft.EntityFrameworkCore;

namespace Hrms.Api.Features;

public static class DashboardEndpoints
{
    public static void MapDashboard(this IEndpointRouteBuilder app)
    {
        app.MapGet("/api/dashboard", async (HrmsDbContext db, CurrentUser me, AccessPolicy access, Clock clock, WorkCalendar cal, CompanyOptions co, CancellationToken ct) =>
        {
            var today = clock.Today;
            var ws = Clock.WeekStart(today);

            // ---- Personal ----
            var att = await db.Attendance.AsNoTracking().FirstOrDefaultAsync(a => a.EmployeeId == me.EmployeeId && a.Date == today, ct);
            var balances = await LeaveEndpoints.BalancesAsync(db, me.EmployeeId, today.Year, ct);
            var weekHours = await db.TimesheetEntries.Where(e => e.Week!.EmployeeId == me.EmployeeId && e.Week.WeekStart == ws).SumAsync(e => (decimal?)e.Hours, ct) ?? 0;
            var tsStatus = await db.TimesheetWeeks.Where(w => w.EmployeeId == me.EmployeeId && w.WeekStart == ws).Select(w => w.Status.ToString()).FirstOrDefaultAsync(ct) ?? "Draft";
            var myPending = await db.LeaveRequests.CountAsync(l => l.EmployeeId == me.EmployeeId && l.Status == RequestStatus.Pending, ct)
                            + await db.PermissionRequests.CountAsync(p => p.EmployeeId == me.EmployeeId && p.Status == RequestStatus.Pending, ct);
            var permUsed = await db.PermissionRequests.Where(p => p.EmployeeId == me.EmployeeId && p.Date.Year == today.Year && p.Date.Month == today.Month
                && p.Type != PermissionType.Official && (p.Status == RequestStatus.Approved || p.Status == RequestStatus.Pending)).SumAsync(p => (int?)p.Minutes, ct) ?? 0;
            var monthStart = new DateOnly(today.Year, today.Month, 1);
            var monthDays = await AttendanceEndpoints.BuildDaysAsync(db, cal, clock, me.EmployeeId, monthStart, today, ct);
            var counted = monthDays.Where(d => d.Status is "Present" or "Late" or "HalfDay" or "Absent").ToList();
            var myAttendanceRate = counted.Count == 0 ? 100 : Math.Round(100.0 * counted.Count(d => d.Status != "Absent") / counted.Count);

            // ---- Organisation (visible to everyone, lightweight) ----
            var active = db.Employees.AsNoTracking().Where(e => e.Status != EmployeeStatus.Exited);
            var onLeaveToday = await db.LeaveRequests.AsNoTracking()
                .Where(l => l.Status == RequestStatus.Approved && l.FromDate <= today && l.ToDate >= today)
                .Select(l => new { l.EmployeeId, Name = l.Employee!.FirstName + " " + l.Employee.LastName, LeaveType = l.LeaveType!.Name, l.ToDate, HalfDay = l.HalfDay.ToString() })
                .Take(30).ToListAsync(ct);
            var holidays = await db.Holidays.AsNoTracking().Where(h => h.Date >= today).OrderBy(h => h.Date).Take(4).ToListAsync(ct);
            var people = await active.Select(e => new { e.Id, Name = e.FirstName + " " + e.LastName, e.DateOfBirth, e.DateOfJoining, Designation = e.Designation!.Title, Department = e.Department!.Name }).ToListAsync(ct);
            var horizon = today.AddDays(30);
            DateOnly Next(DateOnly d)
            {
                var day = Math.Min(d.Day, DateTime.DaysInMonth(today.Year, d.Month));
                var n = new DateOnly(today.Year, d.Month, day);
                return n < today ? n.AddYears(1) : n;
            }
            var birthdays = people.Where(p => p.DateOfBirth is not null).Select(p => new { p.Id, p.Name, p.Department, Date = Next(p.DateOfBirth!.Value) })
                .Where(x => x.Date <= horizon).OrderBy(x => x.Date).Take(8).ToList();
            var anniversaries = people.Where(p => p.DateOfJoining.Year < today.Year).Select(p => new { p.Id, p.Name, p.Department, Date = Next(p.DateOfJoining), Years = Next(p.DateOfJoining).Year - p.DateOfJoining.Year })
                .Where(x => x.Date <= horizon).OrderBy(x => x.Date).Take(8).ToList();
            var newJoiners = people.Where(p => p.DateOfJoining > today.AddDays(-45) && p.DateOfJoining <= today).OrderByDescending(p => p.DateOfJoining)
                .Select(p => new { p.Id, p.Name, p.Designation, p.Department, p.DateOfJoining }).Take(6).ToList();
            var announcements = await db.Announcements.AsNoTracking().OrderByDescending(a => a.Pinned).ThenByDescending(a => a.CreatedAt).Take(4)
                .Select(a => new { a.Id, a.Title, a.Body, a.Category, a.Pinned, a.CreatedAt, Author = a.CreatedBy!.FirstName + " " + a.CreatedBy.LastName }).ToListAsync(ct);

            // ---- Team / company insights for managers and HR ----
            return Results.Ok(new
            {
                today,
                company = co.Name,
                me = new
                {
                    clockIn = att?.ClockIn, clockOut = att?.ClockOut, status = att?.Status.ToString(),
                    balances = balances.Where(b => !b.Unlimited).Select(b => new { b.Name, b.Code, b.Color, b.Available, Total = b.Allocated + b.CarriedForward, b.Used, b.Pending }),
                    weekHours, timesheetStatus = tsStatus, pendingRequests = myPending,
                    permissionUsedMinutes = permUsed, permissionLimitMinutes = co.MonthlyPermissionMinutes,
                    attendanceRate = myAttendanceRate
                },
                onLeaveToday, holidays, birthdays, anniversaries, newJoiners, announcements
            });
        }).WithTags("Dashboard").RequireAuthorization();

        // Team / company insights: separate endpoint so the browser loads it in parallel with the personal dashboard.
        app.MapGet("/api/dashboard/team", async (HrmsDbContext db, CurrentUser me, AccessPolicy access, Clock clock, WorkCalendar cal, CancellationToken ct) =>
        {
            var today = clock.Today;
            var active = db.Employees.AsNoTracking().Where(e => e.Status != EmployeeStatus.Exited);
            var scope = await access.ApprovableEmployeeIdsAsync(ct);
            var teamEmps = active.Where(e => e.DateOfJoining <= today);
            if (scope is not null) teamEmps = teamEmps.Where(e => scope.Contains(e.Id));
            var teamIds = await teamEmps.Select(e => e.Id).ToListAsync(ct);

            var todayRecs = await db.Attendance.AsNoTracking().Where(a => a.Date == today && teamIds.Contains(a.EmployeeId)).ToListAsync(ct);
            var leaveIds = await db.LeaveRequests.Where(l => l.Status == RequestStatus.Approved && l.FromDate <= today && l.ToDate >= today
                    && teamIds.Contains(l.EmployeeId) && !db.Attendance.Any(a => a.EmployeeId == l.EmployeeId && a.Date == today))
                .Select(l => l.EmployeeId).Distinct().CountAsync(ct);

            var trendFrom = today.AddDays(-30);
            var hol = await cal.HolidaysAsync(trendFrom, today, ct);
            var trendRaw = await db.Attendance.AsNoTracking().Where(a => a.Date >= trendFrom && a.Date < today && teamIds.Contains(a.EmployeeId))
                .GroupBy(a => a.Date).Select(g => new { Date = g.Key, Present = g.Count(), Late = g.Count(x => x.Status == AttendanceStatus.Late), Remote = g.Count(x => x.WorkMode == WorkMode.Remote) })
                .ToListAsync(ct);
            var trend = trendRaw.Where(t => !cal.IsWeekend(t.Date) && !hol.Contains(t.Date)).OrderBy(t => t.Date).TakeLast(14)
                .Select(t => new { t.Date, t.Present, t.Late, t.Remote, Rate = teamIds.Count == 0 ? 0 : Math.Round(100.0 * t.Present / teamIds.Count, 1) }).ToList();

            var byDept = await teamEmps.GroupBy(e => e.Department!.Name).Select(g => new { Department = g.Key, Count = g.Count() }).OrderByDescending(x => x.Count).ToListAsync(ct);
            var leaveByType = await db.LeaveRequests.AsNoTracking().Where(l => l.Status == RequestStatus.Approved && l.FromDate.Year == today.Year && teamIds.Contains(l.EmployeeId))
                .GroupBy(l => new { l.LeaveType!.Name, l.LeaveType.Color }).Select(g => new { g.Key.Name, g.Key.Color, Days = g.Sum(x => x.Days) }).ToListAsync(ct);

            var approvable = scope;
            var pendingLeave = await db.LeaveRequests.CountAsync(l => l.Status == RequestStatus.Pending && l.EmployeeId != me.EmployeeId && (approvable == null || approvable.Contains(l.EmployeeId)), ct);
            var pendingPerm = await db.PermissionRequests.CountAsync(p => p.Status == RequestStatus.Pending && p.EmployeeId != me.EmployeeId && (approvable == null || approvable.Contains(p.EmployeeId)), ct);
            var pendingTs = await db.TimesheetWeeks.CountAsync(w => w.Status == TimesheetStatus.Submitted && w.EmployeeId != me.EmployeeId && (approvable == null || approvable.Contains(w.EmployeeId)), ct);

            var team = new
            {
                scope = me.IsHr ? "Company" : "My team",
                headcount = teamIds.Count,
                presentToday = todayRecs.Count,
                lateToday = todayRecs.Count(r => r.Status == AttendanceStatus.Late),
                remoteToday = todayRecs.Count(r => r.WorkMode == WorkMode.Remote),
                onLeaveToday = leaveIds,
                notInYet = Math.Max(0, teamIds.Count - todayRecs.Count - leaveIds),
                pending = new { leave = pendingLeave, permissions = pendingPerm, timesheets = pendingTs, total = pendingLeave + pendingPerm + pendingTs },
                attendanceTrend = trend,
                headcountByDepartment = byDept,
                leaveByType
            };
            return Results.Ok(team);
        }).WithTags("Dashboard").RequireAuthorization(Policies.Manager);

        // ---------- HR analytics ----------
        app.MapGet("/api/reports/hr", async (HrmsDbContext db, Clock clock, CancellationToken ct) =>
        {
            var today = clock.Today;
            var all = await db.Employees.AsNoTracking().Select(e => new
            {
                e.Id, e.Gender, e.Status, e.EmploymentType, e.WorkMode, e.DateOfJoining, e.DateOfExit, Department = e.Department!.Name, e.DepartmentId
            }).ToListAsync(ct);
            var active = all.Where(e => e.Status != EmployeeStatus.Exited).ToList();

            var months = Enumerable.Range(0, 12).Select(i => new DateOnly(today.Year, today.Month, 1).AddMonths(-11 + i)).ToList();
            var movement = months.Select(m =>
            {
                var end = m.AddMonths(1).AddDays(-1);
                return new
                {
                    Month = m.ToString("MMM yy"),
                    Joiners = all.Count(e => e.DateOfJoining >= m && e.DateOfJoining <= end),
                    Exits = all.Count(e => e.DateOfExit >= m && e.DateOfExit <= end),
                    Headcount = all.Count(e => e.DateOfJoining <= end && (e.DateOfExit == null || e.DateOfExit > end))
                };
            }).ToList();
            var yearStart = today.AddYears(-1);
            var exits12 = all.Count(e => e.DateOfExit > yearStart && e.DateOfExit <= today);
            var avgHeadcount = movement.Average(m => m.Headcount);
            var tenureYears = active.Count == 0 ? 0 : Math.Round(active.Average(e => (today.DayNumber - e.DateOfJoining.DayNumber) / 365.25), 1);

            var from30 = today.AddDays(-30);
            var att = await db.Attendance.AsNoTracking().Where(a => a.Date >= from30 && a.Date < today)
                .GroupBy(a => a.Employee!.Department!.Name)
                .Select(g => new { Department = g.Key, Days = g.Count(), Late = g.Count(a => a.Status == AttendanceStatus.Late), Minutes = g.Sum(a => (double?)EF.Functions.DateDiffMinute(a.ClockIn, a.ClockOut)) ?? 0 })
                .ToListAsync(ct);
            var leaveUsage = await db.LeaveRequests.AsNoTracking().Where(l => l.Status == RequestStatus.Approved && l.FromDate.Year == today.Year)
                .GroupBy(l => new { l.FromDate.Month, Type = l.LeaveType!.Name, l.LeaveType.Color })
                .Select(g => new { g.Key.Month, g.Key.Type, g.Key.Color, Days = g.Sum(x => x.Days) }).ToListAsync(ct);

            return Results.Ok(new
            {
                headcount = active.Count,
                exitsLast12Months = exits12,
                attritionRate = avgHeadcount == 0 ? 0 : Math.Round(100 * exits12 / avgHeadcount, 1),
                averageTenureYears = tenureYears,
                onProbation = active.Count(e => e.Status == EmployeeStatus.Probation),
                onNotice = active.Count(e => e.Status == EmployeeStatus.OnNotice),
                byDepartment = active.GroupBy(e => e.Department).Select(g => new { Name = g.Key, Count = g.Count() }).OrderByDescending(x => x.Count),
                byGender = active.GroupBy(e => e.Gender).Select(g => new { Name = g.Key.ToString(), Count = g.Count() }),
                byEmploymentType = active.GroupBy(e => e.EmploymentType).Select(g => new { Name = g.Key.ToString(), Count = g.Count() }),
                byWorkMode = active.GroupBy(e => e.WorkMode).Select(g => new { Name = g.Key.ToString(), Count = g.Count() }),
                movement,
                attendanceByDepartment = att.Select(a => new
                {
                    a.Department,
                    LateRate = a.Days == 0 ? 0 : Math.Round(100.0 * a.Late / a.Days, 1),
                    AvgHours = a.Days == 0 ? 0 : Math.Round(a.Minutes / a.Days / 60.0, 1)
                }).OrderBy(a => a.Department),
                leaveUsage
            });
        }).WithTags("Reports").RequireAuthorization(Policies.Hr);

        // ---------- Approvals summary + notifications ----------
        app.MapGet("/api/approvals/summary", async (HrmsDbContext db, AccessPolicy access, CurrentUser me, CancellationToken ct) =>
        {
            if (!me.IsManagerOrAbove) return Results.Ok(new { leave = 0, permissions = 0, timesheets = 0, attendance = 0, total = 0 });
            var scope = await access.ApprovableEmployeeIdsAsync(ct);
            var l = await db.LeaveRequests.CountAsync(x => x.Status == RequestStatus.Pending && x.EmployeeId != me.EmployeeId && (scope == null || scope.Contains(x.EmployeeId)), ct);
            var p = await db.PermissionRequests.CountAsync(x => x.Status == RequestStatus.Pending && x.EmployeeId != me.EmployeeId && (scope == null || scope.Contains(x.EmployeeId)), ct);
            var t = await db.TimesheetWeeks.CountAsync(x => x.Status == TimesheetStatus.Submitted && x.EmployeeId != me.EmployeeId && (scope == null || scope.Contains(x.EmployeeId)), ct);
            var att = await db.Set<AttendanceRequest>().CountAsync(x => x.Status == RequestStatus.Pending && x.EmployeeId != me.EmployeeId && (scope == null || scope.Contains(x.EmployeeId)), ct);
            return Results.Ok(new { leave = l, permissions = p, timesheets = t, attendance = att, total = l + p + t + att });
        }).WithTags("Approvals").RequireAuthorization();

        var n = app.MapGroup("/api/notifications").WithTags("Notifications").RequireAuthorization();
        n.MapGet("/", async (HrmsDbContext db, CurrentUser me, int take = 20, CancellationToken ct = default) =>
        {
            var items = await db.Notifications.AsNoTracking().Where(x => x.EmployeeId == me.EmployeeId).OrderByDescending(x => x.Id).Take(Math.Clamp(take, 1, 100)).ToListAsync(ct);
            var unread = await db.Notifications.CountAsync(x => x.EmployeeId == me.EmployeeId && !x.IsRead, ct);
            return Results.Ok(new { items, unread });
        });
        n.MapPost("/{id:long}/read", async (long id, HrmsDbContext db, CurrentUser me, CancellationToken ct) =>
        {
            await db.Notifications.Where(x => x.Id == id && x.EmployeeId == me.EmployeeId).ExecuteUpdateAsync(s => s.SetProperty(x => x.IsRead, true), ct);
            return Results.NoContent();
        });
        n.MapPost("/read-all", async (HrmsDbContext db, CurrentUser me, CancellationToken ct) =>
        {
            await db.Notifications.Where(x => x.EmployeeId == me.EmployeeId && !x.IsRead).ExecuteUpdateAsync(s => s.SetProperty(x => x.IsRead, true), ct);
            return Results.NoContent();
        });
    }
}
