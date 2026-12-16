const assert = require('assert');
const Domain = require('./partial-delivery/domain.js');
const Store = require('./partial-delivery/store.js');
const UI = require('./partial-delivery/ui.js');

const TENANT = { companyCode: 'cobedenim', branchId: 'branch-ds-01' };
const ACTOR = { name: 'NV01', userId: 'u1', source: 'manual_input' };

function makeInvoice({ refId, refNo, sku = 'SMTDTS01-TR-XS', name = 'SƠ MI TM DÀI TAY SLIM (TRẮNG/XS)', qty = 2 }) {
  return {
    FooterSAInvoiceDetail: [{ RefID: refId, RefNo: refNo, BranchID: TENANT.branchId, TotalAmount: 1000000 }],
    SAInvoiceDetails: [
      { RefDetailID: `${refId}-l1`, RefID: refId, SKUCode: sku, InventoryItemName: name, Quantity: qty, UnitPrice: 500000, TotalAmount: 1000000 }
    ]
  };
}

function makeShippingCfg(totalCod) {
  return {
    sender: { name: 'CTV A', tel: '0901111111' },
    recipient: null,
    goodsCod: totalCod,
    shippingFee: 0,
    totalCod,
    allowPartialDelivery: true
  };
}

async function runTest(name, fn) {
  try {
    await fn();
    console.log(`✓ ${name}`);
  } catch (err) {
    console.error(`✗ ${name}`);
    console.error(err);
    process.exitCode = 1;
  }
}

