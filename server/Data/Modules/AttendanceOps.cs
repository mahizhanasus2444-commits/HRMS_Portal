using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace Hrms.Api.Data;

// ============================================================================================
// AttendanceOps module: shifts & roster, week-off overrides, attendance requests
// (on duty / late coming / late sitting / missed punch) and late waivers.
// ============================================================================================

public enum AttendanceRequestType { OnDuty, LateComing, LateSitting, MissedPunch }
public enum PunchKind { In, Out }
public enum WeekOffMode { WeekOff, Working }

/// <summary>A work shift. Shifts whose end is on or before the start cross midnight (e.g. 21:00 → 06:00).</summary>
public class Shift
{
    public int Id { get; set; }
    public required string Name { get; set; }
    public required string Code { get; set; }
    public TimeOnly StartTime { get; set; }
    public TimeOnly EndTime { get; set; }
    public int GraceMinutes { get; set; } = 15;
    public int BreakMinutes { get; set; } = 60;
    public string Color { get; set; } = "#6366f1";
    public bool IsDefault { get; set; }
    public bool IsActive { get; set; } = true;
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;

    public bool CrossesMidnight => EndTime <= StartTime;
    /// <summary>Scheduled length in minutes (including break).</summary>
    public int SpanMinutes => CrossesMidnight ? (int)(TimeSpan.FromHours(24) - (StartTime - EndTime)).TotalMinutes : (int)(EndTime - StartTime).TotalMinutes;
}

/// <summary>Assigns a shift to an employee for a date range. When ranges overlap the latest assignment (highest Id) wins.</summary>
public class ShiftAssignment
{
    public int Id { get; set; }
    public int EmployeeId { get; set; }
    public Employee? Employee { get; set; }
    public int ShiftId { get; set; }
    public Shift? Shift { get; set; }
    public DateOnly FromDate { get; set; }
    public DateOnly ToDate { get; set; }
    public int? CreatedById { get; set; }
    public Employee? CreatedBy { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}

/// <summary>Per-employee per-date override of the weekly-off pattern (e.g. rotating Saturday off / working).</summary>
public class WeekOffOverride
{
    public int Id { get; set; }
    public int EmployeeId { get; set; }
    public Employee? Employee { get; set; }
    public DateOnly Date { get; set; }
    public WeekOffMode Mode { get; set; }
    public string? Reason { get; set; }
    public int? CreatedById { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}

public class AttendanceRequest
{
    public int Id { get; set; }
    public int EmployeeId { get; set; }
    public Employee? Employee { get; set; }
    public AttendanceRequestType Type { get; set; }
    public DateOnly Date { get; set; }

    // On duty
    public TimeOnly? FromTime { get; set; }
    public TimeOnly? ToTime { get; set; }
    public string? Place { get; set; }
    public string? Purpose { get; set; }

    // Late coming
    public TimeOnly? ExpectedArrival { get; set; }
    public TimeOnly? InformedAt { get; set; }

    // Late sitting
    public TimeOnly? WorkedTill { get; set; }
    public TimeOnly? NextDayReporting { get; set; }
    public string? Task { get; set; }
    public string? ReasonCategory { get; set; }

    // Missed punch
    public PunchKind? MissingPunch { get; set; }
    public TimeOnly? ActualTime { get; set; }

