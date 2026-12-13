using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace Hrms.Api.Data;

public enum PayrollRunStatus { Draft, AttendanceVerified, VariablesVerified, Reviewed, Published }
public enum PayVerifyStatus { Pending, TlVerified, HrVerified }
public enum SalaryRevisionType { Joining, Confirmation, Increment }

/// <summary>Salary template ("grade"). All amounts are monthly.</summary>
public class SalaryGrade
{
    public int Id { get; set; }
    public required string Name { get; set; }
    public decimal Basic { get; set; }
    public decimal Hra { get; set; }
    public decimal Conveyance { get; set; }
    public decimal OtherAllowance { get; set; }
    public decimal EmployeePf { get; set; }
    public decimal EmployeeEsi { get; set; }
    public decimal EmployerPf { get; set; }
    public decimal EmployerEsi { get; set; }
    public DateOnly EffectiveFrom { get; set; }
    public DateOnly? EffectiveTo { get; set; }
    public bool IsActive { get; set; } = true;
    public string? Notes { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}

/// <summary>Salary letter / revision for an employee. The latest effective one is the current salary. Monthly heads unless prefixed Annual.</summary>
public class SalaryRevision
{
    public int Id { get; set; }
    public int EmployeeId { get; set; }
    public Employee? Employee { get; set; }
    public int? GradeId { get; set; }
    public SalaryGrade? Grade { get; set; }
    public SalaryRevisionType Type { get; set; }
    public required string LetterNumber { get; set; }
    public DateOnly GivenDate { get; set; }
    /// <summary>First day of the effective month.</summary>
    public DateOnly EffectiveFrom { get; set; }
    public string? Designation { get; set; }
    public decimal AnnualFixed { get; set; }
    public decimal AnnualPi { get; set; }
    public decimal AnnualCtc { get; set; }
    public decimal Basic { get; set; }
    public decimal Hra { get; set; }
    public decimal Conveyance { get; set; }
    public decimal OtherAllowance { get; set; }
    /// <summary>Monthly performance incentive at 100% variable score.</summary>
    public decimal Pi { get; set; }
    public decimal Pf { get; set; }
    public decimal Esi { get; set; }
    public decimal EmployerPf { get; set; }
    public decimal EmployerEsi { get; set; }
    public bool Accepted { get; set; } = true;
    public string? Remarks { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}

public class PayProfile
{
    public int Id { get; set; }
    public int EmployeeId { get; set; }
    public Employee? Employee { get; set; }
    public string? BankName { get; set; }
    public string? AccountNumber { get; set; }
    public string? Ifsc { get; set; }
    public string? Pan { get; set; }
    public string? Uan { get; set; }
    public string? PfNumber { get; set; }
    public string? EsiNumber { get; set; }
    public DateTime UpdatedAt { get; set; } = DateTime.UtcNow;
}

/// <summary>Monthly variable-pay scorecard. Caps: attendance 20, performance 40, technical 30, discipline 10; final capped at 120.</summary>
public class VariableScorecard
{
    public int Id { get; set; }
    public int EmployeeId { get; set; }
    public Employee? Employee { get; set; }
    public int Year { get; set; }
    public int Month { get; set; }
    public decimal Attendance { get; set; }
    public decimal Performance { get; set; }
    public decimal Technical { get; set; }
    public decimal Discipline { get; set; }
    public decimal AddAttendance { get; set; }
    public decimal AddPerformance { get; set; }
    public decimal AddTechnical { get; set; }
    public string? Remarks { get; set; }
    public PayVerifyStatus Status { get; set; }
    public int? ScoredById { get; set; }
    public Employee? ScoredBy { get; set; }
    public int? TlVerifiedById { get; set; }
    public Employee? TlVerifiedBy { get; set; }
    public DateTime? TlVerifiedAt { get; set; }
    public int? HrVerifiedById { get; set; }
    public Employee? HrVerifiedBy { get; set; }
    public DateTime? HrVerifiedAt { get; set; }
    public DateTime UpdatedAt { get; set; } = DateTime.UtcNow;

