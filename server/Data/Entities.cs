namespace Hrms.Api.Data;

public enum Role { Employee = 0, Manager = 1, HR = 2, Admin = 3 }
public enum EmploymentType { FullTime, Contract, Intern, PartTime }
public enum EmployeeStatus { Active, Probation, OnNotice, Exited }
public enum Gender { Male, Female, Other }
public enum WorkMode { Office, Remote, Hybrid }
public enum AttendanceStatus { Present, Late, HalfDay, Absent, OnLeave, Holiday, Weekend }
public enum RequestStatus { Pending, Approved, Rejected, Cancelled }
public enum TimesheetStatus { Draft, Submitted, Approved, Rejected }
public enum PermissionType { Personal, Official, LateArrival, EarlyExit }
public enum HalfDaySession { None, FirstHalf, SecondHalf }

public class Department
{
    public int Id { get; set; }
    public required string Name { get; set; }
    public required string Code { get; set; }
    public string? Description { get; set; }
    public int? HeadId { get; set; }
    public Employee? Head { get; set; }
    public List<Employee> Employees { get; set; } = [];
}

public class Designation
{
    public int Id { get; set; }
    public required string Title { get; set; }
    public int Level { get; set; }
}

public class Employee
{
    public int Id { get; set; }
    public required string EmployeeCode { get; set; }
    public required string FirstName { get; set; }
    public required string LastName { get; set; }
    public required string Email { get; set; }
    public string? Phone { get; set; }
    public Gender Gender { get; set; }
    public DateOnly? DateOfBirth { get; set; }
    public DateOnly DateOfJoining { get; set; }
    public DateOnly? DateOfExit { get; set; }
    public int DepartmentId { get; set; }
    public Department? Department { get; set; }
    public int DesignationId { get; set; }
    public Designation? Designation { get; set; }
    public int? ManagerId { get; set; }
    public Employee? Manager { get; set; }
    public List<Employee> Reports { get; set; } = [];
    /// <summary>The company (brand) the employee belongs to; null = the default company.</summary>
    public int? CompanyId { get; set; }
    public Company? Company { get; set; }
    public EmploymentType EmploymentType { get; set; }
    public EmployeeStatus Status { get; set; }
    public WorkMode WorkMode { get; set; }
    public string? WorkLocation { get; set; }
    public string? Address { get; set; }
    public string? BloodGroup { get; set; }
    public string? EmergencyContactName { get; set; }
    public string? EmergencyContactPhone { get; set; }
    public string? Skills { get; set; }
    public string? Bio { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    public DateTime UpdatedAt { get; set; } = DateTime.UtcNow;

    public string FullName => $"{FirstName} {LastName}";
}

public class AppUser
{
    public int Id { get; set; }
    public int EmployeeId { get; set; }
    public Employee? Employee { get; set; }
    public required string Email { get; set; }
    public required string PasswordHash { get; set; }
    public Role Role { get; set; }
    public bool IsActive { get; set; } = true;
    public bool MustChangePassword { get; set; }
    public int FailedLogins { get; set; }
    public DateTime? LockedUntil { get; set; }
    public DateTime? LastLoginAt { get; set; }
}

public class RefreshToken
{
    public long Id { get; set; }
    public int UserId { get; set; }
    public AppUser? User { get; set; }
    public required string TokenHash { get; set; }
    public DateTime ExpiresAt { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    public DateTime? RevokedAt { get; set; }
}

public class AttendanceRecord
{
    public long Id { get; set; }
    public int EmployeeId { get; set; }
    public Employee? Employee { get; set; }
    public DateOnly Date { get; set; }
    public DateTime? ClockIn { get; set; }
    public DateTime? ClockOut { get; set; }
    public WorkMode WorkMode { get; set; }
    public AttendanceStatus Status { get; set; }
    public string? Notes { get; set; }

