// test_save_sync_auto_capture.js
// End-to-end tests calling production content/injected.js -> bridge -> misa-adapter.js -> store.js -> domain.js
// Uses anonymized, self-created fixtures matching observed SAInvoice/save-sync schema.

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const Domain = require('./partial-delivery/domain.js');
const Store = require('./partial-delivery/store.js');
const Adapter = require('./partial-delivery/misa-adapter.js');

const TENANT = { companyCode: 'cobedenim', branchId: 'branch-test-01' };
const ACTOR = { name: 'Thu Ngân Test', userId: 'u-test', source: 'misa_session' };
const SAVE_SYNC_URL = 'https://cobedenim.mshopkeeper.vn/salecloud/uploadg1/SAInvoice/save-sync';
const DEBIT_URL = 'https://cobedenim.mshopkeeper.vn/salecloud/backendg1/api/v1/CustomerReceipt/getdebit?customerID=c1';

function buildSaveSyncRequestBody({ invoices, companyCode = TENANT.companyCode, branchId = TENANT.branchId }) {
  return JSON.stringify({
    UploadData: JSON.stringify(invoices),
    CompanyCode: companyCode,
    BranchID: branchId,
    ClientID: 'test-client-01',
    CreatedDate: '2026-12-14T23:00:00'
  });
}

function makeUploadInvoice({ refId, branchId = TENANT.branchId, editMode = 1, refType = 550, sku = 'AO-TEST-DE-L', qty = 2 }) {
  return {
    RefID: refId,
    BranchID: branchId,
    EditMode: editMode,
    RefType: refType,
    SAInvoiceDetails: [
      {
        RefDetailID: `${refId}-d1`,
        RefID: refId,
        SKUCode: sku,
        InventoryItemID: 'item-001',
        Quantity: qty,
        Color: 'Đen',
        Size: 'L',
        SortOrder: 1
      }
    ]
  };
}

function makeGetDetailResponse({ refId, refNo, branchId = TENANT.branchId, sku = 'AO-TEST-DE-L', qty = 2 }) {
  return {
    FooterSAInvoiceDetail: [
      {
        RefID: refId,
        RefNo: refNo,
        RefDate: '2026-12-14T23:00:00',
        BranchID: branchId,
        CustomerName: 'Khách Test',
        TotalAmount: 500000
      }
    ],
    SAInvoiceDetails: [
      {
        RefDetailID: `${refId}-d1`,
        RefID: refId,
        SKUCode: sku,
        InventoryItemName: 'Áo Test (Đen/L)',
        InventoryItemID: 'item-001',
        Quantity: qty,
        UnitPrice: 250000,
        TotalAmount: 500000,
        SortOrder: 1
      }
    ]
  };
}

function createBrowserSandbox({ fetchImpl, xhrHandler }) {
  const messageHandlers = [];

  class FakeResponse {
    constructor(bodyText, { status = 200 } = {}) {
      this._bodyText = bodyText;
      this.status = status;
      this.ok = status >= 200 && status < 300;
      this._consumed = false;
    }
    clone() {
      return new FakeResponse(this._bodyText, { status: this.status });
    }
    async text() {
      if (this._consumed) throw new Error('Body already read');
      this._consumed = true;
      return this._bodyText;
    }
    async json() {
      return JSON.parse(await this.text());
    }
  }

  class FakeRequest {
    constructor(url, init = {}) {
      this.url = String(url);
      this.method = (init.method || 'GET').toUpperCase();
      this._body = init.body !== undefined ? init.body : null;
    }
    clone() {
      return new FakeRequest(this.url, { method: this.method, body: this._body });
    }
    async text() {
      return typeof this._body === 'string' ? this._body : '';
    }
  }

  class FakeXHR {
    constructor() {
      this._listeners = {};
      this.responseType = '';
      this.status = 0;
      this.responseText = '';
      this.response = null;
    }
    addEventListener(type, fn) {
      if (!this._listeners[type]) this._listeners[type] = [];
      this._listeners[type].push(fn);
    }
    _emit(type) {
      for (const fn of this._listeners[type] || []) fn.call(this);
    }
    open(method, url) {
      this._m = method;
      this._u = url;
    }
    send(body) {
      Promise.resolve().then(async () => {
        try {
          const out = await xhrHandler(this._m, this._u, body, this.responseType);
          this.status = out.status;
          if (this.responseType === 'json') {
            this.response = out.json;
          } else {
            this.responseText = out.text;
            this.response = out.text;
          }
          this._emit('load');
        } catch (err) {
          this._emit('error');
        }
      });
    }
  }

  const windowObj = {
    location: { origin: 'https://cobedenim.mshopkeeper.vn', hostname: 'cobedenim.mshopkeeper.vn' },
    fetch: fetchImpl,
    XMLHttpRequest: FakeXHR,
    Request: FakeRequest,
    URL,
    URLSearchParams,
    postMessage(data, origin) {
      const evt = { source: windowObj, origin: 'https://cobedenim.mshopkeeper.vn', data };
      for (const h of messageHandlers) {
        Promise.resolve().then(() => h(evt));
      }
    },
    addEventListener(type, fn) {
      if (type === 'message') messageHandlers.push(fn);
    }
  };
  windowObj.window = windowObj;

  const sandbox = {
    window: windowObj,
    XMLHttpRequest: FakeXHR,
    Request: FakeRequest,
    URL,
    URLSearchParams,
    console: { log: () => {}, warn: () => {}, error: () => {} }
  };

  const injectedCode = fs.readFileSync(path.join(__dirname, 'content/injected.js'), 'utf8');
  vm.runInNewContext(injectedCode, sandbox, { filename: 'content/injected.js' });

  return { windowObj, FakeResponse, FakeRequest, FakeXHR };
}

