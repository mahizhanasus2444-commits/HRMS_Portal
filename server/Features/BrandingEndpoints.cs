using System.Text.RegularExpressions;
using Hrms.Api.Common;
using Hrms.Api.Data;
using Microsoft.EntityFrameworkCore;

namespace Hrms.Api.Features;

/// <summary>Per-company branding (colours, login style) and festival themes.</summary>
public static partial class BrandingEndpoints
{
    public static readonly string[] ThemeKeys =
        ["newyear", "pongal", "republic", "holi", "eid", "tamilnewyear", "independence", "onam", "ganesh", "navaratri", "diwali", "christmas"];

    [GeneratedRegex("^#[0-9a-fA-F]{6}$")] private static partial Regex Hex();
    [GeneratedRegex("^[a-z0-9][a-z0-9-]{1,38}$")] private static partial Regex Slug();

    public record CompanyInput(string Code, string Name, string? ShortName, string? Tagline, string? Website, string Palette,
        string BrandColor, string DeepColor, string GlowColor, string AccentColor, LoginStyle LoginStyle, ThemeMode DefaultMode,
        bool FestivalThemes, bool IsDefault, bool IsActive);
    public record FestivalInput(string Name, string ThemeKey, DateOnly StartDate, DateOnly EndDate, string? Greeting, int? CompanyId, bool IsActive);

    private static object Public(Company c) => new
    {
        c.Id, c.Code, c.Name, shortName = c.ShortName ?? c.Name, c.Tagline, c.Website, c.Palette, c.BrandColor, c.DeepColor, c.GlowColor, c.AccentColor,
        loginStyle = c.LoginStyle.ToString(), defaultMode = c.DefaultMode.ToString(), c.FestivalThemes, c.IsDefault,
    };

