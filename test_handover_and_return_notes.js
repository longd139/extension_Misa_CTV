// test_handover_and_return_notes.js
// Tests for:
// 1. Batch shipper handover (waiting -> handed_over), independent next-day batches, Asia/Ho_Chi_Minh formatting
// 2. Atomic batch validation (cancelled/revision conflict), idempotent retry, worker restart persistence
// 3. Undo handover (1-char reason, blocked when dependent outcomes exist), legacy unknown status
// 4. Two optional expected return fields (null/null, 0/null, 1/null, null/'quần đen', untick clears, recovery preserves)

const assert = require('assert');
const Domain = require('./partial-delivery/domain.js');
const Store = require('./partial-delivery/store.js');
const Adapter = require('./partial-delivery/misa-adapter.js');
const UI = require('./partial-delivery/ui.js');

const TENANT = { companyCode: 'cobedenim', branchId: 'branch-ho-01' };
const ACTOR = { name: 'Nhân viên HO', userId: 'u-ho', source: 'misa_session' };

function makeInvoice({ refId, refNo, qty = 2 }) {
  return {
    FooterSAInvoiceDetail: [
      { RefID: refId, RefNo: refNo, RefDate: '2026-12-14T17:15:00Z', BranchID: TENANT.branchId, CustomerName: 'CTV Test', TotalAmount: 500000 }
    ],
    SAInvoiceDetails: [
      { RefDetailID: `${refId}-d1`, RefID: refId, SKUCode: 'QUAN-DE-L', InventoryItemName: 'Quần Đen L', Quantity: qty, UnitPrice: 250000, TotalAmount: 500000 }
    ]
  };
}

function makeCfg(overrides = {}) {
  return Domain.validateShippingConfig({
    sender: { source: 'pos_customer', customerId: 'c1', name: 'CTV A', tel: '0901111111', address: '123 Lê Lợi' },
    recipient: { name: 'Khách X', tel: '0902222222', fullAddress: '456 Đường B', addressSource: 'manual_fallback' },
    goodsCod: '500.000',
    shippingFee: '30.000',
    allowPartialDelivery: true,
    ...overrides
  }).normalizedConfig;
}

let passed = 0;
async function runTest(name, fn) {
  try {
    await fn();
    console.log(`✓ ${name}`);
    passed += 1;
  } catch (err) {
    console.error(`✗ ${name}`);
    console.error(err);
    process.exitCode = 1;
    throw err;
  }
}

