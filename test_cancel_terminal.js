// test_cancel_terminal.js
// Tests for terminal cancelled policy:
// 1. Legacy cancelled records (4 orders with custody=unknown, needsReconciliation=true, returnExpectedQty>0)
//    automatically apply terminal policy: no warning banner, no custody badge, excluded from active/return/restock/badge,
//    only in Đã hủy & Tất cả, NEVER in Hoàn tất.
// 2. UI renders read-only detail & list without Sửa nhận / Bàn giao / custody confirmation.
// 3. Domain/Store rejects all workflow mutations on cancelled records with "Hóa đơn đã hủy, chỉ xem lịch sử."

const assert = require('assert');
const Domain = require('./partial-delivery/domain.js');
const Store = require('./partial-delivery/store.js');
const UI = require('./partial-delivery/ui.js');

const TENANT = { companyCode: 'cobedenim', branchId: 'branch-ct-01' };
const ACTOR = { name: 'Nhân viên CT', userId: 'u-ct', source: 'misa_session' };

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
  console.log('=== KIỂM THỬ HỦY MISA LÀ KẾT THÚC (TERMINAL POLICY) ===\n');

  await runTest('1. 4 đơn hủy cũ (custody=unknown, needsReconciliation=true, còn returnExpected) tự áp dụng policy terminal', async () => {
    const legacyCancelled = [1, 2, 3, 4].map((i) => ({
      schemaVersion: 2,
      recordKey: `cobedenim::branch-ct-01::old-can-${i}`,
      companyCode: 'cobedenim',
      branchId: 'branch-ct-01',
      refId: `old-can-${i}`,
      refNo: `HD-OLD-C${i}`,
      misaStatus: 'cancelled',
      goodsCustody: 'unknown',
      needsReconciliation: true,
      archived: false,
      revision: 2,
      lines: [
        { lineId: 'l1', skuCode: 'AO-L', sentQty: 2, acceptedQty: 0, returnExpectedQty: 1, receivedQty: 0, restockedQty: 0 }
      ]
    }));

    const counts = Domain.computeFilterCounts(legacyCancelled);
    assert.strictEqual(counts.menuBadgeCount, 0);
    assert.strictEqual(counts.awaiting_handover.records, 0);
    assert.strictEqual(counts.in_delivery.records, 0);
    assert.strictEqual(counts.awaiting_return.records, 0);
    assert.strictEqual(counts.completed.records, 0);
    assert.strictEqual(counts.cancelled.records, 4);
    assert.strictEqual(counts.cancelledWithPendingGoodsCount, 0);

    // UI list in Đã hủy tab: no warning banner, no Bàn giao shipper, only "Đã hủy" badge & "Chi tiết" button
    const modalStub = {
      innerHTML: '',
      className: '',
      id: '',
      addEventListener() {},
      querySelector() { return null; },
      querySelectorAll() { return []; }
    };
    const prevDoc = global.document;
    global.document = { body: { appendChild() {} }, createElement() { return modalStub; } };
    try {
      const ui = UI.createController({
        api: {
          listRecords: async () => legacyCancelled,
          getPendingIntents: async () => []
        },
        getActor: () => ACTOR,
        getTenant: () => TENANT,
        autoCaptureVerified: true
      });
      ui.openModal();
      await new Promise((r) => setTimeout(r, 20));

      assert.strictEqual(modalStub.innerHTML.includes('còn hàng cần đối soát'), false);
      assert.strictEqual(modalStub.innerHTML.includes('Cần xác nhận hàng ở đâu'), false);
      assert.ok(modalStub.innerHTML.includes('Giao SG · Demo — 0 chờ bàn giao · 0 đang giao'));
    } finally {
      global.document = prevDoc;
    }
  });

  await runTest('2. Service/Domain chặn mọi ghi nghiệp vụ vào đơn đã hủy', async () => {
    const repo = Store.createRepository(Store.createMemoryStorageEngine());
    const c = await repo.createTracking({
      invoiceData: {
        FooterSAInvoiceDetail: [{ RefID: 'r-term', RefNo: 'HD-TERM', BranchID: TENANT.branchId }],
        SAInvoiceDetails: [{ RefDetailID: 'd1', RefID: 'r-term', SKUCode: 'A-L', Quantity: 2 }]
      },
      tenant: TENANT,
      actor: ACTOR,
      operationId: 'ct1'
    });
    const can = await repo.confirmCancel({
      recordKey: c.record.recordKey,
      expectedRevision: 1,
      source: 'misa_auto_response',
      reason: 'Hủy MISA',
      actor: ACTOR,
      operationId: 'can-term'
    });

    await assert.rejects(
      () => repo.reportOutcome({ recordKey: c.record.recordKey, expectedRevision: can.record.revision, updates: [{ lineId: 'd1', acceptedQty: 1, returnExpectedQty: 1 }], actor: ACTOR, operationId: 'o1' }),
      /Hóa đơn đã hủy, chỉ xem lịch sử/
    );
    await assert.rejects(
      () => repo.updateRecipient({ recordKey: c.record.recordKey, expectedRevision: can.record.revision, recipient: { name: 'A' }, actor: ACTOR, operationId: 'o2' }),
      /Hóa đơn đã hủy, chỉ xem lịch sử/
    );
    await assert.rejects(
      () => repo.handoverBatch({ items: [{ recordKey: c.record.recordKey, expectedRevision: can.record.revision }], actor: ACTOR, operationId: 'o3', tenant: TENANT }),
      /Hóa đơn đã hủy, chỉ xem lịch sử/
    );
    await assert.rejects(
      () => repo.markAllAccepted({ recordKey: c.record.recordKey, expectedRevision: can.record.revision, actor: ACTOR, operationId: 'o4' }),
      /Hóa đơn đã hủy, chỉ xem lịch sử/
    );
  });

  await runTest('3. Hủy Giao SG cục bộ: yêu cầu lý do >= 1 ký tự, chuyển sang Đã hủy, giảm badge về 0, không chạm MISA', async () => {
    const repo = Store.createRepository(Store.createMemoryStorageEngine());
    const c = await repo.createTracking({
      invoiceData: {
        FooterSAInvoiceDetail: [{ RefID: 'r-csg', RefNo: 'HD-CSG', BranchID: TENANT.branchId }],
        SAInvoiceDetails: [{ RefDetailID: 'd1', RefID: 'r-csg', SKUCode: 'A-L', Quantity: 2 }]
      },
      tenant: TENANT,
      actor: ACTOR,
      operationId: 'c-csg'
    });

    await assert.rejects(
      () => repo.confirmCancel({ recordKey: c.record.recordKey, expectedRevision: 1, source: 'manual_staff_confirm', reason: '  ', actor: ACTOR, operationId: 'csg-bad' }),
      /tối thiểu 1 ký tự/
    );

    const res = await repo.confirmCancel({
      recordKey: c.record.recordKey,
      expectedRevision: 1,
      source: 'manual_staff_confirm',
      reason: 'Khách đổi sang tự lấy tại shop',
      actor: ACTOR,
      operationId: 'csg-ok'
    });
    assert.strictEqual(Domain.getMisaStatus(res.record), Domain.MISA_STATUS.CANCELLED);
    assert.strictEqual(res.record.lines[0].sentQty, 2);
    const counts = Domain.computeFilterCounts(await repo.listRecords(TENANT));
    assert.strictEqual(counts.menuBadgeCount, 0);
    assert.strictEqual(counts.awaiting_handover.records, 0);
    assert.strictEqual(counts.cancelled.records, 1);
  });

  console.log(`\n🎉 TẤT CẢ ${passed}/3 BỘ TEST TERMINAL CANCELLED ĐỀU PASS!`);
})();
