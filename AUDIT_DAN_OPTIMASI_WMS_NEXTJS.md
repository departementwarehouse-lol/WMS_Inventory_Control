# Audit Menyeluruh & Rencana Optimasi WMS Next.js (EPIC / GEA)

> **Tanggal audit:** 2026-12-16 (WITA)  
> **Lingkup:** Audit read-only terhadap source code, struktur repo, skema DB, API, UI, dan tes.  
> **Repositori:** `C:\Users\user\WMS_Inventory_Control`  
> **Dokumen pembanding proses bisnis:** instruksi audit (fitur sistem GAS lama: `mod-users.js`, `UserService.gs`, `laporan.html`, webhook AppSheet, alur DO/OTD, transfer gudang, arsip). Catatan: source code GAS lama **tidak ada di repo ini**, sehingga perbandingan "GAS lama" didasarkan pada daftar fitur acuan yang diberikan pada brief audit + bukti implementasi aktual di repo Next.js ini.  
> **Batasan audit:** Tidak ada file produksi (`src/**`, `tests/**`, `package.json`, `next.config.mjs`) yang diubah. Tidak ada nilai rahasia `.env.local` (URL Neon / `SESSION_SECRET`) yang disalin ke dokumen ini.

---

## 1. Inventaris Arsitektur Next.js + 3 Database Neon Saat Ini

### 1.1 Ringkasan stack
- **Framework:** Next.js `15.2.4` (App Router), React `19`, TypeScript strict.
- **DB/ORM:** Neon serverless (`@neondatabase/serverless`) + Drizzle ORM (`drizzle-orm`, `drizzle-kit`).
- **Auth:** Session cookie HMAC-SHA256 custom (`bcryptjs` + SHA-256 legacy fallback). Tidak ada NextAuth/middleware auth.
- **Styling:** 100% inline style React (`style={{...}}`), **tanpa** `globals.css`, **tanpa** CSS module, **tanpa** Tailwind. Total ~124 kemunculan `style={{` di `src/`.
- **Tes:** `node --import tsx --test tests` (7 file test, fokus unit util/auth/warehouse/normalize/schema; tidak ada integration/API/UI test).
- **Env (nama saja, nilai tidak dibuka):** `.env.local` ada di root; kode mewajibkan `DATABASE_URL_MASTER`, `DATABASE_URL_EPIC`, `DATABASE_URL_GEA`, `SESSION_SECRET`.

### 1.2 Pohon struktur `src/` dan `tests/`

```text
src/
  app/
    api/
      auth/
        login/route.ts
        logout/route.ts
        me/route.ts
      health/route.ts
      hr-watchlist/route.ts
      overview/route.ts
      warehouse/
        [entity]/
          inbound/route.ts
          opname/route.ts
          outbound/route.ts
          procurement/route.ts
          summary/route.ts
    epic/page.tsx
    gea/page.tsx
    hr-watchlist/
      HrWatchlistClient.tsx
      page.tsx
    layout.tsx
    login/page.tsx
    overview/
      OverviewClient.tsx
      page.tsx
    page.tsx
  components/
    WarehouseWorkspace.tsx
  db/
    index.ts
    schema/
      master.ts
      warehouse.ts
  lib/
    auth.ts
    entity.ts
    hr-watchlist.ts
    normalize.ts
    server-auth.ts
    warehouse-api.ts
    warehouse.ts

tests/
  auth.test.mjs
  db.test.mjs
  entity.test.mjs
  hr-watchlist.test.mjs
  no-gas-remnants.test.mjs
  normalize.test.mjs
  schema.test.mjs
  warehouse.test.mjs
```

**Catatan struktur penting:**
- Tidak ada `middleware.ts` / `middleware.js`.
- Tidak ada `src/app/globals.css`.
- Tidak ada route API untuk user management, master barang/outlet CRUD, laporan/export, transfer gudang, atau webhook inbound.
- Hanya 1 komponen bersama: `WarehouseWorkspace.tsx` (dipakai EPIC & GEA).

### 1.3 Inventaris Database Neon (3 DB)

| DB | Env key (nama saja) | Skema kode | Tabel |
|---|---|---|---|
| `DB_MASTER` | `DATABASE_URL_MASTER` | `src/db/schema/master.ts` | `users`, `master_outlet`, `lead_time_outlet`, `hr_watchlist`, `app_config` |
| `DB_EPIC` | `DATABASE_URL_EPIC` | `src/db/schema/warehouse.ts` (shared) | `master_barang`, `inbound_log`, `outbound_log`, `stock_opname`, `pengajuan_order` |
| `DB_GEA` | `DATABASE_URL_GEA` | `src/db/schema/warehouse.ts` (shared) | `master_barang`, `inbound_log`, `outbound_log`, `stock_opname`, `pengajuan_order` |

**Detail skema penting (berdasarkan kode):**
- `users`: `username` unique, `password_hash`, `nama_lengkap`, `role` (string), `aktif` boolean. **Tidak ada field scope gudang/entitas**.
- `master_outlet` / `lead_time_outlet`: keyed by `kode_outlet` (unique). `lead_time_outlet.lead_time_hari` default 3.
- `outbound_log`: punya index `no_do`, `tanggal_order`, `kode_outlet`, `kode_barang`, `status`. **Tidak ada index** pada `inbound_log` (kode/tanggal), `stock_opname` (kode/periode/status), `pengajuan_order` (status/tanggal).
- `stock_opname.status_rekonsiliasi` default `OPEN`; approval dicatat via update status + alasan + pic (tanpa kolom approved_by/approved_at terpisah).
- `inbound_log` menyimpan `qty_diterima`, `qty_lolos_qc`, `qty_reject`, `status_qc` (string bebas). **Tidak ada pemisahan lokasi/stok karantina vs stok aktif** sebagai tabel/kolom terpisah.
- Koneksi DB dibuat lazy via Proxy; query via Neon HTTP driver (`drizzle-orm/neon-http`).

