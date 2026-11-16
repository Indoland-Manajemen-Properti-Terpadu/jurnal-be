const httpStatus = require('http-status');
const ApiError = require('../../utils/ApiError');

const NORMAL_BALANCE = { DEBIT: 'debit', CREDIT: 'credit' };

const idOf = (value) => {
  if (!value) return null;
  const raw = value._id || value.id || value;
  return String(raw);
};

/**
 * Whether posting to head accounts is blocked. Turn on (ENFORCE_POSTABLE_ACCOUNTS=true) only after the
 * head account migration has run, otherwise existing mappings that point to a head start failing.
 * @returns {boolean}
 */
const isPostableEnforced = () => process.env.ENFORCE_POSTABLE_ACCOUNTS === 'true';

/**
 * A head (header) account only groups its sub accounts and is never posted to.
 * @param {Object} account
 * @returns {boolean}
 */
const isHeadAccount = (account) => {
  if (!account) return false;
  return account.level === 'header' || (Array.isArray(account.subAccount) && account.subAccount.length > 0);
};

/**
 * Normal balance side of an account: the category side, flipped for a contra account.
 * @param {Object} account account with `category.isDebit` and `isContra`
 * @returns {'debit'|'credit'}
 */
const getNormalBalance = (account) => {
  const categoryIsDebit =
    account && account.category && account.category.isDebit !== undefined ? account.category.isDebit : true;
  const isDebit = account && account.isContra ? !categoryIsDebit : categoryIsDebit;
  return isDebit ? NORMAL_BALANCE.DEBIT : NORMAL_BALANCE.CREDIT;
};

/**
 * Signed account balance in the account's own normal balance direction.
 * @param {number} debit
 * @param {number} credit
 * @param {Object} account account with `category.isDebit` and `isContra`
 * @returns {number}
 */
const computeBalance = (debit, credit, account) => {
  const d = debit || 0;
  const c = credit || 0;
  return getNormalBalance(account) === NORMAL_BALANCE.DEBIT ? d - c : c - d;
};

/**
 * Fields added to every account response.
 * @param {Object} account
 * @returns {{isHead: boolean, isPostable: boolean, normalBalance: string}}
 */
const accountFlags = (account) => ({
  isHead: isHeadAccount(account),
  isPostable: !isHeadAccount(account),
  normalBalance: getNormalBalance(account),
});

/**
 * Reject head accounts among the given account ids.
 * @param {Array<ObjectId|Object>} accountIds
 * @param {Object} [options]
 * @param {ClientSession} [options.session]
 * @param {boolean} [options.allowHeadForReversal] voiding an old journal that still sits on a head account
 * @param {boolean} [options.force] check even when ENFORCE_POSTABLE_ACCOUNTS is off
 * @returns {Promise<void>}
 */
const assertPostableAccounts = async (accountIds, { session = null, allowHeadForReversal = false, force = false } = {}) => {
  if (allowHeadForReversal || (!force && !isPostableEnforced())) return;
  const ids = [...new Set((accountIds || []).map(idOf).filter(Boolean))];
  if (ids.length === 0) return;
  // required lazily: account.model pulls in the category model, keep this helper cheap to import
  // eslint-disable-next-line global-require
  const { Account } = require('./account.model');
  const heads = await Account.find({
    _id: { $in: ids },
    $or: [{ level: 'header' }, { 'subAccount.0': { $exists: true } }],
  })
    .setOptions({ autopopulate: false })
    .select('name accountNumber')
    .session(session)
    .lean();
  if (heads.length > 0) {
    const label = heads.map((h) => `${h.accountNumber} - ${h.name}`).join(', ');
    throw new ApiError(
      httpStatus.BAD_REQUEST,
      `Akun induk (head account) tidak dapat dipakai untuk transaksi atau pengaturan: ${label}. Gunakan sub akunnya.`
    );
  }
};

/**
 * Build a head → sub accounts tree. Accounts without a head (or whose head is not in the list) are roots.
 * @param {Array<Object>} accounts plain accounts with `id`/`_id`, `subAccount` ids or docs
 * @returns {{roots: Array<Object>, childrenOf: Map<string, string[]>}}
 */
const buildAccountTree = (accounts) => {
  const byId = new Map(accounts.map((a) => [idOf(a), a]));
  const childrenOf = new Map();
  const childSet = new Set();
  accounts.forEach((account) => {
    const children = (account.subAccount || []).map(idOf).filter((id) => byId.has(id));
    childrenOf.set(idOf(account), children);
    children.forEach((id) => childSet.add(id));
  });
  const roots = accounts.filter((a) => !childSet.has(idOf(a)));
  return { roots, childrenOf };
};

/**
 * All descendant ids of a head (depth first), guarding against cycles.
 * @param {string} headId
 * @param {Map<string, string[]>} childrenOf
 * @returns {string[]}
 */
const getDescendantIds = (headId, childrenOf) => {
  const seen = new Set();
  const stack = [...(childrenOf.get(String(headId)) || [])];
  while (stack.length) {
    const id = stack.pop();
    if (!seen.has(id)) {
      seen.add(id);
      stack.push(...(childrenOf.get(id) || []));
    }
  }
  return [...seen];
};

/**
 * Deepest level of the account hierarchy: a top level account is level 1.
 */
const MAX_ACCOUNT_DEPTH = 5;

/**
 * Sub account id → head account id, from the `subAccount` lists.
 * @param {Array<Object>} accounts
 * @returns {Map<string, string>}
 */
