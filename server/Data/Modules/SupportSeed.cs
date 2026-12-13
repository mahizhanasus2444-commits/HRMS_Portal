using Hrms.Api.Common;
using Microsoft.EntityFrameworkCore;

namespace Hrms.Api.Data;

/// <summary>Demo data for the support desk module (fictional customers and content). Idempotent and deterministic.</summary>
public static class SupportSeed
{
    private static readonly string[] Subjects =
    [
        "Hotel booking confirmation email not received", "Flight search returns no results for DEL-BOM sector", "Payment gateway timeout on checkout",
        "Invoice PDF shows wrong GST amount", "Agent wallet balance not updated after refund", "New report: daily booking summary by branch",
        "Cancellation charges calculated incorrectly", "Login OTP delayed for B2B agents", "Add markup configuration per supplier",
        "Bus seat layout not loading on mobile", "Visa application status stuck in review", "Refund not reflected in customer ledger",
        "Duplicate PNR created for the same booking", "Change company logo on e-vouchers", "Payroll export missing new allowance column",
        "Leave balance mismatch after year-end run", "Purchase order approval email sent repeatedly", "Stock ledger report slow for large date ranges",
        "GST return JSON export fails validation", "Holiday package itinerary PDF misaligned", "Customer unable to reset password",
        "Commission report totals do not match ledger", "Hotel images not loading from supplier API", "WhatsApp notification for booking confirmation",
        "Train availability API returns 500 intermittently", "Coupon code applied twice on checkout", "Clarification on fare rules display",
        "Sub-agent creation fails with duplicate email", "Change in TDS calculation for vendors", "Back office session expires too quickly",
        "App crash on Android 14 during payment", "Bulk upload for markup rules", "Seat map shows sold seats as available",
        "Currency conversion rate not refreshed", "Credit note for partial cancellation", "Supplier settlement report mismatch",
        "Ticket issue error: segment sold out", "Dashboard widgets blank for new branch users", "Enable two-factor login for admin users",
        "SMS gateway delivery delays", "Booking amendment fee not shown to agent", "Export of customer list to Excel truncates rows",
    ];

    private static readonly string[] Customers = ["BlueOrbit Travels", "Sunrise Holidays", "MetroTrip Agency", "Coastal Tours", "Peakline Logistics", "GreenLeaf Retail", "Skyward Journeys", "Harbor Freight Co"];
    private static readonly string[] ContactFirst = ["Anand", "Rekha", "Joseph", "Farah", "Mukesh", "Latha", "Victor", "Sneha", "Imran", "Usha"];
    private static readonly string[] SubCats = ["Booking", "Payment", "Reports", "Login / Access", "Notifications", "Invoice / GST", "Refunds", "Performance", "Masters", "Mobile app", "API / Integration", "UI change"];
    private static readonly string[] TagPool = ["b2b", "b2c", "payment", "refund", "report", "api", "mobile", "gst", "performance", "ui", "data-fix"];
    private static readonly string[] Comments =
    [
        "Reproduced on staging, checking logs.", "Client shared screenshots over email.", "Root cause identified in the fare cache refresh job.",
        "Waiting for supplier to confirm the API change.", "Fix deployed to beta, requested client to verify.", "Client confirmed the fix works.",
        "Needs DB script; raised with the DBA.", "Discussed on call with the client, scope agreed.", "Unable to reproduce, asked for booking reference.",
        "Added monitoring alert to catch this earlier.",
    ];

