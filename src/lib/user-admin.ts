import { normalizeWarehouseScope, type WarehouseScope } from './auth';

export const USER_ROLES = ['SPV', 'SUPERVISOR', 'STAFF', 'HOD', 'FINANCE', 'ACCOUNTING', 'TAX', 'SUPER_ADMIN', 'VIEWER'] as const;
export type UserRole = (typeof USER_ROLES)[number];

export const USER_MANAGEMENT_ROLES = ['SPV', 'SUPERVISOR', 'HOD', 'SUPER_ADMIN'] as const;

// Akses modul FAT (Finance, Accounting & Tax). Scope gudang tetap diatur warehouse_scope.
export const FAT_ACCESS_ROLES = ['FINANCE', 'ACCOUNTING', 'TAX', 'SPV', 'SUPERVISOR', 'HOD', 'SUPER_ADMIN'] as const;

export function canAccessFat(role: unknown): boolean {
  const normalized = String(role ?? '').trim().toUpperCase();
  return (FAT_ACCESS_ROLES as readonly string[]).includes(normalized);
}

export function normalizeUserRole(value: unknown): UserRole | null {
  const raw = String(value ?? '').trim().toUpperCase();
  if ((USER_ROLES as readonly string[]).includes(raw)) return raw as UserRole;
  return null;
}

export function canManageUsers(role: unknown): boolean {
  const normalized = String(role ?? '').trim().toUpperCase();
  return (USER_MANAGEMENT_ROLES as readonly string[]).includes(normalized);
}

export function isSupervisoryRole(role: unknown): boolean {
  return canManageUsers(role);
}

export function normalizeUsername(value: unknown): string {
  return String(value ?? '').trim().toLowerCase();
}

export function isValidUsername(username: string): boolean {
  // lowercase letters/numbers/dot/underscore/dash, no spaces
  return /^[a-z0-9._-]{3,50}$/.test(username);
}

export function normalizeNamaLengkap(value: unknown): string {
  return String(value ?? '').trim().replace(/\s+/g, ' ');
}

export function validateCreateUserInput(input: {
  username?: unknown;
  namaLengkap?: unknown;
  password?: unknown;
  role?: unknown;
  warehouseScope?: unknown;
  aktif?: unknown;
}): { ok: true; data: { username: string; namaLengkap: string; password: string; role: UserRole; warehouseScope: WarehouseScope; aktif: boolean } } | { ok: false; error: string } {
  const username = normalizeUsername(input.username);
  if (!username || !isValidUsername(username)) {
    return { ok: false, error: 'Username wajib diisi (3-50 karakter, huruf kecil/angka/titik/underscore/dash, tanpa spasi).' };
  }

  const namaLengkap = normalizeNamaLengkap(input.namaLengkap);
  if (!namaLengkap || namaLengkap.length < 2 || namaLengkap.length > 255) {
    return { ok: false, error: 'Nama lengkap wajib diisi (2-255 karakter).' };
  }

  const password = typeof input.password === 'string' ? input.password : '';
  if (password.length < 6) {
    return { ok: false, error: 'Password minimal 6 karakter.' };
  }

  const role = normalizeUserRole(input.role);
  if (!role) {
    return { ok: false, error: 'Role tidak valid. Gunakan SPV, SUPERVISOR, STAFF, HOD, FINANCE, ACCOUNTING, TAX, SUPER_ADMIN, atau VIEWER.' };
  }

  const warehouseScope = normalizeWarehouseScope(input.warehouseScope);
  if (warehouseScope !== 'ALL' && warehouseScope !== 'EPIC' && warehouseScope !== 'GEA') {
    return { ok: false, error: 'Akses gudang tidak valid. Gunakan ALL, EPIC, atau GEA.' };
  }
  const aktif = input.aktif === undefined ? true : Boolean(input.aktif);

  return { ok: true, data: { username, namaLengkap, password, role, warehouseScope, aktif } };
}

export type UpdateUserPatch = {
  namaLengkap?: string;
  role?: UserRole;
  warehouseScope?: WarehouseScope;
  aktif?: boolean;
  password?: string;
};

export function validateUpdateUserInput(input: {
  id?: unknown;
  namaLengkap?: unknown;
  role?: unknown;
  warehouseScope?: unknown;
  aktif?: unknown;
  password?: unknown;
}, ctx: { actorUserId: number; actorRole: string }): { ok: true; id: number; patch: UpdateUserPatch } | { ok: false; error: string } {
  const id = Number(input.id);
  if (!Number.isFinite(id) || id <= 0) {
    return { ok: false, error: 'ID user tidak valid.' };
  }

  const patch: UpdateUserPatch = {};

  if (input.namaLengkap !== undefined) {
    const namaLengkap = normalizeNamaLengkap(input.namaLengkap);
    if (!namaLengkap || namaLengkap.length < 2 || namaLengkap.length > 255) {
      return { ok: false, error: 'Nama lengkap tidak valid (2-255 karakter).' };
    }
    patch.namaLengkap = namaLengkap;
  }

  if (input.role !== undefined) {
    const role = normalizeUserRole(input.role);
    if (!role) {
      return { ok: false, error: 'Role tidak valid. Gunakan SPV, SUPERVISOR, STAFF, HOD, FINANCE, ACCOUNTING, TAX, SUPER_ADMIN, atau VIEWER.' };
    }
    patch.role = role;
  }

  if (input.warehouseScope !== undefined) {
    const warehouseScope = normalizeWarehouseScope(input.warehouseScope);
    if (warehouseScope !== 'ALL' && warehouseScope !== 'EPIC' && warehouseScope !== 'GEA') {
      return { ok: false, error: 'Akses gudang tidak valid. Gunakan ALL, EPIC, atau GEA.' };
    }
    patch.warehouseScope = warehouseScope;
  }

  if (input.aktif !== undefined) {
    patch.aktif = Boolean(input.aktif);
  }

  if (input.password !== undefined) {
    const password = typeof input.password === 'string' ? input.password : '';
    if (password.length < 6) {
      return { ok: false, error: 'Password baru minimal 6 karakter.' };
    }
    patch.password = password;
  }

  if (Object.keys(patch).length === 0) {
    return { ok: false, error: 'Tidak ada perubahan data user.' };
  }

  // Self-lockout protections
  if (id === ctx.actorUserId) {
    if (patch.aktif === false) {
      return { ok: false, error: 'Anda tidak dapat menonaktifkan akun sendiri.' };
    }
    if (patch.role !== undefined && !isSupervisoryRole(patch.role)) {
      return { ok: false, error: 'Anda tidak dapat menurunkan role akun sendiri dari level supervisi.' };
    }
  }

  return { ok: true, id, patch };
}
