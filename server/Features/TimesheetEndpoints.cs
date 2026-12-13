using Hrms.Api.Common;
using Hrms.Api.Data;
using Microsoft.EntityFrameworkCore;

namespace Hrms.Api.Features;

public static class TimesheetEndpoints
{
    public record Row(int ProjectId, string Task, decimal[] Hours);
    public record RowDto(int ProjectId, string Project, string ProjectCode, string Color, string Task, decimal[] Hours, decimal Total);
    public record WeekDto(int? Id, int EmployeeId, string EmployeeName, DateOnly WeekStart, string Status, DateTime? SubmittedAt,
        string? ReviewedBy, DateTime? ReviewedAt, string? ReviewComment, List<RowDto> Rows, decimal[] DailyTotals, decimal Total, int[] AttendanceMinutes, bool CanEdit);
    public record SaveWeek(DateOnly WeekStart, List<Row> Rows);
    public record SubmitWeek(DateOnly WeekStart);
    public record Review(bool Approve, string? Comment);

    public static void MapTimesheets(this IEndpointRouteBuilder app)
    {
        var g = app.MapGroup("/api/timesheets").WithTags("Timesheets").RequireAuthorization();

        g.MapGet("/week", async (DateOnly? start, int? employeeId, HrmsDbContext db, CurrentUser me, AccessPolicy access, Clock clock, CancellationToken ct) =>
        {
            var empId = employeeId ?? me.EmployeeId;
            if (!await access.CanViewEmployeeAsync(empId, ct)) return ApiErrors.Forbidden();
            var ws = Clock.WeekStart(start ?? clock.Today);
            return Results.Ok(await LoadWeekAsync(db, empId, ws, empId == me.EmployeeId, ct));
        });

        g.MapPut("/week", async (SaveWeek req, HrmsDbContext db, CurrentUser me, Clock clock, CancellationToken ct) =>
        {
            var ws = Clock.WeekStart(req.WeekStart);
            if (ws > Clock.WeekStart(clock.Today).AddDays(7)) return ApiErrors.Validation("weekStart", "You can only fill up to next week.");
            var error = Validate(req.Rows);
            if (error is not null) return error;

            var projectIds = req.Rows.Select(r => r.ProjectId).Distinct().ToList();
            if (await db.Projects.CountAsync(p => projectIds.Contains(p.Id) && p.IsActive, ct) != projectIds.Count)
                return ApiErrors.Validation("rows", "One or more projects are invalid or inactive.");

            var week = await db.TimesheetWeeks.Include(w => w.Entries).FirstOrDefaultAsync(w => w.EmployeeId == me.EmployeeId && w.WeekStart == ws, ct);
            if (week is null)
            {
                week = new TimesheetWeek { EmployeeId = me.EmployeeId, WeekStart = ws, Status = TimesheetStatus.Draft };
                db.TimesheetWeeks.Add(week);
            }
            else if (week.Status is TimesheetStatus.Submitted or TimesheetStatus.Approved)
                return ApiErrors.Problem($"This timesheet is {week.Status.ToString().ToLower()} and can no longer be edited.", 409);

            db.TimesheetEntries.RemoveRange(week.Entries);
            week.Entries.Clear();
            foreach (var r in req.Rows)
                for (var i = 0; i < 7; i++)
                    if (r.Hours[i] > 0)
                        week.Entries.Add(new TimesheetEntry { ProjectId = r.ProjectId, Task = r.Task.Trim(), Date = ws.AddDays(i), Hours = r.Hours[i] });
            if (week.Status == TimesheetStatus.Rejected) week.Status = TimesheetStatus.Draft;
            await db.SaveChangesAsync(ct);
            return Results.Ok(await LoadWeekAsync(db, me.EmployeeId, ws, true, ct));
        });

        g.MapPost("/week/submit", async (SubmitWeek req, HrmsDbContext db, CurrentUser me, Audit audit, CancellationToken ct) =>
        {
            var ws = Clock.WeekStart(req.WeekStart);
            var week = await db.TimesheetWeeks.Include(w => w.Entries).FirstOrDefaultAsync(w => w.EmployeeId == me.EmployeeId && w.WeekStart == ws, ct);
            if (week is null || week.Entries.Count == 0) return ApiErrors.Problem("Add your hours before submitting.");
            if (week.Status is TimesheetStatus.Submitted or TimesheetStatus.Approved) return ApiErrors.Problem("Already submitted.", 409);
            week.Status = TimesheetStatus.Submitted;
            week.SubmittedAt = DateTime.UtcNow;
            week.ReviewComment = null;
            var managerId = await db.Employees.Where(e => e.Id == me.EmployeeId).Select(e => e.ManagerId).FirstOrDefaultAsync(ct);
            if (managerId is { } m) audit.Notify(m, "Timesheet submitted", $"A timesheet for week of {ws:dd MMM} is waiting for your approval.", "/approvals?tab=timesheets");
            audit.Log("Submit", "Timesheet", week.Id);
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        });

        g.MapPost("/week/recall", async (SubmitWeek req, HrmsDbContext db, CurrentUser me, CancellationToken ct) =>
        {
            var ws = Clock.WeekStart(req.WeekStart);
            var week = await db.TimesheetWeeks.FirstOrDefaultAsync(w => w.EmployeeId == me.EmployeeId && w.WeekStart == ws, ct);
            if (week?.Status != TimesheetStatus.Submitted) return ApiErrors.Problem("Only a submitted (not yet reviewed) timesheet can be recalled.", 409);
            week.Status = TimesheetStatus.Draft;
            week.SubmittedAt = null;
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        });

        g.MapGet("/history", async (HrmsDbContext db, CurrentUser me, int take = 12, CancellationToken ct = default) =>
            Results.Ok(await db.TimesheetWeeks.AsNoTracking().Where(w => w.EmployeeId == me.EmployeeId).OrderByDescending(w => w.WeekStart).Take(Math.Clamp(take, 1, 52))
                .Select(w => new { w.Id, w.WeekStart, Status = w.Status.ToString(), Total = w.Entries.Sum(e => (decimal?)e.Hours) ?? 0, w.ReviewComment })
                .ToListAsync(ct)));

        g.MapGet("/approvals", async (TimesheetStatus? status, HrmsDbContext db, AccessPolicy access, CurrentUser me, CancellationToken ct) =>
        {
            var scope = await access.ApprovableEmployeeIdsAsync(ct);
            var q = db.TimesheetWeeks.AsNoTracking().Where(w => w.Status == (status ?? TimesheetStatus.Submitted) && w.EmployeeId != me.EmployeeId);
            if (scope is not null) q = q.Where(w => scope.Contains(w.EmployeeId));
            return Results.Ok(await q.OrderBy(w => w.SubmittedAt).Take(200).Select(w => new
            {
                w.Id, w.EmployeeId, Employee = w.Employee!.FirstName + " " + w.Employee.LastName, w.Employee.EmployeeCode,
                Department = w.Employee.Department!.Name, w.WeekStart, Status = w.Status.ToString(), w.SubmittedAt,
                Total = w.Entries.Sum(e => (decimal?)e.Hours) ?? 0,
                Projects = w.Entries.Select(e => e.Project!.Name).Distinct().ToList()
            }).ToListAsync(ct));
        }).RequireAuthorization(Policies.Manager);

        g.MapGet("/{id:int}", async (int id, HrmsDbContext db, AccessPolicy access, CancellationToken ct) =>
        {
            var w = await db.TimesheetWeeks.AsNoTracking().Where(x => x.Id == id).Select(x => new { x.EmployeeId, x.WeekStart }).FirstOrDefaultAsync(ct);
            if (w is null) return ApiErrors.NotFound("Timesheet");
            if (!await access.CanViewEmployeeAsync(w.EmployeeId, ct)) return ApiErrors.Forbidden();
            return Results.Ok(await LoadWeekAsync(db, w.EmployeeId, w.WeekStart, false, ct));
        });

        g.MapPost("/{id:int}/review", async (int id, Review r, HrmsDbContext db, CurrentUser me, AccessPolicy access, Audit audit, CancellationToken ct) =>
        {
            var w = await db.TimesheetWeeks.FirstOrDefaultAsync(x => x.Id == id, ct);
            if (w is null) return ApiErrors.NotFound("Timesheet");
            if (!await access.CanApproveForAsync(w.EmployeeId, ct)) return ApiErrors.Forbidden("You cannot review this timesheet.");
            if (w.Status != TimesheetStatus.Submitted) return ApiErrors.Problem("Only submitted timesheets can be reviewed.", 409);
            if (!r.Approve && string.IsNullOrWhiteSpace(r.Comment)) return ApiErrors.Validation("comment", "Add a comment so the employee knows what to fix.");
            w.Status = r.Approve ? TimesheetStatus.Approved : TimesheetStatus.Rejected;
            w.ReviewedById = me.EmployeeId;
            w.ReviewedAt = DateTime.UtcNow;
            w.ReviewComment = r.Comment;
            audit.Notify(w.EmployeeId, $"Timesheet {(r.Approve ? "approved" : "returned")}",
                $"Your timesheet for week of {w.WeekStart:dd MMM} was {(r.Approve ? "approved" : "returned for changes")}.", "/timesheet");
            audit.Log(r.Approve ? "Approve" : "Reject", "Timesheet", id, r.Comment);
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        }).RequireAuthorization(Policies.Manager);
    }

