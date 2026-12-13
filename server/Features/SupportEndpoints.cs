using System.Linq.Expressions;
using System.Text;
using Hrms.Api.Common;
using Hrms.Api.Data;
using Microsoft.EntityFrameworkCore;

namespace Hrms.Api.Features;

/// <summary>
/// Customer support desk ("SMS IDs"), worksheet hours, monitoring/TAT reports, support level config, releases and
/// version planning, client meetings, product demos and daily product health checks. Products are Projects.
/// </summary>
public static class SupportEndpoints
{
    // ------------------------------------------------------------------ DTOs
    public record UpsertItem(DateTime? ReceivedAt, SupportChannel Channel, string? ContactName, int ProjectId, string Subject, string? Details,
        SupportCategory Category, string? SubCategory, SupportPriority Priority, SupportLevel Level, SupportTeam Team, int? AssigneeId,
        SupportStatus? Status, DateOnly? TargetDate, DateTime? BetaAt, DateTime? LiveAt, string? Tags, int? VersionId);
    public record ChangeStatus(SupportStatus Status, string? Note);
    public record UpdateTrack(SupportTrackStatus Status, string? Remarks, bool Done);
    public record AddComment(string Text);
    public record AddWorklog(DateOnly Date, decimal Hours, string? Note, int? EmployeeId);
    public record GiveFeedback(int Rating, string? Note);
    public record UpsertLevel(int EmployeeId, SupportLevel Level, SupportTeam Team, int[]? ProductIds, bool CustomerFacing, bool IsActive = true);

    public record UpsertRelease(int ProjectId, int? VersionId, ReleaseRequestType RequestType, ReleaseAppType AppType, string Environment,
        string[]? Checklist, string? BuildRef, string? Notes, string? Reason, DateTime? PlannedAt, int? TestedById, int? CodeVerifiedById,
        int? LeadVerifiedById, int[]? ItemIds);
    public record ReviewRelease(bool Approve, string? Comment);
    public record ExecuteRelease(ReleaseExecution Status, DateTime? ReleasedAt, bool QualityChecked, string? QualityNote);
    public record UpsertVersion(int ProjectId, string VersionNo, string? BaseVersion, int? OwnerId, DateOnly PlannedStart, DateOnly PlannedEnd,
        DateOnly? ExpectedRelease, DateOnly? ActualRelease, ReleaseVersionStatus Status, string? Notes);
    public record AttachItems(int[] ItemIds);

    public record UpsertMeeting(int? ProjectId, DateOnly Date, TimeOnly StartTime, TimeOnly EndTime, string Topic, string? ClientParticipants,
        string? SupplierParticipants, string? JoinLink, ClientMeetingStatus Status, string? Minutes, int[]? TeamIds);

    public record UpsertDemo(string Customer, string? ContactPerson, string? ContactPhone, string? ContactEmail, int? ProjectId, DateOnly DemoDate,
        int? ConductedById, string? AttendedBy, string? Requirements, string? ExpectedSegments, decimal? ExpectedRevenue, DateOnly? ExpectedGoLive,
        DemoStage Stage, string? Reference, string? Notes);
    public record SetStage(DemoStage Stage);

    public record UpsertHealthItem(int ProjectId, HealthCheckCategory Category, string Feature, string? Scenario, int SortOrder, bool IsActive = true);
    public record RecordRun(int ItemId, DateOnly Date, HealthCheckStatus Status, string? Remarks);
    public record MarkAll(int ProjectId, DateOnly Date, HealthCheckStatus Status);

    public static readonly string[] ChecklistKeys =
        ["Dll", "NewDll", "Files", "NewFiles", "Config", "DbScript", "SpChange", "SpNew", "Table", "Function", "DataFix", "Assets"];

    private static readonly Expression<Func<SupportItem, bool>> IsOpen = x =>
        x.Status != SupportStatus.Invalid && x.Status != SupportStatus.Completed && x.Status != SupportStatus.Closed;

    private static string? Clean(string? s, int max = 400) => string.IsNullOrWhiteSpace(s) ? null : (s.Trim().Length > max ? s.Trim()[..max] : s.Trim());

    /// <summary>Client sends local (IST) date-times without offset; store UTC.</summary>
    private static DateTime? ToUtc(DateTime? v, Clock clock) => v switch
    {
        null => null,
        { Kind: DateTimeKind.Utc } u => u,
        { Kind: DateTimeKind.Local } l => l.ToUniversalTime(),
        var x => clock.ToUtc(DateOnly.FromDateTime(x.Value), TimeOnly.FromDateTime(x.Value)),
    };

    private static void RecomputeTat(SupportItem x)
    {
        var end = x.CompletedAt ?? x.LiveAt;
        x.TatMinutes = end is { } e ? Math.Max(0, (int)(e - x.ReceivedAt).TotalMinutes) : null;
    }

    private static void ApplyStatus(SupportItem x, SupportStatus status, DateTime now)
    {
        if (x.Status is SupportStatus.ClientPending or SupportStatus.SupplierPending)
            x.ClientWaitMinutes += Math.Max(0, (int)(now - x.StatusChangedAt).TotalMinutes);
        x.Status = status;
        x.StatusChangedAt = now;
        if (status is SupportStatus.Completed or SupportStatus.Closed) x.CompletedAt ??= now;
        else if (SupportItem.IsOpenStatus(status)) x.CompletedAt = null;
        RecomputeTat(x);
    }

    private static string Csv(IEnumerable<string?[]> rows)
    {
        var sb = new StringBuilder();
        foreach (var r in rows)
            sb.AppendLine(string.Join(",", r.Select(v => v is null ? "" : "\"" + v.Replace("\"", "\"\"") + "\"")));
        return sb.ToString();
    }

    public static void MapSupport(this IEndpointRouteBuilder app)
    {
        MapItems(app);
        MapReports(app);
        MapReleases(app);
        MapMeetings(app);
        MapDemos(app);
        MapHealth(app);
    }

    // ================================================================== SUPPORT ITEMS
    private static void MapItems(IEndpointRouteBuilder app)
    {
        var g = app.MapGroup("/api/support").WithTags("Support").RequireAuthorization();

        g.MapGet("/meta", async (HrmsDbContext db, CurrentUser me, CancellationToken ct) =>
        {
            var subs = await db.Set<SupportItem>().AsNoTracking().Where(x => x.SubCategory != null)
                .GroupBy(x => x.SubCategory!).OrderByDescending(x => x.Count()).Select(x => x.Key).Take(40).ToListAsync(ct);
            var tagRows = await db.Set<SupportItem>().AsNoTracking().Where(x => x.Tags != null).OrderByDescending(x => x.Id).Take(500).Select(x => x.Tags!).ToListAsync(ct);
            var tags = tagRows.SelectMany(t => t.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries))
                .GroupBy(t => t, StringComparer.OrdinalIgnoreCase).OrderByDescending(x => x.Count()).Select(x => x.Key).Take(30).ToList();
            var versions = await db.Set<ReleaseVersion>().AsNoTracking().Where(v => v.Status != ReleaseVersionStatus.Released)
                .OrderBy(v => v.PlannedEnd).Select(v => new { v.Id, v.VersionNo, v.ProjectId }).ToListAsync(ct);
            var myLevel = await db.Set<SupportLevelConfig>().AsNoTracking().Where(l => l.EmployeeId == me.EmployeeId && l.IsActive)
                .Select(l => new { Level = l.Level.ToString(), Team = l.Team.ToString() }).FirstOrDefaultAsync(ct);
            return Results.Ok(new { subCategories = subs, tags, versions, canManage = me.IsManagerOrAbove, myLevel });
        });

        g.MapGet("/items", async (string? search, int? projectId, string? status, SupportPriority? priority, SupportLevel? level, int? assigneeId,
            SupportTeam? team, SupportCategory? category, DateOnly? from, DateOnly? to, bool? mine, string? view, string? sort, int? page, int? pageSize,
            HrmsDbContext db, CurrentUser me, Clock clock, CancellationToken ct) =>
        {
            var today = clock.Today;
            var q = db.Set<SupportItem>().AsNoTracking().AsQueryable();
            if (!string.IsNullOrWhiteSpace(search))
            {
                var s = search.Trim();
                var digits = new string(s.Where(char.IsDigit).ToArray());
                var asId = s.StartsWith("SMS", StringComparison.OrdinalIgnoreCase) && int.TryParse(digits, out var n) ? n : (int?)null;
                q = asId is { } id ? q.Where(x => x.Id == id)
                    : q.Where(x => x.Subject.Contains(s) || x.Ref.Contains(s) || (x.ContactName != null && x.ContactName.Contains(s))
                                   || (x.Tags != null && x.Tags.Contains(s)) || (x.SubCategory != null && x.SubCategory.Contains(s)));
            }
            if (projectId is { } pid) q = q.Where(x => x.ProjectId == pid);
            if (!string.IsNullOrWhiteSpace(status))
            {
                var sts = status.Split(',', StringSplitOptions.RemoveEmptyEntries).Select(v => Enum.TryParse<SupportStatus>(v, true, out var e) ? e : (SupportStatus?)null)
                    .Where(e => e != null).Select(e => e!.Value).ToList();
                if (sts.Count > 0) q = q.Where(x => sts.Contains(x.Status));
            }
            if (priority is { } pr) q = q.Where(x => x.Priority == pr);
            if (level is { } lv) q = q.Where(x => x.Level == lv);
            if (team is { } tm) q = q.Where(x => x.Team == tm);
            if (category is { } cat) q = q.Where(x => x.Category == cat);
            if (assigneeId is { } aid) q = aid == 0 ? q.Where(x => x.AssigneeId == null) : q.Where(x => x.AssigneeId == aid);
            if (from is { } f) { var fu = clock.ToUtc(f, TimeOnly.MinValue); q = q.Where(x => x.ReceivedAt >= fu); }
            if (to is { } t) { var tu = clock.ToUtc(t.AddDays(1), TimeOnly.MinValue); q = q.Where(x => x.ReceivedAt < tu); }
            if (mine == true) q = q.Where(x => x.AssigneeId == me.EmployeeId || x.CreatedById == me.EmployeeId);
            switch (view)
            {
                case "open": q = q.Where(IsOpen); break;
                case "myopen": q = q.Where(IsOpen).Where(x => x.AssigneeId == me.EmployeeId); break;
                case "critical": q = q.Where(IsOpen).Where(x => x.Priority == SupportPriority.Critical); break;
                case "overdue": q = q.Where(IsOpen).Where(x => x.TargetDate != null && x.TargetDate < today); break;
                case "client": q = q.Where(x => x.Status == SupportStatus.ClientPending || x.Status == SupportStatus.NeedClarity || x.Status == SupportStatus.SupplierPending); break;
                case "unassigned": q = q.Where(IsOpen).Where(x => x.AssigneeId == null); break;
            }
            q = sort switch
            {
                "target" => q.OrderBy(x => x.TargetDate == null).ThenBy(x => x.TargetDate).ThenByDescending(x => x.ReceivedAt),
                "priority" => q.OrderBy(x => x.Priority == SupportPriority.Critical ? 0 : x.Priority == SupportPriority.Important ? 1 : 2).ThenByDescending(x => x.ReceivedAt),
                "updated" => q.OrderByDescending(x => x.UpdatedAt),
                "oldest" => q.OrderBy(x => x.ReceivedAt),
                _ => q.OrderByDescending(x => x.ReceivedAt),
            };
            var ps = Math.Clamp(pageSize ?? 25, 5, 200);
            var pg = Math.Max(1, page ?? 1);
            var total = await q.CountAsync(ct);
            var items = await q.Skip((pg - 1) * ps).Take(ps).Select(x => new
            {
                x.Id, x.Ref, x.ReceivedAt, Channel = x.Channel.ToString(), x.ContactName, x.ProjectId, Product = x.Project!.Name, ProductCode = x.Project.Code,
                ProductColor = x.Project.Color, x.Subject, Category = x.Category.ToString(), x.SubCategory, Priority = x.Priority.ToString(),
                Level = x.Level.ToString(), Team = x.Team.ToString(), x.AssigneeId,
                Assignee = x.Assignee != null ? x.Assignee.FirstName + " " + x.Assignee.LastName : null,
                Status = x.Status.ToString(), x.TargetDate, x.CompletedAt, x.LiveAt, x.TatMinutes, x.Tags, x.FeedbackRating,
                x.BaDone, x.DevDone, x.QaDone, x.UpdatedAt,
                Overdue = x.TargetDate != null && x.TargetDate < today && x.Status != SupportStatus.Invalid && x.Status != SupportStatus.Completed && x.Status != SupportStatus.Closed,
                Hours = x.Worklogs.Sum(w => (decimal?)w.Hours) ?? 0,
            }).ToListAsync(ct);
            return Results.Ok(new Paged<object>(items.Cast<object>().ToList(), total, pg, ps));
        });