    public static void MapBranding(this WebApplication app)
    {
        // ---- public: what the login page and the app shell need before (and after) sign-in
        app.MapGet("/api/public/branding", async (string? company, HrmsDbContext db, Clock clock, CancellationToken ct) =>
        {
            var companies = await db.Set<Company>().AsNoTracking().Where(c => c.IsActive).OrderByDescending(c => c.IsDefault).ThenBy(c => c.Name).ToListAsync(ct);
            if (companies.Count == 0) return Results.Ok(new { company = (object?)null, companies = Array.Empty<object>(), festival = (object?)null, upcoming = (object?)null });
            var current = companies.FirstOrDefault(c => string.Equals(c.Code, company, StringComparison.OrdinalIgnoreCase))
                          ?? companies.FirstOrDefault(c => c.IsDefault) ?? companies[0];
            var today = clock.Today;
            var fests = await db.Set<Festival>().AsNoTracking()
                .Where(f => f.IsActive && (f.CompanyId == null || f.CompanyId == current.Id) && f.EndDate >= today && f.StartDate <= today.AddDays(60))
                .OrderBy(f => f.StartDate).ToListAsync(ct);
            var active = current.FestivalThemes ? fests.FirstOrDefault(f => f.StartDate <= today) : null;
            var next = fests.FirstOrDefault(f => f.StartDate > today);
            object? F(Festival? f) => f is null ? null : new { f.Id, f.Name, f.ThemeKey, f.StartDate, f.EndDate, f.Greeting };
            return Results.Ok(new
            {
                company = Public(current),
                companies = companies.Select(c => new { c.Code, c.Name, shortName = c.ShortName ?? c.Name, c.BrandColor, c.DeepColor, c.GlowColor }),
                festival = F(active),
                upcoming = F(next),
            });
        }).AllowAnonymous();

        var g = app.MapGroup("/api/branding").WithTags("Branding").RequireAuthorization(Policies.Hr);

        g.MapGet("/companies", async (HrmsDbContext db, CancellationToken ct) =>
        {
            var counts = await db.Employees.AsNoTracking().Where(e => e.Status != EmployeeStatus.Exited)
                .GroupBy(e => e.CompanyId).Select(x => new { x.Key, n = x.Count() }).ToListAsync(ct);
            var list = await db.Set<Company>().AsNoTracking().OrderByDescending(c => c.IsDefault).ThenBy(c => c.Name).ToListAsync(ct);
            var defId = list.FirstOrDefault(c => c.IsDefault)?.Id;
            return Results.Ok(list.Select(c => new
            {
                c.Id, c.Code, c.Name, c.ShortName, c.Tagline, c.Website, c.Palette, c.BrandColor, c.DeepColor, c.GlowColor, c.AccentColor,
                loginStyle = c.LoginStyle.ToString(), defaultMode = c.DefaultMode.ToString(), c.FestivalThemes, c.IsDefault, c.IsActive,
                employees = counts.Where(x => x.Key == c.Id || (x.Key == null && c.Id == defId)).Sum(x => x.n),
            }));
        });

        g.MapPost("/companies", async (CompanyInput req, HrmsDbContext db, Audit audit, CancellationToken ct) =>
        {
            if (Validate(req) is { } bad) return bad;
            var code = req.Code.Trim().ToLowerInvariant();
            if (await db.Set<Company>().AnyAsync(c => c.Code == code, ct)) return ApiErrors.Validation("code", "This code is already used by another company.");
            var c = new Company { Code = code, Name = req.Name.Trim() };
            Apply(c, req);
            if (c.IsDefault) await ClearDefaultAsync(db, ct);
            db.Add(c);
            await db.SaveChangesAsync(ct);
            audit.Log("CompanyCreated", "Company", c.Id, c.Name);
            await db.SaveChangesAsync(ct);
            return Results.Ok(new { c.Id });
        });

        g.MapPut("/companies/{id:int}", async (int id, CompanyInput req, HrmsDbContext db, Audit audit, CancellationToken ct) =>
        {
            var c = await db.Set<Company>().FindAsync([id], ct);
            if (c is null) return ApiErrors.NotFound("Company");
            if (Validate(req) is { } bad) return bad;
            var code = req.Code.Trim().ToLowerInvariant();
            if (await db.Set<Company>().AnyAsync(x => x.Code == code && x.Id != id, ct)) return ApiErrors.Validation("code", "This code is already used by another company.");
            if (c.IsDefault && (!req.IsDefault || !req.IsActive)) return ApiErrors.Problem("Make another company the default first.");
            if (req.IsDefault && !c.IsDefault) await ClearDefaultAsync(db, ct);
            c.Code = code; c.Name = req.Name.Trim();
            Apply(c, req);
            audit.Log("CompanyUpdated", "Company", c.Id, c.Name);
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        });

        g.MapDelete("/companies/{id:int}", async (int id, HrmsDbContext db, Audit audit, CancellationToken ct) =>
        {
            var c = await db.Set<Company>().FindAsync([id], ct);
            if (c is null) return ApiErrors.NotFound("Company");
            if (c.IsDefault) return ApiErrors.Problem("The default company can't be deleted.");
            if (await db.Employees.AnyAsync(e => e.CompanyId == id, ct)) return ApiErrors.Problem("Move this company's employees to another company first, or deactivate it instead.");
            db.Remove(c);
            audit.Log("CompanyDeleted", "Company", id, c.Name);
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        });

        g.MapPost("/companies/{id:int}/employees", async (int id, AssignEmployees req, HrmsDbContext db, Audit audit, CancellationToken ct) =>
        {
            if (!await db.Set<Company>().AnyAsync(c => c.Id == id, ct)) return ApiErrors.NotFound("Company");
            var n = await db.Employees.Where(e => req.EmployeeIds.Contains(e.Id)).ExecuteUpdateAsync(s => s.SetProperty(e => e.CompanyId, id), ct);
            audit.Log("CompanyEmployeesAssigned", "Company", id, $"{n} employees");
            await db.SaveChangesAsync(ct);
            return Results.Ok(new { updated = n });
        });

        g.MapGet("/festivals", async (HrmsDbContext db, int? year, Clock clock, CancellationToken ct) =>
        {
            var y = year ?? clock.Today.Year;
            var list = await db.Set<Festival>().AsNoTracking().Where(f => f.StartDate.Year == y || f.EndDate.Year == y).OrderBy(f => f.StartDate)
                .Select(f => new { f.Id, f.Name, f.ThemeKey, f.StartDate, f.EndDate, f.Greeting, f.CompanyId, company = f.Company!.Name, f.IsActive }).ToListAsync(ct);
            return Results.Ok(list);
        });

        g.MapPost("/festivals", async (FestivalInput req, HrmsDbContext db, Audit audit, CancellationToken ct) =>
        {
            if (ValidateFestival(req) is { } bad) return bad;
            var f = new Festival { Name = req.Name.Trim(), ThemeKey = req.ThemeKey };
            ApplyFestival(f, req);
            db.Add(f);
            audit.Log("FestivalCreated", "Festival", null, f.Name);
            await db.SaveChangesAsync(ct);
            return Results.Ok(new { f.Id });
        });

        g.MapPut("/festivals/{id:int}", async (int id, FestivalInput req, HrmsDbContext db, Audit audit, CancellationToken ct) =>
        {
            var f = await db.Set<Festival>().FindAsync([id], ct);
            if (f is null) return ApiErrors.NotFound("Festival");
            if (ValidateFestival(req) is { } bad) return bad;
            f.Name = req.Name.Trim(); f.ThemeKey = req.ThemeKey;
            ApplyFestival(f, req);
            audit.Log("FestivalUpdated", "Festival", id, f.Name);
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        });

        g.MapDelete("/festivals/{id:int}", async (int id, HrmsDbContext db, Audit audit, CancellationToken ct) =>
        {
            var n = await db.Set<Festival>().Where(f => f.Id == id).ExecuteDeleteAsync(ct);
            if (n == 0) return ApiErrors.NotFound("Festival");
            audit.Log("FestivalDeleted", "Festival", id);
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        });
    }

