const rules = require('../../../src/modules/stock/opname.rules');

const line = (over = {}) => ({
  product: 'p1',
  bookQty: 10,
  countedQty: 10,
  unitCost: 56800,
  reason: null,
  note: '',
  ...over,
});

describe('opname.rules', () => {
  test('difference is counted minus book; an uncounted line has none', () => {
    expect(rules.diffOf(line({ countedQty: 9 }))).toBe(-1);
    expect(rules.diffOf(line({ countedQty: 12 }))).toBe(2);
    expect(rules.diffOf(line({ countedQty: 0 }))).toBe(-10);
    expect(rules.diffOf(line({ countedQty: null }))).toBe(0);
    expect(rules.isCounted(line({ countedQty: 0 }))).toBe(true);
    expect(rules.isCounted(line({ countedQty: null }))).toBe(false);
  });

  test('a reason has to fit the direction of the difference', () => {
    expect(rules.allowedReasons(-1)).toEqual(['rusak', 'kedaluwarsa', 'hilang', 'salah_catat', 'lainnya']);
    expect(rules.allowedReasons(3)).toEqual(['salah_catat', 'ditemukan', 'lainnya']);
    expect(rules.allowedReasons(0)).toEqual([]);
    expect(rules.allowedReasons(-1)).not.toContain('ditemukan');
    expect(rules.allowedReasons(3)).not.toContain('hilang');
  });

  test('sending needs every line counted, every difference explained, and a price for a gain', () => {
    expect(rules.submitProblems([line({ countedQty: null }), line()]).uncounted).toBe(1);
    expect(rules.submitProblems([line({ countedQty: 9 })]).problems[0].message).toBe('Pilih alasan selisih');
    expect(rules.submitProblems([line({ countedQty: 9, reason: 'ditemukan' })]).problems[0].message).toBe(
      'Arah selisih berubah, pilih alasan lagi'
    );
    expect(rules.submitProblems([line({ countedQty: 9, reason: 'lainnya' })]).problems[0].message).toBe(
      'Tulis catatan untuk alasan Lainnya'
    );
    expect(rules.submitProblems([line({ countedQty: 12, reason: 'ditemukan', unitCost: 0 })]).problems[0].message).toContain(
      'harga satuan'
    );
    expect(rules.submitProblems([line({ countedQty: 9, reason: 'hilang' }), line()])).toEqual({
      uncounted: 0,
      problems: [],
    });
  });

  test('summary: more, less and net value', () => {
    const s = rules.summarize([line({ countedQty: 9 }), line({ countedQty: 13, unitCost: 1000 }), line()]);
    expect(s).toMatchObject({
      counted: 3,
      total: 3,
      withDiff: 2,
      gainQty: 3,
      lossQty: 1,
      gainValue: 3000,
      lossValue: 56800,
      netValue: -53800,
    });
  });

  test('the posting plan skips lines without a difference and takes the account of the reason', () => {
    const plan = rules.postingPlan(
      [line({ countedQty: 9, reason: 'hilang' }), line({ product: 'p2' })],
      (reason) => `acc-${reason}`,
      () => 'INV'
    );
    expect(plan).toHaveLength(1);
    expect(plan[0]).toMatchObject({
      direction: 'loss',
      quantity: 1,
      value: 56800,
      reasonAccount: 'acc-hilang',
      inventoryAccount: 'INV',
    });
  });

  test('journal preview: more stock debits inventory, less stock credits it; one entry per account', () => {
    const plan = rules.postingPlan(
      [
        line({ product: 'a', countedQty: 8, reason: 'rusak' }),
        line({ product: 'b', countedQty: 9, reason: 'hilang' }),
        line({ product: 'c', countedQty: 13, reason: 'ditemukan', unitCost: 1000 }),
      ],
      (reason) => ({ rusak: 'BEBAN-RUSAK', hilang: 'BEBAN-HILANG', ditemukan: 'LAIN' }[reason]),
      () => 'INV'
    );
    const preview = rules.journalPreview(plan);
    const of = (account) => preview.find((e) => e.account === account);
    expect(of('BEBAN-RUSAK')).toMatchObject({ debit: 113600, credit: 0 });
    expect(of('BEBAN-HILANG')).toMatchObject({ debit: 56800, credit: 0 });
    expect(of('LAIN')).toMatchObject({ debit: 0, credit: 3000 });
    expect(of('INV')).toMatchObject({ debit: 3000, credit: 170400 });
    // balanced
    const debit = preview.reduce((s, e) => s + e.debit, 0);
    const credit = preview.reduce((s, e) => s + e.credit, 0);
    expect(debit).toBe(credit);
  });

  test('transitions follow the state diagram', () => {
    expect(rules.canTransition('draft', 'start')).toBe(true);
    expect(rules.canTransition('counting', 'start')).toBe(false);
    expect(rules.canTransition('counting', 'submit')).toBe(true);
    expect(rules.canTransition('pending_approval', 'approve')).toBe(true);
    expect(rules.canTransition('pending_approval', 'reject')).toBe(true);
    expect(rules.canTransition('posted', 'cancel')).toBe(true);
    expect(rules.canTransition('cancelled', 'cancel')).toBe(false);
    expect(rules.FROZEN_STATUSES).toEqual(['counting', 'pending_approval']);
  });

  test('a blind line carries no book, difference, cost or value', () => {
    const blind = rules.blindLine({ ...line({ countedQty: 9, reason: 'hilang' }), needsRecount: true });
    expect(Object.keys(blind).sort()).toEqual(['countedAt', 'countedQty', 'isFound', 'needsRecount', 'product']);
  });

  test('the default accounts follow the table of reasons', () => {
    expect(rules.DEFAULT_REASON_ACCOUNT).toEqual({
      rusak: '6-60006',
      kedaluwarsa: '6-60006',
      hilang: '8-10006',
      salah_catat: '8-10001',
      ditemukan: '8-10001',
      lainnya: '8-10001',
    });
    expect(rules.mappingKeyOf('hilang')).toBe('opname_hilang');
  });
});
