// Excel (.xlsx) export and import. exceljs is loaded on demand so it does not
// slow down the first page load.
//
// Column spec: { key, label, type?: 'text'|'number'|'money'|'date', width?, required?, options?, example?, aliases? }

const loadExcel = () => import('exceljs').then((m) => m.default || m);

function download(buffer, filename) {
  const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename.endsWith('.xlsx') ? filename : `${filename}.xlsx`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

const toDate = (v) => {
  if (!v) return null;
  const d = v instanceof Date ? v : new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
};

function addSheet(wb, name, columns, rows, { title, note } = {}) {
  const ws = wb.addWorksheet((name || 'Sheet1').slice(0, 31).replace(/[\\/?*[\]:]/g, ' '));
  let r = 1;
  if (title) {
    ws.getCell(r, 1).value = title;
    ws.getCell(r, 1).font = { bold: true, size: 14 };
    r += 1;
    if (note) { ws.getCell(r, 1).value = note; ws.getCell(r, 1).font = { italic: true, color: { argb: 'FF6B7280' } }; r += 1; }
    r += 1;
  }
  const headerRow = ws.getRow(r);
  columns.forEach((c, i) => {
    const cell = headerRow.getCell(i + 1);
    cell.value = c.required ? `${c.label} *` : c.label;
    cell.font = { bold: true, color: { argb: 'FF3A2700' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFBE7B4' } };
    cell.border = { bottom: { style: 'thin', color: { argb: 'FFD9C79A' } } };
    ws.getColumn(i + 1).width = c.width || Math.min(40, Math.max(12, c.label.length + 4));
  });
  const headerIdx = r;
  for (const row of rows) {
    r += 1;
    const xr = ws.getRow(r);
    columns.forEach((c, i) => {
      let v = typeof c.value === 'function' ? c.value(row) : row[c.key];
      if (c.type === 'number' || c.type === 'money') v = v === '' || v == null ? null : Number(v);
      else if (c.type === 'date') v = toDate(v);
      else if (v != null && typeof v === 'object') v = JSON.stringify(v);
      const cell = xr.getCell(i + 1);
      cell.value = v ?? null;
      if (c.type === 'money') cell.numFmt = '#,##0.00';
      if (c.type === 'date') cell.numFmt = 'dd-mm-yyyy';
    });
  }
  ws.views = [{ state: 'frozen', ySplit: headerIdx }];
  if (rows.length) ws.autoFilter = { from: { row: headerIdx, column: 1 }, to: { row: headerIdx, column: columns.length } };
  return ws;
}

/** Download rows as an .xlsx file. */
export async function exportXlsx(filename, columns, rows, opts = {}) {
  const ExcelJS = await loadExcel();
  const wb = new ExcelJS.Workbook();
  wb.creator = 'reyOne';
  addSheet(wb, opts.sheet || 'Data', columns, rows, opts);
  download(await wb.xlsx.writeBuffer(), filename);
}

/** Blank import template with an example row and a "How to fill" sheet. */
export async function templateXlsx(filename, columns, howTo = []) {
  const ExcelJS = await loadExcel();
  const wb = new ExcelJS.Workbook();
  const example = Object.fromEntries(columns.map((c) => [c.key, c.example ?? '']));
  addSheet(wb, 'Import', columns, [example]);
  const help = wb.addWorksheet('How to fill');
  help.getColumn(1).width = 26; help.getColumn(2).width = 80;
  help.addRow(['Column', 'What to enter']).font = { bold: true };
  for (const c of columns) {
    help.addRow([c.label, [c.required ? 'Required.' : 'Optional.', c.hint, c.options ? `One of: ${c.options.join(', ')}` : null, c.type === 'date' ? 'Date, e.g. 25-12-2026' : null].filter(Boolean).join(' ')]);
  }
  for (const line of howTo) help.addRow(['', line]);
  help.addRow([]);
  help.addRow(['', 'Delete the example row before importing. Keep the first row as the column headings.']);
  download(await wb.xlsx.writeBuffer(), filename);
}

const norm = (s) => String(s ?? '').toLowerCase().replace(/\*/g, '').replace(/[^a-z0-9]/g, '');

function cellText(v) {
  if (v == null) return '';
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === 'object') {
    if (v.text) return String(v.text);
    if (v.result != null) return cellText(v.result);
    if (v.richText) return v.richText.map((t) => t.text).join('');
    if (v.hyperlink) return String(v.text || v.hyperlink);
  }
  return String(v).trim();
}

function parseCsv(text) {
  const rows = [];
  let row = []; let cur = ''; let q = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (q) {
      if (ch === '"' && text[i + 1] === '"') { cur += '"'; i += 1; } else if (ch === '"') q = false; else cur += ch;
    } else if (ch === '"') q = true;
    else if (ch === ',') { row.push(cur); cur = ''; } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i += 1;
      row.push(cur); rows.push(row); row = []; cur = '';
    } else cur += ch;
  }
  if (cur || row.length) { row.push(cur); rows.push(row); }
  return rows.filter((r) => r.some((c) => String(c).trim() !== ''));
}

