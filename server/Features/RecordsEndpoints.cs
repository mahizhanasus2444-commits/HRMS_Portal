using Hrms.Api.Common;
using Hrms.Api.Data;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Microsoft.Net.Http.Headers;

namespace Hrms.Api.Features;

/// <summary>
/// Records module: employee documents (checklist, upload, verification), background verification, recruitment
/// (openings, candidates, interviews) and ID-card data.
/// </summary>
public static class RecordsEndpoints
{
    // ---------------- DTOs ----------------
    public record UpsertDocumentType(string Name, DocumentCategory Category, string? Description, bool IsRequired, bool AllEmployees, int SortOrder, bool IsActive);
    public record ReviewDocument(DocumentVerification Status, string? Note);

    public record UpsertBgvType(string Name, string? Description, int SortOrder, bool IsActive);
    public record InitiateBgv(int EmployeeId, int[] CheckTypeIds, DateOnly? InitiatedOn, string? Agency, string? Notes);
    public record UpdateBgv(BgvStatus Status, string? Agency, DateOnly InitiatedOn, DateOnly? CompletedOn, string? Notes, string? Note);

    public record UpsertOpening(string Title, int DepartmentId, int? DesignationId, int Positions, string? Location, EmploymentType EmploymentType,
        JobOpeningStatus Status, int? HiringManagerId, string? Description);
    public record UpsertCandidate(string Name, string Email, string? Phone, DateOnly? DateOfBirth, Gender? Gender, string? Location,
        string? HighestQualification, string? Institute, decimal? ScorePercent, decimal? ExperienceYears, string? CurrentCompany,
        decimal? CurrentSalary, decimal? ExpectedSalary, int? NoticePeriodDays, string? Skills, string? Languages, CandidateSource Source,
        int? OpeningId, CandidateStage? Stage, int? Rating, string? Notes);
    public record MoveStage(CandidateStage Stage, string? Note);
    public record UpsertInterview(int CandidateId, string RoundName, DateTime ScheduledAt, int? DurationMinutes, int InterviewerId,
        InterviewMode Mode, string? LocationOrLink, InterviewStatus? Status, string? Feedback, int? Rating, InterviewResult? Result);
    public record InterviewFeedback(InterviewStatus Status, string? Feedback, int? Rating, InterviewResult Result);

    private const long MultipartLimit = 105L * 1024 * 1024;

    public static void MapRecords(this WebApplication app)
    {
        RecordsStorage.Configure(app.Environment.ContentRootPath);
        MapDocuments(app);
        MapBgv(app);
        MapRecruitment(app);
    }

