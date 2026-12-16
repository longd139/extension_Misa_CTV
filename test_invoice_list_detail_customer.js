const assert = require('assert');
const Store = require('./partial-delivery/store.js');
const Adapter = require('./partial-delivery/misa-adapter.js');
const UI = require('./partial-delivery/ui.js');

const TENANT = { companyCode: 'cobedenim', branchId: 'branch-lc-01' };
const ACTOR = { name: 'NV01', userId: 'u1', source: 'manual_input' };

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

function makeDomEnv() {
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
      appendChild(c) { c.parentNode = this; this.children.push(c); },
      removeChild(c) { c.parentNode = null; this.children = this.children.filter((x) => x !== c); },
      remove() { if (this.parentNode) this.parentNode.removeChild(this); },
      addEventListener(ev, fn) {
        if (!this._listeners.has(ev)) this._listeners.set(ev, []);
        this._listeners.get(ev).push(fn);
      },
      dispatch(ev, payload) {
        for (const fn of this._listeners.get(ev) || []) fn(payload || { target: this });
      },
      querySelector(sel) {
        const custMatch = sel.match(/^\[data-cust-ref-id="([^"]+)"\]$/);
        if (custMatch) {
          if (!this._custCells) this._custCells = new Map();
          if (!this._custCells.has(custMatch[1])) {
            this._custCells.set(custMatch[1], makeEl('TD'));
          }
          return this._custCells.get(custMatch[1]);
        }
        return this.querySelectorAll(sel)[0] || null;
      },
      querySelectorAll(sel) {
        const html = this._innerHTML || '';
        const matches = [];
        if (sel.startsWith('#')) {
          const id = sel.slice(1);
          if (html.includes(`id="${id}"`)) {
            if (!this._vId) this._vId = new Map();
            if (!this._vId.has(id)) {
              const v = makeEl('BUTTON');
              v.id = id;
              this._vId.set(id, v);
            }
            return [this._vId.get(id)];
          }
          return [];
        }
        if (sel.startsWith('.')) {
          const cls = sel.slice(1).replace(/\[.*\]$/, '');
          const re = new RegExp(`class="[^"]*\\b${cls}\\b[^"]*"[^>]*>`, 'g');
          let m;
          if (!this._vCls) this._vCls = new Map();
          const prev = this._vCls.get(cls);
          if (prev && prev.html === html) return prev.items;
          while ((m = re.exec(html)) !== null) {
            const chunk = m[0];
            const v = makeEl('BUTTON');
            const refMatch = chunk.match(/data-ref-id="([^"]+)"/);
            const refNoMatch = chunk.match(/data-ref-no="([^"]+)"/);
            v.getAttribute = (a) => {
              if (a === 'data-ref-id' && refMatch) return refMatch[1];
              if (a === 'data-ref-no' && refNoMatch) return refNoMatch[1];
              return null;
            };
            matches.push(v);
          }
          this._vCls.set(cls, { html, items: matches });
          return matches;
        }
        return matches;
      }
    };
    Object.defineProperty(el, 'innerHTML', {
      get() { return this._innerHTML; },
      set(v) {
        this._innerHTML = String(v || '');
        this._vId = new Map();
        this._vCls = new Map();
      }
    });
    return el;
  }

  const body = makeEl('BODY');
  return {
    body,
    doc: {
      body,
      createElement: (t) => makeEl(t),
      querySelector: () => null,
      getElementById: (id) => body.children.find((c) => c.id === id) || null
    }
  };
}

