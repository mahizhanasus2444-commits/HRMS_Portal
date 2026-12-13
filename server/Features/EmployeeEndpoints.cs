using System.Net.Mail;
using System.Security.Cryptography;
using System.Text;
using Hrms.Api.Common;
using Hrms.Api.Data;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;

namespace Hrms.Api.Features;

public static class EmployeeEndpoints
{
    public record EmployeeListItem(int Id, string EmployeeCode, string Name, string Email, string? Phone, int DepartmentId, string Department,
        string Designation, string Status, string WorkMode, string EmploymentType, int? ManagerId, string? ManagerName, DateOnly DateOfJoining, string? WorkLocation);

    public record EmployeeDetail(int Id, string EmployeeCode, string FirstName, string LastName, string Name, string Email, string? Phone,
        string Gender, DateOnly? DateOfBirth, DateOnly DateOfJoining, DateOnly? DateOfExit, int DepartmentId, string Department,
        int DesignationId, string Designation, int? ManagerId, string? ManagerName, string EmploymentType, string Status, string WorkMode,
        string? WorkLocation, string? Address, string? BloodGroup, string? EmergencyContactName, string? EmergencyContactPhone,
        string? Skills, string? Bio, string? Role, bool CanEdit, bool CanViewPrivate, int DirectReports);

    public record UpsertEmployee(string FirstName, string LastName, string Email, string? Phone, Gender Gender, DateOnly? DateOfBirth,
        DateOnly DateOfJoining, DateOnly? DateOfExit, int DepartmentId, int DesignationId, int? ManagerId, EmploymentType EmploymentType,
        EmployeeStatus Status, WorkMode WorkMode, string? WorkLocation, string? Address, string? BloodGroup, string? EmergencyContactName,
        string? EmergencyContactPhone, string? Skills, string? Bio, Role? Role, string? EmployeeCode);

    public record UpdateMyProfile(string? Phone, string? Address, string? BloodGroup, string? EmergencyContactName, string? EmergencyContactPhone, string? Skills, string? Bio);
    public record CreatedEmployee(int Id, string EmployeeCode, string TemporaryPassword);
    public record OrgNode(int Id, string Name, string Designation, string Department, int? ManagerId, string Status);

