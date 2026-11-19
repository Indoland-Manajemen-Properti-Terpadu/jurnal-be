# Penawaran Penjualan (saleQuote) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Modul Penawaran Penjualan: API `/v1/sale-quotes` di `jurnal-be` dan halaman daftar, form 3 langkah, serta detail di `AccountingSandbox`.

**Architecture:** Modul baru `src/modules/saleQuote/` meniru `purchaseOrder` (model, service, controller, routes, validations). Aturan status dan KPI ada di file murni tanpa mongoose supaya bisa diuji Jest. Total memakai `computeSaleTotals` dari `sale.calc.js`. Nomor dokumen lewat `generatePurchaseNumber` (tipe baru `saleQuote`).

**Tech Stack:** Node/Express, Mongoose, Joi, Jest 26 (backend); SvelteKit + Svelte 5 + Tailwind 4 (frontend).

**Spec:** `docs/superpowers/specs/2026-11-18-sale-quote-design.md`

## Global Constraints

- Ikuti `agent.instructions.md` dan `CLAUDE.md` repo: response lewat `ApiResponse.success`, handler lewat `catchAsync`, semua query memfilter `site`.
- Angka uang lewat `src/utils/money.js` (`roundMoney`, `roundAll`), tanpa angka 2 yang ditulis langsung. Presisi dari `settingService.getDecimalPrecision(site)` sekali per request. Respons daftar dan detail menyertakan `precision`.
- Permission: `MENU.SALES_QUOTE = 'JP-SALES-QUOTE'`, `parentMenuId: MENU.SALES`, `enabled: ['c','r','u','d']`. Jangan mengubah `menuId` yang ada.
- Tanpa approval, tanpa jurnal, tanpa menyentuh akun, stok, atau saldo. Modul `sale`, `salePayment`, dan purchase tidak diubah (kecuali menambah tipe nomor).
- Tidak ada cron: `EXPIRED` dihitung saat dibaca (zona `Asia/Jakarta`).
- Jest 26 tidak memuat mongoose di Node 26: logika di file murni, tidak ada integration test di DB dev.
- Tidak commit sebelum user setuju melakukan commit; langkah "Commit" dijalankan hanya bila user sudah memintanya.

## Review Focus

Masukan yang tidak dibahas spec tetapi paling mungkin terjadi, beserta task yang mengujinya:

1. `validUntil` = hari ini (Jakarta) belum EXPIRED, termasuk pukul 23:30 UTC/06:30 WIB. Task 2.
2. Konversi saat belum ada penawaran selesai: `null`, bukan `NaN` atau 0%. Task 2.
3. `validUntil` sebelum `transactionDate`, `items` kosong, diskon persen > 100: ditolak 400. Task 3.
4. Customer, produk, atau pajak dari site lain: 400, bukan tersimpan. Task 3.
5. Dua request bersamaan (kirim dan batalkan, atau terima dan tolak): hanya satu menang, lewat update bersyarat status. Task 4.

---

### Task 1: Permission, konstanta, dan tipe nomor

**Files:**
- Modify: `src/constant/roles.js` (tambah `SALES_QUOTE: 'JP-SALES-QUOTE'` di `MENU`, dekat `SALES`)
- Modify: `src/models/migrations/menu.migration.js` (entri baru setelah `MENU.SALES`, pola `PURCHASE_REPORT`)
- Modify: `src/models/migrations/menuAccessRolePermission.migration.js` (role yang punya `MENU.SALES` mendapat `{ menuId: MENU.SALES_QUOTE, parentMenuId: MENU.SALES, ...sama }`)
- Modify: `src/modules/purchase/purchase.constant.js` (`SALE_NUMBER_TYPES = ['saleQuote']`, `DEFAULT_NUMBER_PREFIX.saleQuote = 'PNW'`)
- Modify: `src/modules/setting/setting.model.js:11` (enum `type` ikut `SALE_NUMBER_TYPES`)
- Create: `src/modules/saleQuote/saleQuote.constant.js`

