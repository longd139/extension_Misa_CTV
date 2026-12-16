(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./stocktake-domain.js'));
  else factory(root.CTVStocktake).install(root);
})(typeof window !== 'undefined' ? window : globalThis, function (Domain) {
  'use strict';
  const normal = value => String(value || '').replace(/<[^>]*>/g, '').normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').toLowerCase().replace(/\s+/g, ' ').trim();
  function observeReads(win) {
    let branchId = '', sequence = 0;
    const reads = [];
    function describe(raw, method) {
      try {
        const u = new URL(raw, win.location.href);
        if (u.origin !== win.location.origin || String(method).toUpperCase() !== 'GET') return null;
        const kind = /\/api\/UnitConverts\/GetUnitsByInventoryItemID$/i.test(u.pathname) ? 'units'
          : /\/api\/instocks\/quantity$/i.test(u.pathname) ? 'stock' : '';
        const itemId = u.searchParams.get('inventoryItemID');
        if (!kind || !itemId) return null;
        const entry = { sequence: ++sequence, kind, itemId, branchId, done: false };
        reads.push(entry); if (reads.length > 120) reads.shift();
        return entry;
      } catch (_) { return null; }
    }
    function finish(entry, status, data) {
      if (!entry) return;
      entry.done = true;
      entry.ok = status >= 200 && status < 300 && data?.Success === true && Number(data.Code) === 200;
      if (entry.kind === 'units' && entry.ok) entry.units = data.Data;
    }
    function takeBranch(name, value) {
      if (String(name).toLowerCase() === 'x-misa-branchid' && /^[\da-f-]{36}$/i.test(String(value))) branchId = String(value).toLowerCase();
    }
    const proto = win.XMLHttpRequest.prototype;
    const open = proto.open, send = proto.send, header = proto.setRequestHeader;
    proto.open = function (method, url) {
      this.__ctvStocktakeRead = { method, url }; return open.apply(this, arguments);
    };
    proto.setRequestHeader = function (name, value) {
      try {
        const u = new URL(this.__ctvStocktakeRead?.url, win.location.href);
        if (u.origin === win.location.origin && /\/backendg[12]\//i.test(u.pathname)) takeBranch(name, value);
      } catch (_) {}
      return header.apply(this, arguments);
    };
    proto.send = function () {
      const details = this.__ctvStocktakeRead;
      const entry = details && describe(details.url, details.method);
      if (entry) this.addEventListener('loadend', () => {
        try { finish(entry, this.status, this.responseType === 'json' ? this.response : JSON.parse(this.responseText)); }
        catch (_) { finish(entry, 0, null); }
      }, { once: true });
      return send.apply(this, arguments);
    };
    if (win.fetch) {
      const fetch = win.fetch;
      win.fetch = async function (input, init) {
        const url = typeof input === 'string' ? input : input.url || String(input);
        try {
          const u = new URL(url, win.location.href);
          if (u.origin === win.location.origin && /\/backendg[12]\//i.test(u.pathname)) {
            new win.Headers(init?.headers || input.headers).forEach((v, k) => takeBranch(k, v));
          }
        } catch (_) {}
        const entry = describe(url, init?.method || input.method || 'GET');
        try {
          const response = await fetch.apply(this, arguments);
          if (entry) response.clone().json().then(data => finish(entry, response.status, data)).catch(() => finish(entry, 0, null));
          return response;
        } catch (error) { finish(entry, 0, null); throw error; }
      };
    }
    return {
      get sequence() { return sequence; },
      branch() {
        if (branchId) return branchId;
        for (const storage of [win.sessionStorage, win.localStorage]) {
          try {
            for (let i = 0; i < storage.length; i++) {
              const key = storage.key(i);
              if (!/^cobedenim_(?:current)?branchid$/i.test(key)) continue;
              const raw = storage.getItem(key); let value = raw;
              try { value = JSON.parse(raw); } catch (_) {}
              if (/^[\da-f-]{36}$/i.test(String(value))) return String(value).toLowerCase();
            }
          } catch (_) {}
        }
        return '';
      },
      completed(kind, itemId, after) {
        const found = reads.filter(r => r.kind === kind && r.itemId === itemId && r.sequence > after);
        if (found.some(r => r.done && !r.ok)) throw new Error('MISA trả lỗi khi tải tồn kho hoặc đơn vị tính.');
        if (!found.length || found.some(r => !r.done)) return null;
        return found[found.length - 1];
      }
    };
  }
  function createAdapter(win, network) {
    let draft, bundle;
    function discover() {
      const candidates = [...win.document.querySelectorAll('[id^="frmAuditwardDetail-"]')]
        .filter(el => el.getClientRects().length && win.Ext?.getCmp(el.id));
      const windows = candidates.map(el => win.Ext.getCmp(el.id)).filter(c => !c.destroyed);
      if (windows.length !== 1) throw new Error('Hãy mở duy nhất một phiếu Thêm mới / Sửa kiểm kê kho.');
      const form = windows[0];
      const save = form.query('button').filter(b => normal(b.text) === 'luu' && !b.disabled);
      if (!save.length) throw new Error('Phiếu chưa ở chế độ sửa. Chọn Thêm mới hoặc Sửa trước.');
      const grids = form.query('gridpanel').filter(g => {
        const columns = g.getColumnManager?.().getColumns() || [];
        return columns.some(c => c.dataIndex && normal(c.text) === 'ma sku') &&
          columns.some(c => c.dataIndex && normal(c.text).includes('kiem ke'));
      });
      if (grids.length !== 1) throw new Error('Không xác định được duy nhất bảng hàng hóa kiểm kê.');
      const grid = grids[0], columns = grid.getColumnManager().getColumns().filter(c => !c.hidden && (!c.isVisible || c.isVisible(true)));
      const sku = columns.filter(c => c.dataIndex === 'InventoryItemID' && normal(c.text) === 'ma sku');
      const qty = columns.filter(c => c.dataIndex === 'QuantityAudit' && normal(c.text) === 'kiem ke');
      const plugin = grid.findPlugin?.('cellediting') || grid.editingPlugin;
      const store = grid.getStore();
      if (sku.length !== 1 || qty.length !== 1 || !plugin?.startEdit || !plugin.completeEdit || store.autoSync) {
        throw new Error('Bảng MISA không hỗ trợ điền an toàn ở phiên bản giao diện này.');
      }
      return { form, grid, sku: sku[0], qty: qty[0], plugin, store };
    }
    function current(check) {
      check();
      if (network.branch() !== bundle.branchId) throw new Error('Chi nhánh đã thay đổi hoặc chưa xác định được.');
      const now = discover();
      if (now.form !== draft.form || now.grid !== draft.grid || now.store !== draft.store) throw new Error('Phiếu kiểm kê đã thay đổi.');
      return now;
    }
    async function wait(test, check, message, timeout = 15000, stableMs = 0) {
      const end = Date.now() + timeout;
      let stableSince = 0;
      while (Date.now() < end) {
        current(check);
        const value = test();
        if (value) {
          if (!stableSince) stableSince = Date.now();
          if (Date.now() - stableSince >= stableMs) return value;
        } else stableSince = 0;
        await new Promise(resolve => win.setTimeout(resolve, 100));
      }
      throw new Error(message);
    }
    function records() { return draft.store.getRange(); }
    function editor(record, column) {
      if (draft.plugin.startEdit(record, column) === false) throw new Error('Không mở được ô nhập liệu MISA.');
      const active = draft.plugin.getActiveEditor?.() || draft.plugin.activeEditor;
      const field = active?.field || draft.plugin.getEditor?.(record, column)?.field;
      if (!field || field.disabled || field.readOnly) throw new Error('Ô nhập liệu không thể chỉnh sửa.');
      return field;
    }
    function ready(record, row) {
      return Domain.skuKey(record.get('SKUCode')) === row.sku && record.get('InventoryItemID') &&
        record.get('UnitID') && record.get('UnitName');
    }
    return {
      probe() { const d = discover(); return { branchId: network.branch(), title: d.form.title || 'Kiểm kê kho' }; },
      async prepare(input, check) {
        bundle = input; draft = discover(); current(check);
        if (draft.plugin.editing) throw new Error('Hãy hoàn tất ô đang nhập trên MISA trước khi bắt đầu.');
        const seen = new Set();
        for (const r of records()) {
          const sku = Domain.skuKey(r.get('SKUCode'));
          if (sku && seen.has(sku)) throw new Error(`Phiếu MISA đang có SKU trùng: ${sku}.`);
          if (sku) seen.add(sku);
        }
      },
      async fill(row, { overwrite, check }) {
        current(check);
        const existing = records().filter(r => Domain.skuKey(r.get('SKUCode')) === row.sku);
        if (existing.length > 1) throw new Error('SKU xuất hiện nhiều lần trên phiếu.');
        let record = existing[0];
        if (record) {
          if (!ready(record, row)) throw new Error('Dòng có sẵn chưa đủ thông tin sản phẩm / đơn vị.');
          const units = network.completed('units', record.get('InventoryItemID'), -1);
          const stock = network.completed('stock', record.get('InventoryItemID'), -1);
          if (!units || !stock) throw new Error('Dòng có sẵn chưa xác minh xong đơn vị gốc và tồn kho. Chọn lại SKU trên MISA rồi thử lại.');
          const base = Domain.baseUnit(units.units, record.get('InventoryItemID'));
          if (record.get('UnitID') !== base.UnitID) throw new Error('Đơn vị của dòng có sẵn khác đơn vị gốc.');
          if (typeof record.get(draft.qty.dataIndex) !== 'boolean' && record.get(draft.qty.dataIndex) !== null && record.get(draft.qty.dataIndex) !== '' &&
              Number(record.get(draft.qty.dataIndex)) === row.quantity) return 'unchanged';
          if (!overwrite) throw new Error('SKU đã có trên phiếu với số lượng khác. Bật tùy chọn cập nhật dòng có sẵn nếu muốn thay thế.');
        } else {
          const blanks = records().filter(r => !Domain.skuKey(r.get('SKUCode')) &&
            (!r.get('InventoryItemID') || /^00000000-0000-0000-0000-000000000000$/i.test(r.get('InventoryItemID'))));
          if (blanks.length !== 1) throw new Error('Cần đúng một dòng trống trong phiếu để thêm SKU.');
          record = blanks[0];
          const field = editor(record, draft.sku);
          if (field.displayField !== 'SKUCode' || field.valueField !== 'InventoryItemID' || typeof field.doQuery !== 'function' || typeof field.setRawValue !== 'function' || !field.getStore) {
            throw new Error('Ô SKU MISA chưa hỗ trợ bộ chọn hiện tại.');
          }
          const before = network.sequence;
          field.focus(); field.setRawValue(row.sku);
          field.doQuery(row.sku, false, true);
          const match = await wait(() => {
            const store = field.getStore();
            if (store.isLoading?.() || field.lastQuery !== row.sku) return null;
            const items = store.getRange();
            if (!items.some(r => Domain.skuKey(r.get('SKUCode')) === row.sku)) return null;
            return Domain.exactRecord(items, row.sku, (r, k) => r.get(k));
          }, check, 'Không tìm thấy SKU khớp chính xác trong danh sách MISA.');
          const picker = field.getPicker?.();
          const node = picker?.getNode?.(match);
          if (!node || !node.getClientRects().length) throw new Error('Danh sách chọn SKU chưa sẵn sàng.');
          current(check);
          for (const type of ['mousedown', 'mouseup', 'click']) node.dispatchEvent(new win.MouseEvent(type, { bubbles: true, cancelable: true, button: 0, view: win }));
          const itemId = match.get('InventoryItemID');
          if (Number(match.get('ManageType') || 0) !== 0) throw new Error('Hàng quản lý lô / serial cần kiểm kê trực tiếp trên MISA.');
          await wait(() => {
            const units = network.completed('units', itemId, before);
            const stock = network.completed('stock', itemId, before);
            if (!units || !stock || !ready(record, row)) return false;
            const base = Domain.baseUnit(units.units, itemId);
            if (record.get('InventoryItemID') !== itemId || record.get('UnitID') !== base.UnitID) {
              throw new Error('Mã hàng hoặc đơn vị trên dòng không khớp kết quả đã chọn.');
            }
            return true;
          }, check, 'Hết thời gian chờ MISA nhận sản phẩm, tồn kho và đơn vị tính.', 15000, 600);
          draft.plugin.completeEdit();
        }
        current(check);
        if (Number(record.get('ManageType') || 0) !== 0) throw new Error('Hàng quản lý lô / serial cần kiểm kê trực tiếp trên MISA.');
        const expectedUnitId = record.get('UnitID');
        const field = editor(record, draft.qty);
        if (typeof field.setValue !== 'function') throw new Error('Không nhập được số lượng kiểm kê.');
        field.setValue(row.quantity);
        if (field.isValid && !field.isValid()) throw new Error('Số lượng bị MISA từ chối.');
        current(check); draft.plugin.completeEdit();
        await wait(() => !draft.plugin.editing && ready(record, row) && record.get('UnitID') === expectedUnitId &&
          network.completed('stock', record.get('InventoryItemID'), -1) && network.completed('units', record.get('InventoryItemID'), -1) &&
          record.get(draft.qty.dataIndex) !== null && record.get(draft.qty.dataIndex) !== '' &&
          Number(record.get(draft.qty.dataIndex)) === row.quantity,
        check, 'MISA chưa ghi nhận ổn định số lượng kiểm kê.', 15000, 1200);
        return 'filled';
      }
    };
  }
  function install(win) {
    if (win.origin === 'null' || !/^https?:\/\//.test(win.location.origin || '')) return;
    if (win.location.hostname !== 'cobedenim.mshopkeeper.vn' || win.__CTV_STOCKTAKE_MAIN__) return;
    win.__CTV_STOCKTAKE_MAIN__ = true;
    const network = observeReads(win);
    const adapter = createAdapter(win, network);
    let controller = null;
    // Human interaction with the MISA form stops automation before its next step.
    for (const type of ['pointerdown', 'keydown']) win.document.addEventListener(type, event => {
      if (controller && event.isTrusted && !event.composedPath().some(node => node.id === 'ctv-stocktake-host')) controller.abort();
    }, true);
    const reply = (id, payload) => win.postMessage({ type: 'CTV_STOCKTAKE_REPLY', id, payload }, win.location.origin);
    win.addEventListener('message', async event => {
      const data = event.data;
      if (event.source !== win || event.origin !== win.location.origin || data?.type !== 'CTV_STOCKTAKE_REQUEST' ||
          typeof data.id !== 'string' || data.id.length > 80) return;
      try {
        if (data.action === 'probe') reply(data.id, { ok: true, ...adapter.probe() });
        else if (data.action === 'stop') { controller?.abort(); reply(data.id, { ok: true }); }
        else if (data.action === 'run') {
          if (controller) throw new Error('Một lượt điền kiểm kê đang chạy.');
          controller = new AbortController();
          try {
            const result = await Domain.run(data.bundle, adapter, { overwrite: data.overwrite === true, signal: controller.signal,
              onProgress: payload => win.postMessage({ type: 'CTV_STOCKTAKE_PROGRESS', id: data.id, payload }, win.location.origin) });
            reply(data.id, { ok: true, ...result });
          } finally { controller = null; }
        }
      } catch (error) { reply(data.id, { ok: false, message: String(error.message || error) }); }
    });
  }
  return { normal, observeReads, createAdapter, install };
});
