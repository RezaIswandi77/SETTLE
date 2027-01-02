# SETTLE

**Payment Reconciliation & Discrepancy Investigation System** — a full-stack engineering portfolio project.

SETTLE membandingkan transaksi pembayaran dari sistem POS dengan laporan payment provider, menyiapkan data untuk rekonsiliasi, dan nantinya menyediakan investigasi selisih yang dapat ditelusuri.

## Status implementasi

Pekerjaan aktif berada di branch **feature/settle-foundation**. Branch **main** belum menerima perubahan; belum ada merge atau deployment.

### Sudah diimplementasikan

- React + TypeScript + Vite frontend.
- Express + TypeScript API.
- PostgreSQL + Prisma ORM.
- Registrasi, login, logout, pemeriksaan sesi, HTTP-only cookie, bcrypt, dan rate limiting auth.
- Workspace pribadi dan server-side workspace authorization.
- Reconciliation create/list/detail.
- Generic CSV parser dengan UTF-8 validation, BOM, quoted fields, delimiter/header configuration eksplisit, dan batas resource.
- POS mapping engine dengan exact-header mapping, explicit value maps, decimal normalization berbasis string, dan diagnostics.
- Xendit adapter untuk current Transactions Report format (bukan legacy API VERSION_2).
- CSV inspect API, import preview API, row staging, batch history, pagination, idempotency key, duplicate-file detection, dan UI workflow.
- GitHub Actions: Prisma validation, migration pada PostgreSQL bersih, integration tests, typecheck, dan build.

### Belum diimplementasikan

- Konfirmasi import atomik dan persistence baris ACCEPTED ke tabel Transaction.
- Deterministic matching berbasis exact reference, currency, dan decimal amount dengan immutable run snapshots.
- Investigation cases untuk hasil non-matched, resolution manual, dan append-only audit events.
- Reporting per currency dengan agregasi PostgreSQL NUMERIC dan CSV export formula-safe.
- Expiry worker untuk menandai batch preview kedaluwarsa secara terjadwal.
- Snapshot konfigurasi mapping lengkap untuk reproduksibilitas preview.
- Verifikasi kompatibilitas dengan ekspor POS/Xendit nyata yang telah disamarkan.
- Deployment production.

## Menjalankan lokal

Persyaratan: Node.js 20+, npm 10+, Docker.

1. Salin .env.example menjadi .env.
2. Jalankan PostgreSQL: docker compose up -d.
3. Instal dependency: npm ci.
4. Generate Prisma Client: npm run db:generate.
5. Terapkan migrasi: npm run db:deploy (database kosong) atau npm run db:migrate untuk pengembangan.
6. Jalankan aplikasi: npm run dev.

Web: http://localhost:5173  
API: http://localhost:4000  
Health: http://localhost:4000/health

Perintah pemeriksaan:

- npm test — unit dan integration tests aplikasi (memerlukan PostgreSQL yang sudah dimigrasikan).
- npm run typecheck — TypeScript checks.
- npm run build — production builds.

## Engineering constraints

- Jangan gunakan JavaScript floating point untuk uang. Canonical money disimpan sebagai decimal text bersama currency dan nilai sumber asli. Kolom legacy amountMinor/currency dipertahankan nullable untuk kompatibilitas.
- Simpan header dan nilai sumber di rawData; normalisasi tidak boleh menghilangkan bukti sumber.
- Jangan menyamakan order/sale dengan payment tanpa memverifikasi semantik sumber.
- Jangan auto-match hanya berdasarkan nominal atau reference yang tidak unik.
- Payment status harus dibedakan dari settlement status.
- Refund, reversal, fee, tax, dan net amount adalah dimensi terpisah.
- Workspace authorization wajib ditegakkan di server; workspace ID dari request bukan sumber otorisasi.
- Kandidat duplikat adalah sinyal untuk ditinjau, bukan bukti untuk menghapus transaksi.
- Fixture POS dan Xendit yang tersedia bersifat sintetis, bukan bukti kompatibilitas terhadap ekspor nyata.

## CSV import workflow

1. Pilih reconciliation.
2. Upload file CSV dan periksa struktur.
3. Untuk POS, petakan exact source headers dan value maps secara eksplisit.
4. Buat preview; baris diklasifikasikan sebagai ACCEPTED, NEEDS_REVIEW, atau REJECTED.
5. Tinjau hasil preview dan konfirmasi; hanya baris ACCEPTED yang ditulis secara atomik ke ledger.

Batas upload saat ini: 10 MiB dan 10.000 data rows. Delimiter dan mode header harus dinyatakan eksplisit. POS adapter saat ini memerlukan header; Xendit adapter juga memerlukan header.

Detail API dan kontrak ada di docs/phase-03.2-import-workflow.md.

## Catatan Xendit

Adapter mengikuti current Transactions Report format yang diperkenalkan pada Juli 2026. Jangan mencampurnya dengan legacy API report VERSION_2. Field transaksi, fee, VAT, withholding tax, net amount, payment date, settlement date, dan settlement status dipertahankan secara terpisah. Lihat docs/csv-import-engine.md.

Belum ada sanitized real export. Karena itu, exact export behavior dan real-world compatibility tetap belum diverifikasi.

## Keamanan dan batas MVP

Password di-hash dengan bcrypt cost 12 dan dibatasi maksimum 72 byte UTF-8. Session token acak disimpan sebagai SHA-256 hash, berumur tujuh hari, dan dikirim melalui HTTP-only cookie. Endpoint mutasi memerlukan Origin yang sama dengan WEB_ORIGIN. Login dan registrasi memiliki rate limit berbasis proses; deployment multi-instance memerlukan shared rate-limit store.

MVP belum mencakup live Xendit API, integrasi bank, AI/ML matching, partial-payment allocation, multi-gateway, atau role management kompleks. Belum ada deployment production.