    public int WorkedMinutes => ClockIn is { } i && ClockOut is { } o ? (int)Math.Max(0, (o - i).TotalMinutes) : 0;
}

public class Project
{
    public int Id { get; set; }
    public required string Code { get; set; }
    public required string Name { get; set; }
    public string? Client { get; set; }
    public string Color { get; set; } = "#6366f1";
    public bool IsActive { get; set; } = true;
}

public class TimesheetWeek
{
    public int Id { get; set; }
    public int EmployeeId { get; set; }
    public Employee? Employee { get; set; }
    public DateOnly WeekStart { get; set; }
    public TimesheetStatus Status { get; set; }
    public DateTime? SubmittedAt { get; set; }
    public int? ReviewedById { get; set; }
    public Employee? ReviewedBy { get; set; }
    public DateTime? ReviewedAt { get; set; }
    public string? ReviewComment { get; set; }
    public List<TimesheetEntry> Entries { get; set; } = [];
}

public class TimesheetEntry
{
    public long Id { get; set; }
    public int TimesheetWeekId { get; set; }
    public TimesheetWeek? Week { get; set; }
    public int ProjectId { get; set; }
    public Project? Project { get; set; }
    public required string Task { get; set; }
    public DateOnly Date { get; set; }
    public decimal Hours { get; set; }
}

public class LeaveType
{
    public int Id { get; set; }
    public required string Name { get; set; }
    public required string Code { get; set; }
    public decimal AnnualQuota { get; set; }
    public bool IsPaid { get; set; } = true;
    public bool AllowHalfDay { get; set; } = true;
    public string Color { get; set; } = "#22c55e";
    public bool IsActive { get; set; } = true;
}

public class LeaveAllocation
{
    public int Id { get; set; }
    public int EmployeeId { get; set; }
    public Employee? Employee { get; set; }
    public int LeaveTypeId { get; set; }
    public LeaveType? LeaveType { get; set; }
    public int Year { get; set; }
    public decimal Allocated { get; set; }
    public decimal CarriedForward { get; set; }
}

public class LeaveRequest
{
    public int Id { get; set; }
    public int EmployeeId { get; set; }
    public Employee? Employee { get; set; }
    public int LeaveTypeId { get; set; }
    public LeaveType? LeaveType { get; set; }
    public DateOnly FromDate { get; set; }
    public DateOnly ToDate { get; set; }
    public HalfDaySession HalfDay { get; set; }
    public decimal Days { get; set; }
    public required string Reason { get; set; }
    public RequestStatus Status { get; set; }
    public int? ApproverId { get; set; }
    public Employee? Approver { get; set; }
    public string? ApproverComment { get; set; }
    public DateTime? ActionedAt { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}

public class PermissionRequest
{
    public int Id { get; set; }
    public int EmployeeId { get; set; }
    public Employee? Employee { get; set; }
    public DateOnly Date { get; set; }
    public TimeOnly FromTime { get; set; }
    public TimeOnly ToTime { get; set; }
    public int Minutes { get; set; }
    public PermissionType Type { get; set; }
    public required string Reason { get; set; }
    public RequestStatus Status { get; set; }
    public int? ApproverId { get; set; }
    public Employee? Approver { get; set; }
    public string? ApproverComment { get; set; }
    public DateTime? ActionedAt { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}

public class Holiday
{
    public int Id { get; set; }
    public DateOnly Date { get; set; }
    public required string Name { get; set; }
    public bool IsOptional { get; set; }
}

public class Announcement
{
    public int Id { get; set; }
    public required string Title { get; set; }
    public required string Body { get; set; }
    public string Category { get; set; } = "General";
    public bool Pinned { get; set; }
    public int CreatedById { get; set; }
    public Employee? CreatedBy { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}

public class Notification
{
    public long Id { get; set; }
    public int EmployeeId { get; set; }
    public required string Title { get; set; }
    public required string Message { get; set; }
    public string? Link { get; set; }
    public bool IsRead { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}

public class AuditLog
{
    public long Id { get; set; }
    public int? UserId { get; set; }
    public required string Action { get; set; }
    public required string Entity { get; set; }
    public string? EntityId { get; set; }
    public string? Details { get; set; }
    public string? IpAddress { get; set; }
    public DateTime At { get; set; } = DateTime.UtcNow;
}
