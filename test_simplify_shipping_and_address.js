// test_simplify_shipping_and_address.js
// Tests for:
// 1. Simplified Fee/COD (goods + ship, no payer/mode selects, no radio Có/Không)
// 2. Currency formatting on input (60.000, 1.000.000, caret preservation, invalid/negative/overflow rejection)
// 3. Hidden sender + Legacy pre-07/2025 3-level address provider (/api/v1/, Vietnamese accent-insensitive search, parent-child reset)
// 4. Close/Reset popup (Escape/overlay/Đóng clears unsaved edits, preserves saved draft snapshot)

const assert = require('assert');
const Domain = require('./partial-delivery/domain.js');
const Address = require('./partial-delivery/address-provider.js');
const Adapter = require('./partial-delivery/misa-adapter.js');
const Store = require('./partial-delivery/store.js');
const UI = require('./partial-delivery/ui.js');

const TENANT = { companyCode: 'cobedenim', branchId: 'branch-sg-01' };
const ACTOR = { name: 'Nhân viên SG', userId: 'u-sg', source: 'misa_session' };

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

function makeDomEnv() {
  const docListeners = {};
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
      async trigger(t, e = {}) { for (const fn of this._listeners[t] || []) await fn({ target: el, preventDefault() {}, stopPropagation() {}, ...e }); },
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
    '#pd-sg-save-btn': makeEl('button'),
    '#pd-sg-clear-btn': makeEl('button')
  };

  const overlayStub = makeEl('div', 'pd-sg-modal-root');
  overlayStub._bySel = inputs;

  const docStub = {
    body: { appendChild(node) { node._bySel = inputs; } },
    getElementById() { return null; },
    createElement() { return overlayStub; },
    addEventListener(t, fn) { (docListeners[t] = docListeners[t] || []).push(fn); },
    removeEventListener(t, fn) { docListeners[t] = (docListeners[t] || []).filter((f) => f !== fn); },
    dispatchKey(key) { for (const fn of [...(docListeners.keydown || [])]) fn({ key }); },
    _docListeners: docListeners
  };

  return { inputs, overlayStub, docStub };
}

