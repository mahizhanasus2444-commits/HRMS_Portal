using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace Hrms.Api.Data;

// =====================================================================================================
// "Work" module: internal helpdesk tickets, incident reports (RCA), tasks (TMS), meeting notes and
// weekly reviews. Entities are prefixed (Hd*, WorkTask*, Rca*) to stay clear of other modules' names.
// =====================================================================================================

// ---------------- Helpdesk ----------------
public enum HdTicketType { Issue, Request }
public enum HdTeam { Infra, Application, HR, Admin, Facilities }
public enum HdPriority { Low, Medium, High, Critical }
public enum HdStatus { Open, InProgress, OnHold, Fixed, Closed, Invalid }
public enum HdEventKind { Created, Comment, StatusChange, Assigned, Rated, PriorityChange }

public class HdTicket
{
    public int Id { get; set; }
    public required string RefNo { get; set; }
    public HdTicketType Type { get; set; }
    public HdTeam Team { get; set; }
    public required string Category { get; set; }
    public required string ProblemType { get; set; }
    public required string Title { get; set; }
    public required string Description { get; set; }
    public HdPriority Priority { get; set; }
    public DateOnly? IssueSince { get; set; }
    public int RaisedById { get; set; }
    public Employee? RaisedBy { get; set; }
    public int? AssignedToId { get; set; }
    public Employee? AssignedTo { get; set; }
    public HdStatus Status { get; set; }
    public DateTime SlaDueAt { get; set; }
    public DateTime? ResolvedAt { get; set; }
    public DateTime? ClosedAt { get; set; }
    public string? ResolutionNote { get; set; }
    public int? Rating { get; set; }
    public string? RatingComment { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    public DateTime UpdatedAt { get; set; } = DateTime.UtcNow;
    public List<HdTicketEvent> Events { get; set; } = [];

    public static int SlaHours(HdPriority p) => p switch { HdPriority.Critical => 4, HdPriority.High => 8, HdPriority.Medium => 24, _ => 72 };
}

public class HdTicketEvent
{
    public long Id { get; set; }
    public int TicketId { get; set; }
    public HdTicket? Ticket { get; set; }
    public int? ActorId { get; set; }
    public Employee? Actor { get; set; }
    public HdEventKind Kind { get; set; }
    public HdStatus? FromStatus { get; set; }
    public HdStatus? ToStatus { get; set; }
    public string? Text { get; set; }
    public DateTime At { get; set; } = DateTime.UtcNow;
}

public class HdTicketConfig : IEntityTypeConfiguration<HdTicket>
{
    public void Configure(EntityTypeBuilder<HdTicket> e)
    {
        e.HasIndex(x => x.RefNo).IsUnique();
        e.HasIndex(x => new { x.RaisedById, x.CreatedAt });
        e.HasIndex(x => new { x.AssignedToId, x.Status });
        e.HasIndex(x => new { x.Status, x.Team });
        e.HasIndex(x => x.CreatedAt);
        e.Property(x => x.RefNo).HasMaxLength(20);
        e.Property(x => x.Category).HasMaxLength(60);
        e.Property(x => x.ProblemType).HasMaxLength(80);
        e.Property(x => x.Title).HasMaxLength(200);
        e.Property(x => x.Description).HasMaxLength(4000);
        e.Property(x => x.ResolutionNote).HasMaxLength(2000);
        e.Property(x => x.RatingComment).HasMaxLength(1000);
        e.Property(x => x.Type).HasConversion<string>().HasMaxLength(30);
        e.Property(x => x.Team).HasConversion<string>().HasMaxLength(30);
        e.Property(x => x.Priority).HasConversion<string>().HasMaxLength(30);
        e.Property(x => x.Status).HasConversion<string>().HasMaxLength(30);
        e.HasOne(x => x.RaisedBy).WithMany().HasForeignKey(x => x.RaisedById).OnDelete(DeleteBehavior.Cascade);
        e.HasOne(x => x.AssignedTo).WithMany().HasForeignKey(x => x.AssignedToId).OnDelete(DeleteBehavior.NoAction);
    }
}

public class HdTicketEventConfig : IEntityTypeConfiguration<HdTicketEvent>
{
    public void Configure(EntityTypeBuilder<HdTicketEvent> e)
    {
        e.HasIndex(x => new { x.TicketId, x.At });
        e.Property(x => x.Text).HasMaxLength(4000);
        e.Property(x => x.Kind).HasConversion<string>().HasMaxLength(30);
        e.Property(x => x.FromStatus).HasConversion<string>().HasMaxLength(30);
        e.Property(x => x.ToStatus).HasConversion<string>().HasMaxLength(30);
        e.HasOne(x => x.Ticket).WithMany(t => t.Events).HasForeignKey(x => x.TicketId).OnDelete(DeleteBehavior.Cascade);
        e.HasOne(x => x.Actor).WithMany().HasForeignKey(x => x.ActorId).OnDelete(DeleteBehavior.NoAction);
    }
}

// ---------------- Incident reports (RCA) ----------------
public enum RcaSeverity { High, Medium, Low }
public enum RcaStatus { YetToConclude, Resolved, Closed }

public class IncidentReport
{
    public int Id { get; set; }
    public required string RefNo { get; set; }
    public int ProjectId { get; set; }
    public Project? Project { get; set; }
    public DateTime? IssueFrom { get; set; }
    public DateTime? ImpactFrom { get; set; }
    public DateTime? ImpactTo { get; set; }
    public string? ReportedBy { get; set; }
    public DateTime? ReportedAt { get; set; }
    public required string Title { get; set; }
    public string? Details { get; set; }
    public string? ImpactBrief { get; set; }
    public RcaSeverity Severity { get; set; }
    public string? CommercialImpact { get; set; }
    public string? Analysis { get; set; }
    public string? RootCause { get; set; }
    public string? Solution { get; set; }
    public string? CorrectiveAction { get; set; }
    public string? Observation { get; set; }
    public string? Learnings { get; set; }
    public string? Conclusion { get; set; }
    public int? PreparedById { get; set; }
    public Employee? PreparedBy { get; set; }
    public RcaStatus Status { get; set; }
    public int CreatedById { get; set; }
    public Employee? CreatedBy { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    public DateTime UpdatedAt { get; set; } = DateTime.UtcNow;
}

public class IncidentReportConfig : IEntityTypeConfiguration<IncidentReport>
{
    public void Configure(EntityTypeBuilder<IncidentReport> e)
    {
        e.HasIndex(x => x.RefNo).IsUnique();
        e.HasIndex(x => new { x.ProjectId, x.ImpactFrom });
        e.HasIndex(x => x.CreatedAt);
        e.Property(x => x.RefNo).HasMaxLength(20);
        e.Property(x => x.Title).HasMaxLength(300);
        e.Property(x => x.ReportedBy).HasMaxLength(200);
        foreach (var p in new[] { nameof(IncidentReport.Details), nameof(IncidentReport.ImpactBrief), nameof(IncidentReport.CommercialImpact),
                     nameof(IncidentReport.Analysis), nameof(IncidentReport.RootCause), nameof(IncidentReport.Solution), nameof(IncidentReport.CorrectiveAction),
                     nameof(IncidentReport.Observation), nameof(IncidentReport.Learnings), nameof(IncidentReport.Conclusion) })
            e.Property(p).HasMaxLength(4000);
        e.Property(x => x.Severity).HasConversion<string>().HasMaxLength(30);
        e.Property(x => x.Status).HasConversion<string>().HasMaxLength(30);
        e.HasOne(x => x.Project).WithMany().HasForeignKey(x => x.ProjectId).OnDelete(DeleteBehavior.Restrict);
        e.HasOne(x => x.PreparedBy).WithMany().HasForeignKey(x => x.PreparedById).OnDelete(DeleteBehavior.NoAction);
        e.HasOne(x => x.CreatedBy).WithMany().HasForeignKey(x => x.CreatedById).OnDelete(DeleteBehavior.NoAction);
    }
}

// ---------------- Tasks (TMS) ----------------
public enum WorkTaskCategory
{
    Beta, BugFixing, ChangeRequirement, DailyJob, Demo, Design, FutureRequirement, Incident, Maintenance, Planning, Release, Support, Tuning, UrgentRequirement
}
public enum WorkTaskPriority { General, Important, Critical }
public enum WorkTaskStatus { YetToStart, InProgress, HoldByClient, HoldInternal, Completed, Closed }
public enum WorkActivityKind { Comment, Change }

public class WorkTask
{
    public int Id { get; set; }
    public required string RefNo { get; set; }
    public int ProjectId { get; set; }
    public Project? Project { get; set; }
    public WorkTaskCategory Category { get; set; }
    public required string Title { get; set; }
    public string? Details { get; set; }
    public int? AssigneeId { get; set; }
    public Employee? Assignee { get; set; }
    public int AssignedById { get; set; }
    public Employee? AssignedBy { get; set; }
    public DateOnly? StartDate { get; set; }
    public DateOnly? TargetDate { get; set; }
    public decimal EstimatedHours { get; set; }
    /// <summary>Denormalised sum of <see cref="WorkTaskLog.Hours"/>; kept in step whenever a log is added or removed.</summary>
    public decimal ActualHours { get; set; }
    public WorkTaskPriority Priority { get; set; }
    public WorkTaskStatus Status { get; set; }
    public DateTime? CompletedAt { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    public DateTime UpdatedAt { get; set; } = DateTime.UtcNow;
    public List<WorkTaskChecklistItem> Checklist { get; set; } = [];
    public List<WorkTaskLog> Logs { get; set; } = [];
    public List<WorkTaskActivity> Activity { get; set; } = [];

    public static bool IsDone(WorkTaskStatus s) => s is WorkTaskStatus.Completed or WorkTaskStatus.Closed;
}

public class WorkTaskChecklistItem
{
    public int Id { get; set; }
    public int TaskId { get; set; }
    public WorkTask? Task { get; set; }
    public required string Text { get; set; }
    public bool Done { get; set; }
    public int Order { get; set; }
}

public class WorkTaskLog
{
    public long Id { get; set; }
    public int TaskId { get; set; }
    public WorkTask? Task { get; set; }
    public int EmployeeId { get; set; }
    public Employee? Employee { get; set; }
    public DateOnly Date { get; set; }
    public decimal Hours { get; set; }
    public string? Note { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}

public class WorkTaskActivity
{
    public long Id { get; set; }
    public int TaskId { get; set; }
    public WorkTask? Task { get; set; }
    public int? ActorId { get; set; }
    public Employee? Actor { get; set; }
    public WorkActivityKind Kind { get; set; }
    public required string Text { get; set; }
    public DateTime At { get; set; } = DateTime.UtcNow;
}

public class WorkTaskConfig : IEntityTypeConfiguration<WorkTask>
{
    public void Configure(EntityTypeBuilder<WorkTask> e)
    {
        e.HasIndex(x => x.RefNo).IsUnique();
        e.HasIndex(x => new { x.AssigneeId, x.Status });
        e.HasIndex(x => new { x.AssignedById, x.Status });
        e.HasIndex(x => new { x.ProjectId, x.Status });
        e.HasIndex(x => x.TargetDate);
        e.Property(x => x.RefNo).HasMaxLength(20);
        e.Property(x => x.Title).HasMaxLength(300);
        e.Property(x => x.Details).HasMaxLength(4000);
        e.Property(x => x.EstimatedHours).HasPrecision(7, 2);
        e.Property(x => x.ActualHours).HasPrecision(7, 2);
        e.Property(x => x.Category).HasConversion<string>().HasMaxLength(30);
        e.Property(x => x.Priority).HasConversion<string>().HasMaxLength(30);
        e.Property(x => x.Status).HasConversion<string>().HasMaxLength(30);
        e.HasOne(x => x.Project).WithMany().HasForeignKey(x => x.ProjectId).OnDelete(DeleteBehavior.Restrict);
        e.HasOne(x => x.AssignedBy).WithMany().HasForeignKey(x => x.AssignedById).OnDelete(DeleteBehavior.Cascade);
        e.HasOne(x => x.Assignee).WithMany().HasForeignKey(x => x.AssigneeId).OnDelete(DeleteBehavior.NoAction);
    }
}

public class WorkTaskChecklistItemConfig : IEntityTypeConfiguration<WorkTaskChecklistItem>
{
    public void Configure(EntityTypeBuilder<WorkTaskChecklistItem> e)
    {
        e.HasIndex(x => new { x.TaskId, x.Order });
        e.Property(x => x.Text).HasMaxLength(400);
        e.HasOne(x => x.Task).WithMany(t => t.Checklist).HasForeignKey(x => x.TaskId).OnDelete(DeleteBehavior.Cascade);
    }
}

public class WorkTaskLogConfig : IEntityTypeConfiguration<WorkTaskLog>
{
    public void Configure(EntityTypeBuilder<WorkTaskLog> e)
    {
        e.HasIndex(x => new { x.TaskId, x.Date });
        e.HasIndex(x => new { x.EmployeeId, x.Date });
        e.Property(x => x.Hours).HasPrecision(5, 2);
        e.Property(x => x.Note).HasMaxLength(1000);
        e.HasOne(x => x.Task).WithMany(t => t.Logs).HasForeignKey(x => x.TaskId).OnDelete(DeleteBehavior.Cascade);
        e.HasOne(x => x.Employee).WithMany().HasForeignKey(x => x.EmployeeId).OnDelete(DeleteBehavior.NoAction);
    }
}

public class WorkTaskActivityConfig : IEntityTypeConfiguration<WorkTaskActivity>
{
    public void Configure(EntityTypeBuilder<WorkTaskActivity> e)
    {
        e.HasIndex(x => new { x.TaskId, x.At });
        e.Property(x => x.Text).HasMaxLength(4000);
        e.Property(x => x.Kind).HasConversion<string>().HasMaxLength(30);
        e.HasOne(x => x.Task).WithMany(t => t.Activity).HasForeignKey(x => x.TaskId).OnDelete(DeleteBehavior.Cascade);
        e.HasOne(x => x.Actor).WithMany().HasForeignKey(x => x.ActorId).OnDelete(DeleteBehavior.NoAction);
    }
}

// ---------------- Meeting notes ----------------
public enum MeetingPointStatus { Open, Done }

public class MeetingNote
{
    public int Id { get; set; }
    public required string Title { get; set; }
    public DateOnly Date { get; set; }
    public int? ProjectId { get; set; }
    public Project? Project { get; set; }
    public string? Summary { get; set; }
    public int CreatedById { get; set; }
    public Employee? CreatedBy { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    public List<MeetingAttendee> Attendees { get; set; } = [];
    public List<MeetingPoint> Points { get; set; } = [];
}

public class MeetingAttendee
{
    public int MeetingNoteId { get; set; }
    public MeetingNote? MeetingNote { get; set; }
    public int EmployeeId { get; set; }
    public Employee? Employee { get; set; }
}

public class MeetingPoint
{
    public int Id { get; set; }
    public int MeetingNoteId { get; set; }
    public MeetingNote? MeetingNote { get; set; }
    public required string Point { get; set; }
    public int? ResponsibleId { get; set; }
    public Employee? Responsible { get; set; }
    public DateOnly? TargetDate { get; set; }
    public MeetingPointStatus Status { get; set; }
    public int? TaskId { get; set; }
    public WorkTask? Task { get; set; }
    public int Order { get; set; }
}

public class MeetingNoteConfig : IEntityTypeConfiguration<MeetingNote>
{
    public void Configure(EntityTypeBuilder<MeetingNote> e)
    {
        e.HasIndex(x => x.Date);
        e.HasIndex(x => x.CreatedById);
        e.Property(x => x.Title).HasMaxLength(200);
        e.Property(x => x.Summary).HasMaxLength(4000);
        e.HasOne(x => x.Project).WithMany().HasForeignKey(x => x.ProjectId).OnDelete(DeleteBehavior.Restrict);
        e.HasOne(x => x.CreatedBy).WithMany().HasForeignKey(x => x.CreatedById).OnDelete(DeleteBehavior.Cascade);
    }
}

public class MeetingAttendeeConfig : IEntityTypeConfiguration<MeetingAttendee>
{
    public void Configure(EntityTypeBuilder<MeetingAttendee> e)
    {
        e.HasKey(x => new { x.MeetingNoteId, x.EmployeeId });
        e.HasIndex(x => x.EmployeeId);
        e.HasOne(x => x.MeetingNote).WithMany(m => m.Attendees).HasForeignKey(x => x.MeetingNoteId).OnDelete(DeleteBehavior.Cascade);
        e.HasOne(x => x.Employee).WithMany().HasForeignKey(x => x.EmployeeId).OnDelete(DeleteBehavior.NoAction);
    }
}

public class MeetingPointConfig : IEntityTypeConfiguration<MeetingPoint>
{
    public void Configure(EntityTypeBuilder<MeetingPoint> e)
    {
        e.HasIndex(x => new { x.MeetingNoteId, x.Order });
        e.HasIndex(x => x.ResponsibleId);
        e.HasIndex(x => x.TaskId);
        e.Property(x => x.Point).HasMaxLength(2000);
        e.Property(x => x.Status).HasConversion<string>().HasMaxLength(30);
        e.HasOne(x => x.MeetingNote).WithMany(m => m.Points).HasForeignKey(x => x.MeetingNoteId).OnDelete(DeleteBehavior.Cascade);
        e.HasOne(x => x.Responsible).WithMany().HasForeignKey(x => x.ResponsibleId).OnDelete(DeleteBehavior.NoAction);
        e.HasOne(x => x.Task).WithMany().HasForeignKey(x => x.TaskId).OnDelete(DeleteBehavior.NoAction);
    }
}

// ---------------- Weekly reviews ----------------
public enum WeeklyReviewStatus { Pending, Completed }

public class WeeklyReview
{
    public int Id { get; set; }
    public int EmployeeId { get; set; }
    public Employee? Employee { get; set; }
    public int ReviewerId { get; set; }
    public Employee? Reviewer { get; set; }
    public DateOnly WeekStart { get; set; }
    public DateOnly ScheduledDate { get; set; }
    public string? Points { get; set; }
    public string? Remarks { get; set; }
    public WeeklyReviewStatus Status { get; set; }
    public int? Rating { get; set; }
    public DateTime? CompletedAt { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}

public class WeeklyReviewConfig : IEntityTypeConfiguration<WeeklyReview>
{
    public void Configure(EntityTypeBuilder<WeeklyReview> e)
    {
        e.HasIndex(x => new { x.EmployeeId, x.WeekStart }).IsUnique();
        e.HasIndex(x => new { x.ReviewerId, x.WeekStart });
        e.HasIndex(x => x.WeekStart);
        e.Property(x => x.Points).HasMaxLength(4000);
        e.Property(x => x.Remarks).HasMaxLength(4000);
        e.Property(x => x.Status).HasConversion<string>().HasMaxLength(30);
        e.HasOne(x => x.Employee).WithMany().HasForeignKey(x => x.EmployeeId).OnDelete(DeleteBehavior.Cascade);
        e.HasOne(x => x.Reviewer).WithMany().HasForeignKey(x => x.ReviewerId).OnDelete(DeleteBehavior.NoAction);
    }
}
