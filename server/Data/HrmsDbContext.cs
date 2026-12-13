using Microsoft.EntityFrameworkCore;

namespace Hrms.Api.Data;

public class HrmsDbContext(DbContextOptions<HrmsDbContext> options) : DbContext(options)
{
    public DbSet<Department> Departments => Set<Department>();
    public DbSet<Designation> Designations => Set<Designation>();
    public DbSet<Employee> Employees => Set<Employee>();
    public DbSet<AppUser> Users => Set<AppUser>();
    public DbSet<RefreshToken> RefreshTokens => Set<RefreshToken>();
    public DbSet<AttendanceRecord> Attendance => Set<AttendanceRecord>();
    public DbSet<Project> Projects => Set<Project>();
    public DbSet<TimesheetWeek> TimesheetWeeks => Set<TimesheetWeek>();
    public DbSet<TimesheetEntry> TimesheetEntries => Set<TimesheetEntry>();
    public DbSet<LeaveType> LeaveTypes => Set<LeaveType>();
    public DbSet<LeaveAllocation> LeaveAllocations => Set<LeaveAllocation>();
    public DbSet<LeaveRequest> LeaveRequests => Set<LeaveRequest>();
    public DbSet<PermissionRequest> PermissionRequests => Set<PermissionRequest>();
    public DbSet<Holiday> Holidays => Set<Holiday>();
    public DbSet<Announcement> Announcements => Set<Announcement>();
    public DbSet<Notification> Notifications => Set<Notification>();
    public DbSet<AuditLog> AuditLogs => Set<AuditLog>();

    protected override void ConfigureConventions(ModelConfigurationBuilder b)
    {
        b.Properties<decimal>().HavePrecision(9, 2);
        b.Properties<string>().HaveMaxLength(400);
        b.Properties<Role>().HaveConversion<string>().HaveMaxLength(20);
        b.Properties<EmploymentType>().HaveConversion<string>().HaveMaxLength(20);
        b.Properties<EmployeeStatus>().HaveConversion<string>().HaveMaxLength(20);
        b.Properties<Gender>().HaveConversion<string>().HaveMaxLength(10);
        b.Properties<WorkMode>().HaveConversion<string>().HaveMaxLength(10);
        b.Properties<AttendanceStatus>().HaveConversion<string>().HaveMaxLength(20);
        b.Properties<RequestStatus>().HaveConversion<string>().HaveMaxLength(20);
        b.Properties<TimesheetStatus>().HaveConversion<string>().HaveMaxLength(20);
        b.Properties<PermissionType>().HaveConversion<string>().HaveMaxLength(20);
        b.Properties<HalfDaySession>().HaveConversion<string>().HaveMaxLength(20);
    }