    public required string Reason { get; set; }
    public RequestStatus Status { get; set; }
    public int? ApproverId { get; set; }
    public Employee? Approver { get; set; }
    public string? ApproverComment { get; set; }
    public DateTime? ActionedAt { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}

/// <summary>A late arrival that is excused (not counted toward the 3-lates = half-day rule).</summary>
public class LateWaiver
{
    public int Id { get; set; }
    public int EmployeeId { get; set; }
    public Employee? Employee { get; set; }
    public DateOnly Date { get; set; }
    public required string Reason { get; set; }
    public string Source { get; set; } = "Manual";
    public int? AttendanceRequestId { get; set; }
    public int? CreatedById { get; set; }
    public Employee? CreatedBy { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}

// ------------------------------ EF configuration ------------------------------

public class ShiftConfig : IEntityTypeConfiguration<Shift>
{
    public void Configure(EntityTypeBuilder<Shift> e)
    {
        e.ToTable("Shifts");
        e.HasIndex(x => x.Code).IsUnique();
        e.Property(x => x.Name).HasMaxLength(100);
        e.Property(x => x.Code).HasMaxLength(20);
        e.Property(x => x.Color).HasMaxLength(20);
        e.Ignore(x => x.CrossesMidnight);
        e.Ignore(x => x.SpanMinutes);
    }
}

public class ShiftAssignmentConfig : IEntityTypeConfiguration<ShiftAssignment>
{
    public void Configure(EntityTypeBuilder<ShiftAssignment> e)
    {
        e.ToTable("ShiftAssignments");
        e.HasIndex(x => new { x.EmployeeId, x.FromDate, x.ToDate });
        e.HasIndex(x => new { x.FromDate, x.ToDate });
        e.HasOne(x => x.Employee).WithMany().HasForeignKey(x => x.EmployeeId).OnDelete(DeleteBehavior.Cascade);
        e.HasOne(x => x.Shift).WithMany().HasForeignKey(x => x.ShiftId).OnDelete(DeleteBehavior.Restrict);
        e.HasOne(x => x.CreatedBy).WithMany().HasForeignKey(x => x.CreatedById).OnDelete(DeleteBehavior.NoAction);
    }
}

public class WeekOffOverrideConfig : IEntityTypeConfiguration<WeekOffOverride>
{
    public void Configure(EntityTypeBuilder<WeekOffOverride> e)
    {
        e.ToTable("WeekOffOverrides");
        e.HasIndex(x => new { x.EmployeeId, x.Date }).IsUnique();
        e.HasIndex(x => x.Date);
        e.Property(x => x.Mode).HasConversion<string>().HasMaxLength(30);
        e.HasOne(x => x.Employee).WithMany().HasForeignKey(x => x.EmployeeId).OnDelete(DeleteBehavior.Cascade);
    }
}

public class AttendanceRequestConfig : IEntityTypeConfiguration<AttendanceRequest>
{
    public void Configure(EntityTypeBuilder<AttendanceRequest> e)
    {
        e.ToTable("AttendanceRequests");
        e.HasIndex(x => new { x.EmployeeId, x.Date });
        e.HasIndex(x => new { x.Status, x.Type });
        e.Property(x => x.Type).HasConversion<string>().HasMaxLength(30);
        e.Property(x => x.Status).HasConversion<string>().HasMaxLength(30);
        e.Property(x => x.MissingPunch).HasConversion<string>().HasMaxLength(30);
        e.Property(x => x.Place).HasMaxLength(200);
        e.Property(x => x.Purpose).HasMaxLength(1000);
        e.Property(x => x.Task).HasMaxLength(1000);
        e.Property(x => x.ReasonCategory).HasMaxLength(100);
        e.Property(x => x.Reason).HasMaxLength(1000);
        e.Property(x => x.ApproverComment).HasMaxLength(1000);
        e.HasOne(x => x.Employee).WithMany().HasForeignKey(x => x.EmployeeId).OnDelete(DeleteBehavior.Cascade);
        e.HasOne(x => x.Approver).WithMany().HasForeignKey(x => x.ApproverId).OnDelete(DeleteBehavior.NoAction);
    }
}

public class LateWaiverConfig : IEntityTypeConfiguration<LateWaiver>
{
    public void Configure(EntityTypeBuilder<LateWaiver> e)
    {
        e.ToTable("LateWaivers");
        e.HasIndex(x => new { x.EmployeeId, x.Date }).IsUnique();
        e.Property(x => x.Reason).HasMaxLength(1000);
        e.Property(x => x.Source).HasMaxLength(60);
        e.HasOne(x => x.Employee).WithMany().HasForeignKey(x => x.EmployeeId).OnDelete(DeleteBehavior.Cascade);
        e.HasOne(x => x.CreatedBy).WithMany().HasForeignKey(x => x.CreatedById).OnDelete(DeleteBehavior.NoAction);
    }
}
