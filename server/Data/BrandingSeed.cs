using Hrms.Api.Common;
using Microsoft.EntityFrameworkCore;

namespace Hrms.Api.Data;

/// <summary>Seeds the default company (burgundy brand), two demo brands and the festival calendar. Idempotent.</summary>
public static class BrandingSeed
{
    public static async Task SeedAsync(HrmsDbContext db, CompanyOptions options, bool demo, CancellationToken ct = default)
    {
        if (!await db.Set<Company>().AnyAsync(ct))
        {
            var name = string.IsNullOrWhiteSpace(options.Name) ? "STS" : options.Name.Trim();
            var code = new string(name.ToLowerInvariant().Select(ch => char.IsLetterOrDigit(ch) ? ch : '-').ToArray()).Trim('-');
            if (code.Length < 2) code = "main";
            db.Add(new Company
                {
                    Code = code, Name = name, ShortName = name, Tagline = "Your people, beautifully organised.", IsDefault = true,
                    Palette = "burgundy", BrandColor = "#9b2348", DeepColor = "#3b0a1b", GlowColor = "#d9577f", AccentColor = "#d8a75e",
                    LoginStyle = LoginStyle.Aurora, DefaultMode = ThemeMode.System,
                });
            if (demo) db.AddRange(
                new Company
                {
                    Code = "aurelia", Name = "Aurelia Systems", ShortName = "Aurelia", Tagline = "Engineering calm, every single day.",
                    Palette = "emerald", BrandColor = "#0f8a6a", DeepColor = "#052e26", GlowColor = "#34d3a6", AccentColor = "#e3c27a",
                    LoginStyle = LoginStyle.Spotlight, DefaultMode = ThemeMode.Dark,
                },
                new Company
                {
                    Code = "saffron", Name = "Saffron Foods", ShortName = "Saffron", Tagline = "Good food starts with good people.",
                    Palette = "saffron", BrandColor = "#d9661f", DeepColor = "#4a1a06", GlowColor = "#f5a524", AccentColor = "#7a2e12",
                    LoginStyle = LoginStyle.Editorial, DefaultMode = ThemeMode.Light,
                });
            await db.SaveChangesAsync(ct);
        }

        if (!await db.Set<Festival>().AnyAsync(ct))
        {
            // Lunar festivals move every year: these are close approximations that HR can adjust in Branding & themes.
            (string name, string key, string from, string to, string greeting)[] rows =
            [
                ("Pongal", "pongal", "2026-01-13", "2026-01-17", "Pongalo Pongal! May this harvest bring sweetness to your home."),
                ("Republic Day", "republic", "2026-01-24", "2026-01-26", "Happy Republic Day! Proud of our nation and our people."),
                ("Holi", "holi", "2026-03-02", "2026-03-04", "Happy Holi! Wishing you a life as colourful as today."),
                ("Ramzan", "eid", "2026-03-19", "2026-03-21", "Eid Mubarak! Peace, joy and blessings to you and your family."),
                ("Tamil New Year", "tamilnewyear", "2026-04-13", "2026-04-14", "Iniya Tamil Puthandu Nalvazhthukkal!"),
                ("Independence Day", "independence", "2026-08-13", "2026-08-15", "Happy Independence Day! Jai Hind."),
                ("Onam", "onam", "2026-08-21", "2026-08-26", "Happy Onam! May the spirit of togetherness bloom like a pookalam."),
                ("Vinayagar Chathurthi", "ganesh", "2026-09-13", "2026-09-14", "Happy Vinayagar Chathurthi! May every obstacle clear your way."),
                ("Navaratri & Ayudha Pooja", "navaratri", "2026-10-11", "2026-10-20", "Happy Navaratri and Ayudha Pooja! Honouring the tools that build our work."),
                ("Diwali", "diwali", "2026-11-05", "2026-11-09", "Happy Diwali! May the festival of lights brighten every day ahead."),
                ("Christmas", "christmas", "2026-12-01", "2026-12-27", "Merry Christmas! Wishing you warmth, cheer and a joyful season."),
                ("New Year", "newyear", "2026-12-28", "2027-01-02", "Happy New Year! Here's to new goals and a great year together."),
                ("Pongal", "pongal", "2027-01-13", "2027-01-17", "Pongalo Pongal! May this harvest bring sweetness to your home."),
                ("Republic Day", "republic", "2027-01-24", "2027-01-26", "Happy Republic Day! Proud of our nation and our people."),
                ("Ramzan", "eid", "2027-03-09", "2027-03-11", "Eid Mubarak! Peace, joy and blessings to you and your family."),
                ("Holi", "holi", "2027-03-21", "2027-03-22", "Happy Holi! Wishing you a life as colourful as today."),
                ("Tamil New Year", "tamilnewyear", "2027-04-13", "2027-04-14", "Iniya Tamil Puthandu Nalvazhthukkal!"),
                ("Independence Day", "independence", "2027-08-13", "2027-08-15", "Happy Independence Day! Jai Hind."),
                ("Vinayagar Chathurthi", "ganesh", "2027-09-03", "2027-09-04", "Happy Vinayagar Chathurthi! May every obstacle clear your way."),
                ("Onam", "onam", "2027-09-08", "2027-09-12", "Happy Onam! May the spirit of togetherness bloom like a pookalam."),
                ("Navaratri & Ayudha Pooja", "navaratri", "2027-09-30", "2027-10-09", "Happy Navaratri and Ayudha Pooja! Honouring the tools that build our work."),
                ("Diwali", "diwali", "2027-10-26", "2027-10-30", "Happy Diwali! May the festival of lights brighten every day ahead."),
                ("Christmas", "christmas", "2027-12-01", "2027-12-27", "Merry Christmas! Wishing you warmth, cheer and a joyful season."),
                ("New Year", "newyear", "2027-12-28", "2028-01-02", "Happy New Year! Here's to new goals and a great year together."),
            ];
            db.AddRange(rows.Select(r => new Festival
            {
                Name = r.name, ThemeKey = r.key, StartDate = DateOnly.Parse(r.from), EndDate = DateOnly.Parse(r.to), Greeting = r.greeting,
            }));
            await db.SaveChangesAsync(ct);
        }
    }
}