### 1.4 Inventaris Route Halaman, API, Metode, RBAC, dan DB yang Disentuh

#### Halaman (App Router)

| Route | File | Guard/Akses | DB disentuh | Catatan |
|---|---|---|---|---|
| `/` | `src/app/page.tsx` | Cek session server-side; redirect | (tidak langsung; baca cookie session) | Redirect ke `/overview` jika login, else `/login`. |
| `/login` | `src/app/login/page.tsx` | Publik; auto-redirect jika sudah login (`/api/auth/me`) | via API auth | Form username/password. |
| `/overview` | `src/app/overview/page.tsx` + `OverviewClient.tsx` | Server-side: redirect ke `/login` jika tanpa session | via `/api/overview`, `/api/auth/logout` | Executive overview EPIC+GEA. |
| `/epic` | `src/app/epic/page.tsx` | Server-side: redirect ke `/login` jika tanpa session | via `/api/warehouse/epic/*` | Workspace gudang EPIC. |
| `/gea` | `src/app/gea/page.tsx` | Server-side: redirect ke `/login` jika tanpa session | via `/api/warehouse/gea/*` | Workspace gudang GEA. |
| `/hr-watchlist` | `src/app/hr-watchlist/page.tsx` + `HrWatchlistClient.tsx` | **Tidak ada redirect server-side**; halaman tetap render saat belum login. Data master outlet hanya di-load server-side jika role SPV. | `DB_MASTER` (`master_outlet`) saat SPV; client memanggil `/api/hr-watchlist` | Risiko: user non-login tetap melihat shell halaman; GET API HR watchlist saat ini publik (lihat temuan keamanan). |

#### API Routes

| Endpoint | Method | Auth/RBAC | DB disentuh | Fungsi utama |
|---|---|---|---|---|
| `/api/health` | `GET` | Publik (tanpa auth) | `DB_MASTER`, `DB_EPIC`, `DB_GEA` (`SELECT 1`) | Health check konektivitas 3 DB. |
| `/api/auth/login` | `POST` | Publik | `DB_MASTER.users` (read) | Validasi username aktif + password (bcrypt/SHA-256 legacy), set cookie session. |
| `/api/auth/logout` | `POST` | Publik (idempotent clear cookie) | - | Hapus cookie session. |
| `/api/auth/me` | `GET` | Wajib session cookie valid | - (verifikasi token saja) | Return user sesi saat ini. |
| `/api/overview` | `GET` | Wajib session login (role apa pun) | `DB_EPIC.outbound_log`, `DB_GEA.outbound_log`, `DB_MASTER.lead_time_outlet` | Agregasi DO unik bulanan/tahunan, KPI gabungan EPIC+GEA, tren, daftar delay. |
| `/api/hr-watchlist` | `GET` | **Tanpa auth** (langsung query) | `DB_MASTER.hr_watchlist` | List watchlist (filter status/q). |
| `/api/hr-watchlist` | `POST` | Wajib login + **role SPV** | `DB_MASTER.hr_watchlist`, `DB_MASTER.master_outlet` (lookup) | Create/upsert cabang watchlist by `kodeOutlet`. |
| `/api/hr-watchlist` | `PATCH` | Wajib login + **role SPV** | `DB_MASTER.hr_watchlist` | Update status/tanggal/catatan. |
| `/api/hr-watchlist` | `DELETE` | Wajib login + **role SPV** | `DB_MASTER.hr_watchlist` | Hapus watchlist by `kodeOutlet`. |
| `/api/warehouse/[entity]/summary` | `GET` | Wajib session login (role apa pun). Validasi entity EPIC/GEA. | DB gudang sesuai entity: `master_barang`, `inbound_log`, `outbound_log`, `stock_opname` | Hitung saldo stok real-time + KPI bulan berjalan. |
| `/api/warehouse/[entity]/inbound` | `GET` | Wajib session login (role apa pun) | DB gudang entity: `inbound_log` | List inbound (filter month/q, limit max 200). |
| `/api/warehouse/[entity]/inbound` | `POST` | Wajib session login (role apa pun) | DB gudang entity: `master_barang` (cek SKU), `inbound_log` (insert) | Input penerimaan + QC. |
| `/api/warehouse/[entity]/outbound` | `GET` | Wajib session login (role apa pun) | DB gudang entity: `outbound_log` | List DO (filter month/q/status, limit max 300). |
| `/api/warehouse/[entity]/outbound` | `POST` | Wajib session login (role apa pun) | DB gudang entity: `master_barang`, `inbound_log`, `outbound_log`, `stock_opname`; `DB_MASTER.master_outlet`, `DB_MASTER.lead_time_outlet` | Buat DO (status DRAFT), validasi SKU aktif, cek saldo stok. |
| `/api/warehouse/[entity]/outbound` | `PATCH` | Wajib session login (role apa pun) | DB gudang entity: `outbound_log` (read+update per row) | Transisi status DO (DRAFT->PICKED->DISPATCHED->DELIVERED/CANCELLED), set tanggal/resi/selisih hari. |
| `/api/warehouse/[entity]/opname` | `GET` | Wajib session login (role apa pun) | DB gudang entity: `stock_opname` | List opname (filter periode, limit max 300). |
| `/api/warehouse/[entity]/opname` | `POST` | Wajib session login (role apa pun) | DB gudang entity: `master_barang`, `stock_opname` | Input hasil hitung fisik (status OPEN, selisih dihitung server). |
| `/api/warehouse/[entity]/opname` | `PATCH` | Wajib login + **role SPV** | DB gudang entity: `stock_opname` | Approve rekonsiliasi (`OPEN -> APPROVED`) wajib alasan. |
| `/api/warehouse/[entity]/procurement` | `GET` | Wajib session login (role apa pun) | DB gudang entity: `pengajuan_order` | List PO supplier (filter q/status). |
| `/api/warehouse/[entity]/procurement` | `POST` | Wajib session login (role apa pun) | DB gudang entity: `master_barang`, `pengajuan_order` | Buat pengajuan PO supplier. |
| `/api/warehouse/[entity]/procurement` | `PATCH` | Wajib session login (role apa pun) | DB gudang entity: `pengajuan_order` | Update realisasi/status PO. |