**Interfaces:**
- Produces: `MENU.SALES_QUOTE`; `SALE_NUMBER_TYPES`; `QUOTE_STATUS = { DRAFT, SENT, ACCEPTED, REJECTED, VOID }` (nilai string sama dengan nama); `QUOTE_ACTION = { SEND: 'send', ACCEPT: 'accept', REJECT: 'reject', VOID: 'void', UPDATE: 'update' }`.

- [ ] **Step 1:** Tambah konstanta dan enum di atas. Katalog menu: `name: 'Penawaran Penjualan'`, `description` awam ("Penawaran harga ke pelanggan sebelum ada kesepakatan"), `actions` konkret: create = membuat penawaran; read = melihat daftar, detail, dan mencetak penawaran; update = mengubah penawaran draf, mengirim, serta menandai diterima atau ditolak pelanggan; delete = membatalkan (void) penawaran. Role default: semua role yang sekarang punya `MENU.SALES` memperoleh hak yang sama.
- [ ] **Step 2:** Run `npm run check:permissions`. Expected: lolos (route penawaran belum ada, menu belum dipakai tidak diblokir; bila skrip menolak menu tanpa route, selesaikan Task 3 lebih dulu lalu jalankan ulang).
- [ ] **Step 3:** Run `npm run lint`. Expected: tanpa error.
- [ ] **Step 4: Commit** `feat(saleQuote): add permission menu and number type`

---

### Task 2: Logika murni status dan KPI

**Files:**
- Create: `src/modules/saleQuote/saleQuote.logic.js`
- Test: `tests/unit/saleQuote/saleQuote.logic.test.js`

**Interfaces:**
- Consumes: `QUOTE_STATUS`, `QUOTE_ACTION` (Task 1).
- Produces (semua murni, tanpa mongoose):
  - `getDisplayStatus(quote: {status, validUntil}, now?: Date): 'DRAFT'|'SENT'|'ACCEPTED'|'REJECTED'|'EXPIRED'|'VOID'`. `EXPIRED` bila `SENT` dan tanggal Jakarta `now` > tanggal Jakarta `validUntil`.
  - `assertTransition(quote, action: QUOTE_ACTION, now?: Date): void`, melempar `Error` dengan `code` `INVALID_STATUS` atau `EXPIRED`. Aturan: `update` dan `send` hanya `DRAFT`; `accept` dan `reject` hanya `SENT` dan belum EXPIRED; `void` dari `DRAFT`, `SENT`, `ACCEPTED`.
  - `tabFilter(tab: 'running'|'accepted'|'finished', now?: Date): object`, filter query Mongo (`status`, `validUntil`). `running` = DRAFT + SENT belum expired; `accepted` = ACCEPTED; `finished` = REJECTED + VOID + SENT expired.
  - `summarize(rows: Array<{status, validUntil, total}>, now?: Date): { awaiting: {amount, count}, accepted: {amount, count}, conversionRate: number|null }`. `conversionRate` = ACCEPTED ÷ (ACCEPTED + REJECTED + EXPIRED) sebagai pecahan 0..1, `null` bila penyebut 0.

- [ ] **Step 1: Write the failing tests.** Nama: `EXPIRED only after the Jakarta day of validUntil ends`, `accept on expired SENT throws code EXPIRED`, `update and send only from DRAFT`, `void allowed from DRAFT SENT ACCEPTED but not REJECTED`, `summarize conversion is null with no finished quotes`, `summarize conversion is 0.5 for 1 accepted and 1 rejected`, `tabFilter finished includes expired SENT`. Assertion batas hari: `validUntil = 2026-11-15`, `now = 2026-11-15T16:30:00Z` (23:30 WIB) tetap `SENT`; `now = 2026-11-15T17:00:00Z` (00:00 WIB 16 Nov) menjadi `EXPIRED`.
- [ ] **Step 2:** Run `npx jest tests/unit/saleQuote/saleQuote.logic.test.js`. Expected: FAIL (modul belum ada).
- [ ] **Step 3:** Implement fungsi di atas di `saleQuote.logic.js`; bandingkan tanggal dengan `moment-timezone` `Asia/Jakarta` (sudah dipakai `purchaseNumber.js`).
- [ ] **Step 4:** Run test yang sama. Expected: PASS.
- [ ] **Step 5: Commit** `feat(saleQuote): add status and summary logic`

