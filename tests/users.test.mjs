import test from 'node:test';
import assert from 'node:assert/strict';

import {
  canCountOpname,
  canManageUsers,
  canViewOpnameResults,
  isValidUsername,
  normalizeUserRole,
  normalizeUsername,
  validateCreateUserInput,
  validateUpdateUserInput,
} from '../src/lib/user-admin.ts';

test('normalizeUsername lowercases and trims', () => {
  assert.equal(normalizeUsername('  Staff.EPIC  '), 'staff.epic');
  assert.equal(normalizeUsername('USER_NAME-01'), 'user_name-01');
});

test('isValidUsername enforces lowercase/no-space rule', () => {
  assert.equal(isValidUsername('staff.epic'), true);
  assert.equal(isValidUsername('staff_epic-01'), true);
  assert.equal(isValidUsername('ab'), false); // too short
  assert.equal(isValidUsername('Staff.Epic'), false); // uppercase not normalized here
  assert.equal(isValidUsername('staff epic'), false); // space
  assert.equal(isValidUsername('staff@epic'), false); // invalid char
});

test('normalizeUserRole accepts supported roles only', () => {
  assert.equal(normalizeUserRole('spv'), 'SPV');
  assert.equal(normalizeUserRole('supervisor'), 'SUPERVISOR');
  assert.equal(normalizeUserRole('hod'), 'HOD');
  assert.equal(normalizeUserRole('finance'), 'FINANCE');
  assert.equal(normalizeUserRole('staff'), 'STAFF');
  assert.equal(normalizeUserRole('viewer'), 'VIEWER');
  assert.equal(normalizeUserRole('admin'), null);
  assert.equal(normalizeUserRole(''), null);
});

test('canManageUsers allows only SPV/SUPERVISOR/HOD', () => {
  assert.equal(canManageUsers('SPV'), true);
  assert.equal(canManageUsers('SUPERVISOR'), true);
  assert.equal(canManageUsers('HOD'), true);
  assert.equal(canManageUsers('STAFF'), false);
  assert.equal(canManageUsers('FINANCE'), false);
  assert.equal(canManageUsers('VIEWER'), false);
  assert.equal(canManageUsers(undefined), false);
});

test('canCountOpname allows counter roles including FINANCE and ACCOUNTING', () => {
  for (const role of ['SPV', 'SUPERVISOR', 'HOD', 'STAFF', 'FINANCE', 'ACCOUNTING', ' finance ']) {
    assert.equal(canCountOpname(role), true, role);
  }
  for (const role of ['SUPER_ADMIN', 'VIEWER', 'TAX', '', null, undefined]) {
    assert.equal(canCountOpname(role), false, String(role));
  }
});

test('canViewOpnameResults allows only SPV/SUPERVISOR/HOD', () => {
  for (const role of ['SPV', 'SUPERVISOR', 'HOD', ' supervisor ']) {
    assert.equal(canViewOpnameResults(role), true, role);
  }
  for (const role of ['SUPER_ADMIN', 'FINANCE', 'ACCOUNTING', 'STAFF', 'VIEWER', '', null, undefined]) {
    assert.equal(canViewOpnameResults(role), false, String(role));
  }
});

test('validateCreateUserInput accepts valid payload and normalizes values', () => {
  const res = validateCreateUserInput({
    username: '  Staff.EPIC  ',
    namaLengkap: '  Staff   EPIC  ',
    password: 'secret123',
    role: 'staff',
    warehouseScope: 'epic',
    aktif: true,
  });
  assert.equal(res.ok, true);
  if (res.ok) {
    assert.deepEqual(res.data, {
      username: 'staff.epic',
      namaLengkap: 'Staff EPIC',
      password: 'secret123',
      role: 'STAFF',
      warehouseScope: 'EPIC',
      aktif: true,
    });
  }
});

test('validateCreateUserInput rejects invalid username/password/role', () => {
  const badUsername = validateCreateUserInput({ username: 'Bad User', namaLengkap: 'A', password: 'secret123', role: 'STAFF', warehouseScope: 'ALL' });
  assert.equal(badUsername.ok, false);

  const shortPassword = validateCreateUserInput({ username: 'staff1', namaLengkap: 'Staff One', password: '123', role: 'STAFF', warehouseScope: 'ALL' });
  assert.equal(shortPassword.ok, false);

  const badRole = validateCreateUserInput({ username: 'staff1', namaLengkap: 'Staff One', password: 'secret123', role: 'ADMIN', warehouseScope: 'ALL' });
  assert.equal(badRole.ok, false);
});

test('validateUpdateUserInput rejects self-deactivation', () => {
  const res = validateUpdateUserInput(
    { id: 10, aktif: false },
    { actorUserId: 10, actorRole: 'SPV' }
  );
  assert.equal(res.ok, false);
  if (!res.ok) assert.match(res.error, /menonaktifkan akun sendiri/i);
});

test('validateUpdateUserInput rejects self-demotion from supervisory role', () => {
  const res = validateUpdateUserInput(
    { id: 10, role: 'STAFF' },
    { actorUserId: 10, actorRole: 'SPV' }
  );
  assert.equal(res.ok, false);
  if (!res.ok) assert.match(res.error, /menurunkan role akun sendiri/i);
});

test('validateUpdateUserInput allows self update when not self-locking', () => {
  const res = validateUpdateUserInput(
    { id: 10, namaLengkap: 'SPV Baru', role: 'HOD', warehouseScope: 'ALL' },
    { actorUserId: 10, actorRole: 'SPV' }
  );
  assert.equal(res.ok, true);
  if (res.ok) {
    assert.equal(res.id, 10);
    assert.equal(res.patch.namaLengkap, 'SPV Baru');
    assert.equal(res.patch.role, 'HOD');
    assert.equal(res.patch.warehouseScope, 'ALL');
  }
});

test('validateUpdateUserInput allows admin to deactivate/demote other users', () => {
  const res = validateUpdateUserInput(
    { id: 11, aktif: false, role: 'STAFF' },
    { actorUserId: 10, actorRole: 'SPV' }
  );
  assert.equal(res.ok, true);
  if (res.ok) {
    assert.equal(res.patch.aktif, false);
    assert.equal(res.patch.role, 'STAFF');
  }
});

test('validateUpdateUserInput validates password reset and rejects empty patch', () => {
  const badPw = validateUpdateUserInput({ id: 11, password: '123' }, { actorUserId: 10, actorRole: 'SPV' });
  assert.equal(badPw.ok, false);

  const empty = validateUpdateUserInput({ id: 11 }, { actorUserId: 10, actorRole: 'SPV' });
  assert.equal(empty.ok, false);

  const ok = validateUpdateUserInput({ id: 11, password: 'reset123' }, { actorUserId: 10, actorRole: 'SPV' });
  assert.equal(ok.ok, true);
  if (ok.ok) assert.equal(ok.patch.password, 'reset123');
});