**Endpoint yang TIDAK ADA (gap):** `/api/users/*`, `/api/master-barang/*`, `/api/master-outlet/*`, `/api/warehouse/[entity]/transfer`, `/api/warehouse/[entity]/report|export|archive`, webhook AppSheet (`INBOUND_PUTAWAY`), API cetak PDF.

---

## 2. Matriks Perbandingan Proses Bisnis (GAS Lama vs Next.js Baru)

Skala status: **Setara/Lebih Baik** = kebutuhan inti terpenuhi atau lebih kuat; **Parsial** = ada fondasi tapi belum setara operasional; **Belum Ada** = tidak ditemukan di kode.

| Area | Sistem GAS Lama (acuan brief) | Sistem Next.js Baru (bukti kode) | Status | Gap / Dampak Operasional | Prioritas |
|---|---|---|---|---|---|
| **Autentikasi dasar** | Login web app | Login username/password, cookie session HMAC, bcrypt + fallback SHA-256 legacy, logout, `/api/auth/me` | **Setara/Lebih Baik (inti)** | Fondasi auth ada. Namun belum ada audit login, lockout/rate limit, reset password, dan manajemen sesi aktif. | Sedang |
| **Role user** | `SPV/SUPERVISOR`, `STAFF`, `HOD`, `FINANCE` | Role aktual di kode: `SPV`, `STAFF`, `VIEWER` (validasi tipe string; seed/contoh test pakai ini). Tidak ada `SUPERVISOR` alias handling, `HOD`, `FINANCE`. | **Parsial (gap penting)** | Role bisnis lama tidak terpetakan penuh. Risiko: user HOD/FINANCE tidak bisa diposisikan sesuai hak akses; kebijakan approval/reporting lintas fungsi tidak bisa ditegakkan. | **Tinggi** |
| **Akses per gudang (`EPIC`/`GEA`/`ALL`)** | Pembatasan akses per gudang | Tidak ada field scope entitas di `users`/session. Semua user login bisa akses `/epic` dan `/gea` serta semua API warehouse entity. | **Belum Ada** | Pelanggaran least-privilege: staff gudang EPIC bisa baca/tulis GEA (dan sebaliknya). Risiko operasional & audit trail. | **Tinggi** |
| **Manajemen user (USERS_LIST/CREATE/UPDATE)** | `mod-users.js` & `UserService.gs` | Tidak ada API/UI manajemen user. User hanya ada di tabel `users` (DB_MASTER). | **Belum Ada** | Onboarding/offboarding, reset role, nonaktifkan user bergantung akses DB manual. Tidak aman untuk operasional harian. | **Tinggi** |
| **Master data (barang/outlet/lead time)** | Dikelola di sistem lama (Sheet/App) | Ada tabel master di DB, tapi **tidak ada CRUD UI/API**. Outbound hanya membaca master outlet/lead time; inbound/outbound/opname/procurement mewajibkan SKU sudah ada. | **Parsial** | Operasional terhambat saat tambah SKU/outlet baru/ubah lead time; butuh intervensi DB manual. | **Tinggi** |
| **Inbound + QC** | Input inbound + QC | Ada endpoint + form inbound: simpan `qty_diterima`, `qty_lolos_qc`, `qty_reject`, `status_qc`, PIC otomatis dari session. Saldo stok memakai `qty_lolos_qc`. | **Setara (inti)** | Cocok untuk penerimaan dasar. Belum ada edit/void/audit log, nomor dokumen unik, dan lampiran bukti. | Sedang |
| **Pemisahan stok aktif vs karantina** | Karantina (hold QC / rijek / lebih supplier) | Hanya angka `qtyReject`/`statusQc` di log; **tidak ada stok karantina** terpisah, tidak ada lokasi karantina, tidak ada alur release/reject disposition. | **Parsial / belum setara** | Barang reject/hold tidak terlacak sebagai posisi stok karantina; berisiko tercampur secara proses. | **Tinggi** |
| **Integrasi AppSheet mobile (`INBOUND_PUTAWAY` / webhook)** | Ada integrasi mobile/webhook | Tidak ada endpoint webhook, tidak ada token integrasi, tidak ada mapping payload AppSheet. | **Belum Ada** | Input lapangan tetap manual di web; double entry & delay data. | **Tinggi** (jika operasional gudang bergantung mobile) |
| **Outbound DO - alur status** | `DRAFT -> PICKED -> DISPATCHED -> DELIVERED` | Diimplementasikan (`OUTBOUND_STATUS_FLOW` + `canTransitionOutboundStatus`, endpoint PATCH). Cancel diizinkan dari DRAFT/PICKED/DISPATCHED. | **Setara** | Alur status inti sudah benar. | Rendah |
| **Pemotongan stok (timing)** | Acuan: pemotongan saat `PICKED` (best practice WMS) vs saat input | Stok "dipotong" saat **POST DO (DRAFT dibuat)** karena saldo dihitung dari semua outbound non-cancelled (`status != CANCELLED`) dan POST menolak jika qty > saldo. | **Berbeda / perlu keputusan bisnis** | Secara kontrol oversell bagus (stok langsung di-reserve), tapi tidak sesuai definisi "potong saat PICKED". Bisa membingungkan operator & laporan. Perlu penegasan aturan bisnis. | **Tinggi** (kejelasan aturan) |
| **Rollback stok saat CANCELLED** | Rollback saat cancel | **Efektif setara** karena saldo dihitung real-time dan CANCELLED dikecualikan dari agregasi outbound. Tidak ada mutasi stok terpisah yang perlu dibalik. | **Setara (dengan catatan desain)** | Aman secara formula; tetapi karena tidak ada ledger mutasi stok, audit "kapan dipotong/dikembalikan" terbatas. | Sedang |
| **OTD / Lead time / selisih hari** | Kalkulasi SLA `Lead_Time_Hari` | `lead_time_outlet` di master; outbound ambil lead time saat create; saat DELIVERED hitung `selisihHari = actualDays(tanggalOrder->tglAktualTiba) - leadTimeHari`; overview hitung on-time/delay. | **Setara/Lebih Baik (inti)** | Rumus ada dan dipakai di overview. Namun `lead_time_hari` bisa null/0 fallback, dan tidak ada validasi kronologi tanggal (mis. actual tiba sebelum order). | Sedang |
| **Transfer antar gudang (`EPIC <-> GEA`)** | `TRANSFER_GUDANG` lintas DB | Tidak ada endpoint/model/UI transfer. Dua DB gudang terpisah tanpa transaksi lintas-DB. | **Belum Ada** | Perpindahan stok antar gudang harus manual (keluar-masuk dua sisi) berisiko selisih. | **Tinggi** |
| **Laporan / cetak PDF / export CSV-Excel** | `laporan.html`, cetak PDF, export | Tidak ada modul laporan/export/cetak. Hanya layar overview & tabel workspace. | **Belum Ada** | Supervisi/arsip manual; rekap bulanan harus olah data sendiri. | **Tinggi** |
| **Arsip periode** | Ada arsip periode | Tidak ada fitur arsip/snapshot periode. | **Belum Ada** | Risiko data periode "bergerak" saat koreksi/backdate; sulit audit akhir bulan. | Sedang |
| **HR Watchlist (tambahan)** | (tidak disebut di daftar lama, tapi operasional) | Ada modul HR watchlist (list/filter/create/upsert/patch/delete, SPV-only write, integrasi master_outlet). | **Lebih Baik / fitur baru** | Nilai tambah. Namun ada gap auth pada GET (lihat keamanan). | Sedang (perbaiki security) |

