using System.Security.Claims;
using Hrms.Api.Data;
using Microsoft.EntityFrameworkCore;

namespace Hrms.Api.Common;

public sealed record Paged<T>(IReadOnlyList<T> Items, int Total, int Page, int PageSize);

public sealed class CompanyOptions
{
    public string Name { get; set; } = "STS";
    public string TimeZone { get; set; } = "Asia/Kolkata";
    public DayOfWeek[] WeekendDays { get; set; } = [DayOfWeek.Saturday, DayOfWeek.Sunday];
    public TimeOnly ShiftStart { get; set; } = new(9, 30);
    public TimeOnly ShiftEnd { get; set; } = new(18, 30);
    public int GraceMinutes { get; set; } = 15;
    public int HalfDayMinutes { get; set; } = 240;
    public int MonthlyPermissionMinutes { get; set; } = 240;
    public int MaxPermissionMinutesPerRequest { get; set; } = 120;
}

/// <summary>Company-local clock. All "today" logic goes through here so the server's own timezone never matters.</summary>
public sealed class Clock(CompanyOptions options)
{
    private readonly TimeZoneInfo _tz = ResolveTz(options.TimeZone);

    private static TimeZoneInfo ResolveTz(string id)
    {
        try { return TimeZoneInfo.FindSystemTimeZoneById(id); }
        catch { return TimeZoneInfo.FindSystemTimeZoneById("India Standard Time"); }
    }

    public DateTime UtcNow => DateTime.UtcNow;
    public DateTime LocalNow => TimeZoneInfo.ConvertTimeFromUtc(DateTime.UtcNow, _tz);
    public DateOnly Today => DateOnly.FromDateTime(LocalNow);
    public DateTime ToLocal(DateTime utc) => TimeZoneInfo.ConvertTimeFromUtc(DateTime.SpecifyKind(utc, DateTimeKind.Utc), _tz);
    public DateTime ToUtc(DateOnly date, TimeOnly time) =>
        TimeZoneInfo.ConvertTimeToUtc(DateTime.SpecifyKind(date.ToDateTime(time), DateTimeKind.Unspecified), _tz);

    public static DateOnly WeekStart(DateOnly d) => d.AddDays(-(((int)d.DayOfWeek + 6) % 7)); // Monday
}

public sealed class WorkCalendar(HrmsDbContext db, CompanyOptions options)
{
    public bool IsWeekend(DateOnly d) => options.WeekendDays.Contains(d.DayOfWeek);

    public async Task<HashSet<DateOnly>> HolidaysAsync(DateOnly from, DateOnly to, CancellationToken ct = default) =>
        (await db.Holidays.AsNoTracking().Where(h => !h.IsOptional && h.Date >= from && h.Date <= to).Select(h => h.Date).ToListAsync(ct)).ToHashSet();

    public async Task<decimal> WorkingDaysAsync(DateOnly from, DateOnly to, HalfDaySession half, CancellationToken ct = default)
    {
        if (half != HalfDaySession.None) return from == to && !IsWeekend(from) ? 0.5m : 0;
        var holidays = await HolidaysAsync(from, to, ct);
        decimal days = 0;
        for (var d = from; d <= to; d = d.AddDays(1))
            if (!IsWeekend(d) && !holidays.Contains(d)) days++;
        return days;
    }
}

public sealed class CurrentUser(IHttpContextAccessor accessor)
{
    private ClaimsPrincipal User => accessor.HttpContext?.User ?? new ClaimsPrincipal();
    public int UserId => int.Parse(User.FindFirstValue(ClaimTypes.NameIdentifier) ?? "0");
    public int EmployeeId => int.Parse(User.FindFirstValue("emp") ?? "0");
    public Role Role => Enum.TryParse<Role>(User.FindFirstValue(ClaimTypes.Role), out var r) ? r : Role.Employee;
    public bool IsHr => Role is Role.HR or Role.Admin;
    public bool IsManagerOrAbove => Role >= Role.Manager;
    public string? Ip => accessor.HttpContext?.Connection.RemoteIpAddress?.ToString();
}

/// <summary>Central place for "who may see / act on whose data" rules.</summary>
public sealed class AccessPolicy(HrmsDbContext db, CurrentUser me)
{
    public async Task<bool> CanViewEmployeeAsync(int employeeId, CancellationToken ct = default)
    {
        if (employeeId == me.EmployeeId || me.IsHr) return true;
        if (me.Role != Role.Manager) return false;
        return await IsInReportingLineAsync(employeeId, ct);
    }

    /// <summary>The approver for a request is the employee's manager (any level up), or HR/Admin. Nobody approves their own.</summary>
    public async Task<bool> CanApproveForAsync(int employeeId, CancellationToken ct = default)
    {
        if (employeeId == me.EmployeeId) return false;
        if (me.IsHr) return true;
        if (me.Role != Role.Manager) return false;
        return await IsInReportingLineAsync(employeeId, ct);
    }

    private async Task<bool> IsInReportingLineAsync(int employeeId, CancellationToken ct)
    {
        var current = employeeId;
        for (var depth = 0; depth < 8; depth++)
        {
            var managerId = await db.Employees.AsNoTracking().Where(e => e.Id == current).Select(e => e.ManagerId).FirstOrDefaultAsync(ct);
            if (managerId is null) return false;
            if (managerId == me.EmployeeId) return true;
            current = managerId.Value;
        }
        return false;
    }

    /// <summary>Employee ids whose requests the current user may approve (HR/Admin: null = everyone except self).</summary>
    public async Task<List<int>?> ApprovableEmployeeIdsAsync(CancellationToken ct = default)
    {
        if (me.IsHr) return null;
        if (me.Role != Role.Manager) return [];
        var result = new List<int>();
        var frontier = new List<int> { me.EmployeeId };
        for (var depth = 0; depth < 8 && frontier.Count > 0; depth++)
        {
            var next = await db.Employees.AsNoTracking().Where(e => e.ManagerId != null && frontier.Contains(e.ManagerId.Value)).Select(e => e.Id).ToListAsync(ct);
            next = next.Except(result).ToList();
            result.AddRange(next);
            frontier = next;
        }
        return result;
    }
}

public sealed class Audit(HrmsDbContext db, CurrentUser me)
{
    public void Log(string action, string entity, object? entityId = null, string? details = null) =>
        db.AuditLogs.Add(new AuditLog
        {
            UserId = me.UserId == 0 ? null : me.UserId,
            Action = action,
            Entity = entity,
            EntityId = entityId?.ToString(),
            Details = details is { Length: > 3900 } ? details[..3900] : details,
            IpAddress = me.Ip
        });

    public void Notify(int employeeId, string title, string message, string? link = null) =>
        db.Notifications.Add(new Notification { EmployeeId = employeeId, Title = title, Message = message, Link = link });
}

public static class ApiErrors
{
    public static IResult Validation(string field, string message) =>
        Results.ValidationProblem(new Dictionary<string, string[]> { [field] = [message] });

    public static IResult Problem(string message, int status = StatusCodes.Status400BadRequest) =>
        Results.Problem(detail: message, statusCode: status);

    public static IResult Forbidden(string message = "You do not have access to this resource.") =>
        Results.Problem(detail: message, statusCode: StatusCodes.Status403Forbidden);

    public static IResult NotFound(string what = "Record") =>
        Results.Problem(detail: $"{what} not found.", statusCode: StatusCodes.Status404NotFound);
}

public static class Policies
{
    public const string Hr = "hr";
    public const string Manager = "manager";
}