---

### Task 3: Model, validasi, rute, dan pendaftaran

**Files:**
- Create: `src/modules/saleQuote/saleQuote.model.js`, `saleQuote.validations.js`, `saleQuote.routes.js`, `saleQuote.controller.js`, `index.js`
- Modify: `src/routes/v1/index.js` (daftarkan `{ path: '/sale-quotes', route: SaleQuoteModule.routes }` dekat `/sale-payments`)
- Test: `tests/unit/saleQuote/saleQuote.validations.test.js`

**Interfaces:**
- Consumes: Task 1 dan 2.
- Produces: model `SaleQuote` sesuai bagian "Model" di spec (field utama, soft delete `mongooseDelete` seperti `purchaseOrder`, index `{site, transactionNumber}` unik, `{site, status, transactionDate}`, `{site, customer}`), dan service dengan signature (dipakai controller, diimplementasikan Task 4):
  `createSaleQuote(body, site, userId)`, `getSaleQuotes(site, query)`, `getSaleQuoteById(id, site)`, `updateSaleQuote(id, body, site, userId)`, `sendSaleQuote(id, site, userId)`, `acceptSaleQuote(id, site, userId)`, `rejectSaleQuote(id, reason, site, userId)`, `voidSaleQuote(id, reason, site, userId)`, `addAttachments(id, files, site)`, `printSaleQuote(id, site)`.
  Route (semua `auth()` + `menuAccess(MENU.SALES_QUOTE, …)`): `POST /` create; `GET /` read; `GET /:quoteId` read; `PUT /:quoteId` update; `GET /:quoteId/print` read; `POST /:quoteId/send|accept|reject` update; `POST /:quoteId/void` delete; `POST /:quoteId/attachments` update (pakai `uploadAttachments` dari `purchase.common` sebelum `validate`, seperti `purchaseOrder.routes.js`).

- [ ] **Step 1: Write failing validation tests.** Nama: `rejects empty items`, `rejects validUntil before transactionDate`, `rejects percentage discount above 100`, `accepts a minimal valid body`, `void and reject require a reason`. Jalankan `validate` Joi langsung terhadap schema `createSaleQuote`.
- [ ] **Step 2:** Run `npx jest tests/unit/saleQuote/saleQuote.validations.test.js`. Expected: FAIL.
- [ ] **Step 3:** Tulis model, validasi (item: `product`, `description`, `quantity` min 0.01, `unitPrice` min 0, `tax`; query daftar: `page`, `limit`, `search`, `status`, `tab`, `customer`, `startDate`, `endDate`, `sortBy`), rute, controller, `index.js`, dan stub service yang melempar `501` sampai Task 4 (agar modul terload). Pola mengikuti file `purchaseOrder.*`.
- [ ] **Step 4:** Run test validasi (Expected: PASS), lalu `node -e "require('./src/routes/v1')"` (Expected: tanpa error), `npm run check:permissions` (Expected: lolos), `npm run lint`.
- [ ] **Step 5: Commit** `feat(saleQuote): add model, validations, and routes`

---

### Task 4: Service

**Files:**
- Modify: `src/modules/saleQuote/saleQuote.service.js` (ganti stub Task 3)
- Test: `tests/unit/saleQuote/saleQuote.price.test.js` (hanya untuk fungsi murni `priceQuote`, di `saleQuote.logic.js`)

**Interfaces:**
- Consumes: `generatePurchaseNumber(site, 'saleQuote', {session})` (`src/modules/purchase/purchaseNumber.js`), `computeSaleTotals`, `numberSearch` dan `addAttachments` (`purchase.common`), `getDecimalPrecision`, fungsi Task 2.
- Produces: tambahan di `saleQuote.logic.js`: `priceQuote(data: {items: Array<{quantity, unitPrice, taxRate?}>, isPriceIncludeTax?, discountType?, discountValue?, withholdingType?, withholdingValue?}, precision: number): {items, subtotal, discountAmount, taxAmount, total, withholdingAmount, finalAmount}` (membungkus `computeSaleTotals`, mengembalikan item dengan `amount`, `discountAmount`, `taxAmount`).