### 2.2 Prioritas Operasional (untuk Supervisor & 3 Staff Gudang)

#### Prioritas Tinggi
1. **Kontrol akses role + scope gudang (SPV/STAFF/HOD/FINANCE + EPIC/GEA/ALL).** Saat ini semua user login bisa akses & input ke dua gudang.
2. **Manajemen user (list/create/update/nonaktif/reset password).** Tanpa ini admin tidak bisa operasional mandiri.
3. **Master data operasional (SKU/barang, outlet, lead time) via UI/API terkontrol.** Saat ini tergantung input DB manual.
4. **Kejelasan & kontrol aturan stok outbound (reserve vs picked).** Saat ini stok di-reserve saat DO DRAFT dibuat; perlu disepakati & dikomunikasikan/diubah sesuai SOP.
5. **Pemisahan stok aktif vs karantina + alur disposition.** QC reject/hold belum punya lokasi/stok terpisah.
6. **Transfer antar gudang EPIC <-> GEA** dengan jejak audit (dua sisi, anti double-post).
7. **Laporan operasional + export CSV/Excel + cetak PDF** (stok, inbound, outbound/OTD, opname, PO).
8. **Proteksi endpoint HR Watchlist GET** (saat ini publik tanpa session).

#### Prioritas Sedang
1. Hardening race condition stok (oversell saat create DO paralel) & atomicity update status DO.
2. Index DB tambahan untuk inbound/opname/procurement & query summary berbasis tanggal.
3. Audit trail (siapa buat/ubah/cancel, before-after) untuk transaksi gudang.
4. Validasi kronologi tanggal DO (order <= pick <= dispatch <= actual tiba).
5. Arsip/snapshot periode & kebijakan koreksi data.
6. Webhook/AppSheet inbound putaway (jika proses mobile dipakai aktif).

#### Prioritas Rendah
1. Pagination UI server-side / virtualisasi tabel untuk data besar.
2. Peningkatan UX kecil (toast non-blocking, autocomplete SKU/outlet, simpan filter).
3. PWA/offline mode untuk lantai gudang (setelah API stabil).

---

## 3. Evaluasi Arsitektur Web, Keamanan & Performa Query Database

### 3.1 Temuan Performa / Query (Drizzle + Neon Serverless)

