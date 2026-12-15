import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();

function walkFiles(dir) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkFiles(full));
    else out.push(full);
  }
  return out;
}

function collectScanTargets() {
  const targets = [
    ...walkFiles(path.join(ROOT, 'src')),
    ...walkFiles(path.join(ROOT, 'tests')),
    path.join(ROOT, 'package.json'),
    path.join(ROOT, 'next.config.mjs'),
    path.join(ROOT, 'tsconfig.json'),
    path.join(ROOT, '.gitignore'),
  ];
  return targets.filter((p) => fs.existsSync(p));
}

test('source/config contains no Google Sheets / GAS legacy references', () => {
  // Build patterns dynamically so this test file itself does not become a false-positive match.
  const forbidden = [
    'script' + '.google.com',
    'Spread' + 'sheetApp',
    'GAS_' + 'WEBAPP_URL',
    '\\.' + 'gs\\b',
  ].map((p) => new RegExp(p, 'i'));

  const offenders = [];
  for (const file of collectScanTargets()) {
    const rel = path.relative(ROOT, file).replace(/\\/g, '/');
    // Skip this guard test file itself to avoid self-matching string literals.
    if (rel === 'tests/no-gas-remnants.test.mjs') continue;

    const content = fs.readFileSync(file, 'utf8');
    for (const pattern of forbidden) {
      if (pattern.test(content)) {
        offenders.push(`${rel} :: ${pattern}`);
      }
    }
  }

  assert.deepEqual(offenders, []);
});

test('legacy GAS/static artifacts are removed', () => {
  const shouldNotExist = [
    'backend-gas',
    'js',
    'css',
    'index.html',
    'overview.html',
    'cv-epic.html',
    'pt-gea.html',
    'laporan.html',
    'dashboard-so.html',
    'dashboard-hr.html',
    'scripts/migrate-from-sheets.ts',
    'scripts/verify-migration.ts',
  ];

  const existing = shouldNotExist.filter((rel) => fs.existsSync(path.join(ROOT, rel)));
  assert.deepEqual(existing, []);
});