async function main() {
  console.log('=== KIỂM THỬ TỔNG ĐƠN GIAO, BỎ NHẬP KHO & TÊN SP TRƯỚC SKU ===\n');

  await runTest('1. Bỏ bước nhập kho: nhận 1/2 giữ Chờ trả; nhận đủ 2/2 -> Hoàn tất ngay (restockedQty=0); đơn cũ tự Hoàn tất; cancelled không vào Hoàn tất', async () => {
    const repo = Store.createRepository(Store.createMemoryStorageEngine());
    const c = await repo.createTracking({
      invoiceData: makeInvoice({ refId: 'r-nr-1', refNo: 'HD-NR-1', qty: 2 }),
      tenant: TENANT,
      actor: ACTOR,
      operationId: 'c1'
    });

    // Report 0 accepted, 2 returnExpected
    const rep = await repo.reportOutcome({
      recordKey: c.record.recordKey,
      expectedRevision: 1,
      updates: [{ lineId: 'r-nr-1-l1', acceptedQty: 0, returnExpectedQty: 2 }],
      actor: ACTOR,
      operationId: 'rep1'
    });
    assert.strictEqual(Domain.matchesFilter(rep.record, Domain.FILTER_KEYS.AWAITING_RETURN), true);
    assert.strictEqual(Domain.matchesFilter(rep.record, Domain.FILTER_KEYS.COMPLETED), false);

    // Receive 1/2 -> still AWAITING_RETURN
    const rcv1 = await repo.receiveReturnBatch({
      items: [{ recordKey: c.record.recordKey, expectedRevision: 2, lineUpdates: [{ lineId: 'r-nr-1-l1', deltaReceivedQty: 1 }] }],
      actor: ACTOR,
      operationId: 'rcv1'
    });
    assert.strictEqual(Domain.matchesFilter(rcv1.results[0].record, Domain.FILTER_KEYS.AWAITING_RETURN), true);
    assert.strictEqual(Domain.matchesFilter(rcv1.results[0].record, Domain.FILTER_KEYS.COMPLETED), false);

    // Receive remaining 1/2 -> COMPLETED immediately with restockedQty=0!
    const rcv2 = await repo.receiveReturnBatch({
      items: [{ recordKey: c.record.recordKey, expectedRevision: rcv1.results[0].record.revision, lineUpdates: [{ lineId: 'r-nr-1-l1', deltaReceivedQty: 1 }] }],
      actor: ACTOR,
      operationId: 'rcv2'
    });
    const doneRec = rcv2.results[0].record;
    assert.strictEqual(doneRec.lines[0].receivedQty, 2);
    assert.strictEqual(doneRec.lines[0].restockedQty, 0);
    assert.strictEqual(Domain.matchesFilter(doneRec, Domain.FILTER_KEYS.COMPLETED), true);

    // Legacy record with received=1, restocked=0 automatically counts as COMPLETED; cancelled stays CANCELLED
    const legacyDone = {
      ...doneRec,
      recordKey: 'cobedenim::branch-ds-01::leg-done',
      refId: 'leg-done',
      refNo: 'HD-LEG-DONE'
    };
    const legacyCancelled = {
      ...legacyDone,
      recordKey: 'cobedenim::branch-ds-01::leg-can',
      refId: 'leg-can',
      refNo: 'HD-LEG-CAN',
      misaStatus: Domain.MISA_STATUS.CANCELLED
    };
    assert.strictEqual(Domain.matchesFilter(legacyDone, Domain.FILTER_KEYS.COMPLETED), true);
    assert.strictEqual(Domain.matchesFilter(legacyCancelled, Domain.FILTER_KEYS.COMPLETED), false);
    assert.strictEqual(Domain.matchesFilter(legacyCancelled, Domain.FILTER_KEYS.CANCELLED), true);
  });

  await runTest('2. computeDeliverySummary: 2 batch cùng ngày, qua nửa đêm +07, hoàn tác/hủy loại trừ, COD 0 hợp lệ, thiếu COD không giả 0, lọc ngày', async () => {
    const repo = Store.createRepository(Store.createMemoryStorageEngine());
    const r1 = await repo.createTracking({ invoiceData: makeInvoice({ refId: 'ds-1', refNo: 'HD-1' }), tenant: TENANT, actor: ACTOR, operationId: 'ds1', shippingConfig: makeShippingCfg(500000) });
    const r2 = await repo.createTracking({ invoiceData: makeInvoice({ refId: 'ds-2', refNo: 'HD-2' }), tenant: TENANT, actor: ACTOR, operationId: 'ds2', shippingConfig: makeShippingCfg(0) }); // COD 0 valid!
    const r3 = await repo.createTracking({ invoiceData: makeInvoice({ refId: 'ds-3', refNo: 'HD-3' }), tenant: TENANT, actor: ACTOR, operationId: 'ds3', shippingConfig: null }); // Missing COD!
    const r4 = await repo.createTracking({ invoiceData: makeInvoice({ refId: 'ds-4', refNo: 'HD-4' }), tenant: TENANT, actor: ACTOR, operationId: 'ds4', shippingConfig: makeShippingCfg(700000) });
    const r5 = await repo.createTracking({ invoiceData: makeInvoice({ refId: 'ds-5', refNo: 'HD-5' }), tenant: TENANT, actor: ACTOR, operationId: 'ds5', shippingConfig: makeShippingCfg(900000) });
    const rWait = await repo.createTracking({ invoiceData: makeInvoice({ refId: 'ds-w', refNo: 'HD-W' }), tenant: TENANT, actor: ACTOR, operationId: 'dsw', shippingConfig: makeShippingCfg(300000) });

    // Batch 1 & Batch 2 on same VN day 2026-12-15 (10:00+07 and 16:00+07)
    // Close each shift after reporting outcomes before handing over the next shift
    const b1 = await repo.handoverBatch({ items: [{ recordKey: r1.record.recordKey, expectedRevision: 1 }], handedOverAt: '2026-12-15T03:00:00.000Z', actor: ACTOR, operationId: 'ho1', tenant: TENANT });
    // Return outcome on r1 -> must NOT change handed-over COD 500000!
    await repo.reportOutcome({ recordKey: r1.record.recordKey, expectedRevision: 2, updates: [{ lineId: 'ds-1-l1', acceptedQty: 1, returnExpectedQty: 1 }], actor: ACTOR, operationId: 'rep1' });
    await repo.closeDeliveryShift({ batchId: b1.batch.batchId, actor: ACTOR, operationId: 'close-ho1', tenant: TENANT });

    const b2 = await repo.handoverBatch({ items: [{ recordKey: r2.record.recordKey, expectedRevision: 1 }, { recordKey: r3.record.recordKey, expectedRevision: 1 }], handedOverAt: '2026-12-15T09:00:00.000Z', actor: ACTOR, operationId: 'ho2', tenant: TENANT });
    await repo.markAllAccepted({ recordKey: r2.record.recordKey, expectedRevision: 2, actor: ACTOR, operationId: 'acc2' });
    await repo.markAllAccepted({ recordKey: r3.record.recordKey, expectedRevision: 2, actor: ACTOR, operationId: 'acc3' });
    await repo.closeDeliveryShift({ batchId: b2.batch.batchId, actor: ACTOR, operationId: 'close-ho2', tenant: TENANT });

    // Batch 3: 2026-12-15T17:30:00Z = 2026-12-16 00:30:00+07 (next VN day!)
    await repo.handoverBatch({ items: [{ recordKey: r4.record.recordKey, expectedRevision: 1 }, { recordKey: r5.record.recordKey, expectedRevision: 1 }], handedOverAt: '2026-12-15T17:30:00.000Z', actor: ACTOR, operationId: 'ho3', tenant: TENANT });

    // Undo handover on r4 -> must NOT be counted!
    await repo.undoHandover({ recordKey: r4.record.recordKey, expectedRevision: 2, reason: 'Nhầm', actor: ACTOR, operationId: 'undo4' });
    // Cancel r5 after handover -> must NOT be counted!
    await repo.confirmCancel({ recordKey: r5.record.recordKey, expectedRevision: 2, source: 'misa_auto_response', reason: '.', actor: ACTOR, operationId: 'can5' });

    const all = await repo.listRecords(TENANT);
    const batches = await repo.listHandoverBatches(TENANT);
    const sum = Domain.computeDeliverySummary({ records: all, batches });

    // Only 2026-12-15 remains (r1, r2, r3), rWait excluded, r4 undone excluded, r5 cancelled excluded!
    assert.strictEqual(sum.rows.length, 1);
    assert.strictEqual(sum.rows[0].dateKey, '2026-12-15');
    assert.strictEqual(sum.rows[0].dateLabel, '15/12/2026');
    assert.strictEqual(sum.rows[0].orderCount, 3);
    assert.strictEqual(sum.rows[0].knownCodSum, 500000);
    assert.strictEqual(sum.rows[0].missingCodCount, 1);
    assert.strictEqual(sum.totalOrders, 3);
    assert.strictEqual(sum.totalKnownCod, 500000);
    assert.strictEqual(sum.totalMissingCod, 1);

    // Date filter outside range -> 0 rows
    const sumFiltered = Domain.computeDeliverySummary({ records: all, batches, dateFrom: '2026-12-16', dateTo: '2026-12-16' });
    assert.strictEqual(sumFiltered.rows.length, 0);
    assert.strictEqual(sumFiltered.totalOrders, 0);
  });

  await runTest('3. UI tab Tổng đơn giao (3 cột, ẩn CTA bàn giao), bỏ Chờ nhập kho, và Tên SP đậm trên / SKU phụ dưới', async () => {
    const repo = Store.createRepository(Store.createMemoryStorageEngine());
    const c = await repo.createTracking({
      invoiceData: makeInvoice({ refId: 'ui-1', refNo: 'HD-UI-1', sku: 'SMTDTS01-TR-XS', name: 'SƠ MI TM DÀI TAY SLIM (TRẮNG/XS)' }),
      tenant: TENANT,
      actor: ACTOR,
      operationId: 'ui1',
      shippingConfig: makeShippingCfg(600000)
    });
    await repo.handoverBatch({ items: [{ recordKey: c.record.recordKey, expectedRevision: 1 }], handedOverAt: '2026-12-15T04:00:00.000Z', actor: ACTOR, operationId: 'houi1', tenant: TENANT });

    const modalStub = {
      id: 'pd-modal-root',
      className: '',
      innerHTML: '',
      addEventListener() {},
      querySelector() { return null; },
      querySelectorAll() { return []; }
    };
    const prevDoc = global.document;
    global.document = { body: { appendChild() {} }, createElement() { return modalStub; } };
    try {
      const ui = UI.createController({
        api: repo,
        getActor: () => ACTOR,
        getTenant: () => TENANT,
        autoCaptureVerified: true
      });
      ui.openModal('list', Domain.FILTER_KEYS.DELIVERY_SUMMARY);
      await new Promise((r) => setTimeout(r, 20));

      assert.strictEqual(modalStub.innerHTML.includes('Chờ nhập kho'), false);
      assert.ok(modalStub.innerHTML.includes('Tổng đơn giao'));
      assert.ok(modalStub.innerHTML.includes('<th>Ngày giao</th>'));
      assert.ok(modalStub.innerHTML.includes('Tổng số đơn'));
      assert.ok(modalStub.innerHTML.includes('Tổng tiền (COD)'));
      assert.ok(modalStub.innerHTML.includes('15/12/2026'));
      assert.ok(modalStub.innerHTML.includes('600.000 đ'));
      assert.strictEqual(modalStub.innerHTML.includes('Bàn giao shipper'), false);

      // Check detail view product name bold above / full SKU below & no restock columns
      ui.openModal('list', Domain.FILTER_KEYS.IN_DELIVERY);
      await new Promise((r) => setTimeout(r, 20));
      // Switch via batch_receive view to verify product title rendering too
      await repo.reportOutcome({ recordKey: c.record.recordKey, expectedRevision: 2, updates: [{ lineId: 'ui-1-l1', acceptedQty: 1, returnExpectedQty: 1 }], actor: ACTOR, operationId: 'rep-ui' });
      ui.openModal('batch_receive');
      await new Promise((r) => setTimeout(r, 20));
      assert.ok(modalStub.innerHTML.includes('<b>SƠ MI TM DÀI TAY SLIM (TRẮNG/XS)</b>'));
      assert.ok(modalStub.innerHTML.includes('SMTDTS01-TR-XS'));
    } finally {
      global.document = prevDoc;
    }
  });
}

main();
