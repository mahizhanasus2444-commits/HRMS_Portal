using System.Linq.Expressions;
using Hrms.Api.Common;
using Hrms.Api.Data;
using Microsoft.EntityFrameworkCore;

namespace Hrms.Api.Features;

/// <summary>
/// "Work" module: internal helpdesk (/api/helpdesk), incident reports / RCA (/api/incidents), tasks (/api/tasks),
/// meeting notes (/api/meetings) and weekly reviews (/api/reviews).
/// </summary>
public static class WorkEndpoints
{
    /// <summary>Wires every endpoint group of the module.</summary>
    public static void MapWork(this WebApplication app)
    {
        app.MapHelpdesk();
        app.MapIncidents();
        app.MapTasks();
        app.MapMeetingNotes();
        app.MapWeeklyReviews();
    }

    // =================================================================================================
    // Shared helpers
    // =================================================================================================
    private static string? Clean(string? s, int max = 4000)
    {
        if (string.IsNullOrWhiteSpace(s)) return null;
        var t = s.Trim();
        return t.Length > max ? t[..max] : t;
    }

    /// <summary>Saves a new row with a unique temporary ref, then stamps the final "PREFIX-0001" ref derived from its identity.</summary>
    private static async Task StampRefAsync(HrmsDbContext db, Action<string> set, Func<int> id, string prefix, int digits, CancellationToken ct)
    {
        await db.SaveChangesAsync(ct);
        set($"{prefix}-{id().ToString().PadLeft(digits, '0')}");
        await db.SaveChangesAsync(ct);
    }

    private static string TempRef() => "T" + Guid.NewGuid().ToString("N")[..15];

    private static async Task<Dictionary<int, string>> NamesAsync(HrmsDbContext db, IEnumerable<int> ids, CancellationToken ct)
    {
        var list = ids.Distinct().ToList();
        return await db.Employees.AsNoTracking().Where(e => list.Contains(e.Id)).ToDictionaryAsync(e => e.Id, e => e.FirstName + " " + e.LastName, ct);
    }

    // =================================================================================================
    // Helpdesk
    // =================================================================================================
    public record HdCategory(string Name, HdTeam Team, string[] Problems);

    public static readonly HdCategory[] HdCatalog =
    [
        new("Hardware", HdTeam.Infra, ["CPU", "Keyboard", "Monitor", "Mouse", "Power/Restart"]),
        new("Network", HdTeam.Infra, ["Internet slow", "LAN", "URL blocked", "Server connectivity"]),
        new("Software", HdTeam.Application, ["Windows", "Visual Studio", "SQL Server", "Browser", "Source control", "IIS"]),
        new("Access", HdTeam.Application, ["Software install", "Rights/permission", "Email"]),
        new("HR", HdTeam.HR, ["Payslip query", "Leave balance query", "Letter request"]),
        new("Admin", HdTeam.Admin, ["ID card", "Stationery", "Courier/Travel"]),
        new("Facilities", HdTeam.Facilities, ["Seating", "AC/Electrical", "Housekeeping"]),
    ];

    public record CreateTicket(HdTicketType Type, string Category, string ProblemType, string Title, string Description, HdPriority Priority, DateOnly? IssueSince);
    public record TicketComment(string Text);
    public record TicketStatusChange(HdStatus Status, string? Note);
    public record TicketAssign(int? AssigneeId, string? Note);
    public record TicketPriority(HdPriority Priority);
    public record TicketRate(int Rating, string? Comment);
    public record BulkClose(int[] Ids, string? Note);

    private static bool IsActive(HdStatus s) => s is HdStatus.Open or HdStatus.InProgress or HdStatus.OnHold;

    private static Expression<Func<HdTicket, HdTicketRow>> TicketRowProjection(DateTime now) => t => new HdTicketRow(
        t.Id, t.RefNo, t.Type, t.Team, t.Category, t.ProblemType, t.Title, t.Priority, t.Status,
        t.RaisedById, t.RaisedBy!.FirstName + " " + t.RaisedBy.LastName, t.RaisedBy.Department!.Name,
        t.AssignedToId, t.AssignedTo != null ? t.AssignedTo.FirstName + " " + t.AssignedTo.LastName : null,
        t.SlaDueAt, (t.ResolvedAt ?? now) > t.SlaDueAt, t.ResolvedAt, t.Rating, t.CreatedAt, t.UpdatedAt,
        t.Events.Count(e => e.Kind == HdEventKind.Comment));

    public record HdTicketRow(int Id, string RefNo, HdTicketType Type, HdTeam Team, string Category, string ProblemType, string Title,
        HdPriority Priority, HdStatus Status, int RaisedById, string RaisedBy, string RaisedByDepartment, int? AssignedToId, string? AssignedTo,
        DateTime SlaDueAt, bool Breached, DateTime? ResolvedAt, int? Rating, DateTime CreatedAt, DateTime UpdatedAt, int Comments);