| Temuan | Bukti kode | Dampak | Rekomendasi |
|---|---|---|---|
| **Ringkasan stok menghitung saldo dengan scan/agregasi luas** | `summary/route.ts`: ambil *semua* `master_barang`, agregasi *seluruh* `inbound_log` group by kode, *seluruh* `outbound_log` non-cancelled group by kode, *seluruh* `stock_opname` APPROVED group by kode; lalu ambil transaksi bulan berjalan. | Beban naik linear terhadap ukuran data; latency endpoint summary akan memburuk. | Tambah tabel/materialized "stock balance" / snapshot per SKU; atau agregasi incremental; cache per entity+TTL singkat; batasi hanya SKU aktif; pertimbangkan SQL tunggal agregasi terpusat. |
| **Overview memuat 1 tahun penuh outbound dari 2 DB + semua lead_time_outlet** | `overview/route.ts`: `SELECT ... FROM outbound_log WHERE tanggal_order BETWEEN start/end` untuk EPIC & GEA, plus semua `lead_time_outlet`. | OK di awal, berat saat data tahunan besar. | Tambah index komposit yang sesuai pola (tanggal_order, status/no_do); agregasi di SQL (COUNT DISTINCT no_do per bulan/status) bukan tarik semua rows ke app; cache hasil overview per year-month. |
| **Tidak ada pagination server-side nyata pada list transaksi** | Inbound limit default 100/max 200; outbound 150/max 300; opname 200/max 300; procurement 200/max 300. Tidak ada cursor/offset. | Data lama tak terjangkau; UI berat saat limit besar. | Cursor pagination (`id/tanggal`), filter default periode, total count terpisah opsional. |
| **N+1 update status outbound** | `outbound/route.ts` PATCH: `select` semua rows by noDo/id, lalu loop `update ... where id=row.id` satu per satu. | Latency naik per line item DO; rawan partial update saat error tengah jalan. | Update set-based `WHERE no_do = ? AND status = currentStatus` (atomic) + returning; bungkus dalam transaksi. |
| **Cek saldo outbound = 4 query per request** | `getCurrentSaldo()` di outbound POST: 4 query (barang/inbound agg/outbound agg/opname agg). | Masih wajar per request, tapi jadi masalah saat konkurensi (lihat race condition). | Gabungkan ke 1 query SQL agregasi; gunakan transaksi/lock logis saat create DO. |
| **Index DB belum lengkap** | Index ada di `outbound_log` saja. `inbound_log` tidak ada index `tanggal/kode_barang`; `stock_opname` tidak ada index `periode/kode_barang/status_rekonsiliasi`; `pengajuan_order` tidak ada index `status/tanggal_pengajuan/kode_barang`. | Filter bulan/SKU jadi sequential scan seiring membesar. | Tambah index: `inbound_log(tanggal)`, `inbound_log(kode_barang)`, `stock_opname(periode)`, `stock_opname(kode_barang, status_rekonsiliasi)`, `pengajuan_order(tanggal_pengajuan)`, `pengajuan_order(status)`. |
| **Tidak ada strategi caching / revalidate** | Semua fetch client `cache: 'no-store'`; API selalu hit DB. | Beban DB naik; biaya Neon meningkat. | Cache server-side pendek untuk summary/overview (mis. 15-60 detik) + invalidasi saat mutasi; pertimbangkan route handler `revalidate`/tag. |

### 3.2 Atomicity / Race Condition

| Risiko | Bukti | Severity | Rekomendasi |
|---|---|---|---|
| **Oversell saat create DO paralel (race condition)** | Outbound POST: baca saldo (`getCurrentSaldo`) lalu insert DO DRAFT terpisah; tidak ada transaksi/lock. Dua request simultan bisa lolos cek saldo yang sama. | **Tinggi** | Gunakan transaksi DB + pola atomic check-and-insert (mis. insert dengan guard saldo via CTE/SQL tunggal) atau lock per `entity+kode_barang` (advisory lock / serialized mutation queue). Catatan: Neon HTTP mendukung transaction batching terbatas; perlu desain yang kompatibel driver. |
| **Partial status update DO multi-row** | PATCH outbound loop per row tanpa transaksi. | **Tinggi** | Satu statement update set-based; transaksi; idempotency check `WHERE status=current`. |
| **Create inbound/procurement/opname non-idempotent** | POST tidak pakai idempotency key/unique business key (kecuali `no_po_supplier` unique). Inbound `noDokumen` tidak unique. | Sedang | Idempotency key / unique constraint bisnis (`entity+no_dokumen+kode_barang` atau nomor dokumen unik). |
| **Konsistensi transfer lintas DB (future)** | Belum ada fitur transfer; arsitektur 2 DB terpisah (EPIC/GEA). | Tinggi (saat fitur dibangun) | Desain saga/compensation + outbox log; jangan klaim transaksi lintas Neon DB. |

### 3.3 Keamanan (Auth, Session, RBAC, Validasi)

