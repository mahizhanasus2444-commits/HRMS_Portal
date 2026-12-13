using System.IO.Compression;
using System.Text;
using Hrms.Api.Common;
using Microsoft.EntityFrameworkCore;

namespace Hrms.Api.Data;

/// <summary>
/// Demo data for the Records module: document types + uploaded documents (with small generated placeholder files written
/// to App_Data so preview works), BGV checks for recent joiners, openings, candidates, stage history and interviews.
/// </summary>
public static class RecordsSeed
{
    public static async Task SeedAsync(HrmsDbContext db, Clock clock, CancellationToken ct = default)
    {
        if (await db.Set<DocumentType>().AnyAsync(ct)) return;
        var rnd = new Random(7310);
        var today = clock.Today;
        var nowUtc = DateTime.UtcNow;

        // ---------------- masters ----------------
        var docTypes = new List<DocumentType>
        {
            new() { Name = "Aadhaar", Category = DocumentCategory.Personal, IsRequired = true, SortOrder = 1, Description = "National identity card (front & back)." },
            new() { Name = "PAN card", Category = DocumentCategory.Personal, IsRequired = true, SortOrder = 2, Description = "Permanent account number card for tax." },
            new() { Name = "Passport photo", Category = DocumentCategory.Personal, IsRequired = true, SortOrder = 3, Description = "Recent colour photo, plain background." },
            new() { Name = "Education certificates", Category = DocumentCategory.Personal, IsRequired = true, SortOrder = 4, Description = "Highest degree and mark sheets." },
            new() { Name = "Experience / relieving letter", Category = DocumentCategory.Personal, IsRequired = false, SortOrder = 5, Description = "From previous employers (if any)." },
            new() { Name = "Offer letter", Category = DocumentCategory.Office, IsRequired = true, SortOrder = 6, Description = "Signed copy of the offer letter." },
            new() { Name = "Appointment letter", Category = DocumentCategory.Office, IsRequired = false, SortOrder = 7, Description = "Issued after joining." },
            new() { Name = "Bank proof", Category = DocumentCategory.Personal, IsRequired = true, SortOrder = 8, Description = "Cancelled cheque or bank statement for salary credit." },
            new() { Name = "NDA", Category = DocumentCategory.Office, IsRequired = true, SortOrder = 9, Description = "Signed non-disclosure agreement." },
            new() { Name = "Address proof", Category = DocumentCategory.Personal, IsRequired = false, SortOrder = 10, Description = "Utility bill, rental agreement or similar." },
        };
        db.AddRange(docTypes);
        var bgvTypes = new List<BgvCheckType>
        {
            new() { Name = "Identity", SortOrder = 1, Description = "Government ID validation." },
            new() { Name = "Address", SortOrder = 2, Description = "Current and permanent address verification." },
            new() { Name = "Education", SortOrder = 3, Description = "Degree and institute verification." },
            new() { Name = "Employment history", SortOrder = 4, Description = "Previous employer and tenure verification." },
            new() { Name = "Criminal record", SortOrder = 5, Description = "Court and police record check." },
            new() { Name = "Reference", SortOrder = 6, Description = "Professional reference calls." },
        };
        db.AddRange(bgvTypes);
        await db.SaveChangesAsync(ct);

        var emps = await db.Employees.AsNoTracking().Where(e => e.Status != EmployeeStatus.Exited).OrderBy(e => e.Id)
            .Select(e => new { e.Id, Name = e.FirstName + " " + e.LastName, e.EmployeeCode, e.DateOfJoining, e.DepartmentId, e.DesignationId }).ToListAsync(ct);
        if (emps.Count == 0) return;
        var hrIds = await db.Users.AsNoTracking().Where(u => u.Role == Role.HR || u.Role == Role.Admin).OrderBy(u => u.Role).Select(u => u.EmployeeId).ToListAsync(ct);
        var hrId = hrIds.FirstOrDefault(emps[0].Id);
        var managerIds = await db.Users.AsNoTracking().Where(u => u.Role == Role.Manager).Select(u => u.EmployeeId).ToListAsync(ct);
        if (managerIds.Count == 0) managerIds = [hrId];

        // ---------------- employee documents ----------------
        var written = new List<string>();
        try
        {
            foreach (var e in emps)
            {
                if (rnd.NextDouble() > 0.7) continue;
                var tenureDays = today.DayNumber - e.DateOfJoining.DayNumber;
                foreach (var t in docTypes)
                {
                    var chance = t.IsRequired ? 0.82 : 0.45;
                    if (rnd.NextDouble() > chance) continue;
                    var uploadedAt = clock.ToUtc(e.DateOfJoining.AddDays(rnd.Next(0, 6)), new TimeOnly(10 + rnd.Next(7), rnd.Next(60)));
                    if (uploadedAt > nowUtc) uploadedAt = nowUtc.AddHours(-rnd.Next(2, 48));
                    var status = tenureDays < 45
                        ? (rnd.Next(3) == 0 ? DocumentVerification.Verified : DocumentVerification.Pending)
                        : rnd.Next(14) switch { 0 => DocumentVerification.Rejected, 1 or 2 => DocumentVerification.Pending, _ => DocumentVerification.Verified };

                    var reviewedAt = uploadedAt.AddDays(rnd.Next(1, 6));
                    if (reviewedAt > nowUtc) reviewedAt = nowUtc.AddHours(-1);
                    var isPhoto = t.Name == "Passport photo";
                    var ext = isPhoto ? ".png" : ".pdf";
                    var bytes = isPhoto ? PlaceholderPng(e.Id) : PlaceholderPdf(t.Name, e.Name, e.EmployeeCode, DateOnly.FromDateTime(uploadedAt));
                    var path = await RecordsStorage.SaveBytesAsync(bytes, Path.Combine(e.Id.ToString(), t.Id.ToString()), ext, ct);
                    written.Add(path);
                    var slug = t.Name.ToLowerInvariant().Replace(" / ", "-").Replace(' ', '-');
                    db.Add(new EmployeeDocument
                    {
                        EmployeeId = e.Id, DocumentTypeId = t.Id, OriginalName = $"{slug}_{e.EmployeeCode.ToLowerInvariant()}{ext}", StoredPath = path,
                        ContentType = RecordsStorage.ContentTypeFor(ext), SizeBytes = bytes.Length, UploadedById = t.Category == DocumentCategory.Office ? hrId : e.Id,
                        UploadedAt = uploadedAt, Status = status,
                        ReviewNote = status == DocumentVerification.Rejected ? Pick(rnd, "Image is blurred — please upload a clearer scan.", "Name does not match records.", "Document has expired.", "Back side is missing.") : null,
                        ReviewedById = status == DocumentVerification.Pending ? null : hrId,
                        ReviewedAt = status == DocumentVerification.Pending ? null : reviewedAt
                    });
                }
            }
            await db.SaveChangesAsync(ct);
        }
        catch
        {
            foreach (var p in written) RecordsStorage.TryDelete(p);
            throw;
        }

        // ---------------- background verification ----------------
        var agencies = new[] { "TrustLine Verify", "Clearpath Screening", "VeriSure Services", "In-house HR" };
        var recent = emps.Where(e => today.DayNumber - e.DateOfJoining.DayNumber is >= 0 and <= 240).ToList();
        if (recent.Count < 6) recent = emps.OrderByDescending(e => e.DateOfJoining).Take(10).ToList();
        var skipCoverage = recent.Count > 4 ? recent.Count / 5 : 0; // leave a few recent joiners without checks
        foreach (var e in recent.Skip(skipCoverage))
        {
            var initiated = e.DateOfJoining.AddDays(-rnd.Next(3, 15));
            if (initiated > today) initiated = today;
            var agency = agencies[rnd.Next(agencies.Length)];
            var age = today.DayNumber - initiated.DayNumber;
            foreach (var t in bgvTypes)
            {
                if (t.Name == "Reference" && rnd.Next(3) == 0) continue;
                var c = new BgvCheck { EmployeeId = e.Id, CheckTypeId = t.Id, InitiatedOn = initiated, Agency = t.Name == "Reference" ? "In-house HR" : agency, Status = BgvStatus.Initiated };
                var startAt = clock.ToUtc(initiated, new TimeOnly(11, 0));
                c.Events.Add(new BgvCheckEvent { Status = BgvStatus.Initiated, Note = "Check initiated", ById = hrId, At = startAt });
                if (age > 3)
                {
                    c.Status = BgvStatus.InProgress;
                    c.Events.Add(new BgvCheckEvent { Status = BgvStatus.InProgress, Note = "Documents shared with agency", ById = hrId, At = startAt.AddDays(Math.Min(age - 1, 2)) });
                }
                var turnaround = rnd.Next(5, 26);
                if (age > turnaround)
                {
                    var roll = rnd.Next(20);
                    c.Status = roll == 0 ? BgvStatus.Failed : roll <= 2 ? BgvStatus.Discrepancy : BgvStatus.Clear;
                    c.CompletedOn = initiated.AddDays(turnaround);
                    var note = c.Status switch
                    {
                        BgvStatus.Clear => "Verified — no adverse findings.",
                        BgvStatus.Discrepancy => Pick(rnd, "Tenure mismatch of 2 months with previous employer.", "Address could not be confirmed on first visit.", "Graduation year differs from declaration."),
                        _ => "Employer could not confirm employment."
                    };
                    c.Notes = c.Status == BgvStatus.Clear ? null : note;
                    c.Events.Add(new BgvCheckEvent { Status = c.Status, Note = note, ById = hrId, At = clock.ToUtc(c.CompletedOn.Value, new TimeOnly(16, 30)) });
                }
                c.UpdatedAt = c.Events.Max(x => x.At);
                c.CreatedAt = startAt;
                db.Add(c);
            }
        }
        await db.SaveChangesAsync(ct);

        // ---------------- recruitment ----------------
        var depts = await db.Departments.AsNoTracking().OrderBy(d => d.Id).Select(d => new { d.Id, d.Name }).ToListAsync(ct);
        var desigs = await db.Designations.AsNoTracking().OrderBy(d => d.Level).Select(d => new { d.Id, d.Title, d.Level }).ToListAsync(ct);
        int DeptLike(string word, int fallbackIndex) =>
            depts.FirstOrDefault(d => d.Name.Contains(word, StringComparison.OrdinalIgnoreCase))?.Id ?? depts[Math.Min(fallbackIndex, depts.Count - 1)].Id;
        int? DesigLike(string word) => desigs.FirstOrDefault(d => d.Title.Contains(word, StringComparison.OrdinalIgnoreCase))?.Id;

        var openings = new List<JobOpening>
        {
            new() { Title = "Senior Software Engineer (.NET)", DepartmentId = DeptLike("Engineer", 0), DesignationId = DesigLike("Senior") ?? DesigLike("Engineer"), Positions = 3,
                Location = "Chennai", EmploymentType = EmploymentType.FullTime, Status = JobOpeningStatus.Open, HiringManagerId = managerIds[0],
                Description = "Build and scale our core platform APIs with ASP.NET Core and SQL Server.", CreatedAt = nowUtc.AddDays(-150) },
            new() { Title = "Frontend Developer (React)", DepartmentId = DeptLike("Engineer", 0), DesignationId = DesigLike("Engineer"), Positions = 2,
                Location = "Bengaluru / Remote", EmploymentType = EmploymentType.FullTime, Status = JobOpeningStatus.Open, HiringManagerId = managerIds[Math.Min(1, managerIds.Count - 1)],
                Description = "Craft delightful, accessible interfaces in React and TypeScript.", CreatedAt = nowUtc.AddDays(-110) },
            new() { Title = "QA Automation Engineer", DepartmentId = DeptLike("Quality", 1), DesignationId = DesigLike("Engineer"), Positions = 1,
                Location = "Chennai", EmploymentType = EmploymentType.Contract, Status = JobOpeningStatus.OnHold, HiringManagerId = managerIds[Math.Min(2, managerIds.Count - 1)],
                Description = "Own end-to-end test automation and release quality.", CreatedAt = nowUtc.AddDays(-90) },
            new() { Title = "HR Executive", DepartmentId = DeptLike("Human", 2), DesignationId = DesigLike("Executive") ?? DesigLike("Associate"), Positions = 1,
                Location = "Chennai", EmploymentType = EmploymentType.FullTime, Status = JobOpeningStatus.Closed, HiringManagerId = hrId,
                Description = "Support onboarding, employee records and HR operations.", CreatedAt = nowUtc.AddDays(-175) },
        };
        db.AddRange(openings);
        await db.SaveChangesAsync(ct);

        string[] firsts = ["Aarav", "Diya", "Kabir", "Meera", "Rohan", "Ananya", "Vikram", "Isha", "Arjun", "Nila", "Karthik", "Sneha", "Farhan", "Pooja", "Siddharth",
            "Lavanya", "Rahul", "Tara", "Nikhil", "Zoya", "Pranav", "Keerthi", "Dev", "Ritika", "Harish", "Swathi", "Aditya", "Neha", "Manoj", "Divya", "Varun", "Janani"];
        string[] lasts = ["Raman", "Iyer", "Mehta", "Nair", "Kapoor", "Reddy", "Das", "Pillai", "Menon", "Joshi", "Rao", "Bhat", "Sen", "Varma", "Shetty", "Kulkarni", "Chandran"];
        string[] cities = ["Chennai", "Bengaluru", "Hyderabad", "Coimbatore", "Pune", "Kochi", "Madurai", "Mumbai"];
        string[] quals = ["B.E. Computer Science", "B.Tech Information Technology", "MCA", "M.Sc Computer Science", "B.Sc Mathematics", "MBA (HR)", "M.Tech Software Systems"];
        string[] institutes = ["Coastal Institute of Technology", "Lakeview Engineering College", "Northfield University", "Sunrise College of Arts & Science", "Riverside Institute of Management"];
        string[] companies = ["Bluepeak Software", "Nimbus Labs", "Orbitwave Systems", "Quantra Tech", "Fernleaf Solutions", "Pixelcraft Studio", "Cedar Analytics"];
        string[][] skillSets =
        [
            ["C#", ".NET", "SQL Server", "Azure", "REST APIs"], ["React", "TypeScript", "Tailwind", "Vite", "Jest"], ["Selenium", "Playwright", "C#", "CI/CD", "API testing"],
            ["Recruitment", "Onboarding", "HR operations", "Excel", "Payroll basics"]
        ];
        var stagePlan = new[]
        {
            CandidateStage.Applied, CandidateStage.Applied, CandidateStage.Applied, CandidateStage.Applied, CandidateStage.Applied, CandidateStage.Applied,
            CandidateStage.Screening, CandidateStage.Screening, CandidateStage.Screening, CandidateStage.Screening, CandidateStage.Screening,
            CandidateStage.Interview, CandidateStage.Interview, CandidateStage.Interview, CandidateStage.Interview, CandidateStage.Interview, CandidateStage.Interview, CandidateStage.Interview,
            CandidateStage.Offered, CandidateStage.Offered, CandidateStage.Offered,
            CandidateStage.Hired, CandidateStage.Hired, CandidateStage.Hired,
            CandidateStage.Rejected, CandidateStage.Rejected, CandidateStage.Rejected, CandidateStage.Rejected,
            CandidateStage.Withdrawn, CandidateStage.Withdrawn
        };
        var order = new[] { CandidateStage.Applied, CandidateStage.Screening, CandidateStage.Interview, CandidateStage.Offered, CandidateStage.Hired };
        var sources = Enum.GetValues<CandidateSource>();
        var candidates = new List<Candidate>();
        var usedNames = new HashSet<string>();
        for (var i = 0; i < stagePlan.Length; i++)
        {
            string name;
            do name = $"{firsts[rnd.Next(firsts.Length)]} {lasts[rnd.Next(lasts.Length)]}"; while (!usedNames.Add(name));
            var oi = i % 4 == 3 && rnd.Next(2) == 0 ? 3 : rnd.Next(3);
            if (stagePlan[i] == CandidateStage.Hired && i == 21) oi = 3; // the closed HR opening was filled
            var opening = openings[oi];
            var exp = oi == 0 ? rnd.Next(4, 11) : rnd.Next(0, 7);
            var applied = nowUtc.AddDays(-rnd.Next(3, 165)).AddMinutes(-rnd.Next(600));
            if (applied < opening.CreatedAt) applied = opening.CreatedAt.AddDays(rnd.Next(1, 10));
            var stage = stagePlan[i];
            var current = 300000m + exp * rnd.Next(120000, 260000);
            var c = new Candidate
            {
                Name = name, Email = $"{name.ToLowerInvariant().Replace(' ', '.')}{rnd.Next(10, 99)}@example.com",
                Phone = $"+91 9{rnd.Next(100000000, 999999999)}", DateOfBirth = today.AddYears(-(22 + exp + rnd.Next(0, 4))).AddDays(-rnd.Next(365)),
                Gender = rnd.Next(2) == 0 ? Gender.Male : Gender.Female, Location = cities[rnd.Next(cities.Length)],
                HighestQualification = oi == 3 ? "MBA (HR)" : quals[rnd.Next(5)], Institute = institutes[rnd.Next(institutes.Length)],
                ScorePercent = Math.Round(60m + (decimal)rnd.NextDouble() * 35m, 1), ExperienceYears = exp,
                CurrentCompany = exp == 0 ? null : companies[rnd.Next(companies.Length)], CurrentSalary = exp == 0 ? null : Math.Round(current / 10000m) * 10000m,
                ExpectedSalary = Math.Round((exp == 0 ? 400000m + rnd.Next(0, 3) * 50000m : current * 1.3m) / 10000m) * 10000m, NoticePeriodDays = exp == 0 ? 0 : new[] { 15, 30, 45, 60, 90 }[rnd.Next(5)],
                Skills = string.Join(", ", skillSets[oi].OrderBy(_ => rnd.Next()).Take(rnd.Next(3, 6))), Languages = Pick(rnd, "English, Tamil", "English, Hindi", "English, Malayalam", "English, Telugu, Hindi", "English, Kannada"),
                Source = sources[rnd.Next(sources.Length)], OpeningId = opening.Id, Stage = stage, Rating = stage == CandidateStage.Applied ? null : rnd.Next(2, 6),
                Notes = stage switch
                {
                    CandidateStage.Offered => "Offer released; awaiting acceptance.",
                    CandidateStage.Hired => "Offer accepted. Joining formalities in progress.",
                    CandidateStage.Rejected => "Did not meet the technical bar for this role.",
                    CandidateStage.Withdrawn => "Candidate accepted another offer.",
                    _ => null
                },
                CreatedAt = applied
            };
            // stage history
            var at = applied;
            c.StageEvents.Add(new CandidateStageEvent { ToStage = CandidateStage.Applied, Note = $"Applied via {c.Source}", ById = null, At = at });
            var target = stage is CandidateStage.Rejected or CandidateStage.Withdrawn ? order[rnd.Next(1, 3)] : stage;
            CandidateStage prev = CandidateStage.Applied;
            foreach (var s in order.Skip(1).TakeWhile(s => Array.IndexOf(order, s) <= Array.IndexOf(order, target)))
            {
                at = at.AddDays(rnd.Next(2, 9));
                if (at > nowUtc) at = nowUtc.AddHours(-rnd.Next(1, 30));
                c.StageEvents.Add(new CandidateStageEvent { FromStage = prev, ToStage = s, ById = hrId, At = at,
                    Note = s switch { CandidateStage.Screening => "Profile shortlisted", CandidateStage.Interview => "Moved to interviews", CandidateStage.Offered => "Offer approved", _ => "Joined" } });
                prev = s;
            }
            if (stage is CandidateStage.Rejected or CandidateStage.Withdrawn)
            {
                at = at.AddDays(rnd.Next(1, 6));
                if (at > nowUtc) at = nowUtc.AddHours(-rnd.Next(1, 30));
                c.StageEvents.Add(new CandidateStageEvent { FromStage = prev, ToStage = stage, ById = hrId, At = at, Note = c.Notes });
            }
            c.StageChangedAt = at;
            candidates.Add(c);
        }
        db.AddRange(candidates);
        await db.SaveChangesAsync(ct);

        // resumes (placeholder PDFs) for about two thirds of candidates
        var resumePaths = new List<string>();
        try
        {
            foreach (var c in candidates.Where((_, idx) => idx % 3 != 2))
            {
                var bytes = PlaceholderPdf("Resume", c.Name, c.HighestQualification ?? "", DateOnly.FromDateTime(c.CreatedAt),
                    [$"Experience: {c.ExperienceYears} years{(c.CurrentCompany is null ? "" : " at " + c.CurrentCompany)}", $"Skills: {c.Skills}", $"Location: {c.Location}"]);
                var path = await RecordsStorage.SaveBytesAsync(bytes, Path.Combine("candidates", c.Id.ToString()), ".pdf", ct);
                resumePaths.Add(path);
                c.ResumePath = path; c.ResumeName = $"{c.Name.Replace(' ', '_')}_Resume.pdf"; c.ResumeContentType = "application/pdf"; c.ResumeSize = bytes.Length;
            }
            await db.SaveChangesAsync(ct);
        }
        catch
        {
            foreach (var p in resumePaths) RecordsStorage.TryDelete(p);
            throw;
        }

        // interviews: past rounds for candidates that progressed, upcoming for those in Interview stage
        var interviewers = emps.Where(e => managerIds.Contains(e.Id)).Select(e => e.Id).ToList();
        interviewers.AddRange(emps.Where(e => !managerIds.Contains(e.Id) && e.Id != hrId).OrderBy(_ => rnd.Next()).Take(6).Select(e => e.Id));
        if (interviewers.Count == 0) interviewers.Add(hrId);
        var modes = Enum.GetValues<InterviewMode>();
        DateTime Slot(DateOnly d) => clock.ToUtc(d, new TimeOnly(rnd.Next(10, 17), rnd.Next(2) * 30));
        var feedbackGood = new[] { "Strong fundamentals and clear communication.", "Solid problem solving; good culture fit.", "Hands-on experience matches the role well." };
        var feedbackBad = new[] { "Struggled with system design questions.", "Limited depth in core skills for this level.", "Communication needs improvement." };
        foreach (var c in candidates)
        {
            var reachedInterview = c.StageEvents.Any(e => e.ToStage == CandidateStage.Interview);
            if (!reachedInterview) continue;
            var interviewStart = DateOnly.FromDateTime(clock.ToLocal(c.StageEvents.First(e => e.ToStage == CandidateStage.Interview).At));
            var pastRounds = c.Stage == CandidateStage.Interview ? rnd.Next(0, 2) : rnd.Next(1, 3);
            var roundNames = new[] { "Technical round 1", "Technical round 2", "Managerial round", "HR round" };
            var r = 0;
            for (; r < pastRounds; r++)
            {
                var d = interviewStart.AddDays(1 + r * 3);
                if (d >= today) d = today.AddDays(-1 - r);
                var failed = c.Stage == CandidateStage.Rejected && r == pastRounds - 1;
                var attended = !(c.Stage == CandidateStage.Withdrawn && r == pastRounds - 1);
                db.Add(new CandidateInterview
                {
                    CandidateId = c.Id, RoundName = roundNames[r], ScheduledAt = Slot(d), DurationMinutes = r == 0 ? 60 : 45,
                    InterviewerId = interviewers[rnd.Next(interviewers.Count)], Mode = modes[rnd.Next(modes.Length)],
                    LocationOrLink = "Meeting room 3B",
                    Status = attended ? InterviewStatus.Attended : InterviewStatus.NotAttended,
                    Result = !attended ? InterviewResult.Pending : failed ? InterviewResult.Fail : InterviewResult.Pass,
                    Rating = attended ? (failed ? rnd.Next(1, 3) : rnd.Next(3, 6)) : null,
                    Feedback = attended ? (failed ? feedbackBad[rnd.Next(feedbackBad.Length)] : feedbackGood[rnd.Next(feedbackGood.Length)]) : null,
                    FeedbackAt = attended ? Slot(d).AddHours(2) : null, CreatedAt = Slot(d).AddDays(-3)
                });
            }
            if (c.Stage == CandidateStage.Interview)
            {
                var d = today.AddDays(rnd.Next(0, 9));
                var mode = modes[rnd.Next(modes.Length)];
                db.Add(new CandidateInterview
                {
                    CandidateId = c.Id, RoundName = roundNames[Math.Min(r, roundNames.Length - 1)], ScheduledAt = Slot(d), DurationMinutes = 45,
                    InterviewerId = interviewers[rnd.Next(interviewers.Count)], Mode = mode,
                    LocationOrLink = mode == InterviewMode.Video ? "https://meet.example.com/hrms-" + rnd.Next(1000, 9999) : mode == InterviewMode.Phone ? "Phone call" : "Meeting room 2A",
                    Status = rnd.Next(8) == 0 ? InterviewStatus.Postponed : InterviewStatus.Scheduled, Result = InterviewResult.Pending, CreatedAt = nowUtc.AddDays(-rnd.Next(1, 4))
                });
            }
        }
        await db.SaveChangesAsync(ct);
    }