    private static IResult? Validate(List<Row> rows)
    {
        if (rows.Count > 40) return ApiErrors.Validation("rows", "Too many rows.");
        var daily = new decimal[7];
        foreach (var r in rows)
        {
            if (r.Hours is null || r.Hours.Length != 7) return ApiErrors.Validation("rows", "Each row needs 7 days of hours.");
            if (r.Hours.Any(h => h < 0 || h > 24)) return ApiErrors.Validation("rows", "Hours must be between 0 and 24.");
            if (r.Hours.Sum() > 0 && string.IsNullOrWhiteSpace(r.Task)) return ApiErrors.Validation("rows", "Describe the task for every row with hours.");
            if (r.Task?.Length > 300) return ApiErrors.Validation("rows", "Task description is too long.");
            for (var i = 0; i < 7; i++) daily[i] += r.Hours[i];
        }
        return daily.Any(h => h > 24) ? ApiErrors.Validation("rows", "A day cannot have more than 24 hours.") : null;
    }

    private static async Task<WeekDto> LoadWeekAsync(HrmsDbContext db, int empId, DateOnly ws, bool isSelf, CancellationToken ct)
    {
        var week = await db.TimesheetWeeks.AsNoTracking().Include(w => w.Entries).ThenInclude(e => e.Project).Include(w => w.ReviewedBy)
            .FirstOrDefaultAsync(w => w.EmployeeId == empId && w.WeekStart == ws, ct);
        var name = await db.Employees.Where(e => e.Id == empId).Select(e => e.FirstName + " " + e.LastName).FirstAsync(ct);
        var we = ws.AddDays(6);
        var att = await db.Attendance.AsNoTracking().Where(a => a.EmployeeId == empId && a.Date >= ws && a.Date <= we).ToListAsync(ct);
        var attMinutes = Enumerable.Range(0, 7).Select(i => att.FirstOrDefault(a => a.Date == ws.AddDays(i))?.WorkedMinutes ?? 0).ToArray();

        var rows = (week?.Entries ?? []).GroupBy(e => new { e.ProjectId, e.Task })
            .Select(g =>
            {
                var hours = new decimal[7];
                foreach (var e in g) hours[e.Date.DayNumber - ws.DayNumber] += e.Hours;
                var p = g.First().Project!;
                return new RowDto(p.Id, p.Name, p.Code, p.Color, g.Key.Task, hours, hours.Sum());
            }).OrderBy(r => r.Project).ThenBy(r => r.Task).ToList();
        var daily = Enumerable.Range(0, 7).Select(i => rows.Sum(r => r.Hours[i])).ToArray();
        var status = week?.Status ?? TimesheetStatus.Draft;
        return new WeekDto(week?.Id, empId, name, ws, status.ToString(), week?.SubmittedAt, week?.ReviewedBy?.FullName, week?.ReviewedAt, week?.ReviewComment,
            rows, daily, daily.Sum(), attMinutes, isSelf && status is TimesheetStatus.Draft or TimesheetStatus.Rejected);
    }
}
