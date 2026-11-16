const {
  MESSAGES,
  getLineError,
  hasDistinctAccounts,
  getMaxTransactionDate,
  isTransactionDateAllowed,
  normalizeReferenceNumber,
  MAX_AMOUNT,
} = require('../../../src/modules/journal/journal.rules');
const { createJournal } = require('../../../src/modules/journal/journal.validations');

const BANK = '5f0000000000000000000001';
const CASH = '5f0000000000000000000002';

const validateBody = (body) => createJournal.body.validate(body);

describe('journal.rules', () => {
  describe('getLineError', () => {
    test('accepts a line with one side filled, decimals included', () => {
      expect(getLineError({ debit: 1000, credit: 0 })).toBeNull();
      expect(getLineError({ credit: 0.3 })).toBeNull();
    });

    test('rejects zero, negative and two-sided lines', () => {
      expect(getLineError({ debit: 0, credit: 0 })).toBe(MESSAGES.emptyLine);
      expect(getLineError({})).toBe(MESSAGES.emptyLine);
      expect(getLineError({ debit: -1000, credit: 0 })).toBe(MESSAGES.negative);
      expect(getLineError({ debit: -1000, credit: 500 })).toBe(MESSAGES.negative);
      expect(getLineError({ debit: 1000, credit: 1000 })).toBe(MESSAGES.bothSides);
    });
  });

  test('hasDistinctAccounts needs at least two different accounts', () => {
    expect(hasDistinctAccounts([{ account: BANK }, { account: BANK }])).toBe(false);
    expect(hasDistinctAccounts([{ account: BANK }, { account: CASH }])).toBe(true);
  });

  test('transaction date is limited to one year ahead', () => {
    const now = new Date(2026, 10, 16, 10, 0, 0);
    expect(getMaxTransactionDate(now).getFullYear()).toBe(2027);
    expect(isTransactionDateAllowed('2027-11-16', now)).toBe(true);
    expect(isTransactionDateAllowed('2027-11-17', now)).toBe(false);
    expect(isTransactionDateAllowed('2099-01-01', now)).toBe(false);
    expect(isTransactionDateAllowed('2020-01-01', now)).toBe(true);
  });
});

describe('createJournal validation (cases from the frontend team)', () => {
  const today = new Date().toISOString().slice(0, 10);
  const body = (transactionDetail, transactionDate = today) => ({ transactionDate, transactionDetail });

  test('accepts a normal transfer, including decimal amounts', () => {
    const { error } = validateBody(
      body([
        { account: CASH, debit: 0.3, credit: 0 },
        { account: BANK, debit: 0, credit: 0.3 },
      ])
    );
    expect(error).toBeUndefined();
  });

  test('rejects the same account on debit and credit', () => {
    const { error } = validateBody(
      body([
        { account: BANK, debit: 1000, credit: 0 },
        { account: BANK, debit: 0, credit: 1000 },
      ])
    );
    expect(error.message).toBe(MESSAGES.sameAccount);
  });

  test('rejects zero amounts', () => {
    const { error } = validateBody(
      body([
        { account: CASH, debit: 0, credit: 0 },
        { account: BANK, debit: 0, credit: 0 },
      ])
    );
    expect(error.message).toBe(MESSAGES.emptyLine);
  });

  test('rejects negative amounts', () => {
    const { error } = validateBody(
      body([
        { account: CASH, debit: -1000 },
        { account: BANK, credit: -1000 },
      ])
    );
    expect(error).toBeDefined();
  });

  test('rejects a line with both debit and credit', () => {
    const { error } = validateBody(
      body([
        { account: CASH, debit: 1000, credit: 1000 },
        { account: BANK, debit: 0, credit: 0 },
      ])
    );
    expect(error.message).toBe(MESSAGES.bothSides);
  });

  test('rejects a date far in the future', () => {
    const { error } = validateBody(
      body(
        [
          { account: CASH, debit: 1000, credit: 0 },
          { account: BANK, debit: 0, credit: 1000 },
        ],
        '2099-01-01'
      )
    );
    expect(error.message).toBe(MESSAGES.futureDate);
  });

  test('rejects the same account on debit and credit (QA journal #15401)', () => {
    const { error } = validateBody(
      body([
        { account: CASH, debit: 100000, credit: 0 },
        { account: CASH, debit: 0, credit: 100000 },
      ])
    );
    expect(error.message).toBe(MESSAGES.sameAccount);
  });

  test('accepts the maximum amount and rejects anything above it with a clear message', () => {
    const lines = (amount) => [
      { account: CASH, debit: amount, credit: 0 },
      { account: BANK, debit: 0, credit: amount },
    ];
    expect(validateBody(body(lines(MAX_AMOUNT))).error).toBeUndefined();
    expect(validateBody(body(lines(MAX_AMOUNT + 1))).error.message).toBe(MESSAGES.maxAmount);
    // 99.999.999.999.999.999.999 from QA: too large for a JS number, same message instead of "must be a safe number"
    expect(validateBody(body(lines('99999999999999999999'))).error.message).toBe(MESSAGES.maxAmount);
    expect(getLineError({ debit: MAX_AMOUNT + 1 })).toBe(MESSAGES.maxAmount);
  });

  test('accepts a custom alphanumeric transaction number and trims it', () => {
    const { error, value } = validateBody({
      ...body([
        { account: CASH, debit: 1000, credit: 0 },
        { account: BANK, debit: 0, credit: 1000 },
      ]),
      referenceNumber: '  QA-JRNL-001 ',
    });
    expect(error).toBeUndefined();
    expect(value.referenceNumber).toBe('QA-JRNL-001');
  });
});

describe('normalizeReferenceNumber', () => {
  test('trims and turns empty values into null', () => {
    expect(normalizeReferenceNumber(' QA-JRNL-001 ')).toBe('QA-JRNL-001');
    expect(normalizeReferenceNumber('   ')).toBeNull();
    expect(normalizeReferenceNumber('')).toBeNull();
    expect(normalizeReferenceNumber(null)).toBeNull();
    expect(normalizeReferenceNumber(undefined)).toBeNull();
  });
});
