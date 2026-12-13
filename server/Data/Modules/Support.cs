using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace Hrms.Api.Data;

// ============================================================================================
// Support desk module: customer support items ("SMS IDs"), worksheet hours, support level config,
// releases + version planning, client meetings, product demos and daily product health checks.
// Products are the existing Project entity.
// ============================================================================================

public enum SupportChannel { Phone, Email, Chat, VideoCall, Direct, WhatsApp }
public enum SupportCategory { Issue, Requirement, Support, LiveIssue, Development, Testing, Clarification, Acknowledgement }
public enum SupportPriority { Critical, Important, General }
public enum SupportLevel { L1, L2, L3, L4 }
public enum SupportTeam { Support, Development, QA, BA, Infra }
public enum SupportStatus
{
    YetToStart, Pending, InProcess, OnTesting, Hold, NeedClarity, ClientPending, SupplierPending, UnderObservation, Invalid, Completed, Closed
}
public enum SupportTrackStatus { NotStarted, InProgress, OnHold, Done }

public enum ReleaseRequestType { Planned, Emergency, Rollback, ReRelease, Hotfix }
public enum ReleaseAppType { Web, API, Windows, Mobile, DB }
public enum ReleaseApproval { Pending, Approved, Rejected }
public enum ReleaseExecution { Pending, Completed, Cancelled }
public enum ReleaseVersionStatus { Planning, InProgress, Released }

public enum ClientMeetingStatus { Scheduled, Completed, Cancelled, Postponed }
public enum DemoStage { Scheduled, Done, FollowUp, Won, Lost }
public enum HealthCheckCategory { B2B, B2C, BackOffice, Mobile, API }
public enum HealthCheckStatus { OK, Issue, Skipped }

public class SupportItem
{
    public int Id { get; set; }
    public string Ref { get; set; } = "";
    public DateTime ReceivedAt { get; set; }
    public SupportChannel Channel { get; set; }
    public string? ContactName { get; set; }
    public int ProjectId { get; set; }
    public Project? Project { get; set; }
    public required string Subject { get; set; }
    public string? Details { get; set; }
    public SupportCategory Category { get; set; }
    public string? SubCategory { get; set; }
    public SupportPriority Priority { get; set; } = SupportPriority.General;
    public SupportLevel Level { get; set; } = SupportLevel.L1;
    public SupportTeam Team { get; set; } = SupportTeam.Support;
    public int? AssigneeId { get; set; }
    public Employee? Assignee { get; set; }
    public SupportStatus Status { get; set; } = SupportStatus.YetToStart;
    public DateTime StatusChangedAt { get; set; } = DateTime.UtcNow;
    public DateOnly? TargetDate { get; set; }
    public DateTime? BetaAt { get; set; }
    public DateTime? LiveAt { get; set; }
    public DateTime? CompletedAt { get; set; }
    /// <summary>Received → completed (or live), in minutes. Set when the item finishes.</summary>
    public int? TatMinutes { get; set; }
    /// <summary>Minutes spent waiting on the client / supplier (subtracted for "client TAT").</summary>
    public int ClientWaitMinutes { get; set; }
    public string? Tags { get; set; }
    public int? FeedbackRating { get; set; }
    public string? FeedbackNote { get; set; }
    public int? VersionId { get; set; }
    public ReleaseVersion? Version { get; set; }

    public SupportTrackStatus BaStatus { get; set; }
    public string? BaRemarks { get; set; }
    public bool BaDone { get; set; }
    public SupportTrackStatus DevStatus { get; set; }
    public string? DevRemarks { get; set; }
    public bool DevDone { get; set; }
    public SupportTrackStatus QaStatus { get; set; }
    public string? QaRemarks { get; set; }
    public bool QaDone { get; set; }

