using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace Hrms.Api.Data;

// =====================================================================================================================
// Records module: employee documents, background verification (BGV), recruitment (openings / candidates / interviews).
// =====================================================================================================================

public enum DocumentCategory { Personal, Office }
public enum DocumentVerification { Pending, Verified, Rejected }
public enum BgvStatus { Initiated, InProgress, Clear, Discrepancy, Failed }
public enum JobOpeningStatus { Open, OnHold, Closed }
public enum CandidateSource { Referral, Portal, Campus, WalkIn, Website }
public enum CandidateStage { Applied, Screening, Interview, Offered, Hired, Rejected, Withdrawn }
public enum InterviewMode { InPerson, Video, Phone }
public enum InterviewStatus { Scheduled, Attended, NotAttended, Hold, Postponed, Cancelled }
public enum InterviewResult { Pending, Pass, Fail }

// ---------------- Documents ----------------
public class DocumentType
{
    public int Id { get; set; }
    public required string Name { get; set; }
    public DocumentCategory Category { get; set; }
    public string? Description { get; set; }
    public bool IsRequired { get; set; }
    /// <summary>Applies to every employee (all document types currently do; kept for future per-group rules).</summary>
    public bool AllEmployees { get; set; } = true;
    public int SortOrder { get; set; }
    public bool IsActive { get; set; } = true;
}

public class EmployeeDocument
{
    public int Id { get; set; }
    public int EmployeeId { get; set; }
    public Employee? Employee { get; set; }
    public int DocumentTypeId { get; set; }
    public DocumentType? DocumentType { get; set; }
    public required string OriginalName { get; set; }
    /// <summary>Path relative to the uploads root (server-generated; never derived from the client file name).</summary>
    public required string StoredPath { get; set; }
    public required string ContentType { get; set; }
    public long SizeBytes { get; set; }
    public int? UploadedById { get; set; }
    public Employee? UploadedBy { get; set; }
    public DateTime UploadedAt { get; set; } = DateTime.UtcNow;
    /// <summary>Optional month the document relates to (first day of month), e.g. payslip-like documents.</summary>
    public DateOnly? EffectiveMonth { get; set; }
    public DocumentVerification Status { get; set; }
    public string? ReviewNote { get; set; }
    public int? ReviewedById { get; set; }
    public Employee? ReviewedBy { get; set; }
    public DateTime? ReviewedAt { get; set; }
}

// ---------------- Background verification ----------------
public class BgvCheckType
{
    public int Id { get; set; }
    public required string Name { get; set; }
    public string? Description { get; set; }
    public int SortOrder { get; set; }
    public bool IsActive { get; set; } = true;
}

