# STS People — HRMS Portal

A modern replacement for the legacy `STS_HRMS_DEV/PayRoll` ASP.NET MVC app.

| Layer | Tech |
|---|---|
| API | ASP.NET Core 10 Minimal APIs, EF Core 10, SQL Server |
| Web | React 19, Vite, TypeScript, Tailwind CSS 4, TanStack Query, React Router, Recharts |
| Auth | JWT access token (15 min, memory only) + rotating refresh token (httpOnly cookie, 7 days) |

## Modules

- **Dashboard**: personal widgets (clock in/out, leave balances, timesheet, permissions), team/company KPIs, attendance trend, who's on leave, birthdays, anniversaries, new joiners, announcements.
- **Attendance**: one-tap clock in/out with work mode, monthly calendar with summary, team "who's in" board, HR corrections (audited), monthly CSV export.
- **Timesheet**: weekly grid by project/task, attendance hints per day, copy last week, submit/recall, manager approval.
- **Leave**: balances per type, apply with live working-day calculation (weekends and holidays excluded), half days, cancel, team leave calendar, holidays.
- **Permissions**: short time-off requests with a per-request limit and a monthly allowance.
- **Approvals**: one inbox for leave, permissions and timesheets, with bulk approve.
- **People**: directory (grid/table, filters), employee profile (job, personal, attendance, leave), org chart, HR create/edit, password reset, CSV export.
- **HR settings**: departments, designations, leave types, holidays, projects, announcements, audit log.
- **HR analytics**: headcount, attrition, tenure, distribution, attendance by department, leave usage.
- Command palette (**Ctrl+K**), notifications, dark mode, responsive and mobile-friendly.

## Roles

| Role | Can do |
|---|---|
| Employee | Own attendance, timesheet, leave, permissions, profile; directory (public fields only) |
| Manager | + approve requests for everyone in their reporting line, team attendance board |
| HR | + everything for all employees, HR settings, analytics, exports, corrections |
| Admin | + manage Admin accounts |

Authorization is enforced **on the server** for every endpoint. A global fallback policy requires login, and there are explicit role policies plus per-record checks (`AccessPolicy`). The UI hiding things is only a convenience.

## Run locally (development)

Prerequisites: .NET 10 SDK, Node 20+, SQL Server LocalDB (installed with Visual Studio) or any SQL Server.

```powershell
# API: creates the database, applies migrations and seeds demo data on first run
cd server
dotnet run --launch-profile http        # http://localhost:5080  (API docs: /api/docs)
```

```powershell
# Web
cd client
npm install
npm run dev                              # http://localhost:5173  (proxies /api to :5080)
```

Demo logins (development only): `admin@sts-hrms.local`, `hr@sts-hrms.local`, `manager@sts-hrms.local`, `employee@sts-hrms.local`.
The demo password is `Seed:DefaultPassword` in `server/appsettings.Development.json`. Seeding runs only when the database is empty and `Seed:Enabled` is true, and it is **off** in production config.

To reset the demo database:

```powershell
cd server; dotnet tool restore; dotnet ef database drop -f; dotnet run --launch-profile http
```

## Production build and deploy

```powershell
cd client; npm ci; npm run build         # outputs to server/wwwroot
cd ../server; dotnet publish -c Release -o ../publish
```

Host `publish/` on IIS (ASP.NET Core Hosting Bundle) or as a Windows service / Linux container. One process serves both the API and the React app.

Required configuration (environment variables, **never** commit secrets):

| Setting | Env var |
|---|---|
| SQL connection string | `ConnectionStrings__Hrms` |
| JWT signing key (32+ random chars) | `Jwt__Key` |
| Company rules (shift, weekend, limits) | `Company__*` (see `appsettings.json`) |

Use HTTPS in production (HSTS and HTTPS redirection are on outside Development).

## Security notes (vs. the legacy app)

- Passwords are hashed with ASP.NET Core Identity's PBKDF2 hasher and are never logged or stored in session. Accounts lock for 15 minutes after 5 failed attempts. Login is rate-limited per IP.
- No secrets in source: the dev JWT key and demo password live only in `appsettings.Development.json`. Production values come from the environment.
- No string-built SQL: EF Core parameterises every query.
- No file uploads in v1, so there is no upload attack surface.
- Refresh tokens rotate, and reuse of an old one revokes the session.
- CSV exports neutralise spreadsheet formula injection.
- Security headers are set (nosniff, frame DENY, referrer and permissions policy).
- Every HR/approval action is written to the audit log.

## Project layout

```
server/
  Program.cs                 startup: auth, policies, rate limit, compression, migrations, seed
  Common/Infrastructure.cs   clock (IST), work calendar, current user, access policy, audit
  Data/                      entities, DbContext, migrations, demo seeder
  Features/                  one file per module (endpoints + DTOs)
client/src/
  lib/                       api client, auth, query hooks, types, utils
  components/                UI kit, layout (sidebar, top bar, command palette), employee form
  pages/                     one file per screen
```

## Next phase ideas

Payroll (salary structure, payslips, TDS), document vault with secure uploads, expense claims, onboarding checklists, biometric device sync (replacing the eTimeTrack integration), email notifications, performance reviews, mobile PWA with geo-fenced clock-in.

## Local settings

`server/appsettings.Development.json` is not committed because it holds secrets. Copy
`server/appsettings.Development.example.json` to `server/appsettings.Development.json` and fill in
a JWT signing key (at least 32 characters), the demo-account password and any dev logins.

## Offline demo (no backend)

Builds made on Vercel (or with `VITE_NO_BACKEND=true`) never call the API. Every request is answered from
`client/src/lib/mock/data.json`, responses recorded from the local demo server (fictional seed data).
Changes made in the demo are accepted but not saved. To refresh the data, run the API with seed data on
port 5099 and run `client/scripts/capture-mock.cjs` (usage is at the top of the file).
