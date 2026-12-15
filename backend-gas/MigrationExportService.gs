/**
 * MigrationExportService.gs
 * ---------------------------------------------------------------------------
 * Read-only snapshot exporter for one-time migration from Google Sheets
 * (DB_MASTER / DB_CV_EPIC / DB_PT_GEA) into Neon PostgreSQL.
 *
 * HARD CONSTRAINTS:
 * - READ-ONLY: this service NEVER writes, appends, updates, deletes, or
 *   formats any cell in any spreadsheet.
 * - Secret-protected: callers must provide params.secret matching the
 *   Script Property MIGRATION_SECRET.
 *
 * Usage (GAS Web App action):
 *   { "action": "EXPORT_MIGRATION_SNAPSHOT", "secret": "<MIGRATION_SECRET>", "target": "MASTER" }
 *   target: "MASTER" | "EPIC" | "GEA" | "ALL" (default: "ALL")
 *   sheets: optional comma-separated tab names to limit export (e.g. "Inbound_Log,Outbound_Log")
 */

var MIGRATION_EXPORT_TARGETS_ = ['MASTER', 'EPIC', 'GEA'];

/**
 * Resolve and validate the migration secret.
 * - If Script Property MIGRATION_SECRET is set: the provided secret must match.
 * - If it is NOT set: a fallback temporary secret is accepted so the endpoint
 *   is usable before configuration, BUT the response includes a clear warning
 *   instructing the operator to set MIGRATION_SECRET. The fallback is
 *   deterministic per-script (derived from script ID) to avoid a hardcoded
 *   public value; if script ID is unavailable, the request is rejected with
 *   setup instructions.
 *
 * @param {*} providedSecret Secret supplied by caller.
 * @return {{ok: boolean, warning: string}} Validation result.
 */
function validateMigrationSecret_(providedSecret) {
  var provided = normalizeText_(providedSecret);
  var configured = '';

  try {
    if (typeof PropertiesService !== 'undefined' && PropertiesService) {
      var props = PropertiesService.getScriptProperties();
      configured = props ? normalizeText_(props.getProperty('MIGRATION_SECRET')) : '';
    }
  } catch (err) {
    configured = '';
  }

  if (configured) {
    if (!provided) {
      throw createAppError(401, 'Migration secret wajib diisi.');
    }
    if (typeof secureEquals_ === 'function') {
      if (!secureEquals_(provided, configured)) {
        throw createAppError(403, 'Migration secret tidak valid.');
      }
    } else {
      if (!secureEqualsFallback_(provided, configured)) {
        throw createAppError(403, 'Migration secret tidak valid.');
      }
    }
    return { ok: true, warning: '' };
  }

  // Fallback path when MIGRATION_SECRET is not configured.
  var scriptId = '';
  try {
    if (typeof ScriptApp !== 'undefined' && ScriptApp && ScriptApp.getScriptId) {
      scriptId = normalizeText_(ScriptApp.getScriptId());
    }
  } catch (e) {
    scriptId = '';
  }

  if (!scriptId) {
    throw createAppError(403,
      'MIGRATION_SECRET belum disetel di Script Properties dan Script ID tidak tersedia. ' +
      'Set Script Property MIGRATION_SECRET terlebih dahulu (Project Settings > Script properties), ' +
      'lalu kirim nilai yang sama pada params.secret.');
  }

  // Deterministic fallback: sha-like token derived from script id prefix.
  // This is NOT as strong as an explicit secret; we warn loudly.
  var fallback = 'MIGRATE-' + scriptId.slice(-12);
  if (!provided || (typeof secureEquals_ === 'function' ? !secureEquals_(provided, fallback) : !secureEqualsFallback_(provided, fallback))) {
    throw createAppError(403,
      'MIGRATION_SECRET belum disetel di Script Properties. ' +
      'Sementara gunakan secret fallback sementara: "' + fallback + '" ATAU (disarankan) set Script Property MIGRATION_SECRET dan kirim nilai tersebut. ' +
      'Permintaan ditolak karena secret tidak cocok.');
  }

  return {
    ok: true,
    warning: 'MIGRATION_SECRET belum disetel di Script Properties. Menggunakan fallback sementara berbasis Script ID. Segera set MIGRATION_SECRET untuk keamanan.'
  };
}

/**
 * Normalize target list.
 * @param {*} value Raw target param.
 * @return {string[]} Array of targets (MASTER/EPIC/GEA).
 */
function normalizeMigrationTargets_(value) {
  var raw = normalizeText_(value).toUpperCase();
  if (!raw || raw === 'ALL') return MIGRATION_EXPORT_TARGETS_.slice();
  var parts = raw.split(',').map(function (p) { return normalizeText_(p).toUpperCase(); }).filter(Boolean);
  var out = [];
  parts.forEach(function (p) {
    if (MIGRATION_EXPORT_TARGETS_.indexOf(p) === -1) {
      throw createAppError(400, 'Target migrasi tidak dikenal: ' + p + '. Gunakan MASTER, EPIC, GEA, atau ALL.');
    }
    if (out.indexOf(p) === -1) out.push(p);
  });
  return out.length ? out : MIGRATION_EXPORT_TARGETS_.slice();
}

