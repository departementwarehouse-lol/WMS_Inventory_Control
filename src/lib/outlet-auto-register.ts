import { ilike } from 'drizzle-orm';

import type { dbMaster } from '@/db';
import { leadTimeOutlet, masterOutlet } from '@/db/schema/master';
import { findResolvedOutlet, resolveOutletsAndLeadTimes } from '@/lib/lead-time-resolver';

type MasterDb = typeof dbMaster;

export type OutletCategory = 'OUTLET' | 'CUST_PRIBADI';

export type AutoRegisterOutletInput = {
  entity: string;
  rawOutlet: string;
  kotaKab?: string | null;
  provinsi?: string | null;
};

export type AutoRegisterOutletResult = {
  kodeOutlet: string;
  namaOutlet: string;
  kategori: OutletCategory;
  leadTimeHari: number | null;
  isNewlyRegistered: boolean;
};

const ORIGIN_CITY: Record<'EPIC' | 'GEA', string> = {
  EPIC: 'DENPASAR',
  GEA: 'TANGERANG',
};

const PAPUA_KEYWORDS = [
  'PAPUA', 'JAYAPURA', 'SORONG', 'MANOKWARI', 'MERAUKE', 'TIMIKA', 'MIMIKA', 'BIAK', 'NABIRE',
  'WAMENA', 'FAKFAK', 'KAIMANA', 'TELUK BINTUNI', 'TELUK WONDAMA', 'YAHUKIMO', 'ASMAT', 'MAPPI',
  'BOVEN DIGOEL', 'PUNCAK', 'INTAN JAYA', 'LANNY JAYA', 'NDUGA', 'PEGUNUNGAN BINTANG', 'TOLIKARA',
  'SARMI', 'KEEROM', 'SUPIORI', 'WAROPEN', 'MAMBERAMO',
];

const MALUKU_KEYWORDS = [
  'MALUKU', 'AMBON', 'TERNATE', 'TIDORE', 'SOFIFI', 'MASOHI', 'NAMLEA', 'PIRU', 'BULA',
  'SAUMLAKI', 'DOBO', 'TUAL', 'KEPULAUAN ARU',
];

const NTT_KEYWORDS = [
  'NUSA TENGGARA TIMUR', 'NTT', 'KUPANG', 'MAUMERE', 'ENDE', 'LABUAN BAJO', 'RUTENG', 'BAJAWA',
  'LARANTUKA', 'KALABAHI', 'ATAMBUA', 'SOE', 'WAINGAPU', 'WAIKABUBAK', 'LEMBATA', 'ROTE', 'SUMBA',
];

const NTB_KEYWORDS = [
  'NUSA TENGGARA BARAT', 'NTB', 'MATARAM', 'LOMBOK', 'SUMBAWA', 'BIMA', 'DOMPU', 'SUMBAWA BARAT',
];

const SUMATERA_KEYWORDS = [
  'SUMATERA', 'SUMATRA', 'ACEH', 'BANDA ACEH', 'MEDAN', 'BINJAI', 'TEBING TINGGI', 'PEMATANGSIANTAR',
  'TANJUNGBALAI', 'SIBOLGA', 'PADANG SIDEMPUAN', 'GUNUNGSITOLI', 'PEKANBARU', 'DUMAI', 'BATAM',
  'TANJUNG PINANG', 'PADANG', 'BUKITTINGGI', 'PAYAKUMBUH', 'SOLOK', 'PARIAMAN', 'SAWAHLUNTO', 'JAMBI',
  'SUNGAI PENUH', 'PALEMBANG', 'PRABUMULIH', 'PAGAR ALAM', 'LUBUKLINGGAU', 'BENGKULU', 'BANDAR LAMPUNG',
  'METRO', 'BANGKA', 'BELITUNG', 'PANGKAL PINANG', 'TANJUNG PANDAN',
];

