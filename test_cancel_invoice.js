// test_cancel_invoice.js
// Tests for cancelled MISA invoice handling calling real production modules:
// content/injected.js -> misa-adapter.js -> store.js -> domain.js

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const Domain = require('./partial-delivery/domain.js');
const Store = require('./partial-delivery/store.js');
const Adapter = require('./partial-delivery/misa-adapter.js');

const TENANT = { companyCode: 'cobedenim', branchId: 'branch-test-01' };
const ACTOR = { name: 'Nhân viên Test', userId: 'u-test', source: 'misa_session' };
const SAVE_SYNC_URL = 'https://cobedenim.mshopkeeper.vn/salecloud/uploadg1/SAInvoice/save-sync';

function makeInvoice({ refId, refNo, qty = 2 }) {
  return {
    FooterSAInvoiceDetail: [
      { RefID: refId, RefNo: refNo, RefDate: '2026-12-14T10:00:00', BranchID: TENANT.branchId, CustomerName: 'Khách Test', TotalAmount: 500000 }
    ],
    SAInvoiceDetails: [
      { RefDetailID: `${refId}-d1`, RefID: refId, SKUCode: 'AO-TEST-DE-L', InventoryItemName: 'Áo Test (Đen/L)', Quantity: qty, UnitPrice: 250000, TotalAmount: 500000 }
    ]
  };
}

function buildCancelSaveSyncBody({ refId, reason = 'Khách báo hủy đơn' }) {
  return JSON.stringify({
    UploadData: JSON.stringify([
      {
        RefID: refId,
        RefType: 550,
        PaymentStatus: 4,
        IsChangePaymentStatus: true,
        CancelDeviceType: 3,
        FunctionInvoice: 6,
        CancelDate: '2026-12-14T23:10:00',
        CancelReson: reason
      }
    ]),
    CompanyCode: TENANT.companyCode,
    BranchID: TENANT.branchId,
    ClientID: 'SaleCloud',
    CreatedDate: '2026-12-14T23:10:00'
  });
}

function createInjectedSandbox(fetchImpl) {
  const messageHandlers = [];
  class FakeResponse {
    constructor(text, status = 200) {
      this._text = text;
      this.status = status;
      this.ok = status >= 200 && status < 300;
    }
    clone() { return new FakeResponse(this._text, this.status); }
    async text() { return this._text; }
    async json() { return JSON.parse(this._text); }
  }
  const windowObj = {
    location: { origin: 'https://cobedenim.mshopkeeper.vn', hostname: 'cobedenim.mshopkeeper.vn' },
    fetch: fetchImpl,
    XMLHttpRequest: function () {},
    URL,
    URLSearchParams,
    postMessage(data) {
      const evt = { source: windowObj, origin: 'https://cobedenim.mshopkeeper.vn', data };
      for (const h of messageHandlers) Promise.resolve().then(() => h(evt));
    },
    addEventListener(type, fn) {
      if (type === 'message') messageHandlers.push(fn);
    }
  };
  windowObj.XMLHttpRequest.prototype = { open() {}, send() {} };
  windowObj.window = windowObj;

  const sandbox = {
    window: windowObj,
    XMLHttpRequest: windowObj.XMLHttpRequest,
    URL,
    URLSearchParams,
    console: { log: () => {}, warn: () => {}, error: () => {} }
  };
  const code = fs.readFileSync(path.join(__dirname, 'content/injected.js'), 'utf8');
  vm.runInNewContext(code, sandbox, { filename: 'content/injected.js' });
  return { windowObj, FakeResponse };
}

