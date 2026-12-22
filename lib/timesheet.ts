import { Platform } from 'react-native';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import { TIMESHEET_MARK, TIMESHEET_WORDMARK } from './timesheetLogo';

// The company's paper TIME SHEET, filled from approved equipment entries.
// One sheet per job + supplier + equipment + vehicle, its days in date order;
// a long run carries on to a second page. Printed (or saved as PDF) from the
// browser; on the phone the file is shared.

const ROWS_PER_PAGE = 31;
// Lunch is assumed to start at noon when a shift runs through it, to split the
// day into the form's AM and PM columns. Said in a note on each sheet.
const BREAK_START = 12 * 60;

export const esc = (v: unknown) =>
  String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

const toMin = (t?: string | null) => {
  if (!t) return null;
  const [h, m] = t.split(':').map(Number);
  return Number.isFinite(h) ? h * 60 + (m || 0) : null;
};
const hhmm = (min: number) => `${String(Math.floor(min / 60) % 24).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
const hrs = (n: number) => (Math.round(n * 100) / 100).toString();
const ddmmyy = (d: string) => (d ? `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(2, 4)}` : '');

type Row = { date: string; amS: string; amF: string; amH: string; pmS: string; pmF: string; pmH: string; total: string; remarks: string; hours: number; trips: number };

function toRow(e: any): Row {
  const trip = e.rental_type === 'TRIP_BASIS';
  const remarks: string[] = [];
  if (e.remarks) remarks.push(e.remarks);
  if (e.fuel_provided && e.fuel_quantity) remarks.push(`Fuel ${e.fuel_quantity} ${e.fuel_unit || ''}`.trim());
  const base = { date: ddmmyy(e.entry_date), amS: '', amF: '', amH: '', pmS: '', pmF: '', pmH: '', hours: 0, trips: 0 };

  if (trip) {
    const n = Number(e.number_of_trips) || 0;
    return { ...base, total: `${n} Trip${n === 1 ? '' : 's'}`, remarks: remarks.join(' · '), trips: n };
  }

  const total = Number(e.working_hours) || 0;
  const s = toMin(e.start_time);
  let f = toMin(e.end_time);
  const brk = Math.round((Number(e.break_hours) || 0) * 60);
  const row: Row = { ...base, total: hrs(total), remarks: '', hours: total };
  if (s != null && f != null) {
    if (f <= s) f += 24 * 60; // night shift past midnight
    if (s < BREAK_START && f > BREAK_START + brk) {
      row.amS = hhmm(s); row.amF = hhmm(BREAK_START); row.amH = hrs((BREAK_START - s) / 60);
      row.pmS = hhmm(BREAK_START + brk); row.pmF = hhmm(f); row.pmH = hrs((f - BREAK_START - brk) / 60);
    } else if (f <= BREAK_START) {
      row.amS = hhmm(s); row.amF = hhmm(f); row.amH = hrs(total);
    } else {
      row.pmS = hhmm(s); row.pmF = hhmm(f); row.pmH = hrs(total);
      if (brk) remarks.unshift(`Break ${hrs(brk / 60)} hr`);
    }
  }
  row.remarks = remarks.join(' · ');
  return row;
}

const uniq = (xs: (string | null | undefined)[]) => [...new Set(xs.map((x) => (x || '').trim()).filter(Boolean))];

export type TimesheetGroup = { key: string; entries: any[] };

export function groupForTimesheet(entries: any[]): TimesheetGroup[] {
  const map = new Map<string, any[]>();
  for (const e of entries) {
    const key = [e.job_id, e.supplier_id, e.equipment_master_id, (e.vehicle_number || '').trim().toUpperCase()].join('|');
    if (!map.has(key)) map.set(key, []);
    map.get(key)!.push(e);
  }
  return [...map.entries()]
    .map(([key, list]) => ({ key, entries: list.sort((a, b) => (a.entry_date < b.entry_date ? -1 : a.entry_date > b.entry_date ? 1 : 0)) }))
    .sort((a, b) => {
      const x = a.entries[0], y = b.entries[0];
      return `${x.jobs?.job_number}${x.suppliers?.supplier_name}${x.equipment_master?.equipment_name}`
        .localeCompare(`${y.jobs?.job_number}${y.suppliers?.supplier_name}${y.equipment_master?.equipment_name}`);
    });
}

function sheet(group: TimesheetGroup, part: any[], page: number, pages: number) {
  const first = group.entries[0];
  const rows = part.map(toRow);
  const allRows = group.entries.map(toRow);
  const isLast = page === pages;
  const totalHours = allRows.reduce((t, r) => t + r.hours, 0);
  const totalTrips = allRows.reduce((t, r) => t + r.trips, 0);
  const amTotal = allRows.reduce((t, r) => t + (Number(r.amH) || 0), 0);
  const pmTotal = allRows.reduce((t, r) => t + (Number(r.pmH) || 0), 0);
  const totalLabel = [totalHours ? `${hrs(totalHours)} Hrs` : '', totalTrips ? `${totalTrips} Trip${totalTrips === 1 ? '' : 's'}` : ''].filter(Boolean).join(' + ');
  const equipment = [first.equipment_master?.equipment_name, first.vehicle_number].filter(Boolean).join(' — ');
  const blanks = Math.max(0, ROWS_PER_PAGE - rows.length);
  const foreman = uniq(group.entries.map((e) => e.foreman_name)).join(', ');
  const engineer = uniq(group.entries.map((e) => e.engineer_name)).join(', ');

  return `
  <section class="sheet">
    <header class="top">
      <div class="brand-en"><i class="wm" role="img" aria-label="Island Tower"></i><span>ELECTROMECHANICAL WORKS LLC</span></div>
      <i class="mark"></i>
      <div class="brand-ar" dir="rtl"><b>بـرج الجـزيـرة</b><span>للأعمال الكهروميكانيكية ش.ذ.م.م.</span></div>
    </header>
    <div class="doc-title"><b>APPROVED TIME SHEET</b><span>Generated from the Island Tower Equipment Tracker app${pages > 1 ? ` · Page ${page} of ${pages}` : ''}</span></div>
    <div class="fields">
      <div class="col">
        <p><span>HIRER:</span><b>${esc(first.suppliers?.supplier_name)}</b></p>
        <p><span>OPERATOR:</span><b></b></p>
        <p><span>EQUIPMENT:</span><b>${esc(equipment)}</b></p>
      </div>
      <div class="col">
        <p><span>LOCATION:</span><b>${esc(uniq(group.entries.map((e) => e.location)).join(', '))}</b></p>
        <p><span>LPO NO.:</span><b></b></p>
        <p><span>JOB NO.:</span><b>${esc(first.jobs?.job_number)}</b></p>
      </div>
    </div>
    <table>
      <colgroup><col class="c-date"><col><col><col class="c-h"><col><col><col class="c-h"><col class="c-t"><col class="c-r"></colgroup>
      <thead>
        <tr><th rowspan="2">DATE</th><th colspan="3">AM</th><th colspan="3">PM</th><th>TOTAL</th><th rowspan="2">REMARKS</th></tr>
        <tr><th>START</th><th>FINISH</th><th>HOURS</th><th>START</th><th>FINISH</th><th>HOURS</th><th>HOURS</th></tr>
      </thead>
      <tbody>
        ${rows.map((r) => `<tr><td>${r.date}</td><td>${r.amS}</td><td>${r.amF}</td><td>${r.amH}</td><td>${r.pmS}</td><td>${r.pmF}</td><td>${r.pmH}</td><td class="t">${esc(r.total)}</td><td class="r">${esc(r.remarks)}</td></tr>`).join('')}
        ${'<tr><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td></tr>'.repeat(blanks)}
      </tbody>
      <tfoot>
        <tr><td colspan="3" class="lbl">TOTAL HOURS</td><td>${isLast && amTotal ? hrs(amTotal) : ''}</td><td colspan="2"></td><td>${isLast && pmTotal ? hrs(pmTotal) : ''}</td><td class="t">${isLast ? esc(totalLabel) : ''}</td><td class="r">${isLast ? `${group.entries.length} day${group.entries.length === 1 ? '' : 's'}` : ''}</td></tr>
      </tfoot>
    </table>
    <div class="signs">
      <div><b></b><span>TIME KEEPER</span></div>
      <div><b>${esc(foreman)}</b><span>FOREMAN</span></div>
      <div><b>${esc(engineer)}</b><span>ENGINEER</span></div>
    </div>
    <p class="note">From approved entries in the Island Tower Equipment Tracker app. Where a shift runs through midday, the break is taken from 12:00 to split AM and PM.</p>
    <footer>
      <div>P.O. BOX 18795 Dubai - United Arab Emirates<br>Tel.: 04-2573677, Fax: 04-2575536<br>e-mail: info@islandtoweruae.ae<br>www.islandtoweruae.ae</div>
      <div dir="rtl">ص.ب: ١٨٧٩٥ ، دبي، الامارات العربية المتحدة<br>هاتف: ٢٥٧٣٦٧٧ - ٠٤<br>فاكس: ٢٥٧٥٥٣٦ - ٠٤</div>
    </footer>
  </section>`;
}

export function buildTimesheetHTML(entries: any[], opts: { title?: string; autoPrint?: boolean } = {}) {
  const groups = groupForTimesheet(entries);
  const body = groups.map((g) => {
    const pages = Math.max(1, Math.ceil(g.entries.length / ROWS_PER_PAGE));
    return Array.from({ length: pages }, (_, i) => sheet(g, g.entries.slice(i * ROWS_PER_PAGE, (i + 1) * ROWS_PER_PAGE), i + 1, pages)).join('');
  }).join('');

  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(opts.title || 'Approved Time Sheets')}</title>
<style>
  /* Zero page margin leaves the browser no room for its own title/date/URL header and footer. */
  @page { size: A4; margin: 0; }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body { font-family: Arial, Helvetica, sans-serif; color: #111; background: #e5e7eb; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .sheet { position: relative; width: 190mm; min-height: 277mm; margin: 16px auto; padding: 6mm 8mm 5mm; background: #fff; box-shadow: 0 1px 8px rgba(0,0,0,.15); display: flex; flex-direction: column; page-break-after: always; break-after: page; }
  .sheet:last-child { page-break-after: auto; break-after: auto; }
  .top { display: grid; grid-template-columns: 1fr auto 1fr; align-items: start; gap: 6mm; }
  .wm { display: block; width: 58mm; height: 7.1mm; background: url(${TIMESHEET_WORDMARK}) left center / contain no-repeat; }
  .brand-en span { display: block; font-size: 10.2pt; letter-spacing: .02em; margin-top: 1mm; color: #333; }
  .mark { display: block; width: 17mm; height: 20mm; background: url(${TIMESHEET_MARK}) center / contain no-repeat; }
  .brand-ar { text-align: right; }
  .brand-ar b { display: block; font-size: 20pt; font-weight: 800; }
  .brand-ar span { display: block; font-size: 10pt; margin-top: 1mm; }
  .doc-title { text-align: center; margin-top: 3mm; }
  .doc-title b { display: block; font-size: 12pt; letter-spacing: .08em; color: #1e3a8a; }
  .doc-title span { display: block; font-size: 7pt; color: #64748b; margin-top: .6mm; }
  .fields { display: grid; grid-template-columns: 1.25fr 1fr; gap: 8mm; margin: 4mm 0 3mm; }
  .fields p { display: flex; align-items: baseline; gap: 2mm; margin-bottom: 1.2mm; font-size: 8.5pt; font-weight: bold; }
  .fields span { white-space: nowrap; }
  .fields b { flex: 1; min-height: 5mm; border-bottom: 1px solid #111; font-weight: normal; font-size: 10pt; color: #1d3fa0; padding: 0 1mm; }
  table { width: 100%; border-collapse: collapse; table-layout: fixed; font-size: 8.5pt; }
  .c-date { width: 15mm; } .c-h { width: 13mm; } .c-t { width: 17mm; } .c-r { width: 38mm; }
  th { border: 1.3px solid #111; font-size: 8pt; padding: .7mm .5mm; }
  td { border-left: 1.3px solid #111; border-right: 1.3px solid #111; border-bottom: 1px solid #999; height: 4.75mm; text-align: center; color: #1d3fa0; padding: 0 .8mm; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  td.t { font-weight: bold; }
  td.r { text-align: left; font-size: 7.5pt; }
  tbody tr:last-child td { border-bottom: 1.3px solid #111; }
  tfoot td { border: 1.3px solid #111; height: 7mm; font-weight: bold; }
  tfoot td.lbl { color: #111; font-size: 8.5pt; }
  .signs { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10mm; margin-top: 9mm; }
  .signs b { display: block; min-height: 5mm; border-bottom: 1px solid #111; text-align: center; color: #1d3fa0; font-weight: normal; font-size: 10pt; }
  .signs span { display: block; text-align: center; font-size: 8.5pt; font-weight: bold; margin-top: 1.5mm; }
  .note { margin-top: 2.5mm; font-size: 6.5pt; color: #777; }
  footer { margin-top: auto; padding-top: 3mm; border-top: 1px solid #111; display: flex; justify-content: space-between; font-size: 7.5pt; font-weight: bold; line-height: 1.45; }
  @media print { body { background: none; } .sheet { margin: 0; box-shadow: none; width: 210mm; height: 297mm; min-height: 0; overflow: hidden; padding: 16mm 18mm 15mm; } }
  @media screen and (max-width: 720px) { .sheet { zoom: .5; } }
</style></head><body>
${body || '<p style="padding:40px;text-align:center;font-size:14px">No approved entries in this filter.</p>'}
${opts.autoPrint ? '<script>window.addEventListener("load",function(){setTimeout(function(){window.print()},300)})</script>' : ''}
</body></html>`;
}

// Web: opens the page in a new tab with the print dialog (Save as PDF).
// Phone: shares it as an HTML file that opens and prints anywhere.
export async function exportPrintable(build: (autoPrint: boolean) => string, fileName: string, dialogTitle: string) {
  if (Platform.OS === 'web') {
    const url = URL.createObjectURL(new Blob([build(true)], { type: 'text/html;charset=utf-8' }));
    const win = window.open(url, '_blank');
    if (!win) {
      const a = document.createElement('a');
      a.href = url; a.download = `${fileName}.html`;
      document.body.appendChild(a); a.click(); document.body.removeChild(a);
    }
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    return;
  }
  const uri = `${FileSystem.documentDirectory}${fileName}.html`;
  await FileSystem.writeAsStringAsync(uri, build(false), { encoding: FileSystem.EncodingType.UTF8 });
  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(uri, { mimeType: 'text/html', dialogTitle });
  } else {
    throw new Error('Sharing is not available on this device');
  }
}

export function exportTimesheets(entries: any[], fileName: string) {
  return exportPrintable((autoPrint) => buildTimesheetHTML(entries, { title: fileName, autoPrint }), fileName, 'Export Time Sheets');
}