/**
 * Read a single sheet into an array of {header: value} objects (READ-ONLY).
 * Uses display values for stable string representation.
 *
 * @param {GoogleAppsScript.Spreadsheet.Sheet} sheet
 * @return {{headers: string[], rows: Object[], rowCount: number}}
 */
function exportSheetAsObjects_(sheet) {
  var lastRow = sheet.getLastRow();
  var lastColumn = sheet.getLastColumn();
  if (lastRow < 1 || lastColumn < 1) {
    return { headers: [], rows: [], rowCount: 0 };
  }

  var values = sheet.getRange(1, 1, lastRow, lastColumn).getDisplayValues();
  var headers = values[0].map(function (h) { return normalizeText_(h); });

  // Ensure unique header keys (keep first, suffix duplicates)
  var seen = {};
  var safeHeaders = headers.map(function (h, idx) {
    if (!h) return '__COL_' + (idx + 1) + '__';
    if (!seen[h]) { seen[h] = 1; return h; }
    seen[h] += 1;
    return h + '__' + seen[h];
  });

  var rows = [];
  for (var i = 1; i < values.length; i++) {
    var rowValues = values[i];
    var isBlank = true;
    for (var c = 0; c < rowValues.length; c++) {
      if (normalizeText_(rowValues[c]) !== '') { isBlank = false; break; }
    }
    if (isBlank) continue;

    var obj = {};
    for (var j = 0; j < safeHeaders.length; j++) {
      obj[safeHeaders[j]] = rowValues[j] !== undefined && rowValues[j] !== null ? String(rowValues[j]) : '';
    }
    rows.push(obj);
  }

  // Only expose non-empty real headers in metadata
  var realHeaders = headers.filter(function (h) { return !!h; });
  return { headers: realHeaders, rows: rows, rowCount: rows.length };
}

/**
 * Export one spreadsheet (all tabs or filtered tabs).
 * @param {string} target MASTER|EPIC|GEA
 * @param {string[]|null} sheetFilter Optional list of tab names to include.
 * @return {Object}
 */
function exportSpreadsheetSnapshot_(target, sheetFilter) {
  var ss;
  if (target === 'MASTER') {
    ss = getMasterSpreadsheet_();
  } else {
    ss = getWarehouseSpreadsheet_(target);
  }

  var filterSet = null;
  if (sheetFilter && sheetFilter.length) {
    filterSet = {};
    sheetFilter.forEach(function (n) { filterSet[normalizeText_(n).toLowerCase()] = true; });
  }

  var sheets = ss.getSheets();
  var tabs = {};
  var tabMeta = [];

  for (var i = 0; i < sheets.length; i++) {
    var sheet = sheets[i];
    var name = sheet.getName();
    if (filterSet && !filterSet[normalizeText_(name).toLowerCase()]) continue;

    var exported = exportSheetAsObjects_(sheet);
    tabs[name] = exported.rows;
    tabMeta.push({ name: name, headers: exported.headers, rowCount: exported.rowCount });
  }

  return {
    target: target,
    spreadsheetId: (function () { try { return ss.getId(); } catch (e) { return ''; } })(),
    exportedAt: formatDateTime_(new Date()),
    tabCount: tabMeta.length,
    tabsMeta: tabMeta,
    tabs: tabs
  };
}

/**
 * Main entry: export migration snapshot (READ-ONLY).
 *
 * @param {Object} params Request params/context params.
 * @return {Object} Snapshot payload.
 */
function exportMigrationSnapshot(params) {
  var p = params || {};
  var secret = p.secret || p.migrationSecret || p.token;
  var validation = validateMigrationSecret_(secret);

  var targets = normalizeMigrationTargets_(p.target || p.entity || p.warehouse || 'ALL');

  var sheetFilter = null;
  var sheetsParam = normalizeText_(p.sheets || p.sheet || p.tab || '');
  if (sheetsParam) {
    sheetFilter = sheetsParam.split(',').map(function (s) { return normalizeText_(s); }).filter(Boolean);
  }

  var spreadsheets = {};
  var totalRows = 0;
  var errors = [];

  for (var i = 0; i < targets.length; i++) {
    var target = targets[i];
    try {
      var snapshot = exportSpreadsheetSnapshot_(target, sheetFilter);
      spreadsheets[target] = snapshot;
      // count rows
      var meta = snapshot.tabsMeta || [];
      for (var m = 0; m < meta.length; m++) totalRows += (meta[m].rowCount || 0);
    } catch (err) {
      // Per-target isolation so one failure doesn't block others
      errors.push({ target: target, message: (err && err.message) ? err.message : String(err) });
      spreadsheets[target] = { target: target, error: (err && err.message) ? err.message : String(err), tabs: {}, tabsMeta: [] };
    }
  }

  return {
    readOnly: true,
    generatedAt: formatDateTime_(new Date()),
    timezone: (typeof CONFIG !== 'undefined' && CONFIG.TIMEZONE) ? CONFIG.TIMEZONE : 'Asia/Makassar',
    targets: targets,
    totalRows: totalRows,
    warning: validation.warning || '',
    errors: errors,
    spreadsheets: spreadsheets
  };
}
