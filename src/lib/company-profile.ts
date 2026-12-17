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

export function formatDocumentNumber(
  entity: WarehouseEntity,
  seq: number,
  dateIso: string,
  jenisDokumen?: string | null
): string {
  const month = 1;
  const parts = String(dateIso || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const mm = parts ? Number(parts[2]) : month;
  const yyyy = parts ? parts[1] : String(new Date().getFullYear());
  const roman = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'][Math.max(0, Math.min(11, mm - 1))] || 'I';
  const padded = String(Math.max(1, Math.trunc(Number(seq) || 1))).padStart(2, '0');
  const docType = String(jenisDokumen || '').toUpperCase() === 'DENGAN_KESEPAKATAN' ? 'SK' : 'PR';
  return `${padded}/${entity}-${docType}/WRH/${roman}/${yyyy}`;
}
