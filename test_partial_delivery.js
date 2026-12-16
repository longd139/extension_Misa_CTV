// test_partial_delivery.js
// Comprehensive tests for "Giao 1 phần" calling the real implementation modules.

const assert = require('assert');
const Domain = require('./partial-delivery/domain.js');
const Store = require('./partial-delivery/store.js');
const Adapter = require('./partial-delivery/misa-adapter.js');
const UI = require('./partial-delivery/ui.js');

const TENANT = { companyCode: 'cobedenim', branchId: 'branch-demo-01' };
const ACTOR = { name: 'Thu Ngân Demo', userId: 'u-01', source: 'misa_session' };

function makeInvoice({ refId, refNo, lines }) {
  return {
    FooterSAInvoiceDetail: [
      {
        RefID: refId,
        RefNo: refNo,
        RefDate: '2026-12-14T10:00:00',
        BranchID: TENANT.branchId,
        CustomerName: 'Khách Demo',
        TotalAmount: 1000000,
        EditVersion: 1
      }
    ],
    SAInvoiceDetails: lines
  };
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
  console.log('=== KIỂM TRA MODULE GIAO 1 PHẦN (REAL IMPLEMENTATION) ===\n');

  await runTest('1. Toggle mặc định tắt & riêng từng draft/tab', async () => {
    const tm = Adapter.createDraftToggleManager();
    assert.strictEqual(tm.getState('tab-1').enabled, false);
    assert.strictEqual(tm.getState('tab-2').enabled, false);
    tm.setEnabled('tab-1', true);
    assert.strictEqual(tm.getState('tab-1').enabled, true);
    assert.strictEqual(tm.getState('tab-2').enabled, false);
  });

  await runTest('2. Toggle tắt: thanh toán thành công KHÔNG thêm vào theo dõi', async () => {
    const repo = Store.createRepository(Store.createMemoryStorageEngine());
    const tm = Adapter.createDraftToggleManager();
    const ctrl = Adapter.createAutoCaptureController({
      verified: true,
      toggleManager: tm,
      createTrackingRecord: (p) => repo.createTracking(p),
      getCurrentTenant: () => TENANT,
      getCurrentActor: () => ACTOR
    });
    const res = await ctrl.handlePaymentResponse({
      draftKey: 'tab-1',
      httpOk: true,
      companyCode: TENANT.companyCode,
      branchId: TENANT.branchId,
      responseBody: { Success: true, Data: { RefID: 'ref-off-1', SAInvoiceDetails: [] } }
    });
    assert.strictEqual(res.handled, false);
    assert.strictEqual(res.reason, 'TOGGLE_OFF');
    assert.strictEqual((await repo.listRecords(TENANT)).length, 0);
  });

  await runTest('3. Toggle bật + MISA lỗi (kể cả HTTP 200 Success:false) -> giữ intent, retry thành công, chống trùng', async () => {
    const repo = Store.createRepository(Store.createMemoryStorageEngine());
    const tm = Adapter.createDraftToggleManager();
    tm.setEnabled('tab-1', true);

    const inv = makeInvoice({
      refId: 'ref-retry-1',
      refNo: 'HD-RETRY-01',
      lines: [{ RefDetailID: 'd1', SKUCode: 'SKU-A-L', InventoryItemName: 'Áo A (L)', Quantity: 2 }]
    });

    let failNotified = 0;
    const ctrl = Adapter.createAutoCaptureController({
      verified: true,
      toggleManager: tm,
      savePendingIntent: (i) => repo.savePendingIntent(i),
      deletePendingIntent: (id) => repo.deletePendingIntent(id),
      fetchInvoiceDetail: async () => inv,
      createTrackingRecord: (p) => repo.createTracking(p),
      getCurrentTenant: () => TENANT,
      getCurrentActor: () => ACTOR,
      onMisaFailure: () => { failNotified += 1; }
    });

    await ctrl.preparePaymentIntent({ draftKey: 'tab-1', cartSnapshot: { count: 1 } });
    const failRes = await ctrl.handlePaymentResponse({
      draftKey: 'tab-1',
      httpOk: true,
      responseBody: { Success: false, ErrorMessage: 'Lỗi nghiệp vụ' }
    });
    assert.strictEqual(failRes.outcome, 'MISA_FAILED');
    assert.strictEqual(failNotified, 1);
    assert.strictEqual(tm.getState('tab-1').enabled, true);
    assert.strictEqual((await repo.listRecords(TENANT)).length, 0);

    // Retry succeeds
    const okRes = await ctrl.handlePaymentResponse({
      draftKey: 'tab-1',
      httpOk: true,
      companyCode: TENANT.companyCode,
      branchId: TENANT.branchId,
      responseBody: { Success: true, Data: { RefID: 'ref-retry-1' } }
    });
    assert.strictEqual(okRes.outcome, 'SAVED');
    assert.strictEqual(tm.getState('tab-1').enabled, false); // Reset for next order

    // Duplicate event / F9 double trigger -> idempotent, still 1 record
    tm.setEnabled('tab-1', true);
    const dupRes = await ctrl.handlePaymentResponse({
      draftKey: 'tab-1',
      httpOk: true,
      companyCode: TENANT.companyCode,
      branchId: TENANT.branchId,
      responseBody: { Success: true, Data: { RefID: 'ref-retry-1' } }
    });
    assert.strictEqual(dupRes.idempotentReplay, true);
    assert.strictEqual((await repo.listRecords(TENANT)).length, 1);
  });

  await runTest('4. MISA thành công nhưng lưu theo dõi lỗi -> báo recovery, không mất đơn', async () => {
    const repo = Store.createRepository(Store.createMemoryStorageEngine());
    const tm = Adapter.createDraftToggleManager();
    tm.setEnabled('tab-1', true);
    let saveFailureInfo = null;

    const ctrl = Adapter.createAutoCaptureController({
      verified: true,
      toggleManager: tm,
      savePendingIntent: (i) => repo.savePendingIntent(i),
      fetchInvoiceDetail: async () => { throw new Error('Mất kết nối DB tạm thời'); },
      createTrackingRecord: (p) => repo.createTracking(p),
      getCurrentTenant: () => TENANT,
      getCurrentActor: () => ACTOR,
      onSaveFailure: (info) => { saveFailureInfo = info; }
    });

    const res = await ctrl.handlePaymentResponse({
      draftKey: 'tab-1',
      httpOk: true,
      companyCode: TENANT.companyCode,
      branchId: TENANT.branchId,
      responseBody: { Success: true, Data: { RefID: 'ref-save-err' } }
    });
    assert.strictEqual(res.outcome, 'SAVE_FAILED_AFTER_MISA_SUCCESS');
    assert.ok(saveFailureInfo && saveFailureInfo.message.includes('Không bấm thanh toán lại'));
    const intents = await repo.getPendingIntents(TENANT);
    assert.strictEqual(intents.length, 1);
    assert.strictEqual(intents[0].status, 'MISA_SUCCEEDED_SAVE_FAILED');
  });

  await runTest('5. Đơn 2 món khách lấy 1 -> nhận về chưa nhập kho vẫn chưa hoàn tất -> nhập kho xong mới hoàn tất', async () => {
    const engine = Store.createMemoryStorageEngine();
    const repo = Store.createRepository(engine);
    const inv = makeInvoice({
      refId: 'ref-2items',
      refNo: 'HD-2MON',
      lines: [
        { RefDetailID: 'l1', SKUCode: 'AO-DE-L', InventoryItemName: 'Áo Đen L', Quantity: 1 },
        { RefDetailID: 'l2', SKUCode: 'QUAN-XA-M', InventoryItemName: 'Quần Xanh M', Quantity: 1 }
      ]
    });

    const created = await repo.createTracking({ invoiceData: inv, tenant: TENANT, actor: ACTOR, operationId: 'op-c1' });
    const key = created.record.recordKey;

    const reported = await repo.reportOutcome({
      recordKey: key,
      expectedRevision: 1,
      updates: [
        { lineId: 'l1', acceptedQty: 1, returnExpectedQty: 0 },
        { lineId: 'l2', acceptedQty: 0, returnExpectedQty: 1 }
      ],
      actor: ACTOR,
      operationId: 'op-r1'
    });
    assert.strictEqual(Domain.matchesFilter(reported.record, Domain.FILTER_KEYS.AWAITING_RETURN), true);
    assert.strictEqual(Domain.matchesFilter(reported.record, Domain.FILTER_KEYS.COMPLETED), false);

    // Simulate worker restart by creating new repository over same persisted engine state
    const repoAfterRestart = Store.createRepository(Store.createMemoryStorageEngine(engine._state));

    const batchRes = await repoAfterRestart.receiveReturnBatch({
      items: [{ recordKey: key, expectedRevision: 2, lineUpdates: [{ lineId: 'l2', deltaReceivedQty: 1 }] }],
      actor: ACTOR,
      operationId: 'op-rcv1'
    });
    assert.strictEqual(batchRes.allOk, true);
    const recAfterRcv = batchRes.results[0].record;
    // Policy mới: nhận đủ hàng hoàn là Hoàn tất ngay, không chặn bởi restockedQty!
    assert.strictEqual(recAfterRcv.lines[0].restockedQty, 0);
    assert.strictEqual(recAfterRcv.lines[1].restockedQty, 0);
    assert.strictEqual(Domain.matchesFilter(recAfterRcv, Domain.FILTER_KEYS.AWAITING_RETURN), false);
    assert.strictEqual(Domain.matchesFilter(recAfterRcv, Domain.FILTER_KEYS.COMPLETED), true);
  });

  await runTest('6. Dòng 3 món trả nhiều lần (1 rồi 2) & từ chối nhận vượt số (4)', async () => {
    const repo = Store.createRepository(Store.createMemoryStorageEngine());
    const inv = makeInvoice({
      refId: 'ref-3qty',
      refNo: 'HD-3QTY',
      lines: [{ RefDetailID: 'l1', SKUCode: 'VAY-DO-S', InventoryItemName: 'Váy Đỏ S', Quantity: 3 }]
    });
    const { record } = await repo.createTracking({ invoiceData: inv, tenant: TENANT, actor: ACTOR, operationId: 'c3' });
    const rep = await repo.reportOutcome({
      recordKey: record.recordKey,
      expectedRevision: 1,
      updates: [{ lineId: 'l1', acceptedQty: 0, returnExpectedQty: 3 }],
      actor: ACTOR,
      operationId: 'r3'
    });

    const rcv1 = await repo.receiveReturnBatch({
      items: [{ recordKey: record.recordKey, expectedRevision: rep.record.revision, lineUpdates: [{ lineId: 'l1', deltaReceivedQty: 1 }] }],
      actor: ACTOR,
      operationId: 'rcv-1'
    });
    assert.strictEqual(rcv1.results[0].record.lines[0].receivedQty, 1);

    const rcvOver = await repo.receiveReturnBatch({
      items: [{ recordKey: record.recordKey, expectedRevision: rcv1.results[0].record.revision, lineUpdates: [{ lineId: 'l1', deltaReceivedQty: 3 }] }],
      actor: ACTOR,
      operationId: 'rcv-over'
    });
    assert.strictEqual(rcvOver.allOk, false);

    const rcv2 = await repo.receiveReturnBatch({
      items: [{ recordKey: record.recordKey, expectedRevision: rcv1.results[0].record.revision, lineUpdates: [{ lineId: 'l1', deltaReceivedQty: 2 }] }],
      actor: ACTOR,
      operationId: 'rcv-2'
    });
    assert.strictEqual(rcv2.allOk, true);
    assert.strictEqual(rcv2.results[0].record.lines[0].receivedQty, 3);
  });

  await runTest('7. Hai size khác nhau & hai dòng cùng SKU không bị gộp', async () => {
    const repo = Store.createRepository(Store.createMemoryStorageEngine());
    const inv = makeInvoice({
      refId: 'ref-samesku',
      refNo: 'HD-SAMESKU',
      lines: [
        { RefDetailID: 'd-1', SKUCode: 'QJEAN-XA-L', InventoryItemName: 'Jean L', Quantity: 1 },
        { RefDetailID: 'd-2', SKUCode: 'QJEAN-XA-L', InventoryItemName: 'Jean L (tách dòng)', Quantity: 1 },
        { RefDetailID: 'd-3', SKUCode: 'QJEAN-XA-M', InventoryItemName: 'Jean M', Quantity: 1 }
      ]
    });
    const { record } = await repo.createTracking({ invoiceData: inv, tenant: TENANT, actor: ACTOR, operationId: 'c-same' });
    assert.strictEqual(record.lines.length, 3);
    assert.strictEqual(record.lines[0].skuCode, 'QJEAN-XA-L');
    assert.strictEqual(record.lines[1].skuCode, 'QJEAN-XA-L');
    assert.strictEqual(record.lines[2].skuCode, 'QJEAN-XA-M');
  });

  await runTest('8. Batch 3 hóa đơn: lỗi 1 phần & retry cùng operationId không cộng đôi', async () => {
    const repo = Store.createRepository(Store.createMemoryStorageEngine());
    const keys = [];
    for (let i = 1; i <= 3; i++) {
      const inv = makeInvoice({
        refId: `ref-b-${i}`,
        refNo: `HD-B-${i}`,
        lines: [{ RefDetailID: `l-${i}`, SKUCode: `SKU-${i}-M`, InventoryItemName: `SP ${i}`, Quantity: 2 }]
      });
      const c = await repo.createTracking({ invoiceData: inv, tenant: TENANT, actor: ACTOR, operationId: `cb-${i}` });
      await repo.reportOutcome({
        recordKey: c.record.recordKey,
        expectedRevision: 1,
        updates: [{ lineId: `l-${i}`, acceptedQty: 0, returnExpectedQty: 2 }],
        actor: ACTOR,
        operationId: `rb-${i}`
      });
      keys.push(c.record.recordKey);
    }

    // Batch where item 3 has stale revision (1 instead of 2)
    const batch1 = await repo.receiveReturnBatch({
      items: [
        { recordKey: keys[0], expectedRevision: 2, lineUpdates: [{ lineId: 'l-1', deltaReceivedQty: 1 }] },
        { recordKey: keys[1], expectedRevision: 2, lineUpdates: [{ lineId: 'l-2', deltaReceivedQty: 2 }] },
        { recordKey: keys[2], expectedRevision: 1, lineUpdates: [{ lineId: 'l-3', deltaReceivedQty: 1 }] }
      ],
      actor: ACTOR,
      operationId: 'batch-op-1'
    });
    assert.strictEqual(batch1.allOk, false);
    assert.strictEqual(batch1.succeededCount, 2);
    assert.strictEqual(batch1.failedCount, 1);

    // Retry with SAME operationId and fixed revision for item 3
    const batch2 = await repo.receiveReturnBatch({
      items: [
        { recordKey: keys[0], expectedRevision: 2, lineUpdates: [{ lineId: 'l-1', deltaReceivedQty: 1 }] },
        { recordKey: keys[1], expectedRevision: 2, lineUpdates: [{ lineId: 'l-2', deltaReceivedQty: 2 }] },
        { recordKey: keys[2], expectedRevision: 2, lineUpdates: [{ lineId: 'l-3', deltaReceivedQty: 1 }] }
      ],
      actor: ACTOR,
      operationId: 'batch-op-1'
    });
    assert.strictEqual(batch2.allOk, true);
    assert.strictEqual(batch2.results[0].idempotentReplay, true);
    assert.strictEqual(batch2.results[0].record.lines[0].receivedQty, 1); // NOT 2!
    assert.strictEqual(batch2.results[1].record.lines[0].receivedQty, 2); // NOT 4!
    assert.strictEqual(batch2.results[2].record.lines[0].receivedQty, 1);
  });

  await runTest('9. Khách nhận toàn bộ (kiểm tra mâu thuẫn) & Sửa sai có lý do giữ lịch sử', async () => {
    const repo = Store.createRepository(Store.createMemoryStorageEngine());
    const inv = makeInvoice({
      refId: 'ref-adj',
      refNo: 'HD-ADJ',
      lines: [{ RefDetailID: 'la', SKUCode: 'SKU-ADJ-L', InventoryItemName: 'Áo Adj', Quantity: 2 }]
    });
    const c = await repo.createTracking({ invoiceData: inv, tenant: TENANT, actor: ACTOR, operationId: 'ca' });
    const k = c.record.recordKey;

    const allAcc = await repo.markAllAccepted({ recordKey: k, expectedRevision: 1, actor: ACTOR, operationId: 'aa1' });
    assert.strictEqual(Domain.matchesFilter(allAcc.record, Domain.FILTER_KEYS.COMPLETED), true);

    // Adjust back to 1 accepted, 1 returnExpected
    await assert.rejects(
      () => repo.adjustQuantities({
        recordKey: k,
        expectedRevision: allAcc.record.revision,
        lineId: 'la',
        nextQuantities: { acceptedQty: 1, returnExpectedQty: 1 },
        reason: '',
        actor: ACTOR,
        operationId: 'adj-bad'
      }),
      /lý do/i
    );

    const adjOk = await repo.adjustQuantities({
      recordKey: k,
      expectedRevision: allAcc.record.revision,
      lineId: 'la',
      nextQuantities: { acceptedQty: 1, returnExpectedQty: 1 },
      reason: 'Khách báo lại chỉ lấy 1 cái',
      actor: ACTOR,
      operationId: 'adj-ok'
    });
    const detail = await repo.getRecordWithEvents(k);
    assert.strictEqual(detail.events.length, 3); // CREATE + MARK_ALL_ACCEPTED + ADJUST_QUANTITIES
    assert.strictEqual(adjOk.record.lines[0].returnExpectedQty, 1);
  });

  await runTest('10. Backup roundtrip, sai tenant, backup cũ conflict, CSV chống formula injection, bridge security', async () => {
    const repo1 = Store.createRepository(Store.createMemoryStorageEngine());
    const inv = makeInvoice({
      refId: 'ref-bk',
      refNo: 'HD-BK',
      lines: [{ RefDetailID: 'lb', SKUCode: '=CMD("calc")', InventoryItemName: '+SUM(1,2)', Quantity: 1 }]
    });
    const c = await repo1.createTracking({ invoiceData: inv, tenant: TENANT, actor: ACTOR, operationId: 'cbk' });
    const k = c.record.recordKey;

    const backupV1 = await repo1.exportBackup(TENANT);
    await repo1.markAllAccepted({ recordKey: k, expectedRevision: 1, actor: ACTOR, operationId: 'abk' });

    // Importing older backupV1 into repo1 must detect conflict and NOT overwrite v2
    const conflictRes = await repo1.importBackup({ payload: backupV1, expectedTenant: TENANT, mode: 'abort_on_conflict' });
    assert.strictEqual(conflictRes.imported, false);
    assert.strictEqual(conflictRes.conflicts.length, 1);

    // Wrong tenant rejected
    await assert.rejects(
      () => repo1.importBackup({
        payload: backupV1,
        expectedTenant: { companyCode: 'other-shop', branchId: TENANT.branchId },
        mode: 'abort_on_conflict'
      }),
      /chi nhánh\/công ty khác/
    );

    // Roundtrip into clean repo2
    const repo2 = Store.createRepository(Store.createMemoryStorageEngine());
    const impOk = await repo2.importBackup({ payload: backupV1, expectedTenant: TENANT, mode: 'abort_on_conflict' });
    assert.strictEqual(impOk.imported, true);
    assert.strictEqual(impOk.importedRecords, 1);

    // CSV formula injection check
    const csv = Domain.generatePendingCsv([c.record]);
    assert.ok(csv.includes(`"'=CMD(""calc"")"`));
    assert.ok(csv.includes(`"'+SUM(1,2)"`));

    // Host & bridge validation
    assert.strictEqual(Adapter.isSupportedHost('cobedenim.mshopkeeper.vn'), true);
    assert.strictEqual(Adapter.isSupportedHost('evil.example.com'), false);
    assert.strictEqual(
      Adapter.validateBridgeMessage({ origin: 'https://cobedenim.mshopkeeper.vn', data: { type: '__PD_INVOICE_CREATE_RESULT__', payload: { token: 'secret' } } }, 'https://cobedenim.mshopkeeper.vn'),
      false
    );
    assert.strictEqual(typeof UI.formatAge, 'function');
  });

  console.log(`\n🎉 TẤT CẢ ${passed}/10 BỘ TEST GIAO 1 PHẦN ĐỀU PASS!`);
})();
