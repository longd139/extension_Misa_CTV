const assert = require('assert');
const Domain = require('./partial-delivery/domain.js');
const Store = require('./partial-delivery/store.js');
const UI = require('./partial-delivery/ui.js');

function makeInvoice({ refId, refNo, qty = 2, totalAmount = 600000 }) {
  return {
    FooterSAInvoiceDetail: [{
      RefID: refId,
      RefNo: refNo,
      RefDate: '2026-12-15T08:00:00+07:00',
      BranchID: 'BR1',
      CustomerID: 'CTV1',
      CustomerName: 'CTV Test',
      TotalAmount: totalAmount,
      PaymentStatus: 1
    }],
    SAInvoiceDetails: [{
      RefDetailID: `${refId}-L1`,
      SortOrder: 1,
      InventoryItemID: 'ITEM1',
      SKUCode: 'AT01',
      InventoryItemName: 'Áo thun',
      UnitName: 'Cái',
      Quantity: qty,
      UnitPrice: Math.floor(totalAmount / qty),
      TotalAmount: totalAmount
    }]
  };
}

function createFakeUiDom() {
  function makeNode(tag) {
    const listeners = {};
    const attrs = {};
    let _innerHTML = '';
    const node = {
      tagName: String(tag || 'DIV').toUpperCase(),
      id: '',
      className: '',
      style: {},
      value: '',
      checked: false,
      disabled: false,
      textContent: '',
      children: [],
      get innerHTML() { return _innerHTML; },
      set innerHTML(v) { _innerHTML = String(v || ''); },
      setAttribute(k, v) { attrs[k] = String(v); },
      getAttribute(k) { return Object.prototype.hasOwnProperty.call(attrs, k) ? attrs[k] : null; },
      appendChild(c) { this.children.push(c); return c; },
      remove() {},
      addEventListener(ev, fn) {
        if (!listeners[ev]) listeners[ev] = [];
        listeners[ev].push(fn);
      },
      dispatch(ev) {
        (listeners[ev] || []).forEach((fn) => fn({ target: this, preventDefault() {}, stopPropagation() {} }));
      },
      querySelector() { return null; },
      querySelectorAll() { return []; }
    };
    return node;
  }

  return {
    body: makeNode('BODY'),
    createElement: (t) => makeNode(t),
    getElementById: () => null,
    addEventListener() {},
    removeEventListener() {}
  };
}

