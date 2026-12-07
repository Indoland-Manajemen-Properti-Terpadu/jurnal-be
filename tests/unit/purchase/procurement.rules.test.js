const rules = require('../../../src/modules/purchaseRequest/procurement.rules');

const items = [
  { _id: 'a1', quantity: 50, kind: 'GOODS' },
  { _id: 'a2', quantity: 200, kind: 'GOODS' },
];
const quote = (vendor, prices, extra = {}) => ({
  vendor,
  scores: { price: 5, spec: 5, delivery: 5, term: 5 },
  lines: Object.entries(prices).map(([requestItem, unitPrice]) => ({ requestItem, unitPrice, tax: 'ppn' })),
  ...extra,
});
const rateOf = (tax) => (tax === 'ppn' ? 11 : 0);

describe('quoteTotals', () => {
  test('adds tax, takes off the discount and adds shipping', () => {
    const totals = rules.quoteTotals(items, quote('v1', { a1: 56000, a2: 3500 }, { shippingAmount: 50000 }), rateOf);
    expect(totals).toMatchObject({ complete: true, subtotal: 3500000, taxAmount: 385000, total: 3935000 });
  });

  test('a quotation without every item is not complete', () => {
    expect(rules.quoteTotals(items, quote('v1', { a1: 56000 }), rateOf).complete).toBe(false);
  });

  test('uses the negotiated final price', () => {
    const q = quote('v1', { a1: 56000, a2: 3500 });
    q.lines[0].finalPrice = 50000;
    expect(rules.quoteTotals(items, q, () => 0).subtotal).toBe(3200000);
  });

  test('previews retention on DPP without PPN and freight', () => {
    const q = quote(
      'v1',
      { a1: 600000, a2: 225000 },
      {
        shippingAmount: 500000,
        termSnapshot: { billingSplit: 'SINGLE', hasRetention: true, retentionPercent: 5 },
      }
    );
    const totals = rules.quoteTotals(items, q, rateOf);
    expect(totals).toMatchObject({ subtotal: 75000000, taxAmount: 8250000, total: 83750000 });
    expect(rules.quoteTermSchedule(q, totals).retentionAmount).toBe(3750000);
  });
});

describe('minQuotesFor and scoreOf', () => {
  test('three quotations above 10 million, two below', () => {
    expect(rules.minQuotesFor(10000001)).toBe(3);
    expect(rules.minQuotesFor(10000000)).toBe(2);
  });

  test('weighted score 1 to 5, null while incomplete', () => {
    expect(rules.scoreOf({ price: 5, spec: 5, delivery: 5, term: 5 })).toBe(5);
    expect(rules.scoreOf({ price: 5, spec: 3, delivery: 1, term: 1 })).toBe(3.4);
    expect(rules.scoreOf({ price: 5 })).toBeNull();
  });
});