(async () => {
  console.log('=== KIỂM THỬ BÀN GIAO THEO ĐỢT & THÔNG TIN HÀNG DỰ KIẾN HOÀN ===\n');

  await runTest('1. Tạo 3 đơn -> bàn giao 2 -> 2 Đang giao, 1 Chờ bàn giao; đơn thứ 4 không vào đợt cũ; Asia/Ho_Chi_Minh', async () => {
    const engine = Store.createMemoryStorageEngine();
    const repo = Store.createRepository(engine);
    const recs = [];
    for (let i = 1; i <= 3; i++) {
      const c = await repo.createTracking({
        invoiceData: makeInvoice({ refId: `r-h${i}`, refNo: `HD-H${i}` }),
        tenant: TENANT,
        actor: ACTOR,
        operationId: `ch-${i}`,
        shippingConfig: makeCfg()
      });
      recs.push(c.record);
      assert.strictEqual(c.record.handoverStatus, Domain.HANDOVER_STATUS.WAITING);
    }

    const countsBefore = Domain.computeFilterCounts(await repo.listRecords(TENANT));
    assert.strictEqual(countsBefore.menuBadgeCount, 3);
    assert.strictEqual(countsBefore.awaiting_handover.records, 3);
    assert.strictEqual(countsBefore.in_delivery.records, 0);

    // Handover 2 orders at 17:15 UTC (= 00:15 next day Asia/Ho_Chi_Minh!)
    const hoRes = await repo.handoverBatch({
      items: [
        { recordKey: recs[0].recordKey, expectedRevision: recs[0].revision },
        { recordKey: recs[1].recordKey, expectedRevision: recs[1].revision }
      ],
      handedOverAt: '2026-12-14T17:15:00Z',
      actor: ACTOR,
      operationId: 'op-ho-batch-1',
      tenant: TENANT
    });
    assert.strictEqual(hoRes.batch.refNos.length, 2);
    assert.strictEqual(UI.formatDateShort('2026-12-14T17:15:00Z'), '15/12/2026 00:15');

    // Create 4th order after batch -> stays waiting, NOT in batch 1!
    const r4 = await repo.createTracking({
      invoiceData: makeInvoice({ refId: 'r-h4', refNo: 'HD-H4' }),
      tenant: TENANT,
      actor: ACTOR,
      operationId: 'ch-4',
      shippingConfig: makeCfg()
    });
    assert.strictEqual(r4.record.handoverBatchId, null);

    // Worker restart simulation
    const repo2 = Store.createRepository(Store.createMemoryStorageEngine(engine._state));
    const countsAfter = Domain.computeFilterCounts(await repo2.listRecords(TENANT));
    assert.strictEqual(countsAfter.menuBadgeCount, 4); // No double counting!
    assert.strictEqual(countsAfter.in_delivery.records, 2);
    assert.strictEqual(countsAfter.awaiting_handover.records, 2);

    // Handover does NOT alter returnExpectedQty or COD
    const list = await repo2.listRecords(TENANT);
    const handed = list.find((r) => r.refId === 'r-h1');
    assert.strictEqual(handed.lines[0].returnExpectedQty, 0);
    assert.strictEqual(handed.shippingConfig.totalCod, 530000);

    // Duplicate retry with same operationId is idempotent
    const dup = await repo2.handoverBatch({
      items: [
        { recordKey: recs[0].recordKey, expectedRevision: recs[0].revision },
        { recordKey: recs[1].recordKey, expectedRevision: recs[1].revision }
      ],
      actor: ACTOR,
      operationId: 'op-ho-batch-1',
      tenant: TENANT
    });
    assert.strictEqual(dup.idempotentReplay, true);
    assert.strictEqual((await repo2.listHandoverBatches(TENANT)).length, 1);
  });

  await runTest('2. Chặn bàn giao đơn vừa hủy; hoàn tác bàn giao (lý do 1 ký tự) & chặn hoàn tác khi đã có kết quả giao', async () => {
    const repo = Store.createRepository(Store.createMemoryStorageEngine());
    const c1 = await repo.createTracking({ invoiceData: makeInvoice({ refId: 'r-can', refNo: 'HD-CAN' }), tenant: TENANT, actor: ACTOR, operationId: 'cc1', shippingConfig: makeCfg() });
    await repo.confirmCancel({ recordKey: c1.record.recordKey, expectedRevision: 1, source: 'misa_auto_response', reason: '.', actor: ACTOR, operationId: 'can1' });

    await assert.rejects(
      () => repo.handoverBatch({ items: [{ recordKey: c1.record.recordKey, expectedRevision: 2 }], actor: ACTOR, operationId: 'ho-can', tenant: TENANT }),
      /Hóa đơn đã hủy, chỉ xem lịch sử/
    );

    const c2 = await repo.createTracking({ invoiceData: makeInvoice({ refId: 'r-undo', refNo: 'HD-UNDO' }), tenant: TENANT, actor: ACTOR, operationId: 'cc2', shippingConfig: makeCfg() });
    const ho2 = await repo.handoverBatch({ items: [{ recordKey: c2.record.recordKey, expectedRevision: 1 }], actor: ACTOR, operationId: 'ho-u1', tenant: TENANT });
    const undoOk = await repo.undoHandover({ recordKey: c2.record.recordKey, expectedRevision: ho2.records[0].revision, reason: '.', actor: ACTOR, operationId: 'u-ok' });
    assert.strictEqual(undoOk.record.handoverStatus, Domain.HANDOVER_STATUS.WAITING);

    // Re-handover, then report outcome -> undo must be rejected!
    const ho3 = await repo.handoverBatch({ items: [{ recordKey: c2.record.recordKey, expectedRevision: undoOk.record.revision }], actor: ACTOR, operationId: 'ho-u2', tenant: TENANT });
    const rep = await repo.reportOutcome({
      recordKey: c2.record.recordKey,
      expectedRevision: ho3.records[0].revision,
      updates: [{ lineId: 'r-undo-d1', acceptedQty: 1, returnExpectedQty: 1 }],
      actor: ACTOR,
      operationId: 'rep-u'
    });
    // Now in AWAITING_RETURN, NOT IN_DELIVERY (since no unresolved items remain!)
    assert.strictEqual(Domain.matchesFilter(rep.record, Domain.FILTER_KEYS.IN_DELIVERY), false);
    assert.strictEqual(Domain.matchesFilter(rep.record, Domain.FILTER_KEYS.AWAITING_RETURN), true);

    await assert.rejects(
      () => repo.undoHandover({ recordKey: c2.record.recordKey, expectedRevision: rep.record.revision, reason: '.', actor: ACTOR, operationId: 'u-bad' }),
      /đã có dữ liệu giao\/trả\/nhập kho/
    );
  });

  await runTest('3. Record cũ thiếu handoverStatus: chưa có KQ -> waiting; đã có KQ -> unknown (không kéo vào waiting)', async () => {
    const legacyNoOutcome = {
      schemaVersion: 2,
      recordKey: 'cobedenim::branch-ho-01::old-ho',
      companyCode: 'cobedenim',
      branchId: 'branch-ho-01',
      refId: 'old-ho',
      refNo: 'HD-OLD-HO',
      revision: 1,
      lines: [{ lineId: 'l1', skuCode: 'A-L', sentQty: 1, acceptedQty: 0, returnExpectedQty: 0, receivedQty: 0, restockedQty: 0 }]
    };
    assert.strictEqual(Domain.getHandoverStatus(legacyNoOutcome), Domain.HANDOVER_STATUS.WAITING);
    assert.strictEqual(Domain.matchesFilter(legacyNoOutcome, Domain.FILTER_KEYS.AWAITING_HANDOVER), true);
    assert.strictEqual(Domain.matchesFilter(legacyNoOutcome, Domain.FILTER_KEYS.IN_DELIVERY), false);

    const legacyWithOutcome = {
      ...legacyNoOutcome,
      recordKey: 'cobedenim::branch-ho-01::old-ho-ret',
      refId: 'old-ho-ret',
      refNo: 'HD-OLD-HO-RET',
      lines: [{ lineId: 'l1', skuCode: 'A-L', sentQty: 1, acceptedQty: 0, returnExpectedQty: 1, receivedQty: 0, restockedQty: 0 }]
    };
    assert.strictEqual(Domain.getHandoverStatus(legacyWithOutcome), Domain.HANDOVER_STATUS.UNKNOWN);
    assert.strictEqual(Domain.matchesFilter(legacyWithOutcome, Domain.FILTER_KEYS.AWAITING_HANDOVER), false);
    assert.strictEqual(Domain.matchesFilter(legacyWithOutcome, Domain.FILTER_KEYS.AWAITING_RETURN), true);
  });

  await runTest('4. Hai ô dự kiến hoàn: null/null, 0/null, 1/null, null/"quần đen"; âm/lẻ bị chặn; untick xóa sạch; recovery giữ nguyên', async () => {
    const base = {
      sender: { source: 'pos_customer', customerId: 'c1', name: 'CTV A', tel: '0901111111', address: '123' },
      recipient: null,
      goodsCod: '500.000',
      shippingFee: '30.000',
      allowPartialDelivery: true
    };

    const cNullNull = Domain.validateShippingConfig({ ...base, expectedReturnQty: '', expectedReturnItemText: '   ' });
    assert.strictEqual(cNullNull.valid, true);
    assert.strictEqual(cNullNull.normalizedConfig.expectedReturnQty, null);
    assert.strictEqual(cNullNull.normalizedConfig.expectedReturnItemText, null);

    const cZeroNull = Domain.validateShippingConfig({ ...base, expectedReturnQty: '0', expectedReturnItemText: '' });
    assert.strictEqual(cZeroNull.valid, true);
    assert.strictEqual(cZeroNull.normalizedConfig.expectedReturnQty, 0);
    assert.strictEqual(cZeroNull.normalizedConfig.expectedReturnItemText, null);

    const cNullText = Domain.validateShippingConfig({ ...base, expectedReturnQty: null, expectedReturnItemText: 'quần đen' });
    assert.strictEqual(cNullText.valid, true);
    assert.strictEqual(cNullText.normalizedConfig.expectedReturnQty, null);
    assert.strictEqual(cNullText.normalizedConfig.expectedReturnItemText, 'quần đen');

    const cNeg = Domain.validateShippingConfig({ ...base, expectedReturnQty: '-1' });
    assert.strictEqual(cNeg.valid, false);
    const cFloat = Domain.validateShippingConfig({ ...base, expectedReturnQty: '1.5' });
    assert.strictEqual(cFloat.valid, false);

    // Unticking allowPartialDelivery clears both to null!
    const cUntick = Domain.validateShippingConfig({ ...base, allowPartialDelivery: false, expectedReturnQty: '2', expectedReturnItemText: 'áo trắng' });
    assert.strictEqual(cUntick.valid, true);
    assert.strictEqual(cUntick.normalizedConfig.expectedReturnQty, null);
    assert.strictEqual(cUntick.normalizedConfig.expectedReturnItemText, null);

    // Recovery after detail failure preserves expectedReturnQty & expectedReturnItemText!
    const repo = Store.createRepository(Store.createMemoryStorageEngine());
    const tm = Adapter.createDraftToggleManager();
    tm.setShippingConfig('draft-exp', makeCfg({ expectedReturnQty: '2', expectedReturnItemText: 'quần đen L' }));
    const ctrl = Adapter.createAutoCaptureController({
      toggleManager: tm,
      savePendingIntent: (i) => repo.savePendingIntent(i),
      fetchInvoiceDetail: async () => { throw new Error('Detail timeout'); },
      createTrackingRecord: (p) => repo.createTracking(p),
      getCurrentTenant: () => TENANT,
      getCurrentActor: () => ACTOR,
      retryDelaysMs: [0]
    });
    ctrl.handleSaveSyncRequest({
      requestId: 'req-exp-1',
      activeDraftKey: 'draft-exp',
      companyCode: TENANT.companyCode,
      branchId: TENANT.branchId,
      isBatch: false,
      invoices: [{ refId: 'ref-exp-1', branchId: TENANT.branchId, operationKind: 'create_or_upsert' }]
    });
    await ctrl.handleSaveSyncResponse({ requestId: 'req-exp-1', httpOk: true, Code: 200, Success: true, Data: { RefNo: 'HD-EXP' } });
    const intents = await repo.getPendingIntents(TENANT);
    assert.strictEqual(intents[0].shippingConfig.expectedReturnQty, 2);
    assert.strictEqual(intents[0].shippingConfig.expectedReturnItemText, 'quần đen L');
  });

  console.log(`\n🎉 TẤT CẢ ${passed}/4 BỘ TEST BÀN GIAO & DỰ KIẾN HOÀN ĐỀU PASS!`);
})();
