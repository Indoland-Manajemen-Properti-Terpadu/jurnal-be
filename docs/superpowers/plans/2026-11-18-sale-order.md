# Pesanan Penjualan dan aksi Penawaran Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans (the user chose inline execution). Steps use checkbox (`- [ ]`) syntax.

**Goal:** Modul Pesanan Penjualan (`/v1/sale-orders`), Buat Pesanan dari penawaran diterima, aksi baru penawaran (duplikat, revisi, hapus), dan menu Aksi (⋮) di daftar Penawaran dan Pesanan.

**Architecture:** Modul `saleOrder` meniru `saleQuote`; helper Mongoose bersama dipindah ke `src/modules/sale/saleDocument.common.js`; logika murni diuji Jest.

**Tech Stack:** Node/Express, Mongoose, Joi, Jest 26; SvelteKit + Svelte 5 + Tailwind 4.

**Spec:** `docs/superpowers/specs/2026-11-18-sale-order-design.md` (dan `2026-11-18-sale-quote-design.md`).

## Global Constraints

- Ikuti `CLAUDE.md`/`agent.instructions.md`: `ApiResponse.success`, `catchAsync`, semua query memfilter `site`, permission `auth()` + `menuAccess` di tiap route, `npm run check:permissions` lolos.
- Angka uang lewat `src/utils/money.js` dan presisi dari `settingService.getDecimalPrecision(site)`; respons menyertakan `precision`.
- Jangan menyentuh modul `sale`, `salePayment`, jurnal, akun, atau stok. Tidak ada approval.
- Jest 26 tidak memuat mongoose: logika di file murni. Jangan menjalankan integration test, backend, atau `require('./src/routes/v1')` (memicu migrasi ke DB).
- **Jangan commit** (permintaan user). Jalankan Jest hanya `node_modules/.bin/jest tests/unit/...`; ESLint `node_modules/.bin/eslint`.
- Pelanggan harus lolos `isCustomerContact` (bukan hanya Supplier/Karyawan).

## Review Focus

1. Dua request bersamaan membuat pesanan dari penawaran yang sama: hanya satu menang (409). Task 5.
2. Void penawaran saat pesanan aktif dibuat: ditolak. Task 2 dan 5.
3. Pesanan dibatalkan lalu dibuat lagi dari penawaran yang sama: berhasil; `quote.order` tidak menggantung. Task 5.
4. Hapus pesanan non-DRAFT atau duplikat penawaran dari site lain: ditolak. Task 2 dan 5.
5. Konversi dengan penawaran PASSED-expired atau bukan ACCEPTED: 400. Task 5.

---

### Task 1: Permission, konstanta, dan tipe nomor

**Files:** Modify `src/constant/roles.js` (`SALES_ORDER: 'JP-SALES-ORDER'`), `src/models/migrations/menu.migration.js` (entri setelah `SALES_QUOTE`: name `Pesanan Penjualan`, `parentMenuId: MENU.SALES`, description dan `actions` awam sesuai bagian Permission di spec, `enabled: allEnabled`), `src/modules/purchase/purchase.constant.js` (`SALE_NUMBER_TYPES` + `'saleOrder'`, `DEFAULT_NUMBER_PREFIX.saleOrder = 'SO'`). Create `src/modules/saleOrder/saleOrder.constant.js`.

**Interfaces:** Produces `MENU.SALES_ORDER`; `ORDER_STATUS = { DRAFT, WAITING_CONFIRMATION, CONFIRMED, COMPLETED, CANCELLED }`; `ORDER_ACTION = { UPDATE: 'update', SEND: 'send', CONFIRM: 'confirm', CANCEL: 'cancel', DELETE: 'delete' }`.

- [ ] **Step 1:** Edit file-file di atas.
- [ ] **Step 2:** Run `node_modules/.bin/eslint src/constant src/models/migrations/menu.migration.js src/modules/purchase/purchase.constant.js src/modules/saleOrder`. Expected: bersih (abaikan error lama `coa.migration.js`).

### Task 2: Aksi baru penawaran (logika, model, service, route)

