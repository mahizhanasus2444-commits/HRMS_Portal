using System.Security.Cryptography;
using System.Text;
using Hrms.Api.Common;
using Hrms.Api.Data;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;

namespace Hrms.Api.Features;

/// <summary>Pure payroll calculations shared by the endpoints and the demo seed. Everything is bulk (one query per table per run).</summary>
public static class PayrollEngine
{
    public const decimal PfRate = 0.12m, PfCap = 1800m, EsiRate = 0.0075m, EmployerEsiRate = 0.0325m, EsiLimit = 21000m;

    /// <summary>Professional-tax slabs on monthly earned gross (simple default; HR can override per payslip).</summary>
    public static readonly (decimal UpTo, decimal Tax)[] PtSlabs =
        [(21000m, 0m), (30000m, 135m), (45000m, 315m), (60000m, 690m), (75000m, 1025m), (decimal.MaxValue, 1250m)];

    public static decimal DefaultPt(decimal earnedGross) => PtSlabs.First(s => earnedGross <= s.UpTo).Tax;

    public sealed record EmpInfo(int Id, DateOnly DateOfJoining, DateOnly? DateOfExit);

    public static (DateOnly From, DateOnly To) MonthRange(int year, int month)
    {
        var from = new DateOnly(year, month, 1);
        return (from, from.AddMonths(1).AddDays(-1));
    }

    public static async Task<List<DateOnly>> WorkingDatesAsync(HrmsDbContext db, int year, int month, Func<DateOnly, bool> isWeekend, CancellationToken ct)
    {
        var (from, to) = MonthRange(year, month);
        var holidays = (await db.Holidays.AsNoTracking().Where(h => !h.IsOptional && h.Date >= from && h.Date <= to).Select(h => h.Date).ToListAsync(ct)).ToHashSet();
        var list = new List<DateOnly>();
        for (var d = from; d <= to; d = d.AddDays(1)) if (!isWeekend(d) && !holidays.Contains(d)) list.Add(d);
        return list;
    }

    /// <summary>Employees payable for the month: employed during it and holding an accepted salary revision effective by month end.</summary>
    public static async Task<List<EmpInfo>> EligibleEmployeesAsync(HrmsDbContext db, int year, int month, CancellationToken ct)
    {
        var (from, to) = MonthRange(year, month);
        return await db.Employees.AsNoTracking()
            .Where(e => e.DateOfJoining <= to && (e.Status != EmployeeStatus.Exited || (e.DateOfExit != null && e.DateOfExit >= from)))
            .Where(e => db.Set<SalaryRevision>().Any(r => r.EmployeeId == e.Id && r.Accepted && r.EffectiveFrom <= to))
            .Select(e => new EmpInfo(e.Id, e.DateOfJoining, e.DateOfExit)).ToListAsync(ct);
    }

    /// <summary>Attendance / LOP computation for many employees in one pass. Days from today onwards are assumed present.</summary>
    public static async Task<List<PayrollAttendance>> ComputeAttendanceAsync(HrmsDbContext db, int year, int month, Func<DateOnly, bool> isWeekend, DateOnly today,
        IReadOnlyCollection<EmpInfo> emps, CancellationToken ct)
    {
        var (from, to) = MonthRange(year, month);
        var dates = await WorkingDatesAsync(db, year, month, isWeekend, ct);
        var ids = emps.Select(e => e.Id).ToList();

        var att = await db.Attendance.AsNoTracking().Where(a => ids.Contains(a.EmployeeId) && a.Date >= from && a.Date <= to)
            .Select(a => new { a.EmployeeId, a.Date, a.Status }).ToListAsync(ct);
        var present = new Dictionary<(int, DateOnly), decimal>();
        foreach (var a in att)
        {
            var credit = a.Status is AttendanceStatus.Present or AttendanceStatus.Late ? 1m : a.Status == AttendanceStatus.HalfDay ? 0.5m : 0m;
            present[(a.EmployeeId, a.Date)] = Math.Max(present.GetValueOrDefault((a.EmployeeId, a.Date)), credit);
        }

        var leaves = await db.LeaveRequests.AsNoTracking()
            .Where(l => ids.Contains(l.EmployeeId) && l.Status == RequestStatus.Approved && l.FromDate <= to && l.ToDate >= from)
            .Select(l => new { l.EmployeeId, l.FromDate, l.ToDate, l.HalfDay, Code = l.LeaveType!.Code, l.LeaveType.IsPaid }).ToListAsync(ct);
        var paidLeave = new Dictionary<(int, DateOnly), decimal>();
        var lopLeave = new Dictionary<(int, DateOnly), decimal>();
        var dateSet = dates.ToHashSet();
        foreach (var l in leaves)
        {
            var isLop = string.Equals(l.Code, "LOP", StringComparison.OrdinalIgnoreCase) || !l.IsPaid;
            var amount = l.HalfDay != HalfDaySession.None ? 0.5m : 1m;
            for (var d = l.FromDate < from ? from : l.FromDate; d <= l.ToDate && d <= to; d = d.AddDays(1))
            {
                if (!dateSet.Contains(d)) continue;
                var bag = isLop ? lopLeave : paidLeave;
                bag[(l.EmployeeId, d)] = Math.Min(1, bag.GetValueOrDefault((l.EmployeeId, d)) + amount);
            }
        }

        var result = new List<PayrollAttendance>(emps.Count);
        foreach (var e in emps)
        {
            decimal pres = 0, paid = 0, lop = 0, absent = 0, notJoined = 0;
            foreach (var d in dates)
            {
                if (d < e.DateOfJoining || (e.DateOfExit is { } x && d > x)) { notJoined++; continue; }
                var p = paidLeave.GetValueOrDefault((e.Id, d));
                var l = lopLeave.GetValueOrDefault((e.Id, d));
                var covered = Math.Min(1, p + l);
                paid += p; lop += l;
                if (d >= today) { pres += 1 - covered; continue; }
                var pr = Math.Min(present.GetValueOrDefault((e.Id, d)), 1 - covered);
                pres += pr;
                absent += Math.Max(0, 1 - covered - pr);
            }
            var computed = absent + lop + notJoined;
            result.Add(new PayrollAttendance
            {
                EmployeeId = e.Id, WorkingDays = dates.Count, PresentDays = pres, PaidLeaveDays = paid, AbsentDays = absent, LopLeaveDays = lop,
                NotJoinedDays = notJoined, ComputedLop = computed, FinalLop = computed, Status = PayVerifyStatus.Pending
            });
        }
        return result;
    }

    /// <summary>Latest accepted revision effective on or before the given date, for many employees at once.</summary>
    public static async Task<Dictionary<int, SalaryRevision>> CurrentRevisionsAsync(HrmsDbContext db, IReadOnlyCollection<int>? employeeIds, DateOnly asOf, CancellationToken ct)
    {
        var q = db.Set<SalaryRevision>().AsNoTracking().Where(r => r.Accepted && r.EffectiveFrom <= asOf);
        if (employeeIds is not null) q = q.Where(r => employeeIds.Contains(r.EmployeeId));
        var all = await q.ToListAsync(ct);
        return all.GroupBy(r => r.EmployeeId).ToDictionary(g => g.Key, g => g.OrderByDescending(r => r.EffectiveFrom).ThenByDescending(r => r.Id).First());
    }

    private static decimal R2(decimal v) => Math.Round(v, 2, MidpointRounding.AwayFromZero);

    /// <summary>Recomputes a payslip. Manual heads (PT, LWF, TDS, loan) are kept unless <paramref name="resetManual"/>.</summary>
    public static void Compute(Payslip p, SalaryRevision rev, decimal workingDays, decimal finalLop, decimal? variablePercent, bool resetManual)
    {
        p.RevisionId = rev.Id;
        p.WorkingDays = workingDays;
        p.LopDays = Math.Min(finalLop, workingDays);
        p.Basic = rev.Basic; p.Hra = rev.Hra; p.Conveyance = rev.Conveyance; p.OtherAllowance = rev.OtherAllowance;
        p.PiMonthly = rev.Pi;
        p.VariablePercent = rev.Pi > 0 ? Math.Clamp(variablePercent ?? 0, 0, 120) : null;

        var factor = workingDays > 0 ? Math.Max(0, workingDays - p.LopDays) / workingDays : 0;
        var eBasic = R2(rev.Basic * factor);
        var earnedFixed = eBasic + R2(rev.Hra * factor) + R2(rev.Conveyance * factor) + R2(rev.OtherAllowance * factor);
        var fixedFull = rev.Basic + rev.Hra + rev.Conveyance + rev.OtherAllowance;

        p.PiEarned = p.VariablePercent is { } vp ? R2(rev.Pi * vp / 100) : 0;
        p.Gross = fixedFull + p.PiEarned;
        p.EarnedGross = earnedFixed + p.PiEarned;
        p.LopAmount = fixedFull - earnedFixed;
        p.Pf = rev.Pf > 0 ? Math.Min(PfCap, Math.Round(eBasic * PfRate, 0, MidpointRounding.AwayFromZero)) : 0;
        p.Esi = p.EarnedGross > 0 && p.EarnedGross <= EsiLimit ? Math.Ceiling(p.EarnedGross * EsiRate) : 0;
        if (resetManual) { p.Pt = DefaultPt(p.EarnedGross); p.Lwf = 0; p.Tds = 0; p.Loan = 0; }

        p.TotalDeductions = p.LopAmount + p.Pf + p.Esi + p.Pt + p.Lwf + p.Tds + p.Loan;
        var raw = p.Gross - p.TotalDeductions;
        p.Net = Math.Round(raw, 0, MidpointRounding.AwayFromZero);
        p.RoundOff = p.Net - raw;
        p.EmployerPf = rev.EmployerPf > 0 ? Math.Min(PfCap, Math.Round(eBasic * PfRate, 0, MidpointRounding.AwayFromZero)) : 0;
        p.EmployerEsi = p.EarnedGross > 0 && p.EarnedGross <= EsiLimit ? Math.Ceiling(p.EarnedGross * EmployerEsiRate) : 0;
        p.EmployerCost = p.EarnedGross + p.EmployerPf + p.EmployerEsi;
        p.UpdatedAt = DateTime.UtcNow;
    }