async function main() {
  console.log('=== KIỂM THỬ BẤM SỐ HĐ XEM CHI TIẾT & CỘT KHÁCH HÀNG ===\n');

  await runTest('1. Metadata loader: concurrency <= 4, shared cache & dedup promise, tenant scope, phân biệt lỗi vs Khách lẻ, giữ số 0 SĐT', async () => {
    let activeCount = 0;
    let maxConcurrent = 0;
    let totalFetches = 0;

    const loader = Adapter.createInvoiceDetailMetadataLoader({
      concurrency: 4,
      ttlMs: 60000,
      readDetailFn: async ({ refId, tenant }) => {
        activeCount += 1;
        totalFetches += 1;
        if (activeCount > maxConcurrent) maxConcurrent = activeCount;
        await new Promise((r) => setTimeout(r, 15));
        activeCount -= 1;

        if (refId === 'err-1') {
          return { status: 'error', message: 'Lỗi mạng' };
        }
        if (refId === 'empty-cust') {
          return {
            status: 'ok',
            data: {
              FooterSAInvoiceDetail: { RefID: refId, BranchID: tenant.branchId, CustomerName: '', Tel: '' },
              SAInvoiceDetails: []
            }
          };
        }
        return {
          status: 'ok',
          data: {
            FooterSAInvoiceDetail: [{ RefID: refId, BranchID: tenant.branchId, CustomerName: `Khách ${refId}`, Tel: '0901234567' }],
            SAInvoiceDetails: []
          }
        };
      }
    });

    const items = [];
    for (let i = 1; i <= 8; i++) items.push({ refId: `r-${i}`, customerName: null });
    items.push({ refId: 'err-1', customerName: null });
    items.push({ refId: 'empty-cust', customerName: null });

    const updates = new Map();
    const queuePromise = loader.enqueueMetadata({
      items,
      tenant: TENANT,
      scopeId: 1,
      isScopeActive: () => true,
      onItemUpdated: (refId, meta) => updates.set(refId, meta)
    });

    // Simultaneously click detail on r-1 while queue is running -> deduped!
    const det1 = await loader.getDetail({ refId: 'r-1', tenant: TENANT });
    await queuePromise;

    assert.ok(maxConcurrent <= 4, `Expected maxConcurrent <= 4, got ${maxConcurrent}`);
    assert.strictEqual(totalFetches, 10); // r-1 deduped!
    assert.strictEqual(det1.customerName, 'Khách r-1');
    assert.strictEqual(det1.customerTel, '0901234567');
    assert.strictEqual(updates.get('err-1').status, 'error');
    assert.strictEqual(updates.get('empty-cust').status, 'loaded');
    assert.strictEqual(updates.get('empty-cust').customerName, '');

    // Subsequent getDetail for r-1 hits cache without extra fetch
    await loader.getDetail({ refId: 'r-1', tenant: TENANT });
    assert.strictEqual(totalFetches, 10);

    // Different branch misses cache
    await loader.getDetail({ refId: 'r-1', tenant: { companyCode: 'cobedenim', branchId: 'other-branch' } });
    assert.strictEqual(totalFetches, 11);
  });

  await runTest('2. UI 6 cột, cột Khách hàng tách biệt thu ngân, bấm Số HĐ mở chi tiết (read-only, chống race 2 click nhanh, giữ nguyên danh sách)', async () => {
    const repo = Store.createRepository(Store.createMemoryStorageEngine());
    const { doc, body } = makeDomEnv();
    const prevDoc = global.document;
    global.document = doc;

    let shownModals = [];
    let resolveSlowDetail;
    const slowDetailPromise = new Promise((r) => { resolveSlowDetail = r; });

    try {
      const ui = UI.createController({
        api: repo,
        getActor: () => ACTOR,
        getTenant: () => TENANT,
        autoCaptureVerified: true,
        onOpenInvoiceSearch: async () => [],
        onFetchInvoicesByDate: async () => ({
          items: [
            { refId: 'inv-1', refNo: 'HD-001', refDate: '2026-12-15T08:00:00+07:00', totalAmount: 500000, cashierName: 'Thu ngân Long', customerName: null, isCancelled: false },
            { refId: 'inv-2', refNo: 'HD-002', refDate: '2026-12-15T09:00:00+07:00', totalAmount: 300000, cashierName: 'Thu ngân Long', customerName: 'CTV Có Sẵn', customerTel: '0988000111', isCancelled: true }
          ],
          total: 2,
          page: 1,
          limit: 100
        }),
        onEnqueueInvoiceMetadata: ({ onItemUpdated, scopeId }) => {
          onItemUpdated('inv-1', { status: 'loaded', customerName: 'CTV Chiến', customerTel: '0328114463' }, scopeId);
        },
        onGetInvoiceDetail: async ({ refId }) => {
          if (refId === 'inv-1') return slowDetailPromise;
          return {
            status: 'ok',
            customerName: 'CTV Có Sẵn',
            data: {
              FooterSAInvoiceDetail: { RefID: 'inv-2', RefNo: 'HD-002', BranchID: TENANT.branchId, CustomerName: 'CTV Có Sẵn', TotalAmount: 300000 },
              SAInvoiceDetails: [{ RefDetailID: 'd2', SKUCode: 'SKU-2', InventoryItemName: 'Quần 2', Quantity: 1, UnitPrice: 300000, Amount: 300000 }]
            }
          };
        },
        onShowInvoiceDetail: (payload) => {
          shownModals.push(payload);
        }
      });

      ui.openModal();
      await new Promise((r) => setTimeout(r, 15));
      const modal = body.children.find((c) => c.id === 'pd-modal-root');

      modal.querySelector('#pd-nav-add').dispatch('click');
      await new Promise((r) => setTimeout(r, 20));

      // Verify 6 columns
      assert.ok(modal.innerHTML.includes('<th>Số HĐ</th>'));
      assert.ok(modal.innerHTML.includes('<th>Thời gian</th>'));
      assert.ok(modal.innerHTML.includes('<th>Khách hàng</th>'));
      assert.ok(modal.innerHTML.includes('Giá hóa đơn'));
      assert.ok(modal.innerHTML.includes('<th>Trạng thái MISA</th>'));
      assert.ok(modal.innerHTML.includes('<th>Thao tác</th>'));

      // Verify inv-2 shows CTV Có Sẵn (NOT Thu ngân Long as customer)
      assert.ok(modal.innerHTML.includes('CTV Có Sẵn'));
      assert.ok(modal.innerHTML.includes('0988000111'));
      assert.ok(modal.innerHTML.includes('Không thể thêm đơn hủy'));

      // Verify inv-1 cell hydrated via onItemUpdated
      const inv1CustCell = modal.querySelector('[data-cust-ref-id="inv-1"]');
      assert.ok(inv1CustCell.innerHTML.includes('CTV Chiến'));
      assert.ok(inv1CustCell.innerHTML.includes('0328114463'));

      // Rapidly click inv-1 (slow) then inv-2 (fast) -> inv-1 late response must be ignored!
      const viewBtns = modal.querySelectorAll('.pd-add-view-detail-btn');
      assert.strictEqual(viewBtns.length, 2);
      viewBtns[0].dispatch('click');
      viewBtns[1].dispatch('click');
      await new Promise((r) => setTimeout(r, 15));

      resolveSlowDetail({
        status: 'ok',
        data: { FooterSAInvoiceDetail: { RefID: 'inv-1', RefNo: 'HD-001' }, SAInvoiceDetails: [] }
      });
      await new Promise((r) => setTimeout(r, 15));

      assert.strictEqual(shownModals.length, 1);
      assert.strictEqual(shownModals[0].context, 'giao_sg_invoice_lookup');
      assert.strictEqual(shownModals[0].data.FooterSAInvoiceDetail.RefID, 'inv-2');

      // Viewing detail must NOT create any Giao SG tracking record!
      assert.strictEqual((await repo.listRecords(TENANT)).length, 0);
    } finally {
      global.document = prevDoc;
    }
  });
}

main();
