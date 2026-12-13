// Records GET responses from the local demo API (fictional seed data) into client/src/lib/mock/data.json.
// Usage (API running on :5099 with seed data): CAP_LOGIN='login|password' node client/scripts/capture-mock.cjs client/src/lib/mock/data.json
const fs = require('fs');
const BASE = 'http://localhost:5099';
const OUT = process.argv[2];
const [login, password] = (process.env.CAP_LOGIN || '').split('|');
const data = {};
let token;
async function get(url) {
  if (url in data) return data[url];
  const r = await fetch(BASE + url, { headers: { Authorization: 'Bearer ' + token, Accept: 'application/json' } });
  if (!r.ok || !(r.headers.get('content-type') || '').includes('json')) { console.log('skip', r.status, url); return null; }
  const j = await r.json(); data[url] = j; return j;
}
function ids(j, n = 6) {
  const arr = Array.isArray(j) ? j : j && typeof j === 'object' ? Object.values(j).find((v) => Array.isArray(v) && v.length && typeof v[0] === 'object') : null;
  return (arr || []).map((x) => x.id).filter((x) => x != null).slice(0, n);
}
(async () => {
  const lr = await fetch(BASE + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: login, password }) });
  token = (await lr.json()).accessToken;
  const today = '2026-12-13', y = 2026, m = 12;
  const simple = `/api/public/branding /api/approvals/summary /api/notifications /api/employees/lookup /api/employees/me /api/dashboard /api/dashboard/team
/api/attendance/today /api/attendance/month?year=${y}&month=${m} /api/attendance/month?year=${y}&month=11 /api/departments /api/designations /api/attendance/board?date=${today} /api/attendance/board?date=2026-12-11
/api/timesheets/week?start=2026-12-07 /api/timesheets/week?start=2026-11-30 /api/timesheets/history /api/timesheets/approvals?status=Pending /api/timesheets/approvals?status=Approved /api/projects /api/projects?all=true
/api/leave/balances /api/leave/requests?year=${y} /api/leave/types /api/leave/approvals?status=Pending /api/leave/approvals?status=Approved /api/leave/calendar?year=${y}&month=${m}
/api/permissions/mine?year=${y}&month=${m} /api/permissions/approvals?status=Pending /api/permissions/approvals?status=Approved
/api/employees?sort=name&page=1&pageSize=24 /api/employees?sort=name&page=2&pageSize=24 /api/employees?sort=name&page=3&pageSize=24 /api/employees/org-chart /api/reports/hr /api/holidays /api/announcements /api/announcements?take=100 /api/audit
/api/access/users /api/access/summary /api/access/logins /api/branding/companies /api/branding/festivals?year=${y} /api/branding/festivals?year=2027
/api/payroll/overview /api/payroll/runs /api/payroll/salaries?search= /api/payroll/cost?year=${y}&month=11 /api/payroll/cost?year=${y}&month=10 /api/payroll/grades /api/payroll/revisions /api/payroll/profiles?search=&missingOnly=false
/api/payroll/scorecards?year=${y}&month=${m} /api/payroll/scorecards?year=${y}&month=11 /api/payroll/my/payslips /api/payroll/my/profile /api/payroll/my/salary
/api/attendance-requests/meta /api/attendance-requests/mine?year=${y}&month=${m} /api/attendance-requests/approvals?status=Pending /api/attendance-requests/approvals?status=Approved
/api/shifts /api/shifts/roster?year=${y}&month=${m} /api/shifts/assignments /api/shifts/week-offs
/api/attendance-tools/no-out-punch?from=2026-10-29&to=2026-12-12 /api/attendance-tools/missing-leave?from=2026-10-29&to=2026-12-12 /api/attendance-tools/late-days?from=2026-10-29&to=2026-12-12 /api/attendance-tools/waivers
/api/documents /api/documents/matrix /api/documents/types /api/documents/types?all=true /api/documents/id-cards /api/bgv/types /api/bgv/checks
/api/recruitment/dashboard /api/recruitment/candidates /api/recruitment/openings /api/recruitment/interviews /api/recruitment/interviews/mine
/api/helpdesk/tickets?scope=mine&pageSize=200 /api/helpdesk/tickets?scope=assigned&pageSize=200 /api/helpdesk/tickets?scope=all&status=active&page=1&pageSize=25 /api/helpdesk/tickets?scope=all&page=1&pageSize=25 /api/helpdesk/stats?days=60 /api/helpdesk/agents /api/helpdesk/catalog
/api/incidents?page=1&pageSize=12 /api/tasks?hideClosed=true /api/tasks /api/tasks/my-day /api/tasks/dashboard?days=90 /api/tasks/dashboard?days=30 /api/meetings
/api/reviews/week?weekStart=2026-12-07 /api/reviews/trend?weeks=8 /api/reviews/mine
/api/support/meta /api/support/dashboard /api/support/items?page=1&pageSize=20 /api/support/items/lookup /api/support/levels /api/support/monitoring?from=2026-11-14&to=${today}
/api/releases /api/releases/versions /api/support/meetings?from=2026-12-07&to=${today} /api/support/meetings?from=${today}&to=${today} /api/support/meetings /api/support/demos
/api/support/health/heatmap?days=30 /api/support/health/items /api/support/health/items?all=true`.split(/\s+/).filter(Boolean);
  for (const u of simple) await get(u);
  const range = 'from=2026-12-01&to=2026-12-13';
  for (const r of ['inout', 'attendance', 'timesheet', 'leave', 'permission']) await get(`/api/report-center/${r}?${range}`);
  await get(`/api/report-center/timesheet?${range}&view=employee`); await get(`/api/report-center/timesheet?${range}&view=project`); await get(`/api/report-center/leave?${range}&view=balance`);
  for (const r of ['monthly', 'late', 'early', 'below', 'overtime', 'lop', 'service', 'birthdays', 'late-coming', 'early-going', 'below-hours', 'late-sitting'])
    await get(`/api/attendance-reports/${r}?from=2026-12-01&to=2026-12-31`);
  for (const p of ids(data['/api/projects?all=true'] ?? data['/api/projects'], 4)) await get(`/api/support/health/day?projectId=${p}&date=${today}`);
  const emp = [...ids(data['/api/employees?sort=name&page=1&pageSize=24'], 24), ...ids(data['/api/employees?sort=name&page=2&pageSize=24'], 24)];
  const me = data['/api/employees/me']?.id; if (me) emp.unshift(me);
  for (const e of emp) { await get(`/api/employees/${e}`); await get(`/api/employees/${e}/team`); }
  for (const e of emp.slice(0, 10)) { await get(`/api/payroll/employees/${e}/salary`); await get(`/api/payroll/profiles/${e}`); await get(`/api/bgv/employees/${e}`); await get(`/api/documents?employeeId=${e}`); }
  for (const r of ids(data['/api/payroll/runs'], 4)) { await get(`/api/payroll/runs/${r}`); await get(`/api/payroll/runs/${r}/attendance`); const ps = await get(`/api/payroll/runs/${r}/payslips`); await get(`/api/payroll/runs/${r}/variables`); for (const p of ids(ps, 3)) await get(`/api/payroll/payslips/${p}`); }
  for (const p of ids(data['/api/payroll/my/payslips'], 3)) await get(`/api/payroll/my/payslips/${p}/view`);
  const detail = [['/api/helpdesk/tickets?scope=all&page=1&pageSize=25', '/api/helpdesk/tickets/'], ['/api/helpdesk/tickets?scope=mine&pageSize=200', '/api/helpdesk/tickets/'], ['/api/incidents?page=1&pageSize=12', '/api/incidents/'],
    ['/api/tasks?hideClosed=true', '/api/tasks/'], ['/api/meetings', '/api/meetings/'], ['/api/support/items?page=1&pageSize=20', '/api/support/items/'], ['/api/releases', '/api/releases/'],
    ['/api/recruitment/candidates', '/api/recruitment/candidates/'], ['/api/support/demos', '/api/support/demos/'], ['/api/support/meetings', '/api/support/meetings/'], ['/api/timesheets/history', '/api/timesheets/']];
  for (const [list, pre] of detail) for (const i of ids(data[list], 12)) await get(pre + i);
  // Keep the bundle small: trim very long report row lists.
  for (const [k, v] of Object.entries(data)) if (v && Array.isArray(v.rows) && v.rows.length > 400) v.rows = v.rows.slice(0, 400);
  fs.writeFileSync(OUT, JSON.stringify(data));
  console.log('urls', Object.keys(data).length, 'bytes', fs.statSync(OUT).size);
})();