const KALIMANTAN_KEYWORDS = [
  'KALIMANTAN', 'PONTIANAK', 'SINGKAWANG', 'SINTANG', 'PUTUSSIBAU', 'BENGKAYANG', 'SANGGAU', 'SEKADAU',
  'MELAWI', 'KAPUAS HULU', 'KAYONG UTARA', 'KUBU RAYA', 'LANDAK', 'MEMPAWAH', 'PALANGKA RAYA',
  'SAMARINDA', 'BALIKPAPAN', 'BONTANG', 'TENGGARONG', 'SANGATTA', 'TARAKAN', 'TANJUNG SELOR',
  'MALINAU', 'BANJARMASIN', 'BANJARBARU', 'MARTAPURA', 'BATULICIN', 'KOTABARU', 'AMUNTAI', 'BARABAI',
  'KANDANGAN', 'RANTAU', 'TAKENGON', 'KUALA KAPUAS', 'PURUK CAHU', 'MUARA TEWEH', 'SUKAMARA',
];

const SULAWESI_KEYWORDS = [
  'SULAWESI', 'MAKASSAR', 'UJUNG PANDANG', 'PAREPARE', 'PALOPO', 'MAJENE', 'MAMUJU', 'POLEWALI',
  'ENREKANG', 'SIDRAP', 'SOPPENG', 'WAJO', 'BONE', 'SINJAI', 'BANTAENG', 'JENEPONTO', 'TAKALAR',
  'GOWA', 'MAROS', 'PANGKAJENE', 'BARRU', 'PINRANG', 'LUWU', 'TORAJA', 'MANADO', 'BITUNG', 'TOMOHON',
  'KOTAMOBAGU', 'MINAHASA', 'PALU', 'DONGGALA', 'POSO', 'TOLI-TOLI', 'PARIGI', 'MOROWALI', 'LUWUK',
  'BANGGAI', 'GORONTALO', 'KENDARI', 'BAU-BAU', 'KOLAKA', 'WANGI-WANGI', 'RAHA', 'MALILI', 'MASAMBA',
];

const BALI_KEYWORDS = [
  'BALI', 'DENPASAR', 'BADUNG', 'KUTA', 'GIANYAR', 'TABANAN', 'BANGLI', 'KLUNGKUNG', 'KARANGASEM',
  'AMLAPURA', 'SINGARAJA', 'BULELENG', 'NEGARA', 'JEMBRANA', 'UBUD', 'SANUR', 'CANGGU', 'SEMINYAK',
];

const JABODETABEK_KEYWORDS = [
  'BANTEN', 'SERANG', 'CILEGON', 'PANDEGLANG', 'LEBAK', 'RANGKASBITUNG', 'TANGERANG',
  'TANGERANG SELATAN', 'JAKARTA', 'BOGOR', 'DEPOK', 'BEKASI',
];

const JAWA_KEYWORDS = [
  'JAWA', 'JAKARTA', 'BOGOR', 'DEPOK', 'BEKASI', 'BANDUNG', 'CIREBON', 'TASIKMALAYA', 'GARUT',
  'SUKABUMI', 'CIANJUR', 'PURWAKARTA', 'SUBANG', 'INDRAMAYU', 'MAJALENGKA', 'KUNINGAN', 'SUMEDANG',
  'BANJAR', 'CIAMIS', 'PANGANDARAN', 'SEMARANG', 'SOLO', 'SURAKARTA', 'MAGELANG', 'SALATIGA',
  'PEKALONGAN', 'TEGAL', 'BREBES', 'PEMALANG', 'BATANG', 'KENDAL', 'DEMAK', 'KUDUS', 'PATI', 'REMBANG',
  'BLORA', 'GROBOGAN', 'SRAGEN', 'KLATEN', 'BOYOLALI', 'SUKOHARJO', 'WONOGIRI', 'KARANGANYAR',
  'CILACAP', 'PURWOKERTO', 'BANYUMAS', 'PURBALINGGA', 'BANJARNEGARA', 'WONOSOBO', 'TEMANGGUNG',
  'MUNGKID', 'YOGYAKARTA', 'JOGJA', 'SLEMAN', 'BANTUL', 'GUNUNGKIDUL', 'KULON PROGO', 'SURABAYA',
  'MALANG', 'SIDOARJO', 'GRESIK', 'MOJOKERTO', 'JOMBANG', 'MADIUN', 'KEDIRI', 'BLITAR', 'TULUNGAGUNG',
  'TRENGGALEK', 'PONOROGO', 'MAGETAN', 'NGAWI', 'BOJONEGORO', 'TUBAN', 'LAMONGAN', 'BANGKALAN',
  'SAMPANG', 'PAMEKASAN', 'SUMENEP', 'BANYUWANGI', 'JEMBER', 'LUMAJANG', 'BONDOWOSO', 'SITUBONDO',
  'PROBOLINGGO', 'PASURUAN', 'BATU',
];

