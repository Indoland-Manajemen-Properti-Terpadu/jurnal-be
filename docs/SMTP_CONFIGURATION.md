# Konfigurasi SMTP untuk pengingat tagihan

Pengingat dari halaman **Penjualan → Piutang Usaha** dikirim oleh `jurnal-be` melalui SMTP. Email berisi pesan yang ditulis di dialog dan PDF faktur sebagai lampiran. Pengiriman tidak mengubah status faktur atau saldo piutang.

## 1. Siapkan akun SMTP

Gunakan akun SMTP milik organisasi atau layanan *sandbox email* untuk pengujian. Siapkan host, port, nama pengguna, kata sandi SMTP, dan alamat pengirim yang diizinkan oleh penyedia. Untuk pengaturan backend saat ini, gunakan endpoint SMTP pada **port 587 (STARTTLS)**. Jangan memakai port 465 sebelum transport backend dikonfigurasi untuk TLS langsung.

Untuk uji lokal, pakai sandbox yang menampung email tanpa mengirimnya ke pelanggan. Jangan gunakan alamat pelanggan sungguhan selama pengujian.

## 2. Isi `jurnal-be/.env`

Tambahkan baris berikut ke **`/home/zaki/indoland/jurnal-be/.env`**, bukan `.env.example` atau file `.env` di direktori `/home/zaki/indoland`. Jangan menimpa variabel database, JWT, dan konfigurasi lainnya. Compose lokal memasang direktori `jurnal-be` sebagai `/app`; backend membaca `/app/.env` melalui `src/config/config.js`. Compose ini tidak memiliki `env_file` untuk SMTP.

```dotenv
SMTP_HOST=<host-smtp-dari-penyedia>
SMTP_PORT=587
SMTP_USERNAME=<nama-pengguna-smtp>
SMTP_PASSWORD=<kata-sandi-smtp>
EMAIL_FROM=<alamat-pengirim-yang-diizinkan>
```

`SMTP_PASSWORD` adalah kredensial SMTP, bukan kata sandi akun aplikasi Jurnal. Pastikan `EMAIL_FROM` sesuai dengan alamat/domain yang telah diverifikasi di penyedia SMTP. Simpan nilai sebenarnya hanya di `.env` atau secret manager; jangan masukkan ke dokumen, log, atau Git.

`APP_BASE_URL` bersifat opsional untuk tautan melihat faktur pada email faktur biasa. Dialog pengingat saat ini mengirim pesan yang ditulis pengguna dan melampirkan PDF; tautan itu **bukan** tautan pembayaran. Untuk uji lokal, boleh biarkan `APP_BASE_URL` kosong agar email tidak memuat tautan `localhost` yang tidak dapat dibuka penerima.

## 3. Muat ulang backend

Jika menjalankan proyek dari direktori `/home/zaki/indoland` dengan Compose lokal:

```bash
docker compose -f docker-compose.local.yml restart jurnal-be
```

Output singkat `restart 0/1` dapat muncul saat Compose masih menunggu. Pastikan hasil akhirnya dengan:

```bash
docker compose -f docker-compose.local.yml ps jurnal-be
```

Kolom `STATUS` harus `Up`. Restart berhasil jika waktu `Up` mulai dari beberapa detik/menit. Jika `Up` tetapi SMTP tetap kosong pada langkah 4, masalahnya berada pada lokasi/isi `.env`, bukan pada proses restart.

Jika menjalankan `jurnal-be` langsung dengan `npm run dev`, hentikan lalu jalankan ulang prosesnya. Perubahan `.env` baru dibaca ketika proses Node dimulai.

## 4. Periksa koneksi tanpa mengirim email

Pertama, dari direktori `/home/zaki/indoland`, pastikan backend sudah membaca konfigurasinya:

```bash
docker compose -f docker-compose.local.yml exec -T jurnal-be node -e 'const c = require("./src/config/config"); console.log({ host: c.email.smtp.host || null, port: c.email.smtp.port || null, userConfigured: !!c.email.smtp.auth.user, passwordConfigured: !!c.email.smtp.auth.pass, fromConfigured: !!c.email.from });'
```

Semua nilai harus terisi (`true` untuk tiga penanda), tanpa mencetak username/password. Jika `host: null`, periksa lokasi file dan nama variabel pada langkah 2, lalu restart backend lagi. **Jangan lanjut ke `verify()` ketika `host` masih `null`:** Nodemailer akan mencoba default `127.0.0.1:587`, dan `ECONNREFUSED` di alamat itu hanya berarti tidak ada server SMTP lokal.

Setelah konfigurasi terbaca, periksa koneksi:

```bash
docker compose -f docker-compose.local.yml exec jurnal-be node -e 'const c = require("./src/config/config"); require("nodemailer").createTransport(c.email.smtp).verify().then(() => { process.stdout.write("SMTP siap\n"); }, (error) => { process.stderr.write(`SMTP gagal: ${error.message}\n`); process.exitCode = 1; });'
```

Perintah `verify()` di atas hanya memeriksa koneksi dan autentikasi SMTP; **tidak mengirim email**. Jika backend berjalan langsung di host, jalankan bagian `node -e '…'` yang sama dari direktori `jurnal-be`.

Jangan menyalin output yang berisi kredensial. Bila pemeriksaan gagal, periksa host/port, akses jaringan, username, password SMTP, dan aturan alamat pengirim pada penyedia.

## 5. Uji pengingat dari aplikasi

1. Buka **Piutang Usaha**, lalu pilih faktur yang masih memiliki sisa tagihan.
2. Klik **Kirim pengingat** dan pastikan email tujuan adalah alamat uji yang diterima sandbox SMTP.
3. Periksa pesan dan PDF melalui tombol **Unduh**, kemudian kirim.
4. Pastikan aplikasi menampilkan sukses dan email muncul di inbox sandbox. Respons sukses berarti server SMTP menerima pesan; pengantaran ke kotak masuk akhir tetap mengikuti penyedia email.

Alamat demo seperti `demo2@example.test` adalah **alamat contoh**, bukan tujuan pengiriman. Dialog akan meminta alamat itu diganti. Jika `SMTP_HOST` belum diisi, backend menolak pengiriman dengan HTTP 503 dan pesan bahwa server email belum dikonfigurasi.

## Rujukan kode

- Variabel lingkungan: `src/config/config.js` dan `.env.example`.
- Pengiriman dan lampiran PDF: `src/modules/sale/sale.service.js` (`sendInvoiceEmail`).
- Endpoint pengingat: `POST /v1/sales/:saleId/reminder` di `src/modules/sale/sale.routes.js`.