**Files:** Modify `saleQuote.constant.js` (`QUOTE_ACTION` + `REVISE: 'revise'`, `DELETE: 'delete'`), `saleQuote.logic.js` (`ALLOWED_FROM`: revise dari SENT, delete dari DRAFT), `saleQuote.model.js` (`order`: ObjectId ref `SaleOrder`, default null, `autopopulate: false`), `saleQuote.service.js`, `saleQuote.controller.js`, `saleQuote.routes.js`, `saleQuote.validations.js`. Test: `tests/unit/saleQuote/saleQuote.actions.test.js`.

**Interfaces:** Produces service `duplicateSaleQuote(quoteId, site, userId)`, `reviseSaleQuote(quoteId, site, userId)`, `deleteSaleQuote(quoteId, site, userId)`; `transition(...)` menerima `extraFilter` (dipakai void: `{ order: null }`). Route: `POST /:quoteId/duplicate` (create), `POST /:quoteId/revise` (update), `DELETE /:quoteId` (delete).

- [ ] **Step 1: Write failing tests** `saleQuote.actions.test.js`: `revise only from SENT, also when expired`, `revise from DRAFT or ACCEPTED throws INVALID_STATUS`, `delete only from DRAFT`.
- [ ] **Step 2:** Run `node_modules/.bin/jest tests/unit/saleQuote/saleQuote.actions.test.js`. Expected: FAIL (`ALLOWED_FROM[action]` undefined).
- [ ] **Step 3:** Tambah `REVISE` dan `DELETE` ke constant dan `ALLOWED_FROM`. Run test lagi. Expected: PASS.
- [ ] **Step 4:** Service: `transition` mendapat parameter `extraFilter = {}` yang digabung ke filter `findOneAndUpdate`; void memakai `{ order: null }` dan, bila `doc.order`, melempar `ApiError` 400 "Penawaran sudah dibuat pesanan" sebelum update. `reviseSaleQuote` = transition ke DRAFT dengan `sentAt: null`. `deleteSaleQuote` = `guardTransition(DELETE)` lalu `findOneAndUpdate({_id, site, deleted:false, status: DRAFT}, {$set:{deleted:true, deletedAt:new Date(), updatedBy}})`, 409 bila null. `duplicateSaleQuote` = baca penawaran (site), buat DRAFT baru lewat `createSaleQuote` dengan data disalin (customer, paymentTerm, tags, customerRefNumber, isPriceIncludeTax, discountType/Value, terms, memo, item), `transactionDate` hari ini, `validUntil` = hari ini + selisih hari asal (minimal 0), tanpa `transactionNumber`. Controller, validasi (`idParam`), dan route sesuai Interfaces.
- [ ] **Step 5:** Run `node_modules/.bin/jest tests/unit/saleQuote`, eslint modul, `npm run check:permissions`. Expected: semua lolos.

### Task 3: Helper bersama `saleDocument.common.js`

**Files:** Create `src/modules/sale/saleDocument.common.js`; Modify `saleQuote.service.js`.

**Interfaces:** Produces `assertReferences(data, site)` (customer harus lolos `isCustomerContact`, paymentTerm, tags di site), `priceDocument(data, site, precision)`, `cleanItems(items)`, `assertValidity(from, to, message)` (membandingkan hari Jakarta, bukan timestamp), dipindah apa adanya dari `saleQuote.service.js`.

- [ ] **Step 1:** Pindahkan fungsi-fungsi itu, impor ulang di `saleQuote.service.js`; perilaku tidak berubah (pesan error sama). `assertValidity` mengambil pesan sebagai parameter.
- [ ] **Step 2:** Run jest `tests/unit/saleQuote` dan eslint. Expected: PASS/bersih.

### Task 4: Logika murni pesanan

**Files:** Create `src/modules/saleOrder/saleOrder.logic.js`. Test: `tests/unit/saleOrder/saleOrder.logic.test.js`.

**Interfaces:** Consumes `ORDER_STATUS`, `ORDER_ACTION`. Produces (murni): `assertTransition(order: {status}, action): void` (melempar `Error` dengan `code: 'INVALID_STATUS'`; aturan di spec), `tabFilter(tab: 'running'|'finished'|'cancelled'): object` (filter Mongo `{ status: { $in: [...] } }`), `summarize(rows: Array<{status, total}>): { awaiting:{amount,count}, ready:{amount,count}, invoiced:{amount,count}, counts:{running,finished,cancelled} }`.

