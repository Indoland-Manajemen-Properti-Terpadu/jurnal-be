/* eslint-disable no-await-in-loop, no-restricted-syntax, no-param-reassign, no-nested-ternary */
/** Extra Product #10566 regressions; called only by the disposable replica-set HTTP runner. */
const assert = require('assert/strict');
const crypto = require('crypto');

module.exports = async ({
  http,
  fixture,
  orderOf,
  verify,
  model,
  journalNet,
  accounts,
  goods,
  site,
  actor,
  tokenOf,
  reports,
  date,
}) => {
  const receive = async (order, quantities) => {
    const made = await http(
      'post',
      '/v1/goods-receipts',
      {
        purchaseOrder: String(order._id),
        transactionDate: date,
        deliveryNote: 'DISPOSABLE-10566',
        items: quantities.map((quantity, index) => ({
          purchaseOrderItem: String(order.items[index]._id),
          receivedQty: quantity,
        })),
      },
      201
    );
    return model('GoodsReceipt').findById(made.id).setOptions({ autopopulate: false });
  };
  const payload = (receipt, index = 0, quantity = 1) => ({
    source: 'RECEIPT',
    transactionDate: date,
    items: [{ goodsReceipt: String(receipt._id), goodsReceiptItem: String(receipt.items[index]._id), quantity }],
  });
  const bill = async (body) => verify((await http('post', '/v1/purchase-bills', body, 201)).id);
  for (const mode of ['split', 'perTerm', 'once']) {
    const order = await orderOf(
      await fixture({ term: 'staged', quantity: 5, price: 650000, shipping: 320000, mode, taxes: [] })
    );
    const first = await receive(order, [2]);
    const one = await bill(payload(first));
    const two = await bill(payload(first));
    const expected = mode === 'split' ? [53333.34, 53333.33] : mode === 'perTerm' ? [160000, 160000] : [320000, 0];
    assert.deepEqual([one.freightAmount, two.freightAmount], expected);
    const twoJournal = JSON.stringify(
      (await model('JournalTransaction').findById(two.journalTransaction).lean()).transactionDetail
    );
    await http('post', `/v1/purchase-bills/${one._id}/void`, { reason: 'Partial void after second active' });
    const reissue = await bill(payload(first));
    assert.equal(reissue.freightAmount, expected[0]);
    assert.equal(
      JSON.stringify((await model('JournalTransaction').findById(two.journalTransaction).lean()).transactionDetail),
      twoJournal
    );
    const rest = [];
    for (const quantity of [2, 1]) {
      const receipt = await receive(order, [quantity]);
      rest.push(await bill({ source: 'RECEIPT', transactionDate: date, goodsReceipts: [String(receipt._id)] }));
    }
    const total = mode === 'perTerm' ? 960000 : 320000;
    assert.equal(
      Math.round((reissue.freightAmount + two.freightAmount + rest.reduce((sum, row) => sum + row.freightAmount, 0)) * 100) /
        100,
      total
    );
    const current = await model('PurchaseOrder').findById(order._id).setOptions({ autopopulate: false });
    assert.equal(Math.round((current.items[0].accruedAmount - current.items[0].accrualClearedAmount) * 100), 0);
    assert.equal(await model('GoodsReceipt').countDocuments({ purchaseOrder: order._id }), 3);
    reports.push({
      test: `10566 partial FPB 1+1/2/1 ${mode} and void/reissue`,
      order: String(order._id),
      firstShipping: expected,
      total,
    });
  }
  const unequal = await orderOf(
    await fixture({
      term: 'staged',
      quantity: 3,
      price: 400000,
      shipping: 320000,
      mode: 'split',
      taxes: [],
      extra: [{ product: goods._id, kind: 'GOODS', quantity: 2 }],
      extraPrices: [600000],
    })
  );
  const unequalReceipt = await receive(unequal, [1, 1]);
  const low = await bill(payload(unequalReceipt, 0));
  const high = await bill(payload(unequalReceipt, 1));
  assert.deepEqual([low.subtotal, high.subtotal, low.freightAmount, high.freightAmount], [400000, 600000, 42666.67, 64000]);
  assert.equal(await journalNet(low.journalTransaction, accounts.purchase_unbilled_payable), 442666.67);
  assert.equal(await journalNet(high.journalTransaction, accounts.purchase_unbilled_payable), 664000);
  await http('post', `/v1/purchase-bills/${low._id}/void`, { reason: 'Unequal partial first invoice void' });
  const replacement = await bill(payload(unequalReceipt, 0));
  assert.equal(replacement.freightAmount, 42666.67);
  assert.equal(await journalNet(high.journalTransaction, accounts.purchase_unbilled_payable), 664000);
  assert.equal(await model('GoodsReceipt').countDocuments({ purchaseOrder: unequal._id }), 1);
  const movement = await model('StockMovement').find({ sourceId: unequalReceipt._id }).lean();
  assert.deepEqual(
    movement.map((row) => String(row.sourceItemId)).sort(),
    unequalReceipt.items.map((row) => String(row._id)).sort()
  );
  reports.push({
    test: '10566 equal quantity DPP400k/600k -> freight42666.67/64000; void first/reissue preserves second',
    order: String(unequal._id),
    bills: [String(replacement._id), String(high._id)],
    shipping: [replacement.freightAmount, high.freightAmount],
  });
  for (const quantities of [
    [2, 3],
    [1, 1, 1, 1, 1],
  ]) {
    const order = await orderOf(await fixture({ term: 'staged', quantity: 5, shipping: 320000, mode: 'split', taxes: [] }));
    const shipping = [];
    for (const quantity of quantities) {
      const receipt = await receive(order, [quantity]);
      const posted = await bill({ source: 'RECEIPT', transactionDate: date, goodsReceipts: [String(receipt._id)] });
      shipping.push(posted.freightAmount);
    }
    assert.deepEqual(shipping, quantities.length === 2 ? [106666.67, 213333.33] : [106666.67, 106666.67, 106666.66, 0, 0]);
    reports.push({ test: `10566 ${quantities.length} physical FPBs against 3 planned`, shipping });
  }
  // Real approval engine, independent approver, immutable rule snapshot.
  const approvalRole = await model('AccessRole').create({ site: site._id, name: 'PRO159 approver' });
  await model('ApprovalRule').updateOne(
    { site: site._id, key: 'PURCHASE_PRICE_CHANGE' },
    {
      $set: {
        enabled: true,
        levels: [{ name: 'Product-approved PO change', mode: 'ANY', roles: [approvalRole._id], minAmount: 0 }],
      },
    },
    { upsert: true }
  );
  const approver = await model('User').create({
    site: site._id,
    name: 'Independent approver',
    email: 'pro159-approver@example.invalid',
    password: 'localtest123',
    role: 'superadmin',
    isEmailVerified: true,
  });
  const approveToken = tokenOf(approver);
  const change = async (order, fields, expected = 200) => {
    const made = await http(
      'post',
      `/v1/purchase-orders/${order._id}/price-changes`,
      { ...fields, reason: 'Disposable approved PO change' },
      201
    );
    const approved = await http(
      'post',
      `/v1/purchase-orders/price-changes/${made.id}/approve`,
      { approvalStage: 0, note: 'Approved local regression' },
      expected,
      approveToken
    );
    return { made, approved };
  };
  for (const freightChange of [false, true]) {
    const order = await orderOf(
      await fixture({ term: 'staged', quantity: 5, price: 400000, shipping: 320000, mode: 'split', taxes: [] })
    );
    const first = await receive(order, [2]);
    const firstBill = await bill(payload(first, 0, freightChange ? 2 : 1));
    const firstMovement = JSON.stringify(await model('StockMovement').find({ sourceId: first._id }).lean());
    if (freightChange) {
      await model('GoodsReceipt').collection.updateOne(
        { _id: first._id },
        { $unset: { freightOrdinal: 1, freightAllowance: 1 } }
      );
      await model('PurchaseBill').collection.updateOne({ _id: firstBill._id }, { $unset: { shippingAllocations: 1 } });
    }
    const result = await change(
      order,
      freightChange
        ? { freightAmount: 400000 }
        : { items: [{ purchaseOrderItem: String(order.items[0]._id), newUnitPrice: 500000 }] }
    );
    const stored = await model('PurchaseOrderPriceChange').findById(result.made.id).lean();
    assert.equal(stored.status, 'APPROVED');
    assert.equal(String(stored.approvals[0].by), String(approver._id));
    assert.equal(String(stored.createdBy), String(actor._id));
    if (freightChange) {
      assert.equal(stored.previousFreightAmount, 320000);
      assert.equal(stored.newFreightAmount, 400000);
      assert.equal(stored.journalTransaction, null);
    } else {
      assert.equal(await journalNet(stored.journalTransaction, accounts.purchase_unbilled_payable), -100000);
      assert.equal(await journalNet(stored.journalTransaction, accounts.purchase_inventory_adjustment), 100000);
    }
    assert.equal(JSON.stringify(await model('StockMovement').find({ sourceId: first._id }).lean()), firstMovement);
    const allBills = [firstBill];
    if (!freightChange) allBills.push(await bill(payload(first)));
    for (const quantity of [2, 1]) {
      const receipt = await receive(order, [quantity]);
      allBills.push(await bill({ source: 'RECEIPT', transactionDate: date, goodsReceipts: [String(receipt._id)] }));
    }
    const current = await model('PurchaseOrder').findById(order._id).setOptions({ autopopulate: false });
    assert.equal(Math.round((current.items[0].accruedAmount - current.items[0].accrualClearedAmount) * 100), 0);
    assert.equal(
      Math.round(allBills.reduce((sum, row) => sum + row.freightAmount, 0) * 100),
      freightChange ? 40000000 : 32000000
    );
    assert.equal(
      allBills.reduce((sum, row) => sum + row.subtotal, 0),
      freightChange ? 2000000 : 2400000
    );
    if (freightChange) {
      const oldReceipt = await model('GoodsReceipt').findById(first._id).lean();
      assert.equal(oldReceipt.freightAllowance, 106666.67);
      assert.equal((await model('PurchaseBill').findById(firstBill._id).lean()).shippingAllocations.length, 1);
      await http('post', `/v1/purchase-bills/${firstBill._id}/void`, { reason: 'Pre-ledger allocation exact restore' });
      const restored = await bill(payload(first, 0, 2));
      assert.equal(restored.freightAmount, firstBill.freightAmount);
      const restoredOrder = await model('PurchaseOrder').findById(order._id).setOptions({ autopopulate: false });
      assert.equal(restoredOrder.items[0].freightBilledAmount, 400000);
      assert.equal(
        Math.round((restoredOrder.items[0].accruedAmount - restoredOrder.items[0].accrualClearedAmount) * 100),
        0
      );
    }
    reports.push({
      test: freightChange
        ? '10566 approved freight total change allocated only to future receipts'
        : '10566 same freight repricing locks history; item adjustment100k, freight adjustment0',
      order: String(order._id),
      change: String(stored._id),
      freight: current.freightAmount,
      finalUnbilled: 0,
    });
  }
  const extraTerm = await orderOf(
    await fixture({ term: 'staged', quantity: 5, price: 320000, shipping: 320000, mode: 'perTerm', taxes: [] })
  );
  const extraShips = [];
  for (let index = 0; index < 3; index += 1) {
    const receipt = await receive(extraTerm, [1]);
    extraShips.push((await bill(payload(receipt))).freightAmount);
  }
  const extraApproval = await change(extraTerm, { items: [], freightAmount: 1280000, shippingStops: 4 });
  for (let index = 0; index < 2; index += 1) {
    const receipt = await receive(extraTerm, [1]);
    extraShips.push((await bill(payload(receipt))).freightAmount);
  }
  assert.deepEqual(extraShips, [320000, 320000, 320000, 320000, 0]);
  const extraTrail = await model('PurchaseOrderPriceChange').findById(extraApproval.made.id).lean();
  assert.equal(extraTrail.previousShippingStops, 3);
  assert.equal(extraTrail.newShippingStops, 4);
  assert.equal(extraTrail.newFreightAmount, 1280000);
  reports.push({
    test: '10566 perTerm extra stop requires approved PO total and stop amendment; fifth receipt no new allowance',
    change: extraApproval.made.id,
    shipping: extraShips,
  });
  // Two item costs change the remaining freight weights, never historical receipt costs.
  const weighted = await orderOf(
    await fixture({
      term: 'staged',
      quantity: 3,
      price: 400000,
      shipping: 320000,
      mode: 'split',
      taxes: [],
      extra: [{ product: goods._id, kind: 'GOODS', quantity: 2 }],
      extraPrices: [600000],
    })
  );
  const weightedFirst = await receive(weighted, [1, 1]);
  const oldCosts = weightedFirst.items.map((item) => item.freightAmount);
  await bill(payload(weightedFirst, 0));
  await change(weighted, { items: [{ purchaseOrderItem: String(weighted.items[0]._id), newUnitPrice: 800000 }] });
  const weightedPlan = await model('PurchaseOrder').findById(weighted._id).setOptions({ autopopulate: false });
  assert.deepEqual(
    weightedPlan.items.map((item) => item.freightAmount),
    [189090.91, 130909.09]
  );
  await bill(payload(weightedFirst, 1));
  const weightedFinal = await receive(weightedPlan, [2, 1]);
  assert.deepEqual(
    weightedFinal.items.map((item) => item.freightAmount),
    [135757.58, 50909.09]
  );
  assert.deepEqual(
    (await model('GoodsReceipt').findById(weightedFirst._id).lean()).items.map((item) => item.freightAmount),
    oldCosts
  );
  await bill({ source: 'RECEIPT', transactionDate: date, goodsReceipts: [String(weightedFinal._id)] });
  const weightedDone = await model('PurchaseOrder').findById(weighted._id).setOptions({ autopopulate: false });
  assert.deepEqual(
    weightedDone.items.map((item) => Math.round((item.accruedAmount - item.accrualClearedAmount) * 100)),
    [0, 0]
  );
  reports.push({
    test: '10566 two-item repricing reallocates only future freight; original costs locked',
    original: oldCosts,
    future: weightedFinal.items.map((item) => item.freightAmount),
  });
  const revisionPartial = await orderOf(
    await fixture({ term: 'staged', quantity: 5, price: 400000, shipping: 320000, mode: 'split', taxes: [] })
  );
  const revisionReceipt = await receive(revisionPartial, [3]);
  const revisionOne = await bill(payload(revisionReceipt));
  await change(revisionPartial, {
    items: [{ purchaseOrderItem: String(revisionPartial.items[0]._id), newUnitPrice: 500000 }],
  });
  const revisionTwo = await bill(payload(revisionReceipt));
  const revisionThree = await bill(payload(revisionReceipt));
  assert.deepEqual(
    [revisionOne.freightAmount, revisionTwo.freightAmount, revisionThree.freightAmount],
    [35555.56, 35555.56, 35555.55]
  );
  const revisionLast = await receive(revisionPartial, [2]);
  await bill({ source: 'RECEIPT', transactionDate: date, goodsReceipts: [String(revisionLast._id)] });
  reports.push({
    test: '10566 partial repriced FPB uses current remaining DPP, not historical blended price',
    shipping: [revisionOne.freightAmount, revisionTwo.freightAmount, revisionThree.freightAmount],
  });
  const fixedDiscount = await orderOf(
    await fixture({
      term: 'staged',
      quantity: 3,
      price: 400000,
      shipping: 320000,
      mode: 'split',
      taxes: [],
      extra: [{ product: goods._id, kind: 'GOODS', quantity: 2 }],
      extraPrices: [600000],
      discountType: 'nominal',
      discountValue: 100000,
    })
  );
  const discountedReceipt = await receive(fixedDiscount, [1, 1]);
  const discountedOld = await bill(payload(discountedReceipt, 0));
  await change(fixedDiscount, { items: [{ purchaseOrderItem: String(fixedDiscount.items[0]._id), newUnitPrice: 800000 }] });
  const discountedSecond = await bill(payload(discountedReceipt, 1));
  const discountedFinalReceipt = await receive(fixedDiscount, [2, 1]);
  const discountedFinal = await bill({
    source: 'RECEIPT',
    transactionDate: date,
    goodsReceipts: [String(discountedFinalReceipt._id)],
  });
  assert.equal(
    Math.round((discountedOld.discountAmount + discountedSecond.discountAmount + discountedFinal.discountAmount) * 100),
    10000000
  );
  const discountedOrder = await model('PurchaseOrder').findById(fixedDiscount._id).setOptions({ autopopulate: false });
  assert.equal(discountedOrder.subtotal, 3200000);
  assert.equal(discountedOrder.discountAmount, 100000);
  assert.equal(discountedSecond.discountAmount, 17857.14);
  assert.equal(discountedSecond.discountValue, discountedSecond.discountAmount);
  assert.deepEqual(
    discountedOrder.items.map((item) => Math.round((item.accruedAmount - item.accrualClearedAmount) * 100)),
    [0, 0]
  );
  reports.push({
    test: '10566 nominal discount budget preserved across price revision and two items; historic invoice immutable',
    order: String(fixedDiscount._id),
    discount: discountedOrder.discountAmount,
    subtotal: discountedOrder.subtotal,
  });
  // Different tax snapshots survive a price revision; remaining tax is calculated from remaining DPP.
  const taxedOrder = await orderOf(
    await fixture({ term: 'staged', quantity: 5, price: 320000, shipping: 320000, mode: 'split' })
  );
  const taxedFirst = await receive(taxedOrder, [2]);
  const taxedOldBill = await bill(payload(taxedFirst));
  const taxedChange = await change(taxedOrder, {
    items: [{ purchaseOrderItem: String(taxedOrder.items[0]._id), newUnitPrice: 400000 }],
  });
  const taxedBills = [taxedOldBill, await bill(payload(taxedFirst))];
  for (const quantity of [2, 1]) {
    const receipt = await receive(taxedOrder, [quantity]);
    taxedBills.push(await bill({ source: 'RECEIPT', transactionDate: date, goodsReceipts: [String(receipt._id)] }));
  }
  const taxNet = async (account) => {
    let total = 0;
    for (const row of taxedBills) total += await journalNet(row.journalTransaction, account);
    return Math.round(total * 100) / 100;
  };
  assert.equal(
    taxedBills.reduce((sum, row) => sum + row.subtotal, 0),
    1920000
  );
  assert.equal(await taxNet(accounts.purchase_tax), 193600);
  assert.equal(await taxNet(accounts.purchase_withholding_payable), -38400);
  await http('post', `/v1/purchase-bills/${taxedOldBill._id}/void`, { reason: 'Cross revision guard' }, 409);
  const lastTaxed = taxedBills[taxedBills.length - 1];
  await http('post', `/v1/purchase-bills/${lastTaxed._id}/void`, { reason: 'Same revision exact void' });
  const reissuedTaxed = await bill({
    source: 'RECEIPT',
    transactionDate: date,
    goodsReceipts: lastTaxed.goodsReceipts.map(String),
  });
  assert.equal(reissuedTaxed.finalAmount, lastTaxed.finalAmount);
  const taxedAfter = await model('PurchaseOrder').findById(taxedOrder._id).setOptions({ autopopulate: false });
  assert.equal(Math.round((taxedAfter.items[0].accruedAmount - taxedAfter.items[0].accrualClearedAmount) * 100), 0);
  reports.push({
    test: '10566 taxed repricing: historic320k + remaining1.6m, VAT193600/PPh38400; same revision void; old revision409',
    change: taxedChange.made.id,
  });
  // A total below booked freight and changes requiring retroactive stock/accrual correction remain explicit guards.
  const guardOrder = await orderOf(
    await fixture({ term: 'staged', quantity: 5, price: 400000, shipping: 320000, mode: 'split', taxes: [] })
  );
  const guardFirst = await receive(guardOrder, [2]);
  await bill(payload(guardFirst, 0, 2));
  const denied = await change(guardOrder, { freightAmount: 80000 }, 409);
  await http(
    'post',
    `/v1/purchase-orders/price-changes/${denied.made.id}/reject`,
    { approvalStage: 0, reason: 'Unsafe retroactive correction not approved' },
    200,
    approveToken
  );
  const guardRemaining = await receive(guardOrder, [3]);
  await bill({ source: 'RECEIPT', transactionDate: date, goodsReceipts: [String(guardRemaining._id)] });
  const allReceived = await change(guardOrder, { freightAmount: 400000 }, 409);
  await http(
    'post',
    `/v1/purchase-orders/price-changes/${allReceived.made.id}/reject`,
    { approvalStage: 0, reason: 'Need posted acquisition correction policy' },
    200,
    approveToken
  );
  const unchangedGuard = await model('PurchaseOrder').findById(guardOrder._id).setOptions({ autopopulate: false });
  assert.equal(unchangedGuard.freightAmount, 320000);
  reports.push({
    test: '10566 narrow accounting guards: total below active allocation and increase after all goods received, approval rolls back',
    order: String(guardOrder._id),
  });
  // Retries and concurrent requests must reserve once in the same transaction as quantities.
  const retryOrder = await orderOf(
    await fixture({ term: 'staged', quantity: 5, shipping: 320000, mode: 'split', taxes: [] })
  );
  const retryReceipt = await receive(retryOrder, [2]);
  const retryPayload = { ...payload(retryReceipt), idempotencyKey: crypto.randomUUID() };
  const created = await Promise.all([
    http('post', '/v1/purchase-bills', retryPayload, 201),
    http('post', '/v1/purchase-bills', retryPayload, 201),
  ]);
  assert.equal(created[0].id, created[1].id);
  const replayed = await http('post', '/v1/purchase-bills', retryPayload, 201);
  assert.equal(replayed.id, created[0].id);
  await http('post', '/v1/purchase-bills', { ...retryPayload, memo: 'different payload' }, 409);
  assert.equal(await model('PurchaseBill').countDocuments({ purchaseOrders: retryOrder._id }), 1);
  await verify(created[0].id);
  const remaining = await bill(payload(retryReceipt));
  assert.equal(remaining.freightAmount, 53333.33);
  reports.push({
    test: '10566 concurrent idempotent create, replay, mismatched retry409',
    bill: created[0].id,
    activeInvoices: 2,
  });
  const concurrentOrder = await orderOf(
    await fixture({ term: 'staged', quantity: 5, shipping: 320000, mode: 'split', taxes: [] })
  );
  const concurrentReceipt = await receive(concurrentOrder, [2]);
  const competing = await Promise.all([
    http('post', '/v1/purchase-bills', { ...payload(concurrentReceipt), idempotencyKey: crypto.randomUUID() }, 201),
    http('post', '/v1/purchase-bills', { ...payload(concurrentReceipt), idempotencyKey: crypto.randomUUID() }, 201),
  ]);
  const postedConcurrent = [];
  for (const row of competing) postedConcurrent.push(await verify(row.id));
  assert.deepEqual(
    postedConcurrent.map((row) => row.freightAmount).sort((a, b) => a - b),
    [53333.33, 53333.34]
  );
  await http('post', '/v1/purchase-bills', payload(concurrentReceipt), 400);
  const concurrentGr = await model('GoodsReceipt').findById(concurrentReceipt._id).setOptions({ autopopulate: false });
  assert.equal(concurrentGr.items[0].billedQty, 2);
  reports.push({
    test: '10566 concurrent distinct partial invoices reserve one FPB allowance and reject excess quantity',
    invoices: competing.map((row) => row.id),
  });
};