    private static string Pick(Random rnd, params string[] options) => options[rnd.Next(options.Length)];

    // ---------------- placeholder file generators ----------------

    /// <summary>A small, valid one-page PDF with a branded header and a few lines of text.</summary>
    public static byte[] PlaceholderPdf(string title, string name, string subtitle, DateOnly date, string[]? extraLines = null)
    {
        static string Esc(string s) => new string(s.Select(ch => ch < 32 || ch > 126 ? '?' : ch).ToArray()).Replace("\\", "\\\\").Replace("(", "\\(").Replace(")", "\\)");
        var lines = new List<string> { $"Name: {name}", subtitle.Length > 0 ? $"Reference: {subtitle}" : "", $"Date: {date:dd MMM yyyy}" };
        if (extraLines is not null) lines.AddRange(extraLines);
        lines.Add("");
        lines.Add("This is a sample placeholder document generated for demo data.");
        var sb = new StringBuilder();
        sb.Append("0.42 0.24 0.96 rg 0 752 595 90 re f\n");
        sb.Append("0.85 0.27 0.94 rg 0 748 595 4 re f\n");
        sb.Append($"BT /F1 24 Tf 1 1 1 rg 48 790 Td ({Esc(title)}) Tj ET\n");
        sb.Append($"BT /F2 11 Tf 1 1 1 rg 48 768 Td (STS People - employee records) Tj ET\n");
        var y = 700;
        foreach (var l in lines.Where(l => l != null))
        {
            if (l.Length > 0) sb.Append($"BT /F2 12 Tf 0.15 0.16 0.25 rg 48 {y} Td ({Esc(l.Length > 90 ? l[..90] : l)}) Tj ET\n");
            y -= 22;
        }
        sb.Append("0.9 0.9 0.95 rg 48 120 499 1 re f\n");
        sb.Append("BT /F2 9 Tf 0.5 0.5 0.6 rg 48 104 Td (Generated sample - not a real document.) Tj ET\n");
        var content = sb.ToString();

        var objs = new[]
        {
            "<< /Type /Catalog /Pages 2 0 R >>",
            "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
            "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>",
            "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>",
            "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
            $"<< /Length {Encoding.ASCII.GetByteCount(content)} >>\nstream\n{content}endstream"
        };
        var pdf = new StringBuilder("%PDF-1.4\n");
        var offsets = new List<int>();
        for (var i = 0; i < objs.Length; i++)
        {
            offsets.Add(Encoding.ASCII.GetByteCount(pdf.ToString()));
            pdf.Append($"{i + 1} 0 obj\n{objs[i]}\nendobj\n");
        }
        var xref = Encoding.ASCII.GetByteCount(pdf.ToString());
        pdf.Append($"xref\n0 {objs.Length + 1}\n0000000000 65535 f \n");
        foreach (var o in offsets) pdf.Append($"{o:D10} 00000 n \n");
        pdf.Append($"trailer\n<< /Size {objs.Length + 1} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n");
        return Encoding.ASCII.GetBytes(pdf.ToString());
    }

