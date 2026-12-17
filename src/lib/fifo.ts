// Mesin valuasi FIFO berbasis lot. Fungsi murni (tanpa DB) agar mudah diuji.
// Lot inbound memakai qty yang benar-benar masuk stok (qty_lolos_qc) dan
// harga lot (harga_satuan). Jika harga lot 0 / stok awal tanpa lot, dipakai
// fallback HPP master barang dan layer ditandai isFallbackHpp.

export type FifoInboundLot = {
  id: number | string;
  tanggal: string;
  noDokumen?: string | null;
  qtyLolosQc: number;
  hargaSatuan: number;
};

export type FifoOutboundEvent = {
  id: number | string;
  tanggal: string;
  qty: number;
};

export type ComputeFifoLayersParams = {
  stokAwal: number;
  fallbackHpp: number;
  inboundLots: FifoInboundLot[];
  outboundEvents: FifoOutboundEvent[];
};

export type FifoRemainingLayer = {
  tanggal: string;
  noDokumen: string | null;
  qtySisa: number;
  hargaSatuan: number;
  nilai: number;
  isFallbackHpp: boolean;
};

export type FifoOutboundValue = {
  nilaiFifo: number;
  avgHargaFifo: number;
};

export type ComputeFifoLayersResult = {
  remainingLayers: FifoRemainingLayer[];
  totalQtySisa: number;
  totalNilaiSisaFifo: number;
  avgCostFifo: number;
  outboundValues: Record<string, FifoOutboundValue>;
  fallbackHppUsed: boolean;
};

const EPS = 1e-9;

function toNum(v: unknown): number {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : 0;
}

function compareId(a: number | string, b: number | string): number {
  const na = Number(a);
  const nb = Number(b);
  if (Number.isFinite(na) && Number.isFinite(nb)) return na - nb;
  return String(a).localeCompare(String(b));
}

type Layer = {
  tanggal: string;
  noDokumen: string | null;
  qtySisa: number;
  hargaSatuan: number;
  isFallbackHpp: boolean;
};

type ReplayEvent =
  | { kind: 'INBOUND'; tanggal: string; id: number | string; lot: FifoInboundLot }
  | { kind: 'OUTBOUND'; tanggal: string; id: number | string; qty: number };

export function computeFifoLayers(params: ComputeFifoLayersParams): ComputeFifoLayersResult {
  const stokAwal = Math.max(0, toNum(params.stokAwal));
  const fallbackHpp = Math.max(0, toNum(params.fallbackHpp));
  const layers: Layer[] = [];
  let fallbackHppUsed = false;

  if (stokAwal > EPS) {
    layers.push({
      tanggal: 'STOK_AWAL',
      noDokumen: 'Stok Awal',
      qtySisa: stokAwal,
      hargaSatuan: fallbackHpp,
      isFallbackHpp: true,
    });
    fallbackHppUsed = true;
  }

  const events: ReplayEvent[] = [];
  for (const lot of params.inboundLots || []) {
    const qty = Math.max(0, toNum(lot.qtyLolosQc));
    if (qty <= EPS) continue;
    events.push({ kind: 'INBOUND', tanggal: String(lot.tanggal || ''), id: lot.id, lot });
  }
  for (const out of params.outboundEvents || []) {
    const qty = Math.max(0, toNum(out.qty));
    if (qty <= EPS) continue;
    events.push({ kind: 'OUTBOUND', tanggal: String(out.tanggal || ''), id: out.id, qty });
  }

  // Kronologis: tanggal naik, INBOUND sebelum OUTBOUND di tanggal yang sama, lalu id.
  events.sort((a, b) => {
    const byDate = a.tanggal.localeCompare(b.tanggal);
    if (byDate !== 0) return byDate;
    if (a.kind !== b.kind) return a.kind === 'INBOUND' ? -1 : 1;
    return compareId(a.id, b.id);
  });

  const outboundValues: Record<string, FifoOutboundValue> = {};

  for (const ev of events) {
    if (ev.kind === 'INBOUND') {
      const rawPrice = toNum(ev.lot.hargaSatuan);
      const hasLotPrice = rawPrice > 0;
      layers.push({
        tanggal: String(ev.lot.tanggal || ''),
        noDokumen: ev.lot.noDokumen ?? null,
        qtySisa: Math.max(0, toNum(ev.lot.qtyLolosQc)),
        hargaSatuan: hasLotPrice ? rawPrice : fallbackHpp,
        isFallbackHpp: !hasLotPrice,
      });
      if (!hasLotPrice) fallbackHppUsed = true;
      continue;
    }

    let remaining = ev.qty;
    let value = 0;
    for (const layer of layers) {
      if (remaining <= EPS) break;
      if (layer.qtySisa <= EPS) continue;
      const take = Math.min(layer.qtySisa, remaining);
      value += take * layer.hargaSatuan;
      layer.qtySisa -= take;
      remaining -= take;
    }
    if (remaining > EPS) {
      // Stok tidak cukup (mis. minus / lot belum tercatat): nilai sisa dengan fallback.
      value += remaining * fallbackHpp;
      fallbackHppUsed = true;
    }
    outboundValues[String(ev.id)] = {
      nilaiFifo: value,
      avgHargaFifo: ev.qty > EPS ? value / ev.qty : 0,
    };
  }

  const remainingLayers: FifoRemainingLayer[] = layers
    .filter((l) => l.qtySisa > EPS)
    .map((l) => ({
      tanggal: l.tanggal,
      noDokumen: l.noDokumen,
      qtySisa: l.qtySisa,
      hargaSatuan: l.hargaSatuan,
      nilai: l.qtySisa * l.hargaSatuan,
      isFallbackHpp: l.isFallbackHpp,
    }));

  const totalQtySisa = remainingLayers.reduce((acc, l) => acc + l.qtySisa, 0);
  const totalNilaiSisaFifo = remainingLayers.reduce((acc, l) => acc + l.nilai, 0);

  return {
    remainingLayers,
    totalQtySisa,
    totalNilaiSisaFifo,
    avgCostFifo: totalQtySisa > EPS ? totalNilaiSisaFifo / totalQtySisa : 0,
    outboundValues,
    fallbackHppUsed,
  };
}