- [ ] **Step 1: Write failing test** `priceQuote matches computeSaleTotals for the same items` (assert `total` sama dan semua angka dibulatkan ke presisi 0 dan 4, bukan hanya 2), dan `total is summed from raw values`.
- [ ] **Step 2:** Run `npx jest tests/unit/saleQuote/saleQuote.price.test.js`. Expected: FAIL.
- [ ] **Step 3:** Implement `priceQuote`. Run test. Expected: PASS.
- [ ] **Step 4:** Implement service. Aturan yang harus dipegang:
  - Create dan update: customer, product, tax, paymentTerm harus milik `site` (404/400 jelas), `validUntil >= transactionDate`, lalu `priceQuote` dengan `taxRate` dari tax. Nomor dibuat di dalam transaksi Mongoose pada create (nomor dipakai sekali).
  - Update hanya `DRAFT` (`assertTransition(quote, 'update')`).
  - `send`, `accept`, `reject`, `void`: `assertTransition` lalu `findOneAndUpdate({_id, site, status: <status asal>}, …)`. Bila hasilnya `null`, lempar `409` ("status sudah berubah"). Isi `sentAt`, `acceptedAt`, `rejectedAt`, `rejectReason`, `voidReason`, `updatedBy`.
  - `getSaleQuotes`: filter `site`, `tab` lewat `tabFilter`, `status`, `customer`, rentang tanggal, `search` lewat `numberSearch`; respons memakai `paginate` dan menambahkan `summary` (dari `summarize` atas seluruh penawaran site yang cocok filter non-tab) dan `precision`. Tiap baris menyertakan `displayStatus`.
  - Detail menyertakan `displayStatus` dan `precision`.
  - Error `INVALID_STATUS` dan `EXPIRED` dari logika diubah menjadi `ApiError` 400.
- [ ] **Step 5:** Run `npx jest tests/unit/saleQuote`, `npm run lint`, `npm run check:permissions`. Expected: semua lolos.
- [ ] **Step 6: Commit** `feat(saleQuote): add quote service`

---

### Task 5: Cetak penawaran

**Files:**
- Create: `src/modules/saleQuote/saleQuote.print.js`
- Modify: `saleQuote.service.js` (`printSaleQuote`), `saleQuote.controller.js`

**Interfaces:**
- Consumes: pola `printPurchaseOrder` di `src/modules/purchase/purchase.print.js` dan `sale.invoice.js`.
- Produces: PDF penawaran (pelanggan, nomor, tanggal, berlaku sampai, item, diskon, pajak, total, syarat, catatan). Angka diformat `formatMoney(value, precision)` dengan `precision` dari setting.

- [ ] **Step 1:** Implement mengikuti `printPurchaseOrder`; builder murni menerima `(quote, precision)` agar bisa diuji.
- [ ] **Step 2:** Tambah test builder di `tests/unit/saleQuote/saleQuote.print.test.js`: `uses the given precision` (presisi 0 dan 3). Run `npx jest tests/unit/saleQuote`. Expected: PASS.
- [ ] **Step 3: Commit** `feat(saleQuote): add quote print`

---

### Task 6: Frontend API, daftar, dan sidebar

**Files (di `~/indoland/AccountingSandbox/src`):**
- Create: `lib/api/saleQuotes.ts`, `routes/(app)/sales/quotes/+page.svelte`
- Modify: entri sidebar Penjualan (cari dengan `grep -rn "Retur Pembelian" src`), tambah "Penawaran" dengan `$can(MENU.SALES_QUOTE, 'read')`; tambah `SALES_QUOTE: 'JP-SALES-QUOTE'` di `MENU` pada `$lib/stores/permissions`.

**Interfaces:**
- Produces: `saleQuotesApi` dengan `list(query)`, `get(id)`, `create(body)`, `update(id, body)`, `send(id)`, `accept(id)`, `reject(id, reason)`, `void(id, reason)`, `print(id)`; tipe `SaleQuote` (termasuk `displayStatus`, `precision`) dan `SaleQuoteSummary`. Mengikuti `lib/api/purchase.ts` (`resource(...)`).