    /// <summary>A "passport photo" style PNG: tinted gradient background with a simple head-and-shoulders silhouette.</summary>
    public static byte[] PlaceholderPng(int seed)
    {
        const int w = 240, h = 300;
        var palette = new (byte r, byte g, byte b)[] { (99, 102, 241), (14, 165, 233), (16, 185, 129), (236, 72, 153), (245, 158, 11), (139, 92, 246) };
        var (pr, pg, pb) = palette[Math.Abs(seed) % palette.Length];
        var raw = new byte[h * (w * 3 + 1)];
        for (var y = 0; y < h; y++)
        {
            var row = y * (w * 3 + 1);
            raw[row] = 0;
            for (var x = 0; x < w; x++)
            {
                var t = (double)y / h;
                double r = 235 - 25 * t, g = 238 - 20 * t, b = 248 - 10 * t;
                var dxh = x - w / 2.0; var dyh = y - 115.0;
                var inHead = dxh * dxh / (48.0 * 48.0) + dyh * dyh / (58.0 * 58.0) <= 1;
                var dxs = x - w / 2.0; var dys = y - 330.0;
                var inBody = dxs * dxs / (110.0 * 110.0) + dys * dys / (130.0 * 130.0) <= 1;
                if (inHead || inBody)
                {
                    var k = inHead ? 0.78 : 0.95;
                    r = pr * k; g = pg * k; b = pb * k;
                }
                var p = row + 1 + x * 3;
                raw[p] = (byte)Math.Clamp(r, 0, 255); raw[p + 1] = (byte)Math.Clamp(g, 0, 255); raw[p + 2] = (byte)Math.Clamp(b, 0, 255);
            }
        }
        using var ms = new MemoryStream();
        ms.Write([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]);
        var ihdr = new byte[13];
        WriteBE(ihdr, 0, w); WriteBE(ihdr, 4, h);
        ihdr[8] = 8; ihdr[9] = 2; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
        Chunk(ms, "IHDR", ihdr);
        using (var z = new MemoryStream())
        {
            using (var zs = new ZLibStream(z, CompressionLevel.Optimal, leaveOpen: true)) zs.Write(raw);
            Chunk(ms, "IDAT", z.ToArray());
        }
        Chunk(ms, "IEND", []);
        return ms.ToArray();
    }