function includesAny(text: string, keywords: readonly string[]): boolean {
  for (const keyword of keywords) {
    if (text.includes(keyword)) return true;
  }
  return false;
}

/** Klasifikasi outlet: nama berawalan ANEMONE dianggap OUTLET, selain itu CUST_PRIBADI. */
export function classifyOutletCategory(nama: string): OutletCategory {
  const normalized = String(nama ?? '').trim().toUpperCase();
  return normalized.startsWith('ANEMONE') ? 'OUTLET' : 'CUST_PRIBADI';
}

/**
 * Estimasi standar lead time J&T berdasarkan asal entity:
 * EPIC = Denpasar (Bali), GEA = Tangerang (Banten).
 * - Sesama kota asal: 1 hari
 * - Jawa/Bali: 2-4 hari
 * - Sumatera/Kalimantan/Sulawesi/NTB: 4-5 hari
 * - Indonesia Timur (NTT/Maluku/Papua): 6-8 hari
 */
export function estimateJntLeadTimeDays(entity: string, kotaAtauNama: string): number {
  const entityKey = String(entity ?? '').trim().toUpperCase() === 'GEA' ? 'GEA' : 'EPIC';
  const text = String(kotaAtauNama ?? '').trim().toUpperCase();
  if (!text) return 3;

  if (text.includes(ORIGIN_CITY[entityKey])) return 1;

  if (includesAny(text, PAPUA_KEYWORDS)) return 8;
  if (includesAny(text, MALUKU_KEYWORDS)) return 7;
  if (includesAny(text, NTT_KEYWORDS)) return 6;
  if (includesAny(text, NTB_KEYWORDS)) return 4;

  if (includesAny(text, SUMATERA_KEYWORDS)) return 5;
  if (includesAny(text, KALIMANTAN_KEYWORDS)) return 5;
  if (includesAny(text, SULAWESI_KEYWORDS)) return 5;

  if (includesAny(text, BALI_KEYWORDS)) return entityKey === 'EPIC' ? 2 : 4;
  if (includesAny(text, JABODETABEK_KEYWORDS)) return entityKey === 'GEA' ? 2 : 3;
  if (includesAny(text, JAWA_KEYWORDS)) return 3;

  return 4;
}

function normalizeNullableText(value: string | null | undefined, maxLen: number): string | null {
  const trimmed = String(value ?? '').trim();
  if (!trimmed) return null;
  return trimmed.slice(0, maxLen);
}

function prefixForCategory(kategori: OutletCategory): string {
  return kategori === 'OUTLET' ? 'ANM-' : 'CST-';
}

async function nextOutletCode(db: MasterDb, prefix: string): Promise<{ code: string; nextSeq: number }> {
  const existingRows = await db
    .select({ kodeOutlet: masterOutlet.kodeOutlet })
    .from(masterOutlet)
    .where(ilike(masterOutlet.kodeOutlet, `${prefix}%`));

  let maxSeq = 0;
  for (const row of existingRows) {
    const code = String(row.kodeOutlet ?? '').trim().toUpperCase();
    if (!code.startsWith(prefix)) continue;
    const suffix = code.slice(prefix.length);
    if (!/^\d+$/.test(suffix)) continue;
    const n = Number(suffix);
    if (Number.isFinite(n) && n > maxSeq) maxSeq = n;
  }

  const nextSeq = maxSeq + 1;
  return { code: `${prefix}${String(nextSeq).padStart(3, '0')}`, nextSeq };
}