    // =================================================================================================================
    // Documents
    // =================================================================================================================
    private static void MapDocuments(WebApplication app)
    {
        var g = app.MapGroup("/api/documents").WithTags("Documents").RequireAuthorization();

        g.MapGet("/types", async (bool? all, HrmsDbContext db, CurrentUser me, CancellationToken ct) =>
        {
            var q = db.Set<DocumentType>().AsNoTracking();
            if (!(all == true && me.IsHr)) q = q.Where(t => t.IsActive);
            return Results.Ok(await q.OrderBy(t => t.SortOrder).ThenBy(t => t.Name).ToListAsync(ct));
        });

        g.MapPost("/types", async (UpsertDocumentType r, HrmsDbContext db, Audit audit, CancellationToken ct) =>
        {
            var name = r.Name?.Trim() ?? "";
            if (name.Length < 2) return ApiErrors.Validation("name", "Name is required.");
            if (await db.Set<DocumentType>().AnyAsync(t => t.Name == name, ct)) return ApiErrors.Validation("name", "A document type with this name already exists.");
            var t = new DocumentType { Name = name, Category = r.Category, Description = r.Description?.Trim(), IsRequired = r.IsRequired, AllEmployees = r.AllEmployees, SortOrder = r.SortOrder, IsActive = r.IsActive };
            db.Add(t);
            audit.Log("Create", "DocumentType", null, name);
            await db.SaveChangesAsync(ct);
            return Results.Created($"/api/documents/types/{t.Id}", t);
        }).RequireAuthorization(Policies.Hr);

        g.MapPut("/types/{id:int}", async (int id, UpsertDocumentType r, HrmsDbContext db, Audit audit, CancellationToken ct) =>
        {
            var t = await db.Set<DocumentType>().FindAsync([id], ct);
            if (t is null) return ApiErrors.NotFound("Document type");
            var name = r.Name?.Trim() ?? "";
            if (name.Length < 2) return ApiErrors.Validation("name", "Name is required.");
            if (await db.Set<DocumentType>().AnyAsync(x => x.Name == name && x.Id != id, ct)) return ApiErrors.Validation("name", "A document type with this name already exists.");
            t.Name = name; t.Category = r.Category; t.Description = r.Description?.Trim(); t.IsRequired = r.IsRequired;
            t.AllEmployees = r.AllEmployees; t.SortOrder = r.SortOrder; t.IsActive = r.IsActive;
            audit.Log("Update", "DocumentType", id);
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        }).RequireAuthorization(Policies.Hr);

        // Checklist for one employee (self by default).
        g.MapGet("/", async (int? employeeId, HrmsDbContext db, CurrentUser me, AccessPolicy access, CancellationToken ct) =>
        {
            var empId = employeeId ?? me.EmployeeId;
            if (!await access.CanViewEmployeeAsync(empId, ct)) return ApiErrors.Forbidden();
            var emp = await db.Employees.AsNoTracking().Where(e => e.Id == empId)
                .Select(e => new { e.Id, Name = e.FirstName + " " + e.LastName, e.EmployeeCode, Department = e.Department!.Name, Designation = e.Designation!.Title, Status = e.Status.ToString() })
                .FirstOrDefaultAsync(ct);
            if (emp is null) return ApiErrors.NotFound("Employee");
            var types = await db.Set<DocumentType>().AsNoTracking().Where(t => t.IsActive).OrderBy(t => t.SortOrder).ThenBy(t => t.Name).ToListAsync(ct);
            var docs = await db.Set<EmployeeDocument>().AsNoTracking().Where(d => d.EmployeeId == empId)
                .OrderByDescending(d => d.UploadedAt).Select(DocProjection(me.EmployeeId, me.IsHr)).ToListAsync(ct);

            var rows = types.Select(t =>
            {
                var files = docs.Where(d => d.DocumentTypeId == t.Id).ToList();
                return new
                {
                    t.Id, t.Name, Category = t.Category.ToString(), t.Description, t.IsRequired, t.SortOrder,
                    Status = TypeState(files.Select(f => f.Status)), Files = files
                };
            }).ToList();
            var required = rows.Where(r => r.IsRequired).ToList();
            return Results.Ok(new
            {
                Employee = emp, IsSelf = empId == me.EmployeeId, CanManage = me.IsHr,
                Types = rows,
                RequiredTotal = required.Count,
                RequiredUploaded = required.Count(r => r.Status is "Verified" or "Pending"),
                RequiredVerified = required.Count(r => r.Status == "Verified"),
                TotalFiles = docs.Count
            });
        });

        g.MapPost("/upload", async (HttpRequest req, HrmsDbContext db, CurrentUser me, Audit audit, CancellationToken ct) =>
        {
            if (!req.HasFormContentType) return ApiErrors.Problem("Expected multipart/form-data.");
            var form = await req.ReadFormAsync(ct);
            var empId = int.TryParse(form["employeeId"], out var e) ? e : me.EmployeeId;
            if (empId != me.EmployeeId && !me.IsHr) return ApiErrors.Forbidden("Only HR can upload documents for someone else.");
            if (!int.TryParse(form["documentTypeId"], out var typeId)) return ApiErrors.Validation("documentTypeId", "Select a document type.");
            var type = await db.Set<DocumentType>().AsNoTracking().FirstOrDefaultAsync(t => t.Id == typeId && t.IsActive, ct);
            if (type is null) return ApiErrors.Validation("documentTypeId", "Select a valid document type.");
            if (!await db.Employees.AnyAsync(x => x.Id == empId, ct)) return ApiErrors.NotFound("Employee");

            DateOnly? effective = null;
            var em = form["effectiveMonth"].ToString();
            if (!string.IsNullOrWhiteSpace(em))
            {
                if (!DateOnly.TryParse(em.Length == 7 ? em + "-01" : em, System.Globalization.CultureInfo.InvariantCulture, out var d))
                    return ApiErrors.Validation("effectiveMonth", "Invalid month.");
                effective = new DateOnly(d.Year, d.Month, 1);
            }

            var files = form.Files;
            if (files.Count == 0) return ApiErrors.Validation("files", "Choose at least one file.");
            if (files.Count > 10) return ApiErrors.Validation("files", "Upload at most 10 files at a time.");
            var err = await ValidateFilesAsync(files, ct);
            if (err is not null) return ApiErrors.Validation("files", err);

            var created = new List<EmployeeDocument>();
            try
            {
                foreach (var f in files)
                {
                    var ext = Path.GetExtension(f.FileName).ToLowerInvariant();
                    await using var s = f.OpenReadStream();
                    var path = await RecordsStorage.SaveAsync(s, Path.Combine(empId.ToString(), typeId.ToString()), ext, ct);
                    var doc = new EmployeeDocument
                    {
                        EmployeeId = empId, DocumentTypeId = typeId, OriginalName = RecordsStorage.SafeDisplayName(f.FileName), StoredPath = path,
                        ContentType = RecordsStorage.ContentTypeFor(ext), SizeBytes = f.Length, UploadedById = me.EmployeeId,
                        EffectiveMonth = effective, Status = DocumentVerification.Pending
                    };
                    created.Add(doc);
                    db.Add(doc);
                }
                if (empId != me.EmployeeId) audit.Notify(empId, "Document added", $"HR uploaded {type.Name} to your documents.", "/documents");
                await db.SaveChangesAsync(ct);
            }
            catch
            {
                foreach (var d in created) RecordsStorage.TryDelete(d.StoredPath);
                throw;
            }
            audit.Log("Upload", "EmployeeDocument", string.Join(",", created.Select(c => c.Id)), $"emp {empId} {type.Name} x{created.Count}");
            await db.SaveChangesAsync(ct);
            return Results.Ok(new { Ids = created.Select(c => c.Id) });
        }).DisableAntiforgery().WithMetadata(new RequestSizeLimitAttribute(MultipartLimit));

        g.MapGet("/{id:int}/file", async (int id, bool? download, HttpContext ctx, HrmsDbContext db, AccessPolicy access, CancellationToken ct) =>
        {
            var d = await db.Set<EmployeeDocument>().AsNoTracking().FirstOrDefaultAsync(x => x.Id == id, ct);
            if (d is null) return ApiErrors.NotFound("Document");
            if (!await access.CanViewEmployeeAsync(d.EmployeeId, ct)) return ApiErrors.Forbidden();
            return ServeFile(ctx, d.StoredPath, d.ContentType, d.OriginalName, download == true);
        });

        g.MapDelete("/{id:int}", async (int id, HrmsDbContext db, CurrentUser me, Audit audit, CancellationToken ct) =>
        {
            var d = await db.Set<EmployeeDocument>().FirstOrDefaultAsync(x => x.Id == id, ct);
            if (d is null) return ApiErrors.NotFound("Document");
            var allowed = me.IsHr || (d.EmployeeId == me.EmployeeId && d.Status == DocumentVerification.Pending);
            if (!allowed) return ApiErrors.Forbidden(d.EmployeeId == me.EmployeeId ? "Reviewed documents can only be removed by HR." : "You cannot delete this document.");
            db.Remove(d);
            audit.Log("Delete", "EmployeeDocument", id, $"emp {d.EmployeeId} {d.OriginalName}");
            await db.SaveChangesAsync(ct);
            RecordsStorage.TryDelete(d.StoredPath);
            return Results.NoContent();
        });

        g.MapPost("/{id:int}/review", async (int id, ReviewDocument r, HrmsDbContext db, CurrentUser me, Audit audit, CancellationToken ct) =>
        {
            var d = await db.Set<EmployeeDocument>().Include(x => x.DocumentType).FirstOrDefaultAsync(x => x.Id == id, ct);
            if (d is null) return ApiErrors.NotFound("Document");
            if (r.Status == DocumentVerification.Rejected && string.IsNullOrWhiteSpace(r.Note)) return ApiErrors.Validation("note", "Add a reason for rejecting.");
            d.Status = r.Status;
            d.ReviewNote = string.IsNullOrWhiteSpace(r.Note) ? null : r.Note.Trim();
            d.ReviewedById = r.Status == DocumentVerification.Pending ? null : me.EmployeeId;
            d.ReviewedAt = r.Status == DocumentVerification.Pending ? null : DateTime.UtcNow;
            if (r.Status != DocumentVerification.Pending && d.EmployeeId != me.EmployeeId)
                audit.Notify(d.EmployeeId, $"Document {(r.Status == DocumentVerification.Verified ? "verified" : "rejected")}",
                    r.Status == DocumentVerification.Verified ? $"Your {d.DocumentType!.Name} was verified by HR."
                        : $"Your {d.DocumentType!.Name} was rejected: {d.ReviewNote}. Please upload it again.", "/documents");
            audit.Log(r.Status.ToString(), "EmployeeDocument", id, r.Note);
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        }).RequireAuthorization(Policies.Hr);

        // HR compliance matrix: employees × required document types.
        g.MapGet("/matrix", async (int? departmentId, HrmsDbContext db, CancellationToken ct) =>
        {
            var types = await db.Set<DocumentType>().AsNoTracking().Where(t => t.IsActive && t.IsRequired).OrderBy(t => t.SortOrder).ThenBy(t => t.Name)
                .Select(t => new { t.Id, t.Name, Category = t.Category.ToString() }).ToListAsync(ct);
            var eq = db.Employees.AsNoTracking().Where(e => e.Status != EmployeeStatus.Exited);
            if (departmentId is not null) eq = eq.Where(e => e.DepartmentId == departmentId);
            var emps = await eq.OrderBy(e => e.FirstName).ThenBy(e => e.LastName)
                .Select(e => new { e.Id, Name = e.FirstName + " " + e.LastName, e.EmployeeCode, e.DepartmentId, Department = e.Department!.Name, Designation = e.Designation!.Title, Status = e.Status.ToString(), e.DateOfJoining })
                .ToListAsync(ct);
            var ids = emps.Select(e => e.Id).ToList();
            var docs = await db.Set<EmployeeDocument>().AsNoTracking().Where(d => ids.Contains(d.EmployeeId))
                .Select(d => new { d.EmployeeId, d.DocumentTypeId, d.Status }).ToListAsync(ct);
            var byKey = docs.GroupBy(d => (d.EmployeeId, d.DocumentTypeId)).ToDictionary(g => g.Key, g => g.Select(x => x.Status).ToList());

            var rows = emps.Select(e =>
            {
                var cells = types.Select(t => new { TypeId = t.Id, State = TypeState(byKey.GetValueOrDefault((e.Id, t.Id)) ?? []) }).ToList();
                var uploaded = cells.Count(c => c.State is "Verified" or "Pending");
                return new
                {
                    EmployeeId = e.Id, e.Name, e.EmployeeCode, e.DepartmentId, e.Department, e.Designation, e.Status, e.DateOfJoining,
                    Cells = cells, Uploaded = uploaded, Verified = cells.Count(c => c.State == "Verified"),
                    PendingReview = docs.Count(d => d.EmployeeId == e.Id && d.Status == DocumentVerification.Pending),
                    Missing = cells.Count(c => c.State is "Missing" or "Rejected"),
                    Percent = types.Count == 0 ? 100 : (int)Math.Round(100.0 * uploaded / types.Count)
                };
            }).ToList();
            var totalCells = rows.Count * types.Count;
            return Results.Ok(new
            {
                Types = types, Rows = rows,
                Kpis = new
                {
                    Employees = rows.Count,
                    FullyComplete = rows.Count(r => r.Missing == 0),
                    FullyVerified = rows.Count(r => r.Verified == types.Count),
                    PendingReview = docs.Count(d => d.Status == DocumentVerification.Pending),
                    MissingDocs = rows.Sum(r => r.Missing),
                    OverallPercent = totalCells == 0 ? 100 : (int)Math.Round(100.0 * rows.Sum(r => r.Uploaded) / totalCells)
                }
            });
        }).RequireAuthorization(Policies.Hr);

        // ID-card data for HR printing.
        g.MapGet("/id-cards", async (int? departmentId, DateOnly? joinedAfter, EmployeeStatus? status, HrmsDbContext db, CompanyOptions co, CancellationToken ct) =>
        {
            var q = db.Employees.AsNoTracking().Where(e => e.Status != EmployeeStatus.Exited);
            if (departmentId is not null) q = q.Where(e => e.DepartmentId == departmentId);
            if (joinedAfter is not null) q = q.Where(e => e.DateOfJoining >= joinedAfter);
            if (status is not null) q = q.Where(e => e.Status == status);
            var items = await q.OrderBy(e => e.FirstName).ThenBy(e => e.LastName).Select(e => new
            {
                e.Id, Name = e.FirstName + " " + e.LastName, e.EmployeeCode, Department = e.Department!.Name, Designation = e.Designation!.Title,
                Status = e.Status.ToString(), e.DateOfJoining, e.BloodGroup, e.EmergencyContactName, e.EmergencyContactPhone, e.Address, e.Phone, e.Email,
                e.WorkLocation
            }).ToListAsync(ct);
            return Results.Ok(new { Company = co.Name, Items = items });
        }).RequireAuthorization(Policies.Hr);
    }