    public int CreatedById { get; set; }
    public Employee? CreatedBy { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    public DateTime UpdatedAt { get; set; } = DateTime.UtcNow;

    public List<SupportEvent> Events { get; set; } = [];
    public List<SupportWorklog> Worklogs { get; set; } = [];

    public static bool IsOpenStatus(SupportStatus s) => s is not (SupportStatus.Invalid or SupportStatus.Completed or SupportStatus.Closed);
}

public class SupportEvent
{
    public long Id { get; set; }
    public int SupportItemId { get; set; }
    public SupportItem? Item { get; set; }
    public int? ActorId { get; set; }
    public Employee? Actor { get; set; }
    /// <summary>Created, Status, Assigned, Level, Track, Edit, Comment, Feedback, Release.</summary>
    public required string Kind { get; set; }
    public required string Text { get; set; }
    public DateTime At { get; set; } = DateTime.UtcNow;
}

public class SupportWorklog
{
    public long Id { get; set; }
    public int SupportItemId { get; set; }
    public SupportItem? Item { get; set; }
    public int EmployeeId { get; set; }
    public Employee? Employee { get; set; }
    public DateOnly Date { get; set; }
    public decimal Hours { get; set; }
    public string? Note { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}

public class SupportLevelConfig
{
    public int Id { get; set; }
    public int EmployeeId { get; set; }
    public Employee? Employee { get; set; }
    public SupportLevel Level { get; set; }
    public SupportTeam Team { get; set; }
    /// <summary>Comma-separated project ids this person covers (empty = all products).</summary>
    public string? ProductIds { get; set; }
    public bool CustomerFacing { get; set; }
    public bool IsActive { get; set; } = true;
    public DateTime UpdatedAt { get; set; } = DateTime.UtcNow;
}

public class ReleaseVersion
{
    public int Id { get; set; }
    public int ProjectId { get; set; }
    public Project? Project { get; set; }
    public required string VersionNo { get; set; }
    public string? BaseVersion { get; set; }
    public int? OwnerId { get; set; }
    public Employee? Owner { get; set; }
    public DateOnly PlannedStart { get; set; }
    public DateOnly PlannedEnd { get; set; }
    public DateOnly? ExpectedRelease { get; set; }
    public DateOnly? ActualRelease { get; set; }
    public ReleaseVersionStatus Status { get; set; }
    public string? Notes { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}

public class Release
{
    public int Id { get; set; }
    public string Ref { get; set; } = "";
    public int ProjectId { get; set; }
    public Project? Project { get; set; }
    public int? VersionId { get; set; }
    public ReleaseVersion? Version { get; set; }
    public ReleaseRequestType RequestType { get; set; }
    public ReleaseAppType AppType { get; set; }
    public required string Environment { get; set; }
    /// <summary>Comma-separated checklist keys (Dll, NewDll, Files, NewFiles, Config, DbScript, SpChange, SpNew, Table, Function, DataFix, Assets).</summary>
    public string? Checklist { get; set; }
    public string? BuildRef { get; set; }
    public string? Notes { get; set; }
    public string? Reason { get; set; }
    public DateTime? PlannedAt { get; set; }
    public int? TestedById { get; set; }
    public Employee? TestedBy { get; set; }
    public int? CodeVerifiedById { get; set; }
    public Employee? CodeVerifiedBy { get; set; }
    public int? LeadVerifiedById { get; set; }
    public Employee? LeadVerifiedBy { get; set; }
    public int RequestedById { get; set; }
    public Employee? RequestedBy { get; set; }
    public DateTime RequestedAt { get; set; } = DateTime.UtcNow;

    public ReleaseApproval Approval { get; set; }
    public int? ApprovedById { get; set; }
    public Employee? ApprovedBy { get; set; }
    public string? ApprovalComment { get; set; }
    public DateTime? ApprovedAt { get; set; }

    public ReleaseExecution Execution { get; set; }
    public DateTime? ReleasedAt { get; set; }
    public int? ReleasedById { get; set; }
    public Employee? ReleasedBy { get; set; }
    public bool QualityChecked { get; set; }
    public string? QualityNote { get; set; }

