// test_giao_sg.js
// Tests for "Giao SG" upgrade + P1/P2 auto-capture review fixes calling real production modules.

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const Domain = require('./partial-delivery/domain.js');
const Store = require('./partial-delivery/store.js');
const Adapter = require('./partial-delivery/misa-adapter.js');

const TENANT = { companyCode: 'cobedenim', branchId: 'branch-sg-01' };
const ACTOR = { name: 'Nhân viên SG', userId: 'u-sg', source: 'misa_session' };
const SAVE_SYNC_URL = 'https://cobedenim.mshopkeeper.vn/salecloud/uploadg1/SAInvoice/save-sync';

function makeInvoice({ refId, refNo, qty = 2 }) {
  return {
    FooterSAInvoiceDetail: [
      { RefID: refId, RefNo: refNo, RefDate: '2026-12-14T10:00:00', BranchID: TENANT.branchId, CustomerName: 'CTV Test', TotalAmount: 500000 }
    ],
    SAInvoiceDetails: [
      { RefDetailID: `${refId}-d1`, RefID: refId, SKUCode: 'AO-SG-DE-L', InventoryItemName: 'Áo SG (Đen/L)', Quantity: qty, UnitPrice: 250000, TotalAmount: 500000 }
    ]
  };
}

function makeShippingConfig(overrides = {}) {
  return {
    sender: { source: 'pos_customer', customerId: 'c-1', name: 'CTV Ngọc Lý', tel: '0901234567', address: '123 Lê Lợi' },
    recipient: {
      name: 'Chị Lan',
      tel: '0987654321',
      provinceCode: 79,
      provinceName: 'Thành phố Hồ Chí Minh',
      districtCode: 760,
      districtName: 'Quận 1',
      wardCode: 26734,
      wardName: 'Phường Bến Nghé',
      streetAddress: '456 Nguyễn Huệ',
      addressSource: 'legacy_v1_api',
      note: 'Giao giờ HC'
    },
    goodsCod: '500.000',
    shippingFee: '30.000',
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
  console.log('=== KIỂM THỬ NÂNG CẤP GIAO SG & SỬA LỖI AUTO-CAPTURE ===\n');

  await runTest('1. Lý do tối thiểu 1 ký tự ("." và "a" hợp lệ; "" và "   " bị từ chối)', async () => {
    assert.strictEqual(Domain.assertValidReason('.'), '.');
    assert.strictEqual(Domain.assertValidReason(' a '), 'a');
    assert.throws(() => Domain.assertValidReason(''), /tối thiểu 1 ký tự/);
    assert.throws(() => Domain.assertValidReason('   '), /tối thiểu 1 ký tự/);

    const repo = Store.createRepository(Store.createMemoryStorageEngine());
    const c = await repo.createTracking({ invoiceData: makeInvoice({ refId: 'r-dot', refNo: 'HD-DOT' }), tenant: TENANT, actor: ACTOR, operationId: 'c-dot' });
    const cancelled = await repo.confirmCancel({ recordKey: c.record.recordKey, expectedRevision: 1, source: 'manual_staff_confirm', reason: '.', actor: ACTOR, operationId: 'can-dot' });
    assert.strictEqual(cancelled.record.cancelReason, '.');
    await assert.rejects(
      () => repo.confirmGoodsCustody({ recordKey: c.record.recordKey, expectedRevision: 2, custody: Domain.GOODS_CUSTODY.NOT_DISPATCHED_AT_SHOP, archive: true, reason: 'a', actor: ACTOR, operationId: 'cus-a' }),
      /Hóa đơn đã hủy, chỉ xem lịch sử/
    );
    const c2 = await repo.createTracking({ invoiceData: makeInvoice({ refId: 'r-a', refNo: 'HD-A' }), tenant: TENANT, actor: ACTOR, operationId: 'c-a' });
    const cancelled2 = await repo.confirmCancel({ recordKey: c2.record.recordKey, expectedRevision: 1, source: 'manual_staff_confirm', reason: 'a', actor: ACTOR, operationId: 'can-a' });
    assert.strictEqual(cancelled2.record.cancelReason, 'a');
  });

  await runTest('2. Badge menuBadgeCount: 4 active -> hủy 1 còn 3 -> hủy hết còn 0; đơn hủy kết thúc không tạo cảnh báo đối soát', async () => {
    const repo = Store.createRepository(Store.createMemoryStorageEngine());
    const keys = [];
    for (let i = 1; i <= 4; i++) {
      const c = await repo.createTracking({ invoiceData: makeInvoice({ refId: `r-b${i}`, refNo: `HD-B${i}` }), tenant: TENANT, actor: ACTOR, operationId: `cb-${i}` });
      keys.push(c.record.recordKey);
    }
    let counts = Domain.computeFilterCounts(await repo.listRecords(TENANT));
    assert.strictEqual(counts.menuBadgeCount, 4);

    // Cancel 1 -> menuBadgeCount = 3, cancelledWithPendingGoodsCount = 0 (terminal!)
    await repo.confirmCancel({ recordKey: keys[0], expectedRevision: 1, source: 'misa_auto_response', reason: '.', actor: ACTOR, operationId: 'can-1' });
    counts = Domain.computeFilterCounts(await repo.listRecords(TENANT));
    assert.strictEqual(counts.menuBadgeCount, 3);
    assert.strictEqual(counts.cancelledWithPendingGoodsCount, 0);

    // Cancel remaining 3 -> menuBadgeCount = 0
    for (let i = 1; i < 4; i++) {
      await repo.confirmCancel({ recordKey: keys[i], expectedRevision: 1, source: 'misa_auto_response', reason: '.', actor: ACTOR, operationId: `can-${i + 1}` });
    }
    counts = Domain.computeFilterCounts(await repo.listRecords(TENANT));
    assert.strictEqual(counts.menuBadgeCount, 0);
    assert.strictEqual(counts.cancelledWithPendingGoodsCount, 0);
  });

  await runTest('3. Tính phí ship & COD chính xác (30.000 = 30000, cộng COD vs thu riêng vs shop chịu)', async () => {
    assert.strictEqual(Domain.parseVndAmount('30.000'), 30000);
    assert.strictEqual(Domain.parseVndAmount('500,000'), 500000);

    const t1 = Domain.computeShippingTotals({ goodsCod: '500.000', shippingFee: '30.000', payer: 'recipient', collectionMode: 'add_to_cod' });
    assert.strictEqual(t1.totalCod, 530000);
    assert.strictEqual(t1.separateShippingFee, 0);

    const t2 = Domain.computeShippingTotals({ goodsCod: 500000, shippingFee: 30000, payer: 'recipient', collectionMode: 'collect_separately' });
    assert.strictEqual(t2.totalCod, 500000);
    assert.strictEqual(t2.separateShippingFee, 30000);

    const t3 = Domain.computeShippingTotals({ goodsCod: 500000, shippingFee: 30000, payer: 'sender_shop', collectionMode: 'add_to_cod' });
    assert.strictEqual(t3.totalCod, 500000);
    assert.strictEqual(t3.separateShippingFee, 0);

    const t4 = Domain.computeShippingTotals({ goodsCod: 0, shippingFee: 30000, payer: 'sender_shop', collectionMode: 'add_to_cod' });
    assert.strictEqual(t4.totalCod, 0);

    // Unticked checkbox (false / omitted) defaults allowPartialDelivery to false and succeeds
    const okDefault = Domain.validateShippingConfig(makeShippingConfig({ allowPartialDelivery: undefined }));
    assert.strictEqual(okDefault.valid, true);
    assert.strictEqual(okDefault.normalizedConfig.allowPartialDelivery, false);
  });

  await runTest('4. P2 fix: fetch(new URL(...)) trong content/injected.js bắt được save-sync', async () => {
    const messageHandlers = [];
    class FakeResponse {
      constructor(text) { this._t = text; this.status = 200; this.ok = true; }
      clone() { return new FakeResponse(this._t); }
      async text() { return this._t; }
      async json() { return JSON.parse(this._t); }
    }
    const windowObj = {
      location: { origin: 'https://cobedenim.mshopkeeper.vn', hostname: 'cobedenim.mshopkeeper.vn' },
      fetch: async () => new FakeResponse(JSON.stringify({ Code: 200, Data: { RefNo: '2612050777' }, Success: true })),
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

    const seen = [];
    windowObj.addEventListener('message', (ev) => {
      if (ev.data && ev.data.type && ev.data.type.startsWith('__PD_SAVE_SYNC_')) seen.push(ev.data.type);
    });

    await windowObj.fetch(new URL(SAVE_SYNC_URL), {
      method: 'POST',
      body: JSON.stringify({
        UploadData: JSON.stringify([{ RefID: 'ref-url-1', BranchID: TENANT.branchId, EditMode: 1, RefType: 550, SAInvoiceDetails: [{ RefDetailID: 'd1', SKUCode: 'A-L', Quantity: 1 }] }]),
        CompanyCode: TENANT.companyCode,
        BranchID: TENANT.branchId
      })
    });
    await new Promise((r) => setTimeout(r, 20));
    assert.deepStrictEqual(seen, ['__PD_SAVE_SYNC_REQUEST__', '__PD_SAVE_SYNC_RESPONSE__']);
  });

  await runTest('5. P1 fixes: networkError giữ pending MISA_UNCERTAIN_RESULT; allowPartialDelivery=false vẫn capture; 2 giỏ khác địa chỉ không nhầm', async () => {
    const repo = Store.createRepository(Store.createMemoryStorageEngine());
    const tm = Adapter.createDraftToggleManager();

    // Draft A: allowPartialDelivery = false, address A
    tm.setShippingConfig('draft-A', makeShippingConfig({
      recipient: { name: 'Khách A', tel: '0901111111', address: 'Địa chỉ A', addressSource: 'legacy_saved_text', note: '' },
      allowPartialDelivery: false
    }));
    // Draft B: allowPartialDelivery = true, address B
    tm.setShippingConfig('draft-B', makeShippingConfig({
      recipient: { name: 'Khách B', tel: '0902222222', address: 'Địa chỉ B', addressSource: 'legacy_saved_text', note: '' },
      allowPartialDelivery: true
    }));

    const ctrl = Adapter.createAutoCaptureController({
      toggleManager: tm,
      savePendingIntent: (i) => repo.savePendingIntent(i),
      deletePendingIntent: (id) => repo.deletePendingIntent(id),
      fetchInvoiceDetail: async (refId) => makeInvoice({ refId, refNo: refId === 'ref-A' ? 'HD-A' : 'HD-B' }),
      createTrackingRecord: (p) => repo.createTracking(p),
      getCurrentTenant: () => TENANT,
      getCurrentActor: () => ACTOR,
      retryDelaysMs: [0]
    });

    // Send request from draft-A, then switch active draft to draft-B before response!
    ctrl.handleSaveSyncRequest({
      requestId: 'req-A',
      activeDraftKey: 'draft-A',
      companyCode: TENANT.companyCode,
      branchId: TENANT.branchId,
      isBatch: false,
      invoices: [{ refId: 'ref-A', branchId: TENANT.branchId, operationKind: 'create_or_upsert' }]
    });
    await ctrl.handleSaveSyncResponse({ requestId: 'req-A', httpOk: true, Code: 200, Success: true, Data: { RefNo: 'HD-A' } });

    const recA = (await repo.listRecords(TENANT)).find((r) => r.refId === 'ref-A');
    assert.ok(recA && recA.shippingConfig);
    assert.strictEqual(recA.shippingConfig.recipient.address, 'Địa chỉ A');
    assert.strictEqual(recA.shippingConfig.allowPartialDelivery, false);
    assert.strictEqual(tm.getState('draft-A').enabled, false);
    assert.strictEqual(tm.getState('draft-B').enabled, true); // Draft B untouched!

    // Network error on draft-B must keep pending intent as MISA_UNCERTAIN_RESULT!
    ctrl.handleSaveSyncRequest({
      requestId: 'req-B-net',
      activeDraftKey: 'draft-B',
      companyCode: TENANT.companyCode,
      branchId: TENANT.branchId,
      isBatch: false,
      invoices: [{ refId: 'ref-B', branchId: TENANT.branchId, operationKind: 'create_or_upsert' }]
    });
    const netRes = await ctrl.handleSaveSyncResponse({ requestId: 'req-B-net', networkError: true, errorMessage: 'Failed to fetch' });
    assert.strictEqual(netRes.outcome, 'MISA_UNCERTAIN_RESULT');
    const intents = await repo.getPendingIntents(TENANT);
    assert.strictEqual(intents.length, 1);
    assert.strictEqual(intents[0].status, 'MISA_UNCERTAIN_RESULT');
    assert.strictEqual(intents[0].refId, 'ref-B');
    assert.strictEqual(intents[0].shippingConfig.recipient.address, 'Địa chỉ B');
  });

  console.log(`\n🎉 TẤT CẢ ${passed}/5 BỘ TEST GIAO SG ĐỀU PASS!`);
})();