        g.MapGet("/items/lookup", async (string? search, int? projectId, HrmsDbContext db, CancellationToken ct) =>
        {
            var q = db.Set<SupportItem>().AsNoTracking().AsQueryable();
            if (projectId is { } pid) q = q.Where(x => x.ProjectId == pid);
            if (!string.IsNullOrWhiteSpace(search)) q = q.Where(x => x.Ref.Contains(search) || x.Subject.Contains(search));
            return Results.Ok(await q.OrderByDescending(x => x.Id).Take(40)
                .Select(x => new { x.Id, x.Ref, x.Subject, x.ProjectId, Status = x.Status.ToString(), Priority = x.Priority.ToString() }).ToListAsync(ct));
        });

        g.MapGet("/items/{id:int}", async (int id, HrmsDbContext db, CurrentUser me, Clock clock, CancellationToken ct) =>
        {
            var today = clock.Today;
            var x = await db.Set<SupportItem>().AsNoTracking().Where(i => i.Id == id).Select(i => new
            {
                i.Id, i.Ref, i.ReceivedAt, Channel = i.Channel.ToString(), i.ContactName, i.ProjectId, Product = i.Project!.Name, ProductCode = i.Project.Code,
                ProductColor = i.Project.Color, i.Subject, i.Details, Category = i.Category.ToString(), i.SubCategory, Priority = i.Priority.ToString(),
                Level = i.Level.ToString(), Team = i.Team.ToString(), i.AssigneeId,
                Assignee = i.Assignee != null ? i.Assignee.FirstName + " " + i.Assignee.LastName : null,
                Status = i.Status.ToString(), i.StatusChangedAt, i.TargetDate, i.BetaAt, i.LiveAt, i.CompletedAt, i.TatMinutes, i.ClientWaitMinutes,
                i.Tags, i.FeedbackRating, i.FeedbackNote, i.VersionId, VersionNo = i.Version != null ? i.Version.VersionNo : null,
                BaStatus = i.BaStatus.ToString(), i.BaRemarks, i.BaDone, DevStatus = i.DevStatus.ToString(), i.DevRemarks, i.DevDone,
                QaStatus = i.QaStatus.ToString(), i.QaRemarks, i.QaDone,
                i.CreatedById, CreatedBy = i.CreatedBy!.FirstName + " " + i.CreatedBy.LastName, i.CreatedAt, i.UpdatedAt,
                Overdue = i.TargetDate != null && i.TargetDate < today && i.Status != SupportStatus.Invalid && i.Status != SupportStatus.Completed && i.Status != SupportStatus.Closed,
            }).FirstOrDefaultAsync(ct);
            if (x is null) return ApiErrors.NotFound("Support item");
            var events = await db.Set<SupportEvent>().AsNoTracking().Where(e => e.SupportItemId == id).OrderByDescending(e => e.At)
                .Select(e => new { e.Id, e.Kind, e.Text, e.At, e.ActorId, Actor = e.Actor != null ? e.Actor.FirstName + " " + e.Actor.LastName : null }).ToListAsync(ct);
            var worklogs = await db.Set<SupportWorklog>().AsNoTracking().Where(w => w.SupportItemId == id).OrderByDescending(w => w.Date).ThenByDescending(w => w.Id)
                .Select(w => new { w.Id, w.EmployeeId, Employee = w.Employee!.FirstName + " " + w.Employee.LastName, w.Date, w.Hours, w.Note }).ToListAsync(ct);
            var releases = await db.Set<ReleaseItemLink>().AsNoTracking().Where(l => l.SupportItemId == id)
                .Select(l => new { l.Release!.Id, l.Release.Ref, l.Release.Environment, Approval = l.Release.Approval.ToString(), Execution = l.Release.Execution.ToString(), l.Release.ReleasedAt })
                .ToListAsync(ct);
            var canEdit = x.AssigneeId == me.EmployeeId || x.CreatedById == me.EmployeeId || me.IsManagerOrAbove;
            return Results.Ok(new { item = x, events, worklogs, releases, canEdit, totalHours = worklogs.Sum(w => w.Hours) });
        });

        g.MapPost("/items", async (UpsertItem r, HrmsDbContext db, CurrentUser me, Clock clock, Audit audit, CancellationToken ct) =>
        {
            if (await ValidateItem(r, db, ct) is { } err) return err;
            var now = DateTime.UtcNow;
            var received = ToUtc(r.ReceivedAt, clock) ?? now;
            if (received > now.AddMinutes(5)) return ApiErrors.Validation("receivedAt", "Received time cannot be in the future.");
            var x = new SupportItem
            {
                ReceivedAt = received, Channel = r.Channel, ContactName = Clean(r.ContactName, 150), ProjectId = r.ProjectId, Subject = r.Subject.Trim(),
                Details = Clean(r.Details, 4000), Category = r.Category, SubCategory = Clean(r.SubCategory, 100), Priority = r.Priority, Level = r.Level,
                Team = r.Team, AssigneeId = r.AssigneeId, Status = r.Status ?? SupportStatus.YetToStart, StatusChangedAt = now, TargetDate = r.TargetDate,
                BetaAt = ToUtc(r.BetaAt, clock), LiveAt = ToUtc(r.LiveAt, clock), Tags = NormTags(r.Tags), VersionId = r.VersionId,
                CreatedById = me.EmployeeId, CreatedAt = now, UpdatedAt = now,
            };
            if (x.Status is SupportStatus.Completed or SupportStatus.Closed) x.CompletedAt = now;
            RecomputeTat(x);
            x.Events.Add(new SupportEvent { ActorId = me.EmployeeId, Kind = "Created", Text = $"Logged via {x.Channel} · {x.Priority} · {x.Level}", At = now });
            db.Add(x);
            await db.SaveChangesAsync(ct);
            x.Ref = $"SMS-{x.Id:D5}";
            if (x.AssigneeId is { } a && a != me.EmployeeId)
                audit.Notify(a, $"{x.Ref} assigned to you", $"{x.Priority} · {x.Subject}", $"/support?item={x.Id}");
            audit.Log("Create", "SupportItem", x.Id, x.Subject);
            await db.SaveChangesAsync(ct);
            return Results.Created($"/api/support/items/{x.Id}", new { x.Id, x.Ref });
        });

        g.MapPut("/items/{id:int}", async (int id, UpsertItem r, HrmsDbContext db, CurrentUser me, Clock clock, Audit audit, CancellationToken ct) =>
        {
            var x = await db.Set<SupportItem>().FirstOrDefaultAsync(i => i.Id == id, ct);
            if (x is null) return ApiErrors.NotFound("Support item");
            if (!CanEdit(x, me)) return ApiErrors.Forbidden("Only the responsible person, the creator or a manager can edit this item.");
            if (await ValidateItem(r, db, ct) is { } err) return err;
            var now = DateTime.UtcNow;
            var changes = new List<string>();
            if (r.ReceivedAt is not null) x.ReceivedAt = ToUtc(r.ReceivedAt, clock)!.Value;
            if (x.Level != r.Level) db.Add(new SupportEvent { SupportItemId = id, ActorId = me.EmployeeId, Kind = "Level", Text = $"{x.Level} → {r.Level}", At = now });
            if (x.AssigneeId != r.AssigneeId)
            {
                var name = r.AssigneeId is { } aid ? await db.Employees.Where(e => e.Id == aid).Select(e => e.FirstName + " " + e.LastName).FirstOrDefaultAsync(ct) : "Unassigned";
                db.Add(new SupportEvent { SupportItemId = id, ActorId = me.EmployeeId, Kind = "Assigned", Text = $"Responsible: {name}", At = now });
                if (r.AssigneeId is { } a2 && a2 != me.EmployeeId)
                    audit.Notify(a2, $"{x.Ref} assigned to you", $"{r.Priority} · {r.Subject}", $"/support?item={x.Id}");
            }
            if (x.Priority != r.Priority) changes.Add($"priority {x.Priority} → {r.Priority}");
            if (x.TargetDate != r.TargetDate) changes.Add($"target {(r.TargetDate is { } td ? td.ToString("dd MMM") : "cleared")}");
            if (x.Subject != r.Subject.Trim()) changes.Add("subject");
            if (x.ProjectId != r.ProjectId) changes.Add("product");
            x.Channel = r.Channel; x.ContactName = Clean(r.ContactName, 150); x.ProjectId = r.ProjectId; x.Subject = r.Subject.Trim();
            x.Details = Clean(r.Details, 4000); x.Category = r.Category; x.SubCategory = Clean(r.SubCategory, 100); x.Priority = r.Priority;
            x.Level = r.Level; x.Team = r.Team; x.AssigneeId = r.AssigneeId; x.TargetDate = r.TargetDate;
            x.BetaAt = ToUtc(r.BetaAt, clock); x.LiveAt = ToUtc(r.LiveAt, clock); x.Tags = NormTags(r.Tags); x.VersionId = r.VersionId;
            if (r.Status is { } st && st != x.Status)
            {
                db.Add(new SupportEvent { SupportItemId = id, ActorId = me.EmployeeId, Kind = "Status", Text = $"{x.Status} → {st}", At = now });
                ApplyStatus(x, st, now);
            }
            RecomputeTat(x);
            x.UpdatedAt = now;
            if (changes.Count > 0) db.Add(new SupportEvent { SupportItemId = id, ActorId = me.EmployeeId, Kind = "Edit", Text = "Updated " + string.Join(", ", changes), At = now });
            audit.Log("Update", "SupportItem", id);
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        });

