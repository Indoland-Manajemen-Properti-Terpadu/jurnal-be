# Verifikasi reset transaksi site

Basis implementasi: `origin/main-backend` pada `768a857`.

- Pemeriksaan permission: **lulus**, 487 route.
- Unit fitur: **30 lulus**, meliputi kedua route, role admin meskipun punya permission,
  API principal, site dari user, input konfirmasi/query, bentuk ObjectId/populated site,
  data soft-delete, isolasi dua site, master tetap utuh, saldo akun nol, nomor transaksi,
  receipt import akun tetap utuh, rollback pada kegagalan write/audit, reset ulang, dan seed role.
- ESLint dan Prettier untuk file perubahan: lulus.
- Seluruh suite unit: 196 suite lulus, 7 suite gagal; 1808 test lulus dan 8 gagal
  (sebelum penambahan satu test seed permission). Ketujuh suite gagal dijalankan ulang
  dari arsip bersih commit basis: **7 suite dan 8 test yang sama gagal**.
  Gagal pada export profit/loss, reportPrecision, trialBalance, balanceSheet, toJSON,
  stockOpname PDF, dan import helper pada paginate plugin.
- `npm run lint` seluruh repo: 47 error lama. Arsip basis bersih juga menghasilkan
  **47 error yang sama**. File fitur tidak menambah error lint.
- Postman diperbarui melalui MCP secara per-request; dibaca ulang untuk memastikan
  method DELETE, URL, body konfirmasi, pre-request guard, assertions, dan contoh 200/403 tersimpan.

Verifikasi memakai database tiruan dan pengujian route lokal. Tidak ada request reset yang
menargetkan database dev/produksi; rollback MongoDB nyata belum diuji. Semua operasi tulis
meneruskan session yang sama dan MongoDB harus mendukung transaksi. Perubahan tidak menyentuh
workspace utama yang berisi pekerjaan lain.