    private static string TypeState(IEnumerable<DocumentVerification> statuses)
    {
        var list = statuses as ICollection<DocumentVerification> ?? statuses.ToList();
        if (list.Contains(DocumentVerification.Verified)) return "Verified";
        if (list.Contains(DocumentVerification.Pending)) return "Pending";
        if (list.Contains(DocumentVerification.Rejected)) return "Rejected";
        return "Missing";
    }

    public sealed record DocDto(int Id, int DocumentTypeId, string OriginalName, string ContentType, long SizeBytes, DateTime UploadedAt,
        string? UploadedBy, DateOnly? EffectiveMonth, DocumentVerification Status, string? ReviewNote, string? ReviewedBy, DateTime? ReviewedAt, bool CanDelete);

    private static System.Linq.Expressions.Expression<Func<EmployeeDocument, DocDto>> DocProjection(int meId, bool isHr) => d => new DocDto(
        d.Id, d.DocumentTypeId, d.OriginalName, d.ContentType, d.SizeBytes, d.UploadedAt,
        d.UploadedBy != null ? d.UploadedBy.FirstName + " " + d.UploadedBy.LastName : null, d.EffectiveMonth, d.Status, d.ReviewNote,
        d.ReviewedBy != null ? d.ReviewedBy.FirstName + " " + d.ReviewedBy.LastName : null, d.ReviewedAt,
        isHr || (d.EmployeeId == meId && d.Status == DocumentVerification.Pending));

    private static async Task<string?> ValidateFilesAsync(IFormFileCollection files, CancellationToken ct)
    {
        foreach (var f in files)
        {
            var err = RecordsStorage.Validate(f.FileName, f.Length);
            if (err is not null) return $"{RecordsStorage.SafeDisplayName(f.FileName)}: {err}";
            var head = new byte[16];
            await using var s = f.OpenReadStream();
            var n = await s.ReadAtLeastAsync(head, head.Length, throwOnEndOfStream: false, ct);
            if (!RecordsStorage.SignatureMatches(Path.GetExtension(f.FileName).ToLowerInvariant(), head.AsSpan(0, n)))
                return $"{RecordsStorage.SafeDisplayName(f.FileName)}: the file content doesn't match its extension.";
        }
        return null;
    }

    private static IResult ServeFile(HttpContext ctx, string storedPath, string contentType, string name, bool download)
    {
        var full = RecordsStorage.Resolve(storedPath);
        if (full is null || !File.Exists(full)) return ApiErrors.NotFound("File");
        ctx.Response.Headers.CacheControl = "private, no-store";
        var inline = !download && RecordsStorage.IsInline(contentType);
        var cd = new ContentDispositionHeaderValue(inline ? "inline" : "attachment");
        cd.SetHttpFileName(name);
        ctx.Response.Headers.ContentDisposition = cd.ToString();
        ctx.Response.Headers["Content-Security-Policy"] = "default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; sandbox";
        return TypedResults.PhysicalFile(full, contentType, enableRangeProcessing: true);
    }

