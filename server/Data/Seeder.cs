using Hrms.Api.Common;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;

namespace Hrms.Api.Data;

/// <summary>
/// Development/demo seed. Runs only when the database is empty and Seed:Enabled is true.
/// Login accounts and their password come from configuration (Seed section) — see appsettings.Development.json.
/// </summary>
public static class Seeder
{
    /// <summary>
    /// Development-only personal logins (Seed:DevLogins). Runs on every startup and is idempotent: creates the employee + account
    /// if missing, and resets the password to the configured value. Login can be a plain username (e.g. "jose") — no email needed.
    /// </summary>
    public static async Task EnsureDevLoginsAsync(HrmsDbContext db, IConfiguration config, Clock clock, ILogger logger)
    {
        var hasher = new PasswordHasher<AppUser>();
        foreach (var entry in config.GetSection("Seed:DevLogins").GetChildren())
        {
            var login = entry["Login"]?.Trim().ToLowerInvariant();
            var password = entry["Password"];
            if (string.IsNullOrWhiteSpace(login) || string.IsNullOrWhiteSpace(password)) continue;
            var role = Enum.TryParse<Role>(entry["Role"], true, out var r) ? r : Role.Admin;

            var user = await db.Users.FirstOrDefaultAsync(u => u.Email == login);
            if (user is null)
            {
                // Place the person next to the company's admin (same department/designation) so every screen has data to show.
                var template = await db.Users.Where(u => u.Role == Role.Admin).Select(u => u.Employee).FirstOrDefaultAsync()
                    ?? await db.Employees.FirstOrDefaultAsync();
                if (template is null) { logger.LogWarning("Dev login {Login} skipped: no employees yet.", login); continue; }

                var codes = await db.Employees.Select(e => e.EmployeeCode).ToListAsync();
                var next = codes.Select(c => int.TryParse(c.Replace("STS-", ""), out var n) ? n : 0).DefaultIfEmpty(0).Max() + 1;
                var emp = new Employee
                {
                    EmployeeCode = $"STS-{next:D4}", FirstName = entry["FirstName"] ?? login, LastName = entry["LastName"] ?? "",
                    Email = $"{login}@sts-hrms.local", Gender = Gender.Male, DateOfJoining = clock.Today.AddYears(-1),
                    DepartmentId = template.DepartmentId, DesignationId = template.DesignationId, ManagerId = template.ManagerId,
                    EmploymentType = EmploymentType.FullTime, Status = EmployeeStatus.Active, WorkMode = WorkMode.Office, WorkLocation = "Chennai"
                };
                db.Employees.Add(emp);
                await db.SaveChangesAsync();

                foreach (var t in await db.LeaveTypes.ToListAsync())
                    db.LeaveAllocations.Add(new LeaveAllocation { EmployeeId = emp.Id, LeaveTypeId = t.Id, Year = clock.Today.Year, Allocated = t.AnnualQuota });
                user = new AppUser { EmployeeId = emp.Id, Email = login, PasswordHash = "", Role = role };
                db.Users.Add(user);
                logger.LogInformation("Created dev login {Login} ({Role}).", login, role);
            }
            user.PasswordHash = hasher.HashPassword(user, password);
            user.Role = role; user.IsActive = true; user.FailedLogins = 0; user.LockedUntil = null; user.MustChangePassword = false;
            await db.SaveChangesAsync();
        }
    }

