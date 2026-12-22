/** Read-only query-plan diagnostics. Emits counts, timings and index names only. */
const mongoose = require('mongoose');

const config = require(`${process.cwd()}/src/config/config`);

const main = async () => {
  await mongoose.connect(config.mongoose.url, { ...config.mongoose.options, autoIndex: false });
  try {
    const { db } = mongoose.connection;
    const sales = db.collection('sales');
    const [largest] = await sales
      .aggregate([{ $group: { _id: '$site', count: { $sum: 1 } } }, { $sort: { count: -1 } }, { $limit: 1 }], {
        maxTimeMS: 30000,
      })
      .toArray();
    if (!largest?._id) return;
    const site = largest._id;
    const docs = await sales
      .find(
        { site, status: { $ne: 'DRAFT' } },
        {
          projection: { journalTransaction: 1, 'items.journalTransaction': 1 },
        }
      )
      .toArray();
    const refs = [
      ...new Map(
        docs
          .flatMap((doc) => [doc.journalTransaction, ...(doc.items || []).map((item) => item.journalTransaction)])
          .filter(Boolean)
          .map((id) => [String(id), id])
      ).values(),
    ];
    const query = {
      site,
      $or: [
        { _id: { $in: refs } },
        { sourceType: { $in: ['SALE', 'SALE_ADJUSTMENT'] }, sourceId: { $in: docs.map((doc) => doc._id) } },
      ],
    };
    const journals = db.collection('journaltransactions');
    const explain = await journals.find(query, { projection: { transactionDetail: 1 } }).explain('executionStats');
    const stats = explain.executionStats;
    const indexes = new Set();
    const walk = (node) => {
      if (!node || typeof node !== 'object') return;
      if (node.indexName) indexes.add(node.indexName);
      Object.values(node).forEach((value) => {
        if (Array.isArray(value)) value.forEach(walk);
        else if (value && typeof value === 'object') walk(value);
      });
    };
    walk(explain.queryPlanner?.winningPlan);
    process.stdout.write(
      `[sales-query-plan] ${JSON.stringify({
        documents: docs.length,
        refs: refs.length,
        returned: stats?.nReturned,
        executionMs: stats?.executionTimeMillis,
        docsExamined: stats?.totalDocsExamined,
        keysExamined: stats?.totalKeysExamined,
        indexes: [...indexes],
      })}\n`
    );
  } finally {
    await mongoose.disconnect();
  }
};
main().catch(() => {
  process.stderr.write('Sales query profiling failed; check server connectivity.\n');
  process.exitCode = 1;
});