    private static void WriteBE(byte[] buf, int off, int v)
    {
        buf[off] = (byte)(v >> 24); buf[off + 1] = (byte)(v >> 16); buf[off + 2] = (byte)(v >> 8); buf[off + 3] = (byte)v;
    }

    private static void Chunk(Stream s, string type, byte[] data)
    {
        var len = new byte[4]; WriteBE(len, 0, data.Length);
        s.Write(len);
        var typeBytes = Encoding.ASCII.GetBytes(type);
        s.Write(typeBytes);
        s.Write(data);
        var crcInput = new byte[4 + data.Length];
        typeBytes.CopyTo(crcInput, 0); data.CopyTo(crcInput, 4);
        var crc = new byte[4]; WriteBE(crc, 0, (int)Crc32(crcInput));
        s.Write(crc);
    }

    private static uint[]? _crcTable;
    private static uint Crc32(byte[] data)
    {
        _crcTable ??= Enumerable.Range(0, 256).Select(n =>
        {
            var c = (uint)n;
            for (var k = 0; k < 8; k++) c = (c & 1) != 0 ? 0xEDB88320u ^ (c >> 1) : c >> 1;
            return c;
        }).ToArray();
        var crc = 0xFFFFFFFFu;
        foreach (var b in data) crc = _crcTable[(crc ^ b) & 0xFF] ^ (crc >> 8);
        return crc ^ 0xFFFFFFFFu;
    }
}
