using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace Hrms.Api.Data;

public enum LoginStyle { Aurora, Spotlight, Editorial }
public enum ThemeMode { Light, Dark, System }

/// <summary>A company (brand) served by the portal: its name, colours and login page look.</summary>
public class Company
{
    public int Id { get; set; }
    /// <summary>URL-safe code used on the login page: /login/{code}.</summary>
    public required string Code { get; set; }
    public required string Name { get; set; }
    public string? ShortName { get; set; }
    public string? Tagline { get; set; }
    public string? Website { get; set; }
    /// <summary>Preset palette key (burgundy, emerald...) or "custom".</summary>
    public string Palette { get; set; } = "burgundy";
    public string BrandColor { get; set; } = "#9b2348";
    public string DeepColor { get; set; } = "#3b0a1b";
    public string GlowColor { get; set; } = "#d9577f";
    public string AccentColor { get; set; } = "#d8a75e";
    public LoginStyle LoginStyle { get; set; }
    public ThemeMode DefaultMode { get; set; } = ThemeMode.System;
    public bool FestivalThemes { get; set; } = true;
    public bool IsDefault { get; set; }
    public bool IsActive { get; set; } = true;
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}

/// <summary>A festival window during which the portal switches to that festival's theme.</summary>
public class Festival
{
    public int Id { get; set; }
    public required string Name { get; set; }
    /// <summary>Theme key understood by the client: diwali, pongal, christmas, newyear, holi, eid, onam, ...</summary>
    public required string ThemeKey { get; set; }
    public DateOnly StartDate { get; set; }
    public DateOnly EndDate { get; set; }
    public string? Greeting { get; set; }
    /// <summary>Null = every company.</summary>
    public int? CompanyId { get; set; }
    public Company? Company { get; set; }
    public bool IsActive { get; set; } = true;
}

public class CompanyConfig : IEntityTypeConfiguration<Company>
{
    public void Configure(EntityTypeBuilder<Company> e)
    {
        e.HasIndex(x => x.Code).IsUnique();
        e.Property(x => x.Code).HasMaxLength(40);
        e.Property(x => x.Name).HasMaxLength(120);
        e.Property(x => x.ShortName).HasMaxLength(24);
        e.Property(x => x.Palette).HasMaxLength(30);
        foreach (var c in new[] { nameof(Company.BrandColor), nameof(Company.DeepColor), nameof(Company.GlowColor), nameof(Company.AccentColor) })
            e.Property(c).HasMaxLength(9);
        e.Property(x => x.LoginStyle).HasConversion<string>().HasMaxLength(30);
        e.Property(x => x.DefaultMode).HasConversion<string>().HasMaxLength(30);
    }
}

public class FestivalConfig : IEntityTypeConfiguration<Festival>
{
    public void Configure(EntityTypeBuilder<Festival> e)
    {
        e.HasIndex(x => new { x.StartDate, x.EndDate });
        e.Property(x => x.Name).HasMaxLength(80);
        e.Property(x => x.ThemeKey).HasMaxLength(30);
        e.HasOne(x => x.Company).WithMany().HasForeignKey(x => x.CompanyId).OnDelete(DeleteBehavior.Cascade);
    }
}