| Temuan | Bukti | Severity | Rekomendasi |
|---|---|---|---|
| **`/api/hr-watchlist` GET tidak butuh login** | Handler GET langsung query DB tanpa `getSessionFromCookies()`. Halaman `/hr-watchlist` juga tidak redirect server-side saat belum login. | **Tinggi** | Wajibkan session untuk GET (minimal login; atau SPV sesuai kebijakan). Tambah guard di page server component. |
| **Tidak ada RBAC per-entity / per-aksi pada warehouse API** | `requireWarehouseContext()` hanya cek "sudah login" + entity valid; tidak cek role maupun scope gudang. Semua role login bisa POST/PATCH inbound/outbound/procurement. | **Tinggi** | Tambah policy: role + entity scope (`ALL/EPIC/GEA`) + permission matrix per aksi (view/create/update/approve). |
| **Manajemen user tidak ada (privilege lifecycle lemah)** | Tidak ada endpoint user; role disimpan string bebas. | Tinggi | Tambah modul user admin-only (SPV/SUPERVISOR), hash password server-side, audit log. |
| **Session cookie: baik dasar, tapi minim hardening** | `httpOnly: true`, `sameSite: 'lax'`, `secure` di production, expiry 8 jam, signature HMAC-SHA256. Namun tidak ada CSRF token, tidak ada rotation/refresh, tidak ada revocation/session store, tidak ada rate-limit login. | Sedang | Tambah rate limit login, CSRF token/double-submit untuk mutation (atau strict same-site + Origin check), session versioning (`token_version` di user) agar bisa revoke, audit login gagal. |
| **Tidak ada middleware pusat** | Tidak ada `middleware.ts`; proteksi tersebar per route/page. | Sedang | Tambah middleware untuk proteksi halaman privat + matcher; tetap pertahankan guard di API (defense in depth). |
| `/api/health` publik mengekspos status koneksi DB | Mengembalikan status per DB dan pesan error saat gagal. | Rendah-Sedang | Batasi detail error ke internal only; endpoint publik cukup "ok/degraded" tanpa pesan error mentah. |
| **Validasi input belum ketat/seragam** | Beberapa field string tidak dibatasi panjang; tanggal/enum sebagian longgar; `PATCH outbound` menerima `id`/`noDo` tanpa normalisasi ketat; query `ilike` pakai interpolasi pola (Drizzle parameterized umumnya aman, tapi tetap perlu batas panjang input). | Sedang | Gunakan schema validation (zod) terpusat, batas panjang, whitelist enum, validasi tanggal kronologis. |
| **Kebocoran detail error di non-production** | Banyak endpoint kirim `detail: message` saat `NODE_ENV !== 'production'`. | Rendah | Pastikan production benar; logging terstruktur server-side. |
| **Tidak ada audit log transaksi** | Mutasi penting (inbound/outbound/opname/procurement) tidak simpan audit event. | Sedang | Tabel `audit_log` (who, when, entity, action, before/after, ref id). |

### 3.4 Catatan Kualitas Kode / Arsitektur

- **Positif:** Pemisahan schema master vs warehouse jelas; helper normalisasi entity/tanggal/angka cukup baik; formula stok real-time transparan; status flow outbound punya guard transisi; ada test unit untuk util penting.
- **Keterbatasan:** Business logic ada di route handlers (sulit di-test/integrasi), tidak ada service layer; tidak ada migration SQL versioned di repo (hanya drizzle config + schema TS); tidak ada observability (structured log/metrics).
- **Konsistensi role:** UI opname menampilkan "Approve (SPV)" tapi API juga cek SPV (bagus). Namun role lain tidak dibatasi granular.

---

## 4. Audit CSS, Desain Sistem & Ergonomi UI/UX (PC & Mobile)

### 4.1 Temuan Utama Styling

| Area | Temuan (bukti) | Dampak |
|---|---|---|
| **Pendekatan styling** | 100% inline style pada komponen/page (`layout.tsx`, `login/page.tsx`, `OverviewClient.tsx`, `WarehouseWorkspace.tsx`, `HrWatchlistClient.tsx`). Tidak ada `globals.css`, CSS module, Tailwind, atau theme provider. | Duplikasi tinggi, sulit konsistensi, sulit dark-mode/print/responsive tweak, bundle JS berisi objek style berulang. |
| **Design token tidak terpusat** | Warna brand di-hardcode berulang: EPIC `#EA580C`, GEA `#1D4ED8`. Warna status/netral juga tersebar (`#111827`, `#6b7280`, `#d1d5db`, dll.) di banyak objek style lokal. | Risiko drift warna/spacing; perubahan brand butuh edit banyak tempat. |
| **Layout root minimal** | `layout.tsx` hanya set body margin/font/background inline; tidak ada CSS reset, font import, `meta viewport` eksplisit (Next may default, tapi perlu dipastikan), focus-visible style global. | Aksesibilitas keyboard/focus dan konsistensi baseline antar browser kurang terjamin. |
| **Responsivitas** | Ada `overflowX:auto` pada tabel (bagus) dan grid `repeat(auto-fit, minmax(...))` pada KPI/form (bagus). Namun header action, filter row, dan tabel padat masih berisiko sempit di HP; tidak ada breakpoint khusus mobile untuk menyembunyikan kolom non-kritis. | Operator gudang di HP harus scroll horizontal sering; aksi penting bisa turun jauh. |
| **Kepadatan informasi / ergonomi operator** | `WarehouseWorkspace.tsx` memuat 5 tab + banyak form + tabel dalam satu file/client component besar. Form inbound/outbound/opname/procurement butuh input kode manual (tanpa autocomplete SKU/outlet). Aksi DO/Opname/PO pakai `window.prompt/confirm`. | Input rawan typo, lambat di mobile, tidak ramah scan/kerja cepat; prompt browser buruk untuk UX & validasi. |
| **Konsistensi komponen** | Ada pola serupa (badge, panel, button, table, status pill) tapi diimplementasi ulang di Overview, Workspace, HR Watchlist. Status pill mapping ada di Workspace, tidak dipakai konsisten di Overview/HR. | Inkonsistensi visual & perilaku (hover/focus/disabled/loading). |
| **Aksesibilitas** | Label form sebagian baik. Namun tombol ikon/aksi minim `aria-label`, status warna saja (merah/hijau/amber) tanpa ikon/teks pendukung yang konsisten, focus ring default browser bisa tidak jelas karena border custom. | Sulit untuk aksesibilitas keyboard/screen reader; risiko salah baca status. |
| **Feedback UX** | Pakai pesan box lokal `ok/err` (bagus ada feedback). Loading state global per halaman (`Memuat...`), bukan skeleton/inline per aksi. Error kadang generik. | User tidak tahu bagian mana yang sedang dimuat; potensi klik ganda. |
| **Konten/i18n kecil** | Ada teks tombol "Simpan Inbound" dll, tapi juga ada karakter aneh di login heading (`�?"` terlihat di source) yang perlu dibersihkan. | Kualitas polish UI turun. |

