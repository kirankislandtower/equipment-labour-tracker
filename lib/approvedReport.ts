import { TIMESHEET_MARK, TIMESHEET_WORDMARK } from './timesheetLogo';
import { esc, exportPrintable } from './timesheet';

// Printable "Equipment Approved Report" (A4 portrait, small letterhead on every page). Laid out to read the same way every
// time: each job is a heading once, each machine type (supplier + equipment)
// under it is a one-line bar, and every table has the same fixed columns in the
// same order. Status and invoice status are left out on purpose.

const BASIS: Record<string, string> = { HOURLY: 'Hourly', DAILY: 'Daily', WEEKLY: 'Weekly', MONTHLY: 'Monthly', TRIP_BASIS: 'Trip Basis' };
const num = (n: number) => (Math.round(n * 100) / 100).toString();
const dmy = (d?: string) => (d ? `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}` : '');
const hm = (t?: string | null) => (t ? t.slice(0, 5) : '');
const uniq = (xs: (string | null | undefined)[]) => [...new Set(xs.map((x) => (x || '').trim()).filter(Boolean))];
const isTrip = (e: any) => e.rental_type === 'TRIP_BASIS';

const fuel = (e: any) => (e.fuel_provided ? (e.fuel_quantity ? `${e.fuel_quantity} ${e.fuel_unit || ''}`.trim() : 'Yes') : 'No');
const fuelRejected = (e: any) => e.fuel_approval_status === 'REJECTED';

// Store's decision on the fuel (fuel-approvals screen). Older entries made
// before fuel approval existed have no status, so they show blank.
function fuelApproval(e: any) {
  if (!e.fuel_provided || !e.fuel_approval_status) return '';
  // Day/month only: the row's own date already gives the year, and it keeps the cell on one line.
  const on = e.fuel_approved_at ? ` · ${dmy(new Date(e.fuel_approved_at).toISOString().slice(0, 10)).slice(0, 5)}` : '';
  // Fuel from before the approval step was marked approved with no name.
  if (e.fuel_approval_status === 'APPROVED') return `<span class="ok">✓ ${e.fuel_approved_by ? esc(e.fuel_approved_by) + on : 'Approved'}</span>`;
  if (e.fuel_approval_status === 'REJECTED') return `<span class="no">✗ Rejected · ${esc(e.fuel_approved_by || 'Store')}${on}</span>`;
  return '<span class="wait">Pending</span>';
}

// The same columns, in the same order, in every table.
const COLUMNS: { head: string; cls?: string; cell: (e: any) => string }[] = [
  { head: 'Date', cls: 'd', cell: (e) => dmy(e.entry_date) },
  { head: 'Vehicle No.', cell: (e) => esc(e.vehicle_number) },
  { head: 'Foreman', cell: (e) => esc(e.foreman_name) },
  { head: 'Engineer', cell: (e) => esc(e.engineer_name) },
  { head: 'Sheet No.', cell: (e) => esc(e.supplier_timesheet_number) },
  { head: 'Time', cls: 'n', cell: (e) => (!isTrip(e) && e.start_time && e.end_time ? `${hm(e.start_time)} – ${hm(e.end_time)}` : '') },
  { head: 'Break', cls: 'n', cell: (e) => (!isTrip(e) && Number(e.break_hours) ? `${num(Number(e.break_hours))} hr` : '') },
  { head: 'Hours / Trips', cls: 'n b', cell: (e) => (isTrip(e) ? `${esc(e.number_of_trips ?? 0)} trip${Number(e.number_of_trips) === 1 ? '' : 's'}` : num(Number(e.working_hours) || 0)) },
  { head: 'Fuel', cls: 'n', cell: (e) => (fuelRejected(e) ? `<s>${esc(fuel(e))}</s>` : esc(fuel(e))) },
  { head: 'Fuel Approved By', cell: fuelApproval },
  { head: 'Remarks', cls: 'r', cell: (e) => esc(e.remarks) },
];

const byDate = (a: any, b: any) =>
  a.entry_date !== b.entry_date ? (a.entry_date < b.entry_date ? -1 : 1) : (a.vehicle_number || '').localeCompare(b.vehicle_number || '');

