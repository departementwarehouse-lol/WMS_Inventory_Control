export type SheetExportPayload = {
  title: string;
  sheetName: string;
  headers: string[];
  rows: Array<Array<string | number | boolean | null>>;
};

const MAX_ROWS = 20000;

function clampRows(rows: SheetExportPayload['rows']): { rows: SheetExportPayload['rows']; truncated: boolean } {
  if (rows.length <= MAX_ROWS) return { rows, truncated: false };
  return { rows: rows.slice(0, MAX_ROWS), truncated: true };
}

function sanitizeSheetName(name: string): string {
  const cleaned = name.replace(/[\[\]\:\*\?\/\\]/g, ' ').trim() || 'Sheet1';
  return cleaned.slice(0, 31);
}

export class GoogleApiError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'GoogleApiError';
    this.status = status;
  }
}

async function readGoogleError(res: Response): Promise<GoogleApiError> {
  const json = await res.json().catch(() => null) as any;
  const msg = json?.error?.message || json?.error_description || json?.error;
  const message = typeof msg === 'string' && msg.trim()
    ? msg
    : `Permintaan Google gagal (HTTP ${res.status}).`;
  return new GoogleApiError(message, res.status);
}

export async function createAndPopulateSheet(params: {
  accessToken: string;
  payload: SheetExportPayload;
}): Promise<{
  spreadsheetId: string;
  spreadsheetUrl: string;
  truncated: boolean;
  rowCount: number;
  publicShared: boolean;
  warning?: string;
}> {
  const { accessToken, payload } = params;
  const sheetName = sanitizeSheetName(payload.sheetName || 'Laporan');
  const { rows: limitedRows, truncated } = clampRows(payload.rows || []);
  const values = [payload.headers, ...limitedRows];
  const rowCount = limitedRows.length;

  // 1) Create spreadsheet
  const createRes = await fetch('https://sheets.googleapis.com/v4/spreadsheets', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      properties: { title: payload.title || 'Export WMS' },
      sheets: [{ properties: { title: sheetName } }],
    }),
    cache: 'no-store',
  });
  if (!createRes.ok) {
    throw await readGoogleError(createRes);
  }
  const created = (await createRes.json().catch(() => ({}))) as any;
  const spreadsheetId = String(created?.spreadsheetId || '');
  const spreadsheetUrl = String(created?.spreadsheetUrl || (spreadsheetId ? `https://docs.google.com/spreadsheets/d/${spreadsheetId}` : ''));
  if (!spreadsheetId) throw new Error('Spreadsheet ID tidak ditemukan dari respons Google.');

  // 2) Populate values
  const range = encodeURIComponent(`${sheetName}!A1`);
  const putRes = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values/${range}?valueInputOption=USER_ENTERED`, {
    method: 'PUT',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      range: `${sheetName}!A1`,
      majorDimension: 'ROWS',
      values,
    }),
    cache: 'no-store',
  });
  if (!putRes.ok) {
    throw await readGoogleError(putRes);
  }

  // 3) Best-effort: freeze header row & auto-resize columns
  try {
    const sheetId = Number(created?.sheets?.[0]?.properties?.sheetId ?? 0);
    await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}:batchUpdate`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        requests: [
          { updateSheetProperties: { properties: { sheetId, gridProperties: { frozenRowCount: 1 } }, fields: 'gridProperties.frozenRowCount' } },
          { autoResizeDimensions: { dimensions: { sheetId, dimension: 'COLUMNS', startIndex: 0, endIndex: Math.max(1, payload.headers.length) } } },
        ],
      }),
      cache: 'no-store',
    });
  } catch {
    // non-fatal
  }

  // 4) Best-effort: izinkan siapa saja dengan link membaca spreadsheet.
  //    Jika scope drive.file menolak, export tetap sukses dengan publicShared=false + warning.
  let publicShared = false;
  let warning: string | undefined;
  try {
    const permRes = await fetch(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(spreadsheetId)}/permissions`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ role: 'reader', type: 'anyone' }),
        cache: 'no-store',
      }
    );
    if (permRes.ok) {
      publicShared = true;
    } else {
      const permErr = await readGoogleError(permRes);
      warning = `Izin publik gagal diset (HTTP ${permErr.status}: ${permErr.message}).`;
    }
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'gangguan jaringan';
    warning = `Izin publik gagal diset (${detail}).`;
  }

  return { spreadsheetId, spreadsheetUrl, truncated, rowCount, publicShared, warning };
}