    public static async Task SeedAsync(HrmsDbContext db, IConfiguration config, Clock clock, CompanyOptions co, ILogger logger)
    {
        if (await db.Employees.AnyAsync()) return;
        var password = config["Seed:DefaultPassword"];
        if (string.IsNullOrWhiteSpace(password))
        {
            logger.LogWarning("Seed skipped: Seed:DefaultPassword is not configured.");
            return;
        }
        logger.LogInformation("Seeding demo data...");
        var rnd = new Random(42);
        var today = clock.Today;

        var depts = new[]
        {
            ("Engineering", "ENG"), ("Quality Assurance", "QA"), ("Human Resources", "HR"), ("Finance & Accounts", "FIN"),
            ("Sales & Marketing", "SAL"), ("Customer Support", "SUP"), ("Operations", "OPS"), ("Design", "DES")
        }.Select(d => new Department { Name = d.Item1, Code = d.Item2 }).ToList();
        db.Departments.AddRange(depts);

        var titles = new (string Title, int Level)[]
        {
            ("Chief Executive Officer", 10), ("Director", 9), ("Engineering Manager", 7), ("HR Manager", 7), ("Team Lead", 6),
            ("Senior Software Engineer", 5), ("Software Engineer", 4), ("Associate Engineer", 3), ("QA Engineer", 4), ("HR Executive", 4),
            ("Accountant", 4), ("Sales Executive", 4), ("Support Engineer", 3), ("UI/UX Designer", 4), ("Operations Executive", 3), ("Intern", 1)
        };
        var designations = titles.Select(t => new Designation { Title = t.Title, Level = t.Level }).ToList();
        db.Designations.AddRange(designations);
        await db.SaveChangesAsync();
        Designation D(string t) => designations.First(d => d.Title == t);
        Department Dept(string c) => depts.First(d => d.Code == c);

        var leaveTypes = new List<LeaveType>
        {
            new() { Name = "Casual Leave", Code = "CL", AnnualQuota = 12, Color = "#22c55e" },
            new() { Name = "Sick Leave", Code = "SL", AnnualQuota = 8, Color = "#f97316" },
            new() { Name = "Earned Leave", Code = "EL", AnnualQuota = 15, Color = "#3b82f6", AllowHalfDay = false },
            new() { Name = "Comp Off", Code = "CO", AnnualQuota = 4, Color = "#a855f7" },
            new() { Name = "Loss of Pay", Code = "LOP", AnnualQuota = 0, IsPaid = false, Color = "#ef4444" },
        };
        db.LeaveTypes.AddRange(leaveTypes);

        var projects = new List<Project>
        {
            new() { Code = "HRMS", Name = "HRMS Portal", Client = "Internal", Color = "#6366f1" },
            new() { Code = "TESEPR", Name = "TeSePr Platform", Client = "TeSePr", Color = "#0ea5e9" },
            new() { Code = "MOBAPP", Name = "Mobile App Revamp", Client = "Retail Co", Color = "#14b8a6" },
            new() { Code = "SUPPORT", Name = "Customer Support", Client = "Various", Color = "#f59e0b" },
            new() { Code = "INT", Name = "Internal / Meetings", Client = "Internal", Color = "#64748b" },
            new() { Code = "TRAIN", Name = "Learning & Training", Client = "Internal", Color = "#ec4899" },
        };
        db.Projects.AddRange(projects);

        // Holidays: sample list — HR should review and edit these for the actual company calendar.
        foreach (var y in new[] { today.Year, today.Year + 1 })
        {
            db.Holidays.AddRange(
                new Holiday { Date = new DateOnly(y, 1, 1), Name = "New Year's Day" },
                new Holiday { Date = new DateOnly(y, 1, 15), Name = "Pongal" },
                new Holiday { Date = new DateOnly(y, 1, 16), Name = "Thiruvalluvar Day" },
                new Holiday { Date = new DateOnly(y, 1, 26), Name = "Republic Day" },
                new Holiday { Date = new DateOnly(y, 4, 14), Name = "Tamil New Year" },
                new Holiday { Date = new DateOnly(y, 5, 1), Name = "May Day" },
                new Holiday { Date = new DateOnly(y, 8, 15), Name = "Independence Day" },
                new Holiday { Date = new DateOnly(y, 10, 2), Name = "Gandhi Jayanti" },
                new Holiday { Date = new DateOnly(y, 12, 25), Name = "Christmas" },
                new Holiday { Date = new DateOnly(y, 12, 31), Name = "New Year's Eve", IsOptional = true });
        }
        await db.SaveChangesAsync();

        // ---- People ----
        var first = new[] { "Arun", "Priya", "Karthik", "Divya", "Suresh", "Lakshmi", "Vignesh", "Meena", "Rajesh", "Anitha", "Prakash", "Kavya",
            "Manoj", "Deepa", "Senthil", "Nandhini", "Gokul", "Swathi", "Hari", "Revathi", "Dinesh", "Keerthana", "Bala", "Sangeetha", "Ashwin",
            "Pooja", "Naveen", "Janani", "Sathish", "Harini", "Vijay", "Monika", "Ragul", "Aishwarya", "Ganesh", "Shalini", "Ajay", "Bhavya",
            "Mohan", "Ishwarya", "Ravi", "Yamini", "Sanjay", "Gayathri", "Vinoth", "Pavithra", "Ramesh", "Sowmya", "Kumar", "Dharani" };
        var last = new[] { "Kumar", "Raman", "Subramanian", "Natarajan", "Krishnan", "Murugan", "Selvam", "Rajan", "Pandian", "Srinivasan",
            "Venkatesh", "Shankar", "Balaji", "Ramasamy", "Iyer", "Chandran", "Sundaram", "Mani", "Arumugam", "Gopal" };
        var blood = new[] { "O+", "A+", "B+", "AB+", "O-", "A-", "B-" };
        var cities = new[] { "Chennai", "Coimbatore", "Madurai", "Bengaluru", "Remote" };
        var skills = new[] { "C#, .NET, SQL Server", "React, TypeScript", "Testing, Selenium", "Recruitment, Payroll", "Tally, GST",
            "B2B Sales, CRM", "Customer Success", "Figma, UX Research", "Azure, DevOps", "Python, Data" };

        var code = 1;
        var used = new HashSet<string>();
        Employee Make(string f, string l, Department dept, Designation des, Employee? manager, DateOnly joined, EmploymentType type = EmploymentType.FullTime,
            EmployeeStatus status = EmployeeStatus.Active, Gender? gender = null)
        {
            var email = $"{f}.{l}".ToLowerInvariant();
            while (!used.Add(email)) email += rnd.Next(1, 9);
            var g = gender ?? (Array.IndexOf(first, f) % 2 == 0 ? Gender.Male : Gender.Female);
            var e = new Employee
            {
                EmployeeCode = $"STS-{code++:D4}", FirstName = f, LastName = l, Email = $"{email}@sts-hrms.local",
                Phone = $"9{rnd.Next(100000000, 999999999)}", Gender = g,
                DateOfBirth = today.AddYears(-rnd.Next(22, 48)).AddDays(-rnd.Next(0, 365)),
                DateOfJoining = joined, Department = dept, Designation = des, Manager = manager, EmploymentType = type, Status = status,
                WorkMode = rnd.Next(10) switch { < 6 => WorkMode.Office, < 8 => WorkMode.Hybrid, _ => WorkMode.Remote },
                WorkLocation = cities[rnd.Next(cities.Length)], BloodGroup = blood[rnd.Next(blood.Length)],
                Address = $"{rnd.Next(1, 200)}, {new[] { "Anna Nagar", "T. Nagar", "Velachery", "Adyar", "Tambaram", "OMR" }[rnd.Next(6)]}, Chennai",
                EmergencyContactName = $"{first[rnd.Next(first.Length)]} {l}", EmergencyContactPhone = $"9{rnd.Next(100000000, 999999999)}",
                Skills = skills[rnd.Next(skills.Length)]
            };
            db.Employees.Add(e);
            return e;
        }
        DateOnly Joined(int minDaysAgo, int maxDaysAgo) => today.AddDays(-rnd.Next(minDaysAgo, maxDaysAgo));

        var ceo = Make("Raghav", "Menon", Dept("OPS"), D("Chief Executive Officer"), null, today.AddYears(-9), gender: Gender.Male);
        var hrHead = Make("Meenakshi", "Sundar", Dept("HR"), D("HR Manager"), ceo, today.AddYears(-6), gender: Gender.Female);
        var engMgr = Make("Arvind", "Prasad", Dept("ENG"), D("Engineering Manager"), ceo, today.AddYears(-7), gender: Gender.Male);
        var hrExec = Make("Nivetha", "Krishnan", Dept("HR"), D("HR Executive"), hrHead, today.AddYears(-2), gender: Gender.Female);
        var lead1 = Make("Karthikeyan", "Rao", Dept("ENG"), D("Team Lead"), engMgr, today.AddYears(-4), gender: Gender.Male);
        var lead2 = Make("Fathima", "Begum", Dept("QA"), D("Team Lead"), engMgr, today.AddYears(-3), gender: Gender.Female);
        var dir = Make("Venkat", "Raghavan", Dept("SAL"), D("Director"), ceo, today.AddYears(-5), gender: Gender.Male);

        var fixedPeople = new[] { ceo, hrHead, engMgr, hrExec, lead1, lead2, dir };
        var pool = new (string Dept, string Title, Employee Mgr, int Count)[]
        {
            ("ENG", "Senior Software Engineer", lead1, 5), ("ENG", "Software Engineer", lead1, 8), ("ENG", "Associate Engineer", lead1, 4),
            ("QA", "QA Engineer", lead2, 6), ("HR", "HR Executive", hrHead, 2), ("FIN", "Accountant", ceo, 3), ("SAL", "Sales Executive", dir, 5),
            ("SUP", "Support Engineer", dir, 5), ("OPS", "Operations Executive", ceo, 3), ("DES", "UI/UX Designer", engMgr, 3), ("ENG", "Intern", lead1, 3)
        };
        var idx = 0;
        var staff = new List<Employee>();
        foreach (var p in pool)
            for (var i = 0; i < p.Count; i++, idx++)
            {
                var isIntern = p.Title == "Intern";
                var recent = idx % 11 == 0;
                var e = Make(first[idx % first.Length], last[(idx * 7) % last.Length], Dept(p.Dept), D(p.Title), p.Mgr,
                    recent ? Joined(5, 40) : Joined(120, 2600),
                    isIntern ? EmploymentType.Intern : idx % 13 == 0 ? EmploymentType.Contract : EmploymentType.FullTime,
                    recent ? EmployeeStatus.Probation : idx % 17 == 0 ? EmployeeStatus.OnNotice : EmployeeStatus.Active);
                staff.Add(e);
            }
        // A few historical exits for attrition analytics.
        for (var i = 0; i < 5; i++)
        {
            var e = Make(first[(i * 3 + 5) % first.Length], last[(i * 5 + 3) % last.Length], depts[i % depts.Count], D("Software Engineer"), lead1,
                Joined(500, 1500), status: EmployeeStatus.Exited);
            e.DateOfExit = today.AddDays(-rnd.Next(20, 330));
        }
        await db.SaveChangesAsync();

        Dept("ENG").HeadId = engMgr.Id; Dept("HR").HeadId = hrHead.Id; Dept("QA").HeadId = lead2.Id;
        Dept("SAL").HeadId = dir.Id; Dept("OPS").HeadId = ceo.Id;

        // ---- Login accounts ----
        var hasher = new PasswordHasher<AppUser>();
        var roleFor = new Dictionary<int, Role>
        {
            [ceo.Id] = Role.Admin, [hrHead.Id] = Role.HR, [hrExec.Id] = Role.HR,
            [engMgr.Id] = Role.Manager, [lead1.Id] = Role.Manager, [lead2.Id] = Role.Manager, [dir.Id] = Role.Manager
        };
        var everyone = await db.Employees.ToListAsync();
        foreach (var e in everyone)
        {
            var u = new AppUser { EmployeeId = e.Id, Email = e.Email, PasswordHash = "", Role = roleFor.GetValueOrDefault(e.Id, Role.Employee), IsActive = e.Status != EmployeeStatus.Exited };
            u.PasswordHash = hasher.HashPassword(u, password);
            db.Users.Add(u);
        }
        // Friendly demo aliases (same people, easy-to-remember logins) — configured in Seed:Accounts.
        foreach (var (key, emp) in new[] { ("Admin", ceo), ("Hr", hrHead), ("Manager", lead1), ("Employee", staff[1]) })
        {
            var alias = config[$"Seed:Accounts:{key}"];
            if (string.IsNullOrWhiteSpace(alias)) continue;
            var user = db.Users.Local.First(u => u.EmployeeId == emp.Id);
            user.Email = alias.ToLowerInvariant();
            emp.Email = alias.ToLowerInvariant();
        }

        // ---- Leave allocations ----
        foreach (var e in everyone.Where(e => e.Status != EmployeeStatus.Exited))
            foreach (var t in leaveTypes)
                db.LeaveAllocations.Add(new LeaveAllocation { EmployeeId = e.Id, LeaveTypeId = t.Id, Year = today.Year, Allocated = t.AnnualQuota, CarriedForward = t.Code == "EL" ? rnd.Next(0, 6) : 0 });
        await db.SaveChangesAsync();

        // ---- Attendance + leave + timesheets for the last ~75 days ----
        var holidaySet = (await db.Holidays.Where(h => !h.IsOptional).Select(h => h.Date).ToListAsync()).ToHashSet();
        var activeEmps = everyone.Where(e => e.Status != EmployeeStatus.Exited).ToList();
        var start = today.AddDays(-75);
        var leaveDays = new Dictionary<(int, DateOnly), bool>();

        // Leave requests (past approved, some pending/future, some rejected)
        foreach (var e in activeEmps)
        {
            var n = rnd.Next(0, 4);
            for (var i = 0; i < n; i++)
            {
                var from = start.AddDays(rnd.Next(0, 100));
                if (co.WeekendDays.Contains(from.DayOfWeek) || holidaySet.Contains(from) || from < e.DateOfJoining) continue;
                var len = rnd.Next(0, 3);
                var to = from.AddDays(len);
                var type = leaveTypes[rnd.Next(0, 4)];
                decimal days = 0;
                for (var d = from; d <= to; d = d.AddDays(1)) if (!co.WeekendDays.Contains(d.DayOfWeek) && !holidaySet.Contains(d)) days++;
                if (days == 0) continue;
                if (Enumerable.Range(0, len + 1).Any(k => leaveDays.ContainsKey((e.Id, from.AddDays(k))))) continue;
                var status = from > today ? (rnd.Next(3) == 0 ? RequestStatus.Approved : RequestStatus.Pending)
                    : rnd.Next(10) switch { < 8 => RequestStatus.Approved, 8 => RequestStatus.Rejected, _ => RequestStatus.Pending };
                if (from <= today.AddDays(-10) && status == RequestStatus.Pending) status = RequestStatus.Approved;
                var reasons = new[] { "Family function", "Not feeling well", "Personal work", "Travelling to hometown", "Medical appointment", "Child's school event" };
                db.LeaveRequests.Add(new LeaveRequest
                {
                    EmployeeId = e.Id, LeaveTypeId = type.Id, FromDate = from, ToDate = to, Days = days, Reason = reasons[rnd.Next(reasons.Length)],
                    Status = status, ApproverId = e.ManagerId ?? hrHead.Id,
                    ApproverComment = status == RequestStatus.Rejected ? "Release week — please reschedule." : null,
                    ActionedAt = status is RequestStatus.Approved or RequestStatus.Rejected ? DateTime.UtcNow.AddDays(-rnd.Next(1, 40)) : null,
                    CreatedAt = DateTime.UtcNow.AddDays(-rnd.Next(1, 60))
                });
                if (status == RequestStatus.Approved)
                    for (var d = from; d <= to; d = d.AddDays(1)) leaveDays[(e.Id, d)] = true;
            }
        }
        await db.SaveChangesAsync();

        foreach (var e in activeEmps)
        {
            for (var d = start; d < today; d = d.AddDays(1))
            {
                if (d < e.DateOfJoining || co.WeekendDays.Contains(d.DayOfWeek) || holidaySet.Contains(d) || leaveDays.ContainsKey((e.Id, d))) continue;
                if (rnd.Next(100) < 3) continue; // occasional absence
                var inMin = rnd.Next(100) < 18 ? rnd.Next(16, 70) : rnd.Next(-25, 14);
                var clockIn = co.ShiftStart.AddMinutes(inMin);
                var dur = rnd.Next(100) < 4 ? rnd.Next(150, 230) : rnd.Next(500, 600);
                var clockOut = clockIn.AddMinutes(dur);
                var mode = e.WorkMode == WorkMode.Hybrid ? (rnd.Next(2) == 0 ? WorkMode.Remote : WorkMode.Office) : e.WorkMode;
                db.Attendance.Add(new AttendanceRecord
                {
                    EmployeeId = e.Id, Date = d, ClockIn = clock.ToUtc(d, clockIn), ClockOut = clock.ToUtc(d, clockOut), WorkMode = mode,
                    Status = dur < co.HalfDayMinutes ? AttendanceStatus.HalfDay : inMin > co.GraceMinutes ? AttendanceStatus.Late : AttendanceStatus.Present
                });
            }
            // Today: most people already in.
            if (!co.WeekendDays.Contains(today.DayOfWeek) && !holidaySet.Contains(today) && !leaveDays.ContainsKey((e.Id, today)) && rnd.Next(100) < 75 && e.Id != staff[1].Id && e.Id != lead1.Id)
            {
                var inMin = rnd.Next(-20, 40);
                var inTime = clock.ToUtc(today, co.ShiftStart.AddMinutes(inMin));
                if (inTime < clock.UtcNow)
                    db.Attendance.Add(new AttendanceRecord { EmployeeId = e.Id, Date = today, ClockIn = inTime, WorkMode = e.WorkMode == WorkMode.Remote ? WorkMode.Remote : WorkMode.Office,
                        Status = inMin > co.GraceMinutes ? AttendanceStatus.Late : AttendanceStatus.Present });
            }
        }
        await db.SaveChangesAsync();

        // Timesheets for engineering/QA/design for the last 6 weeks.
        var tsPeople = activeEmps.Where(e => e.DepartmentId == Dept("ENG").Id || e.DepartmentId == Dept("QA").Id || e.DepartmentId == Dept("DES").Id).ToList();
        var tasks = new[] { "Feature development", "Code review", "Bug fixing", "Sprint planning", "Test case design", "Regression testing", "API integration", "UI polish", "Documentation", "Client call" };
        var thisWeek = Clock.WeekStart(today);
        foreach (var e in tsPeople)
            for (var w = 6; w >= 1; w--)
            {
                var ws = thisWeek.AddDays(-7 * w);
                if (ws < e.DateOfJoining) continue;
                var status = w > 2 ? TimesheetStatus.Approved : w == 2 ? (rnd.Next(4) == 0 ? TimesheetStatus.Rejected : TimesheetStatus.Approved) : TimesheetStatus.Submitted;
                var week = new TimesheetWeek
                {
                    EmployeeId = e.Id, WeekStart = ws, Status = status, SubmittedAt = ws.AddDays(5).ToDateTime(new TimeOnly(18, 0)),
                    ReviewedById = status is TimesheetStatus.Approved or TimesheetStatus.Rejected ? e.ManagerId : null,
                    ReviewedAt = status is TimesheetStatus.Approved or TimesheetStatus.Rejected ? ws.AddDays(7).ToDateTime(new TimeOnly(11, 0)) : null,
                    ReviewComment = status == TimesheetStatus.Rejected ? "Please split the hours by task." : null
                };
                var p1 = projects[rnd.Next(0, 3)];
                for (var day = 0; day < 5; day++)
                {
                    var d = ws.AddDays(day);
                    if (holidaySet.Contains(d) || leaveDays.ContainsKey((e.Id, d))) continue;
                    week.Entries.Add(new TimesheetEntry { ProjectId = p1.Id, Task = tasks[rnd.Next(0, 4)], Date = d, Hours = rnd.Next(5, 8) });
                    week.Entries.Add(new TimesheetEntry { ProjectId = projects[4].Id, Task = "Stand-up & meetings", Date = d, Hours = 1 });
                }
                db.TimesheetWeeks.Add(week);
            }

        // Permissions
        var permReasons = new[] { "Bank work", "Hospital visit", "Vehicle service", "Parent-teacher meeting", "Client visit", "Traffic delay" };
        foreach (var e in activeEmps.Where(_ => rnd.Next(3) == 0))
        {
            var d = today.AddDays(-rnd.Next(0, 25));
            if (co.WeekendDays.Contains(d.DayOfWeek) || holidaySet.Contains(d)) continue;
            var fromT = new TimeOnly(rnd.Next(10, 16), rnd.Next(0, 2) * 30);
            var mins = new[] { 30, 60, 90, 120 }[rnd.Next(4)];
            var st = d >= today.AddDays(-2) ? RequestStatus.Pending : rnd.Next(8) == 0 ? RequestStatus.Rejected : RequestStatus.Approved;
            db.PermissionRequests.Add(new PermissionRequest
            {
                EmployeeId = e.Id, Date = d, FromTime = fromT, ToTime = fromT.AddMinutes(mins), Minutes = mins,
                Type = (PermissionType)rnd.Next(0, 4), Reason = permReasons[rnd.Next(permReasons.Length)], Status = st, ApproverId = e.ManagerId,
                ApproverComment = st == RequestStatus.Rejected ? "Critical deployment that afternoon." : null,
                ActionedAt = st == RequestStatus.Pending ? null : DateTime.UtcNow.AddDays(-1)
            });
        }

        db.Announcements.AddRange(
            new Announcement { Title = "Welcome to the new STS HRMS portal", Body = "Attendance, leave, permissions and timesheets are now in one place. Press Ctrl+K anywhere to search people and pages.", Category = "Product", Pinned = true, CreatedById = hrHead.Id, CreatedAt = DateTime.UtcNow.AddDays(-2) },
            new Announcement { Title = "Year-end leave planning", Body = "Please apply for planned leave in the last two weeks of December by the 15th so teams can plan cover.", Category = "Policy", CreatedById = hrHead.Id, CreatedAt = DateTime.UtcNow.AddDays(-5) },
            new Announcement { Title = "Annual health check-up", Body = "The free annual health check-up camp is on the 20th at the Chennai office. Register with the HR team.", Category = "Wellness", CreatedById = hrExec.Id, CreatedAt = DateTime.UtcNow.AddDays(-9) },
            new Announcement { Title = "Quarterly town hall", Body = "Join the town hall on Friday at 4 PM for business updates and team awards.", Category = "Event", CreatedById = ceo.Id, CreatedAt = DateTime.UtcNow.AddDays(-12) });

        db.Notifications.AddRange(activeEmps.Select(e => new Notification { EmployeeId = e.Id, Title = "Welcome!", Message = "Your HRMS account is ready. Review your profile details.", Link = "/profile" }));
        await db.SaveChangesAsync();
        logger.LogInformation("Seed complete: {Count} employees.", everyone.Count);
    }
}
