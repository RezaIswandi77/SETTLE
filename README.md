# SETTLE

**Payment Reconciliation & Discrepancy Investigation System** — full-stack engineering portfolio project.

SETTLE mengimpor transaksi pembayaran POS dan Xendit, menyimpan preview sebelum konfirmasi, menjalankan deterministic matching, menyediakan investigasi manual, dan menghasilkan laporan yang dapat ditelusuri.

## Status implementasi

Implementasi MVP tersedia di branch **feature/settle-foundation**. Branch **main** sengaja belum diubah; belum ada merge atau production deployment.

### Sudah diimplementasikan

- React + TypeScript + Vite frontend; Express + TypeScript API.
- PostgreSQL + Prisma ORM dan versioned SQL migrations.
- Registrasi/login/logout, HTTP-only session cookie, bcrypt, session hashing, rate limiting, dan server-side workspace authorization.
- Reconciliation create/list/detail.
- Generic CSV parser: UTF-8 validation, BOM, quoted fields, explicit delimiter/header configuration, resource limits.
- POS mapping engine: exact header mapping, explicit value maps, decimal string normalization, diagnostics, source-value preservation.
- Xendit adapter untuk current Transactions Report format; bukan legacy API VERSION_2.
- Inspect, preview, staging rows, batch history, pagination, idempotency, duplicate-file detection, dan mapping configuration snapshot.
- Atomic import confirmation: hanya baris ACCEPTED yang masuk ke canonical Transaction; NEEDS_REVIEW dan REJECTED tetap sebagai staging evidence.
- Deterministic matching rule `reference-amount-currency-v1`: exact reference + currency + decimal amount, dengan hasil MATCHED, UNMATCHED, DISCREPANCY, atau AMBIGUOUS. Tidak ada fuzzy atau amount-only auto-match.
- Matching run snapshots yang dapat diulang tanpa menimpa hasil historis.
- Investigation cases untuk hasil non-matched, catatan, status lifecycle, resolusi manual, dan append-only audit events.
- Reporting summary per source/currency/kind/status menggunakan PostgreSQL NUMERIC; CSV export dibatasi 10.000 baris dan melindungi text cells dari spreadsheet formula injection.
- GitHub Actions: dependency audit, Prisma validation/generation, migration pada PostgreSQL 17 bersih, unit/integration tests, typecheck, dan production build.

### Batasan yang masih terbuka

- Belum ada sanitized POS export atau real Xendit export untuk verifikasi kompatibilitas produksi. Fixture dalam repo bersifat sintetis.
- Belum ada live Xendit API, bank statement import, settlement/payout reconciliation, cross-currency conversion, atau accounting journal.
- Matching MVP tidak menangani partial payment, many-to-many allocation, fuzzy reference, refunds/reversals, fee/tax reconciliation, atau time-window matching.
- Expiry preview diterapkan secara lazy saat daftar/detail/konfirmasi dibaca; belum ada background scheduler/cleanup worker.
- Login/register rate limit masih process-local; deployment multi-instance memerlukan shared store.
- Belum ada production deployment atau rehearsal migration terhadap database merchant yang sudah berisi data.
- Trigger audit mencegah UPDATE/DELETE event melalui aplikasi/database biasa; administrator database dengan hak istimewa tetap dapat mengubah struktur atau menonaktifkannya.

## Menjalankan lokal

Persyaratan: Node.js 20+, npm 10+, Docker.

1. Salin `.env.example` menjadi `.env`.
2. Jalankan PostgreSQL: `docker compose up -d`.
3. Instal dependency: `npm ci`.
4. Generate Prisma Client: `npm run db:generate`.
5. Terapkan migrasi: `npm run db:deploy` (database kosong) atau `npm run db:migrate` untuk pengembangan.
6. Jalankan aplikasi: `npm run dev`.

- Web: http://localhost:5173
- API: http://localhost:4000
- Health: http://localhost:4000/health

### Pemeriksaan

- `NODE_ENV=test npm test` — unit dan integration tests; memerlukan database lokal khusus bernama `settle` yang sudah dimigrasikan. Integration test melakukan TRUNCATE terhadap tabel Workspace dan User. **Jangan arahkan DATABASE_URL ke database produksi atau data penting.**
- `npm run typecheck` — TypeScript checks.
- `npm run build` — production builds.

## Alur utama

1. Buat reconciliation.
2. Upload CSV POS atau Xendit dan inspect struktur.
3. Untuk POS, pilih exact source headers dan value maps secara eksplisit.
4. Buat preview; baris menjadi ACCEPTED, NEEDS_REVIEW, atau REJECTED.
5. Konfirmasi import; hanya ACCEPTED rows dipersist secara atomik.
6. Jalankan matching setelah transaksi dari kedua sumber tersedia.
7. Tinjau hasil dan buat investigation case untuk UNMATCHED, DISCREPANCY, atau AMBIGUOUS.
8. Catat bukti dan resolusi manual.
9. Buka laporan summary atau ekspor canonical transactions ke CSV.

## Engineering constraints

- Jangan gunakan JavaScript floating point untuk uang. Canonical money disimpan sebagai decimal text bersama currency dan nilai sumber asli.
- Jangan menyamakan order/sale dengan payment tanpa memverifikasi semantik sumber.
- Jangan auto-match hanya berdasarkan nominal atau reference yang tidak unik.
- Payment status harus dibedakan dari settlement status.
- Refund, reversal, fee, tax, dan net amount adalah dimensi terpisah.
- Workspace authorization wajib ditegakkan di server.
- Kandidat duplikat adalah sinyal untuk ditinjau, bukan bukti untuk menghapus transaksi.
- Fixture POS dan Xendit yang tersedia bersifat sintetis.

## Dokumentasi teknis

- `docs/csv-import-engine.md`
- `docs/phase-02-pos-mapping-xendit-adapter.md`
- `docs/phase-03-import-preview-domain-contract.md`
- `docs/phase-03-physical-database-design.md`
- `docs/phase-03.2-import-workflow.md`
- `docs/phase-03.3-import-confirmation.md`
- `docs/phase-04-matching-engine-contract.md`
- `docs/phase-05-investigation-resolution-contract.md`
- `docs/phase-06-reporting-export-contract.md`

## Catatan Xendit

Adapter mengikuti current Transactions Report format yang diperkenalkan pada Juli 2026. Jangan mencampurnya dengan legacy API report VERSION_2. Field transaksi, fee, VAT, withholding tax, net amount, payment date, settlement date, dan settlement status dipertahankan secara terpisah. Real-world compatibility tetap menunggu sampel ekspor nyata yang telah disamarkan.

## Keamanan

Password di-hash dengan bcrypt cost 12 dan dibatasi maksimum 72 byte UTF-8. Session token acak disimpan sebagai SHA-256 hash, berumur tujuh hari, dan dikirim melalui HTTP-only cookie. Endpoint mutasi memerlukan Origin yang sama dengan WEB_ORIGIN. Deployment production harus meninjau konfigurasi cookie, HTTPS, secret management, shared rate-limit storage, backup/restore, observability, dan migration rehearsal.