- [ ] **Step 1: Write failing tests:** `update allowed in DRAFT WAITING CONFIRMED only`, `send only from DRAFT`, `confirm only from WAITING_CONFIRMATION`, `cancel from WAITING and CONFIRMED but not DRAFT or COMPLETED`, `delete only from DRAFT`, `tabFilter running contains the three open statuses`, `unknown tab throws`, `summarize splits amounts and counts by status`, `summarize is all zero for no orders`.
- [ ] **Step 2:** Run `node_modules/.bin/jest tests/unit/saleOrder`. Expected: FAIL (modul tidak ada).
- [ ] **Step 3:** Implement mengikuti pola `saleQuote.logic.js`.
- [ ] **Step 4:** Run test. Expected: PASS.

### Task 5: Modul pesanan (model, validasi, service, route) dan Buat Pesanan

**Files:** Create `src/modules/saleOrder/saleOrder.{model,validations,service,controller,routes}.js`, `index.js`; Modify `src/routes/v1/index.js` (`/sale-orders`).

**Interfaces:** Consumes Task 2-4 dan `saleDocument.common`. Produces service `createSaleOrder(data, site, userId)`, `createSaleOrderFromQuote(quoteId, data, site, userId)`, `getSaleOrders(site, query)` (hasil + `summary` + `precision`, tiap baris `precision`), `getSaleOrderDetail(id, site)`, `updateSaleOrder(id, data, site, userId)`, `sendSaleOrder`, `confirmSaleOrder`, `cancelSaleOrder(id, reason, site, userId)`, `deleteSaleOrder(id, site, userId)`, `duplicateSaleOrder(id, site, userId)`. Route (semua `auth()` + `menuAccess(MENU.SALES_ORDER, ...)`): `POST /` create; `GET /` read; `POST /from-quote/:quoteId` create; `GET /:orderId` read; `PUT /:orderId` update; `POST /:orderId/send|confirm` update; `POST /:orderId/duplicate` create; `POST /:orderId/cancel` delete; `DELETE /:orderId` delete.

- [ ] **Step 1: Write failing validation test** `tests/unit/saleOrder/saleOrder.validations.test.js`: `accepts a minimal valid body`, `rejects empty items`, `rejects targetDate before transactionDate`, `cancel requires a reason`, `list query rejects an unknown tab`.
- [ ] **Step 2:** Run test. Expected: FAIL.
- [ ] **Step 3:** Tulis validasi (mirip penawaran; `targetDate` opsional; query: `tab` `running|finished|cancelled`, `status` salah satu `ORDER_STATUS`). Run test. Expected: PASS.
- [ ] **Step 4:** Model (field seperti spec; index `{site, transactionNumber}` unik, `{site, status, transactionDate}`, `{site, customer}`; soft delete), service, controller, routes, index, registrasi. Aturan service: update memakai `resolveDiscount`, `buildUpdateSet`, filter `status: { $in: editable }` bersyarat; transisi lewat `findOneAndUpdate` bersyarat (409 bila kalah); `createSaleOrderFromQuote` = transaksi Mongoose: baca penawaran (site) → harus `ACCEPTED` dan `order` kosong, hitung ulang lewat `priceDocument`, nomor lewat `generatePurchaseNumber(site, 'saleOrder', {session})`, buat pesanan dengan `quote`, lalu `SaleQuote.findOneAndUpdate({_id, site, status: ACCEPTED, order: null}, {$set:{order: order._id}}, {session})`; bila null, abort dan 409. `cancelSaleOrder` dan `deleteSaleOrder` mengosongkan `quote.order` (`SaleQuote.updateOne({_id: order.quote, order: order._id}, {$set:{order:null}})`) dalam transaksi yang sama.
- [ ] **Step 5:** Run `node_modules/.bin/jest tests/unit`, eslint modul, `npm run check:permissions`. Expected: suite saleQuote/saleOrder lulus; 6 suite lama gagal seperti sebelumnya; permission lolos.

### Task 6: Frontend, aksi Penawaran

**Files (di `AccountingSandbox/src`):** Modify `lib/stores/permissions.ts` (`SALES_ORDER`), `lib/api/saleQuotes.ts` (`duplicate`, `revise`, `delete`, `createOrder` → `POST /v1/sale-orders/from-quote/:id`; tipe `order?: string | null`), `routes/(app)/sales/quotes/+page.svelte`, `routes/(app)/sales/quotes/[id]/+page.svelte`. Create `lib/components/sales/RowMenu.svelte`.

