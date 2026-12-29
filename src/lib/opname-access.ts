export const OPNAME_COUNTER_ROLES = ['SPV', 'SUPERVISOR', 'HOD', 'STAFF', 'FINANCE', 'ACCOUNTING'] as const;
export const OPNAME_SUPERVISOR_ROLES = ['SPV', 'SUPERVISOR', 'HOD'] as const;

export function canCountOpname(role?: string | null): boolean {
  const normalized = String(role ?? '').trim().toUpperCase();
  return (OPNAME_COUNTER_ROLES as readonly string[]).includes(normalized);
}

export function canViewOpnameResults(role?: string | null): boolean {
  const normalized = String(role ?? '').trim().toUpperCase();
  return (OPNAME_SUPERVISOR_ROLES as readonly string[]).includes(normalized);
}