    public static void MapEmployees(this IEndpointRouteBuilder app)
    {
        var g = app.MapGroup("/api/employees").WithTags("Employees").RequireAuthorization();

        g.MapGet("/", async (HrmsDbContext db, string? search, int? departmentId, EmployeeStatus? status, WorkMode? workMode,
            string? sort, int page = 1, int pageSize = 25, CancellationToken ct = default) =>
        {
            pageSize = Math.Clamp(pageSize, 1, 200);
            page = Math.Max(1, page);
            var q = db.Employees.AsNoTracking();
            if (!string.IsNullOrWhiteSpace(search))
            {
                var s = search.Trim();
                q = q.Where(e => e.FirstName.Contains(s) || e.LastName.Contains(s) || e.EmployeeCode.Contains(s) || e.Email.Contains(s)
                                 || e.Designation!.Title.Contains(s) || (e.Skills != null && e.Skills.Contains(s)));
            }
            if (departmentId is not null) q = q.Where(e => e.DepartmentId == departmentId);
            if (status is not null) q = q.Where(e => e.Status == status);
            else q = q.Where(e => e.Status != EmployeeStatus.Exited);
            if (workMode is not null) q = q.Where(e => e.WorkMode == workMode);

            q = sort switch
            {
                "code" => q.OrderBy(e => e.EmployeeCode),
                "joining" => q.OrderByDescending(e => e.DateOfJoining),
                "department" => q.OrderBy(e => e.Department!.Name).ThenBy(e => e.FirstName),
                _ => q.OrderBy(e => e.FirstName).ThenBy(e => e.LastName)
            };

            var total = await q.CountAsync(ct);
            var items = await q.Skip((page - 1) * pageSize).Take(pageSize).Select(e => new EmployeeListItem(
                e.Id, e.EmployeeCode, e.FirstName + " " + e.LastName, e.Email, e.Phone, e.DepartmentId, e.Department!.Name,
                e.Designation!.Title, e.Status.ToString(), e.WorkMode.ToString(), e.EmploymentType.ToString(), e.ManagerId,
                e.Manager != null ? e.Manager.FirstName + " " + e.Manager.LastName : null, e.DateOfJoining, e.WorkLocation)).ToListAsync(ct);
            return Results.Ok(new Paged<EmployeeListItem>(items, total, page, pageSize));
        });

        g.MapGet("/lookup", async (HrmsDbContext db, CancellationToken ct) =>
            Results.Ok(await db.Employees.AsNoTracking().Where(e => e.Status != EmployeeStatus.Exited)
                .OrderBy(e => e.FirstName)
                .Select(e => new { e.Id, e.EmployeeCode, Name = e.FirstName + " " + e.LastName, Department = e.Department!.Name, Designation = e.Designation!.Title })
                .ToListAsync(ct)));

        g.MapGet("/org-chart", async (HrmsDbContext db, CancellationToken ct) =>
            Results.Ok(await db.Employees.AsNoTracking().Where(e => e.Status != EmployeeStatus.Exited)
                .Select(e => new OrgNode(e.Id, e.FirstName + " " + e.LastName, e.Designation!.Title, e.Department!.Name, e.ManagerId, e.Status.ToString()))
                .ToListAsync(ct)));

        g.MapGet("/{id:int}", async (int id, HrmsDbContext db, CurrentUser me, AccessPolicy access, CancellationToken ct) =>
        {
            var e = await db.Employees.AsNoTracking().Include(x => x.Department).Include(x => x.Designation).Include(x => x.Manager)
                .FirstOrDefaultAsync(x => x.Id == id, ct);
            if (e is null) return ApiErrors.NotFound("Employee");
            var canPrivate = await access.CanViewEmployeeAsync(id, ct);
            var role = me.IsHr ? await db.Users.Where(u => u.EmployeeId == id).Select(u => u.Role.ToString()).FirstOrDefaultAsync(ct) : null;
            var reports = await db.Employees.CountAsync(x => x.ManagerId == id && x.Status != EmployeeStatus.Exited, ct);
            return Results.Ok(ToDetail(e, canPrivate, me.IsHr, role, reports));
        });

        g.MapGet("/{id:int}/team", async (int id, HrmsDbContext db, CancellationToken ct) =>
            Results.Ok(await db.Employees.AsNoTracking().Where(e => e.ManagerId == id && e.Status != EmployeeStatus.Exited)
                .OrderBy(e => e.FirstName)
                .Select(e => new { e.Id, Name = e.FirstName + " " + e.LastName, Designation = e.Designation!.Title, e.Email })
                .ToListAsync(ct)));

        g.MapPost("/", async (UpsertEmployee req, HrmsDbContext db, Audit audit, CancellationToken ct) =>
        {
            var error = await ValidateAsync(req, db, null, ct);
            if (error is not null) return error;

            var code = string.IsNullOrWhiteSpace(req.EmployeeCode) ? await NextCodeAsync(db, ct) : req.EmployeeCode.Trim().ToUpperInvariant();
            if (await db.Employees.AnyAsync(e => e.EmployeeCode == code, ct)) return ApiErrors.Validation("employeeCode", "Employee code already exists.");

            var e = new Employee { EmployeeCode = code, FirstName = "", LastName = "", Email = "" };
            Apply(e, req);
            db.Employees.Add(e);
            await db.SaveChangesAsync(ct);

            var tempPassword = GenerateTempPassword();
            var user = new AppUser { EmployeeId = e.Id, Email = e.Email, PasswordHash = "", Role = req.Role ?? Role.Employee, MustChangePassword = true };
            user.PasswordHash = new PasswordHasher<AppUser>().HashPassword(user, tempPassword);
            db.Users.Add(user);
            await SeedAllocationsAsync(db, e.Id, ct);
            audit.Log("Create", "Employee", e.Id, $"{e.EmployeeCode} {e.FullName}");
            await db.SaveChangesAsync(ct);
            return Results.Created($"/api/employees/{e.Id}", new CreatedEmployee(e.Id, e.EmployeeCode, tempPassword));
        }).RequireAuthorization(Policies.Hr);

        g.MapPut("/{id:int}", async (int id, UpsertEmployee req, HrmsDbContext db, Audit audit, CurrentUser me, CancellationToken ct) =>
        {
            var e = await db.Employees.FirstOrDefaultAsync(x => x.Id == id, ct);
            if (e is null) return ApiErrors.NotFound("Employee");
            var user = await db.Users.FirstOrDefaultAsync(u => u.EmployeeId == id, ct);
            if (user?.Role == Role.Admin && me.Role != Role.Admin) return ApiErrors.Forbidden("Only an Admin can edit an Admin's record.");
            var error = await ValidateAsync(req, db, id, ct);
            if (error is not null) return error;
            Apply(e, req);
            e.UpdatedAt = DateTime.UtcNow;

            if (user is not null)
            {
                user.Email = e.Email;
                user.IsActive = e.Status != EmployeeStatus.Exited;
                if (req.Role is { } role && role != user.Role)
                {
                    if ((role == Role.Admin || user.Role == Role.Admin) && me.Role != Role.Admin)
                        return ApiErrors.Forbidden("Only an Admin can grant or remove the Admin role.");
                    if (user.Id == me.UserId) return ApiErrors.Forbidden("You cannot change your own role.");
                    audit.Log("RoleChange", "User", user.Id, $"{user.Role} -> {role}");
                    user.Role = role;
                }
            }
            audit.Log("Update", "Employee", e.Id);
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        }).RequireAuthorization(Policies.Hr);

        g.MapPut("/me", async (UpdateMyProfile req, HrmsDbContext db, CurrentUser me, Audit audit, CancellationToken ct) =>
        {
            var e = await db.Employees.FirstAsync(x => x.Id == me.EmployeeId, ct);
            e.Phone = Clean(req.Phone, 20);
            e.Address = Clean(req.Address, 400);
            e.BloodGroup = Clean(req.BloodGroup, 5);
            e.EmergencyContactName = Clean(req.EmergencyContactName, 100);
            e.EmergencyContactPhone = Clean(req.EmergencyContactPhone, 20);
            e.Skills = Clean(req.Skills, 400);
            e.Bio = Clean(req.Bio, 2000);
            e.UpdatedAt = DateTime.UtcNow;
            audit.Log("UpdateSelf", "Employee", e.Id);
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        });

        g.MapPost("/{id:int}/reset-password", async (int id, HrmsDbContext db, Audit audit, CurrentUser me, CancellationToken ct) =>
        {
            var user = await db.Users.FirstOrDefaultAsync(u => u.EmployeeId == id, ct);
            if (user is null) return ApiErrors.NotFound("User account");
            if (user.Role == Role.Admin && me.Role != Role.Admin) return ApiErrors.Forbidden();
            var temp = GenerateTempPassword();
            user.PasswordHash = new PasswordHasher<AppUser>().HashPassword(user, temp);
            user.MustChangePassword = true;
            user.LockedUntil = null;
            user.FailedLogins = 0;
            await db.RefreshTokens.Where(t => t.UserId == user.Id && t.RevokedAt == null)
                .ExecuteUpdateAsync(s => s.SetProperty(t => t.RevokedAt, DateTime.UtcNow), ct);
            audit.Log("ResetPassword", "User", user.Id);
            await db.SaveChangesAsync(ct);
            return Results.Ok(new { temporaryPassword = temp });
        }).RequireAuthorization(Policies.Hr);

        g.MapGet("/export", async (HrmsDbContext db, Audit audit, CancellationToken ct) =>
        {
            var rows = await db.Employees.AsNoTracking().OrderBy(e => e.EmployeeCode).Select(e => new
            {
                e.EmployeeCode, Name = e.FirstName + " " + e.LastName, e.Email, e.Phone, Department = e.Department!.Name,
                Designation = e.Designation!.Title, e.Status, e.EmploymentType, e.WorkMode, e.DateOfJoining,
                Manager = e.Manager != null ? e.Manager.FirstName + " " + e.Manager.LastName : ""
            }).ToListAsync(ct);
            var sb = new StringBuilder("Code,Name,Email,Phone,Department,Designation,Status,Type,WorkMode,Joined,Manager\n");
            foreach (var r in rows)
                sb.AppendLine(string.Join(',', new object?[] { r.EmployeeCode, r.Name, r.Email, r.Phone, r.Department, r.Designation, r.Status, r.EmploymentType, r.WorkMode, r.DateOfJoining.ToString("yyyy-MM-dd"), r.Manager }.Select(Csv)));
            audit.Log("Export", "Employee", null, $"{rows.Count} rows");
            await db.SaveChangesAsync(ct);
            return Results.File(Encoding.UTF8.GetPreamble().Concat(Encoding.UTF8.GetBytes(sb.ToString())).ToArray(), "text/csv", $"employees-{DateTime.UtcNow:yyyyMMdd}.csv");
        }).RequireAuthorization(Policies.Hr);
    }