describe('submitErrors', () => {
  test('a route must be chosen', () => {
    expect(rules.submitErrors(items, {}, rateOf)).toEqual(['Pilih jalur pengadaan (bidding atau vendor tunggal)']);
  });

  test('a single vendor needs its reason', () => {
    const proc = { route: 'SINGLE', quotes: [quote('v1', { a1: 1, a2: 1 })], winner: 'v1' };
    expect(rules.submitErrors(items, proc, rateOf)).toEqual(['Alasan vendor tunggal wajib diisi']);
    expect(rules.submitErrors(items, { ...proc, singleReason: 'Satu-satunya distributor' }, rateOf)).toEqual([]);
  });

  test('bidding needs enough quotations unless a reason is given', () => {
    const proc = { route: 'BIDDING', quotes: [quote('v1', { a1: 1, a2: 1 })], winner: 'v1' };
    expect(rules.submitErrors(items, proc, rateOf)).toEqual([
      'Bidding butuh minimal 2 penawaran lengkap, sekarang baru ada 1',
    ]);
    expect(rules.submitErrors(items, { ...proc, belowMinQuotesReason: 'Vendor lain tidak merespons' }, rateOf)).toEqual([]);
  });

  test('a winner that is not the cheapest needs a reason; a raised final price needs a negotiation note', () => {
    const cheap = quote('v1', { a1: 100, a2: 100 });
    const pricey = quote('v2', { a1: 200, a2: 200 });
    pricey.lines[0].finalPrice = 250;
    const proc = { route: 'BIDDING', quotes: [cheap, pricey], winner: 'v2' };
    expect(rules.submitErrors(items, proc, rateOf)).toEqual([
      'Pemenang bukan penawaran termurah: alasan pemilihan wajib diisi',
      'Harga final lebih tinggi dari harga penawaran: catatan negosiasi wajib diisi',
    ]);
    expect(rules.submitErrors(items, { ...proc, reason: 'Garansi', negotiationNote: 'Ongkir' }, rateOf)).toEqual([]);
  });

  test('a winner must be chosen', () => {
    const proc = { route: 'BIDDING', quotes: [quote('v1', { a1: 1, a2: 1 }), quote('v2', { a1: 2, a2: 2 })] };
    expect(rules.submitErrors(items, proc, rateOf)).toEqual(['Pilih vendor pemenang']);
  });

  test('bidding requires every active vendor to have all four scores before submission', () => {
    const proc = {
      route: 'BIDDING',
      quotes: [quote('v1', { a1: 1, a2: 1 }, { scores: null }), quote('v2', { a1: 2, a2: 2 }, { scores: { price: 4 } })],
      winner: 'v1',
    };
    expect(rules.submitErrors(items, proc, rateOf)).toEqual([
      'Penilaian vendor pada penawaran 1 belum lengkap: Harga, Spesifikasi, Waktu penyerahan, Termin',
      'Penilaian vendor pada penawaran 2 belum lengkap: Spesifikasi, Waktu penyerahan, Termin',
    ]);
    proc.quotes[0].scores = { price: 3, spec: 3, delivery: 3, term: 3 };
    proc.quotes[1].scores = { price: 4, spec: 4, delivery: 4, term: 4 };
    expect(rules.submitErrors(items, proc, rateOf)).toEqual([]);
  });

  test('single vendor needs no scores and rejected bidding vendors are excluded', () => {
    const proc = {
      route: 'SINGLE',
      singleReason: 'Distributor resmi',
      quotes: [quote('v1', { a1: 1, a2: 1 }, { scores: null })],
      winner: 'v1',
    };
    expect(rules.submitErrors(items, proc, rateOf)).toEqual([]);
    proc.route = 'BIDDING';
    proc.quotes.push(quote('v2', { a1: 2, a2: 2 }));
    proc.rejectedWinners = [{ vendor: 'v1' }];
    proc.winner = 'v2';
    expect(rules.biddingScoreErrors(proc)).toEqual([]);
  });
});

test('isServiceOrder: only when every item is a service', () => {
  expect(rules.isServiceOrder([{ kind: 'SERVICE' }])).toBe(true);
  expect(rules.isServiceOrder([{ kind: 'SERVICE' }, { kind: 'GOODS' }])).toBe(false);
});

describe('winnerAfterUpdate', () => {
  test('a winner sent is kept, null clears it', () => {
    expect(rules.winnerAfterUpdate('v1', { fromRoute: 'SINGLE', toRoute: 'BIDDING', winner: 'v2' })).toBe('v2');
    expect(rules.winnerAfterUpdate('v1', { fromRoute: 'BIDDING', winner: null })).toBeNull();
  });

  test('changing the route without a winner clears the saved one', () => {
    expect(rules.winnerAfterUpdate('v1', { fromRoute: 'SINGLE', toRoute: 'BIDDING' })).toBeNull();
  });

  test('the same route, or no route sent, keeps the saved winner', () => {
    expect(rules.winnerAfterUpdate('v1', { fromRoute: 'BIDDING', toRoute: 'BIDDING' })).toBe('v1');
    expect(rules.winnerAfterUpdate('v1', { fromRoute: 'BIDDING' })).toBe('v1');
  });
});