    // =================================================================================================================
    // Background verification (HR)
    // =================================================================================================================
    private static void MapBgv(WebApplication app)
    {
        var g = app.MapGroup("/api/bgv").WithTags("Background verification").RequireAuthorization(Policies.Hr);

        g.MapGet("/types", async (HrmsDbContext db, CancellationToken ct) =>
            Results.Ok(await db.Set<BgvCheckType>().AsNoTracking().OrderBy(t => t.SortOrder).ThenBy(t => t.Name).ToListAsync(ct)));

        g.MapPost("/types", async (UpsertBgvType r, HrmsDbContext db, Audit audit, CancellationToken ct) =>
        {
            var name = r.Name?.Trim() ?? "";
            if (name.Length < 2) return ApiErrors.Validation("name", "Name is required.");
            if (await db.Set<BgvCheckType>().AnyAsync(t => t.Name == name, ct)) return ApiErrors.Validation("name", "This check type already exists.");
            var t = new BgvCheckType { Name = name, Description = r.Description?.Trim(), SortOrder = r.SortOrder, IsActive = r.IsActive };
            db.Add(t);
            audit.Log("Create", "BgvCheckType", null, name);
            await db.SaveChangesAsync(ct);
            return Results.Created($"/api/bgv/types/{t.Id}", t);
        });

        g.MapPut("/types/{id:int}", async (int id, UpsertBgvType r, HrmsDbContext db, Audit audit, CancellationToken ct) =>
        {
            var t = await db.Set<BgvCheckType>().FindAsync([id], ct);
            if (t is null) return ApiErrors.NotFound("Check type");
            var name = r.Name?.Trim() ?? "";
            if (name.Length < 2) return ApiErrors.Validation("name", "Name is required.");
            if (await db.Set<BgvCheckType>().AnyAsync(x => x.Name == name && x.Id != id, ct)) return ApiErrors.Validation("name", "This check type already exists.");
            t.Name = name; t.Description = r.Description?.Trim(); t.SortOrder = r.SortOrder; t.IsActive = r.IsActive;
            audit.Log("Update", "BgvCheckType", id);
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        });

        g.MapGet("/checks", async (BgvStatus? status, int? checkTypeId, HrmsDbContext db, Clock clock, CancellationToken ct) =>
        {
            var q = db.Set<BgvCheck>().AsNoTracking();
            if (status is not null) q = q.Where(c => c.Status == status);
            if (checkTypeId is not null) q = q.Where(c => c.CheckTypeId == checkTypeId);
            var items = await q.OrderByDescending(c => c.InitiatedOn).ThenBy(c => c.Id).Take(1000).Select(c => new
            {
                c.Id, c.EmployeeId, Employee = c.Employee!.FirstName + " " + c.Employee.LastName, c.Employee.EmployeeCode, Department = c.Employee.Department!.Name,
                c.Employee.DateOfJoining, c.CheckTypeId, CheckType = c.CheckType!.Name, c.InitiatedOn, c.Agency, Status = c.Status.ToString(), c.CompletedOn, c.Notes, c.UpdatedAt
            }).ToListAsync(ct);

            var all = await db.Set<BgvCheck>().AsNoTracking().GroupBy(c => c.Status).Select(g => new { g.Key, Count = g.Count() }).ToListAsync(ct);
            int Count(BgvStatus s) => all.FirstOrDefault(a => a.Key == s)?.Count ?? 0;
            var since = clock.Today.AddDays(-120);
            var uncovered = await db.Employees.AsNoTracking()
                .Where(e => e.Status != EmployeeStatus.Exited && e.DateOfJoining >= since && !db.Set<BgvCheck>().Any(c => c.EmployeeId == e.Id))
                .OrderByDescending(e => e.DateOfJoining)
                .Select(e => new { e.Id, Name = e.FirstName + " " + e.LastName, e.EmployeeCode, Department = e.Department!.Name, e.DateOfJoining })
                .ToListAsync(ct);
            var completed = await db.Set<BgvCheck>().AsNoTracking().Where(c => c.CompletedOn != null)
                .Select(c => new { c.InitiatedOn, c.CompletedOn }).ToListAsync(ct);
            return Results.Ok(new
            {
                Items = items,
                Kpis = new
                {
                    Total = all.Sum(a => a.Count),
                    Open = Count(BgvStatus.Initiated) + Count(BgvStatus.InProgress),
                    Clear = Count(BgvStatus.Clear),
                    Discrepancy = Count(BgvStatus.Discrepancy),
                    Failed = Count(BgvStatus.Failed),
                    AvgTurnaroundDays = completed.Count == 0 ? 0 : Math.Round(completed.Average(c => c.CompletedOn!.Value.DayNumber - c.InitiatedOn.DayNumber), 1),
                    Uncovered = uncovered.Count
                },
                UncoveredJoiners = uncovered
            });
        });

        g.MapGet("/employees/{id:int}", async (int id, HrmsDbContext db, CancellationToken ct) =>
        {
            var emp = await db.Employees.AsNoTracking().Where(e => e.Id == id).Select(e => new
            {
                e.Id, Name = e.FirstName + " " + e.LastName, e.EmployeeCode, Department = e.Department!.Name, Designation = e.Designation!.Title,
                e.DateOfJoining, Status = e.Status.ToString(), e.Email
            }).FirstOrDefaultAsync(ct);
            if (emp is null) return ApiErrors.NotFound("Employee");
            var checks = await db.Set<BgvCheck>().AsNoTracking().Where(c => c.EmployeeId == id).OrderBy(c => c.CheckType!.SortOrder).Select(c => new
            {
                c.Id, c.CheckTypeId, CheckType = c.CheckType!.Name, c.InitiatedOn, c.Agency, Status = c.Status.ToString(), c.CompletedOn, c.Notes, c.UpdatedAt,
                Events = c.Events.OrderByDescending(e => e.At).Select(e => new { e.Id, Status = e.Status.ToString(), e.Note, By = e.By != null ? e.By.FirstName + " " + e.By.LastName : null, e.At }).ToList()
            }).ToListAsync(ct);
            return Results.Ok(new { Employee = emp, Checks = checks });
        });

        g.MapPost("/checks", async (InitiateBgv r, HrmsDbContext db, CurrentUser me, Clock clock, Audit audit, CancellationToken ct) =>
        {
            if (r.CheckTypeIds is null || r.CheckTypeIds.Length == 0) return ApiErrors.Validation("checkTypeIds", "Select at least one check.");
            if (!await db.Employees.AnyAsync(e => e.Id == r.EmployeeId && e.Status != EmployeeStatus.Exited, ct)) return ApiErrors.Validation("employeeId", "Select an employee.");
            var typeIds = r.CheckTypeIds.Distinct().ToList();
            var valid = await db.Set<BgvCheckType>().Where(t => typeIds.Contains(t.Id) && t.IsActive).Select(t => t.Id).ToListAsync(ct);
            if (valid.Count != typeIds.Count) return ApiErrors.Validation("checkTypeIds", "One or more check types are invalid.");
            var open = await db.Set<BgvCheck>().Where(c => c.EmployeeId == r.EmployeeId && typeIds.Contains(c.CheckTypeId)
                && (c.Status == BgvStatus.Initiated || c.Status == BgvStatus.InProgress)).Select(c => c.CheckType!.Name).ToListAsync(ct);
            if (open.Count > 0) return ApiErrors.Validation("checkTypeIds", $"Already in progress: {string.Join(", ", open)}.");
            var on = r.InitiatedOn ?? clock.Today;
            if (on > clock.Today.AddDays(30)) return ApiErrors.Validation("initiatedOn", "Initiation date is too far in the future.");
            foreach (var t in typeIds)
            {
                var c = new BgvCheck { EmployeeId = r.EmployeeId, CheckTypeId = t, InitiatedOn = on, Agency = r.Agency?.Trim(), Notes = r.Notes?.Trim(), Status = BgvStatus.Initiated };
                c.Events.Add(new BgvCheckEvent { Status = BgvStatus.Initiated, Note = "Check initiated", ById = me.EmployeeId });
                db.Add(c);
            }
            audit.Log("Initiate", "BgvCheck", r.EmployeeId, $"{typeIds.Count} check(s)");
            await db.SaveChangesAsync(ct);
            return Results.Ok(new { Created = typeIds.Count });
        });

        g.MapPut("/checks/{id:int}", async (int id, UpdateBgv r, HrmsDbContext db, CurrentUser me, Clock clock, Audit audit, CancellationToken ct) =>
        {
            var c = await db.Set<BgvCheck>().FirstOrDefaultAsync(x => x.Id == id, ct);
            if (c is null) return ApiErrors.NotFound("Check");
            var closed = r.Status is BgvStatus.Clear or BgvStatus.Discrepancy or BgvStatus.Failed;
            DateOnly? completedOn = closed ? r.CompletedOn ?? c.CompletedOn ?? clock.Today : null;
            if (completedOn is not null && completedOn < r.InitiatedOn) return ApiErrors.Validation("completedOn", "Completion can't be before initiation.");
            if (completedOn is not null && completedOn > clock.Today) return ApiErrors.Validation("completedOn", "Completion date can't be in the future.");
            if (r.Status is BgvStatus.Discrepancy or BgvStatus.Failed && string.IsNullOrWhiteSpace(r.Note) && string.IsNullOrWhiteSpace(r.Notes))
                return ApiErrors.Validation("note", "Describe the discrepancy / failure.");
            var statusChanged = c.Status != r.Status;
            c.Status = r.Status; c.Agency = r.Agency?.Trim(); c.InitiatedOn = r.InitiatedOn; c.CompletedOn = completedOn;
            c.Notes = r.Notes?.Trim(); c.UpdatedAt = DateTime.UtcNow;
            if (statusChanged || !string.IsNullOrWhiteSpace(r.Note))
                db.Add(new BgvCheckEvent { BgvCheckId = id, Status = r.Status, Note = string.IsNullOrWhiteSpace(r.Note) ? (statusChanged ? "Status updated" : null) : r.Note.Trim(), ById = me.EmployeeId });
            audit.Log("Update", "BgvCheck", id, r.Status.ToString());
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        });

        g.MapDelete("/checks/{id:int}", async (int id, HrmsDbContext db, Audit audit, CancellationToken ct) =>
        {
            var c = await db.Set<BgvCheck>().FirstOrDefaultAsync(x => x.Id == id, ct);
            if (c is null) return ApiErrors.NotFound("Check");
            db.Remove(c);
            audit.Log("Delete", "BgvCheck", id);
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        });
    }