public class BgvCheck
{
    public int Id { get; set; }
    public int EmployeeId { get; set; }
    public Employee? Employee { get; set; }
    public int CheckTypeId { get; set; }
    public BgvCheckType? CheckType { get; set; }
    public DateOnly InitiatedOn { get; set; }
    public string? Agency { get; set; }
    public BgvStatus Status { get; set; }
    public DateOnly? CompletedOn { get; set; }
    public string? Notes { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    public DateTime UpdatedAt { get; set; } = DateTime.UtcNow;
    public List<BgvCheckEvent> Events { get; set; } = [];
}

public class BgvCheckEvent
{
    public long Id { get; set; }
    public int BgvCheckId { get; set; }
    public BgvCheck? Check { get; set; }
    public BgvStatus Status { get; set; }
    public string? Note { get; set; }
    public int? ById { get; set; }
    public Employee? By { get; set; }
    public DateTime At { get; set; } = DateTime.UtcNow;
}

// ---------------- Recruitment ----------------
public class JobOpening
{
    public int Id { get; set; }
    public required string Title { get; set; }
    public int DepartmentId { get; set; }
    public Department? Department { get; set; }
    public int? DesignationId { get; set; }
    public Designation? Designation { get; set; }
    public int Positions { get; set; } = 1;
    public string? Location { get; set; }
    public EmploymentType EmploymentType { get; set; }
    public JobOpeningStatus Status { get; set; }
    public int? HiringManagerId { get; set; }
    public Employee? HiringManager { get; set; }
    public string? Description { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}

public class Candidate
{
    public int Id { get; set; }
    public int? OpeningId { get; set; }
    public JobOpening? Opening { get; set; }
    public required string Name { get; set; }
    public required string Email { get; set; }
    public string? Phone { get; set; }
    public DateOnly? DateOfBirth { get; set; }
    public Gender? Gender { get; set; }
    public string? Location { get; set; }
    public string? HighestQualification { get; set; }
    public string? Institute { get; set; }
    public decimal? ScorePercent { get; set; }
    public decimal? ExperienceYears { get; set; }
    public string? CurrentCompany { get; set; }
    public decimal? CurrentSalary { get; set; }
    public decimal? ExpectedSalary { get; set; }
    public int? NoticePeriodDays { get; set; }
    public string? Skills { get; set; }
    public string? Languages { get; set; }
    public CandidateSource Source { get; set; }
    public string? ResumeName { get; set; }
    public string? ResumePath { get; set; }
    public string? ResumeContentType { get; set; }
    public long? ResumeSize { get; set; }
    public CandidateStage Stage { get; set; }
    public DateTime StageChangedAt { get; set; } = DateTime.UtcNow;
    public int? Rating { get; set; }
    public string? Notes { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    public List<CandidateStageEvent> StageEvents { get; set; } = [];
    public List<CandidateInterview> Interviews { get; set; } = [];
}

public class CandidateStageEvent
{
    public long Id { get; set; }
    public int CandidateId { get; set; }
    public Candidate? Candidate { get; set; }
    public CandidateStage? FromStage { get; set; }
    public CandidateStage ToStage { get; set; }
    public string? Note { get; set; }
    public int? ById { get; set; }
    public Employee? By { get; set; }
    public DateTime At { get; set; } = DateTime.UtcNow;
}

public class CandidateInterview
{
    public int Id { get; set; }
    public int CandidateId { get; set; }
    public Candidate? Candidate { get; set; }
    public required string RoundName { get; set; }
    /// <summary>UTC instant.</summary>
    public DateTime ScheduledAt { get; set; }
    public int DurationMinutes { get; set; } = 45;
    public int InterviewerId { get; set; }
    public Employee? Interviewer { get; set; }
    public InterviewMode Mode { get; set; }
    public string? LocationOrLink { get; set; }
    public InterviewStatus Status { get; set; }
    public string? Feedback { get; set; }
    public int? Rating { get; set; }
    public InterviewResult Result { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    public DateTime? FeedbackAt { get; set; }
}

// ---------------- EF configuration ----------------
public class DocumentTypeConfig : IEntityTypeConfiguration<DocumentType>
{
    public void Configure(EntityTypeBuilder<DocumentType> e)
    {
        e.Property(x => x.Name).HasMaxLength(120);
        e.HasIndex(x => x.Name).IsUnique();
        e.Property(x => x.Category).HasConversion<string>().HasMaxLength(30);
        e.Property(x => x.Description).HasMaxLength(1000);
    }
}

public class EmployeeDocumentConfig : IEntityTypeConfiguration<EmployeeDocument>
{
    public void Configure(EntityTypeBuilder<EmployeeDocument> e)
    {
        e.Property(x => x.Status).HasConversion<string>().HasMaxLength(30);
        e.Property(x => x.OriginalName).HasMaxLength(260);
        e.Property(x => x.StoredPath).HasMaxLength(400);
        e.Property(x => x.ContentType).HasMaxLength(120);
        e.Property(x => x.ReviewNote).HasMaxLength(1000);
        e.HasIndex(x => new { x.EmployeeId, x.DocumentTypeId });
        e.HasIndex(x => x.Status);
        e.HasOne(x => x.Employee).WithMany().HasForeignKey(x => x.EmployeeId).OnDelete(DeleteBehavior.Cascade);
        e.HasOne(x => x.DocumentType).WithMany().HasForeignKey(x => x.DocumentTypeId).OnDelete(DeleteBehavior.Restrict);
        e.HasOne(x => x.UploadedBy).WithMany().HasForeignKey(x => x.UploadedById).OnDelete(DeleteBehavior.NoAction);
        e.HasOne(x => x.ReviewedBy).WithMany().HasForeignKey(x => x.ReviewedById).OnDelete(DeleteBehavior.NoAction);
    }
}

public class BgvCheckTypeConfig : IEntityTypeConfiguration<BgvCheckType>
{
    public void Configure(EntityTypeBuilder<BgvCheckType> e)
    {
        e.Property(x => x.Name).HasMaxLength(120);
        e.HasIndex(x => x.Name).IsUnique();
        e.Property(x => x.Description).HasMaxLength(1000);
    }
}

public class BgvCheckConfig : IEntityTypeConfiguration<BgvCheck>
{
    public void Configure(EntityTypeBuilder<BgvCheck> e)
    {
        e.Property(x => x.Status).HasConversion<string>().HasMaxLength(30);
        e.Property(x => x.Agency).HasMaxLength(200);
        e.Property(x => x.Notes).HasMaxLength(4000);
        e.HasIndex(x => new { x.EmployeeId, x.CheckTypeId });
        e.HasIndex(x => x.Status);
        e.HasOne(x => x.Employee).WithMany().HasForeignKey(x => x.EmployeeId).OnDelete(DeleteBehavior.Cascade);
        e.HasOne(x => x.CheckType).WithMany().HasForeignKey(x => x.CheckTypeId).OnDelete(DeleteBehavior.Restrict);
    }
}

public class BgvCheckEventConfig : IEntityTypeConfiguration<BgvCheckEvent>
{
    public void Configure(EntityTypeBuilder<BgvCheckEvent> e)
    {
        e.Property(x => x.Status).HasConversion<string>().HasMaxLength(30);
        e.Property(x => x.Note).HasMaxLength(2000);
        e.HasIndex(x => x.BgvCheckId);
        e.HasOne(x => x.Check).WithMany(c => c.Events).HasForeignKey(x => x.BgvCheckId).OnDelete(DeleteBehavior.Cascade);
        e.HasOne(x => x.By).WithMany().HasForeignKey(x => x.ById).OnDelete(DeleteBehavior.NoAction);
    }
}

public class JobOpeningConfig : IEntityTypeConfiguration<JobOpening>
{
    public void Configure(EntityTypeBuilder<JobOpening> e)
    {
        e.Property(x => x.Title).HasMaxLength(200);
        e.Property(x => x.Location).HasMaxLength(120);
        e.Property(x => x.Description).HasMaxLength(4000);
        e.Property(x => x.Status).HasConversion<string>().HasMaxLength(30);
        e.Property(x => x.EmploymentType).HasConversion<string>().HasMaxLength(30);
        e.HasIndex(x => x.Status);
        e.HasOne(x => x.Department).WithMany().HasForeignKey(x => x.DepartmentId).OnDelete(DeleteBehavior.Restrict);
        e.HasOne(x => x.Designation).WithMany().HasForeignKey(x => x.DesignationId).OnDelete(DeleteBehavior.Restrict);
        e.HasOne(x => x.HiringManager).WithMany().HasForeignKey(x => x.HiringManagerId).OnDelete(DeleteBehavior.NoAction);
    }
}

public class CandidateConfig : IEntityTypeConfiguration<Candidate>
{
    public void Configure(EntityTypeBuilder<Candidate> e)
    {
        e.Property(x => x.Name).HasMaxLength(160);
        e.Property(x => x.Email).HasMaxLength(200);
        e.Property(x => x.Phone).HasMaxLength(40);
        e.Property(x => x.Gender).HasConversion<string>().HasMaxLength(30);
        e.Property(x => x.Source).HasConversion<string>().HasMaxLength(30);
        e.Property(x => x.Stage).HasConversion<string>().HasMaxLength(30);
        e.Property(x => x.ScorePercent).HasPrecision(5, 2);
        e.Property(x => x.ExperienceYears).HasPrecision(5, 1);
        e.Property(x => x.CurrentSalary).HasPrecision(12, 2);
        e.Property(x => x.ExpectedSalary).HasPrecision(12, 2);
        e.Property(x => x.Skills).HasMaxLength(1000);
        e.Property(x => x.Notes).HasMaxLength(4000);
        e.Property(x => x.ResumeName).HasMaxLength(260);
        e.Property(x => x.ResumeContentType).HasMaxLength(120);
        e.HasIndex(x => x.Stage);
        e.HasIndex(x => x.OpeningId);
        e.HasIndex(x => x.Email);
        e.HasOne(x => x.Opening).WithMany().HasForeignKey(x => x.OpeningId).OnDelete(DeleteBehavior.SetNull);
    }
}

public class CandidateStageEventConfig : IEntityTypeConfiguration<CandidateStageEvent>
{
    public void Configure(EntityTypeBuilder<CandidateStageEvent> e)
    {
        e.Property(x => x.FromStage).HasConversion<string>().HasMaxLength(30);
        e.Property(x => x.ToStage).HasConversion<string>().HasMaxLength(30);
        e.Property(x => x.Note).HasMaxLength(2000);
        e.HasIndex(x => x.CandidateId);
        e.HasOne(x => x.Candidate).WithMany(c => c.StageEvents).HasForeignKey(x => x.CandidateId).OnDelete(DeleteBehavior.Cascade);
        e.HasOne(x => x.By).WithMany().HasForeignKey(x => x.ById).OnDelete(DeleteBehavior.NoAction);
    }
}

public class CandidateInterviewConfig : IEntityTypeConfiguration<CandidateInterview>
{
    public void Configure(EntityTypeBuilder<CandidateInterview> e)
    {
        e.Property(x => x.RoundName).HasMaxLength(120);
        e.Property(x => x.LocationOrLink).HasMaxLength(400);
        e.Property(x => x.Feedback).HasMaxLength(4000);
        e.Property(x => x.Mode).HasConversion<string>().HasMaxLength(30);
        e.Property(x => x.Status).HasConversion<string>().HasMaxLength(30);
        e.Property(x => x.Result).HasConversion<string>().HasMaxLength(30);
        e.HasIndex(x => x.ScheduledAt);
        e.HasIndex(x => new { x.InterviewerId, x.ScheduledAt });
        e.HasOne(x => x.Candidate).WithMany(c => c.Interviews).HasForeignKey(x => x.CandidateId).OnDelete(DeleteBehavior.Cascade);
        e.HasOne(x => x.Interviewer).WithMany().HasForeignKey(x => x.InterviewerId).OnDelete(DeleteBehavior.NoAction);
    }
}

// ---------------- File storage ----------------
/// <summary>
/// Local file storage under {contentRoot}/App_Data/uploads. Stored paths are always server-generated
/// ({folder}/{guid}{ext}); client file names are kept only as display metadata.
/// </summary>
public static class RecordsStorage
{
    public const long MaxBytes = 10 * 1024 * 1024;
    public static readonly string[] AllowedExtensions = [".pdf", ".jpg", ".jpeg", ".png", ".webp", ".doc", ".docx"];

