# PRO-186 — pull dan deploy manual ke server staging

Panduan ini memasang perbaikan harga impor dan label satuan ketika GitHub Actions belum dapat berjalan karena billing/limit. Push Git **tidak** langsung memperbarui aplikasi di server pada kondisi tersebut. Image harus dibangun dari source terbaru di server, bukan hanya diunduh dengan `docker compose pull`.

Target mengikuti workflow deployment repository:

| Komponen | Nilai |
| --- | --- |
| Direktori deployment staging | `/opt/jurnal-nonprod/staging` |
| Konfigurasi yang sudah ada di server | `compose.json` |
| Service aplikasi | `backend`, `frontend` |
| Frontend staging | `https://amnvn.proapps.id` |
| API yang harus dipakai saat build frontend | `https://amnvn-api.proapps.id` |
| Branch kedua repository | `staging` |
| Backend: commit perbaikan minimum | `2742e7b` (sudah tercakup dalam merge `04b5116`) |
| Frontend: commit perbaikan minimum | `be6e7138` |

Path di atas dibaca dari workflow, bukan hasil inspeksi server. Gunakan direktori konfigurasi staging yang benar jika penempatan server berbeda. Panduan ini memerlukan Git, Docker dengan Compose v2, Python 3, dan akses baca GitHub untuk kedua repository. Service staging dan database diasumsikan sudah berjalan.

Jalankan blok berikut pada server staging, dalam **satu sesi Bash yang sama**. Kredensial/environment, network, port, dan volume tetap berasal dari `compose.json` yang sudah ada. File override hanya mengganti image kedua service dengan hasil build lokal.

## 1. Pull source staging

```bash
set -euo pipefail

JURNAL_QA_DIR=/opt/jurnal-nonprod/staging
JURNAL_QA_SOURCE="$JURNAL_QA_DIR/source"
cd "$JURNAL_QA_DIR"
test -f compose.json
mkdir -p "$JURNAL_QA_SOURCE"

for JURNAL_QA_REPO in jurnal-be jurnal-fe; do
  JURNAL_QA_CHECKOUT="$JURNAL_QA_SOURCE/$JURNAL_QA_REPO"
  if [ ! -d "$JURNAL_QA_CHECKOUT/.git" ]; then
    git clone --branch staging --single-branch \
      "git@github.com:Indoland-Manajemen-Properti-Terpadu/$JURNAL_QA_REPO.git" \
      "$JURNAL_QA_CHECKOUT"
  else
    if [ -n "$(git -C "$JURNAL_QA_CHECKOUT" status --porcelain)" ]; then
      echo "Checkout $JURNAL_QA_CHECKOUT memiliki perubahan lokal. Bereskan terlebih dahulu." >&2
      exit 1
    fi
    git -C "$JURNAL_QA_CHECKOUT" switch staging
    git -C "$JURNAL_QA_CHECKOUT" pull --ff-only origin staging
  fi
  git -C "$JURNAL_QA_CHECKOUT" log -1 --oneline
done

git -C "$JURNAL_QA_SOURCE/jurnal-be" merge-base --is-ancestor 2742e7b HEAD
git -C "$JURNAL_QA_SOURCE/jurnal-fe" merge-base --is-ancestor be6e7138 HEAD
```

Jika `pull --ff-only` gagal karena branch berbeda/bercabang, periksa perubahan lokal; jangan memakai reset/force. Jika folder source belum ada, clone di atas membuat checkout baru khusus deployment staging. Jika clone gagal autentikasi, gunakan akses baca GitHub yang sudah disiapkan administrator server.

## 2. Simpan image sebelumnya untuk rollback

```bash
JURNAL_QA_STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
JURNAL_QA_OLD_BE="$(docker compose -f compose.json ps -q backend)"
JURNAL_QA_OLD_FE="$(docker compose -f compose.json ps -q frontend)"
test -n "$JURNAL_QA_OLD_BE"
test -n "$JURNAL_QA_OLD_FE"

docker image tag \
  "$(docker inspect --format '{{.Image}}' "$JURNAL_QA_OLD_BE")" \
  "local/jurnal-be:before-pro186-$JURNAL_QA_STAMP"
docker image tag \
  "$(docker inspect --format '{{.Image}}' "$JURNAL_QA_OLD_FE")" \
  "local/jurnal-fe:before-pro186-$JURNAL_QA_STAMP"

python3 - \
  "local/jurnal-be:before-pro186-$JURNAL_QA_STAMP" \
  "local/jurnal-fe:before-pro186-$JURNAL_QA_STAMP" \
  > compose.pro186.previous.json <<'PY'
import json
import sys
json.dump({"services": {
    "backend": {"image": sys.argv[1], "pull_policy": "never"},
    "frontend": {"image": sys.argv[2], "pull_policy": "never"}
}}, sys.stdout, indent=2)
PY
```

Ini menyimpan image aplikasi sebelumnya, bukan backup database. Tidak ada perubahan skema atau migrasi data khusus PRO-186 yang perlu dijalankan manual.

## 3. Build image di server

