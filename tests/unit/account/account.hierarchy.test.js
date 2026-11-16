const mockFind = jest.fn();
jest.mock('../../../src/modules/account/account.model', () => ({
  Account: { find: (...args) => mockFind(...args) },
}));

const {
  isHeadAccount,
  getNormalBalance,
  computeBalance,
  accountFlags,
  assertPostableAccounts,
  buildAccountTree,
  getDescendantIds,
  rollUpBalances,
  nextSubAccountNumber,
  MAX_ACCOUNT_DEPTH,
  HEAD_PLACEMENT_ERROR,
  buildHeadOf,
  getAncestorIds,
  getSubtreeHeight,
  checkHeadPlacement,
} = require('../../../src/modules/account/account.hierarchy');

const debitCategory = { isDebit: true };
const creditCategory = { isDebit: false };

describe('isHeadAccount', () => {
  test('an account with sub accounts is a head', () => {
    expect(isHeadAccount({ level: 'master', subAccount: ['a'] })).toBe(true);
  });

  test('a standalone master or a sub account is postable', () => {
    expect(isHeadAccount({ level: 'master', subAccount: [] })).toBe(false);
    expect(isHeadAccount({ level: 'sub' })).toBe(false);
  });

  test('level header counts as head even without sub accounts', () => {
    expect(isHeadAccount({ level: 'header', subAccount: [] })).toBe(true);
  });

  test('missing account is not a head', () => {
    expect(isHeadAccount(null)).toBe(false);
  });
});

describe('normal balance', () => {
  test('follows the category side', () => {
    expect(getNormalBalance({ category: debitCategory })).toBe('debit');
    expect(getNormalBalance({ category: creditCategory })).toBe('credit');
  });

  test('a contra account is the opposite of its category', () => {
    expect(getNormalBalance({ category: debitCategory, isContra: true })).toBe('credit');
    expect(getNormalBalance({ category: creditCategory, isContra: true })).toBe('debit');
  });

  test('defaults to debit without a category', () => {
    expect(getNormalBalance({})).toBe('debit');
  });

  test('computeBalance is signed on the normal balance side', () => {
    expect(computeBalance(100, 30, { category: debitCategory })).toBe(70);
    expect(computeBalance(100, 30, { category: creditCategory })).toBe(-70);
    expect(computeBalance(100, 30, { category: debitCategory, isContra: true })).toBe(-70);
  });

  test('accountFlags tells head, postable and normal balance', () => {
    expect(accountFlags({ category: creditCategory, isContra: true, subAccount: ['x'] })).toEqual({
      isHead: true,
      isPostable: false,
      normalBalance: 'debit',
    });
  });
});

describe('account tree and roll up', () => {
  const accounts = [
    { _id: 'asset', category: debitCategory, subAccount: ['cash', 'bank'] },
    { _id: 'cash', category: debitCategory, subAccount: [] },
    { _id: 'bank', category: debitCategory, subAccount: ['bca'] },
    { _id: 'bca', category: debitCategory, subAccount: [] },
    { _id: 'accum', category: debitCategory, isContra: true, subAccount: [] },
  ];

  test('finds roots and descendants', () => {
    const { roots, childrenOf } = buildAccountTree(accounts);
    expect(roots.map((a) => a._id)).toEqual(['asset', 'accum']);
    expect(getDescendantIds('asset', childrenOf).sort()).toEqual(['bank', 'bca', 'cash']);
  });

  test('a head is the sum of its sub accounts, several levels deep', () => {
    const totals = new Map([
      ['cash', { debit: 500, credit: 100 }],
      ['bca', { debit: 300, credit: 0 }],
    ]);
    const result = rollUpBalances(accounts, totals);
    expect(result.get('cash').amount).toBe(400);
    expect(result.get('bank').amount).toBe(300);
    expect(result.get('asset')).toEqual({ debit: 800, credit: 100, amount: 700 });
  });

  test('a contra sub account reduces the head', () => {
    const tree = [
      { _id: 'fixed', category: debitCategory, subAccount: ['vehicle', 'accum'] },
      { _id: 'vehicle', category: debitCategory },
      { _id: 'accum', category: debitCategory, isContra: true },
    ];
    const totals = new Map([
      ['vehicle', { debit: 1000, credit: 0 }],
      ['accum', { debit: 0, credit: 200 }],
    ]);
    const result = rollUpBalances(tree, totals);
    expect(result.get('accum').amount).toBe(200);
    expect(result.get('fixed').amount).toBe(800);
  });

  test('a cycle does not loop forever', () => {
    const cyclic = [
      { _id: 'a', category: debitCategory, subAccount: ['b'] },
      { _id: 'b', category: debitCategory, subAccount: ['a'] },
    ];
    expect(() => rollUpBalances(cyclic, new Map())).not.toThrow();
  });
});

