const assert = require('assert');
const Domain = require('./partial-delivery/domain.js');
const Store = require('./partial-delivery/store.js');
const UI = require('./partial-delivery/ui.js');

const TENANT = { companyCode: 'cobedenim', branchId: 'branch-wh-01' };
const ACTOR = { name: 'NHANVIEN01', userId: 'u1', source: 'manual_input' };

function makeInvoice({ refId, refNo, qty = 1, customerName = 'CTV Lan' }) {
  return {
    FooterSAInvoiceDetail: [{ RefID: refId, RefNo: refNo, BranchID: TENANT.branchId, TotalAmount: 300000 }],
    SAInvoiceDetails: [
      { RefDetailID: `${refId}-l1`, RefID: refId, SKUCode: 'SP01-DE-L', ItemName: 'Áo thun', Quantity: qty, UnitPrice: 300000, Amount: 300000 * qty }
    ],
    CustomerName: customerName
  };
}

function makeDomEnv() {
  const createdElements = [];
  const listeners = new Map();
  function makeEl(tag) {
    const el = {
      tagName: String(tag || 'DIV').toUpperCase(),
      id: '',
      className: '',
      style: {},
      textContent: '',
      _innerHTML: '',
      children: [],
      parentNode: null,
      _listeners: new Map(),
      appendChild(c) {
        c.parentNode = this;
        this.children.push(c);
      },
      removeChild(c) {
        c.parentNode = null;
        this.children = this.children.filter((x) => x !== c);
      },
      remove() {
        if (this.parentNode) this.parentNode.removeChild(this);
      },
      addEventListener(ev, fn) {
        if (!this._listeners.has(ev)) this._listeners.set(ev, []);
        this._listeners.get(ev).push(fn);
      },
      dispatch(ev, payload) {
        for (const fn of this._listeners.get(ev) || []) {
          fn(payload || { target: this });
        }
      },
      querySelector(sel) {
        return this.querySelectorAll(sel)[0] || null;
      },
      querySelectorAll(sel) {
        // Lightweight selector matcher for our UI test assertions and handlers
        const html = this._innerHTML || '';
        const matches = [];
        if (sel.startsWith('#')) {
          const id = sel.slice(1);
          if (html.includes(`id="${id}"`)) {
            if (!this._virtualById) this._virtualById = new Map();
            if (!this._virtualById.has(id)) {
              const v = makeEl('BUTTON');
              v.id = id;
              this._virtualById.set(id, v);
            }
            return [this._virtualById.get(id)];
          }
          return [];
        }
        if (sel.startsWith('.')) {
          const cls = sel.slice(1);
          const re = new RegExp(`class="[^"]*\\b${cls}\\b[^"]*"[^>]*>`, 'g');
          let m;
          const cacheKey = `cls:${cls}`;
          if (!this._virtualBySel) this._virtualBySel = new Map();
          const prev = this._virtualBySel.get(cacheKey);
          if (prev && prev.html === html) return prev.items;
          while ((m = re.exec(html)) !== null) {
            const tagChunk = m[0];
            const v = makeEl('INPUT');
            const keyMatch = tagChunk.match(/data-key="([^"]+)"/);
            const revMatch = tagChunk.match(/data-rev="([^"]+)"/);
            const refNoMatch = tagChunk.match(/data-refno="([^"]+)"/);
            const itemsMatch = tagChunk.match(/data-items="([^"]+)"/);
            const codMatch = tagChunk.match(/data-cod="([^"]*)"/);
            const filterMatch = tagChunk.match(/data-filter="([^"]+)"/);
            v.checked = /\bchecked\b/.test(tagChunk);
            v.getAttribute = (attr) => {
              if (attr === 'data-key') return keyMatch ? keyMatch[1] : null;
              if (attr === 'data-rev') return revMatch ? revMatch[1] : null;
              if (attr === 'data-refno') return refNoMatch ? refNoMatch[1] : null;
              if (attr === 'data-items') return itemsMatch ? itemsMatch[1] : null;
              if (attr === 'data-cod') return codMatch ? codMatch[1] : null;
              if (attr === 'data-filter') return filterMatch ? filterMatch[1] : null;
              return null;
            };
            matches.push(v);
          }
          this._virtualBySel.set(cacheKey, { html, items: matches });
          return matches;
        }
        return matches;
      }
    };
    Object.defineProperty(el, 'innerHTML', {
      get() { return this._innerHTML; },
      set(val) {
        this._innerHTML = String(val || '');
        this._virtualById = new Map();
        this._virtualBySel = new Map();
      }
    });
    createdElements.push(el);
    return el;
  }

  const body = makeEl('BODY');
  const doc = {
    body,
    createElement: (tag) => makeEl(tag),
    querySelector: (sel) => {
      if (sel === '.ctv-pos-toast') return body.children.find((c) => c.className.includes('ctv-pos-toast')) || null;
      return null;
    },
    getElementById: (id) => body.children.find((c) => c.id === id) || null,
    _listeners: listeners
  };
  return { doc, body, createdElements };
}

