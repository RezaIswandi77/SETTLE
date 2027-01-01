# SETTLE

**CSV Payment Reconciliation Application** — an entry-level full-stack portfolio project.

SETTLE membandingkan ekspor transaksi POS dengan laporan transaksi Xendit, mengidentifikasi kecocokan dan selisih yang dapat dijelaskan, serta menyediakan dasar investigasi.

## Status implementasi

Fondasi Phase 01–02 berada di branch ini:
- React + TypeScript frontend
- Express + TypeScript API
- PostgreSQL dan Prisma
- Registrasi, login, logout, dan pemeriksaan sesi
- Workspace pribadi saat registrasi
- Session token acak yang disimpan sebagai SHA-256 hash
- HTTP-only cookie
- Rate limiting untuk registrasi dan login
- Pemeriksaan Origin untuk endpoint auth yang mengubah state
- Initial database migration
- GitHub Actions CI untuk Prisma, migration, typecheck, dan build

Belum diimplementasikan:
- CSV parsing, mapping, validation, dan persistence
- Xendit-specific adapter (menunggu contoh ekspor nyata yang disamarkan)
- Matching engine dan investigation workflow
- Automated application-level tests dan deployment

## Menjalankan lokal

Persyaratan: Node.js 20+, npm 10+, Docker.

1. Salin `.env.example` menjadi `.env`.
2. Jalankan PostgreSQL: `docker compose up -d`.
3. Instal dependency: `npm ci`.
4. Generate Prisma Client: `npm run db:generate`.
5. Terapkan migrasi: `npm run db:deploy` (database kosong) atau `npm run db:migrate` untuk pengembangan.
6. Jalankan aplikasi: `npm run dev`.

Web: http://localhost:5173  
API: http://localhost:4000  
Health: http://localhost:4000/health

## Engineering constraints

- Uang disimpan sebagai integer minor units (`BigInt`) dan kode mata uang; jangan gunakan floating point untuk uang.
- Simpan nilai sumber asli di `rawData`; normalisasi tidak boleh menghilangkan bukti sumber.
- Jangan auto-match hanya berdasarkan nominal.
- Jangan auto-match reference yang tidak unik.
- Payment status harus dibedakan dari settlement status.
- Refund, reversal, fee, dan tax bukan transaksi penjualan masuk biasa.
- Workspace authorization wajib ditegakkan di server.
- Kandidat duplikat adalah sinyal untuk ditinjau, bukan bukti untuk menghapus transaksi.

## Batas MVP

Tidak mencakup live Xendit API, integrasi bank, AI/ML matching, partial-payment allocation, multi-gateway, atau role management kompleks.

## Catatan keamanan

Password di-hash dengan bcrypt cost 12 dan dibatasi maksimum 72 byte UTF-8 agar tidak terkena pemotongan input bcrypt. Session token disimpan sebagai SHA-256 hash, berumur tujuh hari, dan dikirim melalui HTTP-only cookie. Endpoint mutasi auth memerlukan Origin yang sama dengan `WEB_ORIGIN`; login dan registrasi memiliki rate limit berbasis proses. Untuk deployment multi-instance, gunakan shared rate-limit store. Sebelum production, tambahkan automated security tests, session cleanup terjadwal, verifikasi email/reset password bila dibutuhkan, dan review CSRF berdasarkan topologi domain final.

## CI

GitHub Actions menjalankan Prisma validation, generate client, migration ke PostgreSQL bersih, TypeScript typecheck, dan build pada push ke branch fitur/main serta pull request ke main. Repository belum memiliki lockfile npm; CI saat ini menggunakan `npm install`, sehingga dependency resolution belum sepenuhnya reproducible.


## Workspace authorization

Business resources must be queried with the workspace ID derived from the authenticated session. Request-supplied workspace IDs are not authorization inputs. Reconciliation detail reads return 404 for both missing and foreign-workspace resources. MatchResult transaction references use composite database foreign keys so linked transactions must belong to the same reconciliation.

## CSV Import Engine

The initial POS/Xendit import design is documented in docs/csv-import-engine.md. It is a design baseline, not an implemented parser. Exact Xendit CSV fields and amount/date semantics remain pending inspection of a sanitized real export.