    public static void MapHelpdesk(this WebApplication app)
    {
        var g = app.MapGroup("/api/helpdesk").WithTags("Helpdesk").RequireAuthorization();

        g.MapGet("/catalog", () => Results.Ok(new
        {
            categories = HdCatalog.Select(c => new { c.Name, c.Team, c.Problems }),
            teams = Enum.GetNames<HdTeam>(),
            priorities = Enum.GetValues<HdPriority>().Select(p => new { name = p.ToString(), slaHours = HdTicket.SlaHours(p) }),
            statuses = Enum.GetNames<HdStatus>(),
        }));

        // scope = mine (raised by me) | assigned (assigned to me) | all (HR/Admin queue)
        g.MapGet("/tickets", async (string? scope, HdTeam? team, string? status, HdPriority? priority, int? assigneeId, bool? breached,
            string? category, string? q, int? page, int? pageSize, HrmsDbContext db, CurrentUser me, CancellationToken ct) =>
        {
            var now = DateTime.UtcNow;
            var query = db.Set<HdTicket>().AsNoTracking();
            switch (scope)
            {
                case "all":
                    if (!me.IsHr) return ApiErrors.Forbidden("Only HR / Admin can see the full queue.");
                    break;
                case "assigned": query = query.Where(t => t.AssignedToId == me.EmployeeId); break;
                default: query = query.Where(t => t.RaisedById == me.EmployeeId); break;
            }
            if (team is not null) query = query.Where(t => t.Team == team);
            if (status == "active") query = query.Where(t => t.Status == HdStatus.Open || t.Status == HdStatus.InProgress || t.Status == HdStatus.OnHold);
            else if (status == "resolved") query = query.Where(t => t.Status == HdStatus.Fixed || t.Status == HdStatus.Closed || t.Status == HdStatus.Invalid);
            else if (Enum.TryParse<HdStatus>(status, true, out var st)) query = query.Where(t => t.Status == st);
            if (priority is not null) query = query.Where(t => t.Priority == priority);
            if (assigneeId == 0) query = query.Where(t => t.AssignedToId == null);
            else if (assigneeId is not null) query = query.Where(t => t.AssignedToId == assigneeId);
            if (breached == true) query = query.Where(t => (t.ResolvedAt ?? now) > t.SlaDueAt);
            if (!string.IsNullOrWhiteSpace(category)) query = query.Where(t => t.Category == category);
            if (!string.IsNullOrWhiteSpace(q))
            {
                var s = q.Trim();
                query = query.Where(t => t.Title.Contains(s) || t.RefNo.Contains(s) || t.ProblemType.Contains(s)
                                         || (t.RaisedBy!.FirstName + " " + t.RaisedBy.LastName).Contains(s));
            }
            var p = Math.Max(1, page ?? 1);
            var size = Math.Clamp(pageSize ?? 25, 5, 200);
            var total = await query.CountAsync(ct);
            var items = await query.OrderBy(t => t.Status == HdStatus.Closed || t.Status == HdStatus.Invalid || t.Status == HdStatus.Fixed)
                .ThenByDescending(t => t.Priority).ThenByDescending(t => t.CreatedAt)
                .Skip((p - 1) * size).Take(size).Select(TicketRowProjection(now)).ToListAsync(ct);
            return Results.Ok(new Paged<HdTicketRow>(items, total, p, size));
        });

        g.MapGet("/tickets/{id:int}", async (int id, HrmsDbContext db, CurrentUser me, CancellationToken ct) =>
        {
            var now = DateTime.UtcNow;
            var row = await db.Set<HdTicket>().AsNoTracking().Where(t => t.Id == id).Select(TicketRowProjection(now)).FirstOrDefaultAsync(ct);
            if (row is null) return ApiErrors.NotFound("Ticket");
            if (!me.IsHr && row.RaisedById != me.EmployeeId && row.AssignedToId != me.EmployeeId) return ApiErrors.Forbidden();
            var extra = await db.Set<HdTicket>().AsNoTracking().Where(t => t.Id == id)
                .Select(t => new { t.Description, t.IssueSince, t.ResolutionNote, t.RatingComment, t.ClosedAt, RaisedByEmail = t.RaisedBy!.Email })
                .FirstAsync(ct);
            var events = await db.Set<HdTicketEvent>().AsNoTracking().Where(e => e.TicketId == id).OrderBy(e => e.At)
                .Select(e => new
                {
                    e.Id, e.Kind, e.FromStatus, e.ToStatus, e.Text, e.At, e.ActorId,
                    Actor = e.Actor != null ? e.Actor.FirstName + " " + e.Actor.LastName : "System"
                }).ToListAsync(ct);
            var isAgent = me.IsHr || row.AssignedToId == me.EmployeeId;
            return Results.Ok(new
            {
                ticket = row, extra.Description, extra.IssueSince, extra.ResolutionNote, extra.RatingComment, extra.ClosedAt, extra.RaisedByEmail,
                slaHours = HdTicket.SlaHours(row.Priority), events,
                can = new
                {
                    manage = isAgent,
                    assign = me.IsHr,
                    rate = row.RaisedById == me.EmployeeId && row.Status is HdStatus.Fixed or HdStatus.Closed,
                    close = row.RaisedById == me.EmployeeId && row.Status == HdStatus.Fixed,
                    reopen = row.RaisedById == me.EmployeeId && row.Status is HdStatus.Fixed or HdStatus.Closed or HdStatus.Invalid,
                }
            });
        });

        g.MapPost("/tickets", async (CreateTicket r, HrmsDbContext db, CurrentUser me, Clock clock, Audit audit, CancellationToken ct) =>
        {
            var cat = HdCatalog.FirstOrDefault(c => c.Name.Equals(r.Category, StringComparison.OrdinalIgnoreCase));
            if (cat is null) return ApiErrors.Validation("category", "Choose a category.");
            var problem = cat.Problems.FirstOrDefault(p => p.Equals(r.ProblemType, StringComparison.OrdinalIgnoreCase));
            if (problem is null) return ApiErrors.Validation("problemType", "Choose a problem type.");
            var title = Clean(r.Title, 200);
            if (title is null || title.Length < 5) return ApiErrors.Validation("title", "Give the ticket a short title (5+ characters).");
            var desc = Clean(r.Description);
            if (desc is null || desc.Length < 10) return ApiErrors.Validation("description", "Describe the issue in a little more detail.");
            if (r.IssueSince is { } since && since > clock.Today) return ApiErrors.Validation("issueSince", "Cannot be in the future.");

            var now = DateTime.UtcNow;
            var t = new HdTicket
            {
                RefNo = TempRef(), Type = r.Type, Team = cat.Team, Category = cat.Name, ProblemType = problem, Title = title, Description = desc,
                Priority = r.Priority, IssueSince = r.IssueSince, RaisedById = me.EmployeeId, Status = HdStatus.Open,
                SlaDueAt = now.AddHours(HdTicket.SlaHours(r.Priority)), CreatedAt = now, UpdatedAt = now
            };
            t.Events.Add(new HdTicketEvent { ActorId = me.EmployeeId, Kind = HdEventKind.Created, ToStatus = HdStatus.Open, Text = $"Ticket raised ({r.Priority} priority)", At = now });
            db.Add(t);
            await StampRefAsync(db, v => t.RefNo = v, () => t.Id, "TKT", 5, ct);

            // Let the service desk (HR / Admin) know about high-urgency tickets.
            if (r.Priority >= HdPriority.High)
            {
                var agents = await db.Users.AsNoTracking().Where(u => u.IsActive && (u.Role == Role.HR || u.Role == Role.Admin) && u.EmployeeId != me.EmployeeId)
                    .Select(u => u.EmployeeId).ToListAsync(ct);
                foreach (var a in agents) audit.Notify(a, $"{r.Priority} ticket {t.RefNo}", $"{cat.Name} · {problem}: {title}", "/helpdesk/queue");
            }
            audit.Log("Create", "HelpdeskTicket", t.Id, $"{t.RefNo} {title}");
            await db.SaveChangesAsync(ct);
            return Results.Created($"/api/helpdesk/tickets/{t.Id}", new { t.Id, t.RefNo });
        });

        g.MapPost("/tickets/{id:int}/comments", async (int id, TicketComment r, HrmsDbContext db, CurrentUser me, Audit audit, CancellationToken ct) =>
        {
            var t = await db.Set<HdTicket>().FirstOrDefaultAsync(x => x.Id == id, ct);
            if (t is null) return ApiErrors.NotFound("Ticket");
            if (!me.IsHr && t.RaisedById != me.EmployeeId && t.AssignedToId != me.EmployeeId) return ApiErrors.Forbidden();
            var text = Clean(r.Text, 4000);
            if (text is null) return ApiErrors.Validation("text", "Write a comment.");
            db.Add(new HdTicketEvent { TicketId = id, ActorId = me.EmployeeId, Kind = HdEventKind.Comment, Text = text });
            t.UpdatedAt = DateTime.UtcNow;
            NotifyTicketParties(audit, t, me.EmployeeId, $"New comment on {t.RefNo}", text.Length > 140 ? text[..140] + "…" : text);
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        });

        g.MapPost("/tickets/{id:int}/status", async (int id, TicketStatusChange r, HrmsDbContext db, CurrentUser me, Audit audit, CancellationToken ct) =>
        {
            var t = await db.Set<HdTicket>().FirstOrDefaultAsync(x => x.Id == id, ct);
            if (t is null) return ApiErrors.NotFound("Ticket");
            var isAgent = me.IsHr || t.AssignedToId == me.EmployeeId;
            var isRequester = t.RaisedById == me.EmployeeId;
            if (!isAgent)
            {
                // The requester may confirm a fix (close) or reopen a resolved ticket — nothing else.
                var allowed = isRequester && ((r.Status == HdStatus.Closed && t.Status == HdStatus.Fixed)
                                              || (r.Status == HdStatus.Open && t.Status is HdStatus.Fixed or HdStatus.Closed or HdStatus.Invalid));
                if (!allowed) return ApiErrors.Forbidden("You cannot change this ticket's status.");
            }
            if (t.Status == r.Status) return ApiErrors.Problem("The ticket already has that status.", 409);
            var note = Clean(r.Note, 2000);
            if (r.Status is HdStatus.Fixed or HdStatus.Invalid && note is null) return ApiErrors.Validation("note", "Add a resolution note.");
            if (r.Status == HdStatus.Open && !IsActive(t.Status) && note is null) return ApiErrors.Validation("note", "Say why the ticket is being reopened.");
            ApplyStatus(db, t, r.Status, note, me.EmployeeId);
            NotifyTicketParties(audit, t, me.EmployeeId, $"{t.RefNo} is now {Humanize(r.Status)}", note ?? t.Title);
            audit.Log("Status", "HelpdeskTicket", id, $"{r.Status} {note}");
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        });

        g.MapPost("/tickets/{id:int}/assign", async (int id, TicketAssign r, HrmsDbContext db, CurrentUser me, Audit audit, CancellationToken ct) =>
        {
            var t = await db.Set<HdTicket>().FirstOrDefaultAsync(x => x.Id == id, ct);
            if (t is null) return ApiErrors.NotFound("Ticket");
            string? name = null;
            if (r.AssigneeId is { } aid)
            {
                name = await db.Employees.Where(e => e.Id == aid && e.Status != EmployeeStatus.Exited).Select(e => e.FirstName + " " + e.LastName).FirstOrDefaultAsync(ct);
                if (name is null) return ApiErrors.Validation("assigneeId", "Choose an active employee.");
            }
            t.AssignedToId = r.AssigneeId;
            t.UpdatedAt = DateTime.UtcNow;
            db.Add(new HdTicketEvent { TicketId = id, ActorId = me.EmployeeId, Kind = HdEventKind.Assigned, Text = name is null ? "Unassigned" : $"Assigned to {name}" + (Clean(r.Note) is { } n ? $" — {n}" : "") });
            if (t.Status == HdStatus.Open && r.AssigneeId is not null) ApplyStatus(db, t, HdStatus.InProgress, null, me.EmployeeId);
            if (r.AssigneeId is { } who && who != me.EmployeeId) audit.Notify(who, $"Ticket {t.RefNo} assigned to you", t.Title, "/helpdesk?tab=assigned&ticket=" + id);
            audit.Log("Assign", "HelpdeskTicket", id, name ?? "unassigned");
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        }).RequireAuthorization(Policies.Hr);

        g.MapPost("/tickets/{id:int}/priority", async (int id, TicketPriority r, HrmsDbContext db, CurrentUser me, Audit audit, CancellationToken ct) =>
        {
            var t = await db.Set<HdTicket>().FirstOrDefaultAsync(x => x.Id == id, ct);
            if (t is null) return ApiErrors.NotFound("Ticket");
            if (!me.IsHr && t.AssignedToId != me.EmployeeId) return ApiErrors.Forbidden();
            if (t.Priority == r.Priority) return Results.NoContent();
            db.Add(new HdTicketEvent { TicketId = id, ActorId = me.EmployeeId, Kind = HdEventKind.PriorityChange, Text = $"Priority {t.Priority} → {r.Priority}" });
            t.Priority = r.Priority;
            t.SlaDueAt = t.CreatedAt.AddHours(HdTicket.SlaHours(r.Priority));
            t.UpdatedAt = DateTime.UtcNow;
            audit.Log("Priority", "HelpdeskTicket", id, r.Priority.ToString());
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        });

        g.MapPost("/tickets/{id:int}/rate", async (int id, TicketRate r, HrmsDbContext db, CurrentUser me, Audit audit, CancellationToken ct) =>
        {
            var t = await db.Set<HdTicket>().FirstOrDefaultAsync(x => x.Id == id, ct);
            if (t is null) return ApiErrors.NotFound("Ticket");
            if (t.RaisedById != me.EmployeeId) return ApiErrors.Forbidden("Only the requester can rate a ticket.");
            if (t.Status is not (HdStatus.Fixed or HdStatus.Closed)) return ApiErrors.Problem("You can rate a ticket once it is fixed.", 409);
            if (r.Rating is < 1 or > 5) return ApiErrors.Validation("rating", "Rate between 1 and 5 stars.");
            t.Rating = r.Rating;
            t.RatingComment = Clean(r.Comment, 1000);
            t.UpdatedAt = DateTime.UtcNow;
            db.Add(new HdTicketEvent { TicketId = id, ActorId = me.EmployeeId, Kind = HdEventKind.Rated, Text = $"Rated {r.Rating}/5" + (t.RatingComment is { } c ? $" — {c}" : "") });
            if (t.Status == HdStatus.Fixed) ApplyStatus(db, t, HdStatus.Closed, "Closed by requester after rating.", me.EmployeeId);
            if (t.AssignedToId is { } a) audit.Notify(a, $"{t.RefNo} rated {r.Rating}/5", t.Title, "/helpdesk/queue");
            audit.Log("Rate", "HelpdeskTicket", id, r.Rating.ToString());
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        });

        g.MapPost("/tickets/bulk-close", async (BulkClose r, HrmsDbContext db, CurrentUser me, Audit audit, CancellationToken ct) =>
        {
            if (r.Ids is null || r.Ids.Length == 0) return ApiErrors.Validation("ids", "Select at least one ticket.");
            if (r.Ids.Length > 200) return ApiErrors.Validation("ids", "Close at most 200 tickets at a time.");
            var note = Clean(r.Note, 2000) ?? "Closed in bulk by the service desk.";
            var tickets = await db.Set<HdTicket>().Where(t => r.Ids.Contains(t.Id) && t.Status != HdStatus.Closed).ToListAsync(ct);
            foreach (var t in tickets)
            {
                ApplyStatus(db, t, HdStatus.Closed, note, me.EmployeeId);
                audit.Notify(t.RaisedById, $"{t.RefNo} closed", note, "/helpdesk?ticket=" + t.Id);
            }
            audit.Log("BulkClose", "HelpdeskTicket", null, string.Join(",", tickets.Select(t => t.RefNo)));
            await db.SaveChangesAsync(ct);
            return Results.Ok(new { closed = tickets.Count });
        }).RequireAuthorization(Policies.Hr);

        g.MapGet("/agents", async (HrmsDbContext db, CancellationToken ct) =>
        {
            var hr = await db.Users.AsNoTracking().Where(u => u.IsActive && (u.Role == Role.HR || u.Role == Role.Admin)).Select(u => u.EmployeeId).ToListAsync(ct);
            var assigned = await db.Set<HdTicket>().AsNoTracking().Where(t => t.AssignedToId != null).Select(t => t.AssignedToId!.Value).Distinct().ToListAsync(ct);
            var ids = hr.Concat(assigned).Distinct().ToList();
            var people = await db.Employees.AsNoTracking().Where(e => ids.Contains(e.Id))
                .Select(e => new { e.Id, Name = e.FirstName + " " + e.LastName, Designation = e.Designation!.Title }).OrderBy(e => e.Name).ToListAsync(ct);
            var load = await db.Set<HdTicket>().AsNoTracking()
                .Where(t => t.AssignedToId != null && (t.Status == HdStatus.Open || t.Status == HdStatus.InProgress || t.Status == HdStatus.OnHold))
                .GroupBy(t => t.AssignedToId!.Value).Select(x => new { x.Key, Count = x.Count() }).ToDictionaryAsync(x => x.Key, x => x.Count, ct);
            return Results.Ok(people.Select(p => new { p.Id, p.Name, p.Designation, isServiceDesk = hr.Contains(p.Id), openTickets = load.GetValueOrDefault(p.Id) }));
        }).RequireAuthorization(Policies.Hr);

        g.MapGet("/stats", async (int? days, HrmsDbContext db, Clock clock, CancellationToken ct) =>
        {
            var span = Math.Clamp(days ?? 60, 7, 365);
            var since = DateTime.UtcNow.AddDays(-span);
            var now = DateTime.UtcNow;
            var rows = await db.Set<HdTicket>().AsNoTracking().Where(t => t.CreatedAt >= since || t.Status == HdStatus.Open || t.Status == HdStatus.InProgress || t.Status == HdStatus.OnHold)
                .Select(t => new { t.Team, t.Category, t.Status, t.Priority, t.CreatedAt, t.ResolvedAt, t.SlaDueAt, t.Rating, t.AssignedToId }).ToListAsync(ct);
            var active = rows.Where(r => IsActive(r.Status)).ToList();
            var resolved = rows.Where(r => r.ResolvedAt is not null && r.ResolvedAt >= since).ToList();
            var rated = rows.Where(r => r.Rating is not null && r.CreatedAt >= since).ToList();
            var inPeriod = rows.Where(r => r.CreatedAt >= since).ToList();
            var today = clock.Today;
            var weekStart = Clock.WeekStart(today);
            var trend = Enumerable.Range(0, 8).Select(i => weekStart.AddDays(-7 * (7 - i))).Select(ws =>
            {
                var from = clock.ToUtc(ws, TimeOnly.MinValue);
                var to = clock.ToUtc(ws.AddDays(7), TimeOnly.MinValue);
                return new
                {
                    week = ws,
                    created = rows.Count(r => r.CreatedAt >= from && r.CreatedAt < to),
                    resolved = rows.Count(r => r.ResolvedAt >= from && r.ResolvedAt < to),
                };
            });
            return Results.Ok(new
            {
                days = span,
                open = active.Count,
                unassigned = active.Count(r => r.AssignedToId is null),
                breached = active.Count(r => now > r.SlaDueAt),
                critical = active.Count(r => r.Priority == HdPriority.Critical),
                raised = inPeriod.Count,
                resolved = resolved.Count,
                slaMetPct = resolved.Count == 0 ? (double?)null : Math.Round(100.0 * resolved.Count(r => r.ResolvedAt <= r.SlaDueAt) / resolved.Count, 1),
                avgResolutionHours = resolved.Count == 0 ? (double?)null : Math.Round(resolved.Average(r => (r.ResolvedAt!.Value - r.CreatedAt).TotalHours), 1),
                csat = rated.Count == 0 ? (double?)null : Math.Round(rated.Average(r => r.Rating!.Value), 2),
                ratings = rated.Count,
                byTeam = Enum.GetValues<HdTeam>().Select(tm => new
                {
                    team = tm,
                    open = active.Count(r => r.Team == tm),
                    breached = active.Count(r => r.Team == tm && now > r.SlaDueAt),
                    total = inPeriod.Count(r => r.Team == tm),
                }),
                byCategory = inPeriod.GroupBy(r => r.Category).Select(x => new { category = x.Key, count = x.Count(), open = x.Count(r => IsActive(r.Status)) })
                    .OrderByDescending(x => x.count),
                byStatus = Enum.GetValues<HdStatus>().Select(s => new { status = s, count = inPeriod.Count(r => r.Status == s) }),
                byPriority = Enum.GetValues<HdPriority>().Select(p => new { priority = p, open = active.Count(r => r.Priority == p) }),
                trend,
            });
        }).RequireAuthorization(Policies.Hr);
    }