    public List<ReleaseItemLink> Items { get; set; } = [];
}

public class ReleaseItemLink
{
    public int ReleaseId { get; set; }
    public Release? Release { get; set; }
    public int SupportItemId { get; set; }
    public SupportItem? Item { get; set; }
}

public class ClientMeeting
{
    public int Id { get; set; }
    public int? ProjectId { get; set; }
    public Project? Project { get; set; }
    public DateOnly Date { get; set; }
    public TimeOnly StartTime { get; set; }
    public TimeOnly EndTime { get; set; }
    public required string Topic { get; set; }
    public string? ClientParticipants { get; set; }
    public string? SupplierParticipants { get; set; }
    public string? JoinLink { get; set; }
    public ClientMeetingStatus Status { get; set; }
    public string? Minutes { get; set; }
    public int CreatedById { get; set; }
    public Employee? CreatedBy { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    public List<ClientMeetingAttendee> Attendees { get; set; } = [];
}

public class ClientMeetingAttendee
{
    public int MeetingId { get; set; }
    public ClientMeeting? Meeting { get; set; }
    public int EmployeeId { get; set; }
    public Employee? Employee { get; set; }
}

public class ProductDemo
{
    public int Id { get; set; }
    public required string Customer { get; set; }
    public string? ContactPerson { get; set; }
    public string? ContactPhone { get; set; }
    public string? ContactEmail { get; set; }
    public int? ProjectId { get; set; }
    public Project? Project { get; set; }
    public DateOnly DemoDate { get; set; }
    public int? ConductedById { get; set; }
    public Employee? ConductedBy { get; set; }
    public string? AttendedBy { get; set; }
    public string? Requirements { get; set; }
    public string? ExpectedSegments { get; set; }
    public decimal? ExpectedRevenue { get; set; }
    public DateOnly? ExpectedGoLive { get; set; }
    public DemoStage Stage { get; set; }
    public string? Reference { get; set; }
    public string? Notes { get; set; }
    public int CreatedById { get; set; }
    public Employee? CreatedBy { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    public DateTime UpdatedAt { get; set; } = DateTime.UtcNow;
}

public class HealthCheckItem
{
    public int Id { get; set; }
    public int ProjectId { get; set; }
    public Project? Project { get; set; }
    public HealthCheckCategory Category { get; set; }
    public required string Feature { get; set; }
    public string? Scenario { get; set; }
    public int SortOrder { get; set; }
    public bool IsActive { get; set; } = true;
}

public class HealthCheckRun
{
    public long Id { get; set; }
    public int ItemId { get; set; }
    public HealthCheckItem? Item { get; set; }
    public DateOnly Date { get; set; }
    public HealthCheckStatus Status { get; set; }
    public string? Remarks { get; set; }
    public int CheckedById { get; set; }
    public Employee? CheckedBy { get; set; }
    public DateTime CheckedAt { get; set; } = DateTime.UtcNow;
}

// ------------------------------------------------------------------ EF configuration

public class SupportItemConfig : IEntityTypeConfiguration<SupportItem>
{
    public void Configure(EntityTypeBuilder<SupportItem> e)
    {
        e.HasIndex(x => x.Ref);
        e.HasIndex(x => new { x.Status, x.ReceivedAt });
        e.HasIndex(x => x.ReceivedAt);
        e.HasIndex(x => x.CompletedAt);
        e.HasIndex(x => new { x.AssigneeId, x.Status });
        e.HasIndex(x => new { x.ProjectId, x.Status });
        e.Property(x => x.Ref).HasMaxLength(20);
        e.Property(x => x.Subject).HasMaxLength(300);
        e.Property(x => x.Details).HasMaxLength(4000);
        e.Property(x => x.ContactName).HasMaxLength(150);
        e.Property(x => x.SubCategory).HasMaxLength(100);
        e.Property(x => x.Tags).HasMaxLength(300);
        e.Property(x => x.FeedbackNote).HasMaxLength(1000);
        e.Property(x => x.BaRemarks).HasMaxLength(1000);
        e.Property(x => x.DevRemarks).HasMaxLength(1000);
        e.Property(x => x.QaRemarks).HasMaxLength(1000);
        e.Property(x => x.Channel).HasConversion<string>().HasMaxLength(30);
        e.Property(x => x.Category).HasConversion<string>().HasMaxLength(30);
        e.Property(x => x.Priority).HasConversion<string>().HasMaxLength(30);
        e.Property(x => x.Level).HasConversion<string>().HasMaxLength(30);
        e.Property(x => x.Team).HasConversion<string>().HasMaxLength(30);
        e.Property(x => x.Status).HasConversion<string>().HasMaxLength(30);
        e.Property(x => x.BaStatus).HasConversion<string>().HasMaxLength(30);
        e.Property(x => x.DevStatus).HasConversion<string>().HasMaxLength(30);
        e.Property(x => x.QaStatus).HasConversion<string>().HasMaxLength(30);
        e.HasOne(x => x.Project).WithMany().HasForeignKey(x => x.ProjectId).OnDelete(DeleteBehavior.NoAction);
        e.HasOne(x => x.Assignee).WithMany().HasForeignKey(x => x.AssigneeId).OnDelete(DeleteBehavior.NoAction);
        e.HasOne(x => x.CreatedBy).WithMany().HasForeignKey(x => x.CreatedById).OnDelete(DeleteBehavior.NoAction);
        e.HasOne(x => x.Version).WithMany().HasForeignKey(x => x.VersionId).OnDelete(DeleteBehavior.NoAction);
    }
}

public class SupportEventConfig : IEntityTypeConfiguration<SupportEvent>
{
    public void Configure(EntityTypeBuilder<SupportEvent> e)
    {
        e.HasIndex(x => new { x.SupportItemId, x.At });
        e.HasIndex(x => new { x.Kind, x.At });
        e.Property(x => x.Kind).HasMaxLength(30);
        e.Property(x => x.Text).HasMaxLength(4000);
        e.HasOne(x => x.Item).WithMany(i => i.Events).HasForeignKey(x => x.SupportItemId).OnDelete(DeleteBehavior.Cascade);
        e.HasOne(x => x.Actor).WithMany().HasForeignKey(x => x.ActorId).OnDelete(DeleteBehavior.NoAction);
    }
}

public class SupportWorklogConfig : IEntityTypeConfiguration<SupportWorklog>
{
    public void Configure(EntityTypeBuilder<SupportWorklog> e)
    {
        e.HasIndex(x => new { x.EmployeeId, x.Date });
        e.HasIndex(x => x.SupportItemId);
        e.Property(x => x.Hours).HasPrecision(5, 2);
        e.Property(x => x.Note).HasMaxLength(1000);
        e.HasOne(x => x.Item).WithMany(i => i.Worklogs).HasForeignKey(x => x.SupportItemId).OnDelete(DeleteBehavior.Cascade);
        e.HasOne(x => x.Employee).WithMany().HasForeignKey(x => x.EmployeeId).OnDelete(DeleteBehavior.NoAction);
    }
}

public class SupportLevelConfigConfig : IEntityTypeConfiguration<SupportLevelConfig>
{
    public void Configure(EntityTypeBuilder<SupportLevelConfig> e)
    {
        e.HasIndex(x => x.EmployeeId).IsUnique();
        e.Property(x => x.Level).HasConversion<string>().HasMaxLength(30);
        e.Property(x => x.Team).HasConversion<string>().HasMaxLength(30);
        e.Property(x => x.ProductIds).HasMaxLength(200);
        e.HasOne(x => x.Employee).WithMany().HasForeignKey(x => x.EmployeeId).OnDelete(DeleteBehavior.Cascade);
    }
}

public class ReleaseVersionConfig : IEntityTypeConfiguration<ReleaseVersion>
{
    public void Configure(EntityTypeBuilder<ReleaseVersion> e)
    {
        e.HasIndex(x => new { x.ProjectId, x.VersionNo }).IsUnique();
        e.Property(x => x.VersionNo).HasMaxLength(40);
        e.Property(x => x.BaseVersion).HasMaxLength(40);
        e.Property(x => x.Notes).HasMaxLength(2000);
        e.Property(x => x.Status).HasConversion<string>().HasMaxLength(30);
        e.HasOne(x => x.Project).WithMany().HasForeignKey(x => x.ProjectId).OnDelete(DeleteBehavior.NoAction);
        e.HasOne(x => x.Owner).WithMany().HasForeignKey(x => x.OwnerId).OnDelete(DeleteBehavior.NoAction);
    }
}

public class ReleaseConfig : IEntityTypeConfiguration<Release>
{
    public void Configure(EntityTypeBuilder<Release> e)
    {
        e.HasIndex(x => x.Ref);
        e.HasIndex(x => new { x.Approval, x.Execution });
        e.HasIndex(x => x.RequestedAt);
        e.Property(x => x.Ref).HasMaxLength(20);
        e.Property(x => x.Environment).HasMaxLength(120);
        e.Property(x => x.Checklist).HasMaxLength(300);
        e.Property(x => x.BuildRef).HasMaxLength(400);
        e.Property(x => x.Notes).HasMaxLength(4000);
        e.Property(x => x.Reason).HasMaxLength(1000);
        e.Property(x => x.ApprovalComment).HasMaxLength(1000);
        e.Property(x => x.QualityNote).HasMaxLength(1000);
        e.Property(x => x.RequestType).HasConversion<string>().HasMaxLength(30);
        e.Property(x => x.AppType).HasConversion<string>().HasMaxLength(30);
        e.Property(x => x.Approval).HasConversion<string>().HasMaxLength(30);
        e.Property(x => x.Execution).HasConversion<string>().HasMaxLength(30);
        e.HasOne(x => x.Project).WithMany().HasForeignKey(x => x.ProjectId).OnDelete(DeleteBehavior.NoAction);
        e.HasOne(x => x.Version).WithMany().HasForeignKey(x => x.VersionId).OnDelete(DeleteBehavior.NoAction);
        e.HasOne(x => x.TestedBy).WithMany().HasForeignKey(x => x.TestedById).OnDelete(DeleteBehavior.NoAction);
        e.HasOne(x => x.CodeVerifiedBy).WithMany().HasForeignKey(x => x.CodeVerifiedById).OnDelete(DeleteBehavior.NoAction);
        e.HasOne(x => x.LeadVerifiedBy).WithMany().HasForeignKey(x => x.LeadVerifiedById).OnDelete(DeleteBehavior.NoAction);
        e.HasOne(x => x.RequestedBy).WithMany().HasForeignKey(x => x.RequestedById).OnDelete(DeleteBehavior.NoAction);
        e.HasOne(x => x.ApprovedBy).WithMany().HasForeignKey(x => x.ApprovedById).OnDelete(DeleteBehavior.NoAction);
        e.HasOne(x => x.ReleasedBy).WithMany().HasForeignKey(x => x.ReleasedById).OnDelete(DeleteBehavior.NoAction);
    }
}

public class ReleaseItemLinkConfig : IEntityTypeConfiguration<ReleaseItemLink>
{
    public void Configure(EntityTypeBuilder<ReleaseItemLink> e)
    {
        e.HasKey(x => new { x.ReleaseId, x.SupportItemId });
        e.HasIndex(x => x.SupportItemId);
        e.HasOne(x => x.Release).WithMany(r => r.Items).HasForeignKey(x => x.ReleaseId).OnDelete(DeleteBehavior.Cascade);
        e.HasOne(x => x.Item).WithMany().HasForeignKey(x => x.SupportItemId).OnDelete(DeleteBehavior.Cascade);
    }
}

public class ClientMeetingConfig : IEntityTypeConfiguration<ClientMeeting>
{
    public void Configure(EntityTypeBuilder<ClientMeeting> e)
    {
        e.HasIndex(x => new { x.Date, x.StartTime });
        e.Property(x => x.Topic).HasMaxLength(300);
        e.Property(x => x.ClientParticipants).HasMaxLength(1000);
        e.Property(x => x.SupplierParticipants).HasMaxLength(1000);
        e.Property(x => x.JoinLink).HasMaxLength(500);
        e.Property(x => x.Minutes).HasMaxLength(4000);
        e.Property(x => x.Status).HasConversion<string>().HasMaxLength(30);
        e.HasOne(x => x.Project).WithMany().HasForeignKey(x => x.ProjectId).OnDelete(DeleteBehavior.NoAction);
        e.HasOne(x => x.CreatedBy).WithMany().HasForeignKey(x => x.CreatedById).OnDelete(DeleteBehavior.NoAction);
    }
}

public class ClientMeetingAttendeeConfig : IEntityTypeConfiguration<ClientMeetingAttendee>
{
    public void Configure(EntityTypeBuilder<ClientMeetingAttendee> e)
    {
        e.HasKey(x => new { x.MeetingId, x.EmployeeId });
        e.HasIndex(x => x.EmployeeId);
        e.HasOne(x => x.Meeting).WithMany(m => m.Attendees).HasForeignKey(x => x.MeetingId).OnDelete(DeleteBehavior.Cascade);
        e.HasOne(x => x.Employee).WithMany().HasForeignKey(x => x.EmployeeId).OnDelete(DeleteBehavior.Cascade);
    }
}

public class ProductDemoConfig : IEntityTypeConfiguration<ProductDemo>
{
    public void Configure(EntityTypeBuilder<ProductDemo> e)
    {
        e.HasIndex(x => new { x.Stage, x.DemoDate });
        e.Property(x => x.Customer).HasMaxLength(200);
        e.Property(x => x.ContactPerson).HasMaxLength(150);
        e.Property(x => x.ContactPhone).HasMaxLength(30);
        e.Property(x => x.ContactEmail).HasMaxLength(200);
        e.Property(x => x.AttendedBy).HasMaxLength(500);
        e.Property(x => x.Requirements).HasMaxLength(4000);
        e.Property(x => x.ExpectedSegments).HasMaxLength(500);
        e.Property(x => x.Reference).HasMaxLength(200);
        e.Property(x => x.Notes).HasMaxLength(4000);
        e.Property(x => x.ExpectedRevenue).HasPrecision(12, 2);
        e.Property(x => x.Stage).HasConversion<string>().HasMaxLength(30);
        e.HasOne(x => x.Project).WithMany().HasForeignKey(x => x.ProjectId).OnDelete(DeleteBehavior.NoAction);
        e.HasOne(x => x.ConductedBy).WithMany().HasForeignKey(x => x.ConductedById).OnDelete(DeleteBehavior.NoAction);
        e.HasOne(x => x.CreatedBy).WithMany().HasForeignKey(x => x.CreatedById).OnDelete(DeleteBehavior.NoAction);
    }
}

public class HealthCheckItemConfig : IEntityTypeConfiguration<HealthCheckItem>
{
    public void Configure(EntityTypeBuilder<HealthCheckItem> e)
    {
        e.HasIndex(x => new { x.ProjectId, x.IsActive, x.SortOrder });
        e.Property(x => x.Feature).HasMaxLength(200);
        e.Property(x => x.Scenario).HasMaxLength(1000);
        e.Property(x => x.Category).HasConversion<string>().HasMaxLength(30);
        e.HasOne(x => x.Project).WithMany().HasForeignKey(x => x.ProjectId).OnDelete(DeleteBehavior.NoAction);
    }
}

public class HealthCheckRunConfig : IEntityTypeConfiguration<HealthCheckRun>
{
    public void Configure(EntityTypeBuilder<HealthCheckRun> e)
    {
        e.HasIndex(x => new { x.ItemId, x.Date }).IsUnique();
        e.HasIndex(x => x.Date);
        e.Property(x => x.Remarks).HasMaxLength(1000);
        e.Property(x => x.Status).HasConversion<string>().HasMaxLength(30);
        e.HasOne(x => x.Item).WithMany().HasForeignKey(x => x.ItemId).OnDelete(DeleteBehavior.Cascade);
        e.HasOne(x => x.CheckedBy).WithMany().HasForeignKey(x => x.CheckedById).OnDelete(DeleteBehavior.NoAction);
    }
}