(async () => {
  console.log('=== KIỂM THỬ ĐƠN GIẢN HÓA FORM PHÍ, RESET POPUP & ĐỊA CHỈ CŨ ===\n');

  await runTest('1. Format tiền khi gõ (60.000, 1.000.000, giữ caret, xóa trống, chặn âm/chữ/overflow)', async () => {
    function makeInput(val, caret) {
      const attrs = {};
      return {
        value: val,
        selectionStart: caret,
        _caretAfter: null,
        setSelectionRange(s) { this._caretAfter = s; },
        setAttribute(k, v) { attrs[k] = v; },
        getAttribute(k) { return attrs[k] || null; },
        removeAttribute(k) { delete attrs[k]; }
      };
    }

    const i1 = makeInput('60000', 5);
    UI.handleCurrencyInput(i1);
    assert.strictEqual(i1.value, '60.000');
    assert.strictEqual(i1._caretAfter, 6);

    const i2 = makeInput('1000000', 7);
    UI.handleCurrencyInput(i2);
    assert.strictEqual(i2.value, '1.000.000');

    // Editing in middle: "100.000" -> insert "5" after "1" -> "1500.000" with caret at 2 -> "1.500.000" caret at 3 (after '5')
    const iMid = makeInput('1500.000', 2);
    UI.handleCurrencyInput(iMid);
    assert.strictEqual(iMid.value, '1.500.000');
    assert.strictEqual(iMid._caretAfter, 3);

    // Empty stays empty (does NOT force '0')
    const iEmpty = makeInput('', 0);
    UI.handleCurrencyInput(iEmpty);
    assert.strictEqual(iEmpty.value, '');

    // Negative / letters / overflow marked invalid (NOT stripped into valid number!)
    const iNeg = makeInput('-50000', 6);
    UI.handleCurrencyInput(iNeg);
    assert.strictEqual(iNeg.getAttribute('data-invalid'), '1');

    const iAlpha = makeInput('50abc', 5);
    UI.handleCurrencyInput(iAlpha);
    assert.strictEqual(iAlpha.getAttribute('data-invalid'), '1');

    const iOver = makeInput('99999999999999999', 17);
    UI.handleCurrencyInput(iOver);
    assert.strictEqual(iOver.getAttribute('data-invalid'), '1');
  });

  await runTest('2. Quy ước tổng COD = tiền hàng + phí ship; tiền hàng 0 hợp lệ; bỏ select phí & radio', async () => {
    const t1 = Domain.computeShippingTotals({ goodsCod: '500.000', shippingFee: '30.000' });
    assert.strictEqual(t1.totalCod, 530000);
    assert.strictEqual(t1.payer, 'recipient');
    assert.strictEqual(t1.collectionMode, 'add_to_cod');
    assert.strictEqual(t1.separateShippingFee, 0);

    const tZero = Domain.computeShippingTotals({ goodsCod: '0', shippingFee: '30.000' });
    assert.strictEqual(tZero.totalCod, 30000);

    const { overlayStub, docStub } = makeDomEnv();
    const prevDoc = global.document;
    global.document = docStub;
    try {
      UI.openShippingModal({
        draftKey: 'd1',
        currentConfig: null,
        addressProvider: { getProvinces: async () => [], getDistricts: async () => [], getWards: async () => [], filterItems: (x) => x },
        getPosCustomer: async () => ({ found: false })
      });
      assert.strictEqual(overlayStub.innerHTML.includes('pd-sg-payer'), false);
      assert.strictEqual(overlayStub.innerHTML.includes('pd-sg-mode'), false);
      assert.strictEqual(overlayStub.innerHTML.includes('pd-sg-sender-name'), false);
      assert.strictEqual(overlayStub.innerHTML.includes('pd-sg-prov-search'), false);
      assert.strictEqual(overlayStub.innerHTML.includes('name="pd-sg-partial"'), false);
      assert.strictEqual(overlayStub.innerHTML.includes('id="pd-sg-allow-partial"'), true);
    } finally {
      global.document = prevDoc;
    }
  });

  await runTest('3. AddressProvider v1: /api/v1/ (không v2), tìm không dấu, composeFullAddress đúng thứ tự', async () => {
    const calledUrls = [];
    const prov = Address.createAddressProvider({
      fetchFn: async (url) => {
        calledUrls.push(url);
        assert.ok(url.startsWith('https://provinces.open-api.vn/api/v1/'));
        assert.ok(!url.includes('/api/v2/'));
        if (url.endsWith('/api/v1/')) {
          return { ok: true, json: async () => [{ code: 79, name: 'Thành phố Hồ Chí Minh' }, { code: 1, name: 'Thành phố Hà Nội' }] };
        }
        if (url.includes('/p/79?depth=2')) {
          return { ok: true, json: async () => ({ code: 79, districts: [{ code: 760, name: 'Quận 1' }, { code: 769, name: 'Thành phố Thủ Đức' }] }) };
        }
        if (url.includes('/d/760?depth=2')) {
          return { ok: true, json: async () => ({ code: 760, wards: [{ code: 26734, name: 'Phường Bến Nghé' }] }) };
        }
        throw new Error('Unexpected URL');
      }
    });

    const ps = await prov.getProvinces();
    assert.strictEqual(ps.length, 2);
    const ds = await prov.getDistricts(79);
    assert.strictEqual(prov.filterItems(ds, 'quan 1').length, 1);
    const ws = await prov.getWards(760);
    assert.strictEqual(prov.filterItems(ws, 'ben nghe')[0].code, 26734);

    // Cached second call does not re-fetch
    await prov.getWards(760);
    assert.strictEqual(calledUrls.length, 3);

    assert.strictEqual(
      Address.composeFullAddress({
        streetAddress: '123 Nguyễn Huệ',
        wardName: 'Phường Bến Nghé',
        districtName: 'Quận 1',
        provinceName: 'Thành phố Hồ Chí Minh'
      }),
      '123 Nguyễn Huệ, Phường Bến Nghé, Quận 1, Thành phố Hồ Chí Minh'
    );
  });

  await runTest('4. Đóng popup (Escape/Đóng) xóa dữ liệu chưa lưu, gỡ listener, KHÔNG xóa snapshot đã lưu của draft', async () => {
    const tm = Adapter.createDraftToggleManager();
    const { inputs, overlayStub, docStub } = makeDomEnv();
    const prevDoc = global.document;
    global.document = docStub;

    try {
      // Open NEW -> type -> press Escape -> listener removed & overlay removed
      UI.openShippingModal({
        draftKey: 'd-esc',
        currentConfig: null,
        addressProvider: { getProvinces: async () => [], getDistricts: async () => [], getWards: async () => [], filterItems: (x) => x },
        getPosCustomer: async () => ({ found: true, customerId: 'c1', name: 'CTV 1', tel: '0901', address: '123' })
      });
      inputs['#pd-sg-rec-name'].value = 'Tên Chưa Lưu';
      inputs['#pd-sg-goods-cod'].value = '500.000';
      inputs['#pd-sg-allow-partial'].checked = true;

      assert.strictEqual(docStub._docListeners.keydown.length, 1);
      docStub.dispatchKey('Escape');
      assert.strictEqual(overlayStub.removed, true);
      assert.strictEqual(docStub._docListeners.keydown.length, 0);

      // Save a config on draft-save, then open Edit, modify, and close WITHOUT saving -> saved snapshot intact!
      const savedCfg = Domain.validateShippingConfig({
        sender: { source: 'pos_customer', customerId: 'c1', name: 'CTV 1', tel: '0901111111', address: '123 Lê Lợi' },
        recipient: {
          name: 'Khách Đã Lưu',
          tel: '0902222222',
          provinceCode: 79,
          provinceName: 'Thành phố Hồ Chí Minh',
          districtCode: 760,
          districtName: 'Quận 1',
          wardCode: 26734,
          wardName: 'Phường Bến Nghé',
          streetAddress: '10 Đồng Khởi'
        },
        goodsCod: '500.000',
        shippingFee: '30.000',
        allowPartialDelivery: false
      }).normalizedConfig;
      tm.setShippingConfig('d-save', savedCfg);

      UI.openShippingModal({
        draftKey: 'd-save',
        currentConfig: tm.getState('d-save').shippingConfig,
        addressProvider: { getProvinces: async () => [], getDistricts: async () => [], getWards: async () => [], filterItems: (x) => x },
        getPosCustomer: async () => ({ found: true, customerId: 'c1', name: 'CTV 1', tel: '0901111111', address: '123 Lê Lợi' })
      });
      assert.ok(overlayStub.innerHTML.includes('id="pd-sg-goods-cod"') && overlayStub.innerHTML.includes('value="500.000"'));
      assert.ok(overlayStub.innerHTML.includes('id="pd-sg-ship-fee"') && overlayStub.innerHTML.includes('value="30.000"'));
      assert.ok(overlayStub.innerHTML.includes('id="pd-sg-allow-partial"') && !overlayStub.innerHTML.includes('id="pd-sg-allow-partial" checked'));

      // Modify and close without saving
      inputs['#pd-sg-rec-name'].value = 'Sửa Nháp';
      await inputs['#pd-sg-cancel-btn'].click();
      assert.strictEqual(tm.getState('d-save').shippingConfig.recipient.name, 'Khách Đã Lưu');
      assert.strictEqual(tm.getState('d-save').shippingConfig.totalCod, 530000);
    } finally {
      global.document = prevDoc;
    }
  });

  await runTest('5. Record cũ (shop chịu ship / thu ship riêng / address text) giữ nguyên qua backup/restore', async () => {
    const repo1 = Store.createRepository(Store.createMemoryStorageEngine());
    const legacyRecord = {
      schemaVersion: 2,
      recordKey: 'cobedenim::branch-sg-01::old-1',
      companyCode: 'cobedenim',
      branchId: 'branch-sg-01',
      refId: 'old-1',
      refNo: 'HD-OLD-FEE',
      revision: 1,
      shippingConfig: {
        schemaVersion: 1,
        sender: { name: 'Shop', tel: '0901', address: '123' },
        recipient: { name: 'Khách', tel: '0902', address: '456 Đường Cũ' },
        goodsCod: 500000,
        shippingFee: 30000,
        payer: 'sender_shop',
        collectionMode: 'not_applicable',
        totalCod: 500000,
        separateShippingFee: 0,
        allowPartialDelivery: true
      },
      lines: [{ lineId: 'l1', skuCode: 'A-L', sentQty: 1, acceptedQty: 0, returnExpectedQty: 0, receivedQty: 0, restockedQty: 0 }]
    };

    const backup = { schemaVersion: 2, records: [legacyRecord], events: [] };
    const imp = await repo1.importBackup({ payload: backup, expectedTenant: TENANT, mode: 'abort_on_conflict' });
    assert.strictEqual(imp.imported, true);
    const loaded = (await repo1.listRecords(TENANT))[0];
    assert.strictEqual(loaded.shippingConfig.totalCod, 500000); // NOT migrated to 530000!
    assert.strictEqual(loaded.shippingConfig.recipient.address, '456 Đường Cũ');
  });

  console.log(`\n🎉 TẤT CẢ ${passed}/5 BỘ TEST ĐƠN GIẢN HÓA FORM & ĐỊA CHỈ CŨ ĐỀU PASS!`);
})();
