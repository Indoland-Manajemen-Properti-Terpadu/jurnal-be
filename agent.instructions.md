# Project Standards & Conventions

Dokumen ini adalah acuan standarisasi untuk project **jurnal-be** dan harus diikuti setiap kali AI Agent digunakan untuk mengerjakan task di project ini.

---

## 1. Struktur Proyek

```
src/
├── config/         # Konfigurasi aplikasi (logger, passport, dll.)
├── constant/       # Konstanta global (roles, dll.)
├── controllers/    # Controller legacy (non-modular)
├── middlewares/    # Express middlewares (auth, validate, menuAccess, dll.)
├── models/         # Model Mongoose legacy & plugins
├── modules/        # Modul-modul fitur (account, journal, categoryAccount, dll.)
│   └── <module>/
│       ├── index.js                # Exports semua bagian modul
│       ├── <module>.model.js       # Mongoose schema/model
│       ├── <module>.service.js     # Business logic
│       ├── <module>.controller.js  # Handler HTTP request
│       ├── <module>.routes.js      # Express router
│       ├── <module>.validations.js # Joi validation schemas
│       └── <module>.constant.js    # Konstanta lokal modul
├── routes/         # Route registrasi global
├── services/       # Service legacy (non-modular)
├── utils/          # Utility functions (ApiResponse, ApiError, catchAsync, dll.)
└── validations/    # Validasi legacy
```

## 2. Cara Kerja Routing

- Entry point: `src/app.js` → mendaftarkan semua route via `src/routes/v1/index.js`
- Setiap modul di `src/modules/<module>/` memiliki `<module>.routes.js` yang di-import ke `src/routes/v1/index.js`
- Setiap route menggunakan middleware: `auth()` → `menuAccess(MENU, METHOD)` → `validate(schema)` → `controller`

Contoh registrasi route di modul:
```js
// src/modules/account/account.routes.js
router
  .route('/')
  .get(accessMiddleware(accountController.getAccounts).read)
  .post(accessMiddleware(validate(accountValidation.createAccount), accountController.createAccount).create);
```

## 3. Standar Penulisan ESLint

Project menggunakan konfigurasi `airbnb-base` + `plugin:security/recommended` + `plugin:prettier/recommended`.

- **Tidak boleh** menggunakan `console.log` untuk debugging — gunakan `logger.info`, `logger.warn`, `logger.error`
- **Tidak boleh** menggunakan `var` — gunakan `const` dan `let`
- Gunakan `async/await` bukan callback atau `.then()` yang bisa dihindari
- Selalu gunakan `module.exports` dan `require()` (bukan ES modules `import/export`)
- Nama fungsi dan variabel menggunakan `camelCase`
- Nama konstanta menggunakan `UPPER_SNAKE_CASE`
- Selalu tambahkan JSDoc untuk fungsi service publik

Jalankan lint sebelum commit:
```bash
npm run lint
npm run lint:fix  # untuk auto-fix
```

## 4. Standar Response API

### Success Response
Selalu gunakan `ApiResponse.success()` untuk setiap response sukses:
```js
const ApiResponse = require('../../utils/ApiResponse');

// Controller
return ApiResponse.success(res, httpStatus.OK, 'Pesan sukses', data);
return ApiResponse.success(res, httpStatus.CREATED, 'Data berhasil dibuat', data);
```

Format response:
```json
{
  "code": 200,
  "message": "Pesan sukses",
  "data": { ... }
}
```

### Error Response
Selalu gunakan `ApiError` untuk melempar error:
```js
const ApiError = require('../../utils/ApiError');

throw new ApiError(httpStatus.NOT_FOUND, 'Data tidak ditemukan');
throw new ApiError(httpStatus.BAD_REQUEST, 'Validasi gagal');
```

Error akan di-handle secara otomatis oleh error middleware di `src/middlewares/error.js`.

### Controller Wrapper
Selalu bungkus handler dengan `catchAsync`:
```js
const catchAsync = require('../../utils/catchAsync');

module.exports.myHandler = catchAsync(async (req, res) => {
  // ...
  return ApiResponse.success(res, httpStatus.OK, 'Success', data);
});
```

## 5. Standar Mongoose Transaction

Selalu gunakan mongoose transaction untuk operasi yang melibatkan **multiple write operations** agar data tetap konsisten.

```js
const mongoose = require('mongoose');

module.exports.myService = async (data) => {
  const session = await mongoose.startSession();
  session.startTransaction();
  try {
    // Semua operasi DB menggunakan .session(session)
    const result = await MyModel.create([data], { session });
    await OtherModel.findOneAndUpdate({ ... }, { ... }, { session });

    await session.commitTransaction();
    return result;
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    session.endSession();
  }
};
```