/**
 * Pastikan outlet terdaftar di master_outlet dan lead_time_outlet.
 * Jika sudah ada di master (pencocokan kode/nama ternormalisasi), kembalikan data kanonik.
 * Jika belum ada: generate kode unik (ANM-/CST-), insert master_outlet, dan upsert estimasi lead time J&T.
 */
export async function autoRegisterOutletAndLeadTime(
  db: MasterDb,
  input: AutoRegisterOutletInput
): Promise<AutoRegisterOutletResult> {
  const entity = String(input.entity ?? '').trim().toUpperCase() === 'GEA' ? 'GEA' : 'EPIC';
  const rawOutlet = String(input.rawOutlet ?? '').trim();
  const namaOutlet = rawOutlet.slice(0, 255);
  const kotaKab = normalizeNullableText(input.kotaKab, 150);
  const provinsi = normalizeNullableText(input.provinsi, 150);

  const resolvedMap = await resolveOutletsAndLeadTimes(db, [rawOutlet]);
  const existing = findResolvedOutlet(resolvedMap, rawOutlet);
  if (existing?.foundInMaster) {
    return {
      kodeOutlet: existing.kodeOutlet,
      namaOutlet: existing.namaOutlet,
      kategori: classifyOutletCategory(existing.namaOutlet),
      leadTimeHari: existing.leadTimeHari,
      isNewlyRegistered: false,
    };
  }

  const kategori = classifyOutletCategory(namaOutlet);
  const prefix = prefixForCategory(kategori);
  const estimateText = [kotaKab, provinsi, namaOutlet].filter(Boolean).join(' ');
  const leadTimeHari = estimateJntLeadTimeDays(entity, estimateText);

  let { code: candidate, nextSeq } = await nextOutletCode(db, prefix);

  for (let attempt = 0; attempt < 5; attempt += 1) {
    const kodeOutlet = attempt === 0 ? candidate : `${prefix}${String(nextSeq + attempt).padStart(3, '0')}`;
    try {
      const inserted = await db
        .insert(masterOutlet)
        .values({
          kodeOutlet,
          namaOutlet,
          kategori,
          kotaKab,
          provinsi,
          aktif: true,
        })
        .onConflictDoNothing()
        .returning({ kodeOutlet: masterOutlet.kodeOutlet });

      if (inserted.length > 0) {
        await db
          .insert(leadTimeOutlet)
          .values({
            kodeOutlet,
            namaOutlet,
            kotaKab,
            leadTimeHari,
            ekspedisiDefault: 'J&T',
          })
          .onConflictDoUpdate({
            target: leadTimeOutlet.kodeOutlet,
            set: {
              namaOutlet,
              kotaKab,
              leadTimeHari,
              ekspedisiDefault: 'J&T',
              updatedAt: new Date(),
            },
          });

        return {
          kodeOutlet,
          namaOutlet,
          kategori,
          leadTimeHari,
          isNewlyRegistered: true,
        };
      }

      // Konflik bisa terjadi karena outlet yang sama baru saja didaftarkan request lain,
      // atau karena kode bentrok; cek ulang lewat resolver nama/kode.
      const recheckMap = await resolveOutletsAndLeadTimes(db, [rawOutlet]);
      const recheck = findResolvedOutlet(recheckMap, rawOutlet);
      if (recheck?.foundInMaster) {
        return {
          kodeOutlet: recheck.kodeOutlet,
          namaOutlet: recheck.namaOutlet,
          kategori: classifyOutletCategory(recheck.namaOutlet),
          leadTimeHari: recheck.leadTimeHari,
          isNewlyRegistered: false,
        };
      }
    } catch (error) {
      if (attempt === 4) throw error;
    }
  }

  // Fallback terakhir: jangan gagal total; kembalikan kode kandidat agar alur simpan tetap jalan.
  candidate = `${prefix}${String(nextSeq + 5).padStart(3, '0')}`;
  return {
    kodeOutlet: candidate,
    namaOutlet,
    kategori,
    leadTimeHari,
    isNewlyRegistered: false,
  };
}
