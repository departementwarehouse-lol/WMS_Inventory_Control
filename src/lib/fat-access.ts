// Helper akses FAT yang aman dipakai di client maupun server (tanpa import Node).
export const FAT_ACCESS_ROLES = ['FINANCE', 'ACCOUNTING', 'TAX', 'SPV', 'SUPERVISOR', 'HOD', 'SUPER_ADMIN'] as const;

export function canAccessFat(role: unknown): boolean {
  const normalized = String(role ?? '').trim().toUpperCase();
  return (FAT_ACCESS_ROLES as readonly string[]).includes(normalized);
}