        g.MapPost("/items/{id:int}/status", async (int id, ChangeStatus r, HrmsDbContext db, CurrentUser me, Audit audit, CancellationToken ct) =>
        {
            var x = await db.Set<SupportItem>().FirstOrDefaultAsync(i => i.Id == id, ct);
            if (x is null) return ApiErrors.NotFound("Support item");
            if (!CanEdit(x, me)) return ApiErrors.Forbidden("Only the responsible person, the creator or a manager can change the status.");
            if (x.Status == r.Status) return Results.NoContent();
            if (r.Status == SupportStatus.Invalid && string.IsNullOrWhiteSpace(r.Note)) return ApiErrors.Validation("note", "Say why the item is invalid.");
            var now = DateTime.UtcNow;
            var text = $"{x.Status} → {r.Status}" + (string.IsNullOrWhiteSpace(r.Note) ? "" : $": {r.Note.Trim()}");
            db.Add(new SupportEvent { SupportItemId = id, ActorId = me.EmployeeId, Kind = "Status", Text = text.Length > 3900 ? text[..3900] : text, At = now });
            ApplyStatus(x, r.Status, now);
            x.UpdatedAt = now;
            if (x.CreatedById != me.EmployeeId && r.Status is SupportStatus.Completed or SupportStatus.Closed)
                audit.Notify(x.CreatedById, $"{x.Ref} {r.Status.ToString().ToLowerInvariant()}", x.Subject, $"/support?item={x.Id}");
            audit.Log("Status", "SupportItem", id, r.Status.ToString());
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        });

        g.MapPut("/items/{id:int}/tracks/{track}", async (int id, string track, UpdateTrack r, HrmsDbContext db, CurrentUser me, CancellationToken ct) =>
        {
            var x = await db.Set<SupportItem>().FirstOrDefaultAsync(i => i.Id == id, ct);
            if (x is null) return ApiErrors.NotFound("Support item");
            if (!CanEdit(x, me)) return ApiErrors.Forbidden("Only the responsible person, the creator or a manager can update tracks.");
            var remarks = Clean(r.Remarks, 1000);
            var done = r.Done || r.Status == SupportTrackStatus.Done;
            var status = done ? SupportTrackStatus.Done : r.Status;
            string label;
            switch (track.ToLowerInvariant())
            {
                case "ba": x.BaStatus = status; x.BaRemarks = remarks; x.BaDone = done; label = "BA"; break;
                case "dev": x.DevStatus = status; x.DevRemarks = remarks; x.DevDone = done; label = "Developer"; break;
                case "qa": x.QaStatus = status; x.QaRemarks = remarks; x.QaDone = done; label = "QA"; break;
                default: return ApiErrors.Validation("track", "Track must be ba, dev or qa.");
            }
            x.UpdatedAt = DateTime.UtcNow;
            db.Add(new SupportEvent { SupportItemId = id, ActorId = me.EmployeeId, Kind = "Track", Text = $"{label} track: {status}" + (remarks is null ? "" : $" — {remarks}") });
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        });

        g.MapPost("/items/{id:int}/comments", async (int id, AddComment r, HrmsDbContext db, CurrentUser me, Audit audit, CancellationToken ct) =>
        {
            if (string.IsNullOrWhiteSpace(r.Text)) return ApiErrors.Validation("text", "Write a comment.");
            var x = await db.Set<SupportItem>().FirstOrDefaultAsync(i => i.Id == id, ct);
            if (x is null) return ApiErrors.NotFound("Support item");
            db.Add(new SupportEvent { SupportItemId = id, ActorId = me.EmployeeId, Kind = "Comment", Text = Clean(r.Text, 3900)! });
            x.UpdatedAt = DateTime.UtcNow;
            foreach (var who in new[] { x.AssigneeId, x.CreatedById }.Where(w => w is not null && w != me.EmployeeId).Distinct())
                audit.Notify(who!.Value, $"New comment on {x.Ref}", r.Text.Length > 120 ? r.Text[..120] + "…" : r.Text, $"/support?item={x.Id}");
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        });

        g.MapPost("/items/{id:int}/worklog", async (int id, AddWorklog r, HrmsDbContext db, CurrentUser me, Clock clock, CancellationToken ct) =>
        {
            if (r.Hours <= 0 || r.Hours > 16) return ApiErrors.Validation("hours", "Hours must be between 0.25 and 16.");
            if (r.Date > clock.Today) return ApiErrors.Validation("date", "Hours can't be logged for a future date.");
            if (r.Date < clock.Today.AddDays(-60)) return ApiErrors.Validation("date", "Too far in the past.");
            if (!await db.Set<SupportItem>().AnyAsync(i => i.Id == id, ct)) return ApiErrors.NotFound("Support item");
            var empId = r.EmployeeId is { } e && e != me.EmployeeId && me.IsManagerOrAbove ? e : me.EmployeeId;
            db.Add(new SupportWorklog { SupportItemId = id, EmployeeId = empId, Date = r.Date, Hours = Math.Round(r.Hours, 2), Note = Clean(r.Note, 1000) });
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        });

        g.MapDelete("/worklog/{id:long}", async (long id, HrmsDbContext db, CurrentUser me, CancellationToken ct) =>
        {
            var w = await db.Set<SupportWorklog>().FirstOrDefaultAsync(x => x.Id == id, ct);
            if (w is null) return ApiErrors.NotFound("Worklog entry");
            if (w.EmployeeId != me.EmployeeId && !me.IsManagerOrAbove) return ApiErrors.Forbidden();
            db.Remove(w);
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        });

        g.MapPost("/items/{id:int}/feedback", async (int id, GiveFeedback r, HrmsDbContext db, CurrentUser me, CancellationToken ct) =>
        {
            if (r.Rating is < 1 or > 5) return ApiErrors.Validation("rating", "Rating must be 1 to 5.");
            var x = await db.Set<SupportItem>().FirstOrDefaultAsync(i => i.Id == id, ct);
            if (x is null) return ApiErrors.NotFound("Support item");
            if (!CanEdit(x, me)) return ApiErrors.Forbidden();
            x.FeedbackRating = r.Rating; x.FeedbackNote = Clean(r.Note, 1000); x.UpdatedAt = DateTime.UtcNow;
            db.Add(new SupportEvent { SupportItemId = id, ActorId = me.EmployeeId, Kind = "Feedback", Text = $"Customer feedback {r.Rating}/5" + (x.FeedbackNote is null ? "" : $": {x.FeedbackNote}") });
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        });

        // ---- Support level configuration ----
        g.MapGet("/levels", async (HrmsDbContext db, CancellationToken ct) =>
        {
            var rows = await db.Set<SupportLevelConfig>().AsNoTracking().OrderBy(l => l.Level).ThenBy(l => l.Employee!.FirstName)
                .Select(l => new
                {
                    l.Id, l.EmployeeId, Employee = l.Employee!.FirstName + " " + l.Employee.LastName, l.Employee.EmployeeCode,
                    Designation = l.Employee.Designation!.Title, Level = l.Level.ToString(), Team = l.Team.ToString(), l.ProductIds, l.CustomerFacing, l.IsActive,
                }).ToListAsync(ct);
            return Results.Ok(rows.Select(l => new
            {
                l.Id, l.EmployeeId, l.Employee, l.EmployeeCode, l.Designation, l.Level, l.Team, l.CustomerFacing, l.IsActive,
                ProductIds = (l.ProductIds ?? "").Split(',', StringSplitOptions.RemoveEmptyEntries).Select(int.Parse).ToArray(),
            }));
        });

        g.MapPut("/levels", async (UpsertLevel r, HrmsDbContext db, Audit audit, CancellationToken ct) =>
        {
            if (!await db.Employees.AnyAsync(e => e.Id == r.EmployeeId && e.Status != EmployeeStatus.Exited, ct)) return ApiErrors.Validation("employeeId", "Pick an active employee.");
            var l = await db.Set<SupportLevelConfig>().FirstOrDefaultAsync(x => x.EmployeeId == r.EmployeeId, ct);
            if (l is null) { l = new SupportLevelConfig { EmployeeId = r.EmployeeId }; db.Add(l); }
            l.Level = r.Level; l.Team = r.Team; l.CustomerFacing = r.CustomerFacing; l.IsActive = r.IsActive; l.UpdatedAt = DateTime.UtcNow;
            l.ProductIds = r.ProductIds is { Length: > 0 } ? string.Join(",", r.ProductIds.Distinct()) : null;
            audit.Log("Upsert", "SupportLevelConfig", r.EmployeeId, $"{r.Level} {r.Team}");
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        }).RequireAuthorization(Policies.Manager);