async function runTest(name, fn) {
  try {
    await fn();
    console.log(`✓ ${name}`);
  } catch (err) {
    console.error(`✗ ${name}`);
    console.error(err);
    process.exitCode = 1;
  }
}

async function main() {
  console.log('=== KIỂM THỬ BỎ TAB ĐANG XỬ LÝ & MẶC ĐỊNH CHỜ BÀN GIAO ===\n');

  await runTest('1. Bỏ tab Đang xử lý; mặc định Chờ bàn giao; normalize filter cũ; tiêu đề X chờ bàn giao · Y đang giao', async () => {
    assert.strictEqual(Domain.FILTER_KEYS.ACTIVE_PROCESSING, undefined);
    assert.strictEqual(Domain.normalizeFilterKey('active_processing'), Domain.FILTER_KEYS.AWAITING_HANDOVER);
    assert.strictEqual(Domain.normalizeFilterKey(''), Domain.FILTER_KEYS.AWAITING_HANDOVER);
    assert.strictEqual(Domain.normalizeFilterKey(Domain.FILTER_KEYS.IN_DELIVERY), Domain.FILTER_KEYS.IN_DELIVERY);
    assert.strictEqual(Domain.normalizeFilterKey('all'), 'all');

    const repo = Store.createRepository(Store.createMemoryStorageEngine());
    const r1 = await repo.createTracking({
      invoiceData: makeInvoice({ refId: 'r1', refNo: 'HD-01' }),
      tenant: TENANT,
      actor: ACTOR,
      operationId: 'op1',
      shippingConfig: { sender: { name: 'CTV Lan', tel: '0901111111' }, recipient: null, goodsCod: 300000, shippingFee: 30000, totalCod: 330000, allowPartialDelivery: true }
    });
    const r2 = await repo.createTracking({ invoiceData: makeInvoice({ refId: 'r2', refNo: 'HD-02' }), tenant: TENANT, actor: ACTOR, operationId: 'op2' });
    await repo.handoverBatch({ items: [{ recordKey: r2.record.recordKey, expectedRevision: 1 }], actor: ACTOR, operationId: 'ho-init', tenant: TENANT });

    const counts = Domain.computeFilterCounts(await repo.listRecords(TENANT));
    assert.strictEqual(counts.active_processing, undefined);
    assert.strictEqual(counts.awaiting_handover.records, 1);
    assert.strictEqual(counts.in_delivery.records, 1);
    assert.strictEqual(counts.menuBadgeCount, 2); // menuBadgeCount giữ nguyên tổng còn việc!

    // matchesFilter('active_processing') normalizes to awaiting_handover
    assert.strictEqual(Domain.matchesFilter(r1.record, 'active_processing'), true);

    const { doc } = makeDomEnv();
    const prevDoc = global.document;
    global.document = doc;
    try {
      const ui = UI.createController({
        api: repo,
        getActor: () => ACTOR,
        getTenant: () => TENANT,
        autoCaptureVerified: true
      });
      ui.openModal('list', 'active_processing');
      await new Promise((r) => setTimeout(r, 20));
      const modal = doc.body.children.find((c) => c.id === 'pd-modal-root');
      assert.ok(modal);
      assert.strictEqual(modal.innerHTML.includes('Đang xử lý'), false);
      assert.ok(modal.innerHTML.includes('Giao SG · Demo — 1 chờ bàn giao · 1 đang giao'));
      assert.ok(modal.innerHTML.includes('class="pd-filter-tab active" data-filter="awaiting_handover"'));
      assert.ok(modal.innerHTML.includes('<span class="pd-badge pd-badge-partial">Giao 1 phần</span>'));
      // Tab list has exact 7 tabs
      const tabMatches = modal.innerHTML.match(/class="pd-filter-tab/g) || [];
      assert.strictEqual(tabMatches.length, 7);
    } finally {
      global.document = prevDoc;
    }
  });

  await runTest('2. Đơn cũ thiếu handoverStatus/unknown: chưa KQ -> waiting; có KQ -> unknown; có handedOverAt -> handed_over; hủy/hoàn tất không sống lại', async () => {
    const legacyWaiting = {
      schemaVersion: 2,
      recordKey: 'cobedenim::branch-wh-01::leg-wait',
      companyCode: 'cobedenim',
      branchId: 'branch-wh-01',
      refId: 'leg-wait',
      refNo: 'HD-LEG-WAIT',
      handoverStatus: 'unknown',
      revision: 1,
      lines: [{ lineId: 'l1', skuCode: 'A-L', sentQty: 2, acceptedQty: 0, returnExpectedQty: 0, receivedQty: 0, restockedQty: 0 }]
    };
    const legacyHandedOver = {
      ...legacyWaiting,
      recordKey: 'cobedenim::branch-wh-01::leg-ho',
      refId: 'leg-ho',
      refNo: 'HD-LEG-HO',
      handoverStatus: undefined,
      handedOverAt: '2026-12-01T10:00:00.000Z',
      handoverBatchId: 'batch_old_1'
    };
    const legacyWithOutcome = {
      ...legacyWaiting,
      recordKey: 'cobedenim::branch-wh-01::leg-ret',
      refId: 'leg-ret',
      refNo: 'HD-LEG-RET',
      handoverStatus: 'unknown',
      lines: [{ lineId: 'l1', skuCode: 'A-L', sentQty: 2, acceptedQty: 1, returnExpectedQty: 1, receivedQty: 0, restockedQty: 0 }]
    };
    const legacyCancelled = {
      ...legacyWaiting,
      recordKey: 'cobedenim::branch-wh-01::leg-can',
      refId: 'leg-can',
      refNo: 'HD-LEG-CAN',
      misaStatus: 'cancelled',
      goodsCustody: 'unknown',
      needsReconciliation: true
    };
    const legacyCompleted = {
      ...legacyWaiting,
      recordKey: 'cobedenim::branch-wh-01::leg-done',
      refId: 'leg-done',
      refNo: 'HD-LEG-DONE',
      handoverStatus: 'unknown',
      lines: [{ lineId: 'l1', skuCode: 'A-L', sentQty: 2, acceptedQty: 2, returnExpectedQty: 0, receivedQty: 0, restockedQty: 0 }]
    };

    assert.strictEqual(Domain.getHandoverStatus(legacyWaiting), Domain.HANDOVER_STATUS.WAITING);
    assert.strictEqual(Domain.matchesFilter(legacyWaiting, Domain.FILTER_KEYS.AWAITING_HANDOVER), true);

    assert.strictEqual(Domain.getHandoverStatus(legacyHandedOver), Domain.HANDOVER_STATUS.HANDED_OVER);
    assert.strictEqual(Domain.matchesFilter(legacyHandedOver, Domain.FILTER_KEYS.IN_DELIVERY), true);
    assert.strictEqual(Domain.matchesFilter(legacyHandedOver, Domain.FILTER_KEYS.AWAITING_HANDOVER), false);

    assert.strictEqual(Domain.getHandoverStatus(legacyWithOutcome), Domain.HANDOVER_STATUS.UNKNOWN);
    assert.strictEqual(Domain.matchesFilter(legacyWithOutcome, Domain.FILTER_KEYS.AWAITING_HANDOVER), false);
    assert.strictEqual(Domain.matchesFilter(legacyWithOutcome, Domain.FILTER_KEYS.AWAITING_RETURN), true);
    assert.strictEqual(legacyWithOutcome.handedOverAt, undefined); // No fabricated timestamp!

    assert.strictEqual(Domain.matchesFilter(legacyCancelled, Domain.FILTER_KEYS.AWAITING_HANDOVER), false);
    assert.strictEqual(Domain.matchesFilter(legacyCancelled, Domain.FILTER_KEYS.CANCELLED), true);
    assert.strictEqual(Domain.matchesFilter(legacyCompleted, Domain.FILTER_KEYS.AWAITING_HANDOVER), false);
    assert.strictEqual(Domain.matchesFilter(legacyCompleted, Domain.FILTER_KEYS.COMPLETED), true);

    const counts = Domain.computeFilterCounts([legacyWaiting, legacyHandedOver, legacyWithOutcome, legacyCancelled, legacyCompleted]);
    assert.strictEqual(counts.awaiting_handover.records, 1);
    assert.strictEqual(counts.in_delivery.records, 1);
    assert.strictEqual(counts.awaiting_return.records, 1);
    assert.strictEqual(counts.cancelled.records, 1);
    assert.strictEqual(counts.completed.records, 1);
    assert.strictEqual(counts.cancelledWithPendingGoodsCount, 0);
    assert.strictEqual(counts.menuBadgeCount, 3); // leg-wait + leg-ho + leg-ret
  });

  await runTest('3. UI chọn 2/3 đơn -> bàn giao -> đơn thứ 4 tạo lúc xác nhận không tự vào đợt -> toast Xem Đang giao -> idempotent & conflict', async () => {
    const repo = Store.createRepository(Store.createMemoryStorageEngine());
    const a1 = await repo.createTracking({ invoiceData: makeInvoice({ refId: 'w1', refNo: 'HD-W1' }), tenant: TENANT, actor: ACTOR, operationId: 'w1' });
    const a2 = await repo.createTracking({ invoiceData: makeInvoice({ refId: 'w2', refNo: 'HD-W2' }), tenant: TENANT, actor: ACTOR, operationId: 'w2' });
    const a3 = await repo.createTracking({ invoiceData: makeInvoice({ refId: 'w3', refNo: 'HD-W3' }), tenant: TENANT, actor: ACTOR, operationId: 'w3' });

    const { doc } = makeDomEnv();
    const prevDoc = global.document;
    global.document = doc;
    try {
      const ui = UI.createController({
        api: repo,
        getActor: () => ACTOR,
        getTenant: () => TENANT,
        autoCaptureVerified: true
      });
      ui.openModal();
      await new Promise((r) => setTimeout(r, 20));
      const modal = doc.body.children.find((c) => c.id === 'pd-modal-root');

      // Initially 3 waiting, CTA says Bàn giao shipper (0)
      assert.ok(modal.innerHTML.includes('Bàn giao shipper (0)'));
      const checks = modal.querySelectorAll('.pd-list-handover-check');
      assert.strictEqual(checks.length, 3);

      // Select first 2 orders
      checks[0].checked = true;
      checks[0].dispatch('change');
      checks[1].checked = true;
      checks[1].dispatch('change');
      const navHo = modal.querySelector('#pd-nav-handover');
      assert.strictEqual(navHo.textContent, 'Bàn giao shipper (2)');

      // Click Bàn giao shipper (2) -> opens confirmation view with 2 snapshotted orders
      navHo.dispatch('click');
      const hoChecks = modal.querySelectorAll('.pd-handover-check');
      assert.strictEqual(hoChecks.length, 2);
      assert.ok(hoChecks[0].checked && hoChecks[1].checked);

      // Create 4th order WHILE confirmation popup is open
      const a4 = await repo.createTracking({ invoiceData: makeInvoice({ refId: 'w4', refNo: 'HD-W4' }), tenant: TENANT, actor: ACTOR, operationId: 'w4' });

      // Click confirm (and simulate double-click!)
      const confirmBtn = modal.querySelector('#pd-handover-confirm-btn');
      confirmBtn.dispatch('click');
      confirmBtn.dispatch('click');
      await new Promise((r) => setTimeout(r, 30));

      // Verify state: 2 waiting (a3, a4) and 2 in delivery (a1, a2)
      const all = await repo.listRecords(TENANT);
      const counts = Domain.computeFilterCounts(all);
      assert.strictEqual(counts.awaiting_handover.records, 2);
      assert.strictEqual(counts.in_delivery.records, 2);
      assert.strictEqual(counts.menuBadgeCount, 4);
      assert.strictEqual(Domain.getHandoverStatus(all.find((x) => x.recordKey === a4.record.recordKey)), Domain.HANDOVER_STATUS.WAITING);

      // Toast "Đã bàn giao 2 đơn (2 món)." with "Xem Đang giao" button
      const toast = doc.body.children.find((c) => c.id === 'pd-toast-el');
      assert.ok(toast);
      assert.ok(toast.children.some((c) => c.textContent.includes('Đã bàn giao 2 đơn')));
      const viewInDeliveryBtn = toast.children.find((c) => c.textContent === 'Xem Đang giao');
      assert.ok(viewInDeliveryBtn);
      viewInDeliveryBtn.dispatch('click');
      assert.ok(modal.innerHTML.includes('class="pd-filter-tab active" data-filter="in_delivery"'));

      // Report outcomes and close batch 1 before testing subsequent handover revision/cancel guards
      const curAll = await repo.listRecords(TENANT);
      const b1Recs = curAll.filter((x) => x.handoverBatchId);
      const b1Id = b1Recs[0].handoverBatchId;
      for (const br of b1Recs) {
        await repo.markAllAccepted({ recordKey: br.recordKey, expectedRevision: br.revision, actor: ACTOR, operationId: `acc-${br.refNo}` });
      }
      await repo.closeDeliveryShift({ batchId: b1Id, actor: ACTOR, operationId: 'close-b1', tenant: TENANT });

      // Cancel a3 in another tab -> handoverBatch with stale revision or cancelled status must reject!
      await repo.confirmCancel({ recordKey: a3.record.recordKey, expectedRevision: 1, source: 'misa_auto_response', reason: '.', actor: ACTOR, operationId: 'can-a3' });
      await assert.rejects(
        () => repo.handoverBatch({ items: [{ recordKey: a3.record.recordKey, expectedRevision: 1 }], actor: ACTOR, operationId: 'ho-stale', tenant: TENANT }),
        /đã thay đổi ở tab khác/
      );
      await assert.rejects(
        () => repo.handoverBatch({ items: [{ recordKey: a3.record.recordKey, expectedRevision: 2 }], actor: ACTOR, operationId: 'ho-can', tenant: TENANT }),
        /Hóa đơn đã hủy, chỉ xem lịch sử/
      );

      // Backup & restore preserves handoverStatus and handoverBatchId
      const backup = await repo.exportBackup(TENANT);
      const repo2 = Store.createRepository(Store.createMemoryStorageEngine());
      await repo2.importBackup({ payload: backup, expectedTenant: TENANT, mode: 'skip_conflicts' });
      const restored = await repo2.listRecords(TENANT);
      const rA1 = restored.find((x) => x.recordKey === a1.record.recordKey);
      assert.strictEqual(Domain.getHandoverStatus(rA1), Domain.HANDOVER_STATUS.HANDED_OVER);
      assert.ok(rA1.handoverBatchId);
    } finally {
      global.document = prevDoc;
    }
  });
}

main();