    // =================================================================================================================
    // Recruitment
    // =================================================================================================================
    private static void MapRecruitment(WebApplication app)
    {
        var g = app.MapGroup("/api/recruitment").WithTags("Recruitment").RequireAuthorization();

        // ---------- openings ----------
        g.MapGet("/openings", async (HrmsDbContext db, CancellationToken ct) =>
        {
            var openings = await db.Set<JobOpening>().AsNoTracking().OrderBy(o => o.Status == JobOpeningStatus.Open ? 0 : o.Status == JobOpeningStatus.OnHold ? 1 : 2).ThenByDescending(o => o.CreatedAt).Select(o => new
            {
                o.Id, o.Title, o.DepartmentId, Department = o.Department!.Name, o.DesignationId, Designation = o.Designation != null ? o.Designation.Title : null,
                o.Positions, o.Location, EmploymentType = o.EmploymentType.ToString(), Status = o.Status.ToString(), o.HiringManagerId,
                HiringManager = o.HiringManager != null ? o.HiringManager.FirstName + " " + o.HiringManager.LastName : null, o.Description, o.CreatedAt
            }).ToListAsync(ct);
            var counts = await db.Set<Candidate>().AsNoTracking().Where(c => c.OpeningId != null)
                .GroupBy(c => new { c.OpeningId, c.Stage }).Select(g => new { g.Key.OpeningId, g.Key.Stage, Count = g.Count() }).ToListAsync(ct);
            return Results.Ok(openings.Select(o =>
            {
                var mine = counts.Where(c => c.OpeningId == o.Id).ToList();
                return new
                {
                    o.Id, o.Title, o.DepartmentId, o.Department, o.DesignationId, o.Designation, o.Positions, o.Location, o.EmploymentType, o.Status,
                    o.HiringManagerId, o.HiringManager, o.Description, o.CreatedAt,
                    Candidates = mine.Sum(c => c.Count),
                    Active = mine.Where(c => c.Stage is not (CandidateStage.Hired or CandidateStage.Rejected or CandidateStage.Withdrawn)).Sum(c => c.Count),
                    Hired = mine.Where(c => c.Stage == CandidateStage.Hired).Sum(c => c.Count)
                };
            }));
        }).RequireAuthorization(Policies.Hr);

        g.MapPost("/openings", async (UpsertOpening r, HrmsDbContext db, Audit audit, CancellationToken ct) =>
        {
            var err = await ValidateOpeningAsync(r, db, ct);
            if (err is not null) return err;
            var o = new JobOpening { Title = r.Title.Trim() };
            ApplyOpening(o, r);
            db.Add(o);
            if (r.HiringManagerId is { } hm) audit.Notify(hm, "New job opening", $"You are the hiring manager for \"{o.Title}\".", "/recruitment");
            audit.Log("Create", "JobOpening", null, o.Title);
            await db.SaveChangesAsync(ct);
            return Results.Created($"/api/recruitment/openings/{o.Id}", new { o.Id });
        }).RequireAuthorization(Policies.Hr);

        g.MapPut("/openings/{id:int}", async (int id, UpsertOpening r, HrmsDbContext db, Audit audit, CancellationToken ct) =>
        {
            var o = await db.Set<JobOpening>().FindAsync([id], ct);
            if (o is null) return ApiErrors.NotFound("Opening");
            var err = await ValidateOpeningAsync(r, db, ct);
            if (err is not null) return err;
            ApplyOpening(o, r);
            audit.Log("Update", "JobOpening", id);
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        }).RequireAuthorization(Policies.Hr);

        // ---------- candidates ----------
        g.MapGet("/candidates", async (int? openingId, CandidateStage? stage, CandidateSource? source, string? search, HrmsDbContext db, CancellationToken ct) =>
        {
            var q = db.Set<Candidate>().AsNoTracking();
            if (openingId is not null) q = q.Where(c => c.OpeningId == openingId);
            if (stage is not null) q = q.Where(c => c.Stage == stage);
            if (source is not null) q = q.Where(c => c.Source == source);
            if (!string.IsNullOrWhiteSpace(search))
            {
                var s = search.Trim();
                q = q.Where(c => c.Name.Contains(s) || c.Email.Contains(s) || (c.Skills != null && c.Skills.Contains(s)) || (c.CurrentCompany != null && c.CurrentCompany.Contains(s)));
            }
            var now = DateTime.UtcNow;
            return Results.Ok(await q.OrderByDescending(c => c.CreatedAt).Take(1000).Select(c => new
            {
                c.Id, c.Name, c.Email, c.Phone, c.Location, c.OpeningId, Opening = c.Opening != null ? c.Opening.Title : null,
                Stage = c.Stage.ToString(), c.StageChangedAt, c.Rating, Source = c.Source.ToString(), c.ExperienceYears, c.CurrentCompany,
                c.ExpectedSalary, c.NoticePeriodDays, c.Skills, c.HighestQualification, c.CreatedAt, HasResume = c.ResumePath != null,
                Interviews = c.Interviews.Count,
                NextInterviewAt = c.Interviews.Where(i => i.ScheduledAt >= now && i.Status == InterviewStatus.Scheduled).OrderBy(i => i.ScheduledAt).Select(i => (DateTime?)i.ScheduledAt).FirstOrDefault()
            }).ToListAsync(ct));
        }).RequireAuthorization(Policies.Hr);

        g.MapGet("/candidates/{id:int}", async (int id, HrmsDbContext db, CurrentUser me, CancellationToken ct) =>
        {
            if (!await CanSeeCandidateAsync(db, me, id, ct)) return ApiErrors.Forbidden();
            var hr = me.IsHr; // interviewers get the profile without compensation, DOB or HR notes
            var c = await db.Set<Candidate>().AsNoTracking().Where(x => x.Id == id).Select(c => new
            {
                c.Id, c.Name, c.Email, c.Phone, DateOfBirth = hr ? c.DateOfBirth : null, Gender = c.Gender != null ? c.Gender.ToString() : null, c.Location, c.HighestQualification, c.Institute,
                c.ScorePercent, c.ExperienceYears, c.CurrentCompany, CurrentSalary = hr ? c.CurrentSalary : null, ExpectedSalary = hr ? c.ExpectedSalary : null, c.NoticePeriodDays, c.Skills, c.Languages,
                Source = c.Source.ToString(), c.OpeningId, Opening = c.Opening != null ? c.Opening.Title : null, Stage = c.Stage.ToString(), c.StageChangedAt,
                c.Rating, Notes = hr ? c.Notes : null, c.CreatedAt, c.ResumeName, c.ResumeContentType, c.ResumeSize, HasResume = c.ResumePath != null,
                Timeline = c.StageEvents.OrderByDescending(e => e.At).Select(e => new
                {
                    e.Id, FromStage = e.FromStage != null ? e.FromStage.ToString() : null, ToStage = e.ToStage.ToString(), e.Note,
                    By = e.By != null ? e.By.FirstName + " " + e.By.LastName : null, e.At
                }).ToList(),
                Interviews = c.Interviews.OrderBy(i => i.ScheduledAt).Select(i => new
                {
                    i.Id, i.RoundName, i.ScheduledAt, i.DurationMinutes, i.InterviewerId, Interviewer = i.Interviewer!.FirstName + " " + i.Interviewer.LastName,
                    Mode = i.Mode.ToString(), i.LocationOrLink, Status = i.Status.ToString(), i.Feedback, i.Rating, Result = i.Result.ToString(), i.FeedbackAt
                }).ToList()
            }).FirstOrDefaultAsync(ct);
            return c is null ? ApiErrors.NotFound("Candidate") : Results.Ok(new { Candidate = c, CanManage = me.IsHr });
        });

        g.MapPost("/candidates", async (UpsertCandidate r, HrmsDbContext db, CurrentUser me, Audit audit, CancellationToken ct) =>
        {
            var err = await ValidateCandidateAsync(r, db, null, ct);
            if (err is not null) return err;
            var c = new Candidate { Name = r.Name.Trim(), Email = r.Email.Trim().ToLowerInvariant(), Stage = r.Stage ?? CandidateStage.Applied };
            ApplyCandidate(c, r);
            c.StageEvents.Add(new CandidateStageEvent { ToStage = c.Stage, Note = "Candidate added", ById = me.EmployeeId });
            db.Add(c);
            audit.Log("Create", "Candidate", null, c.Name);
            await db.SaveChangesAsync(ct);
            return Results.Created($"/api/recruitment/candidates/{c.Id}", new { c.Id });
        }).RequireAuthorization(Policies.Hr);

        g.MapPut("/candidates/{id:int}", async (int id, UpsertCandidate r, HrmsDbContext db, Audit audit, CancellationToken ct) =>
        {
            var c = await db.Set<Candidate>().FindAsync([id], ct);
            if (c is null) return ApiErrors.NotFound("Candidate");
            var err = await ValidateCandidateAsync(r, db, id, ct);
            if (err is not null) return err;
            c.Name = r.Name.Trim(); c.Email = r.Email.Trim().ToLowerInvariant();
            ApplyCandidate(c, r);
            audit.Log("Update", "Candidate", id);
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        }).RequireAuthorization(Policies.Hr);

        g.MapPost("/candidates/{id:int}/stage", async (int id, MoveStage r, HrmsDbContext db, CurrentUser me, Audit audit, CancellationToken ct) =>
        {
            var c = await db.Set<Candidate>().Include(x => x.Opening).FirstOrDefaultAsync(x => x.Id == id, ct);
            if (c is null) return ApiErrors.NotFound("Candidate");
            if (c.Stage == r.Stage) return Results.NoContent();
            if (r.Stage is CandidateStage.Rejected or CandidateStage.Withdrawn && string.IsNullOrWhiteSpace(r.Note))
                return ApiErrors.Validation("note", "Add a short reason.");
            db.Add(new CandidateStageEvent { CandidateId = id, FromStage = c.Stage, ToStage = r.Stage, Note = r.Note?.Trim(), ById = me.EmployeeId });
            c.Stage = r.Stage;
            c.StageChangedAt = DateTime.UtcNow;
            if (c.Opening?.HiringManagerId is { } hm && hm != me.EmployeeId && r.Stage is CandidateStage.Offered or CandidateStage.Hired)
                audit.Notify(hm, $"Candidate {r.Stage.ToString().ToLowerInvariant()}", $"{c.Name} moved to {r.Stage} for {c.Opening.Title}.", "/recruitment");
            audit.Log("Stage", "Candidate", id, r.Stage.ToString());
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        }).RequireAuthorization(Policies.Hr);

        g.MapDelete("/candidates/{id:int}", async (int id, HrmsDbContext db, Audit audit, CancellationToken ct) =>
        {
            var c = await db.Set<Candidate>().FirstOrDefaultAsync(x => x.Id == id, ct);
            if (c is null) return ApiErrors.NotFound("Candidate");
            var resume = c.ResumePath;
            db.Remove(c);
            audit.Log("Delete", "Candidate", id, c.Name);
            await db.SaveChangesAsync(ct);
            RecordsStorage.TryDelete(resume);
            return Results.NoContent();
        }).RequireAuthorization(Policies.Hr);

        g.MapPost("/candidates/{id:int}/resume", async (int id, HttpRequest req, HrmsDbContext db, Audit audit, CancellationToken ct) =>
        {
            if (!req.HasFormContentType) return ApiErrors.Problem("Expected multipart/form-data.");
            var c = await db.Set<Candidate>().FirstOrDefaultAsync(x => x.Id == id, ct);
            if (c is null) return ApiErrors.NotFound("Candidate");
            var form = await req.ReadFormAsync(ct);
            var f = form.Files.GetFile("file") ?? form.Files.FirstOrDefault();
            if (f is null) return ApiErrors.Validation("file", "Choose a file.");
            var err = await ValidateFilesAsync(new FormFileCollection { f }, ct);
            if (err is not null) return ApiErrors.Validation("file", err);
            var ext = Path.GetExtension(f.FileName).ToLowerInvariant();
            string path;
            await using (var s = f.OpenReadStream()) path = await RecordsStorage.SaveAsync(s, Path.Combine("candidates", id.ToString()), ext, ct);
            var old = c.ResumePath;
            c.ResumePath = path; c.ResumeName = RecordsStorage.SafeDisplayName(f.FileName); c.ResumeContentType = RecordsStorage.ContentTypeFor(ext); c.ResumeSize = f.Length;
            audit.Log("Upload", "CandidateResume", id, c.ResumeName);
            await db.SaveChangesAsync(ct);
            RecordsStorage.TryDelete(old);
            return Results.NoContent();
        }).RequireAuthorization(Policies.Hr).DisableAntiforgery().WithMetadata(new RequestSizeLimitAttribute(MultipartLimit));

        g.MapGet("/candidates/{id:int}/resume", async (int id, bool? download, HttpContext ctx, HrmsDbContext db, CurrentUser me, CancellationToken ct) =>
        {
            if (!await CanSeeCandidateAsync(db, me, id, ct)) return ApiErrors.Forbidden();
            var c = await db.Set<Candidate>().AsNoTracking().Where(x => x.Id == id).Select(x => new { x.ResumePath, x.ResumeContentType, x.ResumeName }).FirstOrDefaultAsync(ct);
            if (c?.ResumePath is null) return ApiErrors.NotFound("Resume");
            return ServeFile(ctx, c.ResumePath, c.ResumeContentType ?? "application/octet-stream", c.ResumeName ?? "resume", download == true);
        });

        // ---------- interviews ----------
        g.MapGet("/interviews", async (DateTime? from, DateTime? to, InterviewStatus? status, HrmsDbContext db, CancellationToken ct) =>
        {
            var q = db.Set<CandidateInterview>().AsNoTracking();
            if (from is not null) q = q.Where(i => i.ScheduledAt >= from.Value.ToUniversalTime());
            if (to is not null) q = q.Where(i => i.ScheduledAt < to.Value.ToUniversalTime());
            if (status is not null) q = q.Where(i => i.Status == status);
            return Results.Ok(await q.OrderBy(i => i.ScheduledAt).Take(500).Select(InterviewProjection()).ToListAsync(ct));
        }).RequireAuthorization(Policies.Hr);

        g.MapGet("/interviews/mine", async (HrmsDbContext db, CurrentUser me, CancellationToken ct) =>
            Results.Ok(await db.Set<CandidateInterview>().AsNoTracking().Where(i => i.InterviewerId == me.EmployeeId)
                .OrderByDescending(i => i.ScheduledAt).Take(300).Select(InterviewProjection()).ToListAsync(ct)));

        g.MapPost("/interviews", async (UpsertInterview r, HrmsDbContext db, CurrentUser me, Clock clock, Audit audit, CancellationToken ct) =>
        {
            var err = await ValidateInterviewAsync(r, db, ct);
            if (err is not null) return err;
            var c = await db.Set<Candidate>().FirstAsync(x => x.Id == r.CandidateId, ct);
            var i = new CandidateInterview { CandidateId = r.CandidateId, RoundName = r.RoundName.Trim(), Status = InterviewStatus.Scheduled, Result = InterviewResult.Pending };
            ApplyInterview(i, r);
            db.Add(i);
            if (c.Stage is CandidateStage.Applied or CandidateStage.Screening)
            {
                db.Add(new CandidateStageEvent { CandidateId = c.Id, FromStage = c.Stage, ToStage = CandidateStage.Interview, Note = $"{i.RoundName} scheduled", ById = me.EmployeeId });
                c.Stage = CandidateStage.Interview; c.StageChangedAt = DateTime.UtcNow;
            }
            if (r.InterviewerId != me.EmployeeId)
                audit.Notify(r.InterviewerId, "Interview scheduled", $"{i.RoundName} with {c.Name} on {clock.ToLocal(i.ScheduledAt):dd MMM yyyy, hh:mm tt}.", "/recruitment/interviews");
            audit.Log("Schedule", "Interview", null, $"{c.Name} {i.RoundName}");
            await db.SaveChangesAsync(ct);
            return Results.Created($"/api/recruitment/interviews/{i.Id}", new { i.Id });
        }).RequireAuthorization(Policies.Hr);

        g.MapPut("/interviews/{id:int}", async (int id, UpsertInterview r, HrmsDbContext db, CurrentUser me, Clock clock, Audit audit, CancellationToken ct) =>
        {
            var i = await db.Set<CandidateInterview>().Include(x => x.Candidate).FirstOrDefaultAsync(x => x.Id == id, ct);
            if (i is null) return ApiErrors.NotFound("Interview");
            if (r.CandidateId != i.CandidateId) return ApiErrors.Validation("candidateId", "The candidate of an interview can't be changed.");
            var err = await ValidateInterviewAsync(r, db, ct);
            if (err is not null) return err;
            var moved = i.ScheduledAt != r.ScheduledAt.ToUniversalTime() || i.InterviewerId != r.InterviewerId;
            i.RoundName = r.RoundName.Trim();
            ApplyInterview(i, r);
            if (r.Status is { } s) i.Status = s;
            if (r.Result is { } res) i.Result = res;
            if (r.Feedback is not null) i.Feedback = r.Feedback.Trim();
            if (r.Rating is not null) i.Rating = r.Rating;
            if (moved && i.InterviewerId != me.EmployeeId)
                audit.Notify(i.InterviewerId, "Interview updated", $"{i.RoundName} with {i.Candidate!.Name} is now on {clock.ToLocal(i.ScheduledAt):dd MMM yyyy, hh:mm tt}.", "/recruitment/interviews");
            audit.Log("Update", "Interview", id);
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        }).RequireAuthorization(Policies.Hr);

        g.MapDelete("/interviews/{id:int}", async (int id, HrmsDbContext db, Audit audit, CancellationToken ct) =>
        {
            var i = await db.Set<CandidateInterview>().FirstOrDefaultAsync(x => x.Id == id, ct);
            if (i is null) return ApiErrors.NotFound("Interview");
            db.Remove(i);
            audit.Log("Delete", "Interview", id);
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        }).RequireAuthorization(Policies.Hr);

        g.MapPost("/interviews/{id:int}/feedback", async (int id, InterviewFeedback r, HrmsDbContext db, CurrentUser me, Audit audit, CancellationToken ct) =>
        {
            var i = await db.Set<CandidateInterview>().Include(x => x.Candidate).ThenInclude(c => c!.Opening).FirstOrDefaultAsync(x => x.Id == id, ct);
            if (i is null) return ApiErrors.NotFound("Interview");
            if (i.InterviewerId != me.EmployeeId && !me.IsHr) return ApiErrors.Forbidden("Only the interviewer can submit feedback.");
            if (r.Rating is < 1 or > 5) return ApiErrors.Validation("rating", "Rating must be between 1 and 5.");
            if (r.Status == InterviewStatus.Attended && r.Result != InterviewResult.Pending && string.IsNullOrWhiteSpace(r.Feedback))
                return ApiErrors.Validation("feedback", "Add a few lines of feedback.");
            i.Status = r.Status; i.Feedback = r.Feedback?.Trim(); i.Rating = r.Rating; i.Result = r.Result; i.FeedbackAt = DateTime.UtcNow;
            var hm = i.Candidate?.Opening?.HiringManagerId;
            if (hm is { } h && h != me.EmployeeId)
                audit.Notify(h, "Interview feedback", $"{i.RoundName} for {i.Candidate!.Name}: {r.Result}.", "/recruitment");
            audit.Log("Feedback", "Interview", id, r.Result.ToString());
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        });

        // ---------- dashboard ----------
        g.MapGet("/dashboard", async (HrmsDbContext db, Clock clock, CancellationToken ct) =>
        {
            var now = DateTime.UtcNow;
            var cands = await db.Set<Candidate>().AsNoTracking().Select(c => new { c.Id, c.Stage, c.Source, c.CreatedAt, c.StageChangedAt }).ToListAsync(ct);
            var events = await db.Set<CandidateStageEvent>().AsNoTracking().Select(e => new { e.CandidateId, e.ToStage, e.At }).ToListAsync(ct);
            var openings = await db.Set<JobOpening>().AsNoTracking().Where(o => o.Status == JobOpeningStatus.Open).Select(o => o.Positions).ToListAsync(ct);
            var hiredByOpening = await db.Set<Candidate>().AsNoTracking().Where(c => c.Stage == CandidateStage.Hired && c.Opening!.Status == JobOpeningStatus.Open).CountAsync(ct);
            var weekStart = clock.ToUtc(Clock.WeekStart(clock.Today), TimeOnly.MinValue);
            var weekEnd = weekStart.AddDays(7);
            var interviewsThisWeek = await db.Set<CandidateInterview>().CountAsync(i => i.ScheduledAt >= weekStart && i.ScheduledAt < weekEnd && i.Status != InterviewStatus.Cancelled, ct);
            var upcoming = await db.Set<CandidateInterview>().AsNoTracking()
                .Where(i => i.ScheduledAt >= now.AddHours(-2) && i.ScheduledAt < now.AddDays(8) && (i.Status == InterviewStatus.Scheduled || i.Status == InterviewStatus.Postponed))
                .OrderBy(i => i.ScheduledAt).Take(30).Select(InterviewProjection()).ToListAsync(ct);

            var today = clock.Today;
            var months = Enumerable.Range(0, 6).Select(k => new DateOnly(today.Year, today.Month, 1).AddMonths(k - 5)).ToList();
            var perMonth = months.Select(m => new
            {
                Month = m.ToString("yyyy-MM"),
                Label = m.ToString("MMM"),
                Applications = cands.Count(c => { var d = clock.ToLocal(c.CreatedAt); return d.Year == m.Year && d.Month == m.Month; }),
                Hired = events.Count(e => e.ToStage == CandidateStage.Hired && clock.ToLocal(e.At) is var d && d.Year == m.Year && d.Month == m.Month)
            }).ToList();
            var bySource = Enum.GetValues<CandidateSource>().Select(s => new { Source = s.ToString(), Count = cands.Count(c => c.Source == s) }).ToList();

            var order = new[] { CandidateStage.Applied, CandidateStage.Screening, CandidateStage.Interview, CandidateStage.Offered, CandidateStage.Hired };
            var reachedSets = order.Select(s => new
            {
                Stage = s.ToString(),
                Count = cands.Count(c => (c.Stage != CandidateStage.Rejected && c.Stage != CandidateStage.Withdrawn && Array.IndexOf(order, c.Stage) >= Array.IndexOf(order, s))
                                         || events.Any(e => e.CandidateId == c.Id && Array.IndexOf(order, e.ToStage) >= Array.IndexOf(order, s)))
            }).ToList();
            var byStage = Enum.GetValues<CandidateStage>().Select(s => new { Stage = s.ToString(), Count = cands.Count(c => c.Stage == s) }).ToList();
            var hiredRecent = cands.Where(c => c.Stage == CandidateStage.Hired && c.StageChangedAt >= now.AddDays(-90)).ToList();

            return Results.Ok(new
            {
                Kpis = new
                {
                    OpenOpenings = openings.Count,
                    OpenPositions = Math.Max(0, openings.Sum() - hiredByOpening),
                    ActiveCandidates = cands.Count(c => c.Stage is not (CandidateStage.Hired or CandidateStage.Rejected or CandidateStage.Withdrawn)),
                    InterviewsThisWeek = interviewsThisWeek,
                    Offered = cands.Count(c => c.Stage == CandidateStage.Offered),
                    HiredLast90 = hiredRecent.Count,
                    AvgDaysToHire = hiredRecent.Count == 0 ? 0 : Math.Round(hiredRecent.Average(c => (c.StageChangedAt - c.CreatedAt).TotalDays), 0)
                },
                PerMonth = perMonth, BySource = bySource, Funnel = reachedSets, ByStage = byStage, Upcoming = upcoming
            });
        }).RequireAuthorization(Policies.Hr);
    }

