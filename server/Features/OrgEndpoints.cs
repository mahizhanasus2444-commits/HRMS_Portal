using Hrms.Api.Common;
using Hrms.Api.Data;
using Microsoft.EntityFrameworkCore;

namespace Hrms.Api.Features;

public static class OrgEndpoints
{
    public record DepartmentDto(int Id, string Name, string Code, string? Description, int? HeadId, string? HeadName, int Headcount);
    public record UpsertDepartment(string Name, string Code, string? Description, int? HeadId);
    public record UpsertDesignation(string Title, int Level);
    public record UpsertProject(string Code, string Name, string? Client, string? Color, bool IsActive);
    public record UpsertHoliday(DateOnly Date, string Name, bool IsOptional);
    public record UpsertAnnouncement(string Title, string Body, string? Category, bool Pinned);

    public static void MapOrg(this IEndpointRouteBuilder app)
    {
        // ---------- Departments ----------
        var dept = app.MapGroup("/api/departments").WithTags("Organisation").RequireAuthorization();
        dept.MapGet("/", async (HrmsDbContext db, CancellationToken ct) => Results.Ok(await db.Departments.AsNoTracking().OrderBy(d => d.Name)
            .Select(d => new DepartmentDto(d.Id, d.Name, d.Code, d.Description, d.HeadId,
                d.Head != null ? d.Head.FirstName + " " + d.Head.LastName : null,
                d.Employees.Count(e => e.Status != EmployeeStatus.Exited))).ToListAsync(ct)));

        dept.MapPost("/", async (UpsertDepartment r, HrmsDbContext db, Audit audit, CancellationToken ct) =>
        {
            if (string.IsNullOrWhiteSpace(r.Name) || string.IsNullOrWhiteSpace(r.Code)) return ApiErrors.Problem("Name and code are required.");
            var code = r.Code.Trim().ToUpperInvariant();
            if (await db.Departments.AnyAsync(d => d.Code == code, ct)) return ApiErrors.Validation("code", "Code already exists.");
            var d = new Department { Name = r.Name.Trim(), Code = code, Description = r.Description, HeadId = r.HeadId };
            db.Departments.Add(d);
            audit.Log("Create", "Department", null, d.Name);
            await db.SaveChangesAsync(ct);
            return Results.Created($"/api/departments/{d.Id}", new { d.Id });
        }).RequireAuthorization(Policies.Hr);

        dept.MapPut("/{id:int}", async (int id, UpsertDepartment r, HrmsDbContext db, Audit audit, CancellationToken ct) =>
        {
            var d = await db.Departments.FindAsync([id], ct);
            if (d is null) return ApiErrors.NotFound("Department");
            var code = r.Code.Trim().ToUpperInvariant();
            if (await db.Departments.AnyAsync(x => x.Code == code && x.Id != id, ct)) return ApiErrors.Validation("code", "Code already exists.");
            d.Name = r.Name.Trim(); d.Code = code; d.Description = r.Description; d.HeadId = r.HeadId;
            audit.Log("Update", "Department", id);
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        }).RequireAuthorization(Policies.Hr);

        dept.MapDelete("/{id:int}", async (int id, HrmsDbContext db, Audit audit, CancellationToken ct) =>
        {
            if (await db.Employees.AnyAsync(e => e.DepartmentId == id, ct)) return ApiErrors.Problem("Move the employees out of this department before deleting it.", 409);
            var n = await db.Departments.Where(d => d.Id == id).ExecuteDeleteAsync(ct);
            audit.Log("Delete", "Department", id);
            await db.SaveChangesAsync(ct);
            return n == 0 ? ApiErrors.NotFound("Department") : Results.NoContent();
        }).RequireAuthorization(Policies.Hr);

        // ---------- Designations ----------
        var des = app.MapGroup("/api/designations").WithTags("Organisation").RequireAuthorization();
        des.MapGet("/", async (HrmsDbContext db, CancellationToken ct) =>
            Results.Ok(await db.Designations.AsNoTracking().OrderBy(d => d.Level).ThenBy(d => d.Title).ToListAsync(ct)));
        des.MapPost("/", async (UpsertDesignation r, HrmsDbContext db, CancellationToken ct) =>
        {
            if (string.IsNullOrWhiteSpace(r.Title)) return ApiErrors.Validation("title", "Title is required.");
            var d = new Designation { Title = r.Title.Trim(), Level = r.Level };
            db.Designations.Add(d);
            await db.SaveChangesAsync(ct);
            return Results.Created($"/api/designations/{d.Id}", d);
        }).RequireAuthorization(Policies.Hr);
        des.MapPut("/{id:int}", async (int id, UpsertDesignation r, HrmsDbContext db, CancellationToken ct) =>
        {
            var d = await db.Designations.FindAsync([id], ct);
            if (d is null) return ApiErrors.NotFound("Designation");
            d.Title = r.Title.Trim(); d.Level = r.Level;
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        }).RequireAuthorization(Policies.Hr);

        // ---------- Projects ----------
        var proj = app.MapGroup("/api/projects").WithTags("Organisation").RequireAuthorization();
        proj.MapGet("/", async (HrmsDbContext db, bool? all, CancellationToken ct) =>
            Results.Ok(await db.Projects.AsNoTracking().Where(p => all == true || p.IsActive).OrderBy(p => p.Name).ToListAsync(ct)));
        proj.MapPost("/", async (UpsertProject r, HrmsDbContext db, CancellationToken ct) =>
        {
            var code = r.Code.Trim().ToUpperInvariant();
            if (string.IsNullOrWhiteSpace(r.Name) || code.Length == 0) return ApiErrors.Problem("Code and name are required.");
            if (await db.Projects.AnyAsync(p => p.Code == code, ct)) return ApiErrors.Validation("code", "Code already exists.");
            var p = new Project { Code = code, Name = r.Name.Trim(), Client = r.Client, Color = r.Color ?? "#6366f1", IsActive = r.IsActive };
            db.Projects.Add(p);
            await db.SaveChangesAsync(ct);
            return Results.Created($"/api/projects/{p.Id}", p);
        }).RequireAuthorization(Policies.Manager);
        proj.MapPut("/{id:int}", async (int id, UpsertProject r, HrmsDbContext db, CancellationToken ct) =>
        {
            var p = await db.Projects.FindAsync([id], ct);
            if (p is null) return ApiErrors.NotFound("Project");
            p.Name = r.Name.Trim(); p.Client = r.Client; p.Color = r.Color ?? p.Color; p.IsActive = r.IsActive;
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        }).RequireAuthorization(Policies.Manager);

        // ---------- Holidays ----------
        var hol = app.MapGroup("/api/holidays").WithTags("Organisation").RequireAuthorization();
        hol.MapGet("/", async (HrmsDbContext db, int? year, Clock clock, CancellationToken ct) =>
        {
            var y = year ?? clock.Today.Year;
            return Results.Ok(await db.Holidays.AsNoTracking().Where(h => h.Date.Year == y).OrderBy(h => h.Date).ToListAsync(ct));
        });
        hol.MapPost("/", async (UpsertHoliday r, HrmsDbContext db, Audit audit, CancellationToken ct) =>
        {
            if (string.IsNullOrWhiteSpace(r.Name)) return ApiErrors.Validation("name", "Name is required.");
            if (await db.Holidays.AnyAsync(h => h.Date == r.Date, ct)) return ApiErrors.Validation("date", "A holiday already exists on this date.");
            var h = new Holiday { Date = r.Date, Name = r.Name.Trim(), IsOptional = r.IsOptional };
            db.Holidays.Add(h);
            audit.Log("Create", "Holiday", null, $"{r.Date} {r.Name}");
            await db.SaveChangesAsync(ct);
            return Results.Created($"/api/holidays/{h.Id}", h);
        }).RequireAuthorization(Policies.Hr);
        hol.MapDelete("/{id:int}", async (int id, HrmsDbContext db, Audit audit, CancellationToken ct) =>
        {
            var n = await db.Holidays.Where(h => h.Id == id).ExecuteDeleteAsync(ct);
            audit.Log("Delete", "Holiday", id);
            await db.SaveChangesAsync(ct);
            return n == 0 ? ApiErrors.NotFound("Holiday") : Results.NoContent();
        }).RequireAuthorization(Policies.Hr);

        // ---------- Announcements ----------
        var ann = app.MapGroup("/api/announcements").WithTags("Organisation").RequireAuthorization();
        ann.MapGet("/", async (HrmsDbContext db, int take = 20, CancellationToken ct = default) =>
            Results.Ok(await db.Announcements.AsNoTracking().OrderByDescending(a => a.Pinned).ThenByDescending(a => a.CreatedAt).Take(Math.Clamp(take, 1, 100))
                .Select(a => new { a.Id, a.Title, a.Body, a.Category, a.Pinned, a.CreatedAt, Author = a.CreatedBy!.FirstName + " " + a.CreatedBy.LastName })
                .ToListAsync(ct)));
        ann.MapPost("/", async (UpsertAnnouncement r, HrmsDbContext db, CurrentUser me, Audit audit, CancellationToken ct) =>
        {
            if (string.IsNullOrWhiteSpace(r.Title) || string.IsNullOrWhiteSpace(r.Body)) return ApiErrors.Problem("Title and message are required.");
            var a = new Announcement { Title = r.Title.Trim(), Body = r.Body.Trim(), Category = r.Category ?? "General", Pinned = r.Pinned, CreatedById = me.EmployeeId };
            db.Announcements.Add(a);
            audit.Log("Create", "Announcement", null, a.Title);
            await db.SaveChangesAsync(ct);
            return Results.Created($"/api/announcements/{a.Id}", new { a.Id });
        }).RequireAuthorization(Policies.Hr);
        ann.MapDelete("/{id:int}", async (int id, HrmsDbContext db, CancellationToken ct) =>
        {
            var n = await db.Announcements.Where(a => a.Id == id).ExecuteDeleteAsync(ct);
            return n == 0 ? ApiErrors.NotFound("Announcement") : Results.NoContent();
        }).RequireAuthorization(Policies.Hr);

        // ---------- Audit log ----------
        app.MapGet("/api/audit", async (HrmsDbContext db, int page = 1, int pageSize = 50, CancellationToken ct = default) =>
        {
            pageSize = Math.Clamp(pageSize, 1, 200);
            var q = db.AuditLogs.AsNoTracking().OrderByDescending(a => a.Id);
            var total = await q.CountAsync(ct);
            var items = await q.Skip((Math.Max(1, page) - 1) * pageSize).Take(pageSize)
                .GroupJoin(db.Users, a => a.UserId, u => u.Id, (a, us) => new { a, us })
                .SelectMany(x => x.us.DefaultIfEmpty(), (x, u) => new
                {
                    x.a.Id, x.a.At, x.a.Action, x.a.Entity, x.a.EntityId, x.a.Details, x.a.IpAddress,
                    User = u != null ? u.Employee!.FirstName + " " + u.Employee.LastName : "System"
                }).ToListAsync(ct);
            return Results.Ok(new { items, total, page, pageSize });
        }).WithTags("Organisation").RequireAuthorization(Policies.Hr);
    }
}