/** Raw grid (array of rows) of the first non-empty sheet, or a CSV. */
export async function readGrid(file) {
  if (/\.csv$/i.test(file.name)) return parseCsv(await file.text());
  const ExcelJS = await loadExcel();
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await file.arrayBuffer());
  const ws = wb.worksheets.find((w) => w.rowCount > 0) || wb.worksheets[0];
  if (!ws) return [];
  const grid = [];
  ws.eachRow({ includeEmpty: false }, (row) => {
    const vals = [];
    row.eachCell({ includeEmpty: true }, (cell, col) => { vals[col - 1] = cellText(cell.value); });
    grid.push(Array.from(vals, (v) => v ?? ''));
  });
  return grid;
}

/**
 * Read the first sheet (or a CSV) and map columns to `columns` by heading
 * (label, key or alias, case/space-insensitive). Returns { rows, unknown, missing }.
 */
export async function readSheet(file, columns) {
  let grid;
  if (/\.csv$/i.test(file.name)) {
    grid = parseCsv(await file.text());
  } else {
    const ExcelJS = await loadExcel();
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(await file.arrayBuffer());
    const ws = wb.worksheets.find((w) => w.rowCount > 0) || wb.worksheets[0];
    if (!ws) throw new Error('The file has no sheets');
    grid = [];
    ws.eachRow({ includeEmpty: false }, (row) => {
      const vals = [];
      row.eachCell({ includeEmpty: true }, (cell, col) => { vals[col - 1] = cellText(cell.value); });
      grid.push(vals.map((v) => v ?? ''));
    });
  }
  // The heading row is the first row that matches at least one known column.
  const lookup = new Map();
  for (const c of columns) for (const n of [c.label, c.key, ...(c.aliases || [])]) lookup.set(norm(n), c.key);
  const hIdx = grid.findIndex((r) => r.some((v) => lookup.has(norm(v))));
  if (hIdx < 0) throw new Error(`Could not find the column headings. Expected: ${columns.map((c) => c.label).join(', ')}`);
  const heads = grid[hIdx].map((h) => lookup.get(norm(h)) || null);
  const unknown = grid[hIdx].filter((h, i) => h && !heads[i]);
  const missing = columns.filter((c) => c.required && !heads.includes(c.key)).map((c) => c.label);
  const rows = grid.slice(hIdx + 1)
    .map((r) => Object.fromEntries(heads.map((k, i) => [k, r[i] ?? '']).filter(([k]) => k)))
    .filter((o) => Object.values(o).some((v) => String(v).trim() !== ''));
  return { rows, unknown, missing };
}

/** Validate/convert one imported row. Returns { value, errors }. */
export function cleanRow(row, columns) {
  const value = {};
  const errors = [];
  for (const c of columns) {
    let v = String(row[c.key] ?? '').trim();
    if (!v) { if (c.required) errors.push(`${c.label} is required`); continue; }
    if (c.type === 'number' || c.type === 'money') {
      const n = Number(v.replace(/[,₹\s]/g, ''));
      if (Number.isNaN(n)) { errors.push(`${c.label} must be a number`); continue; }
      v = n;
    } else if (c.type === 'date') {
      const m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/.exec(v);
      const d = m ? new Date(Date.UTC(+m[3], +m[2] - 1, +m[1])) : new Date(v);
      if (Number.isNaN(d.getTime())) { errors.push(`${c.label} is not a valid date`); continue; }
      v = d.toISOString().slice(0, 10);
    } else if (c.type === 'email') {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) { errors.push(`${c.label} is not a valid email`); continue; }
    } else if (c.options) {
      const hit = c.options.find((o) => norm(o) === norm(v)) || (c.optionMap && c.optionMap[norm(v)]);
      if (!hit) { errors.push(`${c.label} must be one of: ${c.options.join(', ')}`); continue; }
      v = c.optionMap?.[norm(hit)] || hit;
    }
    value[c.key] = v;
  }
  return { value, errors };
}

export { norm as normHeading };
