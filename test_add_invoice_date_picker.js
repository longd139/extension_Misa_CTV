const assert = require('assert');
const Domain = require('./partial-delivery/domain.js');
const Store = require('./partial-delivery/store.js');
const Adapter = require('./partial-delivery/misa-adapter.js');
const UI = require('./partial-delivery/ui.js');

const TENANT = { companyCode: 'cobedenim', branchId: 'branch-dp-01' };
const ACTOR = { name: 'NV01', userId: 'u1', source: 'manual_input' };
const CREDS = { token: 'fake-tok', companyCode: 'cobedenim', branchId: 'branch-dp-01', backend: 'backendg1' };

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
          const cls = sel.slice(1);
          const re = new RegExp(`class="[^"]*\\b${cls}\\b[^"]*"[^>]*>`, 'g');
          let m;
          if (!this._vCls) this._vCls = new Map();
          const prev = this._vCls.get(cls);
          if (prev && prev.html === html) return prev.items;
          while ((m = re.exec(html)) !== null) {
            const chunk = m[0];
            const v = makeEl('BUTTON');
            const refMatch = chunk.match(/data-ref-id="([^"]+)"/);
            v.getAttribute = (a) => (a === 'data-ref-id' && refMatch ? refMatch[1] : null);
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
  console.log('=== KIỂM THỬ THÊM TỪ HÓA ĐƠN — DANH SÁCH THEO NGÀY ===\n');

  await runTest('1. Lịch Asia/Ho_Chi_Minh (+07:00), ranh giới nửa đêm/tháng/năm & buildMisaDateRange', async () => {
    // 2026-12-31T17:30:00Z is 2027-01-01 00:30:00 in UTC+7!
    const vnNewYear = Adapter.getVietnamDateString(new Date('2026-12-31T17:30:00.000Z'));
    assert.strictEqual(vnNewYear, '2027-01-01');
    assert.strictEqual(Adapter.shiftVietnamDateString('2027-01-01', -1), '2026-12-31');
    assert.strictEqual(Adapter.shiftVietnamDateString('2026-03-01', -1), '2026-02-28');

    const range = Adapter.buildMisaDateRange('2026-12-15');
    assert.strictEqual(range.fromDate, '2026-12-15T00:00:00+07:00');
    assert.strictEqual(range.toDate, '2026-12-15T23:59:59+07:00');
  });

  await runTest('2. fetchInvoicesByDate gọi đúng SaInvoice/pagging (không gọi save-sync), dedup RefID & báo lỗi 401/403', async () => {
    const calls = [];
    const mockFetch = async (url, opts) => {
      calls.push({ url, method: opts.method, body: JSON.parse(opts.body) });
      return {
        ok: true,
        status: 200,
        json: async () => ({
          Code: 200,
          Success: true,
          Total: 2,
          Data: [
            { RefID: 'r1', RefNo: 'HD-1', RefDate: '2026-12-15T08:00:00+07:00', BranchID: TENANT.branchId, PaymentStatus: 3, PaymentStatusDisplay: 'Đã thanh toán', TotalAmount: 500000, CashierName: 'Long' },
            { RefID: 'r1', RefNo: 'HD-1', RefDate: '2026-12-15T08:00:00+07:00', BranchID: TENANT.branchId, PaymentStatus: 3, TotalAmount: 500000 }, // duplicate RefID
            { RefID: 'r2', RefNo: 'HD-2', RefDate: '2026-12-15T09:00:00+07:00', BranchID: TENANT.branchId, PaymentStatus: 4, PaymentStatusDisplay: 'Đã hủy', TotalAmount: 300000 }
          ]
        })
      };
    };

    const res = await Adapter.fetchInvoicesByDate({ dateStr: '2026-12-15', page: 1, limit: 100, creds: CREDS, fetchFn: mockFetch });
    assert.strictEqual(calls.length, 1);
    assert.ok(calls[0].url.endsWith('/salecloud/backendg1/api/v1/SaInvoice/pagging'));
    assert.strictEqual(calls[0].method, 'POST');
    assert.strictEqual(calls[0].body.StorePagging, 2);
    assert.strictEqual(calls[0].body.page, 1);
    assert.strictEqual(calls[0].body.Limit, 100);
    assert.strictEqual(calls[0].body.PaggingDatas.find((p) => p.ObjectName === 'fromDate').ObjectValue, '2026-12-15T00:00:00+07:00');
    assert.strictEqual(calls[0].body.PaggingDatas.find((p) => p.ObjectName === 'toDate').ObjectValue, '2026-12-15T23:59:59+07:00');
    assert.strictEqual(calls[0].body.PaggingDatas.find((p) => p.ObjectName === 'BranchID').ObjectValue, TENANT.branchId);

    assert.strictEqual(res.items.length, 2); // Deduped r1!
    assert.strictEqual(res.items[0].isCancelled, false);
    assert.strictEqual(res.items[1].isCancelled, true);

    await assert.rejects(
      () => Adapter.fetchInvoicesByDate({
        dateStr: '2026-12-15',
        creds: CREDS,
        fetchFn: async () => ({ ok: false, status: 401 })
      }),
      /Hết phiên đăng nhập MISA/
    );
  });

  await runTest('3. UI mặc định Hôm nay, đổi ngày nhanh chống race, phân trang >100, Thêm vào Giao SG (Chờ bàn giao, không giả COD)', async () => {
    const repo = Store.createRepository(Store.createMemoryStorageEngine());
    const todayStr = Adapter.getVietnamDateString(Date.now());
    const yestStr = Adapter.shiftVietnamDateString(todayStr, -1);

    let resolveToday;
    const todayPromise = new Promise((r) => { resolveToday = r; });
    const yestItems = Array.from({ length: 100 }, (_, i) => ({
      refId: `y-${i + 1}`,
      refNo: `HD-Y-${i + 1}`,
      refDate: `${yestStr}T10:00:00+07:00`,
      branchId: TENANT.branchId,
      paymentStatus: i === 1 ? 4 : 3,
      paymentStatusDisplay: i === 1 ? 'Đã hủy' : 'Đã thanh toán',
      isCancelled: i === 1,
      totalAmount: 1000000 + i
    }));

    let addCalls = 0;
    const api = {
      ...repo,
      addInvoiceByRefId: async ({ refId, tenant, actor }) => {
        addCalls += 1;
        return repo.createTracking({
          invoiceData: {
            FooterSAInvoiceDetail: [{ RefID: refId, RefNo: 'HD-Y-1', BranchID: tenant.branchId, TotalAmount: 1000000 }],
            SAInvoiceDetails: [{ RefDetailID: `${refId}-l1`, RefID: refId, SKUCode: 'SKU-Y-L', InventoryItemName: 'Áo Y', Quantity: 1, UnitPrice: 1000000, TotalAmount: 1000000 }]
          },
          tenant,
          actor,
          operationId: `manual_add::${tenant.companyCode}::${tenant.branchId}::${refId}`
        });
      }
    };

    const { doc, body } = makeDomEnv();
    const prevDoc = global.document;
    const prevChrome = global.chrome;
    global.document = doc;
    global.chrome = { runtime: { getManifest: () => ({ version: '1.0.2' }) } };

    try {
      const ui = UI.createController({
        api,
        getActor: () => ACTOR,
        getTenant: () => TENANT,
        autoCaptureVerified: true,
        onOpenInvoiceSearch: async () => [],
        onFetchInvoicesByDate: async ({ dateStr, page }) => {
          if (dateStr === todayStr) return todayPromise;
          if (dateStr === yestStr && page === 1) return { items: yestItems, total: 125, page: 1, limit: 100 };
          if (dateStr === yestStr && page === 2) throw new Error('Lỗi tải trang 2');
          return { items: [], total: 0, page: 1, limit: 100 };
        }
      });

      ui.openModal();
      await new Promise((r) => setTimeout(r, 15));
      const modal = body.children.find((c) => c.id === 'pd-modal-root');
      assert.ok(modal.innerHTML.includes('Giao SG · v1.0.2'));

      // Open "+ Thêm từ hóa đơn" -> defaults to Today & starts loading
      modal.querySelector('#pd-nav-add').dispatch('click');
      assert.ok(modal.innerHTML.includes('Thêm hóa đơn vào Giao SG'));

      // Quickly click "Hôm qua" BEFORE Today resolves!
      modal.querySelector('#pd-add-yesterday-btn').dispatch('click');
      await new Promise((r) => setTimeout(r, 15));

      // Now resolve Today late -> must NOT overwrite Yesterday's 100/125 list!
      resolveToday({ items: [{ refId: 'late-today', refNo: 'HD-LATE', refDate: `${todayStr}T08:00:00+07:00`, totalAmount: 999, isCancelled: false }], total: 1, page: 1, limit: 100 });
      await new Promise((r) => setTimeout(r, 15));

      assert.strictEqual(modal.innerHTML.includes('HD-LATE'), false);
      assert.ok(modal.innerHTML.includes('HD-Y-1'));
      assert.ok(modal.innerHTML.includes('Tải thêm (100/125)'));

      // Click Load More (page 2 fails) -> keeps page 1 items & shows Thử lại
      modal.querySelector('#pd-add-load-more-btn').dispatch('click');
      await new Promise((r) => setTimeout(r, 15));
      assert.ok(modal.innerHTML.includes('Lỗi tải trang 2'));
      assert.ok(modal.innerHTML.includes('HD-Y-1'));

      // Click Thêm vào Giao SG on y-1 twice rapidly -> only 1 record created, Chờ bàn giao, no fake COD!
      const pickBtns = modal.querySelectorAll('.pd-add-date-pick-btn');
      pickBtns[0].dispatch('click');
      pickBtns[0].dispatch('click');
      await new Promise((r) => setTimeout(r, 25));

      const all = await repo.listRecords(TENANT);
      assert.strictEqual(all.length, 1);
      assert.strictEqual(addCalls, 1);
      assert.strictEqual(Domain.getHandoverStatus(all[0]), Domain.HANDOVER_STATUS.WAITING);
      assert.strictEqual(all[0].shippingConfig, null); // No fake COD!
      assert.ok(modal.innerHTML.includes('1 chờ bàn giao · 0 đang giao'));
    } finally {
      global.document = prevDoc;
      if (prevChrome === undefined) delete global.chrome;
      else global.chrome = prevChrome;
    }
  });
}

main();
