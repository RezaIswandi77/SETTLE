# SETTLE

**CSV Payment Reconciliation Application** — an entry-level full-stack portfolio project.

SETTLE membandingkan ekspor transaksi POS dengan laporan transaksi Xendit, mengidentifikasi kecocokan dan selisih yang dapat dijelaskan, serta menyediakan dasar investigasi.

## Status implementasi

Fondasi Phase 01–02 telah dimasukkan ke branch ini:
- React + TypeScript frontend
- Express + TypeScript API
- PostgreSQL development service
- Prisma data model
- Health endpoint
- Registrasi, login, logout, dan pemeriksaan sesi
- Workspace pribadi saat registrasi
- Session token acak yang disimpan sebagai SHA-256 hash
- HTTP-only cookie

Belum diimplementasikan:
- CSV parsing, mapping, validation, dan persistence
- Xendit-specific adapter (menunggu contoh ekspor nyata yang disamarkan)
- Matching engine dan investigation workflow
- Automated tests, CI, dan deployment

## Menjalankan lokal

Persyaratan: Node.js 20+, npm 10+, Docker.

1. Salin `.env.example` menjadi `.env`.
2. Jalankan PostgreSQL: `docker compose up -d`.
3. Instal dependency: `npm install`.
4. Generate Prisma Client: `npm run db:generate`.
5. Terapkan migrasi: `npm run db:migrate`.
6. Jalankan aplikasi: `npm run dev`.

Web: http://localhost:5173  
API: http://localhost:4000  
Health: http://localhost:4000/health

## Struktur

```
apps/
  api/
    prisma/schema.prisma
    src/
      auth/
      lib/
      app.ts
      server.ts
  web/
    src/
      App.tsx
      main.tsx
      styles.css
```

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

Password di-hash dengan bcrypt cost 12. Session token disimpan sebagai SHA-256 hash, berumur tujuh hari, dan dikirim melalui HTTP-only cookie. Sebelum production, tambahkan rate limiting, strategi CSRF sesuai topologi deployment, automated security tests, session cleanup, serta mekanisme verifikasi email/reset password jika dibutuhkan.