**Kapan wajib menggunakan transaction:**
- Create + update multiple collection sekaligus
- Delete dengan cascade (hapus parent + child)
- Publish data yang mempengaruhi banyak document
- Import data batch

## 6. Standar Validasi (Joi)

Selalu definisikan validasi di file `<module>.validations.js` menggunakan Joi:

```js
const Joi = require('joi');
const { objectId } = require('../../validations/custom.validation');

module.exports.createSomething = {
  body: Joi.object().keys({
    name: Joi.string().required(),
    refId: Joi.string().custom(objectId).required(),
    amount: Joi.number().min(0).default(0),
  }),
};
```

Gunakan middleware `validate(schema)` di route untuk menjalankan validasi sebelum controller.

## 7. Standar Logging

Gunakan `logger` dari `src/config/logger.js` untuk semua logging:

```js
const logger = require('../../config/logger');

logger.info('Data berhasil dibuat', { id: result.id });
logger.warn('Percobaan akses tidak sah', { userId });
logger.error('Error tidak terduga', { error: err.message });
```

**Wajib buat log untuk:**
- Setiap operasi publish / commit data penting
- Setiap perubahan status kritis (locked, archived, published)
- Setiap delete data permanen

## 8. Standar Model Mongoose

- Selalu gunakan plugin: `toJSON`, `mongooseDelete` (soft delete), `autoPopulate` (jika ada ref)
- Selalu tambahkan `{ timestamps: true }` pada schema options
- Gunakan soft delete via `mongooseDelete` plugin — jangan pernah hard delete kecuali memang diperlukan
- Tambahkan pre-middleware untuk filter `deleted: false` pada `find` dan `findOne`:

```js
schema.pre('find', function () {
  this.where({ deleted: false });
});
schema.pre('findOne', function () {
  this.where({ deleted: false });
});
```

- Field referensi ke model lain menggunakan `mongoose.Schema.Types.ObjectId` dengan `ref` dan `autopopulate: true`

## 9. Standar Keamanan

- Jangan simpan data sensitif (password, token, key) di log atau response
- Selalu gunakan middleware `auth()` untuk endpoint yang butuh autentikasi
- Selalu gunakan `menuAccess(MENU, METHOD)` untuk endpoint yang butuh otorisasi
- Gunakan `validate(schema)` untuk memvalidasi input sebelum sampai ke controller/service
- Field password harus di-hash menggunakan `bcryptjs` sebelum disimpan

## 10. Standar Account

### Field Penting Account:
- `isLocked` — akun ter-lock tidak dapat di-update, di-delete, atau di-archive
- `isArchived` — akun ter-archive tidak tampil di list utama (kecuali parameter `showArchived=true`)
- `isAllUser` — jika `true`, semua user dapat melihat akun ini
- `allowedUsers` — daftar user ID yang dapat mengakses akun (jika `isAllUser = false`)
- `allowedRoles` — daftar role ID yang dapat mengakses akun (jika `isAllUser = false`)
- `level` — `'master'` (akun induk atau mandiri) atau `'sub'` (sub-akun). Diturunkan dari hierarki, bukan input klien
- `defaultTax` — pajak default akun (referensi ke setting Tax), tidak boleh diisi pada head account. Menggantikan `taxType`
- Update `PATCH /v1/accounts/:accountId`: `headAccountId` yang tidak dikirim atau bernilai `null` melepas akun dari induknya. Untuk mempertahankan induk saat mengedit field lain, FE wajib mengirim ID induk saat ini. Sub akun milik akun yang diedit tetap ikut akun tersebut; melepas dari induk tidak menghapus anak-anaknya.