// Job -> machine types (supplier + equipment) -> days in date order.
function groupForReport(entries: any[]) {
  const jobs = new Map<string, Map<string, any[]>>();
  for (const e of entries) {
    const jobKey = String(e.job_id ?? '');
    const machineKey = `${e.supplier_id}|${e.equipment_master_id}`;
    if (!jobs.has(jobKey)) jobs.set(jobKey, new Map());
    const machines = jobs.get(jobKey)!;
    if (!machines.has(machineKey)) machines.set(machineKey, []);
    machines.get(machineKey)!.push(e);
  }
  const machineLabel = (e: any) => `${e.equipment_master?.equipment_name || ''}|${e.suppliers?.supplier_name || ''}`;
  return [...jobs.values()]
    .map((machines) => [...machines.values()].map((list) => list.sort(byDate)).sort((a, b) => machineLabel(a[0]).localeCompare(machineLabel(b[0]))))
    .sort((a, b) => String(a[0][0].jobs?.job_number || '').localeCompare(String(b[0][0].jobs?.job_number || '')));
}

function machineBlock(entries: any[]) {
  const first = entries[0];
  const totalHours = entries.reduce((t, e) => t + (isTrip(e) ? 0 : Number(e.working_hours) || 0), 0);
  const totalTrips = entries.reduce((t, e) => t + (isTrip(e) ? Number(e.number_of_trips) || 0 : 0), 0);
  const fuelByUnit = new Map<string, number>();
  for (const e of entries) {
    if (e.fuel_provided && Number(e.fuel_quantity) && !fuelRejected(e)) {
      const u = e.fuel_unit || '';
      fuelByUnit.set(u, (fuelByUnit.get(u) || 0) + Number(e.fuel_quantity));
    }
  }
  const totals: Record<string, string> = {
    'Date': 'Total',
    'Hours / Trips': [totalHours ? `${num(totalHours)} hrs` : '', totalTrips ? `${totalTrips} trip${totalTrips === 1 ? '' : 's'}` : ''].filter(Boolean).join(' + ') || '0',
    'Fuel': [...fuelByUnit].map(([u, q]) => `${num(q)} ${u}`.trim()).join(', '),
  };

  const approvers = uniq(entries.map((e) => e.approved_by));
  const invoices = uniq(entries.map((e) => e.invoice_number));
  const facts = [
    esc(first.suppliers?.supplier_name),
    esc(uniq(entries.map((e) => BASIS[e.rental_type] || e.rental_type)).join(', ')),
    esc(uniq(entries.map((e) => e.location)).join(', ')),
    `${entries.length} day${entries.length === 1 ? '' : 's'}`,
    approvers.length ? `Approved by ${esc(approvers.join(', '))}` : '',
    invoices.length ? `Invoice ${esc(invoices.join(', '))}` : '',
  ].filter(Boolean);

  return `
    <section class="machine">
      <div class="bar"><b>${esc(first.equipment_master?.equipment_name)}</b>${facts.map((f) => `<span>${f}</span>`).join('')}</div>
      <table>
        <colgroup><col style="width:8.5%"><col style="width:7%"><col style="width:10.5%"><col style="width:9.5%"><col style="width:6.5%"><col style="width:10%"><col style="width:6%"><col style="width:6.5%"><col style="width:8.5%"><col style="width:14%"><col></colgroup>
        <thead><tr>${COLUMNS.map((c) => `<th>${c.head}</th>`).join('')}</tr></thead>
        <tbody>
          ${entries.map((e) => `<tr>${COLUMNS.map((c) => `<td class="${c.cls || ''}">${c.cell(e)}</td>`).join('')}</tr>`).join('')}
          <tr class="total">${COLUMNS.map((c) => `<td class="${c.cls || ''}">${esc(totals[c.head] || '')}</td>`).join('')}</tr>
        </tbody>
      </table>
    </section>`;
}

function jobSection(machines: any[][]) {
  const job = machines[0][0].jobs || {};
  return `
  <section class="job">
    <h2><span>JOB ${esc(job.job_number)}</span>${esc(job.job_name)}</h2>
    ${machines.map(machineBlock).join('')}
  </section>`;
}