describe('assertPostableAccounts', () => {
  const query = (rows) => ({
    setOptions: () => ({ select: () => ({ session: () => ({ lean: () => Promise.resolve(rows) }) }) }),
  });

  afterEach(() => {
    delete process.env.ENFORCE_POSTABLE_ACCOUNTS;
    mockFind.mockReset();
  });

  test('does nothing while enforcement is off', async () => {
    await expect(assertPostableAccounts(['a'])).resolves.toBeUndefined();
    expect(mockFind).not.toHaveBeenCalled();
  });

  test('rejects a head account when enforced', async () => {
    process.env.ENFORCE_POSTABLE_ACCOUNTS = 'true';
    mockFind.mockReturnValue(query([{ accountNumber: '1100', name: 'Kas dan Bank' }]));
    await expect(assertPostableAccounts(['a', 'b'])).rejects.toThrow(/1100 - Kas dan Bank/);
  });

  test('accepts postable accounts when enforced', async () => {
    process.env.ENFORCE_POSTABLE_ACCOUNTS = 'true';
    mockFind.mockReturnValue(query([]));
    await expect(assertPostableAccounts([{ _id: 'a' }, 'b'])).resolves.toBeUndefined();
  });

  test('a reversal may still touch a head account', async () => {
    process.env.ENFORCE_POSTABLE_ACCOUNTS = 'true';
    await expect(assertPostableAccounts(['a'], { allowHeadForReversal: true })).resolves.toBeUndefined();
    expect(mockFind).not.toHaveBeenCalled();
  });

  test('force checks even when enforcement is off, empty input is ignored', async () => {
    mockFind.mockReturnValue(query([{ accountNumber: '1', name: 'X' }]));
    await expect(assertPostableAccounts(['a'], { force: true })).rejects.toThrow();
    await expect(assertPostableAccounts([null, undefined], { force: true })).resolves.toBeUndefined();
  });
});

describe('nextSubAccountNumber', () => {
  test('uses the next number after the head and its sub accounts', () => {
    expect(nextSubAccountNumber('1100', ['1101', '1102'], new Set(['1100', '1101', '1102']))).toBe('1103');
  });

  test('skips numbers that are taken elsewhere in the site', () => {
    expect(nextSubAccountNumber('1100', [], new Set(['1101']))).toBe('1102');
  });

  test('uses a suffix when the number is not numeric', () => {
    expect(nextSubAccountNumber('KAS', [], new Set())).toBe('KAS-01');
    expect(nextSubAccountNumber('KAS', [], new Set(['KAS-01']))).toBe('KAS-02');
  });
});

describe('nested hierarchy', () => {
  // A > B > C > D, E standalone
  const accounts = [
    { _id: 'A', subAccount: ['B'] },
    { _id: 'B', subAccount: ['C'] },
    { _id: 'C', subAccount: ['D'] },
    { _id: 'D', subAccount: [] },
    { _id: 'E', subAccount: [] },
  ];
  const { childrenOf } = buildAccountTree(accounts);
  const headOf = buildHeadOf(accounts);
  const place = (headId, movingId) => checkHeadPlacement({ headId, movingId, childrenOf, headOf });

  test('ancestors are listed nearest first', () => {
    expect(getAncestorIds('D', headOf)).toEqual(['C', 'B', 'A']);
    expect(getAncestorIds('A', headOf)).toEqual([]);
  });

  test('ancestors stop at a cycle', () => {
    const cyclic = new Map([
      ['X', 'Y'],
      ['Y', 'X'],
    ]);
    expect(getAncestorIds('X', cyclic)).toEqual(['Y']);
  });

  test('subtree height counts the levels below an account', () => {
    expect(getSubtreeHeight('A', childrenOf)).toBe(3);
    expect(getSubtreeHeight('D', childrenOf)).toBe(0);
  });

  test('a sub account can become the head of a new account', () => {
    expect(place('B', null)).toBeNull();
    expect(place('D', null)).toBeNull();
  });

  test('a head can move with its sub accounts under another account', () => {
    expect(place('E', 'B')).toBeNull();
  });

  test('an account cannot move under itself or one of its sub accounts', () => {
    expect(place('B', 'B')).toBe(HEAD_PLACEMENT_ERROR.SELF);
    expect(place('D', 'B')).toBe(HEAD_PLACEMENT_ERROR.CYCLE);
  });

  test(`the hierarchy is at most ${MAX_ACCOUNT_DEPTH} levels`, () => {
    const deep = [...accounts.slice(0, 3), { _id: 'D', subAccount: ['F'] }, { _id: 'F', subAccount: [] }, accounts[4]];
    const tree = buildAccountTree(deep).childrenOf;
    const heads = buildHeadOf(deep);
    // F is level 5: a new account under F would be level 6
    expect(checkHeadPlacement({ headId: 'F', childrenOf: tree, headOf: heads })).toBe(HEAD_PLACEMENT_ERROR.TOO_DEEP);
    // A has 3 levels below it: under E (level 1) it ends at level 5
    expect(place('E', 'A')).toBeNull();
    // under D (level 4) the moved E is level 5
    expect(place('D', 'E')).toBeNull();
    // with F, A has 4 levels below it: under E it would reach level 6
    expect(checkHeadPlacement({ headId: 'E', movingId: 'A', childrenOf: tree, headOf: heads })).toBe(
      HEAD_PLACEMENT_ERROR.TOO_DEEP
    );
  });
});
