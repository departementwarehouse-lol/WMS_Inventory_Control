import { eq } from 'drizzle-orm';

import { dbMaster } from '@/db';
import { appConfig } from '@/db/schema/master';
import type { WarehouseEntity } from './entity';

export type ChangedSyncWarning = {
  noDo: string;
  sku: string;
  tanggal: string;
  status: string;
  qtyDb: number | null;
  qtySheet: number;
  outletDb: string;
  outletSheet: string;
  action: 'manual_review';
  message: string;
};

export type MissingSyncWarning = {
  id: number;
  noDo: string;
  sku: string;
  tanggal: string;
  qty: number | null;
  status: string;
  outlet: string;
};

export type OutboundSyncWarnings = {
  changedCount: number;
  missingCount: number;
  changed: ChangedSyncWarning[];
  missingInSheet: MissingSyncWarning[];
};

export type OutboundSyncWarningsView = OutboundSyncWarnings & {
  syncedAt: string;
};

type StoredOutboundSyncWarnings = {
  syncedAt: string;
  warnings: OutboundSyncWarnings;
  dismissedAt: string | null;
};

const KEY_PREFIX = 'outbound_sync_warnings:';

function storageKey(entity: WarehouseEntity): string {
  return `${KEY_PREFIX}${entity}`;
}

function parseStored(raw: string): StoredOutboundSyncWarnings | null {
  try {
    const parsed = JSON.parse(raw) as Partial<StoredOutboundSyncWarnings> | null;
    if (!parsed || typeof parsed !== 'object') return null;
    const warnings = parsed.warnings;
    if (!warnings || typeof warnings !== 'object') return null;
    const changed = Array.isArray(warnings.changed) ? warnings.changed : [];
    const missingInSheet = Array.isArray(warnings.missingInSheet) ? warnings.missingInSheet : [];
    return {
      syncedAt: String(parsed.syncedAt ?? ''),
      dismissedAt: parsed.dismissedAt ? String(parsed.dismissedAt) : null,
      warnings: {
        changedCount: Number(warnings.changedCount) || 0,
        missingCount: Number(warnings.missingCount) || 0,
        changed,
        missingInSheet,
      },
    };
  } catch {
    return null;
  }
}

async function writeStored(entity: WarehouseEntity, value: StoredOutboundSyncWarnings): Promise<void> {
  const key = storageKey(entity);
  const serialized = JSON.stringify(value);
  const now = new Date();
  await dbMaster
    .insert(appConfig)
    .values({ key, value: serialized, updatedAt: now })
    .onConflictDoUpdate({
      target: appConfig.key,
      set: { value: serialized, updatedAt: now },
    });
}

export async function saveOutboundSyncWarnings(
  entity: WarehouseEntity,
  warnings: OutboundSyncWarnings
): Promise<void> {
  const stored: StoredOutboundSyncWarnings = {
    syncedAt: new Date().toISOString(),
    warnings: {
      changedCount: warnings.changedCount,
      missingCount: warnings.missingCount,
      changed: warnings.changed,
      missingInSheet: warnings.missingInSheet,
    },
    dismissedAt: null,
  };
  await writeStored(entity, stored);
}

export async function getOutboundSyncWarnings(
  entity: WarehouseEntity
): Promise<OutboundSyncWarningsView | null> {
  try {
    const rows = await dbMaster
      .select({ value: appConfig.value })
      .from(appConfig)
      .where(eq(appConfig.key, storageKey(entity)))
      .limit(1);
    if (rows.length === 0) return null;
    const stored = parseStored(rows[0].value);
    if (!stored) return null;
    if (stored.dismissedAt) return null;
    return {
      syncedAt: stored.syncedAt,
      ...stored.warnings,
    };
  } catch {
    return null;
  }
}

export async function dismissOutboundSyncWarnings(entity: WarehouseEntity): Promise<boolean> {
  const rows = await dbMaster
    .select({ value: appConfig.value })
    .from(appConfig)
    .where(eq(appConfig.key, storageKey(entity)))
    .limit(1);
  if (rows.length === 0) return false;
  const stored = parseStored(rows[0].value);
  if (!stored) return false;
  stored.dismissedAt = new Date().toISOString();
  await writeStored(entity, stored);
  return true;
}
