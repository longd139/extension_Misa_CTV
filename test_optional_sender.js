const assert = require('assert');
const Domain = require('./partial-delivery/domain.js');
const Adapter = require('./partial-delivery/misa-adapter.js');
const Store = require('./partial-delivery/store.js');
const UI = require('./partial-delivery/ui.js');
const { createMiniDom } = require('./test_complete_shipping_info_editor.js');
const base = { recipient: null, goodsCod: 60000, shippingFee: 0, allowPartialDelivery: false };
const delay = () => new Promise(r => setTimeout(r, 10));
(async () => {
  for (const sender of [null, undefined, {}, { name: null, tel: null, address: null },
    { name: 'CTV thiếu số', customerId: 'customer-a' }, { tel: '0900000000' },
    { address: 'Địa chỉ gửi' }, { name: 'Tên trên POS', customerId: '' }]) {
    const validation = Domain.validateShippingConfig({ ...base, sender });
    assert.strictEqual(validation.valid, true, JSON.stringify(validation));
    assert.strictEqual(validation.normalizedConfig.totalCod, 60000);
    if (!sender || !Object.values(sender).some(Boolean)) assert.strictEqual(validation.normalizedConfig.sender, null);
    const tm = Adapter.createDraftToggleManager();
    tm.setShippingConfig('draft', { ...base, sender });
    assert.strictEqual(tm.getState('draft').enabled, true);
  }
  assert.strictEqual(Domain.validateShippingConfig({ ...base, sender: null, goodsCod: -1 }).valid, false);
  console.log('PASS: sender null/partial accepted by domain and draft; money validation preserved');

  const tenant = { companyCode: 'cobedenim', branchId: 'branch-test' };
  const repo = Store.createRepository(Store.createMemoryStorageEngine());
  const created = await repo.createTracking({ tenant, actor: { name: 'Shop' }, operationId: 'optional-sender',
    invoiceData: { FooterSAInvoiceDetail: [{ RefID: 'invoice-test', RefNo: 'HD-TEST', BranchID: tenant.branchId }],
      SAInvoiceDetails: [{ RefDetailID: 'line-test', SKUCode: 'SHIRT-M', Quantity: 1 }] },
    shippingConfig: Domain.validateShippingConfig({ ...base, sender: null }).normalizedConfig });
  assert.strictEqual(created.record.shippingConfig.sender, null);
  const backup = await repo.exportBackup(tenant);
  const restoredRepo = Store.createRepository(Store.createMemoryStorageEngine());
  await restoredRepo.importBackup({ payload: backup, tenant });
  assert.strictEqual((await restoredRepo.getRecordWithEvents(created.record.recordKey)).record.shippingConfig.sender, null);
  console.log('PASS: record and backup/restore preserve null sender');

  const originalDoc = global.document;
  try {
    const cases = [
      { title: 'no selected customer', read: async () => ({ found: false }), expected: null },
      { title: 'missing phone/address', read: async () => ({ found: true, customerId: 'c', name: 'CTV' }), expected: 'CTV' },
      { title: 'unknown customer ID', read: async () => ({ found: true, partialIdentity: true, name: 'Tên POS' }), expected: 'Tên POS' },
      { title: 'customer API error', read: async () => { throw new Error('401'); }, expected: null },
      { title: 'customer still loading', read: () => new Promise(() => {}), expected: null }
    ];
    for (const c of cases) {
      const doc = createMiniDom(); global.document = doc;
      let saved = null;
      UI.openShippingModal({ draftKey: 'draft', currentConfig: null, getPosCustomer: c.read,
        addressProvider: { getProvinces: async () => [], getDistricts: async () => [], getWards: async () => [], filterItems: x => x },
        onSave: async (_, cfg) => { saved = cfg; } });
      await delay();
      doc.getElementById('pd-sg-goods-cod').value = '60.000';
      doc.getElementById('pd-sg-ship-fee').value = '0';
      doc.getElementById('pd-sg-save-btn').dispatchEvent('click');
      await delay();
      assert.ok(saved, c.title + ': must save without sender');
      assert.strictEqual(saved.totalCod, 60000);
      if (c.expected === null) assert.strictEqual(saved.sender, null);
      else assert.strictEqual(saved.sender.name, c.expected);
      assert.strictEqual(doc.getElementById('pd-sg-modal-root'), null, c.title + ': closes after save');
    }
    console.log('PASS: production popup saves without sender, missing fields, API failure or pending lookup');

    const doc = createMiniDom(); global.document = doc;
    let saved = null;
    UI.openShippingModal({ draftKey: 'copy', getPosCustomer: async () => ({ found: true, name: 'Sếp', partialIdentity: true }),
      addressProvider: { getProvinces: async () => [], getDistricts: async () => [], getWards: async () => [], filterItems: x => x },
      onSave: async (_, cfg) => { saved = cfg; } });
    await delay();
    const same = doc.getElementById('pd-sg-same-as-sender'); same.checked = true; same.dispatchEvent('change');
    assert.strictEqual(doc.getElementById('pd-sg-rec-name').value, 'Sếp');
    assert.strictEqual(doc.getElementById('pd-sg-rec-tel').value, '');
    doc.getElementById('pd-sg-goods-cod').value = '0'; doc.getElementById('pd-sg-ship-fee').value = '0';
    doc.getElementById('pd-sg-save-btn').dispatchEvent('click'); await delay();
    assert.ok(saved); assert.strictEqual(saved.isRecipientSameAsSender, true);
    assert.strictEqual(saved.recipient.name, 'Sếp');
    console.log('PASS: optional sender fields can copy partial receiver without inventing a customer ID');
  } finally { global.document = originalDoc; }
})().catch(err => { console.error(err); process.exitCode = 1; });