    private static string? _root;
    public static string Root => _root ??= Path.Combine(Directory.GetCurrentDirectory(), "App_Data", "uploads");
    public static void Configure(string contentRoot) => _root = Path.Combine(contentRoot, "App_Data", "uploads");

    public static string ContentTypeFor(string ext) => ext.ToLowerInvariant() switch
    {
        ".pdf" => "application/pdf",
        ".jpg" or ".jpeg" => "image/jpeg",
        ".png" => "image/png",
        ".webp" => "image/webp",
        ".doc" => "application/msword",
        ".docx" => "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        _ => "application/octet-stream"
    };

    public static bool IsInline(string contentType) => contentType == "application/pdf" || contentType.StartsWith("image/");

    /// <summary>Validates name/size/extension. Returns an error message or null.</summary>
    public static string? Validate(string fileName, long length)
    {
        if (length <= 0) return "The file is empty.";
        if (length > MaxBytes) return "Files must be 10 MB or smaller.";
        var ext = Path.GetExtension(fileName).ToLowerInvariant();
        if (!AllowedExtensions.Contains(ext)) return "Allowed file types: PDF, JPG, PNG, WEBP, DOC, DOCX.";
        return null;
    }

    /// <summary>Checks the first bytes match the claimed extension (stops e.g. HTML renamed to .png).</summary>
    public static bool SignatureMatches(string ext, ReadOnlySpan<byte> head)
    {
        static bool StartsWith(ReadOnlySpan<byte> h, params byte[] sig) => h.Length >= sig.Length && h[..sig.Length].SequenceEqual(sig);
        return ext switch
        {
            ".pdf" => StartsWith(head, 0x25, 0x50, 0x44, 0x46),
            ".png" => StartsWith(head, 0x89, 0x50, 0x4E, 0x47),
            ".jpg" or ".jpeg" => StartsWith(head, 0xFF, 0xD8, 0xFF),
            ".webp" => StartsWith(head, 0x52, 0x49, 0x46, 0x46) && head.Length >= 12 && head[8..12].SequenceEqual("WEBP"u8),
            ".doc" => StartsWith(head, 0xD0, 0xCF, 0x11, 0xE0),
            ".docx" => StartsWith(head, 0x50, 0x4B, 0x03, 0x04),
            _ => false
        };
    }