```bash
JURNAL_QA_BE_SHA="$(git -C "$JURNAL_QA_SOURCE/jurnal-be" rev-parse --short HEAD)"
JURNAL_QA_FE_SHA="$(git -C "$JURNAL_QA_SOURCE/jurnal-fe" rev-parse --short HEAD)"
JURNAL_QA_BE_IMAGE="local/jurnal-be:pro186-$JURNAL_QA_BE_SHA"
JURNAL_QA_FE_IMAGE="local/jurnal-fe:pro186-$JURNAL_QA_FE_SHA"

docker build \
  --label "org.opencontainers.image.revision=$(git -C "$JURNAL_QA_SOURCE/jurnal-be" rev-parse HEAD)" \
  -t "$JURNAL_QA_BE_IMAGE" "$JURNAL_QA_SOURCE/jurnal-be"

docker build \
  --build-arg VITE_API_BASE_URL=https://amnvn-api.proapps.id \
  --label "org.opencontainers.image.revision=$(git -C "$JURNAL_QA_SOURCE/jurnal-fe" rev-parse HEAD)" \
  -t "$JURNAL_QA_FE_IMAGE" "$JURNAL_QA_SOURCE/jurnal-fe"

python3 - "$JURNAL_QA_BE_IMAGE" "$JURNAL_QA_FE_IMAGE" \
  > compose.pro186.local.json <<'PY'
import json
import sys
json.dump({"services": {
    "backend": {"image": sys.argv[1], "pull_policy": "never"},
    "frontend": {"image": sys.argv[2], "pull_policy": "never"}
}}, sys.stdout, indent=2)
PY

docker compose -f compose.json -f compose.pro186.local.json config --quiet
```

Build frontend wajib menyertakan URL API staging di atas: Dockerfile memiliki default API production. Kedua image dibangun sebelum container aplikasi diganti. Build memerlukan akses registry paket dan base image Docker; GitHub Actions dan GHCR tidak diperlukan untuk image aplikasi hasil build lokal ini.

## 4. Restart aplikasi staging dan periksa

```bash
docker compose -f compose.json -f compose.pro186.local.json \
  up -d --no-deps --no-build --pull never --wait --wait-timeout 180 backend frontend

docker compose -f compose.json -f compose.pro186.local.json ps backend frontend
docker compose -f compose.json -f compose.pro186.local.json logs --tail 80 backend frontend

for JURNAL_QA_SERVICE in backend frontend; do
  JURNAL_QA_CONTAINER="$(docker compose -f compose.json -f compose.pro186.local.json ps -q "$JURNAL_QA_SERVICE")"
  docker inspect --format '{{index .Config.Labels "org.opencontainers.image.revision"}}' "$JURNAL_QA_CONTAINER"
done
```

Perintah hanya mengganti `backend` dan `frontend`; database serta service pendukung tetap berjalan. Selama memakai deployment manual ini, sertakan kedua file Compose saat menjalankan `up` agar image pilihan manual tetap digunakan. Saat Actions sudah pulih, deployment otomatis berikutnya dapat kembali memakai konfigurasi normal dan image registry terbaru.

Buka `https://amnvn.proapps.id`, lalu hard refresh dan cek:

1. Impor produk: teks harga `10.000` ditolak dengan alasan perbaikan, `canImport=false`, dan tombol simpan tidak dapat dipakai. Gunakan file/nama uji baru agar tidak lebih dulu ditolak karena unggah ulang/duplikat.
2. Harga `10000` atau `10000.50` tetap dapat dipratinjau bila field lain valid. Sel angka Excel 10000 dengan format ribuan tetap berarti 10000.
3. Produk yang mempunyai satuan beli `box` dan satuan dasar `pcs` menampilkan harga beli per `box` pada daftar **dan** detail; harga jual mengikuti satuan jualnya.
4. Untuk uji hak akses yang belum dilakukan QA, pengguna tanpa hak create tidak dapat mengunggah/menyimpan impor, sementara unduhan mengikuti hak read.

Perbaikan tidak mengoreksi harga yang sudah terlanjur tersimpan dan tidak membuat konversi box-ke-pcs. Faktor konversi satuan belum tersedia; jangan menganggap perbedaan nama satuan otomatis mengubah jumlah persediaan.

## Rollback aplikasi bila pemeriksaan gagal

```bash
docker compose -f compose.json -f compose.pro186.previous.json \
  up -d --no-deps --no-build --pull never --wait --wait-timeout 180 backend frontend

docker compose -f compose.json -f compose.pro186.previous.json ps backend frontend
```

Rollback ini mengembalikan image aplikasi; tidak menghapus atau memulihkan data database. Simpan tag image sebelumnya sampai retest selesai.

## Verifikasi yang telah dilakukan sebelum push

- Backend: 119 unit test (11 suite), lint file perubahan, dan pemeriksaan permission 565 route lulus.
- Frontend: 32 tes modul produk, typecheck, lint/format, dan build lulus pada source staging.
- Postman All Features: catatan validasi harga diperbarui dan dibaca ulang melalui MCP.
- CI/deployment otomatis tidak berjalan karena GitHub Actions melaporkan pembayaran akun bermasalah atau limit pengeluaran perlu dinaikkan. Panduan ini belum dijalankan pada server; status container dan retest live harus diperiksa setelah langkah deployment manual selesai.
