using Hrms.Api.Common;
using Microsoft.EntityFrameworkCore;

namespace Hrms.Api.Data;

/// <summary>Demo data for shifts, roster, week-off overrides, attendance requests and late waivers. Idempotent and deterministic.</summary>
public static class AttendanceOpsSeed
{
    public static async Task SeedAsync(HrmsDbContext db, Clock clock, CancellationToken ct = default)
    {
        if (await db.Set<Shift>().AnyAsync(ct)) return;
        if (!await db.Employees.AnyAsync(ct)) return;

        var co = new CompanyOptions();
        var rnd = new Random(4711);
        var today = clock.Today;

        // ---- Shifts ----
        var general = new Shift { Name = "General", Code = "GEN", StartTime = new(9, 30), EndTime = new(18, 30), GraceMinutes = 15, BreakMinutes = 60, Color = "#6366f1", IsDefault = true };
        var early = new Shift { Name = "Early", Code = "EARLY", StartTime = new(7, 0), EndTime = new(16, 0), GraceMinutes = 10, BreakMinutes = 60, Color = "#0ea5e9" };
        var late = new Shift { Name = "Late", Code = "LATE", StartTime = new(13, 0), EndTime = new(22, 0), GraceMinutes = 15, BreakMinutes = 60, Color = "#f59e0b" };
        var night = new Shift { Name = "Night", Code = "NIGHT", StartTime = new(21, 0), EndTime = new(6, 0), GraceMinutes = 15, BreakMinutes = 45, Color = "#8b5cf6" };
        var support = new Shift { Name = "Support (inactive)", Code = "SUP", StartTime = new(11, 0), EndTime = new(20, 0), GraceMinutes = 15, BreakMinutes = 60, Color = "#14b8a6", IsActive = false };
        db.AddRange(general, early, late, night, support);
        await db.SaveChangesAsync(ct);

        var hrId = await db.Users.Where(u => u.Role == Role.HR && u.IsActive).OrderBy(u => u.Id).Select(u => (int?)u.EmployeeId).FirstOrDefaultAsync(ct)
                   ?? await db.Users.Where(u => u.Role == Role.Admin).Select(u => u.EmployeeId).FirstAsync(ct);
        var emps = await db.Employees.AsNoTracking().Where(e => e.Status != EmployeeStatus.Exited && e.DateOfJoining <= today)
            .OrderBy(e => e.Id).Select(e => new { e.Id, e.ManagerId, e.DepartmentId }).ToListAsync(ct);
        if (emps.Count == 0) return;

        // ---- Roster: ~25% of employees, this month + next ----
        var monthStart = new DateOnly(today.Year, today.Month, 1);
        var nextMonthEnd = monthStart.AddMonths(2).AddDays(-1);
        var delta = ((int)DayOfWeek.Monday - (int)today.DayOfWeek + 7) % 7;
        var nextMonday = today.AddDays(delta == 0 ? 7 : delta);
        var rostered = emps.Where(e => e.Id != hrId).OrderBy(_ => rnd.Next()).Take(Math.Max(4, emps.Count / 4)).ToList();
        var i = 0;
        foreach (var e in rostered)
        {
            // Past part of the month stays on General (matches recorded punches), rotation starts next Monday.
            db.Add(new ShiftAssignment { EmployeeId = e.Id, ShiftId = general.Id, FromDate = monthStart, ToDate = nextMonday.AddDays(-1), CreatedById = hrId, CreatedAt = DateTime.UtcNow.AddDays(-12) });
            var first = (i % 5) switch { 0 or 1 => early, 2 or 3 => late, _ => general };
            var second = first == early ? late : first == late ? early : (i % 10 == 4 ? night : general);
            var mid = nextMonday.AddDays(14);
            db.Add(new ShiftAssignment { EmployeeId = e.Id, ShiftId = first.Id, FromDate = nextMonday, ToDate = mid.AddDays(-1), CreatedById = hrId, CreatedAt = DateTime.UtcNow.AddDays(-5) });
            db.Add(new ShiftAssignment { EmployeeId = e.Id, ShiftId = second.Id, FromDate = mid, ToDate = nextMonthEnd, CreatedById = hrId, CreatedAt = DateTime.UtcNow.AddDays(-5) });
            i++;
        }

        // ---- Week-off overrides: rotating Saturday for a support group (future dates only) ----
        var saturdays = new List<DateOnly>();
        for (var d = today.AddDays(1); d <= nextMonthEnd; d = d.AddDays(1)) if (d.DayOfWeek == DayOfWeek.Saturday) saturdays.Add(d);
        var rotation = rostered.Take(8).ToList();
        for (var k = 0; k < rotation.Count; k++)
        {
            var sat = saturdays.Count == 0 ? (DateOnly?)null : saturdays[k % saturdays.Count];
            if (sat is null) break;
            db.Add(new WeekOffOverride { EmployeeId = rotation[k].Id, Date = sat.Value, Mode = WeekOffMode.Working, Reason = "Rotating Saturday support", CreatedById = hrId });
            db.Add(new WeekOffOverride { EmployeeId = rotation[k].Id, Date = sat.Value.AddDays(4), Mode = WeekOffMode.WeekOff, Reason = "Comp week-off for Saturday support", CreatedById = hrId });
        }
        await db.SaveChangesAsync(ct);

        // ---- Attendance requests over the last 6 weeks ----
        var from = today.AddDays(-42);
        var withMgr = emps.Where(e => e.ManagerId != null).Select(e => e.Id).ToList();
        var mgrOf = emps.ToDictionary(e => e.Id, e => e.ManagerId);
        var recs = await db.Attendance.Where(a => a.Date >= from && a.Date < today && withMgr.Contains(a.EmployeeId) && a.ClockIn != null && a.ClockOut != null)
            .OrderBy(a => a.Id).ToListAsync(ct);
        var used = new HashSet<(int, DateOnly)>();
        int Local(DateOnly d, DateTime utc) => (int)(clock.ToLocal(utc) - d.ToDateTime(TimeOnly.MinValue)).TotalMinutes;
        TimeOnly T(int minutes) => new(Math.Clamp(minutes / 60, 0, 23), Math.Clamp(minutes % 60, 0, 59));

        RequestStatus StatusFor(DateOnly d, int salt)
        {
            var age = today.DayNumber - d.DayNumber;
            if (age <= 6) return salt % 5 == 0 ? RequestStatus.Approved : RequestStatus.Pending;
            return (salt % 9) switch { 0 => RequestStatus.Rejected, 1 => RequestStatus.Cancelled, 2 when age < 14 => RequestStatus.Pending, _ => RequestStatus.Approved };
        }

        var created = new List<AttendanceRequest>();
        AttendanceRequest New(AttendanceRecord a, AttendanceRequestType type, string reason, int salt)
        {
            var st = StatusFor(a.Date, salt);
            var approver = mgrOf[a.EmployeeId] ?? hrId;
            var createdAt = clock.ToUtc(a.Date, new TimeOnly(19, 0)).AddHours(rnd.Next(0, 30));
            var r = new AttendanceRequest
            {
                EmployeeId = a.EmployeeId, Type = type, Date = a.Date, Reason = reason, Status = st, ApproverId = approver, CreatedAt = createdAt,
                ActionedAt = st is RequestStatus.Pending ? null : createdAt.AddHours(rnd.Next(2, 40)),
                ApproverComment = st == RequestStatus.Rejected ? "Not informed in advance — please follow the process." : st == RequestStatus.Approved && salt % 3 == 0 ? "Okay, noted." : null
            };
            used.Add((a.EmployeeId, a.Date));
            created.Add(r);
            return r;
        }

        // Late coming: on actually-late days.
        var lateRecs = recs.Where(a => a.Status == AttendanceStatus.Late).OrderBy(_ => rnd.Next()).Take(11).ToList();
        string[] lateReasons = ["Heavy traffic due to road work", "Train delayed by 40 minutes", "Dropped child at school, informed manager", "Vehicle breakdown on the way", "Doctor appointment in the morning", "Heavy rain and waterlogging"];
        var n = 0;
        foreach (var a in lateRecs)
        {
            var inMin = Local(a.Date, a.ClockIn!.Value);
            var r = New(a, AttendanceRequestType.LateComing, lateReasons[n % lateReasons.Length], n + 1);
            r.ExpectedArrival = T((inMin + 10) / 15 * 15);
            r.InformedAt = T(8 * 60 + 30 + rnd.Next(0, 50));
            if (r.Status == RequestStatus.Approved)
                db.Add(new LateWaiver { EmployeeId = a.EmployeeId, Date = a.Date, Reason = $"Late coming approved: {r.Reason}", Source = "Late coming request", CreatedById = r.ApproverId, CreatedAt = r.ActionedAt ?? DateTime.UtcNow });
            n++;
        }

        // Late sitting: days with a late out-punch (>= shift end + 90 min).
        var sitRecs = recs.Where(a => !used.Contains((a.EmployeeId, a.Date)) && Local(a.Date, a.ClockOut!.Value) >= 18 * 60 + 30 + 90)
            .OrderBy(_ => rnd.Next()).Take(10).ToList();
        string[] tasks = ["Production hotfix for payment gateway timeout", "Release 4.2 deployment and smoke testing", "Client demo environment setup", "Database migration monitoring",
            "Urgent change request from client", "Investigated build server outage"];
        string[] cats = ["Release", "Live Support", "Immediate delivery", "Release & monitoring", "Scope change", "Environment issue", "Unexpected live issue"];
        n = 0;
        foreach (var a in sitRecs)
        {
            var outMin = Local(a.Date, a.ClockOut!.Value);
            var r = New(a, AttendanceRequestType.LateSitting, "Stayed back to complete critical work", n + 2);
            r.WorkedTill = T(outMin / 5 * 5);
            r.NextDayReporting = T(10 * 60 + rnd.Next(0, 6) * 10);
            r.Task = tasks[n % tasks.Length];
            r.ReasonCategory = cats[n % cats.Length];
            n++;
        }

        // On duty: client visits.
        var odRecs = recs.Where(a => !used.Contains((a.EmployeeId, a.Date))).OrderBy(_ => rnd.Next()).Take(10).ToList();
        string[] places = ["Client office — Northwind Retail", "Vendor site — Blue Harbor Logistics", "Bank branch — account verification", "Data centre visit", "Partner workshop — City Convention Hall"];
        string[] purposes = ["Requirement workshop with client stakeholders", "On-site deployment support", "Hardware audit and inventory", "Training session for client users", "Quarterly business review"];
        n = 0;
        foreach (var a in odRecs)
        {
            var r = New(a, AttendanceRequestType.OnDuty, "Official visit as planned with the manager", n + 3);
            r.FromTime = new TimeOnly(10, 0); r.ToTime = new TimeOnly(17, 0 + rnd.Next(0, 4) * 10);
            r.Place = places[n % places.Length]; r.Purpose = purposes[n % purposes.Length];
            if (r.Status == RequestStatus.Approved) a.Notes = $"On duty: {r.Place}";
            n++;
        }

        // Missed punch: pending "out" ones leave the record without an out-punch.
        var mpRecs = recs.Where(a => !used.Contains((a.EmployeeId, a.Date))).OrderBy(_ => rnd.Next()).Take(10).ToList();
        string[] mpReasons = ["Forgot to punch out while leaving for a client call", "Biometric device was not responding", "Forgot to punch in, was in a meeting room directly", "Laptop battery died before clock-out"];
        n = 0;
        foreach (var a in mpRecs)
        {
            var kind = n % 3 == 2 ? PunchKind.In : PunchKind.Out;
            var r = New(a, AttendanceRequestType.MissedPunch, mpReasons[n % mpReasons.Length], n + 4);
            r.MissingPunch = kind;
            r.ActualTime = T(Local(a.Date, kind == PunchKind.In ? a.ClockIn!.Value : a.ClockOut!.Value));
            if (r.Status == RequestStatus.Approved) a.Notes = $"Missed {kind.ToString().ToLower()}-punch regularised";
            else if (kind == PunchKind.Out) a.ClockOut = null; // still missing
            n++;
        }
        db.AddRange(created);

        // A few more records with no out-punch and no request (for the HR "No out-punch" tool).
        foreach (var a in recs.Where(a => !used.Contains((a.EmployeeId, a.Date))).OrderBy(_ => rnd.Next()).Take(6))
        {
            a.ClockOut = null;
            used.Add((a.EmployeeId, a.Date));
        }

        // HR "omit late" waivers.
        foreach (var a in recs.Where(a => a.Status == AttendanceStatus.Late && !used.Contains((a.EmployeeId, a.Date))).OrderBy(_ => rnd.Next()).Take(8))
            db.Add(new LateWaiver { EmployeeId = a.EmployeeId, Date = a.Date, Reason = "Office shuttle delayed — waived for all riders", Source = "HR omit late", CreatedById = hrId, CreatedAt = DateTime.UtcNow.AddDays(-rnd.Next(1, 20)) });

        await db.SaveChangesAsync(ct);
    }
}
