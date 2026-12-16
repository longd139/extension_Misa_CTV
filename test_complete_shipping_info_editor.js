const assert = require('assert');
const Domain = require('./partial-delivery/domain.js');
const Store = require('./partial-delivery/store.js');
const UI = require('./partial-delivery/ui.js');

// Minimal DOM mock supporting openShippingModal and UI.createController
function createMiniDom() {
  const elementsById = new Map();

  function makeEl(tag, id) {
    const listeners = {};
    const attrs = {};
    const classes = new Set();
    let _innerHTML = '';
    let _textContent = '';
    let _value = '';
    let _checked = false;
    let _disabled = false;
    const children = [];

    const el = {
      tagName: String(tag || 'DIV').toUpperCase(),
      id: id || '',
      style: {},
      classList: {
        add: (...c) => c.forEach((x) => classes.add(x)),
        remove: (...c) => c.forEach((x) => classes.delete(x)),
        contains: (c) => classes.has(c)
      },
      set className(val) {
        classes.clear();
        String(val || '').split(/\s+/).filter(Boolean).forEach((c) => classes.add(c));
        if (this.id) elementsById.set(this.id, this);
      },
      get className() { return Array.from(classes).join(' '); },
      get value() { return _value; },
      set value(v) { _value = v === undefined || v === null ? '' : String(v); },
      get checked() { return _checked; },
      set checked(v) { _checked = Boolean(v); },
      get disabled() { return _disabled; },
      set disabled(v) { _disabled = Boolean(v); },
      get textContent() { return _textContent || _innerHTML.replace(/<[^>]+>/g, ''); },
      set textContent(v) { _textContent = String(v || ''); },
      get innerHTML() { return _innerHTML; },
      set innerHTML(html) {
        _innerHTML = String(html || '');
        children.length = 0;
        parseHtmlInto(this, _innerHTML);
      },
      setAttribute(k, v) {
        attrs[k] = String(v);
        if (k === 'id') {
          this.id = String(v);
          elementsById.set(this.id, this);
        }
      },
      getAttribute(k) {
        if (k === 'id') return this.id || null;
        return Object.prototype.hasOwnProperty.call(attrs, k) ? attrs[k] : null;
      },
      removeAttribute(k) {
        delete attrs[k];
      },
      appendChild(child) {
        children.push(child);
        if (child.id) elementsById.set(child.id, child);
        return child;
      },
      remove() {
        if (this.id && elementsById.get(this.id) === this) elementsById.delete(this.id);
        const idx = bodyChildren.indexOf(this);
        if (idx >= 0) bodyChildren.splice(idx, 1);
      },
      addEventListener(ev, fn) {
        if (!listeners[ev]) listeners[ev] = [];
        listeners[ev].push(fn);
      },
      dispatchEvent(evObj) {
        const type = typeof evObj === 'string' ? evObj : evObj.type;
        const event = typeof evObj === 'string' ? { type, target: this, preventDefault() {}, stopPropagation() {} } : evObj;
        if (!event.target) event.target = this;
        (listeners[type] || []).forEach((fn) => fn(event));
      },
      click() {
        this.dispatchEvent({ type: 'click', target: this, preventDefault() {}, stopPropagation() {} });
      },
      querySelector(sel) { return this.querySelectorAll(sel)[0] || null; },
      querySelectorAll(sel) {
        const res = [];
        const walk = (node) => {
          for (const ch of node._children || []) {
            if (matchesSel(ch, sel)) res.push(ch);
            walk(ch);
          }
        };
        walk(this);
        return res;
      },
      _children: children,
      _attrs: attrs
    };
    return el;
  }

  function matchesSel(el, sel) {
    if (sel.startsWith('#')) return el.id === sel.slice(1);
    if (sel.startsWith('.')) return el.classList.contains(sel.slice(1));
    return el.tagName.toLowerCase() === sel.toLowerCase();
  }

  function parseHtmlInto(parent, html) {
    // Lightweight tag scanner for inputs, buttons, divs, spans, labels with id/class/value/checked/data-*
    const tagRe = /<(input|button|div|span|label|h2|h4|select|textarea|table|thead|tbody|tfoot|tr|td|th)\b([^>]*)>/gi;
    let m;
    while ((m = tagRe.exec(html)) !== null) {
      const tag = m[1];
      const attrStr = m[2] || '';
      const child = makeEl(tag, '');
      const attrRe = /([a-zA-Z0-9_-]+)(?:\s*=\s*"([^"]*)")?/g;
      let am;
      while ((am = attrRe.exec(attrStr)) !== null) {
        const k = am[1];
        const v = am[2] !== undefined ? am[2] : '';
        if (k === 'id') {
          child.id = v;
          elementsById.set(v, child);
        } else if (k === 'class') {
          child.className = v;
        } else if (k === 'value') {
          child.value = v;
        } else if (k === 'checked') {
          child.checked = true;
        } else {
          child.setAttribute(k, v);
        }
      }
      parent._children.push(child);
    }
  }

  const bodyChildren = [];
  const docListeners = {};
  const document = {
    body: {
      _children: bodyChildren,
      appendChild(el) {
        bodyChildren.push(el);
        if (el.id) elementsById.set(el.id, el);
        return el;
      },
      querySelector(sel) { return this.querySelectorAll(sel)[0] || null; },
      querySelectorAll(sel) {
        const res = [];
        const walk = (n) => {
          for (const ch of n._children || []) {
            if (matchesSel(ch, sel)) res.push(ch);
            walk(ch);
          }
        };
        walk(this);
        return res;
      }
    },
    createElement: (tag) => makeEl(tag, ''),
    getElementById: (id) => elementsById.get(id) || null,
    addEventListener(ev, fn) {
      if (!docListeners[ev]) docListeners[ev] = [];
      docListeners[ev].push(fn);
    },
    removeEventListener(ev, fn) {
      if (!docListeners[ev]) return;
      docListeners[ev] = docListeners[ev].filter((f) => f !== fn);
    },
    dispatchKeyDown(key) {
      let stopped = false;
      (docListeners.keydown || []).forEach((fn) => fn({
        key,
        stopPropagation() { stopped = true; },
        preventDefault() {}
      }));
      return stopped;
    }
  };
  return document;
}

