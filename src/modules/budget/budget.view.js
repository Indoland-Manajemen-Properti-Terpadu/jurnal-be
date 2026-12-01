const { fromUnits, toUnits } = require('./budget.calc');

/** Older budgets stored one account with twelve monthly amounts rather than one row per month. */
const normalizeBudget = (doc) => {
  const source = typeof doc.toObject === 'function' ? doc.toObject({ depopulate: true }) : doc;
  return {
    ...source,
    revision: source.revision || 1,
    history: source.history || [],
    lines: source.lines.flatMap((line) => {
      if (!Array.isArray(line.amounts)) return [line];
      if (line.amounts.length !== 12) throw new Error('Legacy budget has an invalid number of months');
      return line.amounts.map((amount, index) => {
        const amountUnits = toUnits(amount, 4);
        if (amountUnits === null) throw new Error('Legacy budget has an invalid amount');
        return { account: line.account, month: index + 1, amountUnits };
      });
    }),
  };
};

const mapLine = (line) => ({
  account: String(line.account),
  month: line.month,
  amount: fromUnits(line.amountUnits),
});

/** Lean queries do not apply Mongoose defaults to documents created before `history` existed. */
const toView = (raw) => {
  const doc = normalizeBudget(raw);
  return {
    id: String(doc._id),
    year: doc.year,
    name: doc.name,
    revision: doc.revision,
    lines: doc.lines.map(mapLine),
    history: (doc.history || []).map((entry) => ({
      revision: entry.revision,
      name: entry.name,
      changedAt: entry.changedAt,
      changedBy: String(entry.changedBy),
      note: entry.note,
      lines: entry.lines.map(mapLine),
    })),
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
};

module.exports = { normalizeBudget, toView };
