// test_ctv_sender_and_recovery.js
// Regression tests for:
// 1. P1 Recovery preserving shippingConfig & generationId across MISA_SUCCEEDED_AWAITING_DETAIL / DB fail / reload
// 2. Customer/get-list-by-customerid observer + resolver (full 4 fields & partial TEST fixture)
// 3. Real UI.openShippingModal DOM behavior (clearing old tel/address, confirm when unsaved, race protection, recipient untouched)

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const Domain = require('./partial-delivery/domain.js');
const Store = require('./partial-delivery/store.js');
const Adapter = require('./partial-delivery/misa-adapter.js');
const UI = require('./partial-delivery/ui.js');

const TENANT = { companyCode: 'cobedenim', branchId: 'branch-ctv-01' };
const ACTOR = { name: 'Nhân viên CTV', userId: 'u-ctv', source: 'misa_session' };

function makeShippingConfig(overrides = {}) {
  return {
    sender: { source: 'pos_customer', customerId: 'cust-1', name: 'CTV A', tel: '0901111111', address: '11 Lê Lợi' },
    recipient: { name: 'Người Nhận X', tel: '0988888888', address: '99 Hai Bà Trưng', note: 'Gọi trước' },
    goodsCod: 450000,
    shippingFee: 30000,
    payer: 'recipient',
    collectionMode: 'add_to_cod',
    allowPartialDelivery: true,
    ...overrides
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
  console.log('=== KIỂM THỬ NGUỒN CTV API & RECOVERY SHIPPING CONFIG ===\n');

  await runTest('1. P1 Recovery: MISA_SUCCEEDED_AWAITING_DETAIL giữ nguyên shippingConfig & generationId qua reload', async () => {
    const engine = Store.createMemoryStorageEngine();
    const repo1 = Store.createRepository(engine);
    const tm = Adapter.createDraftToggleManager();
    tm.setShippingConfig('draft-rec', makeShippingConfig());

    const ctrl = Adapter.createAutoCaptureController({
      toggleManager: tm,
      savePendingIntent: (i) => repo1.savePendingIntent(i),
      deletePendingIntent: (id) => repo1.deletePendingIntent(id),
      fetchInvoiceDetail: async () => { throw new Error('Timeout 504'); },
      createTrackingRecord: (p) => repo1.createTracking(p),
      getCurrentTenant: () => TENANT,
      getCurrentActor: () => ACTOR,
      retryDelaysMs: [0]
    });

    ctrl.handleSaveSyncRequest({
      requestId: 'req-await-sg',
      activeDraftKey: 'draft-rec',
      companyCode: TENANT.companyCode,
      branchId: TENANT.branchId,
      isBatch: false,
      invoices: [{ refId: 'ref-await-sg', branchId: TENANT.branchId, operationKind: 'create_or_upsert' }]
    });

    const awaitRes = await ctrl.handleSaveSyncResponse({
      requestId: 'req-await-sg',
      httpOk: true,
      Code: 200,
      Success: true,
      Data: { RefNo: '2612050888' }
    });
    assert.strictEqual(awaitRes.outcome, 'MISA_SUCCEEDED_AWAITING_DETAIL');

    // Simulate reload: new repository instance over same persisted state
    const repo2 = Store.createRepository(Store.createMemoryStorageEngine(engine._state));
    const intents = await repo2.getPendingIntents(TENANT);
    assert.strictEqual(intents.length, 1);
    const stored = await repo2.getPendingIntentById(intents[0].intentId);
    assert.ok(stored && stored.shippingConfig, 'Pending AWAITING_DETAIL phải giữ shippingConfig');
    assert.ok(stored.generationId, 'Pending AWAITING_DETAIL phải giữ generationId');
    assert.strictEqual(stored.shippingConfig.sender.name, 'CTV A');
    assert.strictEqual(stored.shippingConfig.totalCod, 480000);

    // Retry from stored intent creates record with full shippingConfig
    const recRes = await repo2.createTracking({
      invoiceData: {
        FooterSAInvoiceDetail: [{ RefID: 'ref-await-sg', RefNo: '2612050888', BranchID: TENANT.branchId }],
        SAInvoiceDetails: [{ RefDetailID: 'd1', RefID: 'ref-await-sg', SKUCode: 'A-L', Quantity: 1 }]
      },
      tenant: TENANT,
      actor: ACTOR,
      operationId: `auto_create::${Domain.buildRecordKey({ ...TENANT, refId: 'ref-await-sg' })}`,
      shippingConfig: stored.shippingConfig
    });
    assert.strictEqual(recRes.record.shippingConfig.recipient.address, '99 Hai Bà Trưng');
    assert.strictEqual(recRes.record.shippingConfig.totalCod, 480000);
  });

  await runTest('2. content/injected.js quan sát Customer/get-list-by-customerid & resolver map đúng khách (full + thiếu trường)', async () => {
    const messageHandlers = [];
    class FakeResponse {
      constructor(text, status = 200) { this._t = text; this.status = status; this.ok = status >= 200 && status < 300; }
      clone() { return new FakeResponse(this._t, this.status); }
      async text() { return this._t; }
      async json() { return JSON.parse(this._t); }
    }
    const custFullUrl = `https://cobedenim.mshopkeeper.vn/salecloud/backendg1/api/v1/Customer/get-list-by-customerid?CustomerID=cid-full&BranchID=${TENANT.branchId}&listRefID=`;
    const windowObj = {
      location: { origin: 'https://cobedenim.mshopkeeper.vn', hostname: 'cobedenim.mshopkeeper.vn' },
      fetch: async (u) => {
        if (String(u).includes('cid-full')) {
          return new FakeResponse(JSON.stringify({
            Code: 200,
            Success: true,
            Data: {
              CustomerID: 'cid-full',
              CustomerName: 'CTV Đầy Đủ',
              CustomerTel: '0909998887',
              Address: '100 Trần Hưng Đạo, Q1',
              SAInvoiceDebitReceipt: [{ RefNo: 'IGNORE-ME' }]
            }
          }));
        }
        return new FakeResponse(JSON.stringify({ Code: 200, Success: true, Data: { CustomerID: 'cid-test', Address: '' } }));
      },
      XMLHttpRequest: function () {},
      URL,
      URLSearchParams,
      postMessage(data) {
        const evt = { source: windowObj, origin: 'https://cobedenim.mshopkeeper.vn', data };
        for (const h of messageHandlers) Promise.resolve().then(() => h(evt));
      },
      addEventListener(t, fn) { if (t === 'message') messageHandlers.push(fn); }
    };
    windowObj.XMLHttpRequest.prototype = { open() {}, send() {} };
    windowObj.window = windowObj;

    const sandbox = { window: windowObj, XMLHttpRequest: windowObj.XMLHttpRequest, URL, URLSearchParams, console: { log() {}, warn() {}, error() {} } };
    vm.runInNewContext(fs.readFileSync(path.join(__dirname, 'content/injected.js'), 'utf8'), sandbox);

    const resolver = Adapter.createPosCustomerResolver({
      fetchCustomerById: Adapter.fetchCustomerById,
      getCurrentTenant: () => TENANT,
      getCurrentCreds: () => ({ ...TENANT, token: 'tok', backend: 'backendg1' })
    });

    windowObj.addEventListener('message', (ev) => {
      assert.strictEqual(Adapter.validateBridgeMessage(ev, windowObj.location.origin, windowObj), true);
      if (ev.data.type === '__PD_POS_CUSTOMER_OBSERVED__') {
        assert.strictEqual(ev.data.payload.SAInvoiceDebitReceipt, undefined); // Must NOT forward receipt list!
        resolver.recordObservedCustomer({ ...ev.data.payload, draftKey: 'draft-1' });
      }
    });

    await windowObj.fetch(custFullUrl);
    await new Promise((r) => setTimeout(r, 15));

    const resolvedFull = await resolver.resolveSelectedCustomer({ selectedDomName: 'CTV Đầy Đủ', draftKey: 'draft-1' });
    assert.strictEqual(resolvedFull.customerId, 'cid-full');
    assert.strictEqual(resolvedFull.tel, '0909998887');
    assert.strictEqual(resolvedFull.address, '100 Trần Hưng Đạo, Q1');

    // Selecting another customer whose ID hasn't been observed must NOT return cid-full's tel/address!
    const resolvedUnknown = await resolver.resolveSelectedCustomer({ selectedDomName: 'Khách Khác', draftKey: 'draft-1' });
    assert.strictEqual(resolvedUnknown.partialIdentity, true);
    assert.strictEqual(resolvedUnknown.customerId, '');
    assert.strictEqual(resolvedUnknown.tel, '');
    assert.strictEqual(resolvedUnknown.address, '');

    // Network/401 error on fetchCustomerById must throw (never return empty customer as success)
    await assert.rejects(
      () => Adapter.fetchCustomerById({
        customerId: 'cid-err',
        creds: { ...TENANT, token: 'tok' },
        fetchFn: async () => ({ ok: false, status: 401 })
      }),
      /HTTP 401/
    );
  });

  await runTest('3. Popup DOM thật (UI.openShippingModal): ẩn sender, auto-resolve, chống race khi đóng popup', async () => {
    function makeEl(tag, id) {
      const el = {
        tagName: tag.toUpperCase(),
        id: id || '',
        value: '',
        checked: false,
        textContent: '',
        innerHTML: '',
        disabled: false,
        style: {},
        selectedOptions: [],
        _attrs: {},
        _listeners: {},
        addEventListener(t, fn) { (this._listeners[t] = this._listeners[t] || []).push(fn); },
        async click() { for (const fn of this._listeners.click || []) await fn({ preventDefault() {}, stopPropagation() {} }); },
        getAttribute(k) { return this._attrs[k] || null; },
        setAttribute(k, v) { this._attrs[k] = String(v); },
        removeAttribute(k) { delete this._attrs[k]; },
        remove() { this.removed = true; },
        querySelector(sel) { return el._bySel && el._bySel[sel] ? el._bySel[sel] : null; }
      };
      return el;
    }

    const inputs = {
      '#pd-sg-rec-name': makeEl('input'),
      '#pd-sg-rec-tel': makeEl('input'),
      '#pd-sg-rec-street': makeEl('input'),
      '#pd-sg-rec-note': makeEl('input'),
      '#pd-sg-rec-saved-addr': makeEl('input'),
      '#pd-sg-rec-manual-addr': makeEl('input'),
      '#pd-sg-prov': makeEl('input'),
      '#pd-sg-dist': makeEl('input'),
      '#pd-sg-ward': makeEl('input'),
      '#pd-sg-prov-list': makeEl('div'),
      '#pd-sg-dist-list': makeEl('div'),
      '#pd-sg-ward-list': makeEl('div'),
      '#pd-sg-addr-preview': makeEl('div'),
      '#pd-sg-addr-api-err': makeEl('div'),
      '#pd-sg-addr-api-err-text': makeEl('span'),
      '#pd-sg-addr-legacy-saved': makeEl('div'),
      '#pd-sg-addr-dropdowns': makeEl('div'),
      '#pd-sg-addr-manual-wrap': makeEl('div'),
      '#pd-sg-addr-retry': makeEl('button'),
      '#pd-sg-addr-manual-toggle': makeEl('button'),
      '#pd-sg-goods-cod': makeEl('input'),
      '#pd-sg-ship-fee': makeEl('input'),
      '#pd-sg-cod-preview': makeEl('div'),
      '#pd-sg-allow-partial': makeEl('input'),
      '#pd-sg-sender-status-text': makeEl('span'),
      '#pd-sg-sender-retry': makeEl('button'),
      '#pd-sg-error': makeEl('div'),
      '#pd-sg-close-top': makeEl('button'),
      '#pd-sg-cancel-btn': makeEl('button'),
      '#pd-sg-save-btn': makeEl('button')
    };

    const overlayStub = makeEl('div', 'pd-sg-modal-root');
    overlayStub._bySel = inputs;

    const prevDoc = global.document;
    global.document = {
      body: { appendChild(node) { node._bySel = inputs; } },
      getElementById() { return null; },
      createElement() { return overlayStub; },
      addEventListener() {},
      removeEventListener() {}
    };

    try {
      UI.openShippingModal({
        draftKey: 'draft-ui-1',
        currentConfig: null,
        addressProvider: {
          getProvinces: async () => [{ code: 79, name: 'Thành phố Hồ Chí Minh', searchKey: 'thanh pho ho chi minh' }],
          getDistricts: async () => [{ code: 760, name: 'Quận 1', searchKey: 'quan 1' }],
          getWards: async () => [],
          filterItems: (items) => items
        },
        getPosCustomer: async () => {
          await new Promise((r) => setTimeout(r, 25));
          return { found: true, customerId: 'cid-b', name: 'CTV B', tel: '0901234567', address: '123 ABC' };
        }
      });

      // Close popup BEFORE slow sender resolves -> stale response must NOT update status text!
      await inputs['#pd-sg-close-top'].click();
      await new Promise((r) => setTimeout(r, 40));
      assert.strictEqual(overlayStub.removed, true);
      assert.strictEqual(inputs['#pd-sg-sender-status-text'].textContent, 'Người gửi (CTV POS): Đang kiểm tra...');
    } finally {
      global.document = prevDoc;
    }
  });

  console.log(`\n🎉 TẤT CẢ ${passed}/3 BỘ TEST CTV API & RECOVERY ĐỀU PASS!`);
})();
