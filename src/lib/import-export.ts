import * as XLSX from 'xlsx';

export type TabularRow = Record<string, string>;

/**
 * Membaca file .csv / .xlsx menjadi array objek dengan header ternormalisasi
 * (trim + lowercase), nilai string ter-trim, dan baris kosong dibuang.
 */
export async function parseTabularFile(file: File): Promise<TabularRow[]> {
  const name = String(file.name || '').toLowerCase();
  const buffer = await file.arrayBuffer();

  let workbook: XLSX.WorkBook;
  if (name.endsWith('.csv')) {
    const text = new TextDecoder('utf-8').decode(buffer);
    workbook = XLSX.read(text, { type: 'string' });
  } else if (name.endsWith('.xlsx') || name.endsWith('.xls')) {
    workbook = XLSX.read(buffer, { type: 'array' });
  } else {
    throw new Error('Format file tidak didukung. Gunakan .csv atau .xlsx.');
  }

  const sheetName = workbook.SheetNames[0];
  if (!sheetName) throw new Error('File tidak memiliki sheet data.');
  const sheet = workbook.Sheets[sheetName];
  const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '', raw: false });

  const rows: TabularRow[] = [];
  for (const raw of rawRows) {
    const row: TabularRow = {};
    let hasValue = false;
    for (const [key, value] of Object.entries(raw)) {
      const normalizedKey = String(key ?? '').trim().toLowerCase();
      if (!normalizedKey) continue;
      const normalizedValue = value === null || value === undefined ? '' : String(value).trim();
      row[normalizedKey] = normalizedValue;
      if (normalizedValue !== '') hasValue = true;
    }
    if (hasValue) rows.push(row);
  }
  return rows;
}

export function downloadCsv(filename: string, headers: string[], rows: Array<Array<string | number>>) {
  const esc = (v: string | number) => {
    const s = String(v ?? '');
    return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const content = '\uFEFF' + [headers, ...rows].map((r) => r.map(esc).join(',')).join('\n');
  const blob = new Blob([content], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function downloadXlsx(filename: string, sheetName: string, headers: string[], rows: Array<Array<string | number>>) {
  const worksheet = XLSX.utils.aoa_to_sheet([headers, ...rows]);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, (sheetName || 'Sheet1').slice(0, 31));
  XLSX.writeFile(workbook, filename);
}