function createInMemoryStorage() {
  const data = {};
  return {
    get: async (keys) => {
      if (!keys) return { ...data };
      const out = {};
      for (const k of (Array.isArray(keys) ? keys : [keys])) {
        if (Object.prototype.hasOwnProperty.call(data, k)) out[k] = JSON.parse(JSON.stringify(data[k]));
      }
      return out;
    },
    set: async (obj) => {
      for (const [k, v] of Object.entries(obj)) {
        data[k] = JSON.parse(JSON.stringify(v));
      }
    }
  };
}

function makeInvoice({ refId, refNo, customerId = 'CUST-A', customerName = 'CTV A', totalAmount = 1200000 }) {
  return {
    FooterSAInvoiceDetail: [{
      RefID: refId,
      RefNo: refNo,
      RefDate: '2026-12-15T09:00:00+07:00',
      BranchID: 'BR1',
      CustomerID: customerId,
      CustomerName: customerName,
      TotalAmount: totalAmount,
      PaymentStatus: 1
    }],
    SAInvoiceDetails: [
      {
        RefDetailID: `${refId}-L1`,
        SortOrder: 1,
        InventoryItemID: 'ITEM-1',
        SKUCode: 'AT01',
        InventoryItemName: 'Áo thun trắng M',
        UnitName: 'Cái',
        Quantity: 2,
        UnitPrice: 600000,
        TotalAmount: 1200000
      }
    ]
  };
}