- [ ] **Step 1:** Implement API client dan halaman daftar: KPI (menunggu jawaban, diterima, tingkat konversi; konversi `null` tampil "-"), tab Berjalan/Diterima/Selesai dengan jumlah, tabel (nomor, pelanggan, tanggal, berlaku sampai, nilai, status), pencarian, paginasi. Nilai uang dengan presisi dari `precision` respons. Tombol "Buat Penawaran" hanya jika `$can(MENU.SALES_QUOTE, 'create')`. Pola komponen mengikuti `DocList.svelte` dan `routes/(app)/sales/+page.svelte`.
- [ ] **Step 2:** Run `npm run check` di `AccountingSandbox`. Expected: tanpa error tipe.
- [ ] **Step 3:** Jalankan app (dev server) dan buka `/sales/quotes` dengan backend lokal. Expected: daftar kosong tampil, 403 tampil sebagai pesan jelas untuk role tanpa hak read.
- [ ] **Step 4: Commit** `feat(sales): add quotes list page`

---

### Task 7: Frontend form 3 langkah dan detail

**Files (di `AccountingSandbox/src`):**
- Create: `routes/(app)/sales/quotes/new/+page.svelte`, `routes/(app)/sales/quotes/[id]/+page.svelte`, `routes/(app)/sales/quotes/[id]/edit/+page.svelte`, `lib/components/sales/QuoteForm.svelte`

**Interfaces:**
- Consumes: `saleQuotesApi` (Task 6); komponen item, total, dan pemilih pelanggan dari form faktur (`routes/(app)/sales/create`) dan `lib/components/purchase/Totals.svelte`.
- Produces: `QuoteForm` (props: `initial?: SaleQuote`, `onSubmit(body, mode: 'draft'|'send')`).

- [ ] **Step 1:** Implement `QuoteForm` dengan tiga langkah: (1) pelanggan, nomor (kosong = otomatis), tanggal, berlaku sampai, syarat pembayaran, unit/tower, referensi pelanggan; (2) item produk/jasa; (3) diskon, pajak, syarat, catatan, lampiran. Tombol "Batal", "Simpan sebagai Draf", "Lanjut". Validasi sisi klien: berlaku sampai tidak boleh sebelum tanggal, minimal satu item.
- [ ] **Step 2:** Halaman detail: info, item, total, lampiran, dan tombol aksi menurut `displayStatus` dan `$can`: Edit (DRAFT, update), Kirim (DRAFT, update), Diterima/Ditolak (SENT, update; sembunyikan bila EXPIRED), Void (DRAFT/SENT/ACCEPTED, delete; dengan dialog alasan), Cetak (read). Error API (403, 409) ditampilkan jelas.
- [ ] **Step 3:** Run `npm run check`. Expected: tanpa error.
- [ ] **Step 4:** Uji manual di browser: buat draf, kirim, terima; buat lalu tolak; void; edit penawaran non-DRAFT tidak tersedia; cek KPI dan tab berubah sesuai. Expected: semuanya sesuai spec.
- [ ] **Step 5: Commit** `feat(sales): add quote form and detail pages`

---

## Self-review

- Cakupan spec: permission (T1), status/EXPIRED/KPI/tab (T2), model dan route (T3), hitungan, nomor, filter, atomik (T4), cetak (T5), halaman frontend (T6, T7), test (T2 sampai T5). Tidak ada kesenjangan.
- Konsistensi tipe: `QUOTE_STATUS`, `QUOTE_ACTION`, `assertTransition`, `tabFilter`, `summarize`, dan `priceQuote` didefinisikan sekali dan dipakai dengan nama yang sama.
- Keputusan pembangun yang diambil di plan: tipe nomor `saleQuote` ditambahkan ke mekanisme `generatePurchaseNumber` yang ada (tanpa generator baru); default nomor `PNW-<tahun>-<5 digit>`, bukan `PNW/2026/11/0001` seperti referensi (format itu dicapai lewat Settings > Penomoran Dokumen).