describe('quotation discount in rupiah or percent', () => {
  test('a percent discount is taken off the subtotal', () => {
    // subtotal 3.500.000, 10% = 350.000
    const totals = rules.quoteTotals(
      items,
      quote('v1', { a1: 56000, a2: 3500 }, { discountType: 'percentage', discountValue: 10 }),
      () => 0
    );
    expect(totals).toMatchObject({ subtotal: 3500000, discountAmount: 350000, total: 3150000 });
  });

  test('a rupiah discount, and the older rupiah-only field, give the same amount', () => {
    const typed = quote('v1', { a1: 56000, a2: 3500 }, { discountType: 'nominal', discountValue: 100000 });
    const older = quote('v1', { a1: 56000, a2: 3500 }, { discountAmount: 100000 });
    expect(rules.quoteTotals(items, typed, () => 0).total).toBe(3400000);
    expect(rules.quoteTotals(items, older, () => 0).total).toBe(3400000);
    expect(rules.quoteDiscountOf(older)).toEqual({ type: 'nominal', value: 100000 });
    expect(rules.quoteDiscountOf(quote('v1', {}))).toBeNull();
  });
});

describe('clearFinalPrices', () => {
  test('a bidding keeps only the quoted prices', () => {
    const q = quote('v1', { a1: 56000, a2: 3500 });
    q.lines[0].finalPrice = 50000;
    rules.clearFinalPrices([q]);
    expect(q.lines.map((l) => l.finalPrice)).toEqual([null, null]);
    expect(rules.quoteTotals(items, q, () => 0).subtotal).toBe(3500000);
  });

  test('a rejected vendor quotation stays frozen when the route changes', () => {
    const rejected = quote('v1', { a1: 100, a2: 100 });
    const replacement = quote('v2', { a1: 110, a2: 110 });
    rejected.lines[0].finalPrice = 90;
    replacement.lines[0].finalPrice = 95;
    rules.clearFinalPrices([rejected, replacement], { rejectedWinners: [{ vendor: 'v1' }] });
    expect(rejected.lines[0].finalPrice).toBe(90);
    expect(replacement.lines[0].finalPrice).toBeNull();
  });
});

describe('canEditProcurement', () => {
  const doc = (status, approvals = []) => ({ procurement: { status }, approvals });

  test('a draft or a rejected procurement can be changed', () => {
    expect(rules.canEditProcurement(doc('DRAFT'))).toBe(true);
    expect(rules.canEditProcurement(doc('REJECTED'))).toBe(true);
  });

  test('a procurement waiting for approval can be changed until someone approves', () => {
    expect(rules.canEditProcurement(doc('SUBMITTED'))).toBe(true);
    expect(rules.canEditProcurement(doc('SUBMITTED', [{ level: 0, role: 'r1', by: 'u1' }]))).toBe(false);
  });

  test('an approved procurement cannot be changed', () => {
    expect(rules.canEditProcurement(doc('APPROVED'))).toBe(false);
  });
});

describe('withdrawProcurement', () => {
  test('takes a waiting procurement back to draft and clears its approval flow', () => {
    const doc = {
      procurement: { status: 'SUBMITTED' },
      approvalPlan: [{ name: 'Manager', roles: [] }],
      approvalStage: 0,
      approvals: [],
    };
    rules.withdrawProcurement(doc);
    expect(doc).toMatchObject({ procurement: { status: 'DRAFT' }, approvalPlan: [], approvalStage: null, approvals: [] });
  });

  test('leaves a draft or a rejected procurement as it is', () => {
    const rejected = { procurement: { status: 'REJECTED' }, approvalPlan: [{ name: 'Manager' }], approvalStage: null };
    rules.withdrawProcurement(rejected);
    expect(rejected).toMatchObject({ procurement: { status: 'REJECTED' }, approvalPlan: [{ name: 'Manager' }] });
  });
});