### Aturan Bisnis Account:
- Akun **ter-lock** (`isLocked: true`) tidak dapat di-update, di-delete, atau di-archive
- Akun akan otomatis ter-lock saat pertama kali digunakan dalam journal transaction
- Akun hanya dapat di-delete jika tidak memiliki riwayat journal transaction dan tidak ter-lock
- Jika head/master account dihapus, semua sub-account-nya ikut terhapus — kecuali jika ada sub-account yang memiliki riwayat journal transaction (proses delete dibatalkan)
- Opening balance (saldo awal) hanya dapat dipublish **satu kali** — setelah publish tidak dapat di-draft ulang
- **Head account** (punya `subAccount`) hanya mengelompokkan sub-akunnya: tidak boleh dipakai di jurnal, mapping, tax, produk, payment method, kontak, maupun saldo awal. Gunakan `assertPostableAccounts` dari `account.hierarchy.js`. Guard aktif jika env `ENFORCE_POSTABLE_ACCOUNTS=true` (nyalakan setelah `npm run migrate:head-accounts -- --apply`). Void jurnal lama boleh tetap menyentuh head (`allowHeadForReversal`)
- Saldo head account = akumulasi saldo sub-akunnya, dihitung saat dibaca (`loadBalanceContext` di `account.service.js`), bukan disimpan
- Hierarki akun boleh bertingkat sampai `MAX_ACCOUNT_DEPTH` (5) level: sub akun boleh menjadi head akun lain. Create akun baru dengan `headAccountId` = sub akun, atau edit akun (`headAccountId`) ke bawah sub akun, menjadikan akun tujuan head. Edit akun memindahkan akun beserta seluruh sub akunnya; akun yang diedit sendiri tidak menjadi head lewat edit. Aturan akun tujuan (`assertValidHead` + `checkHeadPlacement` di `account.hierarchy.js`): satu kategori, tidak diarsip, belum punya riwayat jurnal, tidak sedang dipakai di referensi akun (`account.references.js`: mapping default, Tax, produk, dst.), bukan akun yang dipindah atau turunannya (siklus), dan hasilnya tidak lebih dari 5 level. Akun tengah (punya head dan sub) tetap `level: 'sub'` dan termasuk head (tidak bisa diposting). Akun terkunci hanya boleh mengubah hierarki dan `defaultTax`
- Kode yang menelusuri hierarki harus rekursif (pakai `buildAccountTree`/`getDescendantIds`/`getAncestorIds`), jangan hanya membaca `subAccount` satu level. Laporan Neraca dan Laba Rugi memberi `headPath` per akun dan subtotal untuk setiap level head
- Saldo normal = sisi kategori (`category.isDebit`), dibalik untuk akun kontra (`isContra`). Pakai `getNormalBalance`/`computeBalance`, jangan menulis ulang logikanya. Response akun memuat `normalBalance`, `isHead`, `isPostable`
- Semua tempat yang menyimpan id akun terdaftar di `account.references.js`. Tambahkan field baru yang merujuk Account ke daftar itu

## 11. Opening Balance (Saldo Awal)

- Draft saldo awal: `POST /v1/accounts/set/draft-start-amount`
- Get draft saldo awal: `GET /v1/accounts/get/draft-start-amount`
- Publish saldo awal: `POST /v1/accounts/set/save-start-amount`
- Setelah publish, `publishedDate` pada `AccountDraft` akan terisi dan draft tidak dapat diedit ulang
- Setiap publish atau update publish wajib dicatat di `AccountDraftLog`

## 12. Struktur File Import Excel

Template import account memiliki kolom:
| No | Nama Kolom      | Tipe   | Keterangan                            |
|----|-----------------|--------|---------------------------------------|
| 1  | category        | String | Pilihan awalan nomor + nama kategori, contoh `1-XXXX Kas & Bank` (wajib) |
| 2  | accountNumber   | String | Nomor akun (wajib, unik)              |
| 3  | name            | String | Nama akun (wajib)                     |
| 4  | isContra        | String | Ya/Tidak (default Tidak)              |
| 5  | defaultTax      | String | Pilihan nama pajak dari Settings > Tax pada site aktif (opsional) |
| 6  | desc            | String | Keterangan                            |
| 7  | headAccountNumber | String | Pilihan nomor induk dari Account References atau nomor induk baru pada baris lain di file (opsional) |

Import memakai `createAccount` yang sama dengan form create (satu transaksi). Category dan Default Tax memakai dropdown dengan validasi Excel serta validasi ulang saat import. Label Category dibuat oleh `categoryImportLabel`; sumber dropdown kategori dan pajak berada di kolom tersembunyi pada guide, tanpa sheet Category Reference atau Tax Reference. Saldo awal tidak diimpor, gunakan menu Saldo Awal. Template lama tetap diterima dengan nama kategori tanpa awalan atau kode pada kolom Category ID (termasuk export); kolom dibaca berdasarkan nama header, bukan posisi. Export mempertahankan kolom lama di depan, ditambah info (saldo normal, tipe akun, saldo).

Sheet Account References memuat nomor, nama, dan kategori akun site aktif yang dapat dijadikan induk: tidak diarsip, belum memiliki riwayat jurnal, tidak dipakai referensi akun, dan masih dapat menampung anak dalam batas kedalaman hierarki. Dropdown Head Account Number memakai referensi ini dan mengizinkan nomor induk baru pada baris lain di file; seluruh aturan hierarki tetap divalidasi saat import.

## 13. Permission (RBAC)

Setiap fitur atau endpoint baru wajib punya permission (menu + hak CRUD) dan dilindungi `menuAccess`. Jika belum ada menu yang cocok, buat menu baru sekaligus (konstanta, katalog dengan `description` dan `actions`, seed role default, route, frontend). Panduan lengkap dan checklist ada di [CLAUDE.md](CLAUDE.md). Jalankan `npm run check:permissions` sebelum selesai.