    public record AssignEmployees(int[] EmployeeIds);

    private static IResult? Validate(CompanyInput r)
    {
        var e = new Dictionary<string, string[]>();
        if (string.IsNullOrWhiteSpace(r.Name)) e["name"] = ["Company name is required."];
        if (string.IsNullOrWhiteSpace(r.Code) || !Slug().IsMatch(r.Code.Trim().ToLowerInvariant())) e["code"] = ["Use 2–39 lowercase letters, digits or dashes."];
        foreach (var (k, v) in new[] { ("brandColor", r.BrandColor), ("deepColor", r.DeepColor), ("glowColor", r.GlowColor), ("accentColor", r.AccentColor) })
            if (string.IsNullOrEmpty(v) || !Hex().IsMatch(v)) e[k] = ["Use a colour like #9b2348."];
        if (r.ShortName?.Length > 24) e["shortName"] = ["Keep the short name under 24 characters."];
        return e.Count > 0 ? Results.ValidationProblem(e) : null;
    }

    private static void Apply(Company c, CompanyInput r)
    {
        c.ShortName = string.IsNullOrWhiteSpace(r.ShortName) ? null : r.ShortName.Trim();
        c.Tagline = string.IsNullOrWhiteSpace(r.Tagline) ? null : r.Tagline.Trim();
        c.Website = string.IsNullOrWhiteSpace(r.Website) ? null : r.Website.Trim();
        c.Palette = string.IsNullOrWhiteSpace(r.Palette) ? "custom" : r.Palette.Trim();
        c.BrandColor = r.BrandColor; c.DeepColor = r.DeepColor; c.GlowColor = r.GlowColor; c.AccentColor = r.AccentColor;
        c.LoginStyle = r.LoginStyle; c.DefaultMode = r.DefaultMode; c.FestivalThemes = r.FestivalThemes;
        c.IsDefault = r.IsDefault; c.IsActive = r.IsActive || r.IsDefault;
    }

    private static async Task ClearDefaultAsync(HrmsDbContext db, CancellationToken ct) =>
        await db.Set<Company>().Where(c => c.IsDefault).ExecuteUpdateAsync(s => s.SetProperty(c => c.IsDefault, false), ct);

    private static IResult? ValidateFestival(FestivalInput r)
    {
        var e = new Dictionary<string, string[]>();
        if (string.IsNullOrWhiteSpace(r.Name)) e["name"] = ["Festival name is required."];
        if (!ThemeKeys.Contains(r.ThemeKey)) e["themeKey"] = ["Pick a theme."];
        if (r.EndDate < r.StartDate) e["endDate"] = ["End date must be on or after the start date."];
        else if (r.EndDate.DayNumber - r.StartDate.DayNumber > 31) e["endDate"] = ["A festival theme can run for at most a month."];
        if (r.Greeting?.Length > 200) e["greeting"] = ["Keep the greeting under 200 characters."];
        return e.Count > 0 ? Results.ValidationProblem(e) : null;
    }

    private static void ApplyFestival(Festival f, FestivalInput r)
    {
        f.StartDate = r.StartDate; f.EndDate = r.EndDate; f.CompanyId = r.CompanyId; f.IsActive = r.IsActive;
        f.Greeting = string.IsNullOrWhiteSpace(r.Greeting) ? null : r.Greeting.Trim();
    }
}