### 4.2 Evaluasi Khusus terhadap Kebutuhan WMS

- **Warna entitas (sudah sesuai acuan):** EPIC `#EA580C` dan GEA `#1D4ED8` dipakai di badge/header/tab. Perlu dijadikan token tunggal.
- **Tabel data gudang:** cocok untuk desktop; untuk mobile perlu mode kartu (card list) atau kolom prioritas + sticky first column.
- **Form input lapangan:** perlu default tanggal hari ini WITA, autocomplete kode barang/outlet, validasi inline, dan aksi cepat (scan barcode nanti).
- **Status badge:** sudah ada pill warna, tetapi perlu standar semantik (success/warning/danger/info/neutral) yang reusable.

### 4.3 Rekomendasi CSS/UI Konkret (tanpa implementasi di audit ini)

1. **Buat `src/app/globals.css` sebagai pusat design token & base style.**
   - Token wajib:
     - `--color-epic: #EA580C;`
     - `--color-gea: #1D4ED8;`
     - netral (`--bg`, `--surface`, `--border`, `--text`, `--muted`), status (`--success/warn/danger/info`), radius, shadow, spacing, font-size.
   - Base: reset ringan, `box-sizing`, body font, `:focus-visible` ring, style tabel/form/button default, utility class kecil (`.panel`, `.btn`, `.btn-primary`, `.badge`, `.table-wrap`).
2. **Ekstrak komponen UI kecil bersama** (mis. `AppShell`, `PageHeader`, `StatusPill`, `KpiCard`, `DataTable`, `FormField`, `Toast`). Gunakan token CSS, bukan objek style per file.
3. **Pecah `WarehouseWorkspace.tsx` (611 baris) per tab** agar maintainable: `StockTab`, `InboundTab`, `OutboundTab`, `OpnameTab`, `ProcurementTab` + hook data per tab.
4. **Mobile-first untuk operator gudang:**
   - Tabel jadi card list di <768px (kode/nama/qty/status/aksi utama terlihat dulu).
   - Tombol aksi sticky di bawah untuk form utama; input & tombol min height 44px.
   - Filter/search collapsible.
5. **Ganti `window.prompt/confirm`** dengan modal/form inline (validasi, tanggal picker, no resi, alasan approval/cancel).
6. **Autocomplete & guard input:** dropdown/search SKU dan outlet dari master (server endpoint), tampilkan nama otomatis, cegah kode bebas salah ketik.
7. **Aksesibilitas:** kontras badge dicek WCAG AA, tambahkan ikon/label status, `aria-busy` saat loading, keyboard focus jelas.
8. **Kebersihan visual:** perbaiki karakter rusak di heading login, samakan copywriting, tambahkan empty-state yang menjelaskan aksi berikutnya.

---

## 5. Roadmap Optimasi Terstruktur (Gelombang 4)

Roadmap ini disusun agar bisa langsung dipakai sebagai sprint eksekusi berikutnya. Setiap gelombang sebaiknya ditutup dengan test + verifikasi build.

### Gelombang 4A �?" Stabilitas Keamanan, Akses, dan Kebenaran Stok (Prioritas Tinggi)

**Tujuan:** menutup risiko operasional paling berbahaya sebelum tambah fitur baru.

**Ruang lingkup:**
1. **RBAC & scope gudang**
   - Definisikan role final: `SPV` (atau alias `SUPERVISOR`), `STAFF`, `HOD`, `FINANCE` + `VIEWER` jika masih dipakai.
   - Tambah scope akses user: `EPIC` / `GEA` / `ALL`.
   - Terapkan policy matrix di API + page guard (`/epic`, `/gea`, `/hr-watchlist`, mutasi/approve).
2. **Hardening auth/session**
   - Proteksi `GET /api/hr-watchlist` dan halaman HR watchlist (minimal login; write tetap SPV).
   - Tambah middleware proteksi route privat (defense in depth).
   - Rate limit login, cek Origin untuk mutation, session revocation/versioning.
3. **Manajemen user (minimal MVP)**
   - API + UI admin: list/create/update/nonaktif/reset password/role/scope.
   - Audit log perubahan user.
4. **Kebenaran stok & atomicity**
   - Putuskan SOP: reserve saat DRAFT atau potong saat PICKED; implementasikan konsisten di kode + UI label.
   - Perbaiki race condition create DO (atomic guard) dan PATCH DO multi-row (set-based/transaction).
   - Tambah validasi kronologi tanggal dan idempotency key untuk dokumen.
5. **Index DB prioritas**
   - Tambah index inbound/opname/procurement; evaluasi index komposit overview/summary.

**Definition of Done 4A:**
- User non-privilege tidak bisa akses entity/aksi terlarang.
- HR watchlist tidak bisa dibaca publik.
- Tidak ada oversell pada uji konkurensi create DO.
- Status DO multi-item update atomik.
- Ada test untuk policy RBAC + transisi stok.