**Interfaces:** Produces `RowMenu` props `{ label: string; items: { label: string; show?: boolean; danger?: boolean; href?: string; run?: () => void }[] }` (tombol ⋮, daftar menu, tutup saat klik di luar atau Escape, `aria-haspopup`, `aria-expanded`).

- [ ] **Step 1:** Implement `RowMenu`; tambahkan kolom Aksi dengan `RowMenu` di daftar, isi per status sesuai spec: DRAF = Lihat Rincian, Ubah, Kirim, Duplikat, Hapus; Menunggu Jawaban = Lihat Rincian, Tandai Diterima, Tandai Ditolak, Revisi, Duplikat, Batalkan; Diterima = Lihat Rincian, Buat Pesanan (atau Lihat Pesanan bila `order`), Duplikat. Aksi yang mengubah data memakai `ReasonDialog` (alasan untuk Ditolak dan Batalkan; konfirmasi untuk Hapus, Diterima, Buat Pesanan) lalu memuat ulang daftar. Semua dibatasi `$can(MENU.SALES_QUOTE, flag)` dan Buat Pesanan juga `$can(MENU.SALES_ORDER, 'create')`.
- [ ] **Step 2:** Detail penawaran: tambahkan Buat Pesanan/Lihat Pesanan, Duplikat, Revisi, Hapus ke `ActionBar` dengan syarat status yang sama.
- [ ] **Step 3:** Run `npm run check` (hanya 4 error lama di `SearchableSelect`, `dashboard`, `journal/[id]`) dan `node_modules/.bin/eslint` pada file yang diubah. Expected: tanpa error baru.

### Task 7: Frontend, Pesanan

**Files (di `AccountingSandbox/src`):** Rename `lib/components/sales/QuoteForm.svelte` → `SaleDocForm.svelte` dengan prop `kind: 'quote' | 'order'` (label, tanggal kedua, API, tujuan redirect, judul); update `routes/(app)/sales/quotes/new` dan `.../[id]/edit`. Create `lib/api/saleOrders.ts`, `lib/sales/order.ts` (peta status, tab), `routes/(app)/sales/orders/+page.svelte`, `.../new/+page.svelte`, `.../[id]/+page.svelte`, `.../[id]/edit/+page.svelte`. Modify `routes/(app)/sales/+page.svelte` dan `quotes/+page.svelte` (tombol Pesanan di header).

**Interfaces:** Consumes `RowMenu`, `saleQuotesApi` pola. Produces `saleOrdersApi` (`list`, `get`, `create`, `update`, `send`, `confirm`, `cancel(id, reason)`, `duplicate`, `delete`), tipe `SaleOrder`, `OrderSummary`, `ORDER_STATUS` (peta untuk `StatusBadge`).

- [ ] **Step 1:** Generalisasi form (tanpa mengubah perilaku penawaran), `saleOrders.ts`, `order.ts`.
- [ ] **Step 2:** Daftar Pesanan: 3 KPI (Menunggu konfirmasi, Siap difakturkan, Sudah difakturkan), tab Berjalan/Selesai/Dibatalkan dengan jumlah, tabel (No. Pesanan, Pelanggan, Tanggal, Target selesai, Nilai Pesanan, Status), `RowMenu` per status: DRAFT = Lihat Rincian, Ubah, Kirim, Duplikat, Hapus; Menunggu = Lihat Rincian, Ubah, Tandai Dikonfirmasi, Duplikat, Batalkan; Dikonfirmasi = Lihat Rincian, Ubah, Duplikat, Batalkan. Tombol "+ Buat Pesanan" (hak create).
- [ ] **Step 3:** Detail pesanan (info, item, total, penawaran sumber bila ada, tombol aksi sama) dan halaman new/edit.
- [ ] **Step 4:** Run `npm run check` dan eslint pada file baru. Expected: tanpa error baru.

---

## Self-review

- Cakupan spec: permission (T1), aksi penawaran dan blokir void (T2), helper bersama (T3), status/tab/KPI pesanan (T4), model/route/Buat Pesanan/balapan (T5), RowMenu dan aksi penawaran (T6), halaman pesanan (T7). Faktur dan email sengaja di luar cakupan.
- Konsistensi: `ORDER_ACTION`/`QUOTE_ACTION`, `assertTransition`, `tabFilter`, `summarize` dipakai dengan nama sama di logika, service, dan test.
