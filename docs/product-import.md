# Import produk, kategori produk, dan satuan

Semua route memakai bearer token dan site pengguna yang login. Tidak menerima penggantian site lewat body atau query.

| Data | Base path | Permission |
| --- | --- | --- |
| Produk | `/v1/products` | Products (`JP-PRDCT`) |
| Kategori produk | `/v1/product-categories` | Products (`JP-PRDCT`) |
| Satuan produk | `/v1/units` | Products (`JP-PRDCT`) |

Untuk setiap base path:

1. `GET /import/template`: hak read, mengunduh XLSX kosong dengan tampilan seperti COA. Data dimulai di baris 6, pilihan bersumber dari site aktif.
2. `POST /import`: hak create, multipart `file` berisi `.xlsx`, `.xls`, atau CSV UTF-8 (koma/titik koma), maksimal 5 MB dan 5.000 baris. Mengembalikan pratinjau tanpa menyimpan data.
3. `POST /commit/import`: hak create, multipart `file` asli yang sama dan `previewToken` dari pratinjau. Seluruh data diperiksa ulang dan disimpan melalui service create biasa dalam satu transaksi.

Pratinjau dibungkus `ApiResponse.success`, pada `data` terdapat `kind`, `precision`, `totalRows`, `validRows`, `invalidRows`, `canImport`, `columns`, `rows`, dan `previewToken`. Setiap baris memuat `rowNumber`, `values`, dan `errors: [{ field, message }]`. Token hanya tersedia jika semua baris valid, berlaku 30 menit, dan terikat pengguna, site, file, jenis import, serta data referensi yang dipilih. Commit berhasil mengembalikan `data: { imported, importedLines, failed: 0 }` dengan status 201.

Nama produk/kategori/satuan dan SKU tidak boleh berulang dalam file atau site (huruf besar/kecil dan spasi tepi diabaikan). SKU produk boleh kosong untuk dibuat otomatis. Kode kategori dibuat otomatis. Kategori dan satuan harus dibuat terlebih dahulu sebelum dipilih pada template produk. Satuan yang sebelumnya dihapus dapat dipulihkan oleh service create yang sama, dalam transaksi import.

Template produk menyediakan jenis Barang/Jasa, kategori, satuan, opsi Ya/Tidak, harga dan pajak pembelian/penjualan, akun pembelian/hutang/penjualan/piutang/persediaan, serta minimum stok. Referensi kategori, satuan, dan pajak memakai nama; referensi akun memakai nomor akun. Pilihan akun hanya akun aktif yang dapat diposting dengan kategori yang sesuai. Tidak mengimport gambar atau stok awal. Jasa tidak boleh dilacak stoknya.

Harga memakai angka tanpa pemisah ribuan dengan titik sebagai pemisah desimal. Harga disimpan sesuai angka asli; format Excel dan respons pratinjau mengikuti presisi site. Formula Excel, header ganda, dan referensi yang tidak ditemukan/tidak unik ditolak. Semua baris harus valid: jika satu baris gagal, seluruh batch dibatalkan. File yang pernah berhasil diimport ditolak dengan 409 sehingga tidak menggandakan data.

Frontend: `/products`, `/products/categories`, dan `/products/units`. Tombol unduh memerlukan read; pratinjau dan simpan memerlukan create. Collection Postman **All Features** menyediakan ketiga request pada folder Product, Product Category, dan Product Units.