    /// <summary>Creates / refreshes payslips for every attendance line of the run (verified payslips are left alone).</summary>
    public static async Task<int> GeneratePayslipsAsync(HrmsDbContext db, PayrollRun run, CancellationToken ct)
    {
        var (_, to) = MonthRange(run.Year, run.Month);
        var lines = await db.Set<PayrollAttendance>().AsNoTracking().Where(a => a.RunId == run.Id).ToListAsync(ct);
        var ids = lines.Select(l => l.EmployeeId).ToList();
        var slips = await db.Set<Payslip>().Where(p => p.RunId == run.Id).ToListAsync(ct);
        var revs = await CurrentRevisionsAsync(db, ids, to, ct);
        var cards = await db.Set<VariableScorecard>().AsNoTracking().Where(s => s.Year == run.Year && s.Month == run.Month && ids.Contains(s.EmployeeId)).ToListAsync(ct);
        var cardBy = cards.ToDictionary(c => c.EmployeeId);
        var info = await db.Employees.AsNoTracking().Where(e => ids.Contains(e.Id))
            .Select(e => new { e.Id, Designation = e.Designation!.Title, Department = e.Department!.Name }).ToDictionaryAsync(e => e.Id, ct);

        var count = 0;
        foreach (var line in lines)
        {
            if (!revs.TryGetValue(line.EmployeeId, out var rev)) continue;
            var slip = slips.FirstOrDefault(s => s.EmployeeId == line.EmployeeId);
            if (slip is { Verified: true }) continue;
            var isNew = slip is null;
            slip ??= new Payslip { RunId = run.Id, EmployeeId = line.EmployeeId };
            slip.Designation = rev.Designation ?? info.GetValueOrDefault(line.EmployeeId)?.Designation;
            slip.Department = info.GetValueOrDefault(line.EmployeeId)?.Department;
            var card = cardBy.GetValueOrDefault(line.EmployeeId);
            Compute(slip, rev, line.WorkingDays, line.FinalLop, card?.Final, isNew);
            if (isNew) db.Set<Payslip>().Add(slip);
            count++;
        }
        // Drop unverified payslips whose employee is no longer part of the run.
        db.Set<Payslip>().RemoveRange(slips.Where(s => !s.Verified && !ids.Contains(s.EmployeeId)));
        return count;
    }

    public static string Mask(string? v, int keep = 4) =>
        string.IsNullOrEmpty(v) ? "" : v.Length <= keep ? v : new string('X', v.Length - keep) + v[^keep..];
}

public static class PayrollEndpoints
{
    public record UpsertGrade(string Name, decimal Basic, decimal Hra, decimal Conveyance, decimal OtherAllowance, decimal EmployeePf, decimal EmployeeEsi,
        decimal? EmployerPf, decimal EmployerEsi, DateOnly EffectiveFrom, DateOnly? EffectiveTo, bool IsActive, string? Notes);
    public record UpsertRevision(int EmployeeId, int? GradeId, SalaryRevisionType Type, string LetterNumber, DateOnly GivenDate, DateOnly EffectiveFrom,
        string? Designation, decimal AnnualPi, decimal Basic, decimal Hra, decimal Conveyance, decimal OtherAllowance, decimal Pi,
        decimal Pf, decimal Esi, decimal EmployerPf, decimal EmployerEsi, bool Accepted, string? Remarks);
    public record UpsertProfile(string? BankName, string? AccountNumber, string? Ifsc, string? Pan, string? Uan, string? PfNumber, string? EsiNumber);
    public record UpsertScorecard(int EmployeeId, int Year, int Month, decimal Attendance, decimal Performance, decimal Technical, decimal Discipline,
        decimal AddAttendance, decimal AddPerformance, decimal AddTechnical, string? Remarks);
    public record VerifyScorecards(int Year, int Month, int[] EmployeeIds, string Level);
    public record CreateRun(int Year, int Month, string? Notes);
    public record UpdateAttendance(decimal FinalLop, string? Remarks);
    public record VerifyIds(int[] Ids, string Level);
    public record UpdatePayslip(decimal Pt, decimal Lwf, decimal Tds, decimal Loan, string? Remarks);
    public record VerifyPayslips(int[] Ids, bool Verified);
    public record ChangeStatus(PayrollRunStatus Status);
    public record UnlockRequest(string Password);
    public record ViewPayslip(string Token);