describe('rejected winners', () => {
  const submitted = () => ({
    route: 'BIDDING',
    winner: 'v1',
    amount: 3935000,
    quotes: [quote('v1', { a1: 56000, a2: 3500 }), quote('v2', { a1: 57000, a2: 3600 })],
  });

  test('a rejection keeps the winner as rejected and clears the winner', () => {
    const proc = rules.recordRejectedWinner(submitted(), { by: 'u1', reason: 'Harga terlalu mahal' });
    expect(proc.winner).toBeNull();
    expect(proc.rejectedWinners).toEqual([
      expect.objectContaining({
        vendor: 'v1',
        route: 'BIDDING',
        amount: 3935000,
        reason: 'Harga terlalu mahal',
        rejectedBy: 'u1',
      }),
    ]);
    expect(rules.isRejectedVendor(proc, 'v1')).toBe(true);
    expect(rules.isRejectedVendor(proc, 'v2')).toBe(false);
  });

  test('a vendor is kept once even when rejected again', () => {
    const proc = rules.recordRejectedWinner(submitted(), { by: 'u1', reason: 'a' });
    proc.winner = 'v1';
    rules.recordRejectedWinner(proc, { by: 'u2', reason: 'b' });
    expect(proc.rejectedWinners).toHaveLength(1);
  });

  test('a rejected vendor cannot be submitted as the winner', () => {
    const proc = rules.recordRejectedWinner(submitted(), { by: 'u1', reason: 'a' });
    proc.winner = 'v1';
    proc.reason = 'dipilih lagi';
    expect(rules.submitErrors(items, proc, rateOf)).toContain(
      'Vendor pemenang sudah ditolak pada pengajuan sebelumnya: pilih vendor lain'
    );
    proc.winner = 'v2';
    expect(rules.submitErrors(items, proc, rateOf)).toContain(
      'Bidding butuh minimal 2 penawaran lengkap, sekarang baru ada 1'
    );
  });
});

describe('procurement resubmission', () => {
  const eligibleQuote = (vendor, prices) => {
    const result = quote(vendor, prices, {
      quotationNumber: `Q-${vendor}`,
      validUntil: new Date('2026-12-31'),
      leadDays: 7,
      paymentTerm: 'term1',
      attachments: ['file1'],
    });
    result.lines = result.lines.map((line) => ({ ...line, specification: 'Sesuai permintaan' }));
    return result;
  };
  const submitted = () => ({
    route: 'BIDDING',
    status: 'SUBMITTED',
    winner: 'v1',
    quotes: [eligibleQuote('v1', { a1: 100, a2: 100 }), eligibleQuote('v2', { a1: 110, a2: 110 })],
  });

  test('revision keeps the winner and requires a note plus a real change', () => {
    const proc = submitted();
    const snapshot = rules.submissionSnapshot(items, proc);
    proc.status = 'REJECTED';
    proc.revisionNote = 'Sudah diperiksa';
    proc.rejectionHistory = [{ rejectKind: 'REVISION', snapshot }];
    expect(rules.submitErrors(items, proc, rateOf)).toContain('Belum ada yang diubah dari pengajuan yang ditolak');
    proc.quotes[0].lines[0].unitPrice = 95;
    expect(rules.submitErrors(items, proc, rateOf)).toEqual([]);
    proc.revisionNote = '';
    expect(rules.submitErrors(items, proc, rateOf)).toContain('Catatan revisi wajib diisi untuk pengajuan ulang');
  });

  test('vendor rejection needs a replacement quotation to meet the bidding minimum', () => {
    const proc = submitted();
    proc.status = 'REJECTED';
    proc.revisionNote = 'Ganti vendor';
    proc.rejectionHistory = [{ rejectKind: 'VENDOR', snapshot: rules.submissionSnapshot(items, proc) }];
    rules.recordRejectedWinner(proc, { by: 'u1', reason: 'Vendor ditolak' });
    proc.winner = 'v2';
    expect(rules.submitErrors(items, proc, rateOf)).toContain('Butuh 1 penawaran lagi dari vendor lain (1/2 sah)');
    proc.quotes.push(eligibleQuote('v3', { a1: 120, a2: 120 }));
    expect(rules.submitErrors(items, proc, rateOf)).toEqual([]);
  });

  test('snapshot ignores generated nested ids', () => {
    const proc = submitted();
    proc.quotes[0].termSnapshot = { _id: 'generated-1', name: 'DP' };
    const first = rules.submissionSnapshot(items, proc);
    proc.quotes[0].termSnapshot._id = 'generated-2';
    expect(rules.submissionSnapshot(items, proc)).toEqual(first);
  });

  test('legacy revision can be resubmitted with a note when the original snapshot is unavailable', () => {
    const proc = submitted();
    proc.status = 'REJECTED';
    proc.revisionNote = 'Sudah diperbaiki sebelum migrasi';
    proc.rejectionHistory = [{ rejectKind: 'REVISION', legacy: true, snapshot: rules.submissionSnapshot(items, proc) }];
    expect(rules.submitErrors(items, proc, rateOf)).toEqual([]);
  });
});
