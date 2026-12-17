import type { WarehouseEntity } from './entity';

export type CompanyProfile = {
  entity: WarehouseEntity;
  legalName: string;
  shortName: string;
  logoPath: string;
  address: string;
  city: string;
  phone: string;
  email: string;
};

const PROFILES: Record<WarehouseEntity, CompanyProfile> = {
  EPIC: {
    entity: 'EPIC',
    legalName: 'CV. EPIC',
    shortName: 'CV. EPIC',
    logoPath: '/images/logo-epic.png',
    address: 'JL TUKAD SANGHYANG NO 9X DENPASAR',
    city: 'Denpasar',
    phone: '+62 851-1312-0260',
    email: 'pratamainsanc@gmail.com',
  },
  GEA: {
    entity: 'GEA',
    legalName: 'PT. GUDANG EDUKASI ANAK',
    shortName: 'PT. GEA',
    logoPath: '/images/logo-gea.png',
    address: 'RUKO MELATI MAS SQUARE, BLOK A2 NO.28, LENGKONG KARYA, KEC. SERPONG UTARA',
    city: 'Tangerang Selatan, Banten',
    phone: '0821-2112-661',
    email: 'gudangedukasianakfinance@gmail.com',
  },
};

export function getCompanyProfile(entity: WarehouseEntity): CompanyProfile {
  return PROFILES[entity];
}

export function formatDocumentNumber(entity: WarehouseEntity, id: number, dateIso: string): string {
  const d = new Date(`${dateIso}T00:00:00+08:00`);
  const safeDate = Number.isNaN(d.getTime()) ? new Date() : d;
  const month = safeDate.getUTCMonth() + 1; // dateIso is calendar date; month from ISO parts is fine
  const parts = dateIso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const mm = parts ? Number(parts[2]) : month;
  const yyyy = parts ? parts[1] : String(safeDate.getUTCFullYear());
  const roman = ['I','II','III','IV','V','VI','VII','VIII','IX','X','XI','XII'][Math.max(0, Math.min(11, mm - 1))] || 'I';
  const seq = String(Math.max(1, Math.trunc(id))).padStart(3, '0');
  const code = entity === 'GEA' ? 'GEA-SK' : 'EPIC-SK';
  return `${seq}/${code}/WRH/${roman}/${yyyy}`;
}
