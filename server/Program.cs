using System.Text;
using System.Text.Json.Serialization;
using System.Threading.RateLimiting;
using Hrms.Api.Common;
using Hrms.Api.Data;
using Hrms.Api.Features;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.ResponseCompression;
using Microsoft.EntityFrameworkCore;
using Microsoft.IdentityModel.Tokens;
using Scalar.AspNetCore;

var builder = WebApplication.CreateBuilder(args);
var config = builder.Configuration;

// ---------- Options ----------
var company = config.GetSection("Company").Get<CompanyOptions>() ?? new CompanyOptions();
var jwt = config.GetSection("Jwt").Get<JwtOptions>() ?? new JwtOptions();
if (string.IsNullOrWhiteSpace(jwt.Key) || jwt.Key.Length < 32)
    throw new InvalidOperationException("Jwt:Key must be configured (32+ chars). Set it via environment variable Jwt__Key or user-secrets — never commit it.");
builder.Services.AddSingleton(company);
builder.Services.AddSingleton(jwt);
builder.Services.AddSingleton<Clock>();
builder.Services.AddSingleton<TokenService>();

// ---------- Data ----------
builder.Services.AddDbContext<HrmsDbContext>(o => o
    .UseSqlServer(config.GetConnectionString("Hrms"), sql => sql.EnableRetryOnFailure(3))
    .UseQueryTrackingBehavior(QueryTrackingBehavior.TrackAll));
builder.Services.AddScoped<WorkCalendar>();
builder.Services.AddScoped<CurrentUser>();
builder.Services.AddScoped<AccessPolicy>();
builder.Services.AddScoped<Audit>();
builder.Services.AddHttpContextAccessor();

// ---------- Auth ----------
builder.Services.AddAuthentication(JwtBearerDefaults.AuthenticationScheme).AddJwtBearer(o =>
{
    o.MapInboundClaims = false;
    o.TokenValidationParameters = new TokenValidationParameters
    {
        ValidIssuer = jwt.Issuer,
        ValidAudience = jwt.Audience,
        IssuerSigningKey = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(jwt.Key)),
        ClockSkew = TimeSpan.FromSeconds(30),
        NameClaimType = System.Security.Claims.ClaimTypes.Name,
        RoleClaimType = System.Security.Claims.ClaimTypes.Role
    };
});
builder.Services.AddAuthorizationBuilder()
    .AddPolicy(Policies.Hr, p => p.RequireRole(nameof(Role.HR), nameof(Role.Admin)))
    .AddPolicy(Policies.Manager, p => p.RequireRole(nameof(Role.Manager), nameof(Role.HR), nameof(Role.Admin)))
    // Every endpoint requires a signed-in user unless it explicitly opts out with AllowAnonymous.
    .SetFallbackPolicy(new Microsoft.AspNetCore.Authorization.AuthorizationPolicyBuilder().RequireAuthenticatedUser().Build());

builder.Services.AddRateLimiter(o =>
{
    o.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
    o.AddPolicy("login", ctx => RateLimitPartition.GetFixedWindowLimiter(
        ctx.Connection.RemoteIpAddress?.ToString() ?? "unknown",
        _ => new FixedWindowRateLimiterOptions { PermitLimit = 10, Window = TimeSpan.FromMinutes(1) }));
});

// ---------- Web ----------
builder.Services.ConfigureHttpJsonOptions(o =>
{
    o.SerializerOptions.Converters.Add(new JsonStringEnumConverter());
    o.SerializerOptions.DefaultIgnoreCondition = JsonIgnoreCondition.Never;
});
builder.Services.AddResponseCompression(o =>
{
    o.EnableForHttps = true;
    o.Providers.Add<BrotliCompressionProvider>();
    o.Providers.Add<GzipCompressionProvider>();
});
builder.Services.AddProblemDetails();
builder.Services.AddOpenApi();
var allowedOrigins = config.GetSection("Cors:Origins").Get<string[]>() ?? [];
builder.Services.AddCors(o => o.AddDefaultPolicy(p => p.WithOrigins(allowedOrigins).AllowAnyHeader().AllowAnyMethod().AllowCredentials()));

var app = builder.Build();

// ---------- Database bootstrap ----------
using (var scope = app.Services.CreateScope())
{
    var db = scope.ServiceProvider.GetRequiredService<HrmsDbContext>();
    var logger = scope.ServiceProvider.GetRequiredService<ILogger<Program>>();
    await db.Database.MigrateAsync();
    if (config.GetValue<bool>("Seed:Enabled"))
        await Seeder.SeedAsync(db, config, app.Services.GetRequiredService<Clock>(), company, logger);
    // Always ensure a default company + festival calendar; demo brands only with demo seeding.
    await BrandingSeed.SeedAsync(db, company, config.GetValue<bool>("Seed:Enabled"));
    if (config.GetValue<bool>("Seed:Enabled"))
    {
        var clk = app.Services.GetRequiredService<Clock>();
        await PayrollSeed.SeedAsync(db, clk);
        await AttendanceOpsSeed.SeedAsync(db, clk);
        await RecordsSeed.SeedAsync(db, clk);
        await WorkSeed.SeedAsync(db, clk);
        await SupportSeed.SeedAsync(db, clk);
    }
    if (app.Environment.IsDevelopment())
        await Seeder.EnsureDevLoginsAsync(db, config, app.Services.GetRequiredService<Clock>(), logger);
}

// ---------- Pipeline ----------
app.UseExceptionHandler();
app.UseStatusCodePages();
if (!app.Environment.IsDevelopment())
{
    app.UseHsts();
    app.UseHttpsRedirection();
}
app.Use(async (ctx, next) =>
{
    var h = ctx.Response.Headers;
    h.XContentTypeOptions = "nosniff";
    h.XFrameOptions = "DENY";
    h["Referrer-Policy"] = "strict-origin-when-cross-origin";
    h["Permissions-Policy"] = "camera=(), microphone=(), geolocation=()";
    await next();
});
app.UseResponseCompression();
// Built React app (client build output goes to wwwroot). Before auth so the shell and assets load anonymously.
app.UseDefaultFiles();
app.UseStaticFiles();
app.UseCors();
app.UseRateLimiter();
app.UseAuthentication();
app.UseAuthorization();

if (app.Environment.IsDevelopment())
{
    app.MapOpenApi().AllowAnonymous();
    app.MapScalarApiReference("/api/docs").AllowAnonymous();
}

app.MapGet("/api/health", () => Results.Ok(new { status = "ok", time = DateTime.UtcNow })).AllowAnonymous();
app.MapAuth();
app.MapEmployees();
app.MapOrg();
app.MapAttendance();
app.MapTimesheets();
app.MapLeave();
app.MapPermissions();
app.MapDashboard();
app.MapBranding();
app.MapAccess();
app.MapReportCenter();
app.MapPayroll();
app.MapAttendanceOps();
app.MapRecords();
app.MapWork();
app.MapSupport();

// SPA fallback: unknown non-API page routes return the React shell. Paths with a dot (assets like /assets/x.js)
// are excluded, otherwise routing would pick this endpoint before UseStaticFiles and serve HTML for JS/CSS.
app.MapFallbackToFile("{**path:regex(^(?!api/).*$):nonfile}", "index.html").AllowAnonymous();

app.Run();