    private static readonly string[] Months = ["", "January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
    private static string MonthName(int y, int m) => $"{Months[m]} {y}";

    public static void MapPayroll(this WebApplication app)
    {
        var g = app.MapGroup("/api/payroll").WithTags("Payroll").RequireAuthorization();
        MapGrades(g);
        MapSalaries(g);
        MapScorecards(g);
        MapRuns(g);
        MapMine(g);
        MapCost(g);
    }

    // ================================================================ Salary grades
    private static object GradeDto(SalaryGrade x, int staff)
    {
        var gross = x.Basic + x.Hra + x.Conveyance + x.OtherAllowance;
        var ded = x.EmployeePf + x.EmployeeEsi;
        return new
        {
            x.Id, x.Name, x.Basic, x.Hra, x.Conveyance, x.OtherAllowance, x.EmployeePf, x.EmployeeEsi, x.EmployerPf, x.EmployerEsi,
            x.EffectiveFrom, x.EffectiveTo, x.IsActive, x.Notes, Gross = gross, Deduction = ded, Net = gross - ded,
            Ctc = gross + x.EmployerPf + x.EmployerEsi, Staff = staff
        };
    }

    private static IResult? ValidateGrade(UpsertGrade r)
    {
        if (string.IsNullOrWhiteSpace(r.Name)) return ApiErrors.Validation("name", "Grade name is required.");
        if (new[] { r.Basic, r.Hra, r.Conveyance, r.OtherAllowance, r.EmployeePf, r.EmployeeEsi, r.EmployerPf ?? 0, r.EmployerEsi }.Any(v => v < 0 || v > 10_000_000))
            return ApiErrors.Validation("basic", "Amounts must be between 0 and 1,00,00,000.");
        if (r.Basic <= 0) return ApiErrors.Validation("basic", "Basic must be greater than zero.");
        if (r.EffectiveTo is { } t && t < r.EffectiveFrom) return ApiErrors.Validation("effectiveTo", "Effective-to must be after effective-from.");
        return null;
    }

    private static void MapGrades(RouteGroupBuilder g)
    {
        g.MapGet("/grades", async (HrmsDbContext db, Clock clock, CancellationToken ct) =>
        {
            var grades = await db.Set<SalaryGrade>().AsNoTracking().OrderBy(x => x.Basic).ToListAsync(ct);
            var current = await PayrollEngine.CurrentRevisionsAsync(db, null, clock.Today, ct);
            var staff = current.Values.Where(r => r.GradeId != null).GroupBy(r => r.GradeId!.Value).ToDictionary(x => x.Key, x => x.Count());
            return Results.Ok(grades.Select(x => GradeDto(x, staff.GetValueOrDefault(x.Id))));
        }).RequireAuthorization(Policies.Hr);

        g.MapPost("/grades", async (UpsertGrade r, HrmsDbContext db, Audit audit, CancellationToken ct) =>
        {
            if (ValidateGrade(r) is { } err) return err;
            var name = r.Name.Trim();
            if (await db.Set<SalaryGrade>().AnyAsync(x => x.Name == name, ct)) return ApiErrors.Validation("name", "A grade with this name already exists.");
            var x = new SalaryGrade { Name = name };
            Apply(x, r);
            db.Add(x);
            await db.SaveChangesAsync(ct);
            audit.Log("Create", "SalaryGrade", x.Id, name);
            await db.SaveChangesAsync(ct);
            return Results.Ok(GradeDto(x, 0));
        }).RequireAuthorization(Policies.Hr);

        g.MapPut("/grades/{id:int}", async (int id, UpsertGrade r, HrmsDbContext db, Audit audit, CancellationToken ct) =>
        {
            if (ValidateGrade(r) is { } err) return err;
            var x = await db.Set<SalaryGrade>().FindAsync([id], ct);
            if (x is null) return ApiErrors.NotFound("Salary grade");
            var name = r.Name.Trim();
            if (await db.Set<SalaryGrade>().AnyAsync(o => o.Name == name && o.Id != id, ct)) return ApiErrors.Validation("name", "A grade with this name already exists.");
            x.Name = name;
            Apply(x, r);
            audit.Log("Update", "SalaryGrade", id, name);
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        }).RequireAuthorization(Policies.Hr);

        g.MapDelete("/grades/{id:int}", async (int id, HrmsDbContext db, Audit audit, CancellationToken ct) =>
        {
            var x = await db.Set<SalaryGrade>().FindAsync([id], ct);
            if (x is null) return ApiErrors.NotFound("Salary grade");
            if (await db.Set<SalaryRevision>().AnyAsync(r => r.GradeId == id, ct))
                return ApiErrors.Problem("This grade is linked to salary revisions — mark it inactive instead.", 409);
            db.Remove(x);
            audit.Log("Delete", "SalaryGrade", id, x.Name);
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        }).RequireAuthorization(Policies.Hr);

        static void Apply(SalaryGrade x, UpsertGrade r)
        {
            x.Basic = r.Basic; x.Hra = r.Hra; x.Conveyance = r.Conveyance; x.OtherAllowance = r.OtherAllowance;
            x.EmployeePf = r.EmployeePf; x.EmployeeEsi = r.EmployeeEsi; x.EmployerPf = r.EmployerPf ?? r.EmployeePf; x.EmployerEsi = r.EmployerEsi;
            x.EffectiveFrom = r.EffectiveFrom; x.EffectiveTo = r.EffectiveTo; x.IsActive = r.IsActive; x.Notes = string.IsNullOrWhiteSpace(r.Notes) ? null : r.Notes.Trim();
        }
    }

    // ================================================================ Employee salaries, revisions, pay profiles
    private static object RevisionDto(SalaryRevision r, string? gradeName) => new
    {
        r.Id, r.EmployeeId, r.GradeId, Grade = gradeName, Type = r.Type.ToString(), r.LetterNumber, r.GivenDate, r.EffectiveFrom, r.Designation,
        r.AnnualFixed, r.AnnualPi, r.AnnualCtc, r.Basic, r.Hra, r.Conveyance, r.OtherAllowance, r.Pi, r.Pf, r.Esi, r.EmployerPf, r.EmployerEsi,
        Gross = r.Basic + r.Hra + r.Conveyance + r.OtherAllowance, Deduction = r.Pf + r.Esi,
        Net = r.Basic + r.Hra + r.Conveyance + r.OtherAllowance - r.Pf - r.Esi,
        MonthlyCtc = r.Basic + r.Hra + r.Conveyance + r.OtherAllowance + r.EmployerPf + r.EmployerEsi + r.Pi,
        r.Accepted, r.Remarks, r.CreatedAt
    };

    private static object ProfileDto(PayProfile? p, int employeeId, bool mask) => new
    {
        EmployeeId = employeeId, p?.BankName,
        AccountNumber = mask ? PayrollEngine.Mask(p?.AccountNumber) : p?.AccountNumber,
        p?.Ifsc,
        Pan = mask ? PayrollEngine.Mask(p?.Pan) : p?.Pan,
        p?.Uan, p?.PfNumber, p?.EsiNumber, p?.UpdatedAt
    };

    private static void MapSalaries(RouteGroupBuilder g)
    {
        // Employee list with current salary (search + department filter).
        g.MapGet("/salaries", async (string? search, int? departmentId, HrmsDbContext db, Clock clock, CancellationToken ct) =>
        {
            var q = db.Employees.AsNoTracking().Where(e => e.Status != EmployeeStatus.Exited);
            if (departmentId is not null) q = q.Where(e => e.DepartmentId == departmentId);
            if (!string.IsNullOrWhiteSpace(search))
            {
                var s = search.Trim();
                q = q.Where(e => (e.FirstName + " " + e.LastName).Contains(s) || e.EmployeeCode.Contains(s) || e.Email.Contains(s));
            }
            var emps = await q.OrderBy(e => e.FirstName).Select(e => new
            {
                e.Id, e.EmployeeCode, Name = e.FirstName + " " + e.LastName, Department = e.Department!.Name, Designation = e.Designation!.Title, e.DateOfJoining
            }).ToListAsync(ct);
            var ids = emps.Select(e => e.Id).ToList();
            var current = await PayrollEngine.CurrentRevisionsAsync(db, ids, clock.Today, ct);
            var profiles = await db.Set<PayProfile>().AsNoTracking().Where(p => ids.Contains(p.EmployeeId)).Select(p => p.EmployeeId).ToListAsync(ct);
            var counts = await db.Set<SalaryRevision>().AsNoTracking().Where(r => ids.Contains(r.EmployeeId)).GroupBy(r => r.EmployeeId)
                .Select(x => new { x.Key, Count = x.Count() }).ToDictionaryAsync(x => x.Key, x => x.Count, ct);
            var hasProfile = profiles.ToHashSet();
            return Results.Ok(emps.Select(e =>
            {
                var r = current.GetValueOrDefault(e.Id);
                return new
                {
                    e.Id, e.EmployeeCode, e.Name, e.Department, e.Designation, e.DateOfJoining,
                    AnnualCtc = r?.AnnualCtc, MonthlyGross = r is null ? (decimal?)null : r.Basic + r.Hra + r.Conveyance + r.OtherAllowance,
                    EffectiveFrom = r?.EffectiveFrom, HasVariable = r is { Pi: > 0 }, Revisions = counts.GetValueOrDefault(e.Id), HasProfile = hasProfile.Contains(e.Id)
                };
            }));
        }).RequireAuthorization(Policies.Hr);

        g.MapGet("/employees/{id:int}/salary", async (int id, HrmsDbContext db, Clock clock, CancellationToken ct) =>
        {
            var emp = await db.Employees.AsNoTracking().Where(e => e.Id == id).Select(e => new
            {
                e.Id, e.EmployeeCode, Name = e.FirstName + " " + e.LastName, Department = e.Department!.Name, Designation = e.Designation!.Title, e.DateOfJoining,
                Status = e.Status.ToString()
            }).FirstOrDefaultAsync(ct);
            if (emp is null) return ApiErrors.NotFound("Employee");
            var revs = await db.Set<SalaryRevision>().AsNoTracking().Where(r => r.EmployeeId == id)
                .OrderByDescending(r => r.EffectiveFrom).ThenByDescending(r => r.Id)
                .Select(r => new { R = r, Grade = r.Grade != null ? r.Grade.Name : null }).ToListAsync(ct);
            var current = revs.FirstOrDefault(r => r.R.Accepted && r.R.EffectiveFrom <= clock.Today);
            var profile = await db.Set<PayProfile>().AsNoTracking().FirstOrDefaultAsync(p => p.EmployeeId == id, ct);
            return Results.Ok(new
            {
                Employee = emp,
                Current = current is null ? null : RevisionDto(current.R, current.Grade),
                Revisions = revs.Select(r => RevisionDto(r.R, r.Grade)),
                Profile = ProfileDto(profile, id, false)
            });
        }).RequireAuthorization(Policies.Hr);

        g.MapPost("/revisions", async (UpsertRevision r, HrmsDbContext db, Audit audit, CancellationToken ct) =>
        {
            if (Validate(r) is { } err) return err;
            if (!await db.Employees.AnyAsync(e => e.Id == r.EmployeeId, ct)) return ApiErrors.Validation("employeeId", "Select an employee.");
            if (r.GradeId is { } gid && !await db.Set<SalaryGrade>().AnyAsync(x => x.Id == gid, ct)) return ApiErrors.Validation("gradeId", "Unknown grade.");
            var x = new SalaryRevision { EmployeeId = r.EmployeeId, LetterNumber = r.LetterNumber.Trim() };
            Apply(x, r);
            db.Add(x);
            await db.SaveChangesAsync(ct);
            audit.Log("Create", "SalaryRevision", x.Id, $"emp {r.EmployeeId} {r.Type} eff {r.EffectiveFrom:yyyy-MM} CTC {x.AnnualCtc}");
            if (x.Accepted) audit.Notify(r.EmployeeId, "Salary letter issued", $"A {r.Type.ToString().ToLowerInvariant()} letter effective {r.EffectiveFrom:MMM yyyy} has been recorded.", "/payroll/payslips");
            await db.SaveChangesAsync(ct);
            return Results.Ok(new { x.Id });
        }).RequireAuthorization(Policies.Hr);

        g.MapPut("/revisions/{id:int}", async (int id, UpsertRevision r, HrmsDbContext db, Audit audit, CancellationToken ct) =>
        {
            if (Validate(r) is { } err) return err;
            var x = await db.Set<SalaryRevision>().FindAsync([id], ct);
            if (x is null) return ApiErrors.NotFound("Salary revision");
            if (await db.Set<Payslip>().AnyAsync(p => p.RevisionId == id && p.Run!.Status == PayrollRunStatus.Published, ct)
                && (x.Basic != r.Basic || x.Hra != r.Hra || x.Conveyance != r.Conveyance || x.OtherAllowance != r.OtherAllowance || x.Pi != r.Pi || x.EffectiveFrom != new DateOnly(r.EffectiveFrom.Year, r.EffectiveFrom.Month, 1)))
                return ApiErrors.Problem("This revision was used in a published payroll. Add a new revision instead of changing amounts.", 409);
            x.LetterNumber = r.LetterNumber.Trim();
            Apply(x, r);
            audit.Log("Update", "SalaryRevision", id, $"CTC {x.AnnualCtc}");
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        }).RequireAuthorization(Policies.Hr);

        g.MapDelete("/revisions/{id:int}", async (int id, HrmsDbContext db, Audit audit, CancellationToken ct) =>
        {
            var x = await db.Set<SalaryRevision>().FindAsync([id], ct);
            if (x is null) return ApiErrors.NotFound("Salary revision");
            if (await db.Set<Payslip>().AnyAsync(p => p.RevisionId == id, ct)) return ApiErrors.Problem("This revision has been used in payroll and cannot be deleted.", 409);
            db.Remove(x);
            audit.Log("Delete", "SalaryRevision", id, $"emp {x.EmployeeId}");
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        }).RequireAuthorization(Policies.Hr);

        g.MapGet("/profiles", async (string? search, int? departmentId, bool? missingOnly, HrmsDbContext db, CancellationToken ct) =>
        {
            var q = db.Employees.AsNoTracking().Where(e => e.Status != EmployeeStatus.Exited);
            if (departmentId is not null) q = q.Where(e => e.DepartmentId == departmentId);
            if (!string.IsNullOrWhiteSpace(search))
            {
                var s = search.Trim();
                q = q.Where(e => (e.FirstName + " " + e.LastName).Contains(s) || e.EmployeeCode.Contains(s));
            }
            var rows = await q.OrderBy(e => e.FirstName).Select(e => new
            {
                e.Id, e.EmployeeCode, Name = e.FirstName + " " + e.LastName, Department = e.Department!.Name, Designation = e.Designation!.Title,
                Profile = db.Set<PayProfile>().Where(p => p.EmployeeId == e.Id).Select(p => new { p.BankName, p.AccountNumber, p.Ifsc, p.Pan, p.Uan, p.PfNumber, p.EsiNumber, p.UpdatedAt }).FirstOrDefault()
            }).ToListAsync(ct);
            if (missingOnly == true) rows = rows.Where(r => r.Profile is null || string.IsNullOrEmpty(r.Profile.AccountNumber) || string.IsNullOrEmpty(r.Profile.Pan)).ToList();
            return Results.Ok(rows);
        }).RequireAuthorization(Policies.Hr);

        g.MapPut("/profiles/{employeeId:int}", async (int employeeId, UpsertProfile r, HrmsDbContext db, Audit audit, CancellationToken ct) =>
        {
            if (!await db.Employees.AnyAsync(e => e.Id == employeeId, ct)) return ApiErrors.NotFound("Employee");
            static string? Clean(string? v) => string.IsNullOrWhiteSpace(v) ? null : v.Trim().ToUpperInvariant();
            var pan = Clean(r.Pan); var ifsc = Clean(r.Ifsc); var acct = r.AccountNumber?.Trim();
            if (pan is not null && !System.Text.RegularExpressions.Regex.IsMatch(pan, "^[A-Z]{5}[0-9]{4}[A-Z]$")) return ApiErrors.Validation("pan", "PAN must look like ABCDE1234F.");
            if (ifsc is not null && !System.Text.RegularExpressions.Regex.IsMatch(ifsc, "^[A-Z]{4}0[A-Z0-9]{6}$")) return ApiErrors.Validation("ifsc", "IFSC must look like ABCD0123456.");
            if (!string.IsNullOrEmpty(acct) && !System.Text.RegularExpressions.Regex.IsMatch(acct, "^[0-9]{6,20}$")) return ApiErrors.Validation("accountNumber", "Account number must be 6–20 digits.");
            var uan = r.Uan?.Trim();
            if (!string.IsNullOrEmpty(uan) && !System.Text.RegularExpressions.Regex.IsMatch(uan, "^[0-9]{12}$")) return ApiErrors.Validation("uan", "UAN must be 12 digits.");
            var p = await db.Set<PayProfile>().FirstOrDefaultAsync(x => x.EmployeeId == employeeId, ct);
            if (p is null) db.Add(p = new PayProfile { EmployeeId = employeeId });
            p.BankName = string.IsNullOrWhiteSpace(r.BankName) ? null : r.BankName.Trim();
            p.AccountNumber = string.IsNullOrEmpty(acct) ? null : acct;
            p.Ifsc = ifsc; p.Pan = pan; p.Uan = string.IsNullOrEmpty(uan) ? null : uan;
            p.PfNumber = Clean(r.PfNumber); p.EsiNumber = Clean(r.EsiNumber);
            p.UpdatedAt = DateTime.UtcNow;
            audit.Log("Update", "PayProfile", employeeId); // never log bank details
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        }).RequireAuthorization(Policies.Hr);

        static IResult? Validate(UpsertRevision r)
        {
            if (string.IsNullOrWhiteSpace(r.LetterNumber)) return ApiErrors.Validation("letterNumber", "Letter number is required.");
            if (r.Basic <= 0) return ApiErrors.Validation("basic", "Basic must be greater than zero.");
            if (new[] { r.AnnualPi, r.Basic, r.Hra, r.Conveyance, r.OtherAllowance, r.Pi, r.Pf, r.Esi, r.EmployerPf, r.EmployerEsi }.Any(v => v < 0 || v > 10_000_000))
                return ApiErrors.Validation("basic", "Amounts must be between 0 and 1,00,00,000.");
            if (r.GivenDate.Year < 2000) return ApiErrors.Validation("givenDate", "Enter the letter date.");
            return null;
        }

        static void Apply(SalaryRevision x, UpsertRevision r)
        {
            x.GradeId = r.GradeId; x.Type = r.Type; x.GivenDate = r.GivenDate; x.EffectiveFrom = new DateOnly(r.EffectiveFrom.Year, r.EffectiveFrom.Month, 1);
            x.Designation = string.IsNullOrWhiteSpace(r.Designation) ? null : r.Designation.Trim();
            x.Basic = r.Basic; x.Hra = r.Hra; x.Conveyance = r.Conveyance; x.OtherAllowance = r.OtherAllowance; x.Pi = r.Pi;
            x.Pf = r.Pf; x.Esi = r.Esi; x.EmployerPf = r.EmployerPf; x.EmployerEsi = r.EmployerEsi;
            x.AnnualFixed = (r.Basic + r.Hra + r.Conveyance + r.OtherAllowance + r.EmployerPf + r.EmployerEsi) * 12;
            x.AnnualPi = r.AnnualPi > 0 ? r.AnnualPi : r.Pi * 12;
            x.AnnualCtc = x.AnnualFixed + x.AnnualPi;
            x.Accepted = r.Accepted; x.Remarks = string.IsNullOrWhiteSpace(r.Remarks) ? null : r.Remarks.Trim();
        }
    }

    // ================================================================ Variable pay scorecards
    private static object CardDto(VariableScorecard c) => new
    {
        c.Id, c.Attendance, c.Performance, c.Technical, c.Discipline, c.AddAttendance, c.AddPerformance, c.AddTechnical, c.Remarks,
        Total = c.Total, Final = c.Final, Status = c.Status.ToString(), c.TlVerifiedAt, c.HrVerifiedAt, c.UpdatedAt
    };

    private static void MapScorecards(RouteGroupBuilder g)
    {
        g.MapGet("/scorecards", async (int year, int month, HrmsDbContext db, CurrentUser me, AccessPolicy access, Clock clock, CompanyOptions co, CancellationToken ct) =>
        {
            if (month is < 1 or > 12 || year is < 2000 or > 2100) return ApiErrors.Validation("month", "Pick a valid month.");
            var (from, to) = PayrollEngine.MonthRange(year, month);
            var scope = await access.ApprovableEmployeeIdsAsync(ct);
            var q = db.Employees.AsNoTracking().Where(e => e.Id != me.EmployeeId && e.DateOfJoining <= to
                                                          && (e.Status != EmployeeStatus.Exited || (e.DateOfExit != null && e.DateOfExit >= from)));
            if (scope is not null) q = q.Where(e => scope.Contains(e.Id));
            var emps = await q.OrderBy(e => e.FirstName).Select(e => new
            {
                e.Id, e.EmployeeCode, Name = e.FirstName + " " + e.LastName, Department = e.Department!.Name, Designation = e.Designation!.Title,
                Manager = e.Manager != null ? e.Manager.FirstName + " " + e.Manager.LastName : null, e.DateOfJoining, e.DateOfExit
            }).ToListAsync(ct);
            var ids = emps.Select(e => e.Id).ToList();
            var cards = await db.Set<VariableScorecard>().AsNoTracking().Where(c => c.Year == year && c.Month == month && ids.Contains(c.EmployeeId)).ToDictionaryAsync(c => c.EmployeeId, ct);
            var revs = await PayrollEngine.CurrentRevisionsAsync(db, ids, to, ct);
            var att = await PayrollEngine.ComputeAttendanceAsync(db, year, month, d => co.WeekendDays.Contains(d.DayOfWeek), clock.Today,
                emps.Select(e => new PayrollEngine.EmpInfo(e.Id, e.DateOfJoining, e.DateOfExit)).ToList(), ct);
            var attBy = att.ToDictionary(a => a.EmployeeId);
            var locked = await db.Set<PayrollRun>().AnyAsync(r => r.Year == year && r.Month == month && r.Status == PayrollRunStatus.Published, ct);
            return Results.Ok(new
            {
                Year = year, Month = month, Locked = locked, CanHrVerify = me.IsHr,
                Items = emps.Select(e =>
                {
                    var a = attBy[e.Id];
                    var denom = a.WorkingDays - a.NotJoinedDays;
                    var suggested = denom <= 0 ? 0 : Math.Round(a.PresentDays / denom * 20 * 2, MidpointRounding.AwayFromZero) / 2;
                    var rev = revs.GetValueOrDefault(e.Id);
                    var c = cards.GetValueOrDefault(e.Id);
                    return new
                    {
                        EmployeeId = e.Id, e.EmployeeCode, e.Name, e.Department, e.Designation, e.Manager,
                        HasVariable = rev is { Pi: > 0 }, PiMonthly = rev?.Pi ?? 0,
                        a.WorkingDays, a.PresentDays, SuggestedAttendance = Math.Min(20, suggested),
                        Card = c is null ? null : CardDto(c)
                    };
                })
            });
        }).RequireAuthorization(Policies.Manager);

        g.MapPut("/scorecards", async (UpsertScorecard r, HrmsDbContext db, CurrentUser me, AccessPolicy access, Audit audit, CancellationToken ct) =>
        {
            if (r.Month is < 1 or > 12 || r.Year is < 2000 or > 2100) return ApiErrors.Validation("month", "Pick a valid month.");
            if (r.Attendance is < 0 or > 20) return ApiErrors.Validation("attendance", "Attendance score must be 0–20.");
            if (r.Performance is < 0 or > 40) return ApiErrors.Validation("performance", "Performance score must be 0–40.");
            if (r.Technical is < 0 or > 30) return ApiErrors.Validation("technical", "Technical score must be 0–30.");
            if (r.Discipline is < 0 or > 10) return ApiErrors.Validation("discipline", "Discipline score must be 0–10.");
            if (new[] { r.AddAttendance, r.AddPerformance, r.AddTechnical }.Any(v => v is < 0 or > 20)) return ApiErrors.Validation("addPerformance", "Additional points must be 0–20 each.");
            var extra = r.AddAttendance + r.AddPerformance + r.AddTechnical;
            if (extra > 0 && string.IsNullOrWhiteSpace(r.Remarks)) return ApiErrors.Validation("remarks", "Explain why additional points were given.");
            if (!await access.CanApproveForAsync(r.EmployeeId, ct)) return ApiErrors.Forbidden("You can only score your own team.");
            if (await db.Set<PayrollRun>().AnyAsync(x => x.Year == r.Year && x.Month == r.Month && x.Status == PayrollRunStatus.Published, ct))
                return ApiErrors.Problem("Payroll for this month is already published.", 409);
            var c = await db.Set<VariableScorecard>().FirstOrDefaultAsync(x => x.EmployeeId == r.EmployeeId && x.Year == r.Year && x.Month == r.Month, ct);
            if (c is null) db.Add(c = new VariableScorecard { EmployeeId = r.EmployeeId, Year = r.Year, Month = r.Month, Status = PayVerifyStatus.Pending });
            else if (c.Status == PayVerifyStatus.HrVerified) return ApiErrors.Problem("This scorecard is HR-verified. Ask HR to reopen it first.", 409);
            else if (c.Status == PayVerifyStatus.TlVerified && !me.IsHr) { c.Status = PayVerifyStatus.Pending; c.TlVerifiedAt = null; c.TlVerifiedById = null; }
            c.Attendance = r.Attendance; c.Performance = r.Performance; c.Technical = r.Technical; c.Discipline = r.Discipline;
            c.AddAttendance = r.AddAttendance; c.AddPerformance = r.AddPerformance; c.AddTechnical = r.AddTechnical;
            c.Remarks = string.IsNullOrWhiteSpace(r.Remarks) ? null : r.Remarks.Trim();
            c.ScoredById = me.EmployeeId; c.UpdatedAt = DateTime.UtcNow;
            audit.Log("Score", "VariableScorecard", r.EmployeeId, $"{r.Year}-{r.Month:00}: {c.Final}");
            await db.SaveChangesAsync(ct);
            return Results.Ok(CardDto(c));
        }).RequireAuthorization(Policies.Manager);

        g.MapPost("/scorecards/verify", async (VerifyScorecards r, HrmsDbContext db, CurrentUser me, AccessPolicy access, Audit audit, CancellationToken ct) =>
        {
            var hr = string.Equals(r.Level, "hr", StringComparison.OrdinalIgnoreCase);
            if (hr && !me.IsHr) return ApiErrors.Forbidden("Only HR can do the final verification.");
            if (r.EmployeeIds is not { Length: > 0 }) return ApiErrors.Validation("employeeIds", "Select at least one scorecard.");
            var scope = await access.ApprovableEmployeeIdsAsync(ct);
            var cards = await db.Set<VariableScorecard>().Where(c => c.Year == r.Year && c.Month == r.Month && r.EmployeeIds.Contains(c.EmployeeId) && c.EmployeeId != me.EmployeeId).ToListAsync(ct);
            if (scope is not null) cards = cards.Where(c => scope.Contains(c.EmployeeId)).ToList();
            var now = DateTime.UtcNow; var n = 0;
            foreach (var c in cards)
            {
                if (hr && c.Status != PayVerifyStatus.HrVerified)
                {
                    if (c.TlVerifiedAt is null) { c.TlVerifiedAt = now; c.TlVerifiedById = me.EmployeeId; }
                    c.Status = PayVerifyStatus.HrVerified; c.HrVerifiedAt = now; c.HrVerifiedById = me.EmployeeId; n++;
                    audit.Notify(c.EmployeeId, "Variable pay scorecard finalised", $"Your {MonthName(r.Year, r.Month)} scorecard was verified: {c.Final:0.#} points.", "/payroll/payslips");
                }
                else if (!hr && c.Status == PayVerifyStatus.Pending)
                {
                    c.Status = PayVerifyStatus.TlVerified; c.TlVerifiedAt = now; c.TlVerifiedById = me.EmployeeId; n++;
                }
            }
            audit.Log(hr ? "HrVerify" : "TlVerify", "VariableScorecard", null, $"{r.Year}-{r.Month:00}: {n} card(s)");
            await db.SaveChangesAsync(ct);
            return Results.Ok(new { Verified = n });
        }).RequireAuthorization(Policies.Manager);

        g.MapPost("/scorecards/reopen", async (VerifyScorecards r, HrmsDbContext db, Audit audit, CancellationToken ct) =>
        {
            if (await db.Set<PayrollRun>().AnyAsync(x => x.Year == r.Year && x.Month == r.Month && x.Status == PayrollRunStatus.Published, ct))
                return ApiErrors.Problem("Payroll for this month is already published.", 409);
            var cards = await db.Set<VariableScorecard>().Where(c => c.Year == r.Year && c.Month == r.Month && r.EmployeeIds.Contains(c.EmployeeId)).ToListAsync(ct);
            foreach (var c in cards) { c.Status = PayVerifyStatus.Pending; c.TlVerifiedAt = null; c.TlVerifiedById = null; c.HrVerifiedAt = null; c.HrVerifiedById = null; }
            audit.Log("Reopen", "VariableScorecard", null, $"{r.Year}-{r.Month:00}: {cards.Count} card(s)");
            await db.SaveChangesAsync(ct);
            return Results.Ok(new { Reopened = cards.Count });
        }).RequireAuthorization(Policies.Hr);
    }

    // ================================================================ Payroll runs
    private sealed record Totals(int Headcount, decimal Gross, decimal Deductions, decimal Net, decimal EmployerCost);

    private static void MapRuns(RouteGroupBuilder g)
    {
        var runs = g.MapGroup("/runs").RequireAuthorization(Policies.Hr);

        runs.MapGet("", async (HrmsDbContext db, CancellationToken ct) =>
        {
            var list = await db.Set<PayrollRun>().AsNoTracking().OrderByDescending(r => r.Year).ThenByDescending(r => r.Month)
                .Select(r => new
                {
                    r.Id, r.Year, r.Month, Status = r.Status.ToString(), r.WorkingDays, r.Notes, r.CreatedAt, r.PublishedAt,
                    CreatedBy = r.CreatedBy != null ? r.CreatedBy.FirstName + " " + r.CreatedBy.LastName : null,
                    Headcount = r.Attendance.Count(),
                    Payslips = r.Payslips.Count(),
                    Gross = r.Payslips.Sum(p => (decimal?)p.Gross) ?? 0,
                    Deductions = r.Payslips.Sum(p => (decimal?)p.TotalDeductions) ?? 0,
                    Net = r.Payslips.Sum(p => (decimal?)p.Net) ?? 0,
                    EmployerCost = r.Payslips.Sum(p => (decimal?)p.EmployerCost) ?? 0,
                }).ToListAsync(ct);
            return Results.Ok(list);
        });

        runs.MapPost("", async (CreateRun r, HrmsDbContext db, CurrentUser me, Clock clock, CompanyOptions co, Audit audit, CancellationToken ct) =>
        {
            if (r.Month is < 1 or > 12 || r.Year is < 2000 or > 2100) return ApiErrors.Validation("month", "Pick a valid month.");
            if (new DateOnly(r.Year, r.Month, 1) > clock.Today) return ApiErrors.Validation("month", "You can't run payroll for a future month.");
            if (await db.Set<PayrollRun>().AnyAsync(x => x.Year == r.Year && x.Month == r.Month, ct)) return ApiErrors.Validation("month", "A payroll run for this month already exists.");
            var emps = await PayrollEngine.EligibleEmployeesAsync(db, r.Year, r.Month, ct);
            if (emps.Count == 0) return ApiErrors.Problem("No employees have a salary effective for this month yet.");
            var lines = await PayrollEngine.ComputeAttendanceAsync(db, r.Year, r.Month, d => co.WeekendDays.Contains(d.DayOfWeek), clock.Today, emps, ct);
            var run = new PayrollRun
            {
                Year = r.Year, Month = r.Month, Status = PayrollRunStatus.Draft, Notes = string.IsNullOrWhiteSpace(r.Notes) ? null : r.Notes.Trim(),
                CreatedById = me.EmployeeId, WorkingDays = lines.FirstOrDefault()?.WorkingDays ?? 0, Attendance = lines
            };
            db.Add(run);
            await db.SaveChangesAsync(ct);
            audit.Log("Create", "PayrollRun", run.Id, MonthName(r.Year, r.Month));
            await db.SaveChangesAsync(ct);
            return Results.Ok(new { run.Id });
        });

        runs.MapDelete("/{id:int}", async (int id, HrmsDbContext db, Audit audit, CancellationToken ct) =>
        {
            var run = await db.Set<PayrollRun>().FindAsync([id], ct);
            if (run is null) return ApiErrors.NotFound("Payroll run");
            if (run.Status != PayrollRunStatus.Draft) return ApiErrors.Problem("Only draft runs can be deleted.", 409);
            db.Remove(run);
            audit.Log("Delete", "PayrollRun", id, MonthName(run.Year, run.Month));
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        });

        runs.MapGet("/{id:int}", async (int id, HrmsDbContext db, CancellationToken ct) =>
        {
            var run = await db.Set<PayrollRun>().AsNoTracking().Where(r => r.Id == id).Select(r => new
            {
                r.Id, r.Year, r.Month, Status = r.Status.ToString(), r.WorkingDays, r.Notes, r.CreatedAt, r.PublishedAt,
                CreatedBy = r.CreatedBy != null ? r.CreatedBy.FirstName + " " + r.CreatedBy.LastName : null
            }).FirstOrDefaultAsync(ct);
            if (run is null) return ApiErrors.NotFound("Payroll run");
            var att = await db.Set<PayrollAttendance>().AsNoTracking().Where(a => a.RunId == id).GroupBy(a => a.Status)
                .Select(x => new { x.Key, Count = x.Count() }).ToListAsync(ct);
            var variables = await VariableRowsAsync(db, id, run.Year, run.Month, ct);
            var slips = await db.Set<Payslip>().AsNoTracking().Where(p => p.RunId == id)
                .Select(p => new { p.Department, p.Gross, p.TotalDeductions, p.Net, p.EmployerCost, p.Verified, p.LopAmount }).ToListAsync(ct);
            return Results.Ok(new
            {
                Run = run,
                Attendance = new { Total = att.Sum(a => a.Count), TlVerified = att.Where(a => a.Key != PayVerifyStatus.Pending).Sum(a => a.Count), HrVerified = att.Where(a => a.Key == PayVerifyStatus.HrVerified).Sum(a => a.Count) },
                Variables = new { Total = variables.Count, Applicable = variables.Count(v => v.HasVariable), HrVerified = variables.Count(v => v.HasVariable && v.Status == "HrVerified") },
                Payslips = new { Total = slips.Count, Verified = slips.Count(s => s.Verified) },
                Totals = new { Headcount = slips.Count, Gross = slips.Sum(s => s.Gross), Deductions = slips.Sum(s => s.TotalDeductions), Lop = slips.Sum(s => s.LopAmount), Net = slips.Sum(s => s.Net), EmployerCost = slips.Sum(s => s.EmployerCost) },
                ByDepartment = slips.GroupBy(s => s.Department ?? "—").Select(x => new
                {
                    Department = x.Key, Headcount = x.Count(), Gross = x.Sum(s => s.Gross), Net = x.Sum(s => s.Net), EmployerCost = x.Sum(s => s.EmployerCost)
                }).OrderByDescending(x => x.EmployerCost)
            });
        });

        runs.MapPost("/{id:int}/status", async (int id, ChangeStatus r, HrmsDbContext db, Audit audit, CancellationToken ct) =>
        {
            var run = await db.Set<PayrollRun>().FirstOrDefaultAsync(x => x.Id == id, ct);
            if (run is null) return ApiErrors.NotFound("Payroll run");
            if (run.Status == PayrollRunStatus.Published) return ApiErrors.Problem("Published payroll can't be changed.", 409);
            var from = run.Status;
            switch (r.Status)
            {
                case PayrollRunStatus.Draft:
                    break; // reopen
                case PayrollRunStatus.AttendanceVerified:
                    if (await db.Set<PayrollAttendance>().AnyAsync(a => a.RunId == id && a.Status != PayVerifyStatus.HrVerified, ct))
                        return ApiErrors.Problem("HR-verify every attendance row first.", 409);
                    break;
                case PayrollRunStatus.VariablesVerified:
                    if (from < PayrollRunStatus.AttendanceVerified) return ApiErrors.Problem("Complete attendance verification first.", 409);
                    var vars = await VariableRowsAsync(db, id, run.Year, run.Month, ct);
                    var pending = vars.Count(v => v.HasVariable && v.Status != "HrVerified");
                    if (pending > 0) return ApiErrors.Problem($"{pending} variable scorecard(s) still need HR verification.", 409);
                    await PayrollEngine.GeneratePayslipsAsync(db, run, ct);
                    break;
                case PayrollRunStatus.Reviewed:
                    if (from < PayrollRunStatus.VariablesVerified) return ApiErrors.Problem("Complete variable verification first.", 409);
                    var slips = await db.Set<Payslip>().Where(p => p.RunId == id).Select(p => p.Verified).ToListAsync(ct);
                    if (slips.Count == 0 || slips.Any(v => !v)) return ApiErrors.Problem("Verify every payslip first.", 409);
                    break;
                case PayrollRunStatus.Published:
                    if (from != PayrollRunStatus.Reviewed) return ApiErrors.Problem("Mark the run as reviewed before publishing.", 409);
                    var empIds = await db.Set<Payslip>().Where(p => p.RunId == id).Select(p => p.EmployeeId).ToListAsync(ct);
                    foreach (var e in empIds)
                        audit.Notify(e, "Payslip available", $"Your payslip for {MonthName(run.Year, run.Month)} is ready.", "/payroll/payslips");
                    run.PublishedAt = DateTime.UtcNow;
                    break;
            }
            run.Status = r.Status;
            audit.Log("Status", "PayrollRun", id, $"{from} -> {r.Status}");
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        });

        // ---------- Step 1: attendance / LOP
        runs.MapGet("/{id:int}/attendance", async (int id, HrmsDbContext db, CancellationToken ct) =>
            Results.Ok(await db.Set<PayrollAttendance>().AsNoTracking().Where(a => a.RunId == id).OrderBy(a => a.Employee!.FirstName).Select(a => new
            {
                a.Id, a.EmployeeId, a.Employee!.EmployeeCode, Name = a.Employee.FirstName + " " + a.Employee.LastName, Department = a.Employee.Department!.Name,
                Designation = a.Employee.Designation!.Title, Manager = a.Employee.Manager != null ? a.Employee.Manager.FirstName + " " + a.Employee.Manager.LastName : null,
                a.WorkingDays, a.PresentDays, a.PaidLeaveDays, a.AbsentDays, a.LopLeaveDays, a.NotJoinedDays, a.ComputedLop, a.FinalLop, a.Remarks,
                Status = a.Status.ToString(), a.TlVerifiedAt, a.HrVerifiedAt
            }).ToListAsync(ct)));

        runs.MapPost("/{id:int}/attendance/refresh", async (int id, HrmsDbContext db, Clock clock, CompanyOptions co, Audit audit, CancellationToken ct) =>
        {
            var run = await db.Set<PayrollRun>().FirstOrDefaultAsync(x => x.Id == id, ct);
            if (run is null) return ApiErrors.NotFound("Payroll run");
            if (run.Status != PayrollRunStatus.Draft) return ApiErrors.Problem("Reopen the run to refresh attendance.", 409);
            var emps = await PayrollEngine.EligibleEmployeesAsync(db, run.Year, run.Month, ct);
            var fresh = await PayrollEngine.ComputeAttendanceAsync(db, run.Year, run.Month, d => co.WeekendDays.Contains(d.DayOfWeek), clock.Today, emps, ct);
            var existing = await db.Set<PayrollAttendance>().Where(a => a.RunId == id).ToListAsync(ct);
            int added = 0, updated = 0;
            foreach (var f in fresh)
            {
                var e = existing.FirstOrDefault(x => x.EmployeeId == f.EmployeeId);
                if (e is null) { f.RunId = id; db.Add(f); added++; continue; }
                if (e.Status != PayVerifyStatus.Pending) continue;
                var manual = e.FinalLop != e.ComputedLop;
                e.WorkingDays = f.WorkingDays; e.PresentDays = f.PresentDays; e.PaidLeaveDays = f.PaidLeaveDays; e.AbsentDays = f.AbsentDays;
                e.LopLeaveDays = f.LopLeaveDays; e.NotJoinedDays = f.NotJoinedDays; e.ComputedLop = f.ComputedLop;
                if (!manual) e.FinalLop = f.ComputedLop;
                updated++;
            }
            var keep = fresh.Select(f => f.EmployeeId).ToHashSet();
            var removed = existing.Where(e => !keep.Contains(e.EmployeeId) && e.Status == PayVerifyStatus.Pending).ToList();
            db.RemoveRange(removed);
            run.WorkingDays = fresh.FirstOrDefault()?.WorkingDays ?? run.WorkingDays;
            audit.Log("Refresh", "PayrollRun", id, $"+{added} ~{updated} -{removed.Count}");
            await db.SaveChangesAsync(ct);
            return Results.Ok(new { Added = added, Updated = updated, Removed = removed.Count });
        });

        runs.MapPut("/{id:int}/attendance/{lineId:int}", async (int id, int lineId, UpdateAttendance r, HrmsDbContext db, Audit audit, CancellationToken ct) =>
        {
            var a = await db.Set<PayrollAttendance>().Include(x => x.Run).FirstOrDefaultAsync(x => x.Id == lineId && x.RunId == id, ct);
            if (a is null) return ApiErrors.NotFound("Attendance row");
            if (a.Run!.Status != PayrollRunStatus.Draft) return ApiErrors.Problem("Reopen the run to edit attendance.", 409);
            if (a.Status == PayVerifyStatus.HrVerified) return ApiErrors.Problem("This row is HR-verified. Un-verify it first.", 409);
            if (r.FinalLop < 0 || r.FinalLop > a.WorkingDays) return ApiErrors.Validation("finalLop", $"Final LOP must be between 0 and {a.WorkingDays:0.#}.");
            if (r.FinalLop * 2 != Math.Floor(r.FinalLop * 2)) return ApiErrors.Validation("finalLop", "Use whole or half days.");
            if (r.FinalLop != a.ComputedLop && string.IsNullOrWhiteSpace(r.Remarks)) return ApiErrors.Validation("remarks", "Add a remark when changing the computed LOP.");
            a.FinalLop = r.FinalLop; a.Remarks = string.IsNullOrWhiteSpace(r.Remarks) ? null : r.Remarks.Trim();
            audit.Log("UpdateLop", "PayrollAttendance", lineId, $"{a.ComputedLop} -> {a.FinalLop}");
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        });

        runs.MapPost("/{id:int}/attendance/verify", async (int id, VerifyIds r, HrmsDbContext db, CurrentUser me, Audit audit, CancellationToken ct) =>
        {
            var run = await db.Set<PayrollRun>().AsNoTracking().FirstOrDefaultAsync(x => x.Id == id, ct);
            if (run is null) return ApiErrors.NotFound("Payroll run");
            if (run.Status != PayrollRunStatus.Draft) return ApiErrors.Problem("Reopen the run to change attendance verification.", 409);
            var level = r.Level.ToLowerInvariant();
            var rows = await db.Set<PayrollAttendance>().Where(a => a.RunId == id && r.Ids.Contains(a.Id)).ToListAsync(ct);
            var now = DateTime.UtcNow; var n = 0;
            foreach (var a in rows)
            {
                if (level == "tl" && a.Status == PayVerifyStatus.Pending) { a.Status = PayVerifyStatus.TlVerified; a.TlVerifiedAt = now; a.TlVerifiedById = me.EmployeeId; n++; }
                else if (level == "hr" && a.Status != PayVerifyStatus.HrVerified)
                {
                    if (a.TlVerifiedAt is null) { a.TlVerifiedAt = now; a.TlVerifiedById = me.EmployeeId; }
                    a.Status = PayVerifyStatus.HrVerified; a.HrVerifiedAt = now; a.HrVerifiedById = me.EmployeeId; n++;
                }
                else if (level == "reset" && a.Status != PayVerifyStatus.Pending)
                {
                    a.Status = PayVerifyStatus.Pending; a.TlVerifiedAt = null; a.TlVerifiedById = null; a.HrVerifiedAt = null; a.HrVerifiedById = null; n++;
                }
            }
            audit.Log("Verify:" + level, "PayrollAttendance", id, $"{n} row(s)");
            await db.SaveChangesAsync(ct);
            return Results.Ok(new { Updated = n });
        });

        // ---------- Step 2: variables
        runs.MapGet("/{id:int}/variables", async (int id, HrmsDbContext db, CancellationToken ct) =>
        {
            var run = await db.Set<PayrollRun>().AsNoTracking().FirstOrDefaultAsync(x => x.Id == id, ct);
            if (run is null) return ApiErrors.NotFound("Payroll run");
            return Results.Ok(await VariableRowsAsync(db, id, run.Year, run.Month, ct));
        });

        // ---------- Step 3: payslips
        runs.MapGet("/{id:int}/payslips", async (int id, HrmsDbContext db, CancellationToken ct) =>
        {
            var run = await db.Set<PayrollRun>().AsNoTracking().FirstOrDefaultAsync(x => x.Id == id, ct);
            if (run is null) return ApiErrors.NotFound("Payroll run");
            var gates = await GatesAsync(db, run, ct);
            var slips = await db.Set<Payslip>().AsNoTracking().Where(p => p.RunId == id).OrderBy(p => p.Employee!.FirstName).Select(p => new
            {
                p.Id, p.EmployeeId, p.Employee!.EmployeeCode, Name = p.Employee.FirstName + " " + p.Employee.LastName, p.Department, p.Designation,
                p.WorkingDays, p.LopDays, p.Basic, p.Hra, p.Conveyance, p.OtherAllowance, p.PiMonthly, p.VariablePercent, p.PiEarned, p.Gross, p.EarnedGross,
                p.LopAmount, p.Pf, p.Esi, p.Pt, p.Lwf, p.Tds, p.Loan, p.TotalDeductions, p.RoundOff, p.Net, p.EmployerPf, p.EmployerEsi, p.EmployerCost,
                p.Remarks, p.Verified, p.VerifiedAt
            }).ToListAsync(ct);
            return Results.Ok(slips.Select(s =>
            {
                var gate = gates.GetValueOrDefault(s.EmployeeId);
                return new { s, AttendanceOk = gate.Attendance, VariableOk = gate.Variable };
            }).Select(x => new
            {
                x.s.Id, x.s.EmployeeId, x.s.EmployeeCode, x.s.Name, x.s.Department, x.s.Designation, x.s.WorkingDays, x.s.LopDays, x.s.Basic, x.s.Hra, x.s.Conveyance,
                x.s.OtherAllowance, x.s.PiMonthly, x.s.VariablePercent, x.s.PiEarned, x.s.Gross, x.s.EarnedGross, x.s.LopAmount, x.s.Pf, x.s.Esi, x.s.Pt, x.s.Lwf,
                x.s.Tds, x.s.Loan, x.s.TotalDeductions, x.s.RoundOff, x.s.Net, x.s.EmployerPf, x.s.EmployerEsi, x.s.EmployerCost, x.s.Remarks, x.s.Verified,
                x.s.VerifiedAt, x.AttendanceOk, x.VariableOk
            }));
        });

        runs.MapPost("/{id:int}/payslips/generate", async (int id, HrmsDbContext db, Audit audit, CancellationToken ct) =>
        {
            var run = await db.Set<PayrollRun>().FirstOrDefaultAsync(x => x.Id == id, ct);
            if (run is null) return ApiErrors.NotFound("Payroll run");
            if (run.Status is PayrollRunStatus.Published or PayrollRunStatus.Reviewed) return ApiErrors.Problem("Reopen the run to recompute payslips.", 409);
            var n = await PayrollEngine.GeneratePayslipsAsync(db, run, ct);
            audit.Log("Generate", "Payslip", id, $"{n} payslip(s)");
            await db.SaveChangesAsync(ct);
            return Results.Ok(new { Generated = n });
        });

        runs.MapPut("/{id:int}/payslips/{slipId:int}", async (int id, int slipId, UpdatePayslip r, HrmsDbContext db, Audit audit, CancellationToken ct) =>
        {
            var p = await db.Set<Payslip>().Include(x => x.Run).FirstOrDefaultAsync(x => x.Id == slipId && x.RunId == id, ct);
            if (p is null) return ApiErrors.NotFound("Payslip");
            if (p.Run!.Status is PayrollRunStatus.Published or PayrollRunStatus.Reviewed) return ApiErrors.Problem("Reopen the run to edit payslips.", 409);
            if (p.Verified) return ApiErrors.Problem("Un-verify the payslip before editing it.", 409);
            if (new[] { r.Pt, r.Lwf, r.Tds, r.Loan }.Any(v => v < 0 || v > 1_000_000)) return ApiErrors.Validation("tds", "Deductions must be between 0 and 10,00,000.");
            if (p.RevisionId is not { } revId) return ApiErrors.Problem("This payslip has no salary revision.", 409);
            var rev = await db.Set<SalaryRevision>().AsNoTracking().FirstAsync(x => x.Id == revId, ct);
            p.Pt = r.Pt; p.Lwf = r.Lwf; p.Tds = r.Tds; p.Loan = r.Loan; p.Remarks = string.IsNullOrWhiteSpace(r.Remarks) ? null : r.Remarks.Trim();
            PayrollEngine.Compute(p, rev, p.WorkingDays, p.LopDays, p.VariablePercent, false);
            if (p.Net < 0) return ApiErrors.Validation("tds", "Deductions exceed gross pay.");
            audit.Log("Update", "Payslip", slipId, $"PT {r.Pt} LWF {r.Lwf} TDS {r.Tds} Loan {r.Loan}");
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        });

        runs.MapPost("/{id:int}/payslips/verify", async (int id, VerifyPayslips r, HrmsDbContext db, CurrentUser me, Audit audit, CancellationToken ct) =>
        {
            var run = await db.Set<PayrollRun>().AsNoTracking().FirstOrDefaultAsync(x => x.Id == id, ct);
            if (run is null) return ApiErrors.NotFound("Payroll run");
            if (run.Status is PayrollRunStatus.Published or PayrollRunStatus.Reviewed) return ApiErrors.Problem("Reopen the run to change payslip verification.", 409);
            var gates = await GatesAsync(db, run, ct);
            var slips = await db.Set<Payslip>().Where(p => p.RunId == id && r.Ids.Contains(p.Id)).ToListAsync(ct);
            int n = 0, blocked = 0;
            foreach (var p in slips)
            {
                if (r.Verified)
                {
                    if (p.Verified) continue;
                    var gate = gates.GetValueOrDefault(p.EmployeeId);
                    if (!gate.Attendance || !gate.Variable) { blocked++; continue; }
                    p.Verified = true; p.VerifiedAt = DateTime.UtcNow; p.VerifiedById = me.EmployeeId; n++;
                }
                else if (p.Verified) { p.Verified = false; p.VerifiedAt = null; p.VerifiedById = null; n++; }
            }
            audit.Log(r.Verified ? "Verify" : "Unverify", "Payslip", id, $"{n} payslip(s)");
            await db.SaveChangesAsync(ct);
            return Results.Ok(new { Updated = n, Blocked = blocked });
        });

        g.MapGet("/payslips/{id:int}", async (int id, HrmsDbContext db, CompanyOptions co, CancellationToken ct) =>
        {
            var doc = await PayslipDocAsync(db, co, id, null, false, ct);
            return doc is null ? ApiErrors.NotFound("Payslip") : Results.Ok(doc);
        }).RequireAuthorization(Policies.Hr);
    }

    private sealed record VariableRow(int EmployeeId, string EmployeeCode, string Name, string Department, string? Manager, bool HasVariable, decimal PiMonthly,
        int? CardId, decimal? Attendance, decimal? Performance, decimal? Technical, decimal? Discipline, decimal? Additional, decimal? Total, decimal? Final, string Status, string? Remarks);

    private static async Task<List<VariableRow>> VariableRowsAsync(HrmsDbContext db, int runId, int year, int month, CancellationToken ct)
    {
        var (_, to) = PayrollEngine.MonthRange(year, month);
        var emps = await db.Set<PayrollAttendance>().AsNoTracking().Where(a => a.RunId == runId).OrderBy(a => a.Employee!.FirstName).Select(a => new
        {
            a.EmployeeId, a.Employee!.EmployeeCode, Name = a.Employee.FirstName + " " + a.Employee.LastName, Department = a.Employee.Department!.Name,
            Manager = a.Employee.Manager != null ? a.Employee.Manager.FirstName + " " + a.Employee.Manager.LastName : null
        }).ToListAsync(ct);
        var ids = emps.Select(e => e.EmployeeId).ToList();
        var revs = await PayrollEngine.CurrentRevisionsAsync(db, ids, to, ct);
        var cards = await db.Set<VariableScorecard>().AsNoTracking().Where(c => c.Year == year && c.Month == month && ids.Contains(c.EmployeeId)).ToDictionaryAsync(c => c.EmployeeId, ct);
        return emps.Select(e =>
        {
            var rev = revs.GetValueOrDefault(e.EmployeeId);
            var has = rev is { Pi: > 0 };
            var c = cards.GetValueOrDefault(e.EmployeeId);
            var status = !has ? "NotApplicable" : c is null ? "NotScored" : c.Status.ToString();
            return new VariableRow(e.EmployeeId, e.EmployeeCode, e.Name, e.Department, e.Manager, has, rev?.Pi ?? 0, c?.Id, c?.Attendance, c?.Performance, c?.Technical,
                c?.Discipline, c is null ? null : c.AddAttendance + c.AddPerformance + c.AddTechnical, c?.Total, c?.Final, status, c?.Remarks);
        }).ToList();
    }

    private static async Task<Dictionary<int, (bool Attendance, bool Variable)>> GatesAsync(HrmsDbContext db, PayrollRun run, CancellationToken ct)
    {
        var att = await db.Set<PayrollAttendance>().AsNoTracking().Where(a => a.RunId == run.Id).Select(a => new { a.EmployeeId, a.Status }).ToListAsync(ct);
        var vars = await VariableRowsAsync(db, run.Id, run.Year, run.Month, ct);
        var varBy = vars.ToDictionary(v => v.EmployeeId);
        return att.ToDictionary(a => a.EmployeeId, a =>
        {
            var v = varBy.GetValueOrDefault(a.EmployeeId);
            return (a.Status == PayVerifyStatus.HrVerified, v is null || !v.HasVariable || v.Status == "HrVerified");
        });
    }

    // ================================================================ Payslip document (shared by HR preview + employee view)
    private static async Task<object?> PayslipDocAsync(HrmsDbContext db, CompanyOptions co, int payslipId, int? employeeId, bool publishedOnly, CancellationToken ct)
    {
        var q = db.Set<Payslip>().AsNoTracking().Where(p => p.Id == payslipId);
        if (employeeId is not null) q = q.Where(p => p.EmployeeId == employeeId);
        if (publishedOnly) q = q.Where(p => p.Run!.Status == PayrollRunStatus.Published);
        var x = await q.Select(p => new
        {
            P = p, p.Run!.Year, p.Run.Month, Status = p.Run.Status.ToString(), p.Run.PublishedAt,
            p.Employee!.EmployeeCode, Name = p.Employee.FirstName + " " + p.Employee.LastName, p.Employee.DateOfJoining, p.Employee.Email
        }).FirstOrDefaultAsync(ct);
        if (x is null) return null;
        var p = x.P;
        var prof = await db.Set<PayProfile>().AsNoTracking().FirstOrDefaultAsync(pp => pp.EmployeeId == p.EmployeeId, ct);
        var earnings = new List<object>
        {
            new { Label = "Basic", Amount = p.Basic }, new { Label = "House rent allowance", Amount = p.Hra },
            new { Label = "Conveyance", Amount = p.Conveyance }, new { Label = "Other allowance", Amount = p.OtherAllowance },
        };
        if (p.VariablePercent is { } vp) earnings.Add(new { Label = $"Performance incentive ({vp:0.#}%)", Amount = p.PiEarned });
        var deductions = new List<object>();
        void D(string label, decimal amount, bool always = false) { if (always || amount != 0) deductions.Add(new { Label = label, Amount = amount }); }
        D("Provident fund", p.Pf, true); D("ESI", p.Esi); D("Professional tax", p.Pt); D("Labour welfare fund", p.Lwf); D("Income tax (TDS)", p.Tds);
        D("Loan / advance recovery", p.Loan); D($"Loss of pay ({p.LopDays:0.#} day{(p.LopDays == 1 ? "" : "s")})", p.LopAmount);
        return new
        {
            p.Id, x.Year, x.Month, MonthName = MonthName(x.Year, x.Month), RunStatus = x.Status, x.PublishedAt, Company = co.Name,
            Employee = new
            {
                Code = x.EmployeeCode, x.Name, p.Designation, p.Department, x.DateOfJoining, BankName = prof?.BankName,
                Account = PayrollEngine.Mask(prof?.AccountNumber), Pan = prof?.Pan, Uan = prof?.Uan, PfNumber = prof?.PfNumber
            },
            p.WorkingDays, p.LopDays, PaidDays = p.WorkingDays - p.LopDays, Earnings = earnings, Deductions = deductions,
            p.Gross, p.TotalDeductions, p.RoundOff, p.Net, p.EmployerPf, p.EmployerEsi, p.EmployerCost, p.VariablePercent
        };
    }

    // ================================================================ Employee self-service
    private static string Sign(JwtOptions jwt, string payload)
    {
        using var h = new HMACSHA256(Encoding.UTF8.GetBytes(jwt.Key + "|payroll-unlock"));
        return Convert.ToHexString(h.ComputeHash(Encoding.UTF8.GetBytes(payload)));
    }

    private static bool ValidToken(JwtOptions jwt, int userId, string? token)
    {
        if (string.IsNullOrEmpty(token)) return false;
        var parts = token.Split('.');
        if (parts.Length != 3 || parts[0] != userId.ToString() || !long.TryParse(parts[1], out var exp)) return false;
        if (DateTimeOffset.UtcNow.ToUnixTimeSeconds() > exp) return false;
        return CryptographicOperations.FixedTimeEquals(Encoding.UTF8.GetBytes(Sign(jwt, $"{parts[0]}.{parts[1]}")), Encoding.UTF8.GetBytes(parts[2]));
    }

    private static void MapMine(RouteGroupBuilder g)
    {
        g.MapGet("/my/payslips", async (HrmsDbContext db, CurrentUser me, CancellationToken ct) =>
            Results.Ok(await db.Set<Payslip>().AsNoTracking().Where(p => p.EmployeeId == me.EmployeeId && p.Run!.Status == PayrollRunStatus.Published)
                .OrderByDescending(p => p.Run!.Year).ThenByDescending(p => p.Run!.Month)
                .Select(p => new { p.Id, p.Run!.Year, p.Run.Month, p.Run.PublishedAt, p.WorkingDays, p.LopDays }).ToListAsync(ct)));

        g.MapGet("/my/profile", async (HrmsDbContext db, CurrentUser me, CancellationToken ct) =>
        {
            var p = await db.Set<PayProfile>().AsNoTracking().FirstOrDefaultAsync(x => x.EmployeeId == me.EmployeeId, ct);
            return Results.Ok(ProfileDto(p, me.EmployeeId, true));
        });

        // "Confirm your password to view salary" — replaces the legacy OTP. Returns a short-lived signed token.
        g.MapPost("/unlock", async (UnlockRequest r, HrmsDbContext db, CurrentUser me, JwtOptions jwt, Audit audit, CancellationToken ct) =>
        {
            if (string.IsNullOrEmpty(r.Password)) return ApiErrors.Validation("password", "Enter your password.");
            var user = await db.Users.FirstOrDefaultAsync(u => u.Id == me.UserId && u.IsActive, ct);
            if (user is null) return ApiErrors.Forbidden();
            if (new PasswordHasher<AppUser>().VerifyHashedPassword(user, user.PasswordHash, r.Password) == PasswordVerificationResult.Failed)
            {
                audit.Log("PayrollUnlockFailed", "User", user.Id);
                await db.SaveChangesAsync(ct);
                // 400 (not 401) so the client doesn't treat it as an expired session.
                return ApiErrors.Validation("password", "That password is incorrect.");
            }
            var exp = DateTimeOffset.UtcNow.AddMinutes(10);
            var payload = $"{user.Id}.{exp.ToUnixTimeSeconds()}";
            audit.Log("PayrollUnlock", "User", user.Id);
            await db.SaveChangesAsync(ct);
            return Results.Ok(new { Token = $"{payload}.{Sign(jwt, payload)}", ExpiresAt = exp.UtcDateTime });
        }).RequireRateLimiting("login");

        g.MapPost("/my/payslips/{id:int}/view", async (int id, ViewPayslip r, HrmsDbContext db, CurrentUser me, CompanyOptions co, JwtOptions jwt, CancellationToken ct) =>
        {
            if (!ValidToken(jwt, me.UserId, r.Token)) return ApiErrors.Problem("Your salary view has locked. Confirm your password again.", 403);
            var doc = await PayslipDocAsync(db, co, id, me.EmployeeId, true, ct);
            return doc is null ? ApiErrors.NotFound("Payslip") : Results.Ok(doc);
        });

        g.MapPost("/my/salary", async (ViewPayslip r, HrmsDbContext db, CurrentUser me, Clock clock, JwtOptions jwt, CancellationToken ct) =>
        {
            if (!ValidToken(jwt, me.UserId, r.Token)) return ApiErrors.Problem("Your salary view has locked. Confirm your password again.", 403);
            var rev = (await PayrollEngine.CurrentRevisionsAsync(db, [me.EmployeeId], clock.Today, ct)).GetValueOrDefault(me.EmployeeId);
            return Results.Ok(rev is null ? null : RevisionDto(rev, null));
        });
    }

    // ================================================================ Cost report
    private static void MapCost(RouteGroupBuilder g)
    {
        g.MapGet("/cost", async (int year, int month, HrmsDbContext db, CancellationToken ct) =>
        {
            if (month is < 1 or > 12 || year is < 2000 or > 2100) return ApiErrors.Validation("month", "Pick a valid month.");
            var (from, to) = PayrollEngine.MonthRange(year, month);
            var run = await db.Set<PayrollRun>().AsNoTracking().FirstOrDefaultAsync(r => r.Year == year && r.Month == month, ct);

            // Monthly cost per employee: payroll employer cost when a run exists, otherwise the CTC from the current revision.
            Dictionary<int, decimal> cost;
            string basis;
            if (run is not null && await db.Set<Payslip>().AnyAsync(p => p.RunId == run.Id, ct))
            {
                cost = await db.Set<Payslip>().AsNoTracking().Where(p => p.RunId == run.Id).ToDictionaryAsync(p => p.EmployeeId, p => p.EmployerCost, ct);
                basis = run.Status == PayrollRunStatus.Published ? "Published payroll" : "Draft payroll";
            }
            else
            {
                var emps = await PayrollEngine.EligibleEmployeesAsync(db, year, month, ct);
                var revs = await PayrollEngine.CurrentRevisionsAsync(db, emps.Select(e => e.Id).ToList(), to, ct);
                cost = revs.ToDictionary(r => r.Key, r => Math.Round(r.Value.AnnualCtc / 12, 2));
                basis = "Salary CTC (no payroll run)";
            }
            var ids = cost.Keys.ToList();
            var people = await db.Employees.AsNoTracking().Where(e => ids.Contains(e.Id))
                .Select(e => new { e.Id, e.DepartmentId, Department = e.Department!.Name }).ToListAsync(ct);
            var hours = await db.TimesheetEntries.AsNoTracking().Where(t => t.Date >= from && t.Date <= to && ids.Contains(t.Week!.EmployeeId))
                .GroupBy(t => new { t.Week!.EmployeeId, t.ProjectId }).Select(x => new { x.Key.EmployeeId, x.Key.ProjectId, Hours = x.Sum(t => t.Hours) }).ToListAsync(ct);
            var projects = await db.Projects.AsNoTracking().Select(p => new { p.Id, p.Code, p.Name, p.Color }).ToDictionaryAsync(p => p.Id, ct);
            var empHours = hours.GroupBy(h => h.EmployeeId).ToDictionary(x => x.Key, x => x.Sum(h => h.Hours));

            var byDept = people.GroupBy(p => p.Department).Select(x =>
            {
                var c = x.Sum(p => cost[p.Id]);
                var h = x.Sum(p => empHours.GetValueOrDefault(p.Id));
                return new { Department = x.Key, Headcount = x.Count(), Logging = x.Count(p => empHours.ContainsKey(p.Id)), Cost = c, Hours = h, CostPerHour = h > 0 ? Math.Round(c / h, 2) : (decimal?)null };
            }).OrderByDescending(x => x.Cost).ToList();

            // Project cost: each employee's monthly cost split across projects in proportion to logged hours.
            var byProject = hours.GroupBy(h => h.ProjectId).Select(x =>
            {
                var c = x.Sum(h => empHours[h.EmployeeId] > 0 ? cost[h.EmployeeId] * h.Hours / empHours[h.EmployeeId] : 0);
                var hrs = x.Sum(h => h.Hours);
                var p = projects.GetValueOrDefault(x.Key);
                return new { ProjectId = x.Key, Code = p?.Code ?? "?", Name = p?.Name ?? "Unknown", Color = p?.Color ?? "#64748b", People = x.Select(h => h.EmployeeId).Distinct().Count(),
                    Hours = hrs, Cost = Math.Round(c, 2), CostPerHour = hrs > 0 ? Math.Round(c / hrs, 2) : 0 };
            }).OrderByDescending(x => x.Cost).ToList();

            var totalCost = cost.Values.Sum();
            var totalHours = empHours.Values.Sum();
            var allocated = byProject.Sum(p => p.Cost);
            return Results.Ok(new
            {
                Year = year, Month = month, Basis = basis, Headcount = ids.Count, TotalCost = totalCost, TotalHours = totalHours,
                CostPerHour = totalHours > 0 ? Math.Round(totalCost / totalHours, 2) : (decimal?)null,
                AllocatedCost = allocated, UnallocatedCost = totalCost - allocated, ByDepartment = byDept, ByProject = byProject
            });
        }).RequireAuthorization(Policies.Hr);

        g.MapGet("/overview", async (HrmsDbContext db, Clock clock, CancellationToken ct) =>
        {
            var today = clock.Today;
            var current = await PayrollEngine.CurrentRevisionsAsync(db, null, today, ct);
            var activeIds = await db.Employees.AsNoTracking().Where(e => e.Status != EmployeeStatus.Exited).Select(e => e.Id).ToListAsync(ct);
            var withSalary = activeIds.Count(current.ContainsKey);
            var annualCtc = activeIds.Where(current.ContainsKey).Sum(i => current[i].AnnualCtc);
            var lastPublished = await db.Set<PayrollRun>().AsNoTracking().Where(r => r.Status == PayrollRunStatus.Published)
                .OrderByDescending(r => r.Year).ThenByDescending(r => r.Month)
                .Select(r => new { r.Id, r.Year, r.Month, Net = r.Payslips.Sum(p => (decimal?)p.Net) ?? 0, Cost = r.Payslips.Sum(p => (decimal?)p.EmployerCost) ?? 0, Headcount = r.Payslips.Count() })
                .FirstOrDefaultAsync(ct);
            var pendingCards = await db.Set<VariableScorecard>().CountAsync(c => c.Year == today.Year && c.Month == today.Month && c.Status != PayVerifyStatus.HrVerified, ct);
            var missingProfiles = activeIds.Count - await db.Set<PayProfile>().CountAsync(p => activeIds.Contains(p.EmployeeId) && p.AccountNumber != null && p.Pan != null, ct);
            var trend = await db.Set<PayrollRun>().AsNoTracking().OrderByDescending(r => r.Year).ThenByDescending(r => r.Month).Take(6)
                .Select(r => new { r.Year, r.Month, Gross = r.Payslips.Sum(p => (decimal?)p.Gross) ?? 0, Net = r.Payslips.Sum(p => (decimal?)p.Net) ?? 0, Cost = r.Payslips.Sum(p => (decimal?)p.EmployerCost) ?? 0 })
                .ToListAsync(ct);
            trend.Reverse();
            return Results.Ok(new
            {
                Employees = activeIds.Count, WithSalary = withSalary, WithoutSalary = activeIds.Count - withSalary, AnnualCtc = annualCtc,
                LastPublished = lastPublished, PendingScorecards = pendingCards, MissingProfiles = missingProfiles, Trend = trend
            });
        }).RequireAuthorization(Policies.Hr);
    }
}