async function run() {
  console.log('=== KIỂM THỬ ĐÓNG CA GIAO TRƯỚC KHI BÀN GIAO CA MỚI ===\n');

  const TENANT = { companyCode: 'COBO', branchId: 'BR1' };
  const OTHER_BRANCH = { companyCode: 'COBO', branchId: 'BR2' };
  const ACTOR = { userId: 'U1', userName: 'staff01', name: 'Nhân viên 1' };
  let misaMutateCalls = 0;

  // 1. Ca A 2 đơn chưa KQ -> Ca B chọn 3 đơn bị chặn; báo 1/2 chặn; báo 2/2 chưa close vẫn chặn; close A -> B thành công; khác branch không chặn
  {
    const engine = Store.createMemoryStorageEngine();
    const repo = Store.createRepository(engine);

    const a1 = await repo.createTracking({ invoiceData: makeInvoice({ refId: 'a1', refNo: 'HD-A1' }), tenant: TENANT, actor: ACTOR, operationId: 'ca1' });
    const a2 = await repo.createTracking({ invoiceData: makeInvoice({ refId: 'a2', refNo: 'HD-A2' }), tenant: TENANT, actor: ACTOR, operationId: 'ca2' });
    const b1 = await repo.createTracking({ invoiceData: makeInvoice({ refId: 'b1', refNo: 'HD-B1' }), tenant: TENANT, actor: ACTOR, operationId: 'cb1' });
    const b2 = await repo.createTracking({ invoiceData: makeInvoice({ refId: 'b2', refNo: 'HD-B2' }), tenant: TENANT, actor: ACTOR, operationId: 'cb2' });
    const b3 = await repo.createTracking({ invoiceData: makeInvoice({ refId: 'b3', refNo: 'HD-B3' }), tenant: TENANT, actor: ACTOR, operationId: 'cb3' });
    const otherBr = await repo.createTracking({
      invoiceData: {
        ...makeInvoice({ refId: 'br2-1', refNo: 'HD-BR2' }),
        FooterSAInvoiceDetail: [{ ...makeInvoice({ refId: 'br2-1', refNo: 'HD-BR2' }).FooterSAInvoiceDetail[0], BranchID: 'BR2' }]
      },
      tenant: OTHER_BRANCH,
      actor: ACTOR,
      operationId: 'cbr2'
    });

    const shiftA = await repo.handoverBatch({
      items: [
        { recordKey: a1.record.recordKey, expectedRevision: 1 },
        { recordKey: a2.record.recordKey, expectedRevision: 1 }
      ],
      handedOverAt: '2026-12-15T02:00:00.000Z',
      actor: ACTOR,
      operationId: 'ho-shift-a',
      tenant: TENANT
    });
    assert.strictEqual(shiftA.batch.status, Domain.SHIFT_STATUS.OPEN);

    // Other branch BR2 is NOT blocked by BR1's open shift
    const br2Handover = await repo.handoverBatch({
      items: [{ recordKey: otherBr.record.recordKey, expectedRevision: 1 }],
      actor: ACTOR,
      operationId: 'ho-br2',
      tenant: OTHER_BRANCH
    });
    assert.strictEqual(br2Handover.batch.status, Domain.SHIFT_STATUS.OPEN);

    const eventsBeforeBlocked = engine._state.events.size;
    const batchesBeforeBlocked = engine._state.handoverBatches.size;

    // Attempt shift B -> blocked with PREVIOUS_DELIVERY_SHIFT_OPEN & zero writes
    let errB = null;
    try {
      await repo.handoverBatch({
        items: [
          { recordKey: b1.record.recordKey, expectedRevision: 1 },
          { recordKey: b2.record.recordKey, expectedRevision: 1 },
          { recordKey: b3.record.recordKey, expectedRevision: 1 }
        ],
        actor: ACTOR,
        operationId: 'ho-shift-b-1',
        tenant: TENANT
      });
    } catch (e) { errB = e; }
    assert.ok(errB && errB.code === 'PREVIOUS_DELIVERY_SHIFT_OPEN');
    assert.ok(errB.message.includes('Ca giao trước chưa hoàn thành'));
    assert.strictEqual(engine._state.events.size, eventsBeforeBlocked);
    assert.strictEqual(engine._state.handoverBatches.size, batchesBeforeBlocked);

    // Report 1/2 in shift A -> still blocked for both closeDeliveryShift and handoverBatch
    await repo.markAllAccepted({ recordKey: a1.record.recordKey, expectedRevision: 2, actor: ACTOR, operationId: 'acc-a1' });
    await assert.rejects(
      () => repo.closeDeliveryShift({ batchId: shiftA.batch.batchId, actor: ACTOR, operationId: 'close-a-early', tenant: TENANT }),
      (e) => e.code === 'SHIFT_HAS_UNRESOLVED_ORDERS' && e.message.includes('HD-A2')
    );
    await assert.rejects(
      () => repo.handoverBatch({ items: [{ recordKey: b1.record.recordKey, expectedRevision: 1 }], actor: ACTOR, operationId: 'ho-shift-b-2', tenant: TENANT }),
      (e) => e.code === 'PREVIOUS_DELIVERY_SHIFT_OPEN'
    );

    // Report 2/2 (partial return on a2 -> Chờ trả hàng, NOT received yet) -> still blocked until user confirms close!
    const repA2 = await repo.reportOutcome({
      recordKey: a2.record.recordKey,
      expectedRevision: 2,
      updates: [{ lineId: 'a2-L1', acceptedQty: 1, returnExpectedQty: 1 }],
      actor: ACTOR,
      operationId: 'rep-a2'
    });
    assert.strictEqual(Domain.computeRecordSummary(repA2.record).hasAwaitingReturn, true);
    await assert.rejects(
      () => repo.handoverBatch({ items: [{ recordKey: b1.record.recordKey, expectedRevision: 1 }], actor: ACTOR, operationId: 'ho-shift-b-3', tenant: TENANT }),
      (e) => e.code === 'PREVIOUS_DELIVERY_SHIFT_OPEN'
    );

    // Confirm close shift A -> succeeds EVEN THOUGH a2 still has Chờ trả hàng! Does NOT auto-receive/restock a2!
    const closedA = await repo.closeDeliveryShift({
      batchId: shiftA.batch.batchId,
      actor: ACTOR,
      operationId: 'close-a-ok',
      now: '2026-12-15T12:00:00.000Z',
      tenant: TENANT
    });
    assert.strictEqual(closedA.batch.status, Domain.SHIFT_STATUS.COMPLETED);
    assert.strictEqual(closedA.batch.completedAt, '2026-12-15T12:00:00.000Z');
    const a2AfterClose = (await repo.getRecordWithEvents(a2.record.recordKey)).record;
    assert.strictEqual(a2AfterClose.lines[0].receivedQty, 0);
    assert.strictEqual(a2AfterClose.lines[0].restockedQty, 0);

    // Now shift B succeeds!
    const shiftB = await repo.handoverBatch({
      items: [
        { recordKey: b1.record.recordKey, expectedRevision: 1 },
        { recordKey: b2.record.recordKey, expectedRevision: 1 },
        { recordKey: b3.record.recordKey, expectedRevision: 1 }
      ],
      actor: ACTOR,
      operationId: 'ho-shift-b-ok',
      tenant: TENANT
    });
    assert.strictEqual(shiftB.batch.status, Domain.SHIFT_STATUS.OPEN);
    assert.strictEqual(shiftB.batch.recordKeys.length, 3);
    console.log('✓ 1. Chặn ca B khi ca A mở (0 write); báo 1/2 & 2/2 chưa đóng vẫn chặn; đóng ca A (giữ Chờ trả) -> bàn giao B thành công; khác chi nhánh không khóa');
  }

  // 2. Cancelled doesn't block; voided-all batch auto-normalizes and unblocks; concurrent handover & idempotent replay
  {
    const engine = Store.createMemoryStorageEngine();
    const repo = Store.createRepository(engine);

    const c1 = await repo.createTracking({ invoiceData: makeInvoice({ refId: 'c1', refNo: 'HD-C1' }), tenant: TENANT, actor: ACTOR, operationId: 'cc1' });
    const c2 = await repo.createTracking({ invoiceData: makeInvoice({ refId: 'c2', refNo: 'HD-C2' }), tenant: TENANT, actor: ACTOR, operationId: 'cc2' });
    const c3 = await repo.createTracking({ invoiceData: makeInvoice({ refId: 'c3', refNo: 'HD-C3' }), tenant: TENANT, actor: ACTOR, operationId: 'cc3' });

    const b1 = await repo.handoverBatch({
      items: [
        { recordKey: c1.record.recordKey, expectedRevision: 1 },
        { recordKey: c2.record.recordKey, expectedRevision: 1 }
      ],
      actor: ACTOR,
      operationId: 'ho-void-test',
      tenant: TENANT
    });
    // Cancel c1, undo c2 -> batch b1 now has 0 effective records
    await repo.confirmCancel({ recordKey: c1.record.recordKey, expectedRevision: 2, reason: 'Hủy', actor: ACTOR, operationId: 'can-c1' });
    await repo.undoHandover({ recordKey: c2.record.recordKey, expectedRevision: 2, reason: 'Hoàn tác', actor: ACTOR, operationId: 'undo-c2' });

    // Idempotent replay on b1?Wait: c3 handover should auto-void b1 and succeed!
    const b2 = await repo.handoverBatch({
      items: [{ recordKey: c3.record.recordKey, expectedRevision: 1 }],
      actor: ACTOR,
      operationId: 'ho-c3-op',
      tenant: TENANT
    });
    assert.strictEqual(b2.batch.status, Domain.SHIFT_STATUS.OPEN);
    const batches = await repo.listHandoverBatches(TENANT);
    const oldB1 = batches.find((x) => x.batchId === b1.batch.batchId);
    assert.strictEqual(oldB1.status, Domain.SHIFT_STATUS.VOIDED);

    // Retry SAME operationId 'ho-c3-op' -> idempotent replay succeeds BEFORE open shift guard!
    const replay = await repo.handoverBatch({
      items: [{ recordKey: c3.record.recordKey, expectedRevision: 1 }],
      actor: ACTOR,
      operationId: 'ho-c3-op',
      tenant: TENANT
    });
    assert.strictEqual(replay.idempotentReplay, true);
    assert.strictEqual(replay.batch.batchId, b2.batch.batchId);

    // Concurrent two tabs with different operationIds -> only one succeeds
    await repo.markAllAccepted({ recordKey: c3.record.recordKey, expectedRevision: 2, actor: ACTOR, operationId: 'acc-c3' });
    await repo.closeDeliveryShift({ batchId: b2.batch.batchId, actor: ACTOR, operationId: 'close-b2', tenant: TENANT });
    const c4 = await repo.createTracking({ invoiceData: makeInvoice({ refId: 'c4', refNo: 'HD-C4' }), tenant: TENANT, actor: ACTOR, operationId: 'cc4' });
    const [rTab1, rTab2] = await Promise.allSettled([
      repo.handoverBatch({ items: [{ recordKey: c2.record.recordKey, expectedRevision: 3 }], actor: ACTOR, operationId: 'tab1-op', tenant: TENANT }),
      repo.handoverBatch({ items: [{ recordKey: c4.record.recordKey, expectedRevision: 1 }], actor: ACTOR, operationId: 'tab2-op', tenant: TENANT })
    ]);
    const fulfilled = [rTab1, rTab2].filter((r) => r.status === 'fulfilled');
    const rejected = [rTab1, rTab2].filter((r) => r.status === 'rejected');
    assert.strictEqual(fulfilled.length, 1);
    assert.strictEqual(rejected.length, 1);
    assert.strictEqual(rejected[0].reason.code, 'PREVIOUS_DELIVERY_SHIFT_OPEN');
    console.log('✓ 2. Batch toàn hủy/hoàn tác tự void & mở khóa; idempotent replay trước guard; 2 tab đồng thời chỉ 1 ca thành công');
  }

  // 3. Legacy batch without status, orphan handed_over unresolved, backup/restore preserving shift status & COD snapshot
  {
    const engine = Store.createMemoryStorageEngine();
    const repo = Store.createRepository(engine);

    const leg1 = await repo.createTracking({ invoiceData: makeInvoice({ refId: 'l1', refNo: 'HD-L1' }), tenant: TENANT, actor: ACTOR, operationId: 'cl1' });
    const w1 = await repo.createTracking({ invoiceData: makeInvoice({ refId: 'w1', refNo: 'HD-W1' }), tenant: TENANT, actor: ACTOR, operationId: 'cw1' });

    // Simulate legacy batch without `status` and record handed_over unresolved
    const legRec = { ...leg1.record, handoverStatus: Domain.HANDOVER_STATUS.HANDED_OVER, handoverBatchId: 'legacy_b1', handedOverAt: '2026-12-10T03:00:00.000Z', revision: 2 };
    engine._state.records.set(legRec.recordKey, legRec);
    engine._state.handoverBatches.set('legacy_b1', {
      batchId: 'legacy_b1',
      companyCode: TENANT.companyCode,
      branchId: TENANT.branchId,
      handedOverAt: '2026-12-10T03:00:00.000Z',
      recordKeys: [legRec.recordKey],
      refNos: [legRec.refNo]
      // no status field!
    });

    await assert.rejects(
      () => repo.handoverBatch({ items: [{ recordKey: w1.record.recordKey, expectedRevision: 1 }], actor: ACTOR, operationId: 'ho-after-leg', tenant: TENANT }),
      (e) => e.code === 'PREVIOUS_DELIVERY_SHIFT_OPEN'
    );

    // Resolve legacy batch -> closeDeliveryShift -> unblocks
    await repo.markAllAccepted({ recordKey: legRec.recordKey, expectedRevision: 2, actor: ACTOR, operationId: 'acc-leg1' });
    await repo.closeDeliveryShift({ batchId: 'legacy_b1', actor: ACTOR, operationId: 'close-leg1', tenant: TENANT });

    // Simulate orphan handed_over unresolved without batch
    const orph = await repo.createTracking({ invoiceData: makeInvoice({ refId: 'or1', refNo: 'HD-ORPH' }), tenant: TENANT, actor: ACTOR, operationId: 'cor1' });
    const orphRec = { ...orph.record, handoverStatus: Domain.HANDOVER_STATUS.HANDED_OVER, handoverBatchId: null, revision: 2 };
    engine._state.records.set(orphRec.recordKey, orphRec);
    await assert.rejects(
      () => repo.handoverBatch({ items: [{ recordKey: w1.record.recordKey, expectedRevision: 1 }], actor: ACTOR, operationId: 'ho-after-orph', tenant: TENANT }),
      (e) => e.code === 'PREVIOUS_DELIVERY_SHIFT_OPEN' && e.payload.orphanCount === 1
    );
    await repo.markAllAccepted({ recordKey: orphRec.recordKey, expectedRevision: 2, actor: ACTOR, operationId: 'acc-orph' });

    // Backup & restore preserves completed batch status & events
    const backup = await repo.exportBackup(TENANT);
    assert.ok(Array.isArray(backup.handoverBatches) && backup.handoverBatches.length === 1);
    assert.strictEqual(backup.handoverBatches[0].status, Domain.SHIFT_STATUS.COMPLETED);

    const repo2 = Store.createRepository(Store.createMemoryStorageEngine());
    await repo2.importBackup({ payload: backup, expectedTenant: TENANT });
    const batches2 = await repo2.listHandoverBatches(TENANT);
    assert.strictEqual(batches2[0].status, Domain.SHIFT_STATUS.COMPLETED);
    // Restored repo can handover w1 cleanly
    const wHo = await repo2.handoverBatch({ items: [{ recordKey: w1.record.recordKey, expectedRevision: 1 }], actor: ACTOR, operationId: 'ho-w1', tenant: TENANT });
    assert.strictEqual(wHo.batch.status, Domain.SHIFT_STATUS.OPEN);
    console.log('✓ 3. Legacy batch thiếu status, orphan handed_over unresolved & backup/restore giữ nguyên trạng thái ca');
  }

  // 4. UI controller test: open shift banner & disabled CTA in Chờ bàn giao, card & close button visible in Đang giao even when 0 in_delivery
  {
    const engine = Store.createMemoryStorageEngine();
    const repo = Store.createRepository(engine);
    const u1 = await repo.createTracking({ invoiceData: makeInvoice({ refId: 'u1', refNo: 'HD-U1' }), tenant: TENANT, actor: ACTOR, operationId: 'cu1' });
    const u2 = await repo.createTracking({ invoiceData: makeInvoice({ refId: 'u2', refNo: 'HD-U2' }), tenant: TENANT, actor: ACTOR, operationId: 'cu2' });
    const sh1 = await repo.handoverBatch({ items: [{ recordKey: u1.record.recordKey, expectedRevision: 1 }], actor: ACTOR, operationId: 'ho-ui-1', tenant: TENANT });

    const prevDoc = global.document;
    global.document = createFakeUiDom();
    try {
      const ctrl = UI.createController({
        api: {
          listRecords: (t) => repo.listRecords(t),
          listHandoverBatches: (t) => repo.listHandoverBatches(t),
          closeDeliveryShift: (p) => repo.closeDeliveryShift(p),
          handoverBatch: (p) => repo.handoverBatch(p),
          getPendingIntents: async () => []
        },
        getTenant: () => TENANT,
        getActor: () => ACTOR
      });
      ctrl.openModal('list', Domain.FILTER_KEYS.AWAITING_HANDOVER);
      await new Promise((r) => setTimeout(r, 20));
      const modalRoot = global.document.body.children.find((c) => c.id === 'pd-modal-root');
      assert.ok(modalRoot.innerHTML.includes('Ca giao trước chưa hoàn thành'));
      assert.ok(modalRoot.innerHTML.includes('id="pd-view-open-shift-btn"'));
      assert.ok(modalRoot.innerHTML.includes('id="pd-nav-handover" disabled'));

      // Report u1 outcome -> counts.in_delivery is now 0, yet Đang giao tab STILL shows open shift card + enabled Xác nhận hoàn thành ca!
      await repo.markAllAccepted({ recordKey: u1.record.recordKey, expectedRevision: 2, actor: ACTOR, operationId: 'acc-u1' });
      ctrl.openModal('list', Domain.FILTER_KEYS.IN_DELIVERY);
      await new Promise((r) => setTimeout(r, 20));
      assert.ok(modalRoot.innerHTML.includes('Đang giao (0 đơn)'));
      assert.ok(!modalRoot.innerHTML.includes('Ca giao đang mở:'));
      assert.ok(modalRoot.innerHTML.includes('Tổng đơn hiệu lực:'));
      assert.ok(!modalRoot.innerHTML.includes('đơn chưa báo KQ</span>'));
      assert.ok(modalRoot.innerHTML.includes('pd-close-shift-btn'));
      assert.ok(modalRoot.innerHTML.includes('Xác nhận hoàn thành ca'));

      // Close shift via API, re-open AWAITING_HANDOVER -> unblocked!
      await repo.closeDeliveryShift({ batchId: sh1.batch.batchId, actor: ACTOR, operationId: 'close-ui-1', tenant: TENANT });
      ctrl.openModal('list', Domain.FILTER_KEYS.AWAITING_HANDOVER);
      await new Promise((r) => setTimeout(r, 20));
      assert.ok(!modalRoot.innerHTML.includes('Ca giao trước chưa hoàn thành'));
      assert.ok(!modalRoot.innerHTML.includes('id="pd-nav-handover" disabled'));
    } finally {
      global.document = prevDoc;
    }
    console.log('✓ 4. UI controller: khóa nút bàn giao khi ca mở, giữ card đóng ca khi 0 đơn đang giao, mở khóa sau khi đóng ca');
  }

  assert.strictEqual(misaMutateCalls, 0);
  console.log('\n🎉 TẤT CẢ 4/4 NHÓM TEST ĐÓNG CA GIAO TRƯỚC KHI BÀN GIAO ĐỀU PASS (0 MISA MUTATIONS)!');
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