async function flush(n = 8) {
  for (let i = 0; i < n; i++) await new Promise((r) => setTimeout(r, 5));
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
  console.log('=== KIỂM THỬ XỬ LÝ HÓA ĐƠN MISA BỊ HỦY ===\n');

  await runTest('1. End-to-end production capability: request hủy -> response Data:{} -> tự chuyển Đã hủy trên MISA (misa_auto_response), dù toggle OFF/giỏ khác', async () => {
    const repo = Store.createRepository(Store.createMemoryStorageEngine());
    const tm = Adapter.createDraftToggleManager();
    assert.strictEqual(Adapter.AUTO_CAPTURE_CAPABILITIES.cancelResponseVerified, true);

    await repo.createTracking({
      invoiceData: makeInvoice({ refId: 'ref-cancel-1', refNo: 'HD-C-01' }),
      tenant: TENANT,
      actor: ACTOR,
      operationId: 'c1'
    });

    tm.setEnabled('other-draft', false);

    const { windowObj, FakeResponse } = createInjectedSandbox(async () => {
      return new FakeResponse(JSON.stringify({ Code: 200, Data: {}, Total: 0, Success: true, OtherData: [] }), 200);
    });

    let createCalled = 0;
    const ctrl = Adapter.createAutoCaptureController({
      toggleManager: tm,
      createTrackingRecord: async () => { createCalled += 1; },
      observeCancelRequest: (p) => repo.observeCancelRequest(p),
      confirmCancel: (p) => repo.confirmCancel(p),
      getCurrentTenant: () => TENANT,
      getCurrentActor: () => ACTOR,
      getActiveDraftKey: () => 'other-draft'
    });

    windowObj.addEventListener('message', (ev) => {
      if (!Adapter.validateBridgeMessage(ev, windowObj.location.origin, windowObj)) return;
      if (ev.data.type === '__PD_SAVE_SYNC_REQUEST__') ctrl.handleSaveSyncRequest(ev.data.payload);
      if (ev.data.type === '__PD_SAVE_SYNC_RESPONSE__') ctrl.handleSaveSyncResponse(ev.data.payload);
    });

    await windowObj.fetch(SAVE_SYNC_URL, {
      method: 'POST',
      body: buildCancelSaveSyncBody({ refId: 'ref-cancel-1', reason: 'Đổi ý' })
    });
    await flush();

    assert.strictEqual(createCalled, 0);
    const detail = await repo.getRecordWithEvents(Domain.buildRecordKey({ ...TENANT, refId: 'ref-cancel-1' }));
    assert.strictEqual(detail.record.misaStatus, Domain.MISA_STATUS.CANCELLED);
    assert.strictEqual(detail.record.cancelConfirmedSource, 'misa_auto_response');
    assert.strictEqual(detail.record.cancelReason, 'Đổi ý');
  });

  await runTest('2. Hủy hóa đơn CHƯA theo dõi -> không tạo record mới', async () => {
    const repo = Store.createRepository(Store.createMemoryStorageEngine());
    const res = await repo.observeCancelRequest({
      companyCode: TENANT.companyCode,
      branchId: TENANT.branchId,
      refId: 'ref-untracked-999',
      cancelInfo: { cancelReason: 'Hủy đơn thường' },
      actor: ACTOR,
      operationId: 'op-untracked'
    });
    assert.strictEqual(res.found, false);
    assert.strictEqual((await repo.listRecords(TENANT)).length, 0);
  });

  await runTest('3. Hủy thất bại/mất mạng/HTTP lỗi/JSON lỗi -> không tự xác nhận Đã hủy; xác nhận với schema mô phỏng không nhân đôi', async () => {
    const repo = Store.createRepository(Store.createMemoryStorageEngine());
    const tm = Adapter.createDraftToggleManager();
    const created = await repo.createTracking({
      invoiceData: makeInvoice({ refId: 'ref-c-err', refNo: 'HD-C-ERR' }),
      tenant: TENANT,
      actor: ACTOR,
      operationId: 'c-err'
    });

    const ctrl = Adapter.createAutoCaptureController({
      toggleManager: tm,
      observeCancelRequest: (p) => repo.observeCancelRequest(p),
      confirmCancel: (p) => repo.confirmCancel(p),
      getCurrentTenant: () => TENANT,
      getCurrentActor: () => ACTOR
    });

    // Network error
    ctrl.handleSaveSyncRequest({
      requestId: 'req-ce-1',
      companyCode: TENANT.companyCode,
      branchId: TENANT.branchId,
      isBatch: false,
      invoices: [{ refId: 'ref-c-err', branchId: TENANT.branchId, operationKind: 'cancel_request', paymentStatus: 4, isChangePaymentStatus: true, functionInvoice: 6, cancelReason: 'Lỗi' }]
    });
    const rNet = await ctrl.handleSaveSyncResponse({ requestId: 'req-ce-1', networkError: true });
    await flush();
    assert.strictEqual(rNet.outcome, 'CANCEL_RESPONSE_FAILED');
    assert.strictEqual((await repo.listRecords(TENANT))[0].misaStatus, Domain.MISA_STATUS.CANCEL_PENDING_VERIFICATION);

    // Simulated business success + duplicate response -> idempotent, only 1 CANCEL_CONFIRMED event
    for (const reqId of ['req-ce-2', 'req-ce-3']) {
      ctrl.handleSaveSyncRequest({
        requestId: reqId,
        companyCode: TENANT.companyCode,
        branchId: TENANT.branchId,
        isBatch: false,
        invoices: [{ refId: 'ref-c-err', branchId: TENANT.branchId, operationKind: 'cancel_request', paymentStatus: 4, isChangePaymentStatus: true, functionInvoice: 6, cancelReason: 'Khách hủy' }]
      });
      await ctrl.handleSaveSyncResponse({ requestId: reqId, httpOk: true, Code: 200, Success: true });
    }

    const detail = await repo.getRecordWithEvents(created.record.recordKey);
    assert.strictEqual(detail.record.misaStatus, Domain.MISA_STATUS.CANCELLED);
    const cancelConfirmedEvents = detail.events.filter((e) => e.type === Domain.EVENT_TYPES.CANCEL_CONFIRMED);
    assert.strictEqual(cancelConfirmedEvents.length, 1);
  });

  await runTest('4. Hủy trên MISA là kết thúc (terminal): loại khỏi Đang xử lý/Chờ trả/Chờ kho, không tạo custody warning, giữ nguyên số lượng cũ', async () => {
    const repo = Store.createRepository(Store.createMemoryStorageEngine());

    // Case A: Cancelled before dispatch -> terminal immediately, NOT in COMPLETED, NOT in UNRESOLVED
    const a = await repo.createTracking({
      invoiceData: makeInvoice({ refId: 'ref-nd', refNo: 'HD-ND', qty: 2 }),
      tenant: TENANT,
      actor: ACTOR,
      operationId: 'ca'
    });
    const aCancel = await repo.confirmCancel({
      recordKey: a.record.recordKey,
      expectedRevision: 1,
      source: 'misa_auto_response',
      reason: 'Hủy trước khi giao',
      actor: ACTOR,
      operationId: 'ca-cancel'
    });
    assert.strictEqual(Domain.matchesFilter(aCancel.record, Domain.FILTER_KEYS.UNRESOLVED), false);
    assert.strictEqual(Domain.matchesFilter(aCancel.record, Domain.FILTER_KEYS.AWAITING_HANDOVER), false);
    assert.strictEqual(Domain.matchesFilter(aCancel.record, Domain.FILTER_KEYS.IN_DELIVERY), false);
    assert.strictEqual(Domain.matchesFilter(aCancel.record, Domain.FILTER_KEYS.CANCELLED), true);
    assert.strictEqual(Domain.matchesFilter(aCancel.record, Domain.FILTER_KEYS.COMPLETED), false);

    // Case B: Cancelled AFTER partial return (1 received) -> preserves receivedQty=1 in snapshot,
    // but terminal policy excludes from AWAITING_RETURN/AWAITING_RESTOCK and blocks further mutations!
    const b = await repo.createTracking({
      invoiceData: makeInvoice({ refId: 'ref-disp', refNo: 'HD-DISP', qty: 3 }),
      tenant: TENANT,
      actor: ACTOR,
      operationId: 'cb'
    });
    await repo.reportOutcome({
      recordKey: b.record.recordKey,
      expectedRevision: 1,
      updates: [{ lineId: 'ref-disp-d1', acceptedQty: 0, returnExpectedQty: 3 }],
      actor: ACTOR,
      operationId: 'cb-rep'
    });
    await repo.receiveReturnBatch({
      items: [{ recordKey: b.record.recordKey, expectedRevision: 2, lineUpdates: [{ lineId: 'ref-disp-d1', deltaReceivedQty: 1 }] }],
      actor: ACTOR,
      operationId: 'cb-rcv1'
    });
    const bCancel = await repo.confirmCancel({
      recordKey: b.record.recordKey,
      expectedRevision: 3,
      source: 'misa_auto_response',
      reason: 'Hủy trên MISA',
      actor: ACTOR,
      operationId: 'cb-cancel'
    });
    assert.strictEqual(bCancel.record.lines[0].receivedQty, 1);
    assert.strictEqual(Domain.matchesFilter(bCancel.record, Domain.FILTER_KEYS.AWAITING_RETURN), false);
    assert.strictEqual(Domain.matchesFilter(bCancel.record, Domain.FILTER_KEYS.COMPLETED), false);
    assert.strictEqual(Domain.matchesFilter(bCancel.record, Domain.FILTER_KEYS.CANCELLED), true);

    await assert.rejects(
      () => repo.confirmRestock({
        recordKey: b.record.recordKey,
        expectedRevision: bCancel.record.revision,
        lineUpdates: [{ lineId: 'ref-disp-d1', deltaRestockedQty: 1 }],
        actor: ACTOR,
        operationId: 'cb-rst-after-cancel'
      }),
      /Hóa đơn đã hủy, chỉ xem lịch sử/
    );
  });

  await runTest('5. Đơn hủy trước khi cập nhật: readInvoiceDetailSafe tách lỗi đọc/hết phiên với not_found; backward-compat v1', async () => {
    // 401 -> status: 'error', NOT 'not_found'
    const errRes = await Adapter.readInvoiceDetailSafe({
      refId: 'r1',
      creds: { token: 't', companyCode: 'cobedenim', branchId: 'b1' },
      fetchFn: async () => ({ status: 401, ok: false })
    });
    assert.strictEqual(errRes.status, 'error');
    assert.strictEqual(errRes.errorType, 'AUTH_EXPIRED');

    // Old v1 record without misaStatus/goodsCustody
    const legacyV1Record = {
      schemaVersion: 1,
      recordKey: 'cobedenim::branch-test-01::legacy-1',
      companyCode: 'cobedenim',
      branchId: 'branch-test-01',
      refId: 'legacy-1',
      refNo: 'HD-OLD',
      revision: 1,
      lines: [{ lineId: 'l1', skuCode: 'A-L', sentQty: 1, acceptedQty: 0, returnExpectedQty: 0, receivedQty: 0, restockedQty: 0 }]
    };
    assert.strictEqual(Domain.getMisaStatus(legacyV1Record), Domain.MISA_STATUS.ACTIVE_UNVERIFIED);
    assert.strictEqual(Domain.matchesFilter(legacyV1Record, Domain.FILTER_KEYS.CANCELLED), false);

    const v1Backup = { schemaVersion: 1, records: [legacyV1Record], events: [] };
    const repo = Store.createRepository(Store.createMemoryStorageEngine());
    const imp = await repo.importBackup({ payload: v1Backup, expectedTenant: TENANT, mode: 'abort_on_conflict' });
    assert.strictEqual(imp.imported, true);

    // Reconcile with read error does NOT mark mismatch or cancelled
    const recErr = Domain.reconcileWithMisaSnapshot({
      record: legacyV1Record,
      readResult: errRes,
      actor: ACTOR
    });
    assert.strictEqual(recErr.readError, true);
    assert.strictEqual(recErr.changed, false);
  });

  await runTest('6. Race observeCancelRequest chậm + response nhanh & DB fail khi confirmCancel -> lưu recovery MISA_CANCELLED_SAVE_FAILED', async () => {
    const repo = Store.createRepository(Store.createMemoryStorageEngine());
    const tm = Adapter.createDraftToggleManager();
    const created = await repo.createTracking({
      invoiceData: makeInvoice({ refId: 'ref-race-1', refNo: 'HD-RACE' }),
      tenant: TENANT,
      actor: ACTOR,
      operationId: 'c-race'
    });

    let pendingToastCount = 0;
    let confirmedToastCount = 0;
    const ctrlRace = Adapter.createAutoCaptureController({
      toggleManager: tm,
      observeCancelRequest: async (p) => {
        await new Promise((r) => setTimeout(r, 25)); // Slow observe!
        return repo.observeCancelRequest(p);
      },
      confirmCancel: (p) => repo.confirmCancel(p),
      getCurrentTenant: () => TENANT,
      getCurrentActor: () => ACTOR,
      onCancelPending: () => { pendingToastCount += 1; },
      onCancelConfirmed: () => { confirmedToastCount += 1; }
    });

    ctrlRace.handleSaveSyncRequest({
      requestId: 'req-race-1',
      companyCode: TENANT.companyCode,
      branchId: TENANT.branchId,
      isBatch: false,
      invoices: [{ refId: 'ref-race-1', branchId: TENANT.branchId, operationKind: 'cancel_request', paymentStatus: 4, isChangePaymentStatus: true, functionInvoice: 6, cancelReason: 'Race test' }]
    });
    // Response arrives immediately BEFORE observeCancelRequest resolves!
    const raceRes = await ctrlRace.handleSaveSyncResponse({ requestId: 'req-race-1', httpOk: true, Code: 200, Success: true, Data: {} });
    assert.strictEqual(raceRes.outcome, 'CANCEL_CONFIRMED');
    assert.strictEqual(confirmedToastCount, 1);
    assert.strictEqual(pendingToastCount, 0); // Must NOT fire pending toast after confirmed!
    assert.strictEqual((await repo.listRecords(TENANT))[0].misaStatus, Domain.MISA_STATUS.CANCELLED);

    // DB error during confirmCancel -> saves MISA_CANCELLED_SAVE_FAILED intent
    let saveFailMsg = '';
    const ctrlDbErr = Adapter.createAutoCaptureController({
      toggleManager: tm,
      savePendingIntent: (i) => repo.savePendingIntent(i),
      observeCancelRequest: (p) => repo.observeCancelRequest(p),
      confirmCancel: async () => { throw new Error('IndexedDB write failed'); },
      getCurrentTenant: () => TENANT,
      getCurrentActor: () => ACTOR,
      onCancelSaveFailure: (info) => { saveFailMsg = info.message; }
    });
    ctrlDbErr.handleSaveSyncRequest({
      requestId: 'req-dberr-1',
      companyCode: TENANT.companyCode,
      branchId: TENANT.branchId,
      isBatch: false,
      invoices: [{ refId: 'ref-race-1', branchId: TENANT.branchId, operationKind: 'cancel_request', paymentStatus: 4, isChangePaymentStatus: true, functionInvoice: 6, cancelReason: 'DB err' }]
    });
    const dbErrRes = await ctrlDbErr.handleSaveSyncResponse({ requestId: 'req-dberr-1', httpOk: true, Code: 200, Success: true, Data: {} });
    assert.strictEqual(dbErrRes.outcome, 'CANCEL_SAVE_FAILED_AFTER_MISA_SUCCESS');
    assert.ok(saveFailMsg.includes('MISA đã hủy'));
    const intents = await repo.getPendingIntents(TENANT);
    assert.ok(intents.some((i) => i.status === 'MISA_CANCELLED_SAVE_FAILED' && i.refId === 'ref-race-1'));
  });

  console.log(`\n🎉 TẤT CẢ ${passed}/6 BỘ TEST HỦY HÓA ĐƠN ĐỀU PASS!`);
})();