const buildHeadOf = (accounts) => {
  const headOf = new Map();
  (accounts || []).forEach((head) => (head.subAccount || []).forEach((sub) => headOf.set(idOf(sub), idOf(head))));
  return headOf;
};

/**
 * Ancestors of an account, nearest first: [head, head of the head, ...]. Stops at a cycle.
 * @param {string} id
 * @param {Map<string, string>} headOf
 * @returns {string[]}
 */
const getAncestorIds = (id, headOf) => {
  const ancestors = [];
  const seen = new Set([String(id)]);
  let current = headOf.get(String(id));
  while (current && !seen.has(current)) {
    ancestors.push(current);
    seen.add(current);
    current = headOf.get(current);
  }
  return ancestors;
};

/**
 * Number of levels below an account: 0 for an account without sub accounts.
 * @param {string} id
 * @param {Map<string, string[]>} childrenOf
 * @returns {number}
 */
const getSubtreeHeight = (id, childrenOf, trail = new Set()) => {
  const key = String(id);
  if (trail.has(key)) return 0;
  const children = childrenOf.get(key) || [];
  if (children.length === 0) return 0;
  const next = new Set(trail).add(key);
  return 1 + Math.max(...children.map((child) => getSubtreeHeight(child, childrenOf, next)));
};

const HEAD_PLACEMENT_ERROR = { SELF: 'SELF', CYCLE: 'CYCLE', TOO_DEEP: 'TOO_DEEP' };

/**
 * Whether an account (new when `movingId` is empty, or an existing one together with its sub accounts) can be placed
 * under `headId` in the hierarchy.
 * @param {Object} params
 * @param {string} params.headId
 * @param {string} [params.movingId]
 * @param {Map<string, string[]>} params.childrenOf
 * @param {Map<string, string>} params.headOf
 * @returns {string|null} one of HEAD_PLACEMENT_ERROR, or null when the placement is valid
 */
const checkHeadPlacement = ({ headId, movingId = null, childrenOf, headOf }) => {
  const head = String(headId);
  const moving = movingId ? String(movingId) : null;
  if (moving && moving === head) return HEAD_PLACEMENT_ERROR.SELF;
  if (moving && getDescendantIds(moving, childrenOf).includes(head)) return HEAD_PLACEMENT_ERROR.CYCLE;
  const headLevel = getAncestorIds(head, headOf).length + 1;
  const height = moving ? getSubtreeHeight(moving, childrenOf) : 0;
  if (headLevel + 1 + height > MAX_ACCOUNT_DEPTH) return HEAD_PLACEMENT_ERROR.TOO_DEEP;
  return null;
};

/**
 * Balance of every account. A postable account uses its own postings, a head account is the sum of the
 * postings of its sub accounts (debit and credit add up, so a contra sub account reduces the head).
 * @param {Array<Object>} accounts accounts with `category`, `isContra`, `subAccount`
 * @param {Map<string, {debit: number, credit: number}>|Object} totalsById own debit/credit per account id
 * @returns {Map<string, {debit: number, credit: number, amount: number}>}
 */
const rollUpBalances = (accounts, totalsById) => {
  const totals = totalsById instanceof Map ? totalsById : new Map(Object.entries(totalsById || {}));
  const { childrenOf } = buildAccountTree(accounts);
  const byId = new Map(accounts.map((a) => [idOf(a), a]));
  const result = new Map();

  const resolve = (id, trail = new Set()) => {
    if (result.has(id)) return result.get(id);
    const account = byId.get(id);
    const children = trail.has(id) ? [] : childrenOf.get(id) || [];
    // own postings first: a head account has none once migrated, but a legacy head may still carry some
    const own = totals.get(id) || {};
    let debit = own.debit || 0;
    let credit = own.credit || 0;
    if (children.length > 0) {
      const nextTrail = new Set(trail).add(id);
      children.forEach((childId) => {
        const child = resolve(childId, nextTrail);
        debit += child.debit;
        credit += child.credit;
      });
    }
    const value = { debit, credit, amount: computeBalance(debit, credit, account) };
    result.set(id, value);
    return value;
  };

  accounts.forEach((a) => resolve(idOf(a)));
  return result;
};

/**
 * Next free account number under a head: the highest number of the head and its sub accounts plus one
 * (keeping the width of the head number), or `<head>-01` for a number that is not numeric.
 * @param {string} headNumber
 * @param {string[]} siblingNumbers numbers of the current sub accounts
 * @param {Set<string>} used every number of the site
 * @returns {string}
 */
const nextSubAccountNumber = (headNumber, siblingNumbers, used) => {
  const numbers = [headNumber, ...siblingNumbers];
  if (numbers.every((n) => /^\d+$/.test(n))) {
    let next = Math.max(...numbers.map(Number)) + 1;
    while (used.has(String(next).padStart(headNumber.length, '0'))) next += 1;
    return String(next).padStart(headNumber.length, '0');
  }
  let index = 1;
  while (used.has(`${headNumber}-${String(index).padStart(2, '0')}`)) index += 1;
  return `${headNumber}-${String(index).padStart(2, '0')}`;
};

module.exports = {
  NORMAL_BALANCE,
  MAX_ACCOUNT_DEPTH,
  HEAD_PLACEMENT_ERROR,
  buildHeadOf,
  getAncestorIds,
  getSubtreeHeight,
  checkHeadPlacement,
  nextSubAccountNumber,
  idOf,
  isPostableEnforced,
  isHeadAccount,
  getNormalBalance,
  computeBalance,
  accountFlags,
  assertPostableAccounts,
  buildAccountTree,
  getDescendantIds,
  rollUpBalances,
};
