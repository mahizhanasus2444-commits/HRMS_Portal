using System.Text;
using Hrms.Api.Common;
using Hrms.Api.Data;
using Microsoft.EntityFrameworkCore;

namespace Hrms.Api.Features;

/// <summary>
/// Report centre: in/out (biometric) punches, attendance summary, timesheets, leave and permission reports.
/// Every report returns the same table shape so the client renders and exports them uniformly.
/// Scope: HR/Admin see everyone, managers their reporting line (and themselves), employees only themselves.
/// </summary>
public static class ReportCenterEndpoints
{
    public record Column(string Key, string Label, string Type = "text");
    public record Table(string Title, List<Column> Columns, List<Dictionary<string, object?>> Rows, List<KeyValuePair<string, string>> Summary, int Total);

    public record Filters(string Report, DateOnly? From, DateOnly? To, int? DepartmentId, int? EmployeeId, string? Status, string? View, string? Search);

    private const int UiLimit = 3000;

    public static void MapReportCenter(this WebApplication app)
    {
        var g = app.MapGroup("/api/report-center").WithTags("Reports");

        g.MapGet("/{report}", async (string report, DateOnly? from, DateOnly? to, int? departmentId, int? employeeId, string? status, string? view, string? search,
            HrmsDbContext db, CurrentUser me, AccessPolicy access, Clock clock, CompanyOptions company, WorkCalendar cal, CancellationToken ct) =>
        {
            var f = new Filters(report, from, to, departmentId, employeeId, status, view, search);
            var t = await BuildAsync(f, db, me, access, clock, company, cal, ct);
            if (t is null) return ApiErrors.NotFound("Report");
            return Results.Ok(t with { Rows = t.Rows.Take(UiLimit).ToList() });
        });

        g.MapGet("/{report}/csv", async (string report, DateOnly? from, DateOnly? to, int? departmentId, int? employeeId, string? status, string? view, string? search,
            HrmsDbContext db, CurrentUser me, AccessPolicy access, Clock clock, CompanyOptions company, WorkCalendar cal, CancellationToken ct) =>
        {
            var f = new Filters(report, from, to, departmentId, employeeId, status, view, search);
            var t = await BuildAsync(f, db, me, access, clock, company, cal, ct);
            if (t is null) return ApiErrors.NotFound("Report");
            var sb = new StringBuilder();
            sb.AppendLine(string.Join(',', t.Columns.Select(c => EmployeeEndpoints.Csv(c.Label))));
            foreach (var r in t.Rows)
                sb.AppendLine(string.Join(',', t.Columns.Select(c => EmployeeEndpoints.Csv(r.TryGetValue(c.Key, out var v) ? v : null))));
            var name = $"{report}-{(from ?? clock.Today):yyyyMMdd}-{(to ?? clock.Today):yyyyMMdd}.csv";
            return Results.File(Encoding.UTF8.GetPreamble().Concat(Encoding.UTF8.GetBytes(sb.ToString())).ToArray(), "text/csv", name);
        });
    }