    public static async Task SeedAsync(HrmsDbContext db, Clock clock, CancellationToken ct = default)
    {
        if (await db.Set<SupportItem>().AnyAsync(ct)) return;
        var rnd = new Random(7301);
        var today = clock.Today;
        var now = DateTime.UtcNow;

        var emps = await db.Employees.AsNoTracking().Where(e => e.Status != EmployeeStatus.Exited)
            .Select(e => new { e.Id, Dept = e.Department!.Code, Title = e.Designation!.Title, Name = e.FirstName + " " + e.LastName }).OrderBy(e => e.Id).ToListAsync(ct);
        if (emps.Count < 5) return;
        var allProjects = await db.Projects.AsNoTracking().Where(p => p.IsActive).OrderBy(p => p.Id).ToListAsync(ct);
        var products = allProjects.Where(p => p.Code is not ("INT" or "TRAIN")).ToList();
        if (products.Count == 0) products = allProjects;
        if (products.Count == 0) return;
        T Pick<T>(IReadOnlyList<T> list) => list[rnd.Next(list.Count)];

        // ---------------- Support level configuration (~15 people) ----------------
        var sup = emps.Where(e => e.Dept == "SUP").ToList();
        var eng = emps.Where(e => e.Dept == "ENG" && e.Title != "Intern").ToList();
        var qa = emps.Where(e => e.Dept == "QA").ToList();
        var configs = new List<SupportLevelConfig>();
        void Cfg(int id, SupportLevel l, SupportTeam t, bool facing)
        {
            if (configs.Any(c => c.EmployeeId == id)) return;
            var prods = rnd.Next(3) == 0 ? string.Join(",", products.OrderBy(_ => rnd.Next()).Take(2).Select(p => p.Id)) : null;
            configs.Add(new SupportLevelConfig { EmployeeId = id, Level = l, Team = t, CustomerFacing = facing, ProductIds = prods });
        }
        foreach (var e in sup) Cfg(e.Id, SupportLevel.L1, SupportTeam.Support, true);
        foreach (var e in eng.Where(e => e.Title == "Software Engineer").Take(4)) Cfg(e.Id, SupportLevel.L2, SupportTeam.Development, false);
        foreach (var e in eng.Where(e => e.Title == "Senior Software Engineer").Take(3)) Cfg(e.Id, SupportLevel.L3, SupportTeam.Development, rnd.Next(2) == 0);
        foreach (var e in eng.Where(e => e.Title is "Team Lead" or "Engineering Manager").Take(2)) Cfg(e.Id, SupportLevel.L4, SupportTeam.Development, true);
        foreach (var e in qa.Take(2)) Cfg(e.Id, SupportLevel.L2, SupportTeam.QA, false);
        if (configs.Count < 10) foreach (var e in emps.Take(12)) Cfg(e.Id, SupportLevel.L1, SupportTeam.Support, true);
        db.AddRange(configs);
        await db.SaveChangesAsync(ct);

        var byLevel = Enum.GetValues<SupportLevel>().ToDictionary(l => l, l => configs.Where(c => c.Level == l).Select(c => c.EmployeeId).ToList());
        var anyCfg = configs.Select(c => c.EmployeeId).ToList();
        var creators = sup.Count > 0 ? sup.Select(e => e.Id).ToList() : anyCfg;
        var qaIds = qa.Select(e => e.Id).ToList();
        var leadIds = eng.Where(e => e.Title is "Team Lead" or "Engineering Manager").Select(e => e.Id).ToList();
        if (leadIds.Count == 0) leadIds = anyCfg.Take(1).ToList();

        // ---------------- Support items (~150 over 6 weeks) ----------------
        var items = new List<SupportItem>();
        var openStatuses = new[] { SupportStatus.YetToStart, SupportStatus.Pending, SupportStatus.InProcess, SupportStatus.OnTesting, SupportStatus.Hold,
            SupportStatus.NeedClarity, SupportStatus.ClientPending, SupportStatus.SupplierPending, SupportStatus.UnderObservation };
        for (var i = 0; i < 150; i++)
        {
            var daysAgo = (int)Math.Floor(Math.Pow(rnd.NextDouble(), 1.3) * 42);
            var day = today.AddDays(-daysAgo);
            if (day.DayOfWeek == DayOfWeek.Sunday) day = day.AddDays(-1);
            var receivedLocal = new TimeOnly(rnd.Next(9, 19), rnd.Next(0, 60));
            var received = clock.ToUtc(day, receivedLocal);
            if (received > now) received = now.AddMinutes(-rnd.Next(10, 200));
            var pr = rnd.Next(100) switch { < 12 => SupportPriority.Critical, < 42 => SupportPriority.Important, _ => SupportPriority.General };
            var lvl = rnd.Next(100) switch { < 40 => SupportLevel.L1, < 70 => SupportLevel.L2, < 90 => SupportLevel.L3, _ => SupportLevel.L4 };
            var cat = rnd.Next(100) switch
            {
                < 30 => SupportCategory.Issue, < 42 => SupportCategory.Requirement, < 55 => SupportCategory.Support, < 63 => SupportCategory.LiveIssue,
                < 75 => SupportCategory.Development, < 82 => SupportCategory.Testing, < 93 => SupportCategory.Clarification, _ => SupportCategory.Acknowledgement,
            };
            if (pr == SupportPriority.Critical && rnd.Next(2) == 0) cat = SupportCategory.LiveIssue;
            var pool = byLevel[lvl].Count > 0 ? byLevel[lvl] : anyCfg;
            int? assignee = rnd.Next(100) < 93 ? Pick(pool) : null;
            var team = configs.FirstOrDefault(c => c.EmployeeId == assignee)?.Team ?? SupportTeam.Support;
            var targetDays = pr switch { SupportPriority.Critical => 1, SupportPriority.Important => 3, _ => 7 } + (lvl >= SupportLevel.L3 ? 3 : 0);

            // Older items are mostly finished; recent ones mostly open.
            var finishChance = daysAgo switch { > 21 => 92, > 10 => 75, > 4 => 50, > 1 => 25, _ => 8 };
            SupportStatus status;
            if (rnd.Next(100) < finishChance) status = rnd.Next(100) switch { < 55 => SupportStatus.Completed, < 95 => SupportStatus.Closed, _ => SupportStatus.Invalid };
            else status = Pick(openStatuses);
            if (assignee is null && SupportItem.IsOpenStatus(status)) status = SupportStatus.YetToStart;

            var x = new SupportItem
            {
                ReceivedAt = received, Channel = rnd.Next(100) switch { < 35 => SupportChannel.Email, < 60 => SupportChannel.Phone, < 75 => SupportChannel.WhatsApp, < 87 => SupportChannel.Chat, < 95 => SupportChannel.VideoCall, _ => SupportChannel.Direct },
                ContactName = $"{Pick(ContactFirst)} · {Pick(Customers)}", ProjectId = Pick(products).Id, Subject = Pick(Subjects),
                Category = cat, SubCategory = Pick(SubCats), Priority = pr, Level = lvl, Team = team, AssigneeId = assignee, Status = status,
                TargetDate = rnd.Next(100) < 85 ? day.AddDays(targetDays) : null,
                Tags = rnd.Next(3) == 0 ? null : string.Join(",", TagPool.OrderBy(_ => rnd.Next()).Take(rnd.Next(1, 3))),
                CreatedById = Pick(creators), CreatedAt = received, UpdatedAt = received,
            };
            x.Details = $"Reported by {x.ContactName!.Split(" · ")[0]} via {x.Channel}. {x.Subject}. Steps and screenshots shared with the support team; impact: {(pr == SupportPriority.Critical ? "multiple users blocked in production" : pr == SupportPriority.Important ? "a few users affected" : "minor inconvenience")}.";

            var actor = assignee ?? x.CreatedById;
            var t = received;
            x.Events.Add(new SupportEvent { ActorId = x.CreatedById, Kind = "Created", Text = $"Logged via {x.Channel} · {pr} · {lvl}", At = t });
            if (assignee is { } a)
                x.Events.Add(new SupportEvent { ActorId = x.CreatedById, Kind = "Assigned", Text = $"Responsible: {emps.First(e => e.Id == a).Name}", At = t.AddMinutes(rnd.Next(5, 60)) });

            var finished = !SupportItem.IsOpenStatus(status);
            var spanHours = pr switch { SupportPriority.Critical => rnd.Next(2, 20), SupportPriority.Important => rnd.Next(6, 72), _ => rnd.Next(10, 160) };
            var end = received.AddHours(spanHours).AddMinutes(rnd.Next(0, 60));
            if (end > now) end = now.AddMinutes(-rnd.Next(5, 120));
            if (end < received) end = received.AddMinutes(30);

            // Intermediate status steps
            var steps = new List<SupportStatus> { SupportStatus.InProcess };
            if (cat is SupportCategory.Development or SupportCategory.Issue or SupportCategory.LiveIssue) steps.Add(SupportStatus.OnTesting);
            if (rnd.Next(4) == 0) steps.Insert(1, SupportStatus.ClientPending);
            var prev = SupportStatus.YetToStart;
            var stepCount = finished ? steps.Count : Math.Min(steps.Count, rnd.Next(0, steps.Count + 1));
            var gap = Math.Max(1, (end - received).TotalMinutes / (stepCount + 2));
            for (var s = 0; s < stepCount; s++)
            {
                if (!finished && steps[s] == status) break;
                var at = received.AddMinutes(gap * (s + 1));
                x.Events.Add(new SupportEvent { ActorId = actor, Kind = "Status", Text = $"{prev} → {steps[s]}", At = at });
                if (steps[s] == SupportStatus.ClientPending) x.ClientWaitMinutes += (int)gap;
                prev = steps[s];
                t = at;
            }
            if (rnd.Next(3) > 0)
                x.Events.Add(new SupportEvent { ActorId = actor, Kind = "Comment", Text = Pick(Comments), At = received.AddMinutes(gap * 0.7) });
            if (finished)
            {
                x.Events.Add(new SupportEvent { ActorId = actor, Kind = "Status", Text = $"{prev} → {status}", At = end });
                x.CompletedAt = end;
                x.StatusChangedAt = end;
                if (cat is SupportCategory.Issue or SupportCategory.LiveIssue or SupportCategory.Development or SupportCategory.Requirement && status != SupportStatus.Invalid)
                {
                    x.BetaAt = received.AddMinutes((end - received).TotalMinutes * 0.6);
                    x.LiveAt = end;
                }
                if (status != SupportStatus.Invalid && rnd.Next(100) < 55)
                {
                    x.FeedbackRating = rnd.Next(100) switch { < 45 => 5, < 80 => 4, < 93 => 3, < 98 => 2, _ => 1 };
                    x.FeedbackNote = x.FeedbackRating >= 4 ? "Quick resolution, thanks." : x.FeedbackRating == 3 ? "Resolved, but took a while." : "Took too long for a production issue.";
                }
            }
            else
            {
                if (status != prev)
                    x.Events.Add(new SupportEvent { ActorId = actor, Kind = "Status", Text = $"{prev} → {status}", At = t.AddMinutes(20) > now ? now : t.AddMinutes(20) });
                x.StatusChangedAt = t;
            }
            var tatEnd = x.CompletedAt ?? x.LiveAt;
            x.TatMinutes = tatEnd is { } te ? Math.Max(0, (int)(te - x.ReceivedAt).TotalMinutes) : null;
            x.UpdatedAt = x.Events.Max(e => e.At);

            // Work tracks for development-type items.
            if (cat is SupportCategory.Development or SupportCategory.Requirement or SupportCategory.LiveIssue or SupportCategory.Issue)
            {
                var progress = finished ? 3 : status switch { SupportStatus.OnTesting => 2, SupportStatus.InProcess => 1, SupportStatus.UnderObservation => 3, _ => 0 };
                (SupportTrackStatus, bool) Tr(int stage) => progress > stage ? (SupportTrackStatus.Done, true) : progress == stage ? (SupportTrackStatus.InProgress, false) : (SupportTrackStatus.NotStarted, false);
                if (cat is SupportCategory.Requirement or SupportCategory.Development)
                {
                    (x.BaStatus, x.BaDone) = Tr(0);
                    x.BaRemarks = x.BaDone ? "Requirement documented and signed off." : x.BaStatus == SupportTrackStatus.InProgress ? "Gathering details from client." : null;
                }
                else { x.BaStatus = SupportTrackStatus.Done; x.BaDone = true; x.BaRemarks = "Not required for this issue."; }
                (x.DevStatus, x.DevDone) = Tr(1);
                x.DevRemarks = x.DevDone ? "Fix completed and code reviewed." : x.DevStatus == SupportTrackStatus.InProgress ? "Working on the fix." : null;
                (x.QaStatus, x.QaDone) = Tr(2);
                x.QaRemarks = x.QaDone ? "Regression passed on beta." : x.QaStatus == SupportTrackStatus.InProgress ? "Test cases in progress." : null;
                if (status == SupportStatus.Hold) x.DevStatus = SupportTrackStatus.OnHold;
            }

            // Worksheet hours
            var logPeople = new List<int>();
            if (assignee is { } aa) logPeople.Add(aa);
            if (x.QaStatus != SupportTrackStatus.NotStarted && qaIds.Count > 0 && rnd.Next(2) == 0) logPeople.Add(Pick(qaIds));
            foreach (var who in logPeople)
            {
                var entries = rnd.Next(1, finished ? 4 : 3);
                for (var w = 0; w < entries; w++)
                {
                    var d = DateOnly.FromDateTime(clock.ToLocal(received)).AddDays(rnd.Next(0, Math.Max(1, (int)(((x.CompletedAt ?? now) - received).TotalDays) + 1)));
                    if (d > today) d = today;
                    x.Worklogs.Add(new SupportWorklog { EmployeeId = who, Date = d, Hours = rnd.Next(1, 9) * 0.5m, Note = w == 0 ? "Analysis" : rnd.Next(2) == 0 ? "Fix and unit test" : "Verification", CreatedAt = received });
                }
            }

            // Level moves for some
            if (lvl > SupportLevel.L1 && rnd.Next(100) < 15)
                x.Events.Add(new SupportEvent { ActorId = x.CreatedById, Kind = "Level", Text = $"{lvl - 1} → {lvl}", At = received.AddMinutes(gap * 0.5) });

            items.Add(x);
        }
        db.AddRange(items);
        await db.SaveChangesAsync(ct);
        foreach (var x in items) x.Ref = $"SMS-{x.Id:D5}";
        await db.SaveChangesAsync(ct);

        // ---------------- Versions ----------------
        var p1 = products[0];
        var p2 = products.Count > 1 ? products[1] : products[0];
        var owner = leadIds[0];
        var versions = new List<ReleaseVersion>
        {
            new() { ProjectId = p1.Id, VersionNo = "4.2.0", BaseVersion = "4.1.3", OwnerId = owner, PlannedStart = today.AddDays(-40), PlannedEnd = today.AddDays(-12),
                ExpectedRelease = today.AddDays(-12), ActualRelease = today.AddDays(-10), Status = ReleaseVersionStatus.Released, Notes = "Refund automation and GST invoice fixes." },
            new() { ProjectId = p1.Id, VersionNo = "4.3.0", BaseVersion = "4.2.0", OwnerId = owner, PlannedStart = today.AddDays(-9), PlannedEnd = today.AddDays(12),
                ExpectedRelease = today.AddDays(14), Status = ReleaseVersionStatus.InProgress, Notes = "Agent wallet revamp, markup per supplier, performance work." },
            new() { ProjectId = p2.Id, VersionNo = "2.1.0", BaseVersion = "2.0.4", OwnerId = leadIds.Count > 1 ? leadIds[1] : owner, PlannedStart = today.AddDays(5), PlannedEnd = today.AddDays(30),
                ExpectedRelease = today.AddDays(32), Status = ReleaseVersionStatus.Planning, Notes = "Android 14 fixes, WhatsApp notifications." },
        };
        db.AddRange(versions);
        await db.SaveChangesAsync(ct);
        foreach (var x in items.Where(i => i.ProjectId == p1.Id && i.CompletedAt != null && i.CompletedAt < now.AddDays(-12) && i.Category is SupportCategory.Development or SupportCategory.Issue).Take(6))
            x.VersionId = versions[0].Id;
        foreach (var x in items.Where(i => i.ProjectId == p1.Id && i.VersionId == null && (i.Category is SupportCategory.Development or SupportCategory.Requirement)
                                           && (SupportItem.IsOpenStatus(i.Status) || i.CompletedAt > now.AddDays(-9))).Take(7))
            x.VersionId = versions[1].Id;
        foreach (var x in items.Where(i => i.ProjectId == p2.Id && i.VersionId == null && SupportItem.IsOpenStatus(i.Status)).Take(4))
            x.VersionId = versions[2].Id;

        // ---------------- Releases (~20) ----------------
        var envs = new[] { "PROD-WEB-01", "PROD-API-02", "UAT / Beta", "PROD-DB-01", "Play Store (internal track)", "PROD-WEB-02" };
        var checklists = new[] { "Dll,Config", "Dll,DbScript,SpChange", "Files,Assets", "NewDll,Config,Table", "SpNew,Function,DataFix", "Dll,Files,SpChange", "DataFix", "Files,NewFiles,Assets" };
        var releasable = items.Where(i => i.LiveAt != null || i.Status is SupportStatus.OnTesting or SupportStatus.UnderObservation).OrderBy(i => i.ReceivedAt).ToList();
        var stages = new[] { "R", "R", "R", "R", "R", "R", "R", "R", "R", "R", "R", "R", "A", "A", "A", "Q", "Q", "Q", "X", "C" };
        var releases = new List<Release>();
        for (var r = 0; r < stages.Length; r++)
        {
            var stage = stages[r];
            var daysAgo = stage switch { "R" => 40 - r * 3, "A" => rnd.Next(1, 4), "Q" => rnd.Next(0, 2), _ => rnd.Next(5, 20) };
            var reqAt = clock.ToUtc(today.AddDays(-Math.Max(0, daysAgo)), new TimeOnly(rnd.Next(10, 17), rnd.Next(0, 4) * 15));
            if (reqAt > now) reqAt = now.AddHours(-1);
            var prod = Pick(products);
            var candidates = releasable.Where(i => i.ProjectId == prod.Id && Math.Abs((i.ReceivedAt - reqAt).TotalDays) < 10).Take(3).ToList();
            var type = r % 7 == 3 ? ReleaseRequestType.Emergency : r % 9 == 5 ? ReleaseRequestType.Hotfix : r == 17 ? ReleaseRequestType.Rollback : r == 8 ? ReleaseRequestType.ReRelease : ReleaseRequestType.Planned;
            var requester = candidates.FirstOrDefault()?.AssigneeId ?? Pick(anyCfg);
            var rel = new Release
            {
                ProjectId = prod.Id, RequestType = type,
                AppType = rnd.Next(100) switch { < 45 => ReleaseAppType.Web, < 70 => ReleaseAppType.API, < 82 => ReleaseAppType.DB, < 92 => ReleaseAppType.Mobile, _ => ReleaseAppType.Windows },
                Environment = Pick(envs), Checklist = Pick(checklists), BuildRef = $@"\\build-srv\releases\{prod.Code}\{today.AddDays(-daysAgo):yyyyMMdd}_b{rnd.Next(100, 999)}",
                Notes = candidates.Count > 0 ? string.Join("\n", candidates.Select(c => $"- {c.Subject}")) : "- Performance improvements\n- Minor UI fixes",
                Reason = type == ReleaseRequestType.Planned ? null : type == ReleaseRequestType.Rollback ? "Rollback: checkout regression found after last release." : "Production issue affecting bookings; cannot wait for the planned window.",
                PlannedAt = reqAt.AddHours(rnd.Next(4, 30)),
                TestedById = qaIds.Count > 0 ? Pick(qaIds) : null, CodeVerifiedById = Pick(anyCfg), LeadVerifiedById = Pick(leadIds),
                RequestedById = requester, RequestedAt = reqAt,
                VersionId = versions.FirstOrDefault(v => v.ProjectId == prod.Id && v.Status != ReleaseVersionStatus.Planning && v.PlannedStart <= today.AddDays(-daysAgo) && v.PlannedEnd >= today.AddDays(-daysAgo))?.Id,
            };
            var approver = leadIds.FirstOrDefault(l => l != requester, leadIds[0]);
            switch (stage)
            {
                case "R":
                    rel.Approval = ReleaseApproval.Approved; rel.ApprovedById = approver; rel.ApprovedAt = reqAt.AddHours(2); rel.ApprovalComment = "OK to release in the evening window.";
                    rel.Execution = ReleaseExecution.Completed; rel.ReleasedAt = reqAt.AddHours(rnd.Next(5, 28)); rel.ReleasedById = requester;
                    if (rel.ReleasedAt > now) rel.ReleasedAt = now.AddMinutes(-30);
                    rel.QualityChecked = rnd.Next(100) < 85; rel.QualityNote = rel.QualityChecked ? "Smoke test passed post release." : null; break;
                case "A":
                    rel.Approval = ReleaseApproval.Approved; rel.ApprovedById = approver; rel.ApprovedAt = reqAt.AddHours(1); break;
                case "X":
                    rel.Approval = ReleaseApproval.Rejected; rel.ApprovedById = approver; rel.ApprovedAt = reqAt.AddHours(3); rel.ApprovalComment = "QA sign-off missing; resubmit after regression."; break;
                case "C":
                    rel.Approval = ReleaseApproval.Approved; rel.ApprovedById = approver; rel.ApprovedAt = reqAt.AddHours(1);
                    rel.Execution = ReleaseExecution.Cancelled; rel.QualityNote = "Merged into the next planned release."; break;
            }
            foreach (var c in candidates) rel.Items.Add(new ReleaseItemLink { SupportItemId = c.Id });
            releases.Add(rel);
        }
        db.AddRange(releases);
        await db.SaveChangesAsync(ct);
        foreach (var rel in releases) rel.Ref = $"REL-{rel.Id:D4}";

        // ---------------- Client meetings (~12) ----------------
        var weekStart = Clock.WeekStart(today);
        var topics = new[] { "Weekly support review", "Release walkthrough", "Requirement discussion: markup rules", "Escalation call: payment failures",
            "Monthly SLA review", "UAT sign-off", "Roadmap sync", "Refund process clarification", "Go-live readiness", "Invoice format review", "Training: new back office", "Integration call with supplier" };
        var meetingStaff = configs.Where(c => c.CustomerFacing).Select(c => c.EmployeeId).Concat(leadIds).Distinct().ToList();
        var meetings = new List<ClientMeeting>();
        var meetingDays = new[] { -33, -26, -19, -14, -12, -7, -5, -3, 0, 0, 1, 3 };
        for (var m = 0; m < meetingDays.Length; m++)
        {
            var d = today.AddDays(meetingDays[m]);
            if (d.DayOfWeek is DayOfWeek.Saturday) d = d.AddDays(-1);
            if (d.DayOfWeek is DayOfWeek.Sunday) d = d.AddDays(1);
            if (m >= 8)
            {
                var dayIdx = Math.Min(4, Math.Max(0, today.DayNumber - weekStart.DayNumber));
                var next = today.AddDays(1);
                while (next.DayOfWeek is DayOfWeek.Saturday or DayOfWeek.Sunday) next = next.AddDays(1);
                d = m switch { 8 or 9 => today, 10 => next, _ => weekStart.AddDays(Math.Max(0, dayIdx - 1)) };
            }
            var start = new TimeOnly(rnd.Next(10, 17), rnd.Next(0, 2) * 30);
            var past = d < today;
            var mt = new ClientMeeting
            {
                ProjectId = Pick(products).Id, Date = d, StartTime = start, EndTime = start.AddMinutes(rnd.Next(1, 4) * 30), Topic = topics[m],
                ClientParticipants = $"{Pick(ContactFirst)}, {Pick(ContactFirst)} ({Pick(Customers)})",
                SupplierParticipants = rnd.Next(3) == 0 ? "GDS partner account manager" : null,
                JoinLink = rnd.Next(4) == 0 ? null : $"https://meet.example.com/{Guid.NewGuid().ToString()[..8]}",
                Status = past ? (m == 3 ? ClientMeetingStatus.Cancelled : m == 5 ? ClientMeetingStatus.Postponed : ClientMeetingStatus.Completed) : ClientMeetingStatus.Scheduled,
                Minutes = past && m != 3 ? "Reviewed open SMS IDs; client agreed on priorities. Action items: share release notes, fix invoice GST rounding, schedule UAT." : null,
                CreatedById = Pick(meetingStaff.Count > 0 ? meetingStaff : anyCfg),
            };
            foreach (var e in (meetingStaff.Count > 0 ? meetingStaff : anyCfg).OrderBy(_ => rnd.Next()).Take(rnd.Next(2, 4)))
                mt.Attendees.Add(new ClientMeetingAttendee { EmployeeId = e });
            meetings.Add(mt);
        }
        db.AddRange(meetings);

        // ---------------- Demos (~10) ----------------
        var sales = emps.Where(e => e.Dept == "SAL").Select(e => e.Id).ToList();
        if (sales.Count == 0) sales = anyCfg;
        var demoStages = new[] { DemoStage.Won, DemoStage.Won, DemoStage.Lost, DemoStage.FollowUp, DemoStage.FollowUp, DemoStage.Done, DemoStage.Done, DemoStage.Scheduled, DemoStage.Scheduled, DemoStage.FollowUp };
        var demoCustomers = new[] { "Northwind Voyages", "Lotus Trails", "Crescent Logistics", "Bayview Resorts", "Starling Tours", "Maple Retail Chain", "Horizon Cabs", "Silverline Holidays", "Urban Nest Hotels", "Kestrel Freight" };
        for (var i = 0; i < demoStages.Length; i++)
        {
            var st = demoStages[i];
            var date = st == DemoStage.Scheduled ? today.AddDays(rnd.Next(1, 10)) : today.AddDays(-rnd.Next(3, 45));
            db.Add(new ProductDemo
            {
                Customer = demoCustomers[i], ContactPerson = $"{Pick(ContactFirst)} {Pick(new[] { "Rao", "Nair", "Das", "Pillai", "Shah" })}",
                ContactPhone = $"98{rnd.Next(10000000, 99999999)}", ContactEmail = $"contact@{demoCustomers[i].ToLowerInvariant().Replace(" ", "")}.example",
                ProjectId = Pick(products).Id, DemoDate = date, ConductedById = Pick(sales),
                AttendedBy = string.Join(", ", anyCfg.OrderBy(_ => rnd.Next()).Take(2).Select(id => emps.First(e => e.Id == id).Name)),
                Requirements = Pick(new[] { "B2B agent portal with wallet and markup", "Hotel + flight packages with dynamic pricing", "Back office accounting with GST", "Mobile booking app with WhatsApp alerts", "Fleet and trip management" }),
                ExpectedSegments = Pick(new[] { "B2B, B2C", "B2B", "Corporate travel", "Back office", "B2C mobile" }),
                ExpectedRevenue = rnd.Next(4, 60) * 50000m, ExpectedGoLive = st is DemoStage.Lost ? null : today.AddDays(rnd.Next(20, 120)),
                Stage = st, Reference = rnd.Next(2) == 0 ? "Referral from existing client" : "Website enquiry",
                Notes = st == DemoStage.Lost ? "Chose a cheaper local vendor." : st == DemoStage.Won ? "PO received; onboarding kickoff planned." : "Shared proposal; awaiting feedback.",
                CreatedById = Pick(sales), CreatedAt = now.AddDays(-rnd.Next(1, 50)),
            });
        }

        // ---------------- Health checks: 8 items × 3 products, 30 days of runs ----------------
        var hcProducts = products.Take(3).ToList();
        var templates = new (HealthCheckCategory Cat, string Feature, string Scenario)[]
        {
            (HealthCheckCategory.B2C, "Home page & search", "Load home page, search a popular sector, results appear within 5s"),
            (HealthCheckCategory.B2C, "Checkout & payment", "Complete a test booking up to the payment page in sandbox"),
            (HealthCheckCategory.B2B, "Agent login", "Login with a test agent, OTP received, dashboard loads"),
            (HealthCheckCategory.B2B, "Agent wallet", "Wallet balance and last 5 transactions are correct"),
            (HealthCheckCategory.BackOffice, "Booking queue", "Pending bookings queue loads and filters work"),
            (HealthCheckCategory.BackOffice, "Daily reports", "Yesterday's sales report generates without errors"),
            (HealthCheckCategory.Mobile, "Mobile app launch", "App opens, login works, search loads on Android and iOS"),
            (HealthCheckCategory.API, "Supplier API status", "Availability and pricing APIs respond with 200 within SLA"),
        };
        var hcItems = new List<HealthCheckItem>();
        foreach (var p in hcProducts)
            for (var i = 0; i < templates.Length; i++)
                hcItems.Add(new HealthCheckItem { ProjectId = p.Id, Category = templates[i].Cat, Feature = templates[i].Feature, Scenario = templates[i].Scenario, SortOrder = i + 1 });
        db.AddRange(hcItems);
        await db.SaveChangesAsync(ct);
        var checkers = sup.Count > 0 ? sup.Select(e => e.Id).ToList() : anyCfg;
        for (var d = today.AddDays(-29); d < today; d = d.AddDays(1))
        {
            if (d.DayOfWeek == DayOfWeek.Sunday) continue;
            foreach (var it in hcItems)
            {
                var roll = rnd.Next(100);
                var st = roll < 91 ? HealthCheckStatus.OK : roll < 96 ? HealthCheckStatus.Issue : HealthCheckStatus.Skipped;
                if (roll >= 99) continue; // occasionally missed
                db.Add(new HealthCheckRun
                {
                    ItemId = it.Id, Date = d, Status = st, CheckedById = Pick(checkers), CheckedAt = clock.ToUtc(d, new TimeOnly(9, 45 + rnd.Next(0, 14))),
                    Remarks = st == HealthCheckStatus.Issue ? Pick(new[] { "Search took 14s, raised with infra.", "Payment page returned 502 once.", "OTP delayed by ~3 minutes.", "Report generation timed out.", "Supplier API latency high." })
                        : st == HealthCheckStatus.Skipped ? "Test account locked; skipped." : null,
                });
            }
        }
        await db.SaveChangesAsync(ct);
    }
}
