using Hrms.Api.Common;
using Hrms.Api.Features;
using Microsoft.EntityFrameworkCore;

namespace Hrms.Api.Data;

/// <summary>Demo payroll data: grades, a salary history for every active employee, pay profiles, scorecards,
/// one published run for last month and a draft run for the current month. Idempotent and deterministic.</summary>
public static class PayrollSeed
{
    public static async Task SeedAsync(HrmsDbContext db, Clock clock, CancellationToken ct = default)
    {
        if (await db.Set<SalaryGrade>().AnyAsync(ct)) return;
        if (!await db.Employees.AnyAsync(ct)) return;

        var rnd = new Random(4242);
        var today = clock.Today;
        var weekend = new CompanyOptions().WeekendDays;
        bool IsWeekend(DateOnly d) => weekend.Contains(d.DayOfWeek);

        // ---------------- Grades (monthly) ----------------
        static decimal Pf(decimal basic) => Math.Min(1800, Math.Round(basic * 0.12m));
        static decimal Esi(decimal gross, decimal rate) => gross <= 21000 ? Math.Ceiling(gross * rate) : 0;
        SalaryGrade Grade(string name, decimal basic, decimal hra, decimal conv, decimal other)
        {
            var gross = basic + hra + conv + other;
            return new SalaryGrade
            {
                Name = name, Basic = basic, Hra = hra, Conveyance = conv, OtherAllowance = other,
                EmployeePf = Pf(basic), EmployerPf = Pf(basic), EmployeeEsi = Esi(gross, 0.0075m), EmployerEsi = Esi(gross, 0.0325m),
                EffectiveFrom = new DateOnly(today.Year - 2, 4, 1), IsActive = true
            };
        }
        var grades = new List<SalaryGrade>
        {
            Grade("G1 · Trainee", 8000, 3200, 1600, 2200),
            Grade("G2 · Associate", 12000, 4800, 1600, 3600),
            Grade("G3 · Professional", 18000, 7200, 1600, 6200),
            Grade("G4 · Senior professional", 28000, 11200, 1600, 9200),
            Grade("G5 · Lead / Manager", 42000, 16800, 1600, 13600),
            Grade("G6 · Leadership", 75000, 30000, 1600, 23400),
        };
        grades[0].Notes = "Interns and trainees — ESI applicable.";
        grades[5].Notes = "Directors and above.";
        db.AddRange(grades);
        await db.SaveChangesAsync(ct);

        SalaryGrade ForLevel(int level) => level switch { <= 1 => grades[0], <= 3 => grades[1], 4 => grades[2], 5 => grades[3], <= 7 => grades[4], _ => grades[5] };

        // ---------------- Revisions ----------------
        var emps = await db.Employees.AsNoTracking().Where(e => e.Status != EmployeeStatus.Exited).OrderBy(e => e.Id)
            .Select(e => new { e.Id, e.DateOfJoining, e.ManagerId, Level = e.Designation!.Level, Title = e.Designation.Title }).ToListAsync(ct);
        var lastApril = new DateOnly(today.Month >= 4 ? today.Year : today.Year - 1, 4, 1);
        var seq = 100;
        static decimal R100(decimal v) => Math.Round(v / 100, MidpointRounding.AwayFromZero) * 100;

        SalaryRevision Make(int empId, SalaryGrade? grade, SalaryGrade basis, decimal factor, bool pi, SalaryRevisionType type, DateOnly effective, string title)
        {
            var basic = R100(basis.Basic * factor); var hra = R100(basis.Hra * factor); var conv = basis.Conveyance; var other = R100(basis.OtherAllowance * factor);
            var gross = basic + hra + conv + other;
            var piMonthly = pi ? R100(gross * 0.10m) : 0;
            var r = new SalaryRevision
            {
                EmployeeId = empId, GradeId = grade?.Id, Type = type, LetterNumber = $"STS/HR/{effective.Year}/{seq++:0000}",
                GivenDate = effective.AddDays(-rnd.Next(5, 20)), EffectiveFrom = new DateOnly(effective.Year, effective.Month, 1), Designation = title,
                Basic = basic, Hra = hra, Conveyance = conv, OtherAllowance = other, Pi = piMonthly,
                Pf = Pf(basic), Esi = Esi(gross, 0.0075m), EmployerPf = Pf(basic), EmployerEsi = Esi(gross, 0.0325m), Accepted = true
            };
            r.AnnualFixed = (gross + r.EmployerPf + r.EmployerEsi) * 12;
            r.AnnualPi = piMonthly * 12;
            r.AnnualCtc = r.AnnualFixed + r.AnnualPi;
            return r;
        }

        var revisions = new List<SalaryRevision>();
        foreach (var e in emps)
        {
            var grade = ForLevel(e.Level);
            var factor = 1 + rnd.Next(-5, 9) / 100m;
            var pi = e.Level >= 3;
            if (e.DateOfJoining < lastApril.AddMonths(-3))
            {
                var hike = 1 + rnd.Next(7, 16) / 100m;
                revisions.Add(Make(e.Id, grade, grade, factor / hike, pi, SalaryRevisionType.Joining, e.DateOfJoining, e.Title));
                if (e.DateOfJoining.AddMonths(6) < lastApril && rnd.Next(3) == 0)
                    revisions.Add(Make(e.Id, grade, grade, factor / hike * 1.04m, pi, SalaryRevisionType.Confirmation, e.DateOfJoining.AddMonths(6), e.Title));
                revisions.Add(Make(e.Id, grade, grade, factor, pi, SalaryRevisionType.Increment, lastApril, e.Title));
            }
            else
            {
                revisions.Add(Make(e.Id, grade, grade, factor, pi, SalaryRevisionType.Joining, e.DateOfJoining, e.Title));
            }
        }
        // One pending (not yet accepted) increment letter for the demo.
        if (emps.Count > 3)
        {
            var e = emps[3];
            var nr = Make(e.Id, ForLevel(e.Level), ForLevel(e.Level), 1.18m, e.Level >= 3, SalaryRevisionType.Increment, today.AddMonths(1), e.Title);
            nr.Accepted = false; nr.Remarks = "Awaiting employee acceptance.";
            revisions.Add(nr);
        }
        db.AddRange(revisions);

        // ---------------- Pay profiles ----------------
        var banks = new[] { ("Kaveri Bank", "KAVB"), ("Coastal Union Bank", "CUBX"), ("Deccan Co-operative Bank", "DCCB"), ("Metro Federal Bank", "MFBL") };
        string Letters(int n) => new(Enumerable.Range(0, n).Select(_ => (char)('A' + rnd.Next(26))).ToArray());
        string Digits(int n) => new(Enumerable.Range(0, n).Select(_ => (char)('0' + rnd.Next(10))).ToArray());
        for (var i = 0; i < emps.Count; i++)
        {
            if (i % 17 == 5) continue; // a few missing profiles for HR to complete
            var (bank, code) = banks[rnd.Next(banks.Length)];
            db.Add(new PayProfile
            {
                EmployeeId = emps[i].Id, BankName = bank, AccountNumber = "5010" + Digits(10), Ifsc = $"{code}0{Digits(6)}",
                Pan = $"{Letters(3)}P{Letters(1)}{Digits(4)}{Letters(1)}", Uan = "10" + Digits(10),
                PfNumber = $"TN/MAS/{Digits(7)}/{Digits(3)}", EsiNumber = rnd.Next(4) == 0 ? Digits(10) : null
            });
        }
        await db.SaveChangesAsync(ct);

        // ---------------- Scorecards (2 previous months verified, current month in progress) ----------------
        var hrEmpId = await db.Users.AsNoTracking().Where(u => u.Role == Role.HR).OrderBy(u => u.Id).Select(u => (int?)u.EmployeeId).FirstOrDefaultAsync(ct)
                      ?? await db.Users.AsNoTracking().Where(u => u.Role == Role.Admin).Select(u => u.EmployeeId).FirstAsync(ct);
        var withPi = revisions.Where(r => r.Accepted && r.Pi > 0).Select(r => r.EmployeeId).ToHashSet();
        var thisMonth = new DateOnly(today.Year, today.Month, 1);
        var remarks = new[] { "Led the release hotfix over the weekend.", "Mentored two new joiners.", "Closed a critical client escalation.", "Automated the regression suite." };
        foreach (var offset in new[] { -2, -1, 0 })
        {
            var m = thisMonth.AddMonths(offset);
            var (mFrom, mTo) = PayrollEngine.MonthRange(m.Year, m.Month);
            var people = emps.Where(e => withPi.Contains(e.Id) && e.DateOfJoining <= mTo).ToList();
            var att = await PayrollEngine.ComputeAttendanceAsync(db, m.Year, m.Month, IsWeekend, today,
                people.Select(p => new PayrollEngine.EmpInfo(p.Id, p.DateOfJoining, null)).ToList(), ct);
            var attBy = att.ToDictionary(a => a.EmployeeId);
            foreach (var p in people)
            {
                if (offset == 0 && rnd.Next(10) < 4) continue; // not scored yet this month
                var a = attBy[p.Id];
                var denom = a.WorkingDays - a.NotJoinedDays;
                var attScore = denom <= 0 ? 0 : Math.Min(20, Math.Round(a.PresentDays / denom * 40, MidpointRounding.AwayFromZero) / 2);
                var bonus = rnd.Next(10) == 0;
                var status = offset < 0 ? PayVerifyStatus.HrVerified : rnd.Next(2) == 0 ? PayVerifyStatus.TlVerified : PayVerifyStatus.Pending;
                var scorer = p.ManagerId ?? hrEmpId;
                var at = mTo.ToDateTime(new TimeOnly(12, 0)).AddDays(offset < 0 ? 3 : -5);
                db.Add(new VariableScorecard
                {
                    EmployeeId = p.Id, Year = m.Year, Month = m.Month, Attendance = attScore, Performance = rnd.Next(24, 41), Technical = rnd.Next(17, 31),
                    Discipline = rnd.Next(6, 11), AddPerformance = bonus ? 5 : 0, Remarks = bonus ? remarks[rnd.Next(remarks.Length)] : null,
                    Status = status, ScoredById = scorer,
                    TlVerifiedById = status != PayVerifyStatus.Pending ? scorer : null, TlVerifiedAt = status != PayVerifyStatus.Pending ? at : null,
                    HrVerifiedById = status == PayVerifyStatus.HrVerified ? hrEmpId : null, HrVerifiedAt = status == PayVerifyStatus.HrVerified ? at.AddDays(1) : null,
                    UpdatedAt = at
                });
            }
        }
        await db.SaveChangesAsync(ct);

        // ---------------- Published run: last month ----------------
        var last = thisMonth.AddMonths(-1);
        var lastEmps = await PayrollEngine.EligibleEmployeesAsync(db, last.Year, last.Month, ct);
        var lines = await PayrollEngine.ComputeAttendanceAsync(db, last.Year, last.Month, IsWeekend, today, lastEmps, ct);
        var verifiedAt = thisMonth.AddDays(1).ToDateTime(new TimeOnly(10, 0));
        foreach (var l in lines)
        {
            if (l.ComputedLop > 0 && rnd.Next(4) == 0)
            {
                l.FinalLop = Math.Max(0, l.ComputedLop - 1);
                l.Remarks = "Regularised one day — forgot to clock in.";
            }
            l.Status = PayVerifyStatus.HrVerified;
            l.TlVerifiedAt = verifiedAt; l.HrVerifiedAt = verifiedAt.AddHours(4); l.HrVerifiedById = hrEmpId;
        }
        var published = new PayrollRun
        {
            Year = last.Year, Month = last.Month, Status = PayrollRunStatus.Draft, CreatedById = hrEmpId,
            WorkingDays = lines.FirstOrDefault()?.WorkingDays ?? 0, Attendance = lines, CreatedAt = verifiedAt.AddDays(-1)
        };
        db.Add(published);
        await db.SaveChangesAsync(ct);
        await PayrollEngine.GeneratePayslipsAsync(db, published, ct);
        await db.SaveChangesAsync(ct);
        var slips = await db.Set<Payslip>().Where(p => p.RunId == published.Id).ToListAsync(ct);
        foreach (var s in slips)
        {
            if (rnd.Next(8) == 0 && s.EarnedGross > 40000)
            {
                var rev = revisions.First(r => r.Id == s.RevisionId);
                s.Tds = R100(s.EarnedGross * 0.05m);
                PayrollEngine.Compute(s, rev, s.WorkingDays, s.LopDays, s.VariablePercent, false);
            }
            s.Verified = true; s.VerifiedAt = verifiedAt.AddDays(1); s.VerifiedById = hrEmpId;
            db.Notifications.Add(new Notification { EmployeeId = s.EmployeeId, Title = "Payslip available", Message = $"Your payslip for {last:MMMM yyyy} is ready.", Link = "/payroll/payslips", CreatedAt = verifiedAt.AddDays(2) });
        }
        published.Status = PayrollRunStatus.Published;
        published.PublishedAt = verifiedAt.AddDays(2);
        await db.SaveChangesAsync(ct);

        // ---------------- Draft run: current month ----------------
        var curEmps = await PayrollEngine.EligibleEmployeesAsync(db, thisMonth.Year, thisMonth.Month, ct);
        var curLines = await PayrollEngine.ComputeAttendanceAsync(db, thisMonth.Year, thisMonth.Month, IsWeekend, today, curEmps, ct);
        foreach (var l in curLines.Where((_, i) => i % 3 == 0)) { l.Status = PayVerifyStatus.TlVerified; l.TlVerifiedAt = DateTime.UtcNow.AddHours(-6); }
        db.Add(new PayrollRun
        {
            Year = thisMonth.Year, Month = thisMonth.Month, Status = PayrollRunStatus.Draft, CreatedById = hrEmpId,
            WorkingDays = curLines.FirstOrDefault()?.WorkingDays ?? 0, Attendance = curLines, Notes = "Month in progress — refresh attendance before verifying."
        });
        await db.SaveChangesAsync(ct);
    }
}