    private static async Task<Table?> BuildAsync(Filters f, HrmsDbContext db, CurrentUser me, AccessPolicy access, Clock clock, CompanyOptions company, WorkCalendar cal, CancellationToken ct)
    {
        var today = clock.Today;
        var from = f.From ?? new DateOnly(today.Year, today.Month, 1);
        var to = f.To ?? today;
        if (to < from) (from, to) = (to, from);
        if (to.DayNumber - from.DayNumber > 370) from = to.AddDays(-370);

        // ---- who may be seen
        IQueryable<Employee> people = db.Employees.AsNoTracking();
        if (!me.IsHr)
        {
            var team = await access.ApprovableEmployeeIdsAsync(ct) ?? [];
            team.Add(me.EmployeeId);
            people = people.Where(e => team.Contains(e.Id));
        }
        if (f.DepartmentId is { } d) people = people.Where(e => e.DepartmentId == d);
        if (f.EmployeeId is { } id) people = people.Where(e => e.Id == id);
        if (!string.IsNullOrWhiteSpace(f.Search))
        {
            var s = f.Search.Trim();
            people = people.Where(e => e.FirstName.Contains(s) || e.LastName.Contains(s) || e.EmployeeCode.Contains(s));
        }
        var ids = people.Select(e => e.Id);

        return f.Report switch
        {
            "inout" => await InOutAsync(),
            "attendance" => await AttendanceAsync(),
            "timesheet" => await TimesheetAsync(),
            "leave" => f.View == "balance" ? await LeaveBalanceAsync() : await LeaveAsync(),
            "permission" => await PermissionAsync(),
            _ => null,
        };

        // ---------------------------------------------------------------- in / out punches
        async Task<Table> InOutAsync()
        {
            var shiftStart = company.ShiftStart.AddMinutes(company.GraceMinutes);
            var q = db.Attendance.AsNoTracking().Where(a => a.Date >= from && a.Date <= to && ids.Contains(a.EmployeeId));
            if (Enum.TryParse<AttendanceStatus>(f.Status, true, out var st)) q = q.Where(a => a.Status == st);
            var rows = await q.OrderByDescending(a => a.Date).ThenBy(a => a.Employee!.FirstName)
                .Select(a => new { a.Date, a.EmployeeId, code = a.Employee!.EmployeeCode, name = a.Employee.FirstName + " " + a.Employee.LastName, dept = a.Employee.Department!.Name, a.ClockIn, a.ClockOut, a.Status, a.WorkMode, a.Notes })
                .Take(20000).ToListAsync(ct);
            var list = rows.Select(r =>
            {
                TimeOnly? i = r.ClockIn is { } ci ? TimeOnly.FromDateTime(clock.ToLocal(ci)) : null;
                TimeOnly? o = r.ClockOut is { } co ? TimeOnly.FromDateTime(clock.ToLocal(co)) : null;
                var worked = r.ClockIn is { } a && r.ClockOut is { } b ? Math.Max(0, (int)(b - a).TotalMinutes) : 0;
                var late = i is { } li && li > shiftStart ? (int)(li - company.ShiftStart).TotalMinutes : 0;
                var early = o is { } lo && lo < company.ShiftEnd ? (int)(company.ShiftEnd - lo).TotalMinutes : 0;
                return new Dictionary<string, object?>
                {
                    ["date"] = r.Date, ["employeeId"] = r.EmployeeId, ["code"] = r.code, ["name"] = r.name, ["department"] = r.dept,
                    ["in"] = i?.ToString("HH:mm"), ["out"] = o?.ToString("HH:mm"), ["worked"] = Math.Round(worked / 60m, 2),
                    ["late"] = late, ["early"] = early, ["mode"] = r.WorkMode.ToString(), ["status"] = r.Status.ToString(),
                    ["missingOut"] = r.ClockIn is not null && r.ClockOut is null && r.Date < today,
                };
            }).ToList();
            return new Table("In / out punch report",
                [new("date", "Date", "date"), new("code", "Emp ID"), new("name", "Employee", "person"), new("department", "Department"), new("in", "In", "time"), new("out", "Out", "time"),
                 new("worked", "Worked (h)", "hours"), new("late", "Late by (min)", "minutes"), new("early", "Early by (min)", "minutes"), new("mode", "Mode"), new("status", "Status", "status")],
                list,
                [new("Punch days", list.Count.ToString()), new("Late arrivals", list.Count(x => (int)x["late"]! > 0).ToString()),
                 new("Early exits", list.Count(x => (int)x["early"]! > 0).ToString()), new("Missing out-punch", list.Count(x => (bool)x["missingOut"]!).ToString()),
                 new("Avg hours", list.Count(x => (decimal)x["worked"]! > 0) is var n && n > 0 ? (list.Sum(x => (decimal)x["worked"]!) / n).ToString("0.0") : "0")],
                list.Count);
        }

        // ---------------------------------------------------------------- attendance summary
        async Task<Table> AttendanceAsync()
        {
            var emps = await people.Where(e => e.Status != EmployeeStatus.Exited || (e.DateOfExit != null && e.DateOfExit >= from))
                .OrderBy(e => e.FirstName).Select(e => new { e.Id, e.EmployeeCode, name = e.FirstName + " " + e.LastName, dept = e.Department!.Name, e.DateOfJoining, e.DateOfExit }).ToListAsync(ct);
            var empIds = emps.Select(e => e.Id).ToList();
            var att = await db.Attendance.AsNoTracking().Where(a => a.Date >= from && a.Date <= to && empIds.Contains(a.EmployeeId))
                .Select(a => new { a.EmployeeId, a.Date, a.Status, a.WorkMode, a.ClockIn, a.ClockOut }).ToListAsync(ct);
            var leaves = await db.LeaveRequests.AsNoTracking().Where(l => l.Status == RequestStatus.Approved && l.FromDate <= to && l.ToDate >= from && empIds.Contains(l.EmployeeId))
                .Select(l => new { l.EmployeeId, l.FromDate, l.ToDate, l.HalfDay, paid = l.LeaveType!.IsPaid }).ToListAsync(ct);
            var perms = await db.PermissionRequests.AsNoTracking().Where(p => p.Status == RequestStatus.Approved && p.Date >= from && p.Date <= to && empIds.Contains(p.EmployeeId))
                .GroupBy(p => p.EmployeeId).Select(x => new { x.Key, m = x.Sum(p => p.Minutes) }).ToDictionaryAsync(x => x.Key, x => x.m, ct);
            var holidays = await cal.HolidaysAsync(from, to, ct);
            var last = to > today ? today : to;
            var workDays = new List<DateOnly>();
            for (var day = from; day <= last; day = day.AddDays(1)) if (!cal.IsWeekend(day) && !holidays.Contains(day)) workDays.Add(day);

            var byEmp = att.ToLookup(a => a.EmployeeId);
            var lvByEmp = leaves.ToLookup(l => l.EmployeeId);
            var rows = emps.Select(e =>
            {
                var mine = byEmp[e.Id].ToDictionary(a => a.Date);
                var days = workDays.Where(d => d >= e.DateOfJoining && (e.DateOfExit == null || d <= e.DateOfExit)).ToList();
                decimal leave = 0, lop = 0; int absent = 0;
                foreach (var day in days)
                {
                    if (mine.TryGetValue(day, out var a) && a.ClockIn != null) continue;
                    var l = lvByEmp[e.Id].FirstOrDefault(x => x.FromDate <= day && x.ToDate >= day);
                    if (l is not null) { var v = l.HalfDay != HalfDaySession.None && l.FromDate == l.ToDate ? 0.5m : 1m; leave += v; if (!l.paid) lop += v; }
                    else absent++;
                }
                var present = mine.Values.Count(a => a.ClockIn != null);
                var mins = mine.Values.Where(a => a.ClockIn != null && a.ClockOut != null).Sum(a => (a.ClockOut!.Value - a.ClockIn!.Value).TotalMinutes);
                return new Dictionary<string, object?>
                {
                    ["employeeId"] = e.Id, ["code"] = e.EmployeeCode, ["name"] = e.name, ["department"] = e.dept,
                    ["workingDays"] = days.Count, ["present"] = present, ["late"] = mine.Values.Count(a => a.Status == AttendanceStatus.Late),
                    ["halfDay"] = mine.Values.Count(a => a.Status == AttendanceStatus.HalfDay), ["leave"] = leave, ["lop"] = lop + absent, ["absent"] = absent,
                    ["remote"] = mine.Values.Count(a => a.ClockIn != null && a.WorkMode == WorkMode.Remote),
                    ["permissionHours"] = Math.Round((perms.TryGetValue(e.Id, out var pm) ? pm : 0) / 60m, 1),
                    ["hours"] = Math.Round((decimal)mins / 60m, 1), ["avgHours"] = present > 0 ? Math.Round((decimal)mins / 60m / present, 1) : 0m,
                    ["rate"] = days.Count > 0 ? Math.Round(100m * (present + leave) / days.Count, 0) : 0m,
                };
            }).ToList();
            return new Table("Attendance summary",
                [new("code", "Emp ID"), new("name", "Employee", "person"), new("department", "Department"), new("workingDays", "Working days", "number"), new("present", "Present", "number"),
                 new("late", "Late", "number"), new("halfDay", "Half days", "number"), new("leave", "Leave", "number"), new("absent", "Absent", "number"), new("lop", "LOP days", "number"),
                 new("remote", "Remote", "number"), new("permissionHours", "Permission (h)", "hours"), new("hours", "Worked (h)", "hours"), new("avgHours", "Avg / day (h)", "hours"), new("rate", "Attendance %", "percent")],
                rows,
                [new("People", rows.Count.ToString()), new("Working days", workDays.Count.ToString()),
                 new("Avg attendance", rows.Count > 0 ? $"{rows.Average(r => (decimal)r["rate"]!):0}%" : "—"),
                 new("Total absent days", rows.Sum(r => (int)r["absent"]!).ToString()), new("Late marks", rows.Sum(r => (int)r["late"]!).ToString())],
                rows.Count);
        }

        // ---------------------------------------------------------------- timesheets
        async Task<Table> TimesheetAsync()
        {
            var q = db.TimesheetEntries.AsNoTracking().Where(x => x.Date >= from && x.Date <= to && ids.Contains(x.Week!.EmployeeId));
            if (Enum.TryParse<TimesheetStatus>(f.Status, true, out var st)) q = q.Where(x => x.Week!.Status == st);
            var data = await q.Select(x => new
            {
                x.Date, x.Hours, x.Task, project = x.Project!.Name, x.ProjectId, status = x.Week!.Status, empId = x.Week.EmployeeId,
                code = x.Week.Employee!.EmployeeCode, name = x.Week.Employee.FirstName + " " + x.Week.Employee.LastName, dept = x.Week.Employee.Department!.Name,
            }).Take(50000).ToListAsync(ct);
            var total = data.Sum(x => x.Hours);
            List<KeyValuePair<string, string>> summary =
            [
                new("Total hours", total.ToString("0.#")), new("People", data.Select(x => x.empId).Distinct().Count().ToString()),
                new("Projects", data.Select(x => x.ProjectId).Distinct().Count().ToString()),
                new("Approved hours", data.Where(x => x.status == TimesheetStatus.Approved).Sum(x => x.Hours).ToString("0.#")),
                new("Pending approval", data.Where(x => x.status == TimesheetStatus.Submitted).Sum(x => x.Hours).ToString("0.#")),
            ];
            if (f.View == "project")
            {
                var rows = data.GroupBy(x => x.project).OrderByDescending(x => x.Sum(y => y.Hours)).Select(x => new Dictionary<string, object?>
                {
                    ["project"] = x.Key, ["people"] = x.Select(y => y.empId).Distinct().Count(), ["hours"] = x.Sum(y => y.Hours),
                    ["share"] = total > 0 ? Math.Round(100 * x.Sum(y => y.Hours) / total, 1) : 0, ["tasks"] = x.Select(y => y.Task).Distinct().Count(),
                }).ToList();
                return new Table("Timesheet by project", [new("project", "Project"), new("people", "People", "number"), new("tasks", "Tasks", "number"), new("hours", "Hours", "hours"), new("share", "Share %", "percent")], rows, summary, rows.Count);
            }
            if (f.View == "employee")
            {
                var rows = data.GroupBy(x => new { x.empId, x.code, x.name, x.dept }).OrderBy(x => x.Key.name).Select(x => new Dictionary<string, object?>
                {
                    ["employeeId"] = x.Key.empId, ["code"] = x.Key.code, ["name"] = x.Key.name, ["department"] = x.Key.dept, ["days"] = x.Select(y => y.Date).Distinct().Count(),
                    ["hours"] = x.Sum(y => y.Hours), ["approved"] = x.Where(y => y.status == TimesheetStatus.Approved).Sum(y => y.Hours),
                    ["pending"] = x.Where(y => y.status is TimesheetStatus.Submitted or TimesheetStatus.Draft).Sum(y => y.Hours),
                    ["topProject"] = x.GroupBy(y => y.project).OrderByDescending(y => y.Sum(z => z.Hours)).First().Key,
                }).ToList();
                return new Table("Timesheet by employee",
                    [new("code", "Emp ID"), new("name", "Employee", "person"), new("department", "Department"), new("days", "Days logged", "number"), new("hours", "Hours", "hours"),
                     new("approved", "Approved (h)", "hours"), new("pending", "Not approved (h)", "hours"), new("topProject", "Main project")], rows, summary, rows.Count);
            }
            var detail = data.OrderByDescending(x => x.Date).ThenBy(x => x.name).Select(x => new Dictionary<string, object?>
            {
                ["date"] = x.Date, ["employeeId"] = x.empId, ["code"] = x.code, ["name"] = x.name, ["project"] = x.project, ["task"] = x.Task, ["hours"] = x.Hours, ["status"] = x.status.ToString(),
            }).ToList();
            return new Table("Timesheet entries",
                [new("date", "Date", "date"), new("code", "Emp ID"), new("name", "Employee", "person"), new("project", "Project"), new("task", "Task"), new("hours", "Hours", "hours"), new("status", "Status", "status")],
                detail, summary, detail.Count);
        }

        // ---------------------------------------------------------------- leave requests
        async Task<Table> LeaveAsync()
        {
            var q = db.LeaveRequests.AsNoTracking().Where(l => l.FromDate <= to && l.ToDate >= from && ids.Contains(l.EmployeeId));
            if (Enum.TryParse<RequestStatus>(f.Status, true, out var st)) q = q.Where(l => l.Status == st);
            var rows = await q.OrderByDescending(l => l.FromDate).Select(l => new
            {
                l.Id, l.EmployeeId, code = l.Employee!.EmployeeCode, name = l.Employee.FirstName + " " + l.Employee.LastName, dept = l.Employee.Department!.Name,
                type = l.LeaveType!.Name, l.FromDate, l.ToDate, l.HalfDay, l.Days, l.Status, approver = l.Approver == null ? null : l.Approver.FirstName + " " + l.Approver.LastName,
                l.CreatedAt, l.Reason,
            }).Take(20000).ToListAsync(ct);
            var list = rows.Select(l => new Dictionary<string, object?>
            {
                ["employeeId"] = l.EmployeeId, ["code"] = l.code, ["name"] = l.name, ["department"] = l.dept, ["type"] = l.type, ["from"] = l.FromDate, ["to"] = l.ToDate,
                ["days"] = l.Days, ["session"] = l.HalfDay == HalfDaySession.None ? "Full day" : l.HalfDay == HalfDaySession.FirstHalf ? "First half" : "Second half",
                ["status"] = l.Status.ToString(), ["approver"] = l.approver, ["applied"] = DateOnly.FromDateTime(clock.ToLocal(l.CreatedAt)), ["reason"] = l.Reason,
            }).ToList();
            return new Table("Leave report",
                [new("code", "Emp ID"), new("name", "Employee", "person"), new("department", "Department"), new("type", "Leave type"), new("from", "From", "date"), new("to", "To", "date"),
                 new("days", "Days", "number"), new("session", "Session"), new("status", "Status", "status"), new("approver", "Approver"), new("applied", "Applied on", "date"), new("reason", "Reason")],
                list,
                [new("Requests", list.Count.ToString()), new("Approved days", rows.Where(r => r.Status == RequestStatus.Approved).Sum(r => r.Days).ToString("0.#")),
                 new("Pending", rows.Count(r => r.Status == RequestStatus.Pending).ToString()), new("Rejected", rows.Count(r => r.Status == RequestStatus.Rejected).ToString()),
                 new("Most used", rows.Where(r => r.Status == RequestStatus.Approved).GroupBy(r => r.type).OrderByDescending(x => x.Sum(r => r.Days)).Select(x => x.Key).FirstOrDefault() ?? "—")],
                list.Count);
        }

        async Task<Table> LeaveBalanceAsync()
        {
            var year = to.Year;
            var types = await db.LeaveTypes.AsNoTracking().Where(t => t.IsActive).OrderBy(t => t.Name).Select(t => new { t.Id, t.Code, t.Name }).ToListAsync(ct);
            var emps = await people.Where(e => e.Status != EmployeeStatus.Exited).OrderBy(e => e.FirstName)
                .Select(e => new { e.Id, e.EmployeeCode, name = e.FirstName + " " + e.LastName, dept = e.Department!.Name }).ToListAsync(ct);
            var empIds = emps.Select(e => e.Id).ToList();
            var alloc = await db.LeaveAllocations.AsNoTracking().Where(a => a.Year == year && empIds.Contains(a.EmployeeId))
                .Select(a => new { a.EmployeeId, a.LeaveTypeId, total = a.Allocated + a.CarriedForward }).ToListAsync(ct);
            var used = await db.LeaveRequests.AsNoTracking().Where(l => l.Status == RequestStatus.Approved && l.FromDate.Year == year && empIds.Contains(l.EmployeeId))
                .GroupBy(l => new { l.EmployeeId, l.LeaveTypeId }).Select(x => new { x.Key.EmployeeId, x.Key.LeaveTypeId, days = x.Sum(l => l.Days) }).ToListAsync(ct);
            var rows = emps.Select(e =>
            {
                var r = new Dictionary<string, object?> { ["employeeId"] = e.Id, ["code"] = e.EmployeeCode, ["name"] = e.name, ["department"] = e.dept };
                decimal bal = 0;
                foreach (var t in types)
                {
                    var a = alloc.Where(x => x.EmployeeId == e.Id && x.LeaveTypeId == t.Id).Sum(x => x.total);
                    var u = used.Where(x => x.EmployeeId == e.Id && x.LeaveTypeId == t.Id).Sum(x => x.days);
                    r[$"t{t.Id}"] = a > 0 || u > 0 ? $"{u:0.#} / {a:0.#}" : "—";
                    bal += Math.Max(0, a - u);
                }
                r["balance"] = bal;
                return r;
            }).ToList();
            List<Column> cols = [new("code", "Emp ID"), new("name", "Employee", "person"), new("department", "Department")];
            cols.AddRange(types.Select(t => new Column($"t{t.Id}", $"{t.Code} used / allotted")));
            cols.Add(new("balance", "Total balance", "number"));
            return new Table($"Leave balances {year}", cols, rows,
                [new("People", rows.Count.ToString()), new("Leave types", types.Count.ToString()), new("Days used", used.Sum(x => x.days).ToString("0.#")), new("Days left", rows.Sum(r => (decimal)r["balance"]!).ToString("0.#"))],
                rows.Count);
        }

        // ---------------------------------------------------------------- permissions
        async Task<Table> PermissionAsync()
        {
            var q = db.PermissionRequests.AsNoTracking().Where(p => p.Date >= from && p.Date <= to && ids.Contains(p.EmployeeId));
            if (Enum.TryParse<RequestStatus>(f.Status, true, out var st)) q = q.Where(p => p.Status == st);
            var rows = await q.OrderByDescending(p => p.Date).Select(p => new
            {
                p.EmployeeId, code = p.Employee!.EmployeeCode, name = p.Employee.FirstName + " " + p.Employee.LastName, dept = p.Employee.Department!.Name,
                p.Date, p.FromTime, p.ToTime, p.Minutes, p.Type, p.Status, p.Reason, approver = p.Approver == null ? null : p.Approver.FirstName + " " + p.Approver.LastName,
            }).Take(20000).ToListAsync(ct);
            var list = rows.Select(p => new Dictionary<string, object?>
            {
                ["date"] = p.Date, ["employeeId"] = p.EmployeeId, ["code"] = p.code, ["name"] = p.name, ["department"] = p.dept, ["type"] = p.Type.ToString(),
                ["from"] = p.FromTime.ToString("HH:mm"), ["to"] = p.ToTime.ToString("HH:mm"), ["minutes"] = p.Minutes, ["status"] = p.Status.ToString(), ["approver"] = p.approver, ["reason"] = p.Reason,
            }).ToList();
            return new Table("Permission report",
                [new("date", "Date", "date"), new("code", "Emp ID"), new("name", "Employee", "person"), new("department", "Department"), new("type", "Type"), new("from", "From", "time"),
                 new("to", "To", "time"), new("minutes", "Duration", "minutes"), new("status", "Status", "status"), new("approver", "Approver"), new("reason", "Reason")],
                list,
                [new("Requests", list.Count.ToString()), new("Approved hours", (rows.Where(r => r.Status == RequestStatus.Approved).Sum(r => r.Minutes) / 60m).ToString("0.#")),
                 new("Pending", rows.Count(r => r.Status == RequestStatus.Pending).ToString()), new("People", rows.Select(r => r.EmployeeId).Distinct().Count().ToString())],
                list.Count);
        }
    }
}