    /// <summary>Copies the stream to {root}/{folder}/{guid}{ext}; returns the relative stored path.</summary>
    public static async Task<string> SaveAsync(Stream content, string folder, string ext, CancellationToken ct)
    {
        var rel = Path.Combine(folder, $"{Guid.NewGuid():N}{ext.ToLowerInvariant()}").Replace('\\', '/');
        var full = Resolve(rel) ?? throw new InvalidOperationException("Invalid storage path.");
        Directory.CreateDirectory(Path.GetDirectoryName(full)!);
        await using var fs = new FileStream(full, FileMode.CreateNew, FileAccess.Write, FileShare.None, 81920, useAsync: true);
        await content.CopyToAsync(fs, ct);
        return rel;
    }

    public static async Task<string> SaveBytesAsync(byte[] bytes, string folder, string ext, CancellationToken ct)
    {
        using var ms = new MemoryStream(bytes);
        return await SaveAsync(ms, folder, ext, ct);
    }

    /// <summary>Absolute path for a stored relative path, or null if it would escape the uploads root.</summary>
    public static string? Resolve(string relative)
    {
        var root = Path.GetFullPath(Root);
        var full = Path.GetFullPath(Path.Combine(root, relative));
        return full.StartsWith(root + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase) ? full : null;
    }

    public static void TryDelete(string? relative)
    {
        if (string.IsNullOrEmpty(relative)) return;
        try { if (Resolve(relative) is { } p && File.Exists(p)) File.Delete(p); } catch { /* best effort */ }
    }

    /// <summary>Strips any path parts and control characters from a client file name (display only).</summary>
    public static string SafeDisplayName(string? name)
    {
        var n = Path.GetFileName((name ?? "file").Replace('\\', '/').Split('/').Last());
        n = new string(n.Where(c => !char.IsControl(c) && c != '"').ToArray()).Trim();
        if (n.Length == 0) n = "file";
        return n.Length > 200 ? n[..150] + n[^20..] : n;
    }
}