    private static System.Linq.Expressions.Expression<Func<CandidateInterview, object>> InterviewProjection() => i => new
    {
        i.Id, i.CandidateId, Candidate = i.Candidate!.Name, CandidateEmail = i.Candidate.Email, CandidateStage = i.Candidate.Stage.ToString(),
        Opening = i.Candidate.Opening != null ? i.Candidate.Opening.Title : null, HasResume = i.Candidate.ResumePath != null,
        i.RoundName, i.ScheduledAt, i.DurationMinutes, i.InterviewerId, Interviewer = i.Interviewer!.FirstName + " " + i.Interviewer.LastName,
        Mode = i.Mode.ToString(), i.LocationOrLink, Status = i.Status.ToString(), i.Feedback, i.Rating, Result = i.Result.ToString(), i.FeedbackAt
    };

    private static async Task<bool> CanSeeCandidateAsync(HrmsDbContext db, CurrentUser me, int candidateId, CancellationToken ct) =>
        me.IsHr || await db.Set<CandidateInterview>().AnyAsync(i => i.CandidateId == candidateId && i.InterviewerId == me.EmployeeId, ct);

    private static async Task<IResult?> ValidateOpeningAsync(UpsertOpening r, HrmsDbContext db, CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(r.Title) || r.Title.Trim().Length < 3) return ApiErrors.Validation("title", "Enter a job title.");
        if (r.Positions is < 1 or > 500) return ApiErrors.Validation("positions", "Positions must be between 1 and 500.");
        if (!await db.Departments.AnyAsync(d => d.Id == r.DepartmentId, ct)) return ApiErrors.Validation("departmentId", "Select a department.");
        if (r.DesignationId is { } des && !await db.Designations.AnyAsync(d => d.Id == des, ct)) return ApiErrors.Validation("designationId", "Select a valid designation.");
        if (r.HiringManagerId is { } hm && !await db.Employees.AnyAsync(e => e.Id == hm && e.Status != EmployeeStatus.Exited, ct))
            return ApiErrors.Validation("hiringManagerId", "Select a valid hiring manager.");
        return null;
    }

    private static void ApplyOpening(JobOpening o, UpsertOpening r)
    {
        o.Title = r.Title.Trim(); o.DepartmentId = r.DepartmentId; o.DesignationId = r.DesignationId; o.Positions = r.Positions;
        o.Location = r.Location?.Trim(); o.EmploymentType = r.EmploymentType; o.Status = r.Status; o.HiringManagerId = r.HiringManagerId;
        o.Description = r.Description?.Trim();
    }

    private static async Task<IResult?> ValidateCandidateAsync(UpsertCandidate r, HrmsDbContext db, int? id, CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(r.Name) || r.Name.Trim().Length < 2) return ApiErrors.Validation("name", "Enter the candidate's name.");
        var email = r.Email?.Trim() ?? "";
        if (!System.Text.RegularExpressions.Regex.IsMatch(email, @"^[^@\s]+@[^@\s]+\.[^@\s]+$")) return ApiErrors.Validation("email", "Enter a valid email.");
        if (r.OpeningId is { } oid && !await db.Set<JobOpening>().AnyAsync(o => o.Id == oid, ct)) return ApiErrors.Validation("openingId", "Select a valid opening.");
        if (r.OpeningId is not null && await db.Set<Candidate>().AnyAsync(c => c.Email == email.ToLower() && c.OpeningId == r.OpeningId && c.Id != id, ct))
            return ApiErrors.Validation("email", "This candidate has already applied to this opening.");
        if (r.ScorePercent is < 0 or > 100) return ApiErrors.Validation("scorePercent", "Score must be 0–100.");
        if (r.ExperienceYears is < 0 or > 60) return ApiErrors.Validation("experienceYears", "Experience must be 0–60 years.");
        if (r.CurrentSalary is < 0) return ApiErrors.Validation("currentSalary", "Salary can't be negative.");
        if (r.ExpectedSalary is < 0) return ApiErrors.Validation("expectedSalary", "Salary can't be negative.");
        if (r.NoticePeriodDays is < 0 or > 365) return ApiErrors.Validation("noticePeriodDays", "Notice period must be 0–365 days.");
        if (r.Rating is < 1 or > 5) return ApiErrors.Validation("rating", "Rating must be 1–5.");
        if (r.DateOfBirth is { } dob && (dob > DateOnly.FromDateTime(DateTime.Today).AddYears(-16) || dob.Year < 1940)) return ApiErrors.Validation("dateOfBirth", "Enter a valid date of birth.");
        return null;
    }

    private static void ApplyCandidate(Candidate c, UpsertCandidate r)
    {
        c.Phone = r.Phone?.Trim(); c.DateOfBirth = r.DateOfBirth; c.Gender = r.Gender; c.Location = r.Location?.Trim();
        c.HighestQualification = r.HighestQualification?.Trim(); c.Institute = r.Institute?.Trim(); c.ScorePercent = r.ScorePercent;
        c.ExperienceYears = r.ExperienceYears; c.CurrentCompany = r.CurrentCompany?.Trim(); c.CurrentSalary = r.CurrentSalary;
        c.ExpectedSalary = r.ExpectedSalary; c.NoticePeriodDays = r.NoticePeriodDays; c.Skills = r.Skills?.Trim(); c.Languages = r.Languages?.Trim();
        c.Source = r.Source; c.OpeningId = r.OpeningId; c.Rating = r.Rating; c.Notes = r.Notes?.Trim();
    }

    private static async Task<IResult?> ValidateInterviewAsync(UpsertInterview r, HrmsDbContext db, CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(r.RoundName)) return ApiErrors.Validation("roundName", "Enter the round name.");
        if (!await db.Set<Candidate>().AnyAsync(c => c.Id == r.CandidateId, ct)) return ApiErrors.Validation("candidateId", "Select a candidate.");
        if (!await db.Employees.AnyAsync(e => e.Id == r.InterviewerId && e.Status != EmployeeStatus.Exited, ct)) return ApiErrors.Validation("interviewerId", "Select an interviewer.");
        if (r.DurationMinutes is < 10 or > 480) return ApiErrors.Validation("durationMinutes", "Duration must be 10–480 minutes.");
        if (r.ScheduledAt == default) return ApiErrors.Validation("scheduledAt", "Pick a date and time.");
        if (r.Rating is < 1 or > 5) return ApiErrors.Validation("rating", "Rating must be 1–5.");
        return null;
    }

    private static void ApplyInterview(CandidateInterview i, UpsertInterview r)
    {
        i.ScheduledAt = r.ScheduledAt.Kind == DateTimeKind.Unspecified ? DateTime.SpecifyKind(r.ScheduledAt, DateTimeKind.Utc) : r.ScheduledAt.ToUniversalTime();
        i.DurationMinutes = r.DurationMinutes ?? 45; i.InterviewerId = r.InterviewerId; i.Mode = r.Mode; i.LocationOrLink = r.LocationOrLink?.Trim();
    }
}