export function buildApprovedReportHTML(
  entries: any[],
  opts: { title?: string; from?: string; to?: string; jobLabel?: string; autoPrint?: boolean } = {}
) {
  const groups = groupForReport(entries);
  const now = new Date();
  const generated = `${dmy(now.toISOString().slice(0, 10))} ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  const machineCount = groups.reduce((t, machines) => t + machines.length, 0);
  const allHours = entries.reduce((t, e) => t + (isTrip(e) ? 0 : Number(e.working_hours) || 0), 0);
  const allTrips = entries.reduce((t, e) => t + (isTrip(e) ? Number(e.number_of_trips) || 0 : 0), 0);
  const allFuel = new Map<string, number>();
  for (const e of entries) {
    if (e.fuel_provided && Number(e.fuel_quantity) && !fuelRejected(e)) allFuel.set(e.fuel_unit || '', (allFuel.get(e.fuel_unit || '') || 0) + Number(e.fuel_quantity));
  }
  const stats: [string, string][] = [
    ['Machines', String(machineCount)],
    ['Approved entries', String(entries.length)],
    ['Total hours', allHours ? num(allHours) : ''],
    ['Total trips', allTrips ? String(allTrips) : ''],
    ['Fuel', [...allFuel].map(([u, q]) => `${num(q)} ${u}`.trim()).join(', ')],
  ].filter(([, v]) => v) as [string, string][];
  const period = opts.from || opts.to ? `${dmy(opts.from) || '…'} to ${dmy(opts.to) || '…'}` : 'All dates';

  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(opts.title || 'Equipment Approved Report')}</title>
<style>
  /* A4 portrait. Zero page margin leaves the browser no room for its own
     title/date/URL header and footer; .page-wrap gives each page its margin
     back, and its <thead> repeats the small letterhead at the top of every page. */
  @page { size: A4; margin: 0; }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html { background: #e5e7eb; }
  /* On screen: an A4-wide sheet of paper on grey, so it looks like the printout. */
  body { font-family: Arial, Helvetica, sans-serif; color: #0f172a; background: #fff; -webkit-print-color-adjust: exact; print-color-adjust: exact;
         width: 210mm; min-height: 297mm; margin: 16px auto; padding: 0 10mm 8mm; box-shadow: 0 2px 12px rgba(0,0,0,.18); }
  @media screen and (max-width: 820px) { body { zoom: .48; } }
  @media print { html { background: none; } body { width: auto; min-height: 0; margin: 0; padding: 0 10mm; box-shadow: none; } }
  .page-wrap { width: 100%; border-collapse: collapse; font-size: inherit; }
  .page-wrap > thead { display: table-header-group; }
  .page-wrap > tfoot { display: none; }
  @media print { .page-wrap > tfoot { display: table-footer-group; } }
  .page-wrap > tbody > tr > td, .page-wrap > thead > tr > td, .page-wrap > tfoot > tr > td { padding: 0; border: none; background: none !important; }
  .page-foot { display: flex; justify-content: space-between; align-items: flex-end; height: 11mm; padding-bottom: 4mm; font-size: 7pt; color: #64748b; }

  /* Small letterhead */
  .lh { padding-top: 7mm; }
  .lh-row { display: flex; align-items: center; gap: 2.5mm; }
  .mark { width: 8mm; height: 9.5mm; background: url(${TIMESHEET_MARK}) center / contain no-repeat; flex: none; }
  .wm { display: block; width: 34mm; height: 4.2mm; background: url(${TIMESHEET_WORDMARK}) left center / contain no-repeat; }
  .en span { display: block; font-size: 6.3pt; letter-spacing: .03em; color: #333; margin-top: .6mm; }
  .contact { display: flex; justify-content: space-between; margin-top: 2mm; padding-top: 1.2mm; border-top: 2px solid #d61f26; box-shadow: inset 0 1px 0 #fff; font-size: 6.3pt; color: #64748b; letter-spacing: .02em; }
  .rule-navy { height: 0; border-top: .6px solid #1e3a8a; margin-top: .6mm; }
  .lh-gap { height: 4mm; }

  .title { display: flex; justify-content: space-between; align-items: flex-end; gap: 6mm; margin-bottom: 3.5mm; }
  .title h1 { font-size: 14pt; letter-spacing: .06em; color: #1e3a8a; }
  .title h1::after { content: ''; display: block; width: 14mm; height: 1mm; background: #d61f26; margin-top: 1.2mm; border-radius: .5mm; }
  .title p { font-size: 7pt; color: #64748b; margin-top: 1.2mm; }
  .meta { text-align: right; font-size: 7.5pt; color: #334155; line-height: 1.5; }
  .meta b { color: #0f172a; }
  .stats { display: grid; grid-template-columns: repeat(5, 1fr); gap: 2mm; margin-bottom: 5mm; }
  .stat { border: 1px solid #dbe3f4; border-radius: 1.5mm; padding: 2mm 2.5mm; background: #f8faff; }
  .stat dt { font-size: 6pt; text-transform: uppercase; letter-spacing: .06em; color: #64748b; }
  .stat dd { font-size: 11pt; font-weight: bold; color: #1e3a8a; margin-top: .6mm; }

  .job { margin-bottom: 5mm; }
  .job h2 { font-size: 8.5pt; color: #0f172a; padding: 1.5mm 0; border-bottom: 1.2px solid #0f172a; margin-bottom: 2.5mm; break-after: avoid; }
  .job h2 span { display: inline-block; background: #0f172a; color: #fff; padding: .5mm 2mm; border-radius: 1mm; margin-right: 2.5mm; font-size: 7.5pt; }
  .machine { margin-bottom: 4mm; }
  .bar { display: flex; flex-wrap: wrap; align-items: baseline; gap: .8mm 0; background: #fff; border: 1px solid #dbe3f4; border-bottom: none; border-left: 3px solid #d61f26; border-radius: 1.5mm 1.5mm 0 0; padding: 1.8mm 2.5mm; font-size: 7.3pt; color: #475569; break-after: avoid; break-inside: avoid; }
  .bar b { font-size: 8.5pt; color: #1e3a8a; margin-right: 2.5mm; letter-spacing: .02em; }
  .bar span + span::before { content: "·"; margin: 0 1.6mm; color: #94a3b8; }
  table { width: 100%; border-collapse: collapse; font-size: 7pt; table-layout: fixed; }
  thead { display: table-header-group; }
  th { overflow-wrap: normal; background: #1e3a8a; color: #fff; text-align: left; padding: 1.3mm 1.1mm; font-size: 6.1pt; font-weight: bold; text-transform: uppercase; letter-spacing: .04em; vertical-align: bottom; }
  td { padding: 1.1mm 1.1mm; border-bottom: 1px solid #e2e8f0; vertical-align: top; overflow-wrap: anywhere; }
  tbody tr:nth-child(even) td { background: #f6f8fc; }
  tr { break-inside: avoid; }
  td.d { white-space: nowrap; font-weight: bold; }
  td.n { white-space: nowrap; }
  td.b { font-weight: bold; }
  td s { color: #94a3b8; }
  td.r { color: #334155; }
  .ok { color: #15803d; font-weight: bold; } .no { color: #b91c1c; font-weight: bold; } .wait { color: #b45309; font-weight: bold; }
  /* A plain last row, not <tfoot>, so it prints once at the end instead of on every page. */
  tr.total td { font-weight: bold; color: #1e3a8a; border-top: 1.2px solid #1e3a8a; border-bottom: 1.2px solid #1e3a8a; background: #eef3ff !important; }
  .empty { padding: 40px; text-align: center; color: #64748b; }
</style></head><body>
<table class="page-wrap">
<thead><tr><td>
  <header class="lh">
    <div class="lh-row">
      <i class="mark"></i>
      <div class="en"><i class="wm" role="img" aria-label="Island Tower"></i><span>ELECTROMECHANICAL WORKS LLC</span></div>
    </div>
    <div class="contact"><span>P.O. Box 18795, Dubai - United Arab Emirates</span><span>info@islandtoweruae.ae</span><span>www.islandtoweruae.ae</span></div>
  </header>
  <div class="lh-gap"></div>
</td></tr></thead>
<tfoot><tr><td><div class="page-foot"><span>Island Tower Equipment Tracker · Equipment Approved Report</span><span>Generated ${generated}</span></div></td></tr></tfoot>
<tbody><tr><td>
  <div class="title">
    <div><h1>EQUIPMENT APPROVED REPORT</h1><p>Generated from the Island Tower Equipment Tracker app</p></div>
    <div class="meta">
      Period: <b>${esc(period)}</b><br>
      ${opts.jobLabel ? `Job: <b>${esc(opts.jobLabel)}</b><br>` : ''}
      Generated: <b>${generated}</b>
    </div>
  </div>
  ${entries.length ? `<dl class="stats" style="grid-template-columns: repeat(${stats.length}, 1fr)">${stats.map(([k, v]) => `<div class="stat"><dt>${k}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>` : ''}
  ${groups.length ? groups.map(jobSection).join('') : '<p class="empty">No approved entries in this filter.</p>'}
</td></tr></tbody></table>
${opts.autoPrint ? '<script>window.addEventListener("load",function(){setTimeout(function(){window.print()},300)})</script>' : ''}
</body></html>`;
}

export function exportApprovedReport(entries: any[], fileName: string, opts: { from?: string; to?: string; jobLabel?: string }) {
  return exportPrintable(
    (autoPrint) => buildApprovedReportHTML(entries, { ...opts, title: fileName, autoPrint }),
    fileName,
    'Export Equipment Approved Report'
  );
}