    protected override void OnModelCreating(ModelBuilder m)
    {
        m.Entity<Department>(e =>
        {
            e.HasIndex(x => x.Code).IsUnique();
            e.HasOne(x => x.Head).WithMany().HasForeignKey(x => x.HeadId).OnDelete(DeleteBehavior.NoAction);
            e.Property(x => x.Description).HasMaxLength(1000);
        });

        m.Entity<Employee>(e =>
        {
            e.HasIndex(x => x.EmployeeCode).IsUnique();
            e.HasIndex(x => x.Email).IsUnique();
            e.HasIndex(x => new { x.DepartmentId, x.Status });
            e.HasIndex(x => x.ManagerId);
            e.HasOne(x => x.Department).WithMany(d => d.Employees).HasForeignKey(x => x.DepartmentId).OnDelete(DeleteBehavior.Restrict);
            e.HasOne(x => x.Designation).WithMany().HasForeignKey(x => x.DesignationId).OnDelete(DeleteBehavior.Restrict);
            e.HasOne(x => x.Manager).WithMany(x => x.Reports).HasForeignKey(x => x.ManagerId).OnDelete(DeleteBehavior.NoAction);
            e.HasOne(x => x.Company).WithMany().HasForeignKey(x => x.CompanyId).OnDelete(DeleteBehavior.SetNull);
            e.Property(x => x.Bio).HasMaxLength(2000);
            e.Ignore(x => x.FullName);
        });

        m.Entity<AppUser>(e =>
        {
            e.HasIndex(x => x.Email).IsUnique();
            e.HasIndex(x => x.EmployeeId).IsUnique();
            e.HasOne(x => x.Employee).WithOne().HasForeignKey<AppUser>(x => x.EmployeeId).OnDelete(DeleteBehavior.Cascade);
        });

        m.Entity<RefreshToken>(e =>
        {
            e.HasIndex(x => x.TokenHash).IsUnique();
            e.Property(x => x.TokenHash).HasMaxLength(100);
        });

        m.Entity<AttendanceRecord>(e =>
        {
            e.HasIndex(x => new { x.EmployeeId, x.Date }).IsUnique();
            e.HasIndex(x => x.Date);
            e.Ignore(x => x.WorkedMinutes);
        });

        m.Entity<Project>().HasIndex(x => x.Code).IsUnique();

        m.Entity<TimesheetWeek>(e =>
        {
            e.HasIndex(x => new { x.EmployeeId, x.WeekStart }).IsUnique();
            e.HasIndex(x => x.Status);
            e.HasOne(x => x.Employee).WithMany().HasForeignKey(x => x.EmployeeId).OnDelete(DeleteBehavior.Cascade);
            e.HasOne(x => x.ReviewedBy).WithMany().HasForeignKey(x => x.ReviewedById).OnDelete(DeleteBehavior.NoAction);
            e.Property(x => x.ReviewComment).HasMaxLength(1000);
        });

        m.Entity<TimesheetEntry>(e =>
        {
            e.HasOne(x => x.Week).WithMany(w => w.Entries).HasForeignKey(x => x.TimesheetWeekId).OnDelete(DeleteBehavior.Cascade);
            e.HasOne(x => x.Project).WithMany().HasForeignKey(x => x.ProjectId).OnDelete(DeleteBehavior.Restrict);
            e.Property(x => x.Hours).HasPrecision(4, 2);
        });

        m.Entity<LeaveType>().HasIndex(x => x.Code).IsUnique();
        m.Entity<LeaveAllocation>().HasIndex(x => new { x.EmployeeId, x.LeaveTypeId, x.Year }).IsUnique();

        m.Entity<LeaveRequest>(e =>
        {
            e.HasIndex(x => new { x.EmployeeId, x.FromDate });
            e.HasIndex(x => new { x.Status, x.ApproverId });
            e.HasOne(x => x.Employee).WithMany().HasForeignKey(x => x.EmployeeId).OnDelete(DeleteBehavior.Cascade);
            e.HasOne(x => x.Approver).WithMany().HasForeignKey(x => x.ApproverId).OnDelete(DeleteBehavior.NoAction);
            e.Property(x => x.Reason).HasMaxLength(1000);
            e.Property(x => x.ApproverComment).HasMaxLength(1000);
        });

        m.Entity<PermissionRequest>(e =>
        {
            e.HasIndex(x => new { x.EmployeeId, x.Date });
            e.HasIndex(x => new { x.Status, x.ApproverId });
            e.HasOne(x => x.Employee).WithMany().HasForeignKey(x => x.EmployeeId).OnDelete(DeleteBehavior.Cascade);
            e.HasOne(x => x.Approver).WithMany().HasForeignKey(x => x.ApproverId).OnDelete(DeleteBehavior.NoAction);
            e.Property(x => x.Reason).HasMaxLength(1000);
            e.Property(x => x.ApproverComment).HasMaxLength(1000);
        });

        m.Entity<Holiday>().HasIndex(x => x.Date);

        m.Entity<Announcement>(e =>
        {
            e.Property(x => x.Body).HasMaxLength(4000);
            e.HasOne(x => x.CreatedBy).WithMany().HasForeignKey(x => x.CreatedById).OnDelete(DeleteBehavior.NoAction);
        });

        m.Entity<Notification>().HasIndex(x => new { x.EmployeeId, x.IsRead, x.CreatedAt });

        m.Entity<AuditLog>(e =>
        {
            e.HasIndex(x => x.At);
            e.Property(x => x.Details).HasMaxLength(4000);
        });

        // Feature modules (payroll, shifts, documents, helpdesk, tasks, support desk...) keep their entities and
        // IEntityTypeConfiguration classes in Data/Modules/*.cs; they are picked up here and used via db.Set<T>().
        m.ApplyConfigurationsFromAssembly(typeof(HrmsDbContext).Assembly);
    }
}