        g.MapDelete("/levels/{id:int}", async (int id, HrmsDbContext db, Audit audit, CancellationToken ct) =>
        {
            var l = await db.Set<SupportLevelConfig>().FirstOrDefaultAsync(x => x.Id == id, ct);
            if (l is null) return ApiErrors.NotFound("Level config");
            db.Remove(l);
            audit.Log("Delete", "SupportLevelConfig", id);
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        }).RequireAuthorization(Policies.Manager);
    }

    private static bool CanEdit(SupportItem x, CurrentUser me) => x.AssigneeId == me.EmployeeId || x.CreatedById == me.EmployeeId || me.IsManagerOrAbove;

    private static string? NormTags(string? tags)
    {
        if (string.IsNullOrWhiteSpace(tags)) return null;
        var list = tags.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries).Distinct(StringComparer.OrdinalIgnoreCase).Take(10);
        var s = string.Join(",", list);
        return s.Length == 0 ? null : s.Length > 300 ? s[..300] : s;
    }

    private static async Task<IResult?> ValidateItem(UpsertItem r, HrmsDbContext db, CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(r.Subject) || r.Subject.Trim().Length < 4) return ApiErrors.Validation("subject", "Give a short subject (4+ characters).");
        if (r.Subject.Trim().Length > 300) return ApiErrors.Validation("subject", "Subject is too long (max 300).");
        if (!await db.Projects.AnyAsync(p => p.Id == r.ProjectId, ct)) return ApiErrors.Validation("projectId", "Pick a product.");
        if (r.AssigneeId is { } a && !await db.Employees.AnyAsync(e => e.Id == a && e.Status != EmployeeStatus.Exited, ct))
            return ApiErrors.Validation("assigneeId", "Pick an active employee.");
        if (r.VersionId is { } v && !await db.Set<ReleaseVersion>().AnyAsync(x => x.Id == v && x.ProjectId == r.ProjectId, ct))
            return ApiErrors.Validation("versionId", "That version belongs to a different product.");
        return null;
    }

    // ================================================================== DASHBOARD & MONITORING
    private sealed record Lite(int Id, int ProjectId, SupportStatus Status, SupportPriority Priority, SupportLevel Level, int? AssigneeId,
        DateTime ReceivedAt, DateTime? CompletedAt, DateOnly? TargetDate, int? TatMinutes, int ClientWaitMinutes);

    private static IQueryable<Lite> LiteQ(IQueryable<SupportItem> q) =>
        q.Select(x => new Lite(x.Id, x.ProjectId, x.Status, x.Priority, x.Level, x.AssigneeId, x.ReceivedAt, x.CompletedAt, x.TargetDate, x.TatMinutes, x.ClientWaitMinutes));

    private static void MapReports(IEndpointRouteBuilder app)
    {
        var g = app.MapGroup("/api/support").WithTags("Support").RequireAuthorization();

        g.MapGet("/dashboard", async (int? projectId, HrmsDbContext db, Clock clock, CancellationToken ct) =>
        {
            var today = clock.Today;
            var todayStart = clock.ToUtc(today, TimeOnly.MinValue);
            var yStart = clock.ToUtc(today.AddDays(-1), TimeOnly.MinValue);
            var since = clock.ToUtc(today.AddDays(-41), TimeOnly.MinValue);
            var q = db.Set<SupportItem>().AsNoTracking().AsQueryable();
            if (projectId is { } pid) q = q.Where(x => x.ProjectId == pid);
            var rows = await LiteQ(q.Where(x => x.ReceivedAt >= since || x.CompletedAt >= since
                || (x.Status != SupportStatus.Invalid && x.Status != SupportStatus.Completed && x.Status != SupportStatus.Closed))).ToListAsync(ct);
            var open = rows.Where(r => SupportItem.IsOpenStatus(r.Status)).ToList();
            var tatRows = rows.Where(r => r.TatMinutes != null && r.CompletedAt >= clock.ToUtc(today.AddDays(-30), TimeOnly.MinValue)).ToList();

            var projects = await db.Projects.AsNoTracking().Select(p => new { p.Id, p.Name, p.Code, p.Color }).ToListAsync(ct);
            var assigneeIds = open.Where(o => o.AssigneeId != null).Select(o => o.AssigneeId!.Value).Distinct().ToList();
            var people = await db.Employees.AsNoTracking().Where(e => assigneeIds.Contains(e.Id)).Select(e => new { e.Id, Name = e.FirstName + " " + e.LastName }).ToListAsync(ct);

            var trend = Enumerable.Range(0, 14).Select(i => today.AddDays(-13 + i)).Select(d =>
            {
                var s = clock.ToUtc(d, TimeOnly.MinValue); var e = clock.ToUtc(d.AddDays(1), TimeOnly.MinValue);
                return new { date = d, received = rows.Count(r => r.ReceivedAt >= s && r.ReceivedAt < e), completed = rows.Count(r => r.CompletedAt >= s && r.CompletedAt < e) };
            }).ToList();

            return Results.Ok(new
            {
                receivedToday = rows.Count(r => r.ReceivedAt >= todayStart),
                receivedYesterday = rows.Count(r => r.ReceivedAt >= yStart && r.ReceivedAt < todayStart),
                open = open.Count,
                completedToday = rows.Count(r => r.CompletedAt >= todayStart),
                completedYesterday = rows.Count(r => r.CompletedAt >= yStart && r.CompletedAt < todayStart),
                carryForward = open.Count(r => r.ReceivedAt < todayStart),
                criticalOpen = open.Count(r => r.Priority == SupportPriority.Critical),
                overdue = open.Count(r => r.TargetDate < today),
                unassigned = open.Count(r => r.AssigneeId == null),
                avgTatHours = tatRows.Count > 0 ? Math.Round(tatRows.Average(r => r.TatMinutes!.Value) / 60.0, 1) : 0,
                avgClientTatHours = tatRows.Count > 0 ? Math.Round(tatRows.Average(r => Math.Max(0, r.TatMinutes!.Value - r.ClientWaitMinutes)) / 60.0, 1) : 0,
                byProduct = projects.Select(p => new
                {
                    projectId = p.Id, name = p.Name, code = p.Code, color = p.Color,
                    open = open.Count(o => o.ProjectId == p.Id),
                    received = rows.Count(r => r.ProjectId == p.Id && r.ReceivedAt >= since),
                }).Where(p => p.open + p.received > 0).OrderByDescending(p => p.open).ToList(),
                byLevel = Enum.GetValues<SupportLevel>().Select(l => new { level = l.ToString(), open = open.Count(o => o.Level == l), critical = open.Count(o => o.Level == l && o.Priority == SupportPriority.Critical) }),
                byStatus = open.GroupBy(o => o.Status).Select(gr => new { status = gr.Key.ToString(), count = gr.Count() }).OrderByDescending(x => x.count).ToList(),
                byAssignee = open.GroupBy(o => o.AssigneeId).Select(gr => new
                {
                    employeeId = gr.Key, name = gr.Key is null ? "Unassigned" : people.FirstOrDefault(p => p.Id == gr.Key)?.Name ?? "—",
                    open = gr.Count(), critical = gr.Count(o => o.Priority == SupportPriority.Critical), overdue = gr.Count(o => o.TargetDate < today),
                }).OrderByDescending(x => x.open).Take(10).ToList(),
                targets = new
                {
                    expired = open.Count(o => o.TargetDate < today),
                    today = open.Count(o => o.TargetDate == today),
                    upcoming = open.Count(o => o.TargetDate > today),
                    noTarget = open.Count(o => o.TargetDate == null),
                },
                trend,
            });
        });

        g.MapGet("/monitoring", async (DateOnly? from, DateOnly? to, int? projectId, HrmsDbContext db, Clock clock, CancellationToken ct) =>
        {
            var today = clock.Today;
            var f = from ?? today.AddDays(-29);
            var t = to ?? today;
            if (t < f) return ApiErrors.Validation("to", "End date must be after start date.");
            if (t.DayNumber - f.DayNumber > 370) return ApiErrors.Validation("from", "Range is limited to about a year.");
            var fu = clock.ToUtc(f, TimeOnly.MinValue);
            var tu = clock.ToUtc(t.AddDays(1), TimeOnly.MinValue);
            var q = db.Set<SupportItem>().AsNoTracking().AsQueryable();
            if (projectId is { } pid) q = q.Where(x => x.ProjectId == pid);
            var rows = await LiteQ(q.Where(x => (x.ReceivedAt >= fu && x.ReceivedAt < tu) || (x.CompletedAt >= fu && x.CompletedAt < tu)
                || (x.Status != SupportStatus.Invalid && x.Status != SupportStatus.Completed && x.Status != SupportStatus.Closed))).ToListAsync(ct);
            bool InRange(DateTime? d) => d >= fu && d < tu;

            var hours = await db.Set<SupportWorklog>().AsNoTracking().Where(w => w.Date >= f && w.Date <= t && (projectId == null || w.Item!.ProjectId == projectId))
                .GroupBy(w => w.EmployeeId).Select(gr => new { EmployeeId = gr.Key, Hours = gr.Sum(w => w.Hours), Items = gr.Select(w => w.SupportItemId).Distinct().Count() }).ToListAsync(ct);
            var personIds = rows.Where(r => r.AssigneeId != null).Select(r => r.AssigneeId!.Value).Union(hours.Select(h => h.EmployeeId)).Distinct().ToList();
            var people = await db.Employees.AsNoTracking().Where(e => personIds.Contains(e.Id))
                .Select(e => new { e.Id, Name = e.FirstName + " " + e.LastName, Designation = e.Designation!.Title }).ToListAsync(ct);
            var levels = await db.Set<SupportLevelConfig>().AsNoTracking().Select(l => new { l.EmployeeId, Level = l.Level.ToString(), Team = l.Team.ToString() }).ToListAsync(ct);

            var workload = people.Select(p =>
            {
                var mine = rows.Where(r => r.AssigneeId == p.Id).ToList();
                var done = mine.Where(r => InRange(r.CompletedAt)).ToList();
                var h = hours.FirstOrDefault(x => x.EmployeeId == p.Id);
                var lc = levels.FirstOrDefault(l => l.EmployeeId == p.Id);
                return new
                {
                    employeeId = p.Id, name = p.Name, designation = p.Designation, level = lc?.Level, team = lc?.Team,
                    assigned = mine.Count(r => InRange(r.ReceivedAt)),
                    completed = done.Count,
                    open = mine.Count(r => SupportItem.IsOpenStatus(r.Status)),
                    overdue = mine.Count(r => SupportItem.IsOpenStatus(r.Status) && r.TargetDate < today),
                    critical = mine.Count(r => SupportItem.IsOpenStatus(r.Status) && r.Priority == SupportPriority.Critical),
                    hours = h?.Hours ?? 0, itemsWorked = h?.Items ?? 0,
                    avgTatHours = done.Count(d => d.TatMinutes != null) > 0 ? Math.Round(done.Where(d => d.TatMinutes != null).Average(d => d.TatMinutes!.Value) / 60.0, 1) : (double?)null,
                };
            }).OrderByDescending(w => w.open + w.completed).ToList();

            var moves = await db.Set<SupportEvent>().AsNoTracking().Where(e => e.Kind == "Level" && e.At >= fu && e.At < tu && (projectId == null || e.Item!.ProjectId == projectId))
                .Select(e => e.Text).ToListAsync(ct);
            var levelTat = Enum.GetValues<SupportLevel>().Select(l =>
            {
                var lr = rows.Where(r => r.Level == l).ToList();
                var done = lr.Where(r => InRange(r.CompletedAt) && r.TatMinutes != null).ToList();
                return new
                {
                    level = l.ToString(),
                    received = lr.Count(r => InRange(r.ReceivedAt)),
                    pending = lr.Count(r => SupportItem.IsOpenStatus(r.Status)),
                    completed = lr.Count(r => InRange(r.CompletedAt)),
                    movedOut = moves.Count(m => m.StartsWith(l.ToString())),
                    movedIn = moves.Count(m => m.EndsWith(l.ToString())),
                    avgTatHours = done.Count > 0 ? Math.Round(done.Average(d => d.TatMinutes!.Value) / 60.0, 1) : 0,
                    avgClientTatHours = done.Count > 0 ? Math.Round(done.Average(d => Math.Max(0, d.TatMinutes!.Value - d.ClientWaitMinutes)) / 60.0, 1) : 0,
                    critical = lr.Count(r => InRange(r.ReceivedAt) && r.Priority == SupportPriority.Critical),
                };
            }).ToList();

            var projects = await db.Projects.AsNoTracking().Select(p => new { p.Id, p.Name, p.Code, p.Color }).ToListAsync(ct);
            var closed = rows.Where(r => InRange(r.CompletedAt)).ToList();
            var closedByProduct = projects.Select(p =>
            {
                var c = closed.Where(r => r.ProjectId == p.Id).ToList();
                return new
                {
                    projectId = p.Id, name = p.Name, code = p.Code, color = p.Color, closed = c.Count,
                    received = rows.Count(r => r.ProjectId == p.Id && InRange(r.ReceivedAt)),
                    avgTatHours = c.Count(x => x.TatMinutes != null) > 0 ? Math.Round(c.Where(x => x.TatMinutes != null).Average(x => x.TatMinutes!.Value) / 60.0, 1) : 0,
                };
            }).Where(p => p.closed + p.received > 0).OrderByDescending(p => p.closed).ToList();

            // Weekly series of closed items per product (keys = product codes).
            var weeks = new List<Dictionary<string, object>>();
            for (var w = Clock.WeekStart(f); w <= t; w = w.AddDays(7))
            {
                var ws = clock.ToUtc(w, TimeOnly.MinValue); var we = clock.ToUtc(w.AddDays(7), TimeOnly.MinValue);
                var d = new Dictionary<string, object> { ["week"] = w.ToString("yyyy-MM-dd") };
                foreach (var p in closedByProduct) d[p.code] = closed.Count(r => r.ProjectId == p.projectId && r.CompletedAt >= ws && r.CompletedAt < we);
                weeks.Add(d);
            }
            return Results.Ok(new { from = f, to = t, workload, levelTat, closedByProduct, weekly = weeks });
        }).RequireAuthorization(Policies.Manager);
    }

    // ================================================================== RELEASES
    private static void MapReleases(IEndpointRouteBuilder app)
    {
        var g = app.MapGroup("/api/releases").WithTags("Releases").RequireAuthorization();

        static IQueryable<Release> Filter(IQueryable<Release> q, string? search, int? projectId, string? stage, ReleaseRequestType? type, DateOnly? from, DateOnly? to, Clock clock)
        {
            if (!string.IsNullOrWhiteSpace(search))
                q = q.Where(r => r.Ref.Contains(search) || r.Environment.Contains(search) || (r.Notes != null && r.Notes.Contains(search))
                                 || (r.BuildRef != null && r.BuildRef.Contains(search)) || r.Items.Any(i => i.Item!.Ref.Contains(search)));
            if (projectId is { } pid) q = q.Where(r => r.ProjectId == pid);
            if (type is { } tp) q = q.Where(r => r.RequestType == tp);
            if (from is { } f) { var fu = clock.ToUtc(f, TimeOnly.MinValue); q = q.Where(r => r.RequestedAt >= fu); }
            if (to is { } t) { var tu = clock.ToUtc(t.AddDays(1), TimeOnly.MinValue); q = q.Where(r => r.RequestedAt < tu); }
            q = stage switch
            {
                "Requested" => q.Where(r => r.Approval == ReleaseApproval.Pending && r.Execution != ReleaseExecution.Cancelled),
                "Approved" => q.Where(r => r.Approval == ReleaseApproval.Approved && r.Execution == ReleaseExecution.Pending),
                "Released" => q.Where(r => r.Execution == ReleaseExecution.Completed),
                "Rejected" => q.Where(r => r.Approval == ReleaseApproval.Rejected),
                "Cancelled" => q.Where(r => r.Execution == ReleaseExecution.Cancelled),
                "Closed" => q.Where(r => r.Approval == ReleaseApproval.Rejected || r.Execution == ReleaseExecution.Cancelled),
                _ => q,
            };
            return q;
        }

        static Expression<Func<Release, ReleaseRow>> Row() => r => new ReleaseRow
        {
            Id = r.Id, Ref = r.Ref, ProjectId = r.ProjectId, Product = r.Project!.Name, ProductCode = r.Project.Code, ProductColor = r.Project.Color,
            VersionId = r.VersionId, VersionNo = r.Version != null ? r.Version.VersionNo : null,
            RequestType = r.RequestType.ToString(), AppType = r.AppType.ToString(), Environment = r.Environment, Checklist = r.Checklist,
            BuildRef = r.BuildRef, Notes = r.Notes, Reason = r.Reason, PlannedAt = r.PlannedAt,
            TestedById = r.TestedById, TestedBy = r.TestedBy != null ? r.TestedBy.FirstName + " " + r.TestedBy.LastName : null,
            CodeVerifiedById = r.CodeVerifiedById, CodeVerifiedBy = r.CodeVerifiedBy != null ? r.CodeVerifiedBy.FirstName + " " + r.CodeVerifiedBy.LastName : null,
            LeadVerifiedById = r.LeadVerifiedById, LeadVerifiedBy = r.LeadVerifiedBy != null ? r.LeadVerifiedBy.FirstName + " " + r.LeadVerifiedBy.LastName : null,
            RequestedById = r.RequestedById, RequestedBy = r.RequestedBy!.FirstName + " " + r.RequestedBy.LastName, RequestedAt = r.RequestedAt,
            Approval = r.Approval.ToString(), ApprovedBy = r.ApprovedBy != null ? r.ApprovedBy.FirstName + " " + r.ApprovedBy.LastName : null,
            ApprovalComment = r.ApprovalComment, ApprovedAt = r.ApprovedAt,
            Execution = r.Execution.ToString(), ReleasedAt = r.ReleasedAt, ReleasedBy = r.ReleasedBy != null ? r.ReleasedBy.FirstName + " " + r.ReleasedBy.LastName : null,
            QualityChecked = r.QualityChecked, QualityNote = r.QualityNote,
            Items = r.Items.Select(i => new ReleaseItemRef { Id = i.SupportItemId, Ref = i.Item!.Ref, Subject = i.Item.Subject, Status = i.Item.Status.ToString() }).ToList(),
        };

        g.MapGet("/", async (string? search, int? projectId, string? stage, ReleaseRequestType? type, DateOnly? from, DateOnly? to,
            HrmsDbContext db, CurrentUser me, CancellationToken ct, Clock clock) =>
        {
            var q = Filter(db.Set<Release>().AsNoTracking(), search, projectId, stage, type, from, to, clock);
            var rows = await q.OrderByDescending(r => r.RequestedAt).Take(500).Select(Row()).ToListAsync(ct);
            foreach (var r in rows) r.Finish(me);
            return Results.Ok(rows);
        });

        g.MapGet("/{id:int}", async (int id, HrmsDbContext db, CurrentUser me, CancellationToken ct) =>
        {
            var r = await db.Set<Release>().AsNoTracking().Where(x => x.Id == id).Select(Row()).FirstOrDefaultAsync(ct);
            if (r is null) return ApiErrors.NotFound("Release");
            r.Finish(me);
            return Results.Ok(r);
        });

        g.MapGet("/export", async (string? search, int? projectId, string? stage, ReleaseRequestType? type, DateOnly? from, DateOnly? to,
            HrmsDbContext db, CurrentUser me, Clock clock, CancellationToken ct) =>
        {
            var rows = await Filter(db.Set<Release>().AsNoTracking(), search, projectId, stage, type, from, to, clock)
                .OrderByDescending(r => r.RequestedAt).Take(5000).Select(Row()).ToListAsync(ct);
            foreach (var r in rows) r.Finish(me);
            string? L(DateTime? d) => d is { } v ? clock.ToLocal(v).ToString("yyyy-MM-dd HH:mm") : null;
            var csv = Csv(new[] { new string?[] { "Ref", "Product", "Version", "Type", "App", "Environment", "Stage", "Requested by", "Requested at",
                    "Approval", "Approved by", "Released at", "Released by", "Quality checked", "SMS IDs", "Checklist", "Build", "Notes" } }
                .Concat(rows.Select(r => new string?[] { r.Ref, r.Product, r.VersionNo, r.RequestType, r.AppType, r.Environment, r.Stage, r.RequestedBy,
                    L(r.RequestedAt), r.Approval, r.ApprovedBy, L(r.ReleasedAt), r.ReleasedBy, r.QualityChecked ? "Yes" : "No",
                    string.Join(" ", r.Items.Select(i => i.Ref)), r.Checklist, r.BuildRef, r.Notes })));
            return Results.File(Encoding.UTF8.GetPreamble().Concat(Encoding.UTF8.GetBytes(csv)).ToArray(), "text/csv", $"releases-{clock.Today:yyyyMMdd}.csv");
        });

        g.MapPost("/", async (UpsertRelease r, HrmsDbContext db, CurrentUser me, Audit audit, Clock clock, CancellationToken ct) =>
        {
            if (await ValidateRelease(r, db, ct) is { } err) return err;
            var x = new Release { RequestedById = me.EmployeeId, RequestedAt = DateTime.UtcNow, Environment = "" };
            Apply(x, r, clock);
            foreach (var iid in (r.ItemIds ?? []).Distinct()) x.Items.Add(new ReleaseItemLink { SupportItemId = iid });
            db.Add(x);
            await db.SaveChangesAsync(ct);
            x.Ref = $"REL-{x.Id:D4}";
            var managerId = await db.Employees.Where(e => e.Id == me.EmployeeId).Select(e => e.ManagerId).FirstOrDefaultAsync(ct);
            if (managerId is { } m) audit.Notify(m, $"Release {x.Ref} needs approval", $"{x.RequestType} · {x.AppType} → {x.Environment}", $"/releases?release={x.Id}");
            foreach (var iid in (r.ItemIds ?? []).Distinct())
                db.Add(new SupportEvent { SupportItemId = iid, ActorId = me.EmployeeId, Kind = "Release", Text = $"Linked to release {x.Ref} ({x.Environment})" });
            audit.Log("Create", "Release", x.Id, x.Environment);
            await db.SaveChangesAsync(ct);
            return Results.Created($"/api/releases/{x.Id}", new { x.Id, x.Ref });
        });

        g.MapPut("/{id:int}", async (int id, UpsertRelease r, HrmsDbContext db, CurrentUser me, Audit audit, Clock clock, CancellationToken ct) =>
        {
            var x = await db.Set<Release>().Include(z => z.Items).FirstOrDefaultAsync(z => z.Id == id, ct);
            if (x is null) return ApiErrors.NotFound("Release");
            if (x.RequestedById != me.EmployeeId && !me.IsManagerOrAbove) return ApiErrors.Forbidden("Only the requester or a manager can edit this release.");
            if (x.Approval != ReleaseApproval.Pending || x.Execution != ReleaseExecution.Pending) return ApiErrors.Problem("Only pending requests can be edited.", 409);
            if (await ValidateRelease(r, db, ct) is { } err) return err;
            Apply(x, r, clock);
            var want = (r.ItemIds ?? []).Distinct().ToHashSet();
            x.Items.RemoveAll(i => !want.Contains(i.SupportItemId));
            foreach (var iid in want.Where(w => x.Items.All(i => i.SupportItemId != w))) x.Items.Add(new ReleaseItemLink { SupportItemId = iid });
            audit.Log("Update", "Release", id);
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        });

        g.MapPost("/{id:int}/review", async (int id, ReviewRelease r, HrmsDbContext db, CurrentUser me, Audit audit, CancellationToken ct) =>
        {
            var x = await db.Set<Release>().FirstOrDefaultAsync(z => z.Id == id, ct);
            if (x is null) return ApiErrors.NotFound("Release");
            if (x.Approval != ReleaseApproval.Pending || x.Execution == ReleaseExecution.Cancelled) return ApiErrors.Problem("This release has already been reviewed.", 409);
            if (x.RequestedById == me.EmployeeId && !me.IsHr) return ApiErrors.Forbidden("You cannot approve your own release request.");
            if (!r.Approve && string.IsNullOrWhiteSpace(r.Comment)) return ApiErrors.Validation("comment", "Add a reason for rejecting.");
            x.Approval = r.Approve ? ReleaseApproval.Approved : ReleaseApproval.Rejected;
            x.ApprovedById = me.EmployeeId; x.ApprovalComment = Clean(r.Comment, 1000); x.ApprovedAt = DateTime.UtcNow;
            audit.Notify(x.RequestedById, $"Release {x.Ref} {(r.Approve ? "approved" : "rejected")}", r.Comment ?? x.Environment, $"/releases?release={x.Id}");
            audit.Log(r.Approve ? "Approve" : "Reject", "Release", id, r.Comment);
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        }).RequireAuthorization(Policies.Manager);

        g.MapPost("/{id:int}/execute", async (int id, ExecuteRelease r, HrmsDbContext db, CurrentUser me, Audit audit, Clock clock, CancellationToken ct) =>
        {
            var x = await db.Set<Release>().Include(z => z.Items).FirstOrDefaultAsync(z => z.Id == id, ct);
            if (x is null) return ApiErrors.NotFound("Release");
            if (x.RequestedById != me.EmployeeId && !me.IsManagerOrAbove) return ApiErrors.Forbidden("Only the requester or a manager can update the release.");
            if (r.Status == ReleaseExecution.Completed && x.Approval != ReleaseApproval.Approved) return ApiErrors.Problem("The release must be approved first.", 409);
            if (x.Execution != ReleaseExecution.Pending) return ApiErrors.Problem("This release is already closed.", 409);
            if (r.Status == ReleaseExecution.Pending) return ApiErrors.Validation("status", "Choose Completed or Cancelled.");
            if (r.Status == ReleaseExecution.Cancelled && string.IsNullOrWhiteSpace(r.QualityNote)) return ApiErrors.Validation("qualityNote", "Add a note explaining the cancellation.");
            x.Execution = r.Status;
            x.QualityChecked = r.QualityChecked; x.QualityNote = Clean(r.QualityNote, 1000);
            if (r.Status == ReleaseExecution.Completed)
            {
                x.ReleasedAt = ToUtc(r.ReleasedAt, clock) ?? DateTime.UtcNow;
                x.ReleasedById = me.EmployeeId;
                foreach (var link in x.Items)
                    db.Add(new SupportEvent { SupportItemId = link.SupportItemId, ActorId = me.EmployeeId, Kind = "Release", Text = $"Released in {x.Ref} to {x.Environment}" });
            }
            if (x.RequestedById != me.EmployeeId)
                audit.Notify(x.RequestedById, $"Release {x.Ref} {r.Status.ToString().ToLowerInvariant()}", x.Environment, $"/releases?release={x.Id}");
            audit.Log("Execute", "Release", id, r.Status.ToString());
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        });

        // ---- Versions ----
        g.MapGet("/versions", async (int? projectId, HrmsDbContext db, CancellationToken ct) =>
        {
            var q = db.Set<ReleaseVersion>().AsNoTracking().AsQueryable();
            if (projectId is { } pid) q = q.Where(v => v.ProjectId == pid);
            var rows = await q.OrderByDescending(v => v.PlannedStart).Select(v => new
            {
                v.Id, v.ProjectId, Product = v.Project!.Name, ProductCode = v.Project.Code, ProductColor = v.Project.Color, v.VersionNo, v.BaseVersion,
                v.OwnerId, Owner = v.Owner != null ? v.Owner.FirstName + " " + v.Owner.LastName : null, v.PlannedStart, v.PlannedEnd,
                v.ExpectedRelease, v.ActualRelease, Status = v.Status.ToString(), v.Notes,
            }).ToListAsync(ct);
            var ids = rows.Select(r => r.Id).ToList();
            var items = await db.Set<SupportItem>().AsNoTracking().Where(i => i.VersionId != null && ids.Contains(i.VersionId.Value))
                .Select(i => new { VersionId = i.VersionId!.Value, i.Id, i.Ref, i.Subject, Status = i.Status.ToString(), Priority = i.Priority.ToString() }).ToListAsync(ct);
            var rels = await db.Set<Release>().AsNoTracking().Where(r => r.VersionId != null && ids.Contains(r.VersionId.Value))
                .GroupBy(r => r.VersionId!.Value).Select(gr => new { gr.Key, Count = gr.Count(), Done = gr.Count(r => r.Execution == ReleaseExecution.Completed) }).ToListAsync(ct);
            return Results.Ok(rows.Select(r => new
            {
                r.Id, r.ProjectId, r.Product, r.ProductCode, r.ProductColor, r.VersionNo, r.BaseVersion, r.OwnerId, r.Owner, r.PlannedStart, r.PlannedEnd,
                r.ExpectedRelease, r.ActualRelease, r.Status, r.Notes,
                items = items.Where(i => i.VersionId == r.Id).Select(i => new { i.Id, i.Ref, i.Subject, i.Status, i.Priority }).ToList(),
                releases = rels.FirstOrDefault(x => x.Key == r.Id)?.Count ?? 0,
                releasesDone = rels.FirstOrDefault(x => x.Key == r.Id)?.Done ?? 0,
            }));
        });

        g.MapPost("/versions", async (UpsertVersion r, HrmsDbContext db, Audit audit, CancellationToken ct) =>
        {
            if (await ValidateVersion(r, null, db, ct) is { } err) return err;
            var v = new ReleaseVersion { VersionNo = r.VersionNo.Trim() };
            ApplyVersion(v, r);
            db.Add(v);
            await db.SaveChangesAsync(ct);
            audit.Log("Create", "ReleaseVersion", v.Id, v.VersionNo);
            await db.SaveChangesAsync(ct);
            return Results.Created($"/api/releases/versions/{v.Id}", new { v.Id });
        }).RequireAuthorization(Policies.Manager);

        g.MapPut("/versions/{id:int}", async (int id, UpsertVersion r, HrmsDbContext db, Audit audit, CancellationToken ct) =>
        {
            var v = await db.Set<ReleaseVersion>().FirstOrDefaultAsync(x => x.Id == id, ct);
            if (v is null) return ApiErrors.NotFound("Version");
            if (await ValidateVersion(r, id, db, ct) is { } err) return err;
            ApplyVersion(v, r);
            audit.Log("Update", "ReleaseVersion", id);
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        }).RequireAuthorization(Policies.Manager);

        g.MapPost("/versions/{id:int}/items", async (int id, AttachItems r, HrmsDbContext db, CurrentUser me, CancellationToken ct) =>
        {
            var v = await db.Set<ReleaseVersion>().FirstOrDefaultAsync(x => x.Id == id, ct);
            if (v is null) return ApiErrors.NotFound("Version");
            var items = await db.Set<SupportItem>().Where(i => r.ItemIds.Contains(i.Id)).ToListAsync(ct);
            if (items.Any(i => i.ProjectId != v.ProjectId)) return ApiErrors.Validation("itemIds", "All SMS IDs must belong to the version's product.");
            foreach (var i in items)
            {
                i.VersionId = id; i.UpdatedAt = DateTime.UtcNow;
                db.Add(new SupportEvent { SupportItemId = i.Id, ActorId = me.EmployeeId, Kind = "Release", Text = $"Planned in version {v.VersionNo}" });
            }
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        }).RequireAuthorization(Policies.Manager);

        g.MapDelete("/versions/{id:int}/items/{itemId:int}", async (int id, int itemId, HrmsDbContext db, CancellationToken ct) =>
        {
            var i = await db.Set<SupportItem>().FirstOrDefaultAsync(x => x.Id == itemId && x.VersionId == id, ct);
            if (i is null) return ApiErrors.NotFound("Item in version");
            i.VersionId = null;
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        }).RequireAuthorization(Policies.Manager);
    }

    public sealed class ReleaseItemRef { public int Id { get; set; } public string Ref { get; set; } = ""; public string Subject { get; set; } = ""; public string Status { get; set; } = ""; }

    public sealed class ReleaseRow
    {
        public int Id { get; set; }
        public string Ref { get; set; } = "";
        public int ProjectId { get; set; }
        public string Product { get; set; } = "";
        public string ProductCode { get; set; } = "";
        public string ProductColor { get; set; } = "";
        public int? VersionId { get; set; }
        public string? VersionNo { get; set; }
        public string RequestType { get; set; } = "";
        public string AppType { get; set; } = "";
        public string Environment { get; set; } = "";
        public string? Checklist { get; set; }
        public string? BuildRef { get; set; }
        public string? Notes { get; set; }
        public string? Reason { get; set; }
        public DateTime? PlannedAt { get; set; }
        public int? TestedById { get; set; }
        public string? TestedBy { get; set; }
        public int? CodeVerifiedById { get; set; }
        public string? CodeVerifiedBy { get; set; }
        public int? LeadVerifiedById { get; set; }
        public string? LeadVerifiedBy { get; set; }
        public int RequestedById { get; set; }
        public string RequestedBy { get; set; } = "";
        public DateTime RequestedAt { get; set; }
        public string Approval { get; set; } = "";
        public string? ApprovedBy { get; set; }
        public string? ApprovalComment { get; set; }
        public DateTime? ApprovedAt { get; set; }
        public string Execution { get; set; } = "";
        public DateTime? ReleasedAt { get; set; }
        public string? ReleasedBy { get; set; }
        public bool QualityChecked { get; set; }
        public string? QualityNote { get; set; }
        public List<ReleaseItemRef> Items { get; set; } = [];
        public string Stage { get; set; } = "";
        public bool CanEdit { get; set; }
        public bool CanReview { get; set; }
        public bool CanExecute { get; set; }

        public void Finish(CurrentUser me)
        {
            Stage = Approval == "Rejected" ? "Rejected" : Execution == "Cancelled" ? "Cancelled" : Execution == "Completed" ? "Released"
                : Approval == "Approved" ? "Approved" : "Requested";
            var mine = RequestedById == me.EmployeeId;
            CanEdit = Stage == "Requested" && (mine || me.IsManagerOrAbove);
            CanReview = Stage == "Requested" && me.IsManagerOrAbove && (!mine || me.IsHr);
            CanExecute = (Stage == "Approved" || Stage == "Requested") && (mine || me.IsManagerOrAbove);
        }
    }

    private static void Apply(Release x, UpsertRelease r, Clock clock)
    {
        x.ProjectId = r.ProjectId; x.VersionId = r.VersionId; x.RequestType = r.RequestType; x.AppType = r.AppType;
        x.Environment = r.Environment.Trim(); x.BuildRef = Clean(r.BuildRef, 400); x.Notes = Clean(r.Notes, 4000); x.Reason = Clean(r.Reason, 1000);
        x.PlannedAt = ToUtc(r.PlannedAt, clock); x.TestedById = r.TestedById; x.CodeVerifiedById = r.CodeVerifiedById; x.LeadVerifiedById = r.LeadVerifiedById;
        var keys = (r.Checklist ?? []).Where(k => ChecklistKeys.Contains(k)).Distinct().ToList();
        x.Checklist = keys.Count > 0 ? string.Join(",", keys) : null;
    }

    private static async Task<IResult?> ValidateRelease(UpsertRelease r, HrmsDbContext db, CancellationToken ct)
    {
        if (!await db.Projects.AnyAsync(p => p.Id == r.ProjectId, ct)) return ApiErrors.Validation("projectId", "Pick a product.");
        if (string.IsNullOrWhiteSpace(r.Environment)) return ApiErrors.Validation("environment", "Enter the target server / environment.");
        if (string.IsNullOrWhiteSpace(r.Notes)) return ApiErrors.Validation("notes", "Add release notes / points.");
        if (r.RequestType is ReleaseRequestType.Emergency or ReleaseRequestType.Rollback or ReleaseRequestType.Hotfix && string.IsNullOrWhiteSpace(r.Reason))
            return ApiErrors.Validation("reason", $"A reason is required for {r.RequestType} releases.");
        if (r.VersionId is { } v && !await db.Set<ReleaseVersion>().AnyAsync(x => x.Id == v && x.ProjectId == r.ProjectId, ct))
            return ApiErrors.Validation("versionId", "That version belongs to a different product.");
        var ids = (r.ItemIds ?? []).Distinct().ToList();
        if (ids.Count > 0 && await db.Set<SupportItem>().CountAsync(i => ids.Contains(i.Id), ct) != ids.Count)
            return ApiErrors.Validation("itemIds", "One or more SMS IDs were not found.");
        var people = new[] { r.TestedById, r.CodeVerifiedById, r.LeadVerifiedById }.Where(p => p != null).Select(p => p!.Value).Distinct().ToList();
        if (people.Count > 0 && await db.Employees.CountAsync(e => people.Contains(e.Id), ct) != people.Count)
            return ApiErrors.Validation("testedById", "Unknown employee selected.");
        return null;
    }

    private static void ApplyVersion(ReleaseVersion v, UpsertVersion r)
    {
        v.ProjectId = r.ProjectId; v.VersionNo = r.VersionNo.Trim(); v.BaseVersion = Clean(r.BaseVersion, 40); v.OwnerId = r.OwnerId;
        v.PlannedStart = r.PlannedStart; v.PlannedEnd = r.PlannedEnd; v.ExpectedRelease = r.ExpectedRelease; v.ActualRelease = r.ActualRelease;
        v.Status = r.Status; v.Notes = Clean(r.Notes, 2000);
    }

    private static async Task<IResult?> ValidateVersion(UpsertVersion r, int? id, HrmsDbContext db, CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(r.VersionNo)) return ApiErrors.Validation("versionNo", "Enter a version number.");
        if (r.VersionNo.Trim().Length > 40) return ApiErrors.Validation("versionNo", "Version number is too long.");
        if (!await db.Projects.AnyAsync(p => p.Id == r.ProjectId, ct)) return ApiErrors.Validation("projectId", "Pick a product.");
        if (r.PlannedEnd < r.PlannedStart) return ApiErrors.Validation("plannedEnd", "Planned end must be after the start.");
        var vn = r.VersionNo.Trim();
        if (await db.Set<ReleaseVersion>().AnyAsync(v => v.ProjectId == r.ProjectId && v.VersionNo == vn && v.Id != id, ct))
            return ApiErrors.Validation("versionNo", "This version already exists for the product.");
        if (r.Status == ReleaseVersionStatus.Released && r.ActualRelease is null) return ApiErrors.Validation("actualRelease", "Enter the actual release date.");
        return null;
    }

    // ================================================================== CLIENT MEETINGS
    private static void MapMeetings(IEndpointRouteBuilder app)
    {
        var g = app.MapGroup("/api/support/meetings").WithTags("Support").RequireAuthorization();

        g.MapGet("/", async (DateOnly? from, DateOnly? to, string? search, ClientMeetingStatus? status, int? projectId, bool? mine,
            HrmsDbContext db, CurrentUser me, Clock clock, CancellationToken ct) =>
        {
            var f = from ?? clock.Today.AddDays(-60);
            var t = to ?? clock.Today.AddDays(60);
            var q = db.Set<ClientMeeting>().AsNoTracking().Where(m => m.Date >= f && m.Date <= t);
            if (!string.IsNullOrWhiteSpace(search))
                q = q.Where(m => m.Topic.Contains(search) || (m.ClientParticipants != null && m.ClientParticipants.Contains(search)) || (m.Minutes != null && m.Minutes.Contains(search)));
            if (status is { } s) q = q.Where(m => m.Status == s);
            if (projectId is { } pid) q = q.Where(m => m.ProjectId == pid);
            if (mine == true) q = q.Where(m => m.CreatedById == me.EmployeeId || m.Attendees.Any(a => a.EmployeeId == me.EmployeeId));
            var rows = await q.OrderBy(m => m.Date).ThenBy(m => m.StartTime).Take(500).Select(m => new
            {
                m.Id, m.ProjectId, Product = m.Project != null ? m.Project.Name : null, ProductColor = m.Project != null ? m.Project.Color : null,
                m.Date, m.StartTime, m.EndTime, m.Topic, m.ClientParticipants, m.SupplierParticipants, m.JoinLink, Status = m.Status.ToString(), m.Minutes,
                m.CreatedById, CreatedBy = m.CreatedBy!.FirstName + " " + m.CreatedBy.LastName,
                Team = m.Attendees.Select(a => new { a.EmployeeId, Name = a.Employee!.FirstName + " " + a.Employee.LastName }).ToList(),
            }).ToListAsync(ct);
            return Results.Ok(rows.Select(m => new
            {
                m.Id, m.ProjectId, m.Product, m.ProductColor, m.Date, m.StartTime, m.EndTime, m.Topic, m.ClientParticipants, m.SupplierParticipants,
                m.JoinLink, m.Status, m.Minutes, m.CreatedById, m.CreatedBy, m.Team,
                CanEdit = m.CreatedById == me.EmployeeId || me.IsManagerOrAbove || m.Team.Any(a => a.EmployeeId == me.EmployeeId),
            }));
        });

        g.MapPost("/", async (UpsertMeeting r, HrmsDbContext db, CurrentUser me, Audit audit, CancellationToken ct) =>
        {
            if (await ValidateMeeting(r, db, ct) is { } err) return err;
            var m = new ClientMeeting { Topic = "", CreatedById = me.EmployeeId };
            ApplyMeeting(m, r);
            foreach (var e in (r.TeamIds ?? []).Distinct()) m.Attendees.Add(new ClientMeetingAttendee { EmployeeId = e });
            db.Add(m);
            foreach (var e in (r.TeamIds ?? []).Distinct().Where(e => e != me.EmployeeId))
                audit.Notify(e, "Client meeting", $"{m.Topic} · {m.Date:dd MMM} {m.StartTime:HH:mm}", "/support/meetings");
            await db.SaveChangesAsync(ct);
            audit.Log("Create", "ClientMeeting", m.Id, m.Topic);
            await db.SaveChangesAsync(ct);
            return Results.Created($"/api/support/meetings/{m.Id}", new { m.Id });
        });

        g.MapPut("/{id:int}", async (int id, UpsertMeeting r, HrmsDbContext db, CurrentUser me, Audit audit, CancellationToken ct) =>
        {
            var m = await db.Set<ClientMeeting>().Include(x => x.Attendees).FirstOrDefaultAsync(x => x.Id == id, ct);
            if (m is null) return ApiErrors.NotFound("Meeting");
            if (m.CreatedById != me.EmployeeId && !me.IsManagerOrAbove && m.Attendees.All(a => a.EmployeeId != me.EmployeeId)) return ApiErrors.Forbidden();
            if (await ValidateMeeting(r, db, ct) is { } err) return err;
            ApplyMeeting(m, r);
            var want = (r.TeamIds ?? []).Distinct().ToHashSet();
            m.Attendees.RemoveAll(a => !want.Contains(a.EmployeeId));
            foreach (var e in want.Where(w => m.Attendees.All(a => a.EmployeeId != w))) m.Attendees.Add(new ClientMeetingAttendee { EmployeeId = e });
            audit.Log("Update", "ClientMeeting", id);
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        });

        g.MapDelete("/{id:int}", async (int id, HrmsDbContext db, CurrentUser me, Audit audit, CancellationToken ct) =>
        {
            var m = await db.Set<ClientMeeting>().FirstOrDefaultAsync(x => x.Id == id, ct);
            if (m is null) return ApiErrors.NotFound("Meeting");
            if (m.CreatedById != me.EmployeeId && !me.IsManagerOrAbove) return ApiErrors.Forbidden();
            db.Remove(m);
            audit.Log("Delete", "ClientMeeting", id);
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        });
    }

    private static void ApplyMeeting(ClientMeeting m, UpsertMeeting r)
    {
        m.ProjectId = r.ProjectId; m.Date = r.Date; m.StartTime = r.StartTime; m.EndTime = r.EndTime; m.Topic = r.Topic.Trim();
        m.ClientParticipants = Clean(r.ClientParticipants, 1000); m.SupplierParticipants = Clean(r.SupplierParticipants, 1000);
        m.JoinLink = Clean(r.JoinLink, 500); m.Status = r.Status; m.Minutes = Clean(r.Minutes, 4000);
    }

    private static async Task<IResult?> ValidateMeeting(UpsertMeeting r, HrmsDbContext db, CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(r.Topic) || r.Topic.Trim().Length < 3) return ApiErrors.Validation("topic", "Enter the meeting topic.");
        if (r.EndTime <= r.StartTime) return ApiErrors.Validation("endTime", "End time must be after start time.");
        if (r.ProjectId is { } p && !await db.Projects.AnyAsync(x => x.Id == p, ct)) return ApiErrors.Validation("projectId", "Unknown product.");
        if (!string.IsNullOrWhiteSpace(r.JoinLink)
            && !(Uri.TryCreate(r.JoinLink.Trim(), UriKind.Absolute, out var u) && (u.Scheme == Uri.UriSchemeHttps || u.Scheme == Uri.UriSchemeHttp)))
            return ApiErrors.Validation("joinLink", "Enter a valid http(s) link.");
        return null;
    }

    // ================================================================== DEMOS
    private static void MapDemos(IEndpointRouteBuilder app)
    {
        var g = app.MapGroup("/api/support/demos").WithTags("Support").RequireAuthorization();

        g.MapGet("/", async (string? search, DemoStage? stage, int? projectId, HrmsDbContext db, CurrentUser me, CancellationToken ct) =>
        {
            var q = db.Set<ProductDemo>().AsNoTracking().AsQueryable();
            if (!string.IsNullOrWhiteSpace(search))
                q = q.Where(d => d.Customer.Contains(search) || (d.ContactPerson != null && d.ContactPerson.Contains(search)) || (d.Requirements != null && d.Requirements.Contains(search)));
            if (stage is { } s) q = q.Where(d => d.Stage == s);
            if (projectId is { } pid) q = q.Where(d => d.ProjectId == pid);
            var rows = await q.OrderByDescending(d => d.DemoDate).Take(500).Select(d => new
            {
                d.Id, d.Customer, d.ContactPerson, d.ContactPhone, d.ContactEmail, d.ProjectId, Product = d.Project != null ? d.Project.Name : null,
                ProductColor = d.Project != null ? d.Project.Color : null, d.DemoDate, d.ConductedById,
                ConductedBy = d.ConductedBy != null ? d.ConductedBy.FirstName + " " + d.ConductedBy.LastName : null, d.AttendedBy, d.Requirements,
                d.ExpectedSegments, d.ExpectedRevenue, d.ExpectedGoLive, Stage = d.Stage.ToString(), d.Reference, d.Notes, d.CreatedById, d.UpdatedAt,
            }).ToListAsync(ct);
            return Results.Ok(rows.Select(d => new
            {
                d.Id, d.Customer, d.ContactPerson, d.ContactPhone, d.ContactEmail, d.ProjectId, d.Product, d.ProductColor, d.DemoDate, d.ConductedById,
                d.ConductedBy, d.AttendedBy, d.Requirements, d.ExpectedSegments, d.ExpectedRevenue, d.ExpectedGoLive, d.Stage, d.Reference, d.Notes, d.UpdatedAt,
                CanEdit = d.CreatedById == me.EmployeeId || d.ConductedById == me.EmployeeId || me.IsManagerOrAbove,
            }));
        });

        g.MapPost("/", async (UpsertDemo r, HrmsDbContext db, CurrentUser me, Audit audit, CancellationToken ct) =>
        {
            if (await ValidateDemo(r, db, ct) is { } err) return err;
            var d = new ProductDemo { Customer = "", CreatedById = me.EmployeeId };
            ApplyDemo(d, r);
            db.Add(d);
            if (d.ConductedById is { } c && c != me.EmployeeId) audit.Notify(c, "Demo assigned", $"{d.Customer} on {d.DemoDate:dd MMM}", "/support/demos");
            await db.SaveChangesAsync(ct);
            audit.Log("Create", "ProductDemo", d.Id, d.Customer);
            await db.SaveChangesAsync(ct);
            return Results.Created($"/api/support/demos/{d.Id}", new { d.Id });
        });

        g.MapPut("/{id:int}", async (int id, UpsertDemo r, HrmsDbContext db, CurrentUser me, Audit audit, CancellationToken ct) =>
        {
            var d = await db.Set<ProductDemo>().FirstOrDefaultAsync(x => x.Id == id, ct);
            if (d is null) return ApiErrors.NotFound("Demo");
            if (d.CreatedById != me.EmployeeId && d.ConductedById != me.EmployeeId && !me.IsManagerOrAbove) return ApiErrors.Forbidden();
            if (await ValidateDemo(r, db, ct) is { } err) return err;
            ApplyDemo(d, r);
            audit.Log("Update", "ProductDemo", id);
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        });

        g.MapPost("/{id:int}/stage", async (int id, SetStage r, HrmsDbContext db, CurrentUser me, Audit audit, CancellationToken ct) =>
        {
            var d = await db.Set<ProductDemo>().FirstOrDefaultAsync(x => x.Id == id, ct);
            if (d is null) return ApiErrors.NotFound("Demo");
            if (d.CreatedById != me.EmployeeId && d.ConductedById != me.EmployeeId && !me.IsManagerOrAbove) return ApiErrors.Forbidden();
            d.Stage = r.Stage; d.UpdatedAt = DateTime.UtcNow;
            audit.Log("Stage", "ProductDemo", id, r.Stage.ToString());
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        });

        g.MapDelete("/{id:int}", async (int id, HrmsDbContext db, CurrentUser me, Audit audit, CancellationToken ct) =>
        {
            var d = await db.Set<ProductDemo>().FirstOrDefaultAsync(x => x.Id == id, ct);
            if (d is null) return ApiErrors.NotFound("Demo");
            if (d.CreatedById != me.EmployeeId && !me.IsManagerOrAbove) return ApiErrors.Forbidden();
            db.Remove(d);
            audit.Log("Delete", "ProductDemo", id);
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        });
    }

    private static void ApplyDemo(ProductDemo d, UpsertDemo r)
    {
        d.Customer = r.Customer.Trim(); d.ContactPerson = Clean(r.ContactPerson, 150); d.ContactPhone = Clean(r.ContactPhone, 30);
        d.ContactEmail = Clean(r.ContactEmail, 200); d.ProjectId = r.ProjectId; d.DemoDate = r.DemoDate; d.ConductedById = r.ConductedById;
        d.AttendedBy = Clean(r.AttendedBy, 500); d.Requirements = Clean(r.Requirements, 4000); d.ExpectedSegments = Clean(r.ExpectedSegments, 500);
        d.ExpectedRevenue = r.ExpectedRevenue; d.ExpectedGoLive = r.ExpectedGoLive; d.Stage = r.Stage; d.Reference = Clean(r.Reference, 200);
        d.Notes = Clean(r.Notes, 4000); d.UpdatedAt = DateTime.UtcNow;
    }

    private static async Task<IResult?> ValidateDemo(UpsertDemo r, HrmsDbContext db, CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(r.Customer) || r.Customer.Trim().Length < 2) return ApiErrors.Validation("customer", "Enter the customer name.");
        if (r.ContactEmail is { Length: > 0 } em && !System.Net.Mail.MailAddress.TryCreate(em.Trim(), out _)) return ApiErrors.Validation("contactEmail", "Enter a valid email.");
        if (r.ExpectedRevenue is < 0) return ApiErrors.Validation("expectedRevenue", "Revenue can't be negative.");
        if (r.ProjectId is { } p && !await db.Projects.AnyAsync(x => x.Id == p, ct)) return ApiErrors.Validation("projectId", "Unknown product.");
        if (r.ConductedById is { } c && !await db.Employees.AnyAsync(e => e.Id == c, ct)) return ApiErrors.Validation("conductedById", "Unknown employee.");
        return null;
    }

    // ================================================================== HEALTH CHECKS
    private static void MapHealth(IEndpointRouteBuilder app)
    {
        var g = app.MapGroup("/api/support/health").WithTags("Support").RequireAuthorization();

        g.MapGet("/items", async (int? projectId, bool? all, HrmsDbContext db, CancellationToken ct) =>
        {
            var q = db.Set<HealthCheckItem>().AsNoTracking().Where(i => all == true || i.IsActive);
            if (projectId is { } pid) q = q.Where(i => i.ProjectId == pid);
            return Results.Ok(await q.OrderBy(i => i.ProjectId).ThenBy(i => i.SortOrder).Select(i => new
            {
                i.Id, i.ProjectId, Product = i.Project!.Name, Category = i.Category.ToString(), i.Feature, i.Scenario, i.SortOrder, i.IsActive,
            }).ToListAsync(ct));
        });

        g.MapPost("/items", async (UpsertHealthItem r, HrmsDbContext db, Audit audit, CancellationToken ct) =>
        {
            if (string.IsNullOrWhiteSpace(r.Feature)) return ApiErrors.Validation("feature", "Enter the page / feature.");
            if (!await db.Projects.AnyAsync(p => p.Id == r.ProjectId, ct)) return ApiErrors.Validation("projectId", "Pick a product.");
            var i = new HealthCheckItem { ProjectId = r.ProjectId, Category = r.Category, Feature = r.Feature.Trim(), Scenario = Clean(r.Scenario, 1000), SortOrder = r.SortOrder, IsActive = r.IsActive };
            db.Add(i);
            await db.SaveChangesAsync(ct);
            audit.Log("Create", "HealthCheckItem", i.Id, i.Feature);
            await db.SaveChangesAsync(ct);
            return Results.Created($"/api/support/health/items/{i.Id}", new { i.Id });
        }).RequireAuthorization(Policies.Manager);

        g.MapPut("/items/{id:int}", async (int id, UpsertHealthItem r, HrmsDbContext db, Audit audit, CancellationToken ct) =>
        {
            var i = await db.Set<HealthCheckItem>().FirstOrDefaultAsync(x => x.Id == id, ct);
            if (i is null) return ApiErrors.NotFound("Check item");
            if (string.IsNullOrWhiteSpace(r.Feature)) return ApiErrors.Validation("feature", "Enter the page / feature.");
            i.Category = r.Category; i.Feature = r.Feature.Trim(); i.Scenario = Clean(r.Scenario, 1000); i.SortOrder = r.SortOrder; i.IsActive = r.IsActive;
            audit.Log("Update", "HealthCheckItem", id);
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        }).RequireAuthorization(Policies.Manager);

        g.MapGet("/day", async (DateOnly? date, int? projectId, HrmsDbContext db, Clock clock, CancellationToken ct) =>
        {
            var d = date ?? clock.Today;
            var q = db.Set<HealthCheckItem>().AsNoTracking().Where(i => i.IsActive);
            if (projectId is { } pid) q = q.Where(i => i.ProjectId == pid);
            var items = await q.OrderBy(i => i.ProjectId).ThenBy(i => i.SortOrder).Select(i => new
            {
                i.Id, i.ProjectId, Product = i.Project!.Name, ProductColor = i.Project.Color, Category = i.Category.ToString(), i.Feature, i.Scenario,
            }).ToListAsync(ct);
            var ids = items.Select(i => i.Id).ToList();
            var runs = await db.Set<HealthCheckRun>().AsNoTracking().Where(r => r.Date == d && ids.Contains(r.ItemId))
                .Select(r => new { r.ItemId, Status = r.Status.ToString(), r.Remarks, CheckedBy = r.CheckedBy!.FirstName + " " + r.CheckedBy.LastName, r.CheckedAt }).ToListAsync(ct);
            return Results.Ok(new
            {
                date = d,
                items = items.Select(i =>
                {
                    var run = runs.FirstOrDefault(r => r.ItemId == i.Id);
                    return new { i.Id, i.ProjectId, i.Product, i.ProductColor, i.Category, i.Feature, i.Scenario, Status = run?.Status, run?.Remarks, run?.CheckedBy, run?.CheckedAt };
                }),
            });
        });

        g.MapPost("/runs", async (RecordRun r, HrmsDbContext db, CurrentUser me, Clock clock, CancellationToken ct) =>
        {
            if (r.Date > clock.Today) return ApiErrors.Validation("date", "Checks can't be recorded for a future date.");
            if (r.Date < clock.Today.AddDays(-30)) return ApiErrors.Validation("date", "Too far in the past.");
            if (r.Status == HealthCheckStatus.Issue && string.IsNullOrWhiteSpace(r.Remarks)) return ApiErrors.Validation("remarks", "Describe the issue.");
            if (!await db.Set<HealthCheckItem>().AnyAsync(i => i.Id == r.ItemId, ct)) return ApiErrors.NotFound("Check item");
            var run = await db.Set<HealthCheckRun>().FirstOrDefaultAsync(x => x.ItemId == r.ItemId && x.Date == r.Date, ct);
            if (run is null) { run = new HealthCheckRun { ItemId = r.ItemId, Date = r.Date }; db.Add(run); }
            run.Status = r.Status; run.Remarks = Clean(r.Remarks, 1000); run.CheckedById = me.EmployeeId; run.CheckedAt = DateTime.UtcNow;
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        });

        g.MapPost("/runs/mark-all", async (MarkAll r, HrmsDbContext db, CurrentUser me, Clock clock, CancellationToken ct) =>
        {
            if (r.Date > clock.Today || r.Date < clock.Today.AddDays(-30)) return ApiErrors.Validation("date", "Pick a date within the last 30 days.");
            if (r.Status == HealthCheckStatus.Issue) return ApiErrors.Validation("status", "Issues must be recorded one at a time with remarks.");
            var ids = await db.Set<HealthCheckItem>().Where(i => i.ProjectId == r.ProjectId && i.IsActive).Select(i => i.Id).ToListAsync(ct);
            var done = await db.Set<HealthCheckRun>().Where(x => x.Date == r.Date && ids.Contains(x.ItemId)).Select(x => x.ItemId).ToListAsync(ct);
            var now = DateTime.UtcNow;
            foreach (var id in ids.Except(done))
                db.Add(new HealthCheckRun { ItemId = id, Date = r.Date, Status = r.Status, CheckedById = me.EmployeeId, CheckedAt = now });
            await db.SaveChangesAsync(ct);
            return Results.Ok(new { marked = ids.Count - done.Count });
        });

        g.MapGet("/heatmap", async (int? projectId, int? days, HrmsDbContext db, Clock clock, CancellationToken ct) =>
        {
            var n = Math.Clamp(days ?? 30, 7, 90);
            var to = clock.Today;
            var from = to.AddDays(-(n - 1));
            var itemQ = db.Set<HealthCheckItem>().AsNoTracking().Where(i => i.IsActive);
            if (projectId is { } pid) itemQ = itemQ.Where(i => i.ProjectId == pid);
            var items = await itemQ.Select(i => new { i.Id, i.ProjectId }).ToListAsync(ct);
            var ids = items.Select(i => i.Id).ToList();
            var runs = await db.Set<HealthCheckRun>().AsNoTracking().Where(r => r.Date >= from && r.Date <= to && ids.Contains(r.ItemId))
                .Select(r => new { r.ItemId, r.Date, r.Status }).ToListAsync(ct);
            var projIds = items.Select(i => i.ProjectId).Distinct().ToList();
            var projects = await db.Projects.AsNoTracking().Where(p => projIds.Contains(p.Id)).Select(p => new { p.Id, p.Name, p.Code, p.Color }).ToListAsync(ct);
            var recentIssues = await db.Set<HealthCheckRun>().AsNoTracking().Where(r => r.Status == HealthCheckStatus.Issue && r.Date >= from && ids.Contains(r.ItemId))
                .OrderByDescending(r => r.Date).Take(15)
                .Select(r => new { r.Id, r.Date, r.Item!.Feature, Product = r.Item.Project!.Name, r.Remarks, CheckedBy = r.CheckedBy!.FirstName + " " + r.CheckedBy.LastName }).ToListAsync(ct);
            return Results.Ok(new
            {
                from, to,
                products = projects.Select(p =>
                {
                    var pItems = items.Where(i => i.ProjectId == p.Id).Select(i => i.Id).ToHashSet();
                    var pr = runs.Where(r => pItems.Contains(r.ItemId)).ToList();
                    return new
                    {
                        projectId = p.Id, name = p.Name, code = p.Code, color = p.Color, items = pItems.Count,
                        days = Enumerable.Range(0, n).Select(i => from.AddDays(i)).Select(d => new
                        {
                            date = d,
                            ok = pr.Count(r => r.Date == d && r.Status == HealthCheckStatus.OK),
                            issue = pr.Count(r => r.Date == d && r.Status == HealthCheckStatus.Issue),
                            skipped = pr.Count(r => r.Date == d && r.Status == HealthCheckStatus.Skipped),
                        }).ToList(),
                    };
                }).ToList(),
                recentIssues,
            });
        });
    }
}