    private static string Humanize(HdStatus s) => s switch { HdStatus.InProgress => "In progress", HdStatus.OnHold => "On hold", _ => s.ToString() };

    private static void ApplyStatus(HrmsDbContext db, HdTicket t, HdStatus to, string? note, int actorId)
    {
        var now = DateTime.UtcNow;
        db.Add(new HdTicketEvent { TicketId = t.Id, Ticket = t.Id == 0 ? t : null, ActorId = actorId, Kind = HdEventKind.StatusChange, FromStatus = t.Status, ToStatus = to, Text = note, At = now });
        if (to is HdStatus.Fixed or HdStatus.Invalid or HdStatus.Closed)
        {
            t.ResolvedAt ??= now;
            if (to is HdStatus.Fixed or HdStatus.Invalid && note is not null) t.ResolutionNote = note;
            if (to == HdStatus.Closed) t.ClosedAt = now;
        }
        else
        {
            t.ResolvedAt = null;
            t.ClosedAt = null;
        }
        t.Status = to;
        t.UpdatedAt = now;
    }

    private static void NotifyTicketParties(Audit audit, HdTicket t, int actorId, string title, string message)
    {
        if (t.RaisedById != actorId) audit.Notify(t.RaisedById, title, message, "/helpdesk?ticket=" + t.Id);
        if (t.AssignedToId is { } a && a != actorId) audit.Notify(a, title, message, "/helpdesk?tab=assigned&ticket=" + t.Id);
    }

    // =================================================================================================
    // Incident reports (RCA)
    // =================================================================================================
    public record UpsertIncident(
        int ProjectId, DateTime? IssueFrom, DateTime? ImpactFrom, DateTime? ImpactTo, string? ReportedBy, DateTime? ReportedAt,
        string Title, string? Details, string? ImpactBrief, RcaSeverity Severity, string? CommercialImpact, string? Analysis, string? RootCause,
        string? Solution, string? CorrectiveAction, string? Observation, string? Learnings, string? Conclusion, int? PreparedById, RcaStatus Status);

    public static void MapIncidents(this WebApplication app)
    {
        var g = app.MapGroup("/api/incidents").WithTags("Incidents").RequireAuthorization();

        g.MapGet("/", async (int? projectId, RcaSeverity? severity, RcaStatus? status, DateOnly? from, DateOnly? to, string? q, int? page, int? pageSize,
            HrmsDbContext db, Clock clock, CurrentUser me, CancellationToken ct) =>
        {
            var query = db.Set<IncidentReport>().AsNoTracking();
            if (projectId is not null) query = query.Where(i => i.ProjectId == projectId);
            if (severity is not null) query = query.Where(i => i.Severity == severity);
            if (status is not null) query = query.Where(i => i.Status == status);
            if (from is { } f) { var fu = clock.ToUtc(f, TimeOnly.MinValue); query = query.Where(i => (i.ImpactFrom ?? i.CreatedAt) >= fu); }
            if (to is { } t) { var tu = clock.ToUtc(t.AddDays(1), TimeOnly.MinValue); query = query.Where(i => (i.ImpactFrom ?? i.CreatedAt) < tu); }
            if (!string.IsNullOrWhiteSpace(q)) { var s = q.Trim(); query = query.Where(i => i.Title.Contains(s) || i.RefNo.Contains(s) || (i.RootCause != null && i.RootCause.Contains(s))); }

            var counts = await query.GroupBy(i => 1).Select(x => new
            {
                total = x.Count(),
                high = x.Count(i => i.Severity == RcaSeverity.High),
                open = x.Count(i => i.Status == RcaStatus.YetToConclude),
                resolved = x.Count(i => i.Status == RcaStatus.Resolved),
                closed = x.Count(i => i.Status == RcaStatus.Closed),
            }).FirstOrDefaultAsync(ct);
            var p = Math.Max(1, page ?? 1);
            var size = Math.Clamp(pageSize ?? 20, 5, 100);
            var items = await query.OrderByDescending(i => i.ImpactFrom ?? i.CreatedAt).Skip((p - 1) * size).Take(size).Select(i => new
            {
                i.Id, i.RefNo, i.ProjectId, Project = i.Project!.Name, ProjectCode = i.Project.Code, ProjectColor = i.Project.Color,
                i.Title, i.Severity, i.Status, i.IssueFrom, i.ImpactFrom, i.ImpactTo, i.ReportedBy, i.ReportedAt,
                PreparedBy = i.PreparedBy != null ? i.PreparedBy.FirstName + " " + i.PreparedBy.LastName : null, i.PreparedById,
                HasRootCause = i.RootCause != null, i.CreatedAt, i.UpdatedAt
            }).ToListAsync(ct);
            return Results.Ok(new
            {
                items, total = counts?.total ?? 0, page = p, pageSize = size,
                summary = new { total = counts?.total ?? 0, high = counts?.high ?? 0, open = counts?.open ?? 0, resolved = counts?.resolved ?? 0, closed = counts?.closed ?? 0 },
                canEdit = me.IsManagerOrAbove,
            });
        });

        g.MapGet("/{id:int}", async (int id, HrmsDbContext db, CurrentUser me, CancellationToken ct) =>
        {
            var i = await db.Set<IncidentReport>().AsNoTracking().Where(x => x.Id == id).Select(i => new
            {
                i.Id, i.RefNo, i.ProjectId, Project = i.Project!.Name, ProjectCode = i.Project.Code, ProjectColor = i.Project.Color, ProjectClient = i.Project.Client,
                i.IssueFrom, i.ImpactFrom, i.ImpactTo, i.ReportedBy, i.ReportedAt, i.Title, i.Details, i.ImpactBrief, i.Severity, i.CommercialImpact,
                i.Analysis, i.RootCause, i.Solution, i.CorrectiveAction, i.Observation, i.Learnings, i.Conclusion, i.PreparedById,
                PreparedBy = i.PreparedBy != null ? i.PreparedBy.FirstName + " " + i.PreparedBy.LastName : null,
                PreparedByDesignation = i.PreparedBy != null ? i.PreparedBy.Designation!.Title : null,
                i.Status, i.CreatedById, CreatedBy = i.CreatedBy!.FirstName + " " + i.CreatedBy.LastName, i.CreatedAt, i.UpdatedAt,
            }).FirstOrDefaultAsync(ct);
            return i is null ? ApiErrors.NotFound("Incident report") : Results.Ok(new { report = i, canEdit = me.IsManagerOrAbove });
        });

        g.MapPost("/", async (UpsertIncident r, HrmsDbContext db, CurrentUser me, Audit audit, CancellationToken ct) =>
        {
            if (await ValidateIncidentAsync(r, db, ct) is { } err) return err;
            var i = new IncidentReport { RefNo = TempRef(), Title = "", CreatedById = me.EmployeeId };
            ApplyIncident(i, r);
            db.Add(i);
            await StampRefAsync(db, v => i.RefNo = v, () => i.Id, "IR", 4, ct);
            audit.Log("Create", "IncidentReport", i.Id, $"{i.RefNo} {i.Title}");
            if (i.PreparedById is { } pid && pid != me.EmployeeId) audit.Notify(pid, $"Incident report {i.RefNo}", $"You are listed as preparer of \"{i.Title}\".", "/incidents?id=" + i.Id);
            await db.SaveChangesAsync(ct);
            return Results.Created($"/api/incidents/{i.Id}", new { i.Id, i.RefNo });
        }).RequireAuthorization(Policies.Manager);

        g.MapPut("/{id:int}", async (int id, UpsertIncident r, HrmsDbContext db, Audit audit, CancellationToken ct) =>
        {
            var i = await db.Set<IncidentReport>().FirstOrDefaultAsync(x => x.Id == id, ct);
            if (i is null) return ApiErrors.NotFound("Incident report");
            if (await ValidateIncidentAsync(r, db, ct) is { } err) return err;
            var before = i.Status;
            ApplyIncident(i, r);
            i.UpdatedAt = DateTime.UtcNow;
            audit.Log("Update", "IncidentReport", id, before != i.Status ? $"{before} → {i.Status}" : null);
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        }).RequireAuthorization(Policies.Manager);

        g.MapDelete("/{id:int}", async (int id, HrmsDbContext db, Audit audit, CancellationToken ct) =>
        {
            var i = await db.Set<IncidentReport>().FirstOrDefaultAsync(x => x.Id == id, ct);
            if (i is null) return ApiErrors.NotFound("Incident report");
            db.Remove(i);
            audit.Log("Delete", "IncidentReport", id, i.RefNo);
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        }).RequireAuthorization(Policies.Hr);
    }