### Gelombang 4B �?" Penutupan Gap Proses Bisnis Gudang (Prioritas Tinggi-Menengah)

**Tujuan:** menyamai proses operasional GAS lama yang kritikal.

**Ruang lingkup:**
1. **Master data UI/API**: CRUD master barang, master outlet, lead time outlet (role terkontrol).
2. **Karantina & inbound lanjutan**
   - Model stok/penempatan karantina (hold QC/reject/lebih supplier).
   - Alur disposition: quarantine -> release to active / return supplier / scrap.
   - Integrasi webhook `INBOUND_PUTAWAY` (token, signature, idempotency, mapping payload AppSheet).
3. **Transfer antar gudang EPIC <-> GEA**
   - Dokumen transfer (draft/dispatch/receive/cancel).
   - Mutasi OUT source & IN destination dengan audit trail; strategi kompensasi karena lintas 2 DB.
4. **Laporan & export**
   - Modul laporan stok, inbound, outbound/OTD, opname, procurement.
   - Export CSV/Excel; cetak PDF (print stylesheet/template).
   - Filter periode, entitas, status, outlet/SKU.
5. **Arsip periode**
   - Snapshot KPI/stok akhir periode (read-only), log penutupan periode.

**Definition of Done 4B:**
- SKU/outlet/lead time bisa dikelola tanpa akses DB manual.
- Transfer antar gudang menghasilkan jejak lengkap dua sisi.
- Supervisor bisa export/print laporan periode tanpa olah manual.
- Ada strategi karantina yang tervalidasi operasional.

### Gelombang 4C �?" Optimasi CSS/UI/UX & Performa Lanjutan

**Tujuan:** membuat aplikasi cepat, konsisten, dan nyaman dipakai 3 staff gudang di PC/HP.

**Ruang lingkup:**
1. **Design system CSS terpusat**
   - Tambah `src/app/globals.css` (tokens, reset, komponen dasar).
   - Refactor inline style bertahap ke class + komponen reusable.
2. **Refactor UI workspace**
   - Pecah `WarehouseWorkspace.tsx` per tab/hook.
   - Ganti prompt/confirm dengan modal.
   - Tambah autocomplete SKU/outlet, default WITA, validasi inline.
3. **Mobile ergonomics**
   - Card list mobile, sticky action bar, target sentuh 44px, filter collapsible.
4. **Performa frontend/data**
   - Pagination/cursor, debounce search, fetch per tab aktif, cache SWR/React Query (opsional) atau revalidate server.
   - Virtualisasi tabel jika data besar.
5. **Observability & QA**
   - Structured logging, error tracking, health detail internal.
   - Tambah integration test API (auth/RBAC/stock/race) dan e2e smoke flow utama.

**Definition of Done 4C:**
- Tidak ada inline style kritikal yang duplikatif; token warna EPIC/GEA terpusat.
- Alur DO/inbound/opname/procurement bisa diselesaikan nyaman di layar HP.
- P95 load summary/overview membaik (diukur sebelum/sesudah).
- Ada test e2e smoke untuk login, input inbound, buat DO sampai delivered, approve opname.

---

## Lampiran A �?" Checklist Eksekusi Cepat (untuk prompt berikutnya)

- [ ] 4A1: Tambah `role` enum final + `warehouse_scope` di `users/session` + policy helper.
- [ ] 4A2: Amankan `GET /api/hr-watchlist` + guard page `/hr-watchlist`.
- [ ] 4A3: Tambah modul `users` (API + UI) khusus admin.
- [ ] 4A4: Atomic DO create/patch + tes konkurensi.
- [ ] 4A5: Tambah index DB (inbound/opname/procurement).
- [ ] 4B1: CRUD master barang/outlet/lead time.
- [ ] 4B2: Karantina + webhook inbound putaway.
- [ ] 4B3: Transfer gudang EPIC<->GEA.
- [ ] 4B4: Laporan + CSV/Excel + PDF.
- [ ] 4B5: Arsip periode.
- [ ] 4C1: `globals.css` + design tokens + komponen UI shared.
- [ ] 4C2: Refactor `WarehouseWorkspace` per tab.
- [ ] 4C3: Mobile card list + modal aksi.
- [ ] 4C4: Pagination/cache/observability/test e2e.

## Lampiran B �?" Bukti Audit (file yang diperiksa)

- Konfigurasi: `package.json`, `tsconfig.json`, `next.config.mjs`, `drizzle.*.config.ts`, keberadaan `.env.local` (nama saja).
- DB: `src/db/index.ts`, `src/db/schema/master.ts`, `src/db/schema/warehouse.ts`.
- Lib: `src/lib/auth.ts`, `src/lib/server-auth.ts`, `src/lib/entity.ts`, `src/lib/normalize.ts`, `src/lib/warehouse.ts`, `src/lib/warehouse-api.ts`, `src/lib/hr-watchlist.ts`.
- API: semua route di `src/app/api/**/route.ts`.
- UI/pages: `src/app/layout.tsx`, `src/app/page.tsx`, `src/app/login/page.tsx`, `src/app/overview/*`, `src/app/epic/page.tsx`, `src/app/gea/page.tsx`, `src/app/hr-watchlist/*`, `src/components/WarehouseWorkspace.tsx`.
- Test: semua file `tests/*.test.mjs`.

**Catatan akhir:** Audit ini tidak mengubah kode produksi. Temuan prioritas tinggi yang paling aman dieksekusi lebih dulu adalah hardening akses (RBAC + guard HR watchlist + proteksi route) sebelum menambah fitur transfer/laporan.