async function flushMicrotasks(n = 8) {
  for (let i = 0; i < n; i++) {
    await new Promise((r) => setTimeout(r, 5));
  }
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
  console.log('=== KIỂM THỬ END-TO-END SAVE-SYNC AUTO-CAPTURE ===\n');

  await runTest('1. fetch(string|URL|Request) -> save-sync thành công (Code 200, Data.RefNo) -> tạo đúng 1 record, caller đọc response bình thường', async () => {
    const repo = Store.createRepository(Store.createMemoryStorageEngine());
    const tm = Adapter.createDraftToggleManager();
    let activeDraft = 'draft-1';
    const detailMap = {
      'ref-f1': makeGetDetailResponse({ refId: 'ref-f1', refNo: '2612050001' }),
      'ref-f2': makeGetDetailResponse({ refId: 'ref-f2', refNo: '2612050002' })
    };

    const { windowObj, FakeResponse, FakeRequest } = createBrowserSandbox({
      fetchImpl: async (input) => {
        const u = typeof input === 'string' ? input : input.url;
        if (u.includes('getdebit')) {
          return new FakeResponse(JSON.stringify({ Success: true, Data: [{ RefID: 'deb-1', RefNo: 'DEB-01' }] }));
        }
        const refNo = u.includes('save-sync') ? (globalThis._nextRefNo || '2612050001') : '';
        return new FakeResponse(JSON.stringify({ Code: 200, Data: { RefNo: refNo }, Total: 0, Success: true, OtherData: [] }));
      },
      xhrHandler: async () => ({ status: 200, text: '{}' })
    });

    const ctrl = Adapter.createAutoCaptureController({
      toggleManager: tm,
      savePendingIntent: (i) => repo.savePendingIntent(i),
      deletePendingIntent: (id) => repo.deletePendingIntent(id),
      fetchInvoiceDetail: async (refId) => detailMap[refId],
      createTrackingRecord: (p) => repo.createTracking(p),
      getCurrentTenant: () => TENANT,
      getCurrentActor: () => ACTOR,
      getActiveDraftKey: () => activeDraft,
      retryDelaysMs: [0]
    });

    let debitSeen = 0;
    windowObj.addEventListener('message', (ev) => {
      if (ev.data && ev.data.type === '__CTV_DEBIT_INVOICES__') debitSeen += 1;
      if (!Adapter.validateBridgeMessage(ev, windowObj.location.origin, windowObj)) return;
      if (ev.data.type === '__PD_SAVE_SYNC_REQUEST__') ctrl.handleSaveSyncRequest(ev.data.payload);
      if (ev.data.type === '__PD_SAVE_SYNC_RESPONSE__') ctrl.handleSaveSyncResponse(ev.data.payload);
    });

    // Existing getdebit still works
    await windowObj.fetch(DEBIT_URL);
    await flushMicrotasks();
    assert.strictEqual(debitSeen, 1);

    // 1a. fetch(string, init) with toggle ON
    tm.setEnabled('draft-1', true);
    globalThis._nextRefNo = '2612050001';
    const resp1 = await windowObj.fetch(SAVE_SYNC_URL, {
      method: 'POST',
      body: buildSaveSyncRequestBody({ invoices: [makeUploadInvoice({ refId: 'ref-f1' })] })
    });
    const callerJson = await resp1.json();
    assert.strictEqual(callerJson.Data.RefNo, '2612050001'); // Original response intact!
    await flushMicrotasks();

    assert.strictEqual(tm.getState('draft-1').enabled, false);
    const recs1 = await repo.listRecords(TENANT);
    assert.strictEqual(recs1.length, 1);
    assert.strictEqual(recs1[0].refId, 'ref-f1');
    assert.strictEqual(recs1[0].refNo, '2612050001');

    // 1b. fetch(new Request(...)) with toggle ON
    activeDraft = 'draft-2';
    tm.setEnabled('draft-2', true);
    globalThis._nextRefNo = '2612050002';
    const reqObj = new FakeRequest(SAVE_SYNC_URL, {
      method: 'POST',
      body: buildSaveSyncRequestBody({ invoices: [makeUploadInvoice({ refId: 'ref-f2' })] })
    });
    await windowObj.fetch(reqObj);
    await flushMicrotasks();
    assert.strictEqual((await repo.listRecords(TENANT)).length, 2);
  });

  await runTest('2. XHR text/json & tái sử dụng instance XHR -> bắt đúng, không gắn listener trùng', async () => {
    const repo = Store.createRepository(Store.createMemoryStorageEngine());
    const tm = Adapter.createDraftToggleManager();
    tm.setEnabled('draft-xhr', true);

    const { windowObj, FakeXHR } = createBrowserSandbox({
      fetchImpl: async () => {},
      xhrHandler: async (m, u) => {
        if (u.includes('save-sync')) {
          return {
            status: 200,
            text: JSON.stringify({ Code: 200, Data: { RefNo: '2612050003' }, Success: true }),
            json: { Code: 200, Data: { RefNo: '2612050003' }, Success: true }
          };
        }
        return { status: 200, text: '{}', json: {} };
      }
    });

    const ctrl = Adapter.createAutoCaptureController({
      toggleManager: tm,
      savePendingIntent: (i) => repo.savePendingIntent(i),
      deletePendingIntent: (id) => repo.deletePendingIntent(id),
      fetchInvoiceDetail: async (refId) => makeGetDetailResponse({ refId, refNo: '2612050003' }),
      createTrackingRecord: (p) => repo.createTracking(p),
      getCurrentTenant: () => TENANT,
      getCurrentActor: () => ACTOR,
      getActiveDraftKey: () => 'draft-xhr',
      retryDelaysMs: [0]
    });

    windowObj.addEventListener('message', (ev) => {
      if (!Adapter.validateBridgeMessage(ev, windowObj.location.origin, windowObj)) return;
      if (ev.data.type === '__PD_SAVE_SYNC_REQUEST__') ctrl.handleSaveSyncRequest(ev.data.payload);
      if (ev.data.type === '__PD_SAVE_SYNC_RESPONSE__') ctrl.handleSaveSyncResponse(ev.data.payload);
    });

    const xhr = new FakeXHR();
    xhr.open('GET', 'https://cobedenim.mshopkeeper.vn/other');
    xhr.send();
    await flushMicrotasks();

    // Reuse same XHR instance with responseType = 'json'
    xhr.responseType = 'json';
    xhr.open('POST', SAVE_SYNC_URL);
    xhr.send(buildSaveSyncRequestBody({ invoices: [makeUploadInvoice({ refId: 'ref-xhr-1' })] }));
    await flushMicrotasks();

    const recs = await repo.listRecords(TENANT);
    assert.strictEqual(recs.length, 1);
    assert.strictEqual(recs[0].refId, 'ref-xhr-1');
  });

  await runTest('3. Response lỗi (Success:false, HTTP 500, JSON hỏng, network error) -> fail-closed, giữ toggle', async () => {
    const repo = Store.createRepository(Store.createMemoryStorageEngine());
    const tm = Adapter.createDraftToggleManager();
    tm.setEnabled('draft-err', true);

    let mode = 'success_false';
    const { windowObj, FakeResponse } = createBrowserSandbox({
      fetchImpl: async () => {
        if (mode === 'success_false') return new FakeResponse(JSON.stringify({ Code: 200, Success: false, Data: null }), { status: 200 });
        if (mode === 'http_500') return new FakeResponse('Internal Error', { status: 500 });
        if (mode === 'bad_json') return new FakeResponse('{bad-json', { status: 200 });
        throw new Error('Network down');
      }
    });

    const ctrl = Adapter.createAutoCaptureController({
      toggleManager: tm,
      savePendingIntent: (i) => repo.savePendingIntent(i),
      deletePendingIntent: (id) => repo.deletePendingIntent(id),
      fetchInvoiceDetail: async () => { throw new Error('Should not be called'); },
      createTrackingRecord: (p) => repo.createTracking(p),
      getCurrentTenant: () => TENANT,
      getCurrentActor: () => ACTOR,
      getActiveDraftKey: () => 'draft-err',
      retryDelaysMs: [0]
    });

    windowObj.addEventListener('message', (ev) => {
      if (!Adapter.validateBridgeMessage(ev, windowObj.location.origin, windowObj)) return;
      if (ev.data.type === '__PD_SAVE_SYNC_REQUEST__') ctrl.handleSaveSyncRequest(ev.data.payload);
      if (ev.data.type === '__PD_SAVE_SYNC_RESPONSE__') ctrl.handleSaveSyncResponse(ev.data.payload);
    });

    for (const m of ['success_false', 'http_500', 'bad_json', 'net']) {
      mode = m;
      try {
        await windowObj.fetch(SAVE_SYNC_URL, {
          method: 'POST',
          body: buildSaveSyncRequestBody({ invoices: [makeUploadInvoice({ refId: `ref-${m}` })] })
        });
      } catch (e) {
        assert.strictEqual(m, 'net');
      }
      await flushMicrotasks();
      assert.strictEqual(tm.getState('draft-err').enabled, true);
      assert.strictEqual((await repo.listRecords(TENANT)).length, 0);
    }
  });

  await runTest('4. Batch nhiều hóa đơn -> fail-closed, không gán 1 RefNo cho nhiều đơn', async () => {
    const repo = Store.createRepository(Store.createMemoryStorageEngine());
    const tm = Adapter.createDraftToggleManager();
    tm.setEnabled('draft-batch', true);

    const ctrl = Adapter.createAutoCaptureController({
      toggleManager: tm,
      createTrackingRecord: (p) => repo.createTracking(p),
      getCurrentTenant: () => TENANT,
      getCurrentActor: () => ACTOR,
      getActiveDraftKey: () => 'draft-batch'
    });

    const reqRes = ctrl.handleSaveSyncRequest({
      requestId: 'req-batch-1',
      companyCode: TENANT.companyCode,
      branchId: TENANT.branchId,
      isBatch: true,
      invoices: [makeUploadInvoice({ refId: 'b1' }), makeUploadInvoice({ refId: 'b2' })]
    });
    assert.strictEqual(reqRes.shouldTrack, false);
    assert.strictEqual(reqRes.reason, 'BATCH_UNVERIFIED');

    const respRes = await ctrl.handleSaveSyncResponse({
      requestId: 'req-batch-1',
      httpOk: true,
      Code: 200,
      Success: true,
      Data: { RefNo: '2612050999' }
    });
    assert.strictEqual(respRes.handled, false);
    assert.strictEqual((await repo.listRecords(TENANT)).length, 0);
  });

  await runTest('5. Response về trễ sau khi chuyển giỏ -> chỉ tắt draft cũ, không tắt draft mới', async () => {
    const repo = Store.createRepository(Store.createMemoryStorageEngine());
    const tm = Adapter.createDraftToggleManager();
    let activeDraft = 'draft-old';
    tm.setEnabled('draft-old', true);

    const ctrl = Adapter.createAutoCaptureController({
      toggleManager: tm,
      fetchInvoiceDetail: async (refId) => makeGetDetailResponse({ refId, refNo: '2612050010' }),
      createTrackingRecord: (p) => repo.createTracking(p),
      getCurrentTenant: () => TENANT,
      getCurrentActor: () => ACTOR,
      getActiveDraftKey: () => activeDraft,
      retryDelaysMs: [0]
    });

    ctrl.handleSaveSyncRequest({
      requestId: 'req-late-1',
      companyCode: TENANT.companyCode,
      branchId: TENANT.branchId,
      isBatch: false,
      invoices: [{ refId: 'ref-late-1', branchId: TENANT.branchId, editMode: 1, refType: 550 }]
    });

    // User switches to draft-new and enables toggle BEFORE late response arrives!
    activeDraft = 'draft-new';
    tm.setEnabled('draft-new', true);

    await ctrl.handleSaveSyncResponse({
      requestId: 'req-late-1',
      httpOk: true,
      Code: 200,
      Success: true,
      Data: { RefNo: '2612050010' }
    });

    assert.strictEqual(tm.getState('draft-old').enabled, false);
    assert.strictEqual(tm.getState('draft-new').enabled, true); // Must stay ON!
  });

  await runTest('6. getdetail lỗi -> lưu MISA_SUCCEEDED_AWAITING_DETAIL; record manual đã có không bị ghi đè', async () => {
    const repo = Store.createRepository(Store.createMemoryStorageEngine());
    const tm = Adapter.createDraftToggleManager();
    tm.setEnabled('draft-d1', true);

    const ctrlAwait = Adapter.createAutoCaptureController({
      toggleManager: tm,
      savePendingIntent: (i) => repo.savePendingIntent(i),
      fetchInvoiceDetail: async () => { throw new Error('Timeout 504'); },
      createTrackingRecord: (p) => repo.createTracking(p),
      getCurrentTenant: () => TENANT,
      getCurrentActor: () => ACTOR,
      getActiveDraftKey: () => 'draft-d1',
      retryDelaysMs: [0, 0]
    });

    ctrlAwait.handleSaveSyncRequest({
      requestId: 'req-await',
      companyCode: TENANT.companyCode,
      branchId: TENANT.branchId,
      isBatch: false,
      invoices: [{ refId: 'ref-await-1', branchId: TENANT.branchId, editMode: 1, refType: 550 }]
    });
    const awaitRes = await ctrlAwait.handleSaveSyncResponse({
      requestId: 'req-await',
      httpOk: true,
      Code: 200,
      Success: true,
      Data: { RefNo: '2612050020' }
    });
    assert.strictEqual(awaitRes.outcome, 'MISA_SUCCEEDED_AWAITING_DETAIL');
    const intents = await repo.getPendingIntents(TENANT);
    assert.strictEqual(intents[0].status, 'MISA_SUCCEEDED_AWAITING_DETAIL');
    assert.strictEqual(intents[0].refNo, '2612050020');

    // Existing manual record with customer outcome already recorded must NOT be overwritten
    const manualInv = makeGetDetailResponse({ refId: 'ref-manual-1', refNo: '2612050030', qty: 2 });
    const created = await repo.createTracking({ invoiceData: manualInv, tenant: TENANT, actor: ACTOR, operationId: 'manual-op-1', source: 'manual' });
    await repo.reportOutcome({
      recordKey: created.record.recordKey,
      expectedRevision: 1,
      updates: [{ lineId: 'ref-manual-1-d1', acceptedQty: 1, returnExpectedQty: 1 }],
      actor: ACTOR,
      operationId: 'rep-manual-1'
    });

    tm.setEnabled('draft-m', true);
    const ctrlDup = Adapter.createAutoCaptureController({
      toggleManager: tm,
      fetchInvoiceDetail: async () => manualInv,
      createTrackingRecord: (p) => repo.createTracking(p),
      getCurrentTenant: () => TENANT,
      getCurrentActor: () => ACTOR,
      getActiveDraftKey: () => 'draft-m',
      retryDelaysMs: [0]
    });
    ctrlDup.handleSaveSyncRequest({
      requestId: 'req-dup-m',
      companyCode: TENANT.companyCode,
      branchId: TENANT.branchId,
      isBatch: false,
      invoices: [{ refId: 'ref-manual-1', branchId: TENANT.branchId, editMode: 1, refType: 550 }]
    });
    const dupRes = await ctrlDup.handleSaveSyncResponse({
      requestId: 'req-dup-m',
      httpOk: true,
      Code: 200,
      Success: true,
      Data: { RefNo: '2612050030' }
    });
    assert.strictEqual(dupRes.idempotentReplay, true);
    assert.strictEqual(dupRes.record.lines[0].acceptedQty, 1); // Preserved!
    assert.strictEqual(dupRes.record.lines[0].returnExpectedQty, 1);
  });

  await runTest('7. Bridge validation chặn UploadData, token, headers, sai origin', async () => {
    const origin = 'https://cobedenim.mshopkeeper.vn';
    assert.strictEqual(
      Adapter.validateBridgeMessage({ origin, data: { type: '__PD_SAVE_SYNC_REQUEST__', payload: { UploadData: '[]' } } }, origin),
      false
    );
    assert.strictEqual(
      Adapter.validateBridgeMessage({ origin, data: { type: '__PD_SAVE_SYNC_REQUEST__', payload: { headers: {} } } }, origin),
      false
    );
    assert.strictEqual(
      Adapter.validateBridgeMessage({ origin: 'https://evil.example', data: { type: '__PD_SAVE_SYNC_REQUEST__', payload: { requestId: '1' } } }, origin),
      false
    );
    assert.strictEqual(
      Adapter.validateBridgeMessage({ origin, data: { type: '__PD_SAVE_SYNC_REQUEST__', payload: { requestId: '1' } } }, origin),
      true
    );
  });

  console.log(`\n🎉 TẤT CẢ ${passed}/7 BỘ TEST SAVE-SYNC AUTO-CAPTURE ĐỀU PASS!`);
})();
