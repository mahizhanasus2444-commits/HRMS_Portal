using Hrms.Api.Common;
using Microsoft.EntityFrameworkCore;

namespace Hrms.Api.Data;

/// <summary>Demo data for the Work module (helpdesk, incident reports, tasks, meeting notes, weekly reviews). Idempotent and deterministic.</summary>
public static class WorkSeed
{
    private sealed record Emp(int Id, string Name, int? ManagerId, string Dept, Role Role);

    public static async Task SeedAsync(HrmsDbContext db, Clock clock, CancellationToken ct = default)
    {
        if (await db.Set<HdTicket>().AnyAsync(ct) || await db.Set<WorkTask>().AnyAsync(ct)) return;

        var rnd = new Random(4242);
        var today = clock.Today;
        var nowUtc = DateTime.UtcNow;

        var roles = await db.Users.AsNoTracking().ToDictionaryAsync(u => u.EmployeeId, u => u.Role, ct);
        var emps = await db.Employees.AsNoTracking().Where(e => e.Status != EmployeeStatus.Exited)
            .Select(e => new { e.Id, Name = e.FirstName + " " + e.LastName, e.ManagerId, Dept = e.Department!.Code }).ToListAsync(ct);
        if (emps.Count < 5) return;
        var people = emps.Select(e => new Emp(e.Id, e.Name, e.ManagerId, e.Dept, roles.GetValueOrDefault(e.Id, Role.Employee))).ToList();
        var byId = people.ToDictionary(p => p.Id);
        var agents = people.Where(p => p.Role is Role.HR or Role.Admin).ToList();
        if (agents.Count == 0) agents = people.Take(2).ToList();
        var managers = people.Where(p => p.Role == Role.Manager).ToList();
        if (managers.Count == 0) managers = people.Where(p => people.Any(x => x.ManagerId == p.Id)).ToList();
        var engineers = people.Where(p => p.Dept is "ENG" or "QA").ToList();
        if (engineers.Count < 5) engineers = people;
        // Infra / application tickets can also be picked up by a couple of senior engineers.
        var techAgents = agents.Concat(engineers.Where(e => e.Role == Role.Manager).Take(2)).ToList();
        var projects = await db.Projects.AsNoTracking().OrderBy(p => p.Id).ToListAsync(ct);
        if (projects.Count == 0) return;
        var deliveryProjects = projects.Where(p => p.Code is not ("INT" or "TRAIN")).ToList();
        if (deliveryProjects.Count == 0) deliveryProjects = projects;

        T Pick<T>(IReadOnlyList<T> list) => list[rnd.Next(list.Count)];
        DateOnly WorkDayBack(int daysAgo)
        {
            var d = today.AddDays(-daysAgo);
            while (d.DayOfWeek is DayOfWeek.Saturday or DayOfWeek.Sunday) d = d.AddDays(-1);
            return d;
        }
        DateTime At(DateOnly d, int minH = 9, int maxH = 18) => clock.ToUtc(d, new TimeOnly(rnd.Next(minH, maxH), rnd.Next(0, 4) * 15));
        DateTime Min(DateTime a, DateTime b) => a < b ? a : b;

        // =========================== Helpdesk tickets ===========================
        var titles = new Dictionary<string, string[]>
        {
            ["CPU"] = ["Desktop freezes after 20 minutes", "System very slow when building solution", "CPU fan making loud noise"],
            ["Keyboard"] = ["Several keys not responding", "Keyboard replacement needed"],
            ["Monitor"] = ["Second monitor not detected", "Display flickering on main screen", "Need an extra monitor for testing"],
            ["Mouse"] = ["Mouse cursor jumping randomly", "Wireless mouse not pairing"],
            ["Power/Restart"] = ["Machine restarts on its own", "Laptop not charging", "UPS beeping at my desk"],
            ["Internet slow"] = ["Internet very slow since morning", "Video calls dropping frequently"],
            ["LAN"] = ["LAN port at my desk is dead", "Network cable needs replacement"],
            ["URL blocked"] = ["Documentation site blocked by firewall", "Package registry URL blocked"],
            ["Server connectivity"] = ["Cannot reach the UAT server", "Remote desktop to build server fails", "VPN connects but server unreachable"],
            ["Windows"] = ["Windows update stuck at 35%", "Blue screen after latest update", "Need Windows profile reset"],
            ["Visual Studio"] = ["Visual Studio license expired", "Visual Studio crashes when opening solution"],
            ["SQL Server"] = ["Need SQL Server developer edition installed", "Cannot connect to SQL Server on dev box"],
            ["Browser"] = ["Browser keeps resetting the homepage", "Need a second browser for testing"],
            ["Source control"] = ["Access needed to the mobile repository", "Git push rejected — permission denied"],
            ["IIS"] = ["IIS app pool keeps stopping", "Need IIS configured on new machine"],
            ["Software install"] = ["Please install a diagram tool", "Need a PDF editor installed", "Install Postman for API testing"],
            ["Rights/permission"] = ["Need admin rights for local install", "Shared drive access for QA folder"],
            ["Email"] = ["Mailbox full warning", "Not receiving external emails", "Need a distribution list created"],
            ["Payslip query"] = ["Payslip shows wrong allowance", "Need last 3 months' payslips", "Tax deduction query"],
            ["Leave balance query"] = ["Earned leave balance looks incorrect", "Comp-off not credited"],
            ["Letter request"] = ["Address proof letter for bank", "Employment verification letter", "Experience letter for visa"],
            ["ID card"] = ["Lost my ID card", "ID card photo needs update"],
            ["Stationery"] = ["Need notebooks and markers for workshop", "Whiteboard markers out of stock"],
            ["Courier/Travel"] = ["Courier documents to client office", "Cab booking for client visit"],
            ["Seating"] = ["Need to move closer to my team", "Chair is broken"],
            ["AC/Electrical"] = ["AC too cold in the east bay", "Power socket not working at desk"],
            ["Housekeeping"] = ["Pantry needs cleaning", "Meeting room left untidy"],
        };
        var resolutions = new[]
        {
            "Replaced the faulty part and verified with the user.", "Reconfigured settings; issue no longer reproducible.",
            "Applied the pending update and restarted the machine.", "Access granted as requested.", "Installed and licensed the software.",
            "Shared the requested document with the employee.", "Escalated to vendor; replacement installed.", "Cleared cache and reset the profile.",
        };
        var commentsPool = new[]
        {
            "Can you please check at the earliest? It is blocking my work.", "Checked remotely — will come by your desk after lunch.",
            "Waiting for the vendor to deliver the part.", "Is this still happening after the restart?", "Yes, still happening intermittently.",
            "Please share a screenshot of the error.", "Shared the screenshot on chat.", "Raised a purchase request for the replacement.",
        };

        var tickets = new List<HdTicket>();
        for (var i = 0; i < 46; i++)
        {
            var cat = Pick(Hrms.Api.Features.WorkEndpoints.HdCatalog);
            var problem = Pick(cat.Problems);
            var raiser = Pick(people);
            var daysAgo = i < 8 ? rnd.Next(0, 3) : rnd.Next(1, 61);
            var day = WorkDayBack(daysAgo);
            var created = Min(At(day), nowUtc.AddMinutes(-30 - rnd.Next(60, 400)));
            var pr = rnd.Next(100) switch { < 10 => HdPriority.Critical, < 35 => HdPriority.High, < 80 => HdPriority.Medium, _ => HdPriority.Low };
            var type = cat.Team is HdTeam.HR or HdTeam.Admin || problem is "Software install" or "Rights/permission" ? HdTicketType.Request : HdTicketType.Issue;
            var t = new HdTicket
            {
                RefNo = "T" + Guid.NewGuid().ToString("N")[..15], Type = type, Team = cat.Team, Category = cat.Name, ProblemType = problem,
                Title = Pick(titles[problem]), Priority = pr, IssueSince = day.AddDays(-rnd.Next(0, 3)), RaisedById = raiser.Id,
                Description = $"{Pick(titles[problem])}. Noticed this {(rnd.Next(2) == 0 ? "since yesterday" : "this morning")}; " +
                              $"{(rnd.Next(2) == 0 ? "restarting did not help." : "it affects my day-to-day work.")} Please look into it.",
                Status = HdStatus.Open, SlaDueAt = created.AddHours(HdTicket.SlaHours(pr)), CreatedAt = created, UpdatedAt = created,
            };
            t.Events.Add(new HdTicketEvent { ActorId = raiser.Id, Kind = HdEventKind.Created, ToStatus = HdStatus.Open, Text = $"Ticket raised ({pr} priority)", At = created });

            var age = (nowUtc - created).TotalDays;
            var target = age switch
            {
                < 1 => rnd.Next(3) == 0 ? HdStatus.InProgress : HdStatus.Open,
                < 4 => Pick(new[] { HdStatus.Open, HdStatus.InProgress, HdStatus.InProgress, HdStatus.OnHold, HdStatus.Fixed }),
                < 12 => Pick(new[] { HdStatus.InProgress, HdStatus.OnHold, HdStatus.Fixed, HdStatus.Fixed, HdStatus.Closed, HdStatus.Closed }),
                _ => rnd.Next(100) switch { < 72 => HdStatus.Closed, < 84 => HdStatus.Fixed, < 92 => HdStatus.Invalid, _ => HdStatus.OnHold },
            };
            var cursor = created;
            void Move(HdStatus to, int? actor, string? note, double hoursLater)
            {
                cursor = Min(cursor.AddHours(hoursLater), nowUtc.AddMinutes(-5));
                t.Events.Add(new HdTicketEvent { ActorId = actor, Kind = HdEventKind.StatusChange, FromStatus = t.Status, ToStatus = to, Text = note, At = cursor });
                t.Status = to;
                t.UpdatedAt = cursor;
            }
            if (target != HdStatus.Open)
            {
                var pool = cat.Team is HdTeam.Infra or HdTeam.Application ? techAgents : agents;
                var agent = Pick(pool);
                if (agent.Id == raiser.Id) agent = agents.FirstOrDefault(a => a.Id != raiser.Id) ?? agent;
                t.AssignedToId = agent.Id;
                cursor = Min(cursor.AddMinutes(rnd.Next(10, 120)), nowUtc.AddMinutes(-10));
                t.Events.Add(new HdTicketEvent { ActorId = agents[0].Id, Kind = HdEventKind.Assigned, Text = $"Assigned to {agent.Name}", At = cursor });
                Move(HdStatus.InProgress, agent.Id, null, 0.2);
                if (rnd.Next(3) > 0)
                {
                    cursor = Min(cursor.AddHours(rnd.NextDouble() * 3), nowUtc.AddMinutes(-5));
                    t.Events.Add(new HdTicketEvent { ActorId = rnd.Next(2) == 0 ? raiser.Id : agent.Id, Kind = HdEventKind.Comment, Text = Pick(commentsPool), At = cursor });
                }
                if (target == HdStatus.OnHold) Move(HdStatus.OnHold, agent.Id, "Waiting on vendor / additional information.", rnd.NextDouble() * 4);
                if (target is HdStatus.Fixed or HdStatus.Closed or HdStatus.Invalid)
                {
                    var sla = HdTicket.SlaHours(pr);
                    var resolveAfter = sla * (0.15 + rnd.NextDouble() * 1.35); // some tickets breach their SLA
                    var resolvedAt = Min(created.AddHours(resolveAfter), nowUtc.AddMinutes(-20));
                    if (resolvedAt <= cursor) resolvedAt = cursor.AddMinutes(15);
                    var note = target == HdStatus.Invalid ? "Not an issue — working as expected / duplicate of an earlier ticket." : Pick(resolutions);
                    Move(target == HdStatus.Invalid ? HdStatus.Invalid : HdStatus.Fixed, agent.Id, note, (resolvedAt - cursor).TotalHours);
                    t.ResolvedAt = cursor;
                    t.ResolutionNote = note;
                    if (target == HdStatus.Closed)
                    {
                        var rating = rnd.Next(100) switch { < 45 => 5, < 78 => 4, < 92 => 3, < 97 => 2, _ => 1 };
                        cursor = Min(cursor.AddHours(rnd.Next(1, 30)), nowUtc.AddMinutes(-2));
                        if (rnd.Next(5) > 0)
                        {
                            t.Rating = rating;
                            t.RatingComment = rating >= 4 ? Pick(new[] { "Quick turnaround, thanks!", "Resolved nicely.", null }) : Pick(new[] { "Took longer than expected.", null });
                            t.Events.Add(new HdTicketEvent { ActorId = raiser.Id, Kind = HdEventKind.Rated, Text = $"Rated {rating}/5" + (t.RatingComment is { } c ? $" — {c}" : ""), At = cursor });
                        }
                        Move(HdStatus.Closed, raiser.Id, "Confirmed fixed.", 0.05);
                        t.ClosedAt = cursor;
                    }
                }
            }
            tickets.Add(t);
        }
        db.AddRange(tickets);
        await db.SaveChangesAsync(ct);
        foreach (var t in tickets) t.RefNo = $"TKT-{t.Id:00000}";
        await db.SaveChangesAsync(ct);

        // =========================== Incident reports ===========================
        var lead = managers.FirstOrDefault() ?? people[0];
        var incidents = new (string Title, RcaSeverity Sev, RcaStatus Status, int DaysAgo, double Hours, string Details, string Impact, string Commercial, string Analysis, string Root, string Solution, string Corrective, string Observation, string Learnings, string Conclusion)[]
        {
            ("Login failures after certificate renewal", RcaSeverity.High, RcaStatus.Closed, 52, 3.5,
                "Users were unable to sign in to the web portal; the identity endpoint returned 500 errors for all requests.",
                "All users of the portal were unable to log in for about 3.5 hours during business hours.",
                "No direct revenue loss; two client escalations received and an SLA credit discussion was raised.",
                "Reviewed server logs, compared configuration across environments and replayed the failing token requests in staging.",
                "The renewed TLS certificate was installed without the intermediate chain, so the token-signing call to the identity service failed validation.",
                "Re-imported the certificate with the full chain and recycled the application pools.",
                "Added a certificate chain check to the deployment checklist and an expiry/validity monitor with alerts 30 days ahead.",
                "Manual infrastructure steps carried out late in the day are not peer-reviewed.",
                "Every production change, however small, needs a second pair of eyes and a post-change smoke test.",
                "Root cause fixed and preventive monitoring is live. Closed after two weeks without recurrence."),
            ("Duplicate notifications sent to customers", RcaSeverity.Medium, RcaStatus.Resolved, 38, 6,
                "Customers received the same order notification two to four times within a few minutes.",
                "Roughly 1,800 customers received duplicate messages; the support team handled an increase in calls.",
                "Additional messaging cost of a few thousand messages; no contractual penalty.",
                "Traced message ids through the queue and found the same message processed by two consumers.",
                "A scaling change doubled the worker count, and the consumer acknowledged messages only after a slow downstream call, causing redelivery.",
                "Made the consumer idempotent using the message id and moved the acknowledgement after a short local commit.",
                "Load-test queue consumers whenever the worker count changes; add a duplicate-delivery alert.",
                "Retry/redelivery behaviour of the queue was not well understood by the team.",
                "Design every consumer to be idempotent from day one.",
                "Fix verified in production; monitoring for one more release before closing."),
            ("Report generation timing out at month end", RcaSeverity.Medium, RcaStatus.Closed, 30, 9,
                "Month-end summary reports took over 10 minutes and timed out for larger accounts.",
                "Finance users of three accounts could not download month-end reports on the first working day.",
                "Delayed invoicing for one account by a day.",
                "Captured query plans during the slow window and compared them with the previous month.",
                "A missing composite index caused a full scan once the transactions table crossed a size threshold.",
                "Added the composite index and rewrote the aggregate query to use it.",
                "Added a performance test with production-sized data to the release pipeline.",
                "Data growth assumptions were last reviewed a year ago.",
                "Review indexes and slow-query logs every quarter.",
                "Resolved; reports now complete within 40 seconds."),
            ("Mobile app crash on older Android versions", RcaSeverity.High, RcaStatus.Resolved, 18, 28,
                "The latest release crashed on launch for users on older Android versions.",
                "About 12% of active mobile users could not open the app for just over a day.",
                "Store rating dropped and an estimated small loss of orders over the period.",
                "Reproduced on an emulator, checked crash reports grouped by OS version and bisected the release.",
                "A new library used an API not available on older Android versions; the minimum SDK check was missed in review.",
                "Released a hotfix with a compatibility fallback and staged rollout.",
                "Added older OS versions to the device test matrix and enabled staged rollouts by default.",
                "Release checklist did not include a device matrix sign-off.",
                "Use staged rollouts and watch crash dashboards for the first 24 hours after each release.",
                "Hotfix rolled out to 100%; crash rate back to baseline."),
            ("Scheduled backup job silently failing", RcaSeverity.Low, RcaStatus.YetToConclude, 9, 0,
                "Nightly backups for the reporting database had not completed for five nights; no alert was raised.",
                "No data loss occurred, but the recovery point for reporting data was five days old.",
                "None so far.",
                "Investigating job history and storage quotas on the backup target.",
                "", "", "", "", "", ""),
            ("Support portal slow during peak hours", RcaSeverity.Medium, RcaStatus.YetToConclude, 3, 4,
                "Pages of the support portal took 8–15 seconds to load between 11:00 and 15:00.",
                "Support agents' productivity dropped; average handling time went up noticeably.",
                "Under assessment.",
                "Collected APM traces; suspect connection pool exhaustion on the API tier.",
                "", "", "", "", "", ""),
        };
        var incidentRows = new List<IncidentReport>();
        for (var i = 0; i < incidents.Length; i++)
        {
            var x = incidents[i];
            var proj = deliveryProjects[i % deliveryProjects.Count];
            var start = clock.ToUtc(WorkDayBack(x.DaysAgo), new TimeOnly(10 + i % 5, 15));
            var preparer = i % 2 == 0 ? lead : Pick(managers.Count > 0 ? managers : people);
            string? N(string s) => string.IsNullOrWhiteSpace(s) ? null : s;
            incidentRows.Add(new IncidentReport
            {
                RefNo = "T" + Guid.NewGuid().ToString("N")[..15], ProjectId = proj.Id, IssueFrom = start.AddMinutes(-20), ImpactFrom = start,
                ImpactTo = x.Hours > 0 ? start.AddHours(x.Hours) : null, ReportedBy = i % 2 == 0 ? "Client operations desk" : "Internal monitoring",
                ReportedAt = start.AddMinutes(25), Title = x.Title, Details = x.Details, ImpactBrief = x.Impact, Severity = x.Sev, CommercialImpact = x.Commercial,
                Analysis = x.Analysis, RootCause = N(x.Root), Solution = N(x.Solution), CorrectiveAction = N(x.Corrective), Observation = N(x.Observation),
                Learnings = N(x.Learnings), Conclusion = N(x.Conclusion), PreparedById = preparer.Id, Status = x.Status, CreatedById = preparer.Id,
                CreatedAt = start.AddHours(Math.Max(1, x.Hours) + 2), UpdatedAt = start.AddDays(Math.Min(x.DaysAgo, 5)),
            });
        }
        db.AddRange(incidentRows);
        await db.SaveChangesAsync(ct);
        foreach (var r in incidentRows) r.RefNo = $"IR-{r.Id:0000}";
        await db.SaveChangesAsync(ct);

        // =========================== Tasks ===========================
        var taskTitles = new (WorkTaskCategory Cat, string Title)[]
        {
            (WorkTaskCategory.BugFixing, "Fix date filter on the orders grid"), (WorkTaskCategory.BugFixing, "Session timeout not redirecting to login"),
            (WorkTaskCategory.BugFixing, "Export to CSV drops the last row"), (WorkTaskCategory.BugFixing, "Push notifications not received on iOS"),
            (WorkTaskCategory.Design, "Design the new onboarding screens"), (WorkTaskCategory.Design, "Wireframes for the reports dashboard"),
            (WorkTaskCategory.ChangeRequirement, "Add approval step for refunds above limit"), (WorkTaskCategory.ChangeRequirement, "Change invoice numbering format"),
            (WorkTaskCategory.Release, "Prepare release notes for the next sprint"), (WorkTaskCategory.Release, "Production deployment checklist"),
            (WorkTaskCategory.Tuning, "Optimise the customer search query"), (WorkTaskCategory.Tuning, "Reduce API cold-start time"),
            (WorkTaskCategory.Support, "Investigate client report on missing data"), (WorkTaskCategory.Support, "Assist client with bulk import"),
            (WorkTaskCategory.Planning, "Sprint planning and estimation"), (WorkTaskCategory.Planning, "Capacity plan for next quarter"),
            (WorkTaskCategory.Demo, "Prepare demo for the steering committee"), (WorkTaskCategory.Beta, "Beta feedback triage"),
            (WorkTaskCategory.Maintenance, "Upgrade framework packages"), (WorkTaskCategory.Maintenance, "Rotate service credentials"),
            (WorkTaskCategory.DailyJob, "Monitor nightly jobs and report failures"), (WorkTaskCategory.Incident, "Follow-up actions from incident review"),
            (WorkTaskCategory.UrgentRequirement, "Hotfix for checkout failure"), (WorkTaskCategory.FutureRequirement, "Research offline mode for the app"),
            (WorkTaskCategory.ChangeRequirement, "Allow multiple addresses per customer"), (WorkTaskCategory.Design, "Revamp email templates"),
            (WorkTaskCategory.BugFixing, "Pagination broken on mobile view"), (WorkTaskCategory.Tuning, "Add caching to lookup endpoints"),
            (WorkTaskCategory.Support, "Data correction request from client"), (WorkTaskCategory.Release, "UAT sign-off coordination"),
        };
        var checklistPool = new[] { "Analyse requirement", "Write unit tests", "Code review", "Update documentation", "Deploy to UAT", "QA sign-off", "Demo to stakeholders", "Update API contract" };
        var taskComments = new[]
        {
            "Started on this; will share an update by end of day.", "Blocked on access to the UAT database.", "Client confirmed the requirement on the call.",
            "PR raised, please review.", "Moved to hold until the client shares sample data.", "Done from my side, please verify.", "Estimate looks low — might need another day.",
            "Reproduced the issue locally.", "Please prioritise this over the design work.",
        };
        var logNotes = new[] { "Analysis", "Development", "Testing", "Fixes after review", "Deployment", "Client call", "Documentation" };

        var assigners = managers.Count > 0 ? managers : people.Take(3).ToList();
        var tasks = new List<WorkTask>();
        for (var i = 0; i < 82; i++)
        {
            var (cat, title) = taskTitles[i % taskTitles.Length];
            var assignee = Pick(engineers);
            var assigner = assignee.ManagerId is { } m && byId.TryGetValue(m, out var mgr) && mgr.Role != Role.Employee ? mgr : Pick(assigners);
            if (i % 9 == 0) assigner = assignee; // some self-created tasks
            var start = WorkDayBack(rnd.Next(0, 80));
            var target = start.AddDays(rnd.Next(2, 21));
            var est = (decimal)rnd.Next(2, 33);
            var pr = rnd.Next(100) switch { < 15 => WorkTaskPriority.Critical, < 50 => WorkTaskPriority.Important, _ => WorkTaskPriority.General };
            WorkTaskStatus status;
            if (start > today.AddDays(-2)) status = rnd.Next(3) == 0 ? WorkTaskStatus.InProgress : WorkTaskStatus.YetToStart;
            else if (target < today.AddDays(-10)) status = rnd.Next(100) switch { < 55 => WorkTaskStatus.Closed, < 80 => WorkTaskStatus.Completed, < 92 => WorkTaskStatus.InProgress, _ => WorkTaskStatus.HoldByClient };
            else status = rnd.Next(100) switch { < 40 => WorkTaskStatus.InProgress, < 55 => WorkTaskStatus.YetToStart, < 63 => WorkTaskStatus.HoldInternal, < 70 => WorkTaskStatus.HoldByClient, _ => WorkTaskStatus.Completed };
            var created = At(start.AddDays(-rnd.Next(0, 3)));
            var t = new WorkTask
            {
                RefNo = "T" + Guid.NewGuid().ToString("N")[..15], ProjectId = Pick(deliveryProjects).Id, Category = cat, Title = title,
                Details = $"{title}. Acceptance: change is verified in UAT and documented. Coordinate with QA before release.",
                AssigneeId = i % 23 == 7 ? null : assignee.Id, AssignedById = assigner.Id, StartDate = start, TargetDate = target, EstimatedHours = est,
                Priority = pr, Status = status, CreatedAt = created, UpdatedAt = created,
            };
            t.Activity.Add(new WorkTaskActivity { ActorId = assigner.Id, Kind = WorkActivityKind.Change, Text = "Created the task", At = created });

            var items = rnd.Next(0, 5);
            var progress = WorkTask.IsDone(status) ? 1.0 : status == WorkTaskStatus.YetToStart ? 0 : rnd.NextDouble();
            for (var c = 0; c < items; c++)
                t.Checklist.Add(new WorkTaskChecklistItem { Text = checklistPool[(i + c) % checklistPool.Length], Order = c, Done = c < Math.Round(items * progress) });

            if (status != WorkTaskStatus.YetToStart && t.AssigneeId is { } aid)
            {
                var end = WorkTask.IsDone(status) ? target.AddDays(rnd.Next(-3, 5)) : today;
                if (end > today) end = today;
                if (end < start) end = start;
                var days = Math.Max(1, end.DayNumber - start.DayNumber);
                var logCount = rnd.Next(1, Math.Min(6, days + 1) + 1);
                for (var l = 0; l < logCount; l++)
                {
                    var d = start.AddDays(rnd.Next(0, days + 1));
                    if (d.DayOfWeek is DayOfWeek.Saturday or DayOfWeek.Sunday) d = d.AddDays(d.DayOfWeek == DayOfWeek.Saturday ? -1 : -2);
                    if (d < start) d = start;
                    var h = rnd.Next(2, 13) / 2m;
                    t.Logs.Add(new WorkTaskLog { EmployeeId = aid, Date = d, Hours = h, Note = Pick(logNotes), CreatedAt = clock.ToUtc(d, new TimeOnly(18, 0)) });
                    t.ActualHours += h;
                }
                var moved = Min(created.AddHours(rnd.Next(2, 30)), nowUtc.AddMinutes(-30));
                t.Activity.Add(new WorkTaskActivity { ActorId = aid, Kind = WorkActivityKind.Change, Text = "Moved YetToStart → InProgress", At = moved });
                if (status is WorkTaskStatus.HoldByClient or WorkTaskStatus.HoldInternal)
                    t.Activity.Add(new WorkTaskActivity { ActorId = aid, Kind = WorkActivityKind.Change, Text = $"Moved InProgress → {status}", At = Min(moved.AddDays(1), nowUtc.AddMinutes(-20)) });
                if (WorkTask.IsDone(status))
                {
                    var done = clock.ToUtc(end, new TimeOnly(17, 30));
                    t.CompletedAt = Min(done, nowUtc.AddMinutes(-15));
                    t.Activity.Add(new WorkTaskActivity { ActorId = aid, Kind = WorkActivityKind.Change, Text = "Moved InProgress → Completed", At = t.CompletedAt.Value });
                    if (status == WorkTaskStatus.Closed)
                        t.Activity.Add(new WorkTaskActivity { ActorId = assigner.Id, Kind = WorkActivityKind.Change, Text = "Moved Completed → Closed", At = Min(t.CompletedAt.Value.AddHours(20), nowUtc.AddMinutes(-10)) });
                }
                t.UpdatedAt = t.Activity.Max(a => a.At);
            }
            for (var c = rnd.Next(0, 4); c > 0; c--)
            {
                var who = c % 2 == 0 ? assigner.Id : t.AssigneeId ?? assigner.Id;
                t.Activity.Add(new WorkTaskActivity { ActorId = who, Kind = WorkActivityKind.Comment, Text = Pick(taskComments), At = Min(created.AddHours(rnd.Next(3, 24 * 6)), nowUtc.AddMinutes(-40)) });
            }
            tasks.Add(t);
        }
        db.AddRange(tasks);
        await db.SaveChangesAsync(ct);
        foreach (var t in tasks) t.RefNo = $"TSK-{t.Id:0000}";
        await db.SaveChangesAsync(ct);

        // =========================== Meeting notes ===========================
        var meetingDefs = new (string Title, int DaysAgo, string Summary, string[] Points)[]
        {
            ("Sprint planning — upcoming sprint", 3, "Agreed sprint goal and scope; capacity reduced due to planned leave.",
                ["Finalise the refund approval flow before mid-sprint demo", "Pair on the search performance issue", "Update the release calendar", "Confirm UAT environment availability with infra"]),
            ("Client weekly sync", 6, "Client reviewed the beta build; positive feedback on the new onboarding.",
                ["Share beta feedback summary with the client", "Investigate the reported export issue", "Schedule a demo of the reports dashboard"]),
            ("Release retrospective", 13, "Release went out on time; two hotfixes were needed afterwards.",
                ["Add older device versions to the test matrix", "Document the rollback procedure", "Automate the smoke test after deployment", "Review alert thresholds"]),
            ("Architecture review — notifications", 20, "Decided to make all queue consumers idempotent.",
                ["Write a design note for idempotent consumers", "Spike: outbox pattern for order events", "Estimate effort for the migration"]),
            ("Quarterly planning", 34, "Priorities for the quarter agreed with product owners.",
                ["Publish the quarterly roadmap", "Identify hiring needs for the mobile team", "Plan training on performance tuning", "Set up monthly stakeholder demos", "Review support backlog trends"]),
        };
        var notes = new List<MeetingNote>();
        var convertedPoints = new List<(MeetingPoint Point, MeetingNote Note)>();
        for (var i = 0; i < meetingDefs.Length; i++)
        {
            var d = meetingDefs[i];
            var owner = managers.Count > 0 ? managers[i % managers.Count] : people[i];
            var team = people.Where(p => p.ManagerId == owner.Id).ToList();
            if (team.Count < 2) team = engineers.Where(e => e.Id != owner.Id).Take(5).ToList();
            var attendees = team.OrderBy(_ => rnd.Next()).Take(Math.Min(team.Count, rnd.Next(3, 7))).Select(p => p.Id).Append(owner.Id).Distinct().ToList();
            var date = WorkDayBack(d.DaysAgo);
            var note = new MeetingNote
            {
                Title = d.Title, Date = date, ProjectId = i == 4 ? null : deliveryProjects[i % deliveryProjects.Count].Id, Summary = d.Summary,
                CreatedById = owner.Id, CreatedAt = clock.ToUtc(date, new TimeOnly(17, 0)),
            };
            foreach (var a in attendees) note.Attendees.Add(new MeetingAttendee { EmployeeId = a });
            for (var p = 0; p < d.Points.Length; p++)
            {
                var resp = attendees[(p + 1) % attendees.Count];
                var point = new MeetingPoint
                {
                    Point = d.Points[p], ResponsibleId = resp, TargetDate = date.AddDays(rnd.Next(3, 15)), Order = p,
                    Status = d.DaysAgo > 10 && rnd.Next(3) > 0 ? MeetingPointStatus.Done : MeetingPointStatus.Open,
                };
                note.Points.Add(point);
                if (p == 0 && note.ProjectId is not null) convertedPoints.Add((point, note));
            }
            notes.Add(note);
        }
        db.AddRange(notes);
        await db.SaveChangesAsync(ct);

        var linked = new List<WorkTask>();
        foreach (var (point, note) in convertedPoints)
        {
            var t = new WorkTask
            {
                RefNo = "T" + Guid.NewGuid().ToString("N")[..15], ProjectId = note.ProjectId!.Value, Category = WorkTaskCategory.Planning,
                Title = point.Point, Details = $"Action point from meeting \"{note.Title}\" held on {note.Date:dd MMM yyyy}.\n\n{point.Point}",
                AssigneeId = point.ResponsibleId, AssignedById = note.CreatedById, StartDate = note.Date, TargetDate = point.TargetDate, EstimatedHours = 4,
                Priority = WorkTaskPriority.Important, CreatedAt = note.CreatedAt.AddMinutes(10), UpdatedAt = note.CreatedAt.AddMinutes(10),
                Status = point.Status == MeetingPointStatus.Done ? WorkTaskStatus.Completed : WorkTaskStatus.InProgress,
                CompletedAt = point.Status == MeetingPointStatus.Done ? note.CreatedAt.AddDays(4) : null,
            };
            t.Activity.Add(new WorkTaskActivity { ActorId = note.CreatedById, Kind = WorkActivityKind.Change, Text = $"Created from meeting \"{note.Title}\"", At = t.CreatedAt });
            db.Add(t);
            linked.Add(t);
            point.Task = t;
        }
        await db.SaveChangesAsync(ct);
        foreach (var t in linked) t.RefNo = $"TSK-{t.Id:0000}";
        await db.SaveChangesAsync(ct);

        // =========================== Weekly reviews ===========================
        var reviewPoints = new[]
        {
            "Progress on sprint tasks; blockers on UAT access.", "Code review turnaround and quality of PRs.", "Upcoming leave and cover plan.",
            "Learning goals — performance tuning course.", "Client feedback on recent delivery.", "Estimation accuracy for last sprint.",
        };
        var reviewRemarks = new[]
        {
            "Good progress this week. Keep the PRs smaller.", "Needs to raise blockers earlier.", "Excellent ownership on the hotfix.",
            "On track. Agreed to pair on the tuning task.", "Consistent delivery; focus on documentation next week.",
        };
        var currentWeek = Clock.WeekStart(today);
        var reviewers = managers.Where(m => people.Any(p => p.ManagerId == m.Id)).Take(4).ToList();
        var reviews = new List<WeeklyReview>();
        foreach (var reviewer in reviewers)
        {
            var reports = people.Where(p => p.ManagerId == reviewer.Id).Take(8).ToList();
            for (var w = 0; w < 4; w++)
            {
                var ws = currentWeek.AddDays(-7 * w);
                foreach (var e in reports)
                {
                    if (rnd.Next(10) == 0) continue; // a few skipped weeks
                    var sched = ws.AddDays(rnd.Next(0, 5));
                    var completed = sched < today && (w > 0 ? rnd.Next(10) > 0 : rnd.Next(2) == 0);
                    reviews.Add(new WeeklyReview
                    {
                        EmployeeId = e.Id, ReviewerId = reviewer.Id, WeekStart = ws, ScheduledDate = sched,
                        Points = completed || rnd.Next(2) == 0 ? $"{Pick(reviewPoints)}\n{Pick(reviewPoints)}" : null,
                        Remarks = completed ? Pick(reviewRemarks) : null,
                        Status = completed ? WeeklyReviewStatus.Completed : WeeklyReviewStatus.Pending,
                        Rating = completed && rnd.Next(4) > 0 ? rnd.Next(3, 6) : null,
                        CompletedAt = completed ? clock.ToUtc(sched, new TimeOnly(16, 30)) : null,
                        CreatedAt = clock.ToUtc(ws, new TimeOnly(9, 30)),
                    });
                }
            }
        }
        db.AddRange(reviews);
        await db.SaveChangesAsync(ct);
    }

}
