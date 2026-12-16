const assert = require('assert');
const UI = require('./partial-delivery/ui.js');
const Reader = require('./content/invoice-amount.js');
const { createMiniDom } = require('./test_complete_shipping_info_editor.js');
const wait = () => new Promise(r => setTimeout(r, 5));
function totalDoc(value) {
  const label = { textContent: 'Tổng tiền', childNodes: [], closest: () => null };
  const badge = { textContent: '2', className: 'q-badge' };
  const amount = { textContent: value, className: 'total' };
  label.parentElement = { children: [label, badge, amount] };
  return { querySelectorAll: () => [label] };
}
assert.strictEqual(Reader.readFromPOS(totalDoc('1.450.000')), 1450000);
assert.strictEqual(Reader.readFromPOS(totalDoc('0')), 0);
// Actual failure: label + count in a plain left wrapper, total in the next column.
function nestedTotalDoc(price, count = '1') {
  const label = { textContent: 'Tổng tiền', childNodes: [], closest: () => null };
  const plainCount = { textContent: count, className: '' };
  const left = { children: [label, plainCount], textContent: 'Tổng tiền ' + count, className: '' };
  const amount = { textContent: price, className: 'text-weight-bold' };
  const row = { children: [left, amount] };
  label.parentElement = left; left.parentElement = row;
  return { querySelectorAll: () => [label] };
}
assert.strictEqual(Reader.readFromPOS(nestedTotalDoc('2.700.000')), 2700000);
assert.strictEqual(Reader.readFromPOS(nestedTotalDoc('1.450.000', '12')), 1450000);
assert.strictEqual(Reader.readFromPOS(nestedTotalDoc('0')), 0);
assert.strictEqual(Reader.readFromPOS(nestedTotalDoc('2700000')), 2700000);
const onlyCount = nestedTotalDoc('Chưa có tiền');
assert.throws(() => Reader.readFromPOS(onlyCount), /nhập.*thủ công/i);
assert.throws(() => Reader.readFromPOS({ querySelectorAll: () => [] }), /nhập.*thủ công/i);
console.log('PASS: labeled POS total, badge excluded, zero and missing total');
(async () => {
  const originalDoc = global.document;
  try {
    for (const amount of [1450000, 0]) {
      const doc = createMiniDom(); global.document = doc;
      let saved;
      UI.openShippingModal({ draftKey: 'd', getPosCustomer: async () => ({ found: false }),
        getInvoiceAmount: async () => amount,
        addressProvider: { getProvinces: async () => [], getDistricts: async () => [], getWards: async () => [], filterItems: x => x },
        onSave: async (_, cfg) => { saved = cfg; } });
      doc.getElementById('pd-sg-ship-fee').value = '40.000';
      const check = doc.getElementById('pd-sg-use-invoice-amount'); check.checked = true; check.dispatchEvent('change');
      await wait();
      assert.strictEqual(doc.getElementById('pd-sg-goods-cod').value, amount === 0 ? '0' : '1.450.000');
      assert.ok(doc.getElementById('pd-sg-cod-preview').innerHTML.includes(amount === 0 ? '40.000' : '1.490.000'));
      doc.getElementById('pd-sg-save-btn').click(); await wait();
      assert.strictEqual(saved.goodsCodSource, 'invoice_total');
      assert.strictEqual(saved.totalCod, amount + 40000);
    }
    console.log('PASS: checkbox fills/formats invoice total, preserves shipping, saves source and COD');
    const recordDoc = createMiniDom(); global.document = recordDoc;
    UI.openShippingModal({ mode: 'record', record: { totalAmount: 100000, latestMisaSnapshot: { totalAmount: 250000 } },
      getPosCustomer: async () => ({ found: false }),
      addressProvider: { getProvinces: async () => [], getDistricts: async () => [], getWards: async () => [], filterItems: x => x } });
    const recordCheck = recordDoc.getElementById('pd-sg-use-invoice-amount'); recordCheck.checked = true; recordCheck.dispatchEvent('change');
    await wait(); assert.strictEqual(recordDoc.getElementById('pd-sg-goods-cod').value, '250.000');
    console.log('PASS: record editor uses latest invoice snapshot, not original amount or another POS draft');
    const doc = createMiniDom(); global.document = doc;
    let resolveAmount;
    UI.openShippingModal({ draftKey: 'd', getPosCustomer: async () => ({ found: false }),
      getInvoiceAmount: () => new Promise(r => { resolveAmount = r; }),
      addressProvider: { getProvinces: async () => [], getDistricts: async () => [], getWards: async () => [], filterItems: x => x } });
    const check = doc.getElementById('pd-sg-use-invoice-amount'); check.checked = true; check.dispatchEvent('change');
    const goods = doc.getElementById('pd-sg-goods-cod'); goods.value = '60000'; goods.dispatchEvent('input');
    resolveAmount(1450000); await wait();
    assert.strictEqual(goods.value, '60.000'); assert.strictEqual(check.checked, false);
    console.log('PASS: manual edit cancels stale auto-fill');
    const failDoc = createMiniDom(); global.document = failDoc;
    UI.openShippingModal({ draftKey: 'd', getPosCustomer: async () => ({ found: false }),
      getInvoiceAmount: () => { throw new Error('Không đọc được hóa đơn'); },
      addressProvider: { getProvinces: async () => [], getDistricts: async () => [], getWards: async () => [], filterItems: x => x } });
    failDoc.getElementById('pd-sg-goods-cod').value = '120.000';
    const badCheck = failDoc.getElementById('pd-sg-use-invoice-amount'); badCheck.checked = true; badCheck.dispatchEvent('change');
    await wait(); assert.strictEqual(badCheck.checked, false);
    assert.strictEqual(failDoc.getElementById('pd-sg-goods-cod').value, '120.000');
    console.log('PASS: failed read keeps typed amount and allows manual input');
  } finally { global.document = originalDoc; }
})().catch(e => { console.error(e); process.exitCode = 1; });