    public decimal Total => Attendance + Performance + Technical + Discipline;
    public decimal Final => Math.Min(120, Total + AddAttendance + AddPerformance + AddTechnical);
}

public class PayrollRun
{
    public int Id { get; set; }
    public int Year { get; set; }
    public int Month { get; set; }
    public PayrollRunStatus Status { get; set; }
    public decimal WorkingDays { get; set; }
    public string? Notes { get; set; }
    public int? CreatedById { get; set; }
    public Employee? CreatedBy { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    public DateTime? PublishedAt { get; set; }
    public List<PayrollAttendance> Attendance { get; set; } = [];
    public List<Payslip> Payslips { get; set; } = [];
}

/// <summary>Step 1 of a run: attendance / loss-of-pay verification per employee.</summary>
public class PayrollAttendance
{
    public int Id { get; set; }
    public int RunId { get; set; }
    public PayrollRun? Run { get; set; }
    public int EmployeeId { get; set; }
    public Employee? Employee { get; set; }
    public decimal WorkingDays { get; set; }
    public decimal PresentDays { get; set; }
    public decimal PaidLeaveDays { get; set; }
    public decimal AbsentDays { get; set; }
    public decimal LopLeaveDays { get; set; }
    public decimal NotJoinedDays { get; set; }
    public decimal ComputedLop { get; set; }
    public decimal FinalLop { get; set; }
    public string? Remarks { get; set; }
    public PayVerifyStatus Status { get; set; }
    public int? TlVerifiedById { get; set; }
    public DateTime? TlVerifiedAt { get; set; }
    public int? HrVerifiedById { get; set; }
    public DateTime? HrVerifiedAt { get; set; }
}

/// <summary>Step 3 of a run: the payslip. Earnings are stored at the monthly rate; LOP is a separate deduction line.</summary>
public class Payslip
{
    public int Id { get; set; }
    public int RunId { get; set; }
    public PayrollRun? Run { get; set; }
    public int EmployeeId { get; set; }
    public Employee? Employee { get; set; }
    public int? RevisionId { get; set; }
    public string? Designation { get; set; }
    public string? Department { get; set; }
    public decimal WorkingDays { get; set; }
    public decimal LopDays { get; set; }
    public decimal Basic { get; set; }
    public decimal Hra { get; set; }
    public decimal Conveyance { get; set; }
    public decimal OtherAllowance { get; set; }
    public decimal PiMonthly { get; set; }
    /// <summary>Final variable score (percent); null when the employee has no variable pay.</summary>
    public decimal? VariablePercent { get; set; }
    public decimal PiEarned { get; set; }
    public decimal Gross { get; set; }
    public decimal EarnedGross { get; set; }
    public decimal LopAmount { get; set; }
    public decimal Pf { get; set; }
    public decimal Esi { get; set; }
    public decimal Pt { get; set; }
    public decimal Lwf { get; set; }
    public decimal Tds { get; set; }
    public decimal Loan { get; set; }
    public decimal TotalDeductions { get; set; }
    public decimal RoundOff { get; set; }
    public decimal Net { get; set; }
    public decimal EmployerPf { get; set; }
    public decimal EmployerEsi { get; set; }
    public decimal EmployerCost { get; set; }
    public string? Remarks { get; set; }
    public bool Verified { get; set; }
    public int? VerifiedById { get; set; }
    public DateTime? VerifiedAt { get; set; }
    public DateTime UpdatedAt { get; set; } = DateTime.UtcNow;
}

// ---------------------------------------------------------------- EF configuration

public class SalaryGradeConfig : IEntityTypeConfiguration<SalaryGrade>
{
    public void Configure(EntityTypeBuilder<SalaryGrade> e)
    {
        e.HasIndex(x => x.Name).IsUnique();
        foreach (var p in new[] { nameof(SalaryGrade.Basic), nameof(SalaryGrade.Hra), nameof(SalaryGrade.Conveyance), nameof(SalaryGrade.OtherAllowance),
                     nameof(SalaryGrade.EmployeePf), nameof(SalaryGrade.EmployeeEsi), nameof(SalaryGrade.EmployerPf), nameof(SalaryGrade.EmployerEsi) })
            e.Property<decimal>(p).HasPrecision(12, 2);
        e.Property(x => x.Notes).HasMaxLength(1000);
    }
}

public class SalaryRevisionConfig : IEntityTypeConfiguration<SalaryRevision>
{
    public void Configure(EntityTypeBuilder<SalaryRevision> e)
    {
        e.Property(x => x.Type).HasConversion<string>().HasMaxLength(30);
        e.HasIndex(x => new { x.EmployeeId, x.EffectiveFrom });
        e.HasOne(x => x.Employee).WithMany().HasForeignKey(x => x.EmployeeId).OnDelete(DeleteBehavior.Cascade);
        e.HasOne(x => x.Grade).WithMany().HasForeignKey(x => x.GradeId).OnDelete(DeleteBehavior.SetNull);
        foreach (var p in new[] { nameof(SalaryRevision.AnnualFixed), nameof(SalaryRevision.AnnualPi), nameof(SalaryRevision.AnnualCtc),
                     nameof(SalaryRevision.Basic), nameof(SalaryRevision.Hra), nameof(SalaryRevision.Conveyance), nameof(SalaryRevision.OtherAllowance),
                     nameof(SalaryRevision.Pi), nameof(SalaryRevision.Pf), nameof(SalaryRevision.Esi), nameof(SalaryRevision.EmployerPf), nameof(SalaryRevision.EmployerEsi) })
            e.Property<decimal>(p).HasPrecision(12, 2);
        e.Property(x => x.LetterNumber).HasMaxLength(60);
        e.Property(x => x.Remarks).HasMaxLength(1000);
    }
}

public class PayProfileConfig : IEntityTypeConfiguration<PayProfile>
{
    public void Configure(EntityTypeBuilder<PayProfile> e)
    {
        e.HasIndex(x => x.EmployeeId).IsUnique();
        e.HasOne(x => x.Employee).WithMany().HasForeignKey(x => x.EmployeeId).OnDelete(DeleteBehavior.Cascade);
        e.Property(x => x.BankName).HasMaxLength(120);
        e.Property(x => x.AccountNumber).HasMaxLength(40);
        e.Property(x => x.Ifsc).HasMaxLength(20);
        e.Property(x => x.Pan).HasMaxLength(20);
        e.Property(x => x.Uan).HasMaxLength(20);
        e.Property(x => x.PfNumber).HasMaxLength(40);
        e.Property(x => x.EsiNumber).HasMaxLength(40);
    }
}

public class VariableScorecardConfig : IEntityTypeConfiguration<VariableScorecard>
{
    public void Configure(EntityTypeBuilder<VariableScorecard> e)
    {
        e.Property(x => x.Status).HasConversion<string>().HasMaxLength(30);
        e.HasIndex(x => new { x.EmployeeId, x.Year, x.Month }).IsUnique();
        e.HasIndex(x => new { x.Year, x.Month, x.Status });
        e.HasOne(x => x.Employee).WithMany().HasForeignKey(x => x.EmployeeId).OnDelete(DeleteBehavior.Cascade);
        e.HasOne(x => x.ScoredBy).WithMany().HasForeignKey(x => x.ScoredById).OnDelete(DeleteBehavior.NoAction);
        e.HasOne(x => x.TlVerifiedBy).WithMany().HasForeignKey(x => x.TlVerifiedById).OnDelete(DeleteBehavior.NoAction);
        e.HasOne(x => x.HrVerifiedBy).WithMany().HasForeignKey(x => x.HrVerifiedById).OnDelete(DeleteBehavior.NoAction);
        e.Property(x => x.Remarks).HasMaxLength(1000);
        e.Ignore(x => x.Total);
        e.Ignore(x => x.Final);
    }
}

public class PayrollRunConfig : IEntityTypeConfiguration<PayrollRun>
{
    public void Configure(EntityTypeBuilder<PayrollRun> e)
    {
        e.Property(x => x.Status).HasConversion<string>().HasMaxLength(30);
        e.HasIndex(x => new { x.Year, x.Month }).IsUnique();
        e.HasOne(x => x.CreatedBy).WithMany().HasForeignKey(x => x.CreatedById).OnDelete(DeleteBehavior.NoAction);
        e.Property(x => x.Notes).HasMaxLength(1000);
    }
}

public class PayrollAttendanceConfig : IEntityTypeConfiguration<PayrollAttendance>
{
    public void Configure(EntityTypeBuilder<PayrollAttendance> e)
    {
        e.Property(x => x.Status).HasConversion<string>().HasMaxLength(30);
        e.HasIndex(x => new { x.RunId, x.EmployeeId }).IsUnique();
        e.HasIndex(x => x.EmployeeId);
        e.HasOne(x => x.Run).WithMany(r => r.Attendance).HasForeignKey(x => x.RunId).OnDelete(DeleteBehavior.Cascade);
        e.HasOne(x => x.Employee).WithMany().HasForeignKey(x => x.EmployeeId).OnDelete(DeleteBehavior.NoAction);
        e.Property(x => x.Remarks).HasMaxLength(1000);
    }
}

public class PayslipConfig : IEntityTypeConfiguration<Payslip>
{
    public void Configure(EntityTypeBuilder<Payslip> e)
    {
        e.HasIndex(x => new { x.RunId, x.EmployeeId }).IsUnique();
        e.HasIndex(x => x.EmployeeId);
        e.HasOne(x => x.Run).WithMany(r => r.Payslips).HasForeignKey(x => x.RunId).OnDelete(DeleteBehavior.Cascade);
        e.HasOne(x => x.Employee).WithMany().HasForeignKey(x => x.EmployeeId).OnDelete(DeleteBehavior.NoAction);
        foreach (var p in new[] { nameof(Payslip.Basic), nameof(Payslip.Hra), nameof(Payslip.Conveyance), nameof(Payslip.OtherAllowance), nameof(Payslip.PiMonthly),
                     nameof(Payslip.PiEarned), nameof(Payslip.Gross), nameof(Payslip.EarnedGross), nameof(Payslip.LopAmount), nameof(Payslip.Pf), nameof(Payslip.Esi),
                     nameof(Payslip.Pt), nameof(Payslip.Lwf), nameof(Payslip.Tds), nameof(Payslip.Loan), nameof(Payslip.TotalDeductions), nameof(Payslip.RoundOff),
                     nameof(Payslip.Net), nameof(Payslip.EmployerPf), nameof(Payslip.EmployerEsi), nameof(Payslip.EmployerCost) })
            e.Property<decimal>(p).HasPrecision(12, 2);
        e.Property(x => x.VariablePercent).HasPrecision(6, 2);
        e.Property(x => x.Remarks).HasMaxLength(1000);
    }
}