    /// <summary>CSV-safe cell: quotes, and neutralises spreadsheet formula injection.</summary>
    public static string Csv(object? v)
    {
        var s = v?.ToString() ?? "";
        if (s.Length > 0 && "=+-@\t\r".Contains(s[0])) s = "'" + s;
        return s.IndexOfAny([',', '"', '\n', '\r']) >= 0 ? $"\"{s.Replace("\"", "\"\"")}\"" : s;
    }

    private static EmployeeDetail ToDetail(Employee e, bool canPrivate, bool canEdit, string? role, int reports) => new(
        e.Id, e.EmployeeCode, e.FirstName, e.LastName, e.FullName, e.Email, e.Phone, e.Gender.ToString(),
        canPrivate ? e.DateOfBirth : null, e.DateOfJoining, e.DateOfExit, e.DepartmentId, e.Department?.Name ?? "",
        e.DesignationId, e.Designation?.Title ?? "", e.ManagerId, e.Manager?.FullName, e.EmploymentType.ToString(), e.Status.ToString(),
        e.WorkMode.ToString(), e.WorkLocation, canPrivate ? e.Address : null, canPrivate ? e.BloodGroup : null,
        canPrivate ? e.EmergencyContactName : null, canPrivate ? e.EmergencyContactPhone : null, e.Skills, e.Bio, role, canEdit, canPrivate, reports);

    private static void Apply(Employee e, UpsertEmployee r)
    {
        e.FirstName = r.FirstName.Trim();
        e.LastName = r.LastName.Trim();
        e.Email = r.Email.Trim().ToLowerInvariant();
        e.Phone = Clean(r.Phone, 20);
        e.Gender = r.Gender;
        e.DateOfBirth = r.DateOfBirth;
        e.DateOfJoining = r.DateOfJoining;
        e.DateOfExit = r.DateOfExit;
        e.DepartmentId = r.DepartmentId;
        e.DesignationId = r.DesignationId;
        e.ManagerId = r.ManagerId;
        e.EmploymentType = r.EmploymentType;
        e.Status = r.Status;
        e.WorkMode = r.WorkMode;
        e.WorkLocation = Clean(r.WorkLocation, 100);
        e.Address = Clean(r.Address, 400);
        e.BloodGroup = Clean(r.BloodGroup, 5);
        e.EmergencyContactName = Clean(r.EmergencyContactName, 100);
        e.EmergencyContactPhone = Clean(r.EmergencyContactPhone, 20);
        e.Skills = Clean(r.Skills, 400);
        e.Bio = Clean(r.Bio, 2000);
    }

    private static async Task<IResult?> ValidateAsync(UpsertEmployee r, HrmsDbContext db, int? id, CancellationToken ct)
    {
        var errors = new Dictionary<string, string[]>();
        if (string.IsNullOrWhiteSpace(r.FirstName)) errors["firstName"] = ["First name is required."];
        if (string.IsNullOrWhiteSpace(r.LastName)) errors["lastName"] = ["Last name is required."];
        if (string.IsNullOrWhiteSpace(r.Email) || !MailAddress.TryCreate(r.Email.Trim(), out _)) errors["email"] = ["A valid email is required."];
        else if (await db.Employees.AnyAsync(e => e.Email == r.Email.Trim().ToLower() && e.Id != id, ct)) errors["email"] = ["Email is already used by another employee."];
        if (!await db.Departments.AnyAsync(d => d.Id == r.DepartmentId, ct)) errors["departmentId"] = ["Select a department."];
        if (!await db.Designations.AnyAsync(d => d.Id == r.DesignationId, ct)) errors["designationId"] = ["Select a designation."];
        if (r.ManagerId is { } m)
        {
            if (m == id) errors["managerId"] = ["An employee cannot report to themselves."];
            else if (!await db.Employees.AnyAsync(e => e.Id == m, ct)) errors["managerId"] = ["Manager not found."];
        }
        if (r.DateOfBirth is { } dob && dob > DateOnly.FromDateTime(DateTime.Today).AddYears(-14)) errors["dateOfBirth"] = ["Date of birth looks invalid."];
        if (r.DateOfExit is { } exit && exit < r.DateOfJoining) errors["dateOfExit"] = ["Exit date cannot be before joining date."];
        return errors.Count > 0 ? Results.ValidationProblem(errors) : null;
    }

    private static async Task<string> NextCodeAsync(HrmsDbContext db, CancellationToken ct)
    {
        var codes = await db.Employees.Where(e => e.EmployeeCode.StartsWith("STS-")).Select(e => e.EmployeeCode).ToListAsync(ct);
        var max = codes.Select(c => int.TryParse(c[4..], out var n) ? n : 0).DefaultIfEmpty(0).Max();
        return $"STS-{max + 1:D4}";
    }

    public static async Task SeedAllocationsAsync(HrmsDbContext db, int employeeId, CancellationToken ct)
    {
        var year = DateTime.UtcNow.Year;
        foreach (var t in await db.LeaveTypes.Where(t => t.IsActive).ToListAsync(ct))
            db.LeaveAllocations.Add(new LeaveAllocation { EmployeeId = employeeId, LeaveTypeId = t.Id, Year = year, Allocated = t.AnnualQuota });
    }

    private static string GenerateTempPassword()
    {
        const string alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
        var chars = Enumerable.Range(0, 10).Select(_ => alphabet[RandomNumberGenerator.GetInt32(alphabet.Length)]).ToArray();
        return $"{new string(chars)}#{RandomNumberGenerator.GetInt32(10, 99)}Aa";
    }

    private static string? Clean(string? s, int max)
    {
        if (string.IsNullOrWhiteSpace(s)) return null;
        s = s.Trim();
        return s.Length > max ? s[..max] : s;
    }
}