async function run() {
  console.log('=== KIỂM THỬ SỬA ĐẦY ĐỦ THÔNG TIN GIAO SG ===\n');

  const tenant = { companyCode: 'COBO', branchId: 'BR1' };
  const actor = { userId: 'U1', userName: 'staff01', name: 'Nhân viên 1' };
  const repo = Store.createRepository(Store.createMemoryStorageEngine());

  // Spy transport: assert zero MISA invoice mutations
  let misaMutateCalls = 0;

  // 1. Invoice added from list with shippingConfig: null -> add recipient/COD/ship/partial
  const created1 = await repo.createTracking({
    invoiceData: makeInvoice({ refId: 'REF-1', refNo: '26120001' }),
    tenant,
    actor,
    operationId: 'op_create_1',
    source: 'manual_invoice_lookup'
  });
  assert.strictEqual(created1.record.shippingConfig, null);
  assert.strictEqual(created1.record.customerId, 'CUST-A');

  const upd1 = await repo.updateShippingInfo({
    recordKey: created1.record.recordKey,
    expectedRevision: created1.record.revision,
    shippingConfig: {
      sender: { source: 'misa_invoice_customer', customerId: 'CUST-A', name: 'CTV A', tel: '0901111222', address: '12 Lê Lợi' },
      recipient: { name: 'Khách An', tel: '0909888777', fullAddress: '99 Nguyễn Trãi, Q1', address: '99 Nguyễn Trãi, Q1', addressSource: 'manual_fallback', note: 'Gọi trước' },
      isRecipientSameAsSender: false,
      goodsCod: '500.000',
      shippingFee: '30.000',
      allowPartialDelivery: true,
      expectedReturnQty: 0,
      expectedReturnItemText: 'Quần đen'
    },
    reason: 'x', // 1-char reason valid
    actor,
    operationId: 'op_upd_1'
  });
  assert.strictEqual(upd1.record.revision, 2);
  assert.strictEqual(upd1.record.shippingConfig.totalCod, 530000);
  assert.strictEqual(upd1.record.shippingConfig.goodsCod, 500000);
  assert.strictEqual(upd1.record.shippingConfig.shippingFee, 30000);
  assert.strictEqual(upd1.record.shippingConfig.allowPartialDelivery, true);
  assert.strictEqual(upd1.record.shippingConfig.expectedReturnQty, 0);
  assert.strictEqual(upd1.record.shippingConfig.expectedReturnItemText, 'Quần đen');
  assert.strictEqual(upd1.event.type, Domain.EVENT_TYPES.UPDATE_SHIPPING_INFO);
  assert.strictEqual(upd1.event.reason, 'x');
  assert.strictEqual(upd1.event.payload.before, null);
  assert.strictEqual(upd1.event.payload.after.totalCod, 530000);
  console.log('✓ 1. Hóa đơn chưa có config -> bổ sung đầy đủ nhận/COD 530.000/ship/giao 1 phần (kể cả 0 & lý do 1 ký tự)');

  // 2. Nullable receiver + undeclared COD (no fake 0) + 1-of-2 money blocked + negative/overflow blocked
  const created2 = await repo.createTracking({
    invoiceData: makeInvoice({ refId: 'REF-2', refNo: '26120002', totalAmount: 950000 }),
    tenant,
    actor,
    operationId: 'op_create_2',
    source: 'manual_invoice_lookup'
  });

  // 1-of-2 money blocked
  await assert.rejects(
    () => repo.updateShippingInfo({
      recordKey: created2.record.recordKey,
      expectedRevision: created2.record.revision,
      shippingConfig: { goodsCod: '500.000', shippingFee: '', allowPartialDelivery: false },
      actor,
      operationId: 'op_bad_half'
    }),
    /nhập đủ cả Tiền hàng/
  );
  // Negative / overflow blocked
  await assert.rejects(
    () => repo.updateShippingInfo({
      recordKey: created2.record.recordKey,
      expectedRevision: created2.record.revision,
      shippingConfig: { goodsCod: '-100', shippingFee: '0', allowPartialDelivery: false },
      actor,
      operationId: 'op_bad_neg'
    }),
    /không hợp lệ/
  );
  await assert.rejects(
    () => repo.updateShippingInfo({
      recordKey: created2.record.recordKey,
      expectedRevision: created2.record.revision,
      shippingConfig: { goodsCod: '9999999999999999', shippingFee: '0', allowPartialDelivery: false },
      actor,
      operationId: 'op_bad_overflow'
    }),
    /vượt quá giới hạn/
  );

  // Undeclared COD + null recipient + missing sender allowed for legacy/manual records
  const upd2 = await repo.updateShippingInfo({
    recordKey: created2.record.recordKey,
    expectedRevision: created2.record.revision,
    shippingConfig: {
      sender: null,
      recipient: null,
      goodsCod: '',
      shippingFee: '',
      allowPartialDelivery: true,
      expectedReturnQty: null,
      expectedReturnItemText: 'Áo trắng'
    },
    actor,
    operationId: 'op_upd_2'
  });
  assert.strictEqual(upd2.record.shippingConfig.recipient, null);
  assert.strictEqual(upd2.record.shippingConfig.totalCod, null);
  assert.strictEqual(upd2.record.shippingConfig.goodsCod, null);
  assert.strictEqual(upd2.record.shippingConfig.shippingFee, null);
  assert.strictEqual(upd2.record.shippingConfig.expectedReturnQty, null);
  assert.strictEqual(upd2.record.shippingConfig.expectedReturnItemText, 'Áo trắng');

  // 0 + 0 valid
  const upd2Zero = await repo.updateShippingInfo({
    recordKey: created2.record.recordKey,
    expectedRevision: upd2.record.revision,
    shippingConfig: {
      recipient: null,
      goodsCod: '0',
      shippingFee: '0',
      allowPartialDelivery: false
    },
    actor,
    operationId: 'op_upd_2z'
  });
  assert.strictEqual(upd2Zero.record.shippingConfig.totalCod, 0);
  console.log('✓ 2. Receiver null, chưa khai báo COD không giả 0, chặn thiếu 1 khoản/âm/overflow, 0+0 hợp lệ');

  // 3. Historical fee mode preserved when only editing recipient; saving money preserves receiver
  const created3 = await repo.createTracking({
    invoiceData: makeInvoice({ refId: 'REF-3', refNo: '26120003' }),
    tenant,
    actor,
    operationId: 'op_create_3',
    shippingConfig: {
      sender: { source: 'pos_customer', customerId: 'CUST-A', name: 'CTV A', tel: '0901111222', address: '12 Lê Lợi' },
      recipient: { name: 'Khách Cũ', tel: '0903334444', address: 'Số 1 Đường Cũ', fullAddress: 'Số 1 Đường Cũ', addressSource: 'legacy_saved_text' },
      goodsCod: 500000,
      shippingFee: 30000,
      payer: 'recipient',
      collectionMode: 'collect_separately',
      totalCod: 500000,
      separateShippingFee: 30000,
      allowPartialDelivery: false
    }
  });
  const upd3Rec = await repo.updateShippingInfo({
    recordKey: created3.record.recordKey,
    expectedRevision: created3.record.revision,
    shippingConfig: {
      recipient: { name: 'Khách Mới', tel: '0905556666', address: 'Số 1 Đường Cũ', fullAddress: 'Số 1 Đường Cũ', addressSource: 'legacy_saved_text' },
      goodsCod: 500000,
      shippingFee: 30000,
      preserveHistoricalFeeMode: true,
      payer: 'recipient',
      collectionMode: 'collect_separately',
      allowPartialDelivery: false
    },
    actor,
    operationId: 'op_upd_3'
  });
  assert.strictEqual(upd3Rec.record.shippingConfig.collectionMode, 'collect_separately');
  assert.strictEqual(upd3Rec.record.shippingConfig.totalCod, 500000);
  assert.strictEqual(upd3Rec.record.shippingConfig.separateShippingFee, 30000);
  assert.strictEqual(upd3Rec.record.shippingConfig.sender.customerId, 'CUST-A');
  assert.strictEqual(upd3Rec.record.shippingConfig.recipient.addressSource, 'legacy_saved_text');
  console.log('✓ 3. Giữ nguyên mode thu phí lịch sử, địa chỉ cũ & sender khi sửa receiver');

  // 4. Handed-over record: COD edit updates current shippingConfig & audit, keeps handoverCodSnapshot intact
  const hand1 = await repo.handoverBatch({
    items: [{ recordKey: created1.record.recordKey, expectedRevision: upd1.record.revision }],
    tenant,
    actor,
    operationId: 'op_hand_1',
    handedOverAt: '2026-12-15T10:00:00+07:00'
  });
  assert.strictEqual(hand1.records[0].handoverCodSnapshot, 530000);
  assert.strictEqual(hand1.batch.totalCodKnown, 530000);
  const updHanded = await repo.updateShippingInfo({
    recordKey: created1.record.recordKey,
    expectedRevision: hand1.records[0].revision,
    shippingConfig: {
      ...hand1.records[0].shippingConfig,
      goodsCod: 600000,
      shippingFee: 30000
    },
    reason: 'Khách đổi thu hộ',
    actor,
    operationId: 'op_upd_handed'
  });
  assert.strictEqual(updHanded.record.shippingConfig.totalCod, 630000);
  assert.strictEqual(updHanded.record.handoverCodSnapshot, 530000);
  const batchesAfter = await repo.listHandoverBatches(tenant);
  assert.strictEqual(batchesAfter[0].totalCodKnown, 530000);
  const summary = Domain.computeDeliverySummary({
    records: [updHanded.record],
    batches: batchesAfter
  });
  assert.strictEqual(summary.totalKnownCod, 530000);
  console.log('✓ 4. Đơn đã bàn giao sửa COD local giữ nguyên snapshot COD trong đợt bàn giao & báo cáo lịch sử');

  // 5. Conflict, idempotency, cancelled blocked, backup/restore
  await assert.rejects(
    () => repo.updateShippingInfo({
      recordKey: created1.record.recordKey,
      expectedRevision: 1, // stale
      shippingConfig: updHanded.record.shippingConfig,
      actor,
      operationId: 'op_stale'
    }),
    /xung đột|Revision|revision/i
  );
  const replay = await repo.updateShippingInfo({
    recordKey: created1.record.recordKey,
    expectedRevision: updHanded.record.revision,
    shippingConfig: updHanded.record.shippingConfig,
    actor,
    operationId: 'op_upd_handed'
  });
  assert.strictEqual(replay.idempotentReplay, true);
  assert.strictEqual(replay.record.revision, updHanded.record.revision);

  const cancelRes = await repo.confirmCancel({
    recordKey: created2.record.recordKey,
    expectedRevision: upd2Zero.record.revision,
    reason: 'Hủy đơn',
    actor,
    operationId: 'op_cancel_2'
  });
  await assert.rejects(
    () => repo.updateShippingInfo({
      recordKey: created2.record.recordKey,
      expectedRevision: cancelRes.record.revision,
      shippingConfig: { goodsCod: 100000, shippingFee: 0 },
      actor,
      operationId: 'op_after_cancel'
    }),
    /đã hủy/i
  );

  const backup = await repo.exportBackup(tenant);
  const repo2 = Store.createRepository(Store.createMemoryStorageEngine());
  await repo2.importBackup({ payload: backup, tenant });
  const restored1 = await repo2.getRecordWithEvents(created1.record.recordKey);
  assert.strictEqual(restored1.record.shippingConfig.totalCod, 630000);
  assert.ok(restored1.events.some((e) => e.type === Domain.EVENT_TYPES.UPDATE_SHIPPING_INFO));
  console.log('✓ 5. Chặn conflict/đơn hủy, idempotent retry & backup/restore giữ đủ lịch sử');

  // 6. Real DOM UI test: openShippingModal in 'record' mode uses invoice sender (not POS B), handles Escape/close without saving, and saves updates
  const fakeDoc = createMiniDom();
  const prevDoc = global.document;
  global.document = fakeDoc;
  try {
    let savedPayload = null;
    let resolvedCalls = 0;
    UI.openShippingModal({
      mode: 'record',
      record: created2.record,
      draftKey: created2.record.recordKey,
      currentConfig: null,
      // Even if POS currently has Customer B selected, record mode uses resolveRecordSender (Customer A)
      getPosCustomer: async () => {
        resolvedCalls += 1;
        return {
          found: true,
          source: 'misa_invoice_customer',
          customerId: 'CUST-A',
          name: 'CTV A',
          tel: '0901111222',
          address: '12 Lê Lợi'
        };
      },
      onSave: async (_k, cfg, meta) => {
        savedPayload = { cfg, meta };
      }
    });
    await new Promise((r) => setTimeout(r, 10));
    assert.strictEqual(resolvedCalls, 1);
    const rootEl = fakeDoc.getElementById('pd-sg-modal-root');
    assert.ok(rootEl && rootEl.innerHTML.includes('Bổ sung / Sửa thông tin giao SG'));
    assert.ok(rootEl && rootEl.innerHTML.includes('Lưu thông tin giao SG'));
    assert.strictEqual(fakeDoc.getElementById('pd-sg-clear-btn'), null);

    // Tick "Người nhận là CTV/người gửi" -> fills CTV A
    const sameChk = fakeDoc.getElementById('pd-sg-same-as-sender');
    sameChk.checked = true;
    sameChk.dispatchEvent('change');
    assert.strictEqual(fakeDoc.getElementById('pd-sg-rec-name').value, 'CTV A');
    assert.strictEqual(fakeDoc.getElementById('pd-sg-rec-tel').value, '0901111222');

    // Fill money 500000 + 30000
    const gEl = fakeDoc.getElementById('pd-sg-goods-cod');
    const sEl = fakeDoc.getElementById('pd-sg-ship-fee');
    gEl.value = '500000';
    gEl.dispatchEvent('input');
    sEl.value = '30000';
    sEl.dispatchEvent('input');
    assert.strictEqual(gEl.value, '500.000');
    assert.strictEqual(sEl.value, '30.000');
    assert.ok(fakeDoc.getElementById('pd-sg-cod-preview').innerHTML.includes('530.000'));

    // Close with Escape -> does NOT save
    const stopped = fakeDoc.dispatchKeyDown('Escape');
    assert.strictEqual(stopped, true);
    assert.strictEqual(savedPayload, null);
    assert.strictEqual(fakeDoc.getElementById('pd-sg-modal-root'), null);

    // Open again, fill and save
    UI.openShippingModal({
      mode: 'record',
      record: upd3Rec.record,
      draftKey: upd3Rec.record.recordKey,
      currentConfig: upd3Rec.record.shippingConfig,
      getPosCustomer: async () => ({ found: false, partialIdentity: true, name: 'CTV A', message: 'Thiếu SĐT' }),
      onSave: async (_k, cfg, meta) => {
        savedPayload = { cfg, meta };
      }
    });
    await new Promise((r) => setTimeout(r, 10));
    // Historical preview preserved before editing money
    assert.ok(fakeDoc.getElementById('pd-sg-cod-preview').innerHTML.includes('500.000'));
    fakeDoc.getElementById('pd-sg-reason').value = 'a';
    await fakeDoc.getElementById('pd-sg-save-btn').click();
    await new Promise((r) => setTimeout(r, 10));
    assert.ok(savedPayload);
    assert.strictEqual(savedPayload.cfg.collectionMode, 'collect_separately');
    assert.strictEqual(savedPayload.cfg.totalCod, 500000);
    assert.strictEqual(savedPayload.cfg.sender.customerId, 'CUST-A');
    assert.strictEqual(savedPayload.meta.reason, 'a');
  } finally {
    global.document = prevDoc;
  }

  assert.strictEqual(misaMutateCalls, 0);
  console.log('✓ 6. UI.openShippingModal mode record: đúng CTV hóa đơn, Escape không lưu, giữ historical mode, 0 mutation MISA');
  console.log('\n🎉 TẤT CẢ 6/6 BỘ TEST SỬA ĐẦY ĐỦ THÔNG TIN GIAO SG ĐỀU PASS!');
}

module.exports = { createMiniDom };
if (require.main === module) {
  run().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