    private static async Task<IResult?> ValidateIncidentAsync(UpsertIncident r, HrmsDbContext db, CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(r.Title) || r.Title.Trim().Length < 5) return ApiErrors.Validation("title", "Give a short incident brief (5+ characters).");
        if (!await db.Projects.AnyAsync(p => p.Id == r.ProjectId, ct)) return ApiErrors.Validation("projectId", "Choose the affected product.");
        if (r.ImpactFrom is { } f && r.ImpactTo is { } t && t < f) return ApiErrors.Validation("impactTo", "Impact end must be after impact start.");
        if (r.PreparedById is { } pid && !await db.Employees.AnyAsync(e => e.Id == pid, ct)) return ApiErrors.Validation("preparedById", "Choose a valid employee.");
        if (r.Status != RcaStatus.YetToConclude && string.IsNullOrWhiteSpace(r.RootCause))
            return ApiErrors.Validation("rootCause", "Record the root cause before marking the incident resolved or closed.");
        return null;
    }

    private static void ApplyIncident(IncidentReport i, UpsertIncident r)
    {
        i.ProjectId = r.ProjectId; i.IssueFrom = r.IssueFrom; i.ImpactFrom = r.ImpactFrom; i.ImpactTo = r.ImpactTo;
        i.ReportedBy = Clean(r.ReportedBy, 200); i.ReportedAt = r.ReportedAt; i.Title = Clean(r.Title, 300)!;
        i.Details = Clean(r.Details); i.ImpactBrief = Clean(r.ImpactBrief); i.Severity = r.Severity; i.CommercialImpact = Clean(r.CommercialImpact);
        i.Analysis = Clean(r.Analysis); i.RootCause = Clean(r.RootCause); i.Solution = Clean(r.Solution); i.CorrectiveAction = Clean(r.CorrectiveAction);
        i.Observation = Clean(r.Observation); i.Learnings = Clean(r.Learnings); i.Conclusion = Clean(r.Conclusion); i.PreparedById = r.PreparedById; i.Status = r.Status;
    }

    // =================================================================================================
    // Tasks (TMS)
    // =================================================================================================
    public record UpsertTask(int ProjectId, WorkTaskCategory Category, string Title, string? Details, int? AssigneeId, DateOnly? StartDate, DateOnly? TargetDate,
        decimal EstimatedHours, WorkTaskPriority Priority, WorkTaskStatus? Status, string[]? Checklist);
    public record TaskStatusChange(WorkTaskStatus Status, string? Note);
    public record TaskComment(string Text);
    public record TaskLog(DateOnly Date, decimal Hours, string? Note);
    public record ChecklistAdd(string Text);
    public record ChecklistUpdate(string? Text, bool? Done);

    public record WorkTaskRow(int Id, string RefNo, string Title, int ProjectId, string Project, string ProjectCode, string ProjectColor,
        WorkTaskCategory Category, WorkTaskPriority Priority, WorkTaskStatus Status, int? AssigneeId, string? Assignee, int AssignedById, string AssignedBy,
        DateOnly? StartDate, DateOnly? TargetDate, decimal EstimatedHours, decimal ActualHours, DateTime? CompletedAt, DateTime CreatedAt, DateTime UpdatedAt,
        bool Delayed, int ChecklistTotal, int ChecklistDone, int Comments);

    private static Expression<Func<WorkTask, WorkTaskRow>> TaskRowProjection(DateOnly today) => t => new WorkTaskRow(
        t.Id, t.RefNo, t.Title, t.ProjectId, t.Project!.Name, t.Project.Code, t.Project.Color, t.Category, t.Priority, t.Status,
        t.AssigneeId, t.Assignee != null ? t.Assignee.FirstName + " " + t.Assignee.LastName : null,
        t.AssignedById, t.AssignedBy!.FirstName + " " + t.AssignedBy.LastName,
        t.StartDate, t.TargetDate, t.EstimatedHours, t.ActualHours, t.CompletedAt, t.CreatedAt, t.UpdatedAt,
        t.TargetDate != null && t.TargetDate < today && t.Status != WorkTaskStatus.Completed && t.Status != WorkTaskStatus.Closed,
        t.Checklist.Count, t.Checklist.Count(c => c.Done), t.Activity.Count(a => a.Kind == WorkActivityKind.Comment));

    /// <summary>Tasks the current user can see: own (assigned to / created by), plus the team's for managers, everything for HR.</summary>
    private static async Task<IQueryable<WorkTask>> VisibleTasksAsync(HrmsDbContext db, CurrentUser me, AccessPolicy access, string? scope, CancellationToken ct)
    {
        var q = db.Set<WorkTask>().AsNoTracking();
        var meId = me.EmployeeId;
        if (scope == "mine") return q.Where(t => t.AssigneeId == meId || t.AssignedById == meId);
        if (scope == "assigned") return q.Where(t => t.AssigneeId == meId);
        var team = await access.ApprovableEmployeeIdsAsync(ct);
        if (team is null) return q; // HR / Admin
        if (scope == "team") return q.Where(t => t.AssigneeId != null && team.Contains(t.AssigneeId.Value));
        return q.Where(t => t.AssigneeId == meId || t.AssignedById == meId || (t.AssigneeId != null && team.Contains(t.AssigneeId.Value)) || team.Contains(t.AssignedById));
    }

    private static async Task<(bool see, bool edit)> TaskRightsAsync(WorkTask t, CurrentUser me, AccessPolicy access, CancellationToken ct)
    {
        if (me.IsHr) return (true, true);
        if (t.AssignedById == me.EmployeeId) return (true, true);
        var mine = t.AssigneeId == me.EmployeeId;
        if (me.Role == Role.Manager)
        {
            var team = await access.ApprovableEmployeeIdsAsync(ct) ?? [];
            var managesAssignee = t.AssigneeId is { } a && team.Contains(a);
            if (managesAssignee) return (true, true);
            if (team.Contains(t.AssignedById)) return (true, false);
        }
        return (mine, false);
    }

    private static async Task<IResult?> CanAssignAsync(int? assigneeId, HrmsDbContext db, CurrentUser me, AccessPolicy access, CancellationToken ct)
    {
        if (assigneeId is not { } a || a == me.EmployeeId) return null;
        if (!await db.Employees.AnyAsync(e => e.Id == a && e.Status != EmployeeStatus.Exited, ct)) return ApiErrors.Validation("assigneeId", "Choose an active employee.");
        if (me.IsHr) return null;
        if (me.Role == Role.Manager && await access.CanApproveForAsync(a, ct)) return null;
        return ApiErrors.Validation("assigneeId", "You can assign tasks to yourself or to members of your team.");
    }

    private static void TaskChange(HrmsDbContext db, WorkTask t, int actorId, string text) =>
        db.Add(new WorkTaskActivity { TaskId = t.Id, Task = t.Id == 0 ? t : null, ActorId = actorId, Kind = WorkActivityKind.Change, Text = text });

    private static void SetTaskStatus(WorkTask t, WorkTaskStatus s)
    {
        if (WorkTask.IsDone(s)) t.CompletedAt ??= DateTime.UtcNow;
        else t.CompletedAt = null;
        t.Status = s;
        t.UpdatedAt = DateTime.UtcNow;
    }

    public static void MapTasks(this WebApplication app)
    {
        var g = app.MapGroup("/api/tasks").WithTags("Tasks").RequireAuthorization();

        g.MapGet("/meta", () => Results.Ok(new
        {
            categories = Enum.GetNames<WorkTaskCategory>(),
            priorities = Enum.GetNames<WorkTaskPriority>(),
            statuses = Enum.GetNames<WorkTaskStatus>(),
        }));

        g.MapGet("/", async (string? scope, int? projectId, int? assigneeId, WorkTaskCategory? category, WorkTaskPriority? priority, WorkTaskStatus? status,
            bool? delayed, bool? hideClosed, string? q, HrmsDbContext db, CurrentUser me, AccessPolicy access, Clock clock, CancellationToken ct) =>
        {
            var today = clock.Today;
            var query = await VisibleTasksAsync(db, me, access, scope, ct);
            if (projectId is not null) query = query.Where(t => t.ProjectId == projectId);
            if (assigneeId == 0) query = query.Where(t => t.AssigneeId == null);
            else if (assigneeId is not null) query = query.Where(t => t.AssigneeId == assigneeId);
            if (category is not null) query = query.Where(t => t.Category == category);
            if (priority is not null) query = query.Where(t => t.Priority == priority);
            if (status is not null) query = query.Where(t => t.Status == status);
            if (delayed == true) query = query.Where(t => t.TargetDate != null && t.TargetDate < today && t.Status != WorkTaskStatus.Completed && t.Status != WorkTaskStatus.Closed);
            if (hideClosed == true) { var cutoff = DateTime.UtcNow.AddDays(-30); query = query.Where(t => t.Status != WorkTaskStatus.Closed || t.UpdatedAt >= cutoff); }
            if (!string.IsNullOrWhiteSpace(q)) { var s = q.Trim(); query = query.Where(t => t.Title.Contains(s) || t.RefNo.Contains(s)); }
            var items = await query.OrderByDescending(t => t.Priority).ThenBy(t => t.TargetDate == null).ThenBy(t => t.TargetDate).ThenByDescending(t => t.Id)
                .Take(600).Select(TaskRowProjection(today)).ToListAsync(ct);
            return Results.Ok(items);
        });

        g.MapGet("/my-day", async (HrmsDbContext db, CurrentUser me, Clock clock, CancellationToken ct) =>
        {
            var today = clock.Today;
            var items = await db.Set<WorkTask>().AsNoTracking()
                .Where(t => t.AssigneeId == me.EmployeeId && t.Status != WorkTaskStatus.Completed && t.Status != WorkTaskStatus.Closed
                            && t.TargetDate != null && t.TargetDate <= today.AddDays(1))
                .OrderBy(t => t.TargetDate).ThenByDescending(t => t.Priority).Take(30).Select(TaskRowProjection(today)).ToListAsync(ct);
            var loggedToday = await db.Set<WorkTaskLog>().AsNoTracking().Where(l => l.EmployeeId == me.EmployeeId && l.Date == today).SumAsync(l => (decimal?)l.Hours, ct) ?? 0;
            return Results.Ok(new { today, items, loggedToday });
        });

        g.MapGet("/{id:int}", async (int id, HrmsDbContext db, CurrentUser me, AccessPolicy access, Clock clock, CancellationToken ct) =>
        {
            var task = await db.Set<WorkTask>().AsNoTracking().FirstOrDefaultAsync(t => t.Id == id, ct);
            if (task is null) return ApiErrors.NotFound("Task");
            var (see, edit) = await TaskRightsAsync(task, me, access, ct);
            if (!see) return ApiErrors.Forbidden();
            var row = await db.Set<WorkTask>().AsNoTracking().Where(t => t.Id == id).Select(TaskRowProjection(clock.Today)).FirstAsync(ct);
            var checklist = await db.Set<WorkTaskChecklistItem>().AsNoTracking().Where(c => c.TaskId == id).OrderBy(c => c.Order).ThenBy(c => c.Id)
                .Select(c => new { c.Id, c.Text, c.Done }).ToListAsync(ct);
            var logs = await db.Set<WorkTaskLog>().AsNoTracking().Where(l => l.TaskId == id).OrderByDescending(l => l.Date).ThenByDescending(l => l.Id)
                .Select(l => new { l.Id, l.Date, l.Hours, l.Note, l.EmployeeId, Employee = l.Employee!.FirstName + " " + l.Employee.LastName, l.CreatedAt }).ToListAsync(ct);
            var activity = await db.Set<WorkTaskActivity>().AsNoTracking().Where(a => a.TaskId == id).OrderBy(a => a.At)
                .Select(a => new { a.Id, a.Kind, a.Text, a.At, a.ActorId, Actor = a.Actor != null ? a.Actor.FirstName + " " + a.Actor.LastName : "System" }).ToListAsync(ct);
            var meeting = await db.Set<MeetingPoint>().AsNoTracking().Where(p => p.TaskId == id)
                .Select(p => new { p.MeetingNoteId, p.MeetingNote!.Title, p.MeetingNote.Date }).FirstOrDefaultAsync(ct);
            var isAssignee = task.AssigneeId == me.EmployeeId;
            return Results.Ok(new
            {
                task = row, task.Details, checklist, logs, activity, meeting,
                can = new { edit, delete = me.IsHr || task.AssignedById == me.EmployeeId, work = edit || isAssignee }
            });
        });

        g.MapPost("/", async (UpsertTask r, HrmsDbContext db, CurrentUser me, AccessPolicy access, Audit audit, CancellationToken ct) =>
        {
            if (await ValidateTaskAsync(r, db, ct) is { } err) return err;
            if (await CanAssignAsync(r.AssigneeId, db, me, access, ct) is { } aerr) return aerr;
            var t = new WorkTask { RefNo = TempRef(), Title = "", AssignedById = me.EmployeeId, Status = r.Status ?? WorkTaskStatus.YetToStart };
            ApplyTask(t, r);
            if (WorkTask.IsDone(t.Status)) t.CompletedAt = DateTime.UtcNow;
            var order = 0;
            foreach (var item in (r.Checklist ?? []).Select(c => Clean(c, 400)).OfType<string>().Take(50))
                t.Checklist.Add(new WorkTaskChecklistItem { Text = item, Order = order++ });
            db.Add(t);
            TaskChange(db, t, me.EmployeeId, "Created the task");
            await StampRefAsync(db, v => t.RefNo = v, () => t.Id, "TSK", 4, ct);
            if (t.AssigneeId is { } a && a != me.EmployeeId)
                audit.Notify(a, $"New task {t.RefNo}", $"{t.Title}" + (t.TargetDate is { } d ? $" — due {d:dd MMM}" : ""), "/tasks?task=" + t.Id);
            audit.Log("Create", "WorkTask", t.Id, $"{t.RefNo} {t.Title}");
            await db.SaveChangesAsync(ct);
            return Results.Created($"/api/tasks/{t.Id}", new { t.Id, t.RefNo });
        });

        g.MapPut("/{id:int}", async (int id, UpsertTask r, HrmsDbContext db, CurrentUser me, AccessPolicy access, Audit audit, CancellationToken ct) =>
        {
            var t = await db.Set<WorkTask>().FirstOrDefaultAsync(x => x.Id == id, ct);
            if (t is null) return ApiErrors.NotFound("Task");
            var (_, edit) = await TaskRightsAsync(t, me, access, ct);
            if (!edit) return ApiErrors.Forbidden("Only the task owner, the assignee's manager or HR can edit this task.");
            if (await ValidateTaskAsync(r, db, ct) is { } err) return err;
            if (r.AssigneeId != t.AssigneeId && await CanAssignAsync(r.AssigneeId, db, me, access, ct) is { } aerr) return aerr;

            var changes = new List<string>();
            if (t.Title != r.Title.Trim()) changes.Add("title");
            if (t.AssigneeId != r.AssigneeId)
            {
                var names = await NamesAsync(db, new[] { r.AssigneeId ?? 0 }, ct);
                changes.Add($"assignee → {(r.AssigneeId is { } x ? names.GetValueOrDefault(x, "?") : "nobody")}");
                if (r.AssigneeId is { } na && na != me.EmployeeId) audit.Notify(na, $"Task {t.RefNo} assigned to you", r.Title.Trim(), "/tasks?task=" + id);
            }
            if (t.TargetDate != r.TargetDate) changes.Add($"target date → {(r.TargetDate is { } td ? td.ToString("dd MMM yyyy") : "none")}");
            if (t.Priority != r.Priority) changes.Add($"priority → {r.Priority}");
            if (t.ProjectId != r.ProjectId) changes.Add("project");
            if (t.Category != r.Category) changes.Add($"category → {r.Category}");
            if (t.EstimatedHours != r.EstimatedHours) changes.Add($"estimate → {r.EstimatedHours:0.#}h");
            if ((t.Details ?? "") != (Clean(r.Details) ?? "")) changes.Add("details");
            ApplyTask(t, r);
            if (r.Status is { } s && s != t.Status) { changes.Add($"status → {s}"); SetTaskStatus(t, s); }
            t.UpdatedAt = DateTime.UtcNow;
            if (changes.Count > 0) TaskChange(db, t, me.EmployeeId, "Updated " + string.Join(", ", changes));
            audit.Log("Update", "WorkTask", id, string.Join("; ", changes));
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        });

        g.MapPost("/{id:int}/status", async (int id, TaskStatusChange r, HrmsDbContext db, CurrentUser me, AccessPolicy access, Audit audit, CancellationToken ct) =>
        {
            var t = await db.Set<WorkTask>().FirstOrDefaultAsync(x => x.Id == id, ct);
            if (t is null) return ApiErrors.NotFound("Task");
            var (see, edit) = await TaskRightsAsync(t, me, access, ct);
            if (!see || !(edit || t.AssigneeId == me.EmployeeId)) return ApiErrors.Forbidden();
            if (t.Status == r.Status) return Results.NoContent();
            if (r.Status == WorkTaskStatus.Closed && !edit) return ApiErrors.Forbidden("Only the task owner or a manager can close a task.");
            var from = t.Status;
            SetTaskStatus(t, r.Status);
            var note = Clean(r.Note, 1000);
            TaskChange(db, t, me.EmployeeId, $"Moved {from} → {r.Status}" + (note is null ? "" : $" — {note}"));
            if (t.AssignedById != me.EmployeeId) audit.Notify(t.AssignedById, $"{t.RefNo} is {r.Status}", t.Title, "/tasks?task=" + id);
            else if (t.AssigneeId is { } a && a != me.EmployeeId) audit.Notify(a, $"{t.RefNo} is {r.Status}", t.Title, "/tasks?task=" + id);
            audit.Log("Status", "WorkTask", id, $"{from} → {r.Status}");
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        });

        g.MapDelete("/{id:int}", async (int id, HrmsDbContext db, CurrentUser me, Audit audit, CancellationToken ct) =>
        {
            var t = await db.Set<WorkTask>().FirstOrDefaultAsync(x => x.Id == id, ct);
            if (t is null) return ApiErrors.NotFound("Task");
            if (!me.IsHr && t.AssignedById != me.EmployeeId) return ApiErrors.Forbidden("Only the creator or HR can delete a task.");
            await db.Set<MeetingPoint>().Where(p => p.TaskId == id).ExecuteUpdateAsync(s => s.SetProperty(p => p.TaskId, (int?)null), ct);
            db.Remove(t);
            audit.Log("Delete", "WorkTask", id, t.RefNo);
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        });

        g.MapPost("/{id:int}/comments", async (int id, TaskComment r, HrmsDbContext db, CurrentUser me, AccessPolicy access, Audit audit, CancellationToken ct) =>
        {
            var t = await db.Set<WorkTask>().FirstOrDefaultAsync(x => x.Id == id, ct);
            if (t is null) return ApiErrors.NotFound("Task");
            if (!(await TaskRightsAsync(t, me, access, ct)).see) return ApiErrors.Forbidden();
            var text = Clean(r.Text);
            if (text is null) return ApiErrors.Validation("text", "Write a comment.");
            db.Add(new WorkTaskActivity { TaskId = id, ActorId = me.EmployeeId, Kind = WorkActivityKind.Comment, Text = text });
            t.UpdatedAt = DateTime.UtcNow;
            var preview = text.Length > 140 ? text[..140] + "…" : text;
            foreach (var who in new[] { t.AssigneeId, (int?)t.AssignedById }.OfType<int>().Distinct().Where(x => x != me.EmployeeId))
                audit.Notify(who, $"Comment on {t.RefNo}", preview, "/tasks?task=" + id);
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        });

        g.MapPost("/{id:int}/logs", async (int id, TaskLog r, HrmsDbContext db, CurrentUser me, AccessPolicy access, Clock clock, Audit audit, CancellationToken ct) =>
        {
            var t = await db.Set<WorkTask>().FirstOrDefaultAsync(x => x.Id == id, ct);
            if (t is null) return ApiErrors.NotFound("Task");
            var (_, edit) = await TaskRightsAsync(t, me, access, ct);
            if (!edit && t.AssigneeId != me.EmployeeId) return ApiErrors.Forbidden("Only the assignee or task owner can log work.");
            if (r.Hours is <= 0 or > 16) return ApiErrors.Validation("hours", "Log between 0.25 and 16 hours.");
            if (r.Date > clock.Today) return ApiErrors.Validation("date", "You cannot log future work.");
            if (r.Date < clock.Today.AddDays(-60)) return ApiErrors.Validation("date", "Work older than 60 days cannot be logged.");
            var dayTotal = await db.Set<WorkTaskLog>().Where(l => l.EmployeeId == me.EmployeeId && l.Date == r.Date).SumAsync(l => (decimal?)l.Hours, ct) ?? 0;
            if (dayTotal + r.Hours > 24) return ApiErrors.Validation("hours", $"You already logged {dayTotal:0.##}h on that day.");
            db.Add(new WorkTaskLog { TaskId = id, EmployeeId = me.EmployeeId, Date = r.Date, Hours = Math.Round(r.Hours, 2), Note = Clean(r.Note, 1000) });
            t.ActualHours += Math.Round(r.Hours, 2);
            if (t.Status == WorkTaskStatus.YetToStart) { TaskChange(db, t, me.EmployeeId, "Moved YetToStart → InProgress (work logged)"); SetTaskStatus(t, WorkTaskStatus.InProgress); }
            t.UpdatedAt = DateTime.UtcNow;
            audit.Log("LogWork", "WorkTask", id, $"{r.Hours}h on {r.Date}");
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        });

        g.MapDelete("/{id:int}/logs/{logId:long}", async (int id, long logId, HrmsDbContext db, CurrentUser me, Audit audit, CancellationToken ct) =>
        {
            var l = await db.Set<WorkTaskLog>().Include(x => x.Task).FirstOrDefaultAsync(x => x.Id == logId && x.TaskId == id, ct);
            if (l is null) return ApiErrors.NotFound("Work log");
            if (l.EmployeeId != me.EmployeeId && !me.IsHr) return ApiErrors.Forbidden("You can only remove your own work logs.");
            l.Task!.ActualHours = Math.Max(0, l.Task.ActualHours - l.Hours);
            db.Remove(l);
            audit.Log("DeleteLog", "WorkTask", id, $"{l.Hours}h on {l.Date}");
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        });

        g.MapPost("/{id:int}/checklist", async (int id, ChecklistAdd r, HrmsDbContext db, CurrentUser me, AccessPolicy access, CancellationToken ct) =>
        {
            var t = await db.Set<WorkTask>().FirstOrDefaultAsync(x => x.Id == id, ct);
            if (t is null) return ApiErrors.NotFound("Task");
            var (_, edit) = await TaskRightsAsync(t, me, access, ct);
            if (!edit && t.AssigneeId != me.EmployeeId) return ApiErrors.Forbidden();
            var text = Clean(r.Text, 400);
            if (text is null) return ApiErrors.Validation("text", "Write the checklist item.");
            var max = await db.Set<WorkTaskChecklistItem>().Where(c => c.TaskId == id).MaxAsync(c => (int?)c.Order, ct) ?? -1;
            var item = new WorkTaskChecklistItem { TaskId = id, Text = text, Order = max + 1 };
            db.Add(item);
            t.UpdatedAt = DateTime.UtcNow;
            await db.SaveChangesAsync(ct);
            return Results.Ok(new { item.Id, item.Text, item.Done });
        });

        g.MapPut("/{id:int}/checklist/{itemId:int}", async (int id, int itemId, ChecklistUpdate r, HrmsDbContext db, CurrentUser me, AccessPolicy access, CancellationToken ct) =>
        {
            var item = await db.Set<WorkTaskChecklistItem>().Include(c => c.Task).FirstOrDefaultAsync(c => c.Id == itemId && c.TaskId == id, ct);
            if (item is null) return ApiErrors.NotFound("Checklist item");
            var (_, edit) = await TaskRightsAsync(item.Task!, me, access, ct);
            if (!edit && item.Task!.AssigneeId != me.EmployeeId) return ApiErrors.Forbidden();
            if (r.Text is not null) item.Text = Clean(r.Text, 400) ?? item.Text;
            if (r.Done is { } d && d != item.Done)
            {
                item.Done = d;
                TaskChange(db, item.Task!, me.EmployeeId, $"{(d ? "Checked" : "Unchecked")} \"{item.Text}\"");
            }
            item.Task!.UpdatedAt = DateTime.UtcNow;
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        });

        g.MapDelete("/{id:int}/checklist/{itemId:int}", async (int id, int itemId, HrmsDbContext db, CurrentUser me, AccessPolicy access, CancellationToken ct) =>
        {
            var item = await db.Set<WorkTaskChecklistItem>().Include(c => c.Task).FirstOrDefaultAsync(c => c.Id == itemId && c.TaskId == id, ct);
            if (item is null) return ApiErrors.NotFound("Checklist item");
            var (_, edit) = await TaskRightsAsync(item.Task!, me, access, ct);
            if (!edit && item.Task!.AssigneeId != me.EmployeeId) return ApiErrors.Forbidden();
            db.Remove(item);
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        });

        g.MapGet("/dashboard", async (int? days, int? projectId, HrmsDbContext db, CurrentUser me, AccessPolicy access, Clock clock, CancellationToken ct) =>
        {
            var today = clock.Today;
            var span = Math.Clamp(days ?? 90, 7, 365);
            var since = DateTime.UtcNow.AddDays(-span);
            var sinceDate = today.AddDays(-span);
            var query = await VisibleTasksAsync(db, me, access, null, ct);
            if (projectId is not null) query = query.Where(t => t.ProjectId == projectId);
            var tasks = await query.Where(t => t.CreatedAt >= since || (t.CompletedAt != null && t.CompletedAt >= since)
                                               || (t.Status != WorkTaskStatus.Completed && t.Status != WorkTaskStatus.Closed))
                .Select(t => new
                {
                    t.Id, t.RefNo, t.Title, t.ProjectId, Project = t.Project!.Name, ProjectCode = t.Project.Code, Color = t.Project.Color, t.Status, t.Priority,
                    t.AssigneeId, Assignee = t.Assignee != null ? t.Assignee.FirstName + " " + t.Assignee.LastName : null,
                    t.TargetDate, t.CompletedAt, t.CreatedAt, t.EstimatedHours, t.ActualHours
                }).ToListAsync(ct);
            var ids = tasks.Select(t => t.Id).ToList();
            var logs = await db.Set<WorkTaskLog>().AsNoTracking().Where(l => l.Date >= sinceDate && ids.Contains(l.TaskId))
                .GroupBy(l => new { l.EmployeeId, Name = l.Employee!.FirstName + " " + l.Employee.LastName })
                .Select(x => new { x.Key.EmployeeId, x.Key.Name, Hours = x.Sum(l => l.Hours) }).ToListAsync(ct);

            DateOnly? Done(DateTime? utc) => utc is { } u ? DateOnly.FromDateTime(clock.ToLocal(u)) : null;
            bool IsOpen(WorkTaskStatus s) => !WorkTask.IsDone(s);
            var open = tasks.Where(t => IsOpen(t.Status)).ToList();
            var overdue = open.Where(t => t.TargetDate < today).ToList();
            var completed = tasks.Where(t => WorkTask.IsDone(t.Status) && t.CompletedAt >= since).ToList();

            var byProject = tasks.GroupBy(t => new { t.ProjectId, t.Project, t.ProjectCode, t.Color }).Select(x => new
            {
                x.Key.ProjectId, x.Key.Project, x.Key.ProjectCode, x.Key.Color,
                total = x.Count(),
                counts = Enum.GetValues<WorkTaskStatus>().ToDictionary(s => s.ToString(), s => x.Count(t => t.Status == s)),
                overdue = x.Count(t => IsOpen(t.Status) && t.TargetDate < today),
            }).OrderByDescending(x => x.total).ToList();

            var weekStart = Clock.WeekStart(today);
            var trend = Enumerable.Range(0, 12).Select(i => weekStart.AddDays(-7 * (11 - i))).Select(ws => new
            {
                week = ws,
                created = tasks.Count(t => DateOnly.FromDateTime(clock.ToLocal(t.CreatedAt)) is var c && c >= ws && c < ws.AddDays(7)),
                completed = tasks.Count(t => Done(t.CompletedAt) is { } c && c >= ws && c < ws.AddDays(7)),
            }).ToList();

            var performance = tasks.Where(t => t.AssigneeId is not null).GroupBy(t => new { Id = t.AssigneeId!.Value, Name = t.Assignee! }).Select(x =>
            {
                var done = x.Where(t => WorkTask.IsDone(t.Status)).ToList();
                var onTime = done.Count(t => t.TargetDate is null || Done(t.CompletedAt) <= t.TargetDate);
                var delays = done.Where(t => t.TargetDate is not null).Select(t => Math.Max(0, Done(t.CompletedAt)!.Value.DayNumber - t.TargetDate!.Value.DayNumber)).ToList();
                return new
                {
                    employeeId = x.Key.Id, name = x.Key.Name,
                    assigned = x.Count(), completed = done.Count, open = x.Count(t => IsOpen(t.Status)),
                    overdue = x.Count(t => IsOpen(t.Status) && t.TargetDate < today),
                    onTimePct = done.Count == 0 ? (double?)null : Math.Round(100.0 * onTime / done.Count, 0),
                    avgDelayDays = delays.Count == 0 ? 0 : Math.Round(delays.Average(), 1),
                    estimated = x.Sum(t => t.EstimatedHours), hours = x.Sum(t => t.ActualHours),
                };
            }).OrderByDescending(x => x.assigned).ToList();

            return Results.Ok(new
            {
                days = span,
                totals = new
                {
                    total = tasks.Count, open = open.Count, overdue = overdue.Count, unassigned = open.Count(t => t.AssigneeId is null),
                    completed = completed.Count, inProgress = open.Count(t => t.Status == WorkTaskStatus.InProgress),
                    onHold = open.Count(t => t.Status is WorkTaskStatus.HoldByClient or WorkTaskStatus.HoldInternal),
                    hours = logs.Sum(l => l.Hours),
                    onTimePct = completed.Count == 0 ? (double?)null
                        : Math.Round(100.0 * completed.Count(t => t.TargetDate is null || Done(t.CompletedAt) <= t.TargetDate) / completed.Count, 0),
                },
                byProject,
                byStatus = Enum.GetValues<WorkTaskStatus>().Select(s => new { status = s, count = tasks.Count(t => t.Status == s) }),
                hoursByPerson = logs.OrderByDescending(l => l.Hours).Take(12).Select(l => new { l.EmployeeId, l.Name, l.Hours }),
                trend,
                topDelayed = overdue.OrderBy(t => t.TargetDate).Take(10).Select(t => new
                {
                    t.Id, t.RefNo, t.Title, t.Project, t.Color, t.Assignee, t.Priority, t.Status, t.TargetDate,
                    daysLate = today.DayNumber - t.TargetDate!.Value.DayNumber
                }),
                performance,
            });
        }).RequireAuthorization(Policies.Manager);
    }

    private static async Task<IResult?> ValidateTaskAsync(UpsertTask r, HrmsDbContext db, CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(r.Title) || r.Title.Trim().Length < 3) return ApiErrors.Validation("title", "Give the task a title.");
        if (!await db.Projects.AnyAsync(p => p.Id == r.ProjectId, ct)) return ApiErrors.Validation("projectId", "Choose a project.");
        if (r.StartDate is { } s && r.TargetDate is { } t && t < s) return ApiErrors.Validation("targetDate", "Target date must be on or after the start date.");
        if (r.EstimatedHours is < 0 or > 2000) return ApiErrors.Validation("estimatedHours", "Estimate must be between 0 and 2000 hours.");
        return null;
    }

    private static void ApplyTask(WorkTask t, UpsertTask r)
    {
        t.ProjectId = r.ProjectId; t.Category = r.Category; t.Title = Clean(r.Title, 300)!; t.Details = Clean(r.Details);
        t.AssigneeId = r.AssigneeId; t.StartDate = r.StartDate; t.TargetDate = r.TargetDate; t.EstimatedHours = Math.Round(r.EstimatedHours, 2); t.Priority = r.Priority;
    }

    // =================================================================================================
    // Meeting notes
    // =================================================================================================
    public record PointInput(int? Id, string Point, int? ResponsibleId, DateOnly? TargetDate, MeetingPointStatus Status);
    public record UpsertMeeting(string Title, DateOnly Date, int? ProjectId, string? Summary, int[] AttendeeIds, PointInput[] Points);
    public record ConvertPoint(int? ProjectId, WorkTaskCategory? Category, WorkTaskPriority? Priority, DateOnly? TargetDate, decimal? EstimatedHours);
    public record PointStatus(MeetingPointStatus Status);

    private static async Task<IQueryable<MeetingNote>> VisibleNotesAsync(HrmsDbContext db, CurrentUser me, AccessPolicy access, CancellationToken ct)
    {
        var q = db.Set<MeetingNote>().AsNoTracking();
        var meId = me.EmployeeId;
        var team = await access.ApprovableEmployeeIdsAsync(ct);
        if (team is null) return q;
        return q.Where(n => n.CreatedById == meId || n.Attendees.Any(a => a.EmployeeId == meId) || n.Points.Any(p => p.ResponsibleId == meId)
                            || team.Contains(n.CreatedById));
    }

    public static void MapMeetingNotes(this WebApplication app)
    {
        var g = app.MapGroup("/api/meetings").WithTags("Meeting notes").RequireAuthorization();

        g.MapGet("/", async (int? projectId, string? q, string? filter, HrmsDbContext db, CurrentUser me, AccessPolicy access, CancellationToken ct) =>
        {
            var query = await VisibleNotesAsync(db, me, access, ct);
            if (projectId is not null) query = query.Where(n => n.ProjectId == projectId);
            if (filter == "mine") query = query.Where(n => n.Points.Any(p => p.ResponsibleId == me.EmployeeId && p.Status == MeetingPointStatus.Open));
            if (filter == "open") query = query.Where(n => n.Points.Any(p => p.Status == MeetingPointStatus.Open));
            if (!string.IsNullOrWhiteSpace(q)) { var s = q.Trim(); query = query.Where(n => n.Title.Contains(s) || n.Points.Any(p => p.Point.Contains(s))); }
            var items = await query.OrderByDescending(n => n.Date).ThenByDescending(n => n.Id).Take(200).Select(n => new
            {
                n.Id, n.Title, n.Date, n.ProjectId, Project = n.Project != null ? n.Project.Name : null, ProjectColor = n.Project != null ? n.Project.Color : null,
                n.CreatedById, CreatedBy = n.CreatedBy!.FirstName + " " + n.CreatedBy.LastName,
                Attendees = n.Attendees.Select(a => new { id = a.EmployeeId, name = a.Employee!.FirstName + " " + a.Employee.LastName }).ToList(),
                Points = n.Points.Count, OpenPoints = n.Points.Count(p => p.Status == MeetingPointStatus.Open),
                LinkedTasks = n.Points.Count(p => p.TaskId != null),
                MyOpenPoints = n.Points.Count(p => p.Status == MeetingPointStatus.Open && p.ResponsibleId == me.EmployeeId),
            }).ToListAsync(ct);
            return Results.Ok(items);
        });

        g.MapGet("/{id:int}", async (int id, HrmsDbContext db, CurrentUser me, AccessPolicy access, Clock clock, CancellationToken ct) =>
        {
            var visible = await VisibleNotesAsync(db, me, access, ct);
            var n = await visible.Where(x => x.Id == id).Select(n => new
            {
                n.Id, n.Title, n.Date, n.ProjectId, Project = n.Project != null ? n.Project.Name : null, ProjectColor = n.Project != null ? n.Project.Color : null,
                n.Summary, n.CreatedById, CreatedBy = n.CreatedBy!.FirstName + " " + n.CreatedBy.LastName, n.CreatedAt,
                Attendees = n.Attendees.Select(a => new { id = a.EmployeeId, name = a.Employee!.FirstName + " " + a.Employee.LastName, designation = a.Employee.Designation!.Title }).ToList(),
                Points = n.Points.OrderBy(p => p.Order).ThenBy(p => p.Id).Select(p => new
                {
                    p.Id, p.Point, p.ResponsibleId, Responsible = p.Responsible != null ? p.Responsible.FirstName + " " + p.Responsible.LastName : null,
                    p.TargetDate, p.Status, p.TaskId, TaskRef = p.Task != null ? p.Task.RefNo : null, TaskStatus = p.Task != null ? (WorkTaskStatus?)p.Task.Status : null,
                }).ToList(),
            }).FirstOrDefaultAsync(ct);
            if (n is null) return ApiErrors.NotFound("Meeting note");
            var canEdit = me.IsHr || n.CreatedById == me.EmployeeId;
            return Results.Ok(new { note = n, can = new { edit = canEdit, convert = canEdit || me.IsManagerOrAbove } });
        });

        g.MapPost("/", async (UpsertMeeting r, HrmsDbContext db, CurrentUser me, Audit audit, CancellationToken ct) =>
        {
            if (await ValidateMeetingAsync(r, db, ct) is { } err) return err;
            var n = new MeetingNote { Title = "", CreatedById = me.EmployeeId };
            ApplyMeetingHeader(n, r);
            foreach (var aid in r.AttendeeIds.Distinct()) n.Attendees.Add(new MeetingAttendee { EmployeeId = aid });
            var order = 0;
            foreach (var p in r.Points.Where(p => !string.IsNullOrWhiteSpace(p.Point)))
                n.Points.Add(new MeetingPoint { Point = Clean(p.Point, 2000)!, ResponsibleId = p.ResponsibleId, TargetDate = p.TargetDate, Status = p.Status, Order = order++ });
            db.Add(n);
            foreach (var who in n.Points.Select(p => p.ResponsibleId).OfType<int>().Distinct().Where(x => x != me.EmployeeId))
                audit.Notify(who, "Action item from a meeting", $"You have action points from \"{n.Title}\" ({n.Date:dd MMM}).", "/tasks/notes");
            await db.SaveChangesAsync(ct);
            audit.Log("Create", "MeetingNote", n.Id, n.Title);
            await db.SaveChangesAsync(ct);
            return Results.Created($"/api/meetings/{n.Id}", new { n.Id });
        });

        g.MapPut("/{id:int}", async (int id, UpsertMeeting r, HrmsDbContext db, CurrentUser me, Audit audit, CancellationToken ct) =>
        {
            var n = await db.Set<MeetingNote>().Include(x => x.Attendees).Include(x => x.Points).FirstOrDefaultAsync(x => x.Id == id, ct);
            if (n is null) return ApiErrors.NotFound("Meeting note");
            if (!me.IsHr && n.CreatedById != me.EmployeeId) return ApiErrors.Forbidden("Only the author or HR can edit these notes.");
            if (await ValidateMeetingAsync(r, db, ct) is { } err) return err;
            ApplyMeetingHeader(n, r);
            var wanted = r.AttendeeIds.Distinct().ToHashSet();
            n.Attendees.RemoveAll(a => !wanted.Contains(a.EmployeeId));
            foreach (var aid in wanted.Where(w => n.Attendees.All(a => a.EmployeeId != w))) n.Attendees.Add(new MeetingAttendee { EmployeeId = aid });

            var keep = r.Points.Where(p => p.Id is not null).Select(p => p.Id!.Value).ToHashSet();
            foreach (var gone in n.Points.Where(p => !keep.Contains(p.Id)).ToList()) n.Points.Remove(gone);
            var order = 0;
            foreach (var p in r.Points.Where(p => !string.IsNullOrWhiteSpace(p.Point)))
            {
                var existing = p.Id is { } pid ? n.Points.FirstOrDefault(x => x.Id == pid) : null;
                if (existing is null)
                {
                    n.Points.Add(new MeetingPoint { Point = Clean(p.Point, 2000)!, ResponsibleId = p.ResponsibleId, TargetDate = p.TargetDate, Status = p.Status, Order = order++ });
                    if (p.ResponsibleId is { } rid && rid != me.EmployeeId) audit.Notify(rid, "Action item from a meeting", Clean(p.Point, 140)!, "/tasks/notes");
                }
                else
                {
                    existing.Point = Clean(p.Point, 2000)!; existing.ResponsibleId = p.ResponsibleId; existing.TargetDate = p.TargetDate; existing.Status = p.Status; existing.Order = order++;
                }
            }
            audit.Log("Update", "MeetingNote", id, n.Title);
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        });

        g.MapDelete("/{id:int}", async (int id, HrmsDbContext db, CurrentUser me, Audit audit, CancellationToken ct) =>
        {
            var n = await db.Set<MeetingNote>().FirstOrDefaultAsync(x => x.Id == id, ct);
            if (n is null) return ApiErrors.NotFound("Meeting note");
            if (!me.IsHr && n.CreatedById != me.EmployeeId) return ApiErrors.Forbidden();
            db.Remove(n);
            audit.Log("Delete", "MeetingNote", id, n.Title);
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        });

        g.MapPost("/points/{pointId:int}/status", async (int pointId, PointStatus r, HrmsDbContext db, CurrentUser me, CancellationToken ct) =>
        {
            var p = await db.Set<MeetingPoint>().Include(x => x.MeetingNote).FirstOrDefaultAsync(x => x.Id == pointId, ct);
            if (p is null) return ApiErrors.NotFound("Discussion point");
            if (!me.IsHr && p.MeetingNote!.CreatedById != me.EmployeeId && p.ResponsibleId != me.EmployeeId) return ApiErrors.Forbidden();
            p.Status = r.Status;
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        });

        g.MapPost("/points/{pointId:int}/convert", async (int pointId, ConvertPoint r, HrmsDbContext db, CurrentUser me, AccessPolicy access, Audit audit, CancellationToken ct) =>
        {
            var p = await db.Set<MeetingPoint>().Include(x => x.MeetingNote).FirstOrDefaultAsync(x => x.Id == pointId, ct);
            if (p is null) return ApiErrors.NotFound("Discussion point");
            var note = p.MeetingNote!;
            if (!me.IsHr && note.CreatedById != me.EmployeeId && !(me.IsManagerOrAbove && (p.ResponsibleId is null || await access.CanApproveForAsync(p.ResponsibleId.Value, ct))))
                return ApiErrors.Forbidden("Only the meeting author, the responsible person's manager or HR can convert this point.");
            if (p.TaskId is not null) return ApiErrors.Problem("This point is already linked to a task.", 409);
            var projectId = r.ProjectId ?? note.ProjectId;
            if (projectId is null || !await db.Projects.AnyAsync(x => x.Id == projectId, ct)) return ApiErrors.Validation("projectId", "Choose a project for the task.");
            var title = p.Point.Length > 300 ? p.Point[..297] + "…" : p.Point;
            var t = new WorkTask
            {
                RefNo = TempRef(), ProjectId = projectId.Value, Category = r.Category ?? WorkTaskCategory.Planning, Title = title,
                Details = $"Action point from meeting \"{note.Title}\" held on {note.Date:dd MMM yyyy}.\n\n{p.Point}",
                AssigneeId = p.ResponsibleId, AssignedById = me.EmployeeId, StartDate = note.Date, TargetDate = r.TargetDate ?? p.TargetDate,
                EstimatedHours = r.EstimatedHours ?? 0, Priority = r.Priority ?? WorkTaskPriority.General, Status = WorkTaskStatus.YetToStart
            };
            db.Add(t);
            TaskChange(db, t, me.EmployeeId, $"Created from meeting \"{note.Title}\"");
            await StampRefAsync(db, v => t.RefNo = v, () => t.Id, "TSK", 4, ct);
            p.TaskId = t.Id;
            if (t.AssigneeId is { } a && a != me.EmployeeId) audit.Notify(a, $"New task {t.RefNo}", title, "/tasks?task=" + t.Id);
            audit.Log("ConvertPoint", "MeetingNote", note.Id, t.RefNo);
            await db.SaveChangesAsync(ct);
            return Results.Ok(new { t.Id, t.RefNo });
        });
    }

    private static async Task<IResult?> ValidateMeetingAsync(UpsertMeeting r, HrmsDbContext db, CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(r.Title) || r.Title.Trim().Length < 3) return ApiErrors.Validation("title", "Give the meeting a title.");
        if (r.ProjectId is { } pid && !await db.Projects.AnyAsync(p => p.Id == pid, ct)) return ApiErrors.Validation("projectId", "Choose a valid project.");
        if (r.AttendeeIds is null || r.Points is null) return ApiErrors.Validation("attendeeIds", "Attendees and points are required (may be empty).");
        if (r.AttendeeIds.Length > 100 || r.Points.Length > 100) return ApiErrors.Validation("points", "Too many entries.");
        var people = r.AttendeeIds.Concat(r.Points.Select(p => p.ResponsibleId).OfType<int>()).Distinct().ToList();
        if (people.Count > 0 && await db.Employees.CountAsync(e => people.Contains(e.Id), ct) != people.Count)
            return ApiErrors.Validation("attendeeIds", "One or more people are invalid.");
        return null;
    }

    private static void ApplyMeetingHeader(MeetingNote n, UpsertMeeting r)
    {
        n.Title = Clean(r.Title, 200)!; n.Date = r.Date; n.ProjectId = r.ProjectId; n.Summary = Clean(r.Summary);
    }

    // =================================================================================================
    // Weekly reviews
    // =================================================================================================
    public record ScheduleReview(int EmployeeId, DateOnly ScheduledDate, string? Points);
    public record UpdateReview(DateOnly ScheduledDate, string? Points, string? Remarks, WeeklyReviewStatus Status, int? Rating);

    public static void MapWeeklyReviews(this WebApplication app)
    {
        var g = app.MapGroup("/api/reviews").WithTags("Weekly reviews").RequireAuthorization();

        // Roster of the reviewer's team for one week, with each member's review (if any).
        g.MapGet("/week", async (DateOnly? weekStart, HrmsDbContext db, CurrentUser me, AccessPolicy access, Clock clock, CancellationToken ct) =>
        {
            var ws = Clock.WeekStart(weekStart ?? clock.Today);
            var team = await access.ApprovableEmployeeIdsAsync(ct);
            var people = db.Employees.AsNoTracking().Where(e => e.Status != EmployeeStatus.Exited && e.Id != me.EmployeeId);
            if (team is not null) people = people.Where(e => team.Contains(e.Id));
            var roster = await people.OrderBy(e => e.FirstName).Select(e => new
            {
                e.Id, Name = e.FirstName + " " + e.LastName, e.EmployeeCode, Designation = e.Designation!.Title, Department = e.Department!.Name, e.ManagerId,
                Direct = e.ManagerId == me.EmployeeId
            }).ToListAsync(ct);
            var ids = roster.Select(r => r.Id).ToList();
            var reviews = await db.Set<WeeklyReview>().AsNoTracking().Where(r => r.WeekStart == ws && ids.Contains(r.EmployeeId)).Select(ReviewProjection()).ToListAsync(ct);
            var map = reviews.ToDictionary(r => r.EmployeeId);
            return Results.Ok(new
            {
                weekStart = ws,
                rows = roster.Select(p => new { employee = p, review = map.GetValueOrDefault(p.Id) }),
                scheduled = reviews.Count, completed = reviews.Count(r => r.Status == WeeklyReviewStatus.Completed), teamSize = roster.Count,
            });
        }).RequireAuthorization(Policies.Manager);

        g.MapGet("/trend", async (int? weeks, HrmsDbContext db, AccessPolicy access, Clock clock, CancellationToken ct) =>
        {
            var n = Math.Clamp(weeks ?? 8, 2, 26);
            var current = Clock.WeekStart(clock.Today);
            var first = current.AddDays(-7 * (n - 1));
            var team = await access.ApprovableEmployeeIdsAsync(ct);
            var q = db.Set<WeeklyReview>().AsNoTracking().Where(r => r.WeekStart >= first);
            if (team is not null) q = q.Where(r => team.Contains(r.EmployeeId));
            var rows = await q.GroupBy(r => r.WeekStart).Select(x => new { week = x.Key, total = x.Count(), completed = x.Count(r => r.Status == WeeklyReviewStatus.Completed), avgRating = x.Average(r => (double?)r.Rating) }).ToListAsync(ct);
            return Results.Ok(Enumerable.Range(0, n).Select(i => first.AddDays(7 * i)).Select(w =>
            {
                var r = rows.FirstOrDefault(x => x.week == w);
                return new
                {
                    week = w, total = r?.total ?? 0, completed = r?.completed ?? 0,
                    pct = r is null || r.total == 0 ? 0 : Math.Round(100.0 * r.completed / r.total, 0),
                    avgRating = r?.avgRating is { } a ? Math.Round(a, 1) : (double?)null
                };
            }));
        }).RequireAuthorization(Policies.Manager);

        g.MapGet("/mine", async (HrmsDbContext db, CurrentUser me, CancellationToken ct) =>
            Results.Ok(await db.Set<WeeklyReview>().AsNoTracking().Where(r => r.EmployeeId == me.EmployeeId)
                .OrderByDescending(r => r.WeekStart).Take(104).Select(ReviewProjection()).ToListAsync(ct)));

        g.MapGet("/employee/{employeeId:int}", async (int employeeId, HrmsDbContext db, AccessPolicy access, CancellationToken ct) =>
        {
            if (!await access.CanViewEmployeeAsync(employeeId, ct)) return ApiErrors.Forbidden();
            return Results.Ok(await db.Set<WeeklyReview>().AsNoTracking().Where(r => r.EmployeeId == employeeId)
                .OrderByDescending(r => r.WeekStart).Take(52).Select(ReviewProjection()).ToListAsync(ct));
        }).RequireAuthorization(Policies.Manager);

        g.MapPost("/", async (ScheduleReview r, HrmsDbContext db, CurrentUser me, AccessPolicy access, Clock clock, Audit audit, CancellationToken ct) =>
        {
            if (!await access.CanApproveForAsync(r.EmployeeId, ct)) return ApiErrors.Validation("employeeId", "You can only review members of your team.");
            if (r.ScheduledDate < clock.Today.AddDays(-28) || r.ScheduledDate > clock.Today.AddDays(90)) return ApiErrors.Validation("scheduledDate", "Pick a date within the next 90 days.");
            var ws = Clock.WeekStart(r.ScheduledDate);
            if (await db.Set<WeeklyReview>().AnyAsync(x => x.EmployeeId == r.EmployeeId && x.WeekStart == ws, ct))
                return ApiErrors.Validation("scheduledDate", "A review is already scheduled for that week.");
            var rev = new WeeklyReview { EmployeeId = r.EmployeeId, ReviewerId = me.EmployeeId, WeekStart = ws, ScheduledDate = r.ScheduledDate, Points = Clean(r.Points), Status = WeeklyReviewStatus.Pending };
            db.Add(rev);
            audit.Notify(r.EmployeeId, "Weekly review scheduled", $"Your weekly review is on {r.ScheduledDate:ddd, dd MMM}.", "/tasks/reviews");
            await db.SaveChangesAsync(ct);
            audit.Log("Schedule", "WeeklyReview", rev.Id, $"emp {r.EmployeeId} {r.ScheduledDate}");
            await db.SaveChangesAsync(ct);
            return Results.Created($"/api/reviews/{rev.Id}", new { rev.Id });
        }).RequireAuthorization(Policies.Manager);

        g.MapPost("/bulk", async (DateOnly scheduledDate, HrmsDbContext db, CurrentUser me, AccessPolicy access, Clock clock, Audit audit, CancellationToken ct) =>
        {
            // Schedules a review for every direct report that has none in that week.
            var ws = Clock.WeekStart(scheduledDate);
            if (scheduledDate < clock.Today.AddDays(-28) || scheduledDate > clock.Today.AddDays(90)) return ApiErrors.Validation("scheduledDate", "Pick a date within the next 90 days.");
            var direct = await db.Employees.AsNoTracking().Where(e => e.ManagerId == me.EmployeeId && e.Status != EmployeeStatus.Exited).Select(e => e.Id).ToListAsync(ct);
            var have = await db.Set<WeeklyReview>().AsNoTracking().Where(r => r.WeekStart == ws && direct.Contains(r.EmployeeId)).Select(r => r.EmployeeId).ToListAsync(ct);
            var todo = direct.Except(have).ToList();
            foreach (var e in todo)
            {
                db.Add(new WeeklyReview { EmployeeId = e, ReviewerId = me.EmployeeId, WeekStart = ws, ScheduledDate = scheduledDate, Status = WeeklyReviewStatus.Pending });
                audit.Notify(e, "Weekly review scheduled", $"Your weekly review is on {scheduledDate:ddd, dd MMM}.", "/tasks/reviews");
            }
            audit.Log("BulkSchedule", "WeeklyReview", null, $"{todo.Count} for week {ws}");
            await db.SaveChangesAsync(ct);
            return Results.Ok(new { scheduled = todo.Count });
        }).RequireAuthorization(Policies.Manager);

        g.MapPut("/{id:int}", async (int id, UpdateReview r, HrmsDbContext db, CurrentUser me, Audit audit, CancellationToken ct) =>
        {
            var rev = await db.Set<WeeklyReview>().FirstOrDefaultAsync(x => x.Id == id, ct);
            if (rev is null) return ApiErrors.NotFound("Review");
            if (!me.IsHr && rev.ReviewerId != me.EmployeeId) return ApiErrors.Forbidden("Only the reviewer or HR can update this review.");
            if (r.Rating is < 1 or > 5) return ApiErrors.Validation("rating", "Rating must be 1–5.");
            if (r.Status == WeeklyReviewStatus.Completed && string.IsNullOrWhiteSpace(r.Points) && string.IsNullOrWhiteSpace(r.Remarks))
                return ApiErrors.Validation("points", "Record the points discussed before completing the review.");
            var ws = Clock.WeekStart(r.ScheduledDate);
            if (ws != rev.WeekStart && await db.Set<WeeklyReview>().AnyAsync(x => x.EmployeeId == rev.EmployeeId && x.WeekStart == ws && x.Id != id, ct))
                return ApiErrors.Validation("scheduledDate", "Another review already exists in that week.");
            var completing = r.Status == WeeklyReviewStatus.Completed && rev.Status != WeeklyReviewStatus.Completed;
            rev.ScheduledDate = r.ScheduledDate; rev.WeekStart = ws; rev.Points = Clean(r.Points); rev.Remarks = Clean(r.Remarks); rev.Rating = r.Rating;
            rev.Status = r.Status;
            rev.CompletedAt = r.Status == WeeklyReviewStatus.Completed ? rev.CompletedAt ?? DateTime.UtcNow : null;
            if (completing) audit.Notify(rev.EmployeeId, "Weekly review completed", "Your reviewer has recorded notes from this week's review.", "/tasks/reviews");
            audit.Log("Update", "WeeklyReview", id, r.Status.ToString());
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        }).RequireAuthorization(Policies.Manager);

        g.MapDelete("/{id:int}", async (int id, HrmsDbContext db, CurrentUser me, Audit audit, CancellationToken ct) =>
        {
            var rev = await db.Set<WeeklyReview>().FirstOrDefaultAsync(x => x.Id == id, ct);
            if (rev is null) return ApiErrors.NotFound("Review");
            if (!me.IsHr && rev.ReviewerId != me.EmployeeId) return ApiErrors.Forbidden();
            db.Remove(rev);
            audit.Log("Delete", "WeeklyReview", id);
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        }).RequireAuthorization(Policies.Manager);
    }

    public record ReviewDto(int Id, int EmployeeId, string Employee, string Designation, int ReviewerId, string Reviewer, DateOnly WeekStart, DateOnly ScheduledDate,
        string? Points, string? Remarks, WeeklyReviewStatus Status, int? Rating, DateTime? CompletedAt, DateTime CreatedAt);

    private static Expression<Func<WeeklyReview, ReviewDto>> ReviewProjection() => r => new ReviewDto(
        r.Id, r.EmployeeId, r.Employee!.FirstName + " " + r.Employee.LastName, r.Employee.Designation!.Title,
        r.ReviewerId, r.Reviewer!.FirstName + " " + r.Reviewer.LastName, r.WeekStart, r.ScheduledDate, r.Points, r.Remarks, r.Status, r.Rating, r.CompletedAt, r.CreatedAt);
}
