const test = require('node:test');
const assert = require('node:assert/strict');
const D = require('./content/stocktake-domain.js');
const Main = require('./content/stocktake-main.js');
const Transfer = require('./content/stocktake-transfer.js');
const branchId = '11111111-1111-1111-1111-111111111111';
const bundle = rows => D.validateBundle({ schema: 'cobe-stocktake-v1', companyCode: 'cobedenim', branchId, rows });
const unit = { InventoryItemID: 'item-L', UnitID: 'unit', UnitName: 'Chiếc', IsBaseUnit: true, Inactive: false, ConvertRate: 1, ConvertRateOperator: 'MUL' };
const report = overrides => ({ id: 'report', reportCode: 'KK-TEST', branchId, reportType: 'size_quantities',
  status: 'awaiting_misa_check', reconciliationStatus: 'none', currentRevision: 2,
  payload: { items: [{ skuVariant: 'ACC01-LK-L', countedQty: 0 }] }, ...overrides });

test('report export preserves exact variant SKU, revision, zero and branch', () => {
  const out = D.fromReports([report()]);
  assert.deepEqual(out.rows[0], { sku: 'ACC01-LK-L', quantity: 0, reportCode: 'KK-TEST', revision: 2 });
  assert.equal(out.branchId, branchId);
});
test('no quantities are inferred for presence, totals, unapproved or completed reports', () => {
  for (const overrides of [{ reportType: 'available_sizes' }, { reportType: 'total_quantity' }, { status: 'pending' },
    { reconciliationStatus: 'matched' }, { reconciliationStatus: 'running' }]) assert.throws(() => D.fromReports([report(overrides)]));
  assert.throws(() => D.fromReports([report(), report({ branchId: '22222222-2222-2222-2222-222222222222' })]));
});
test('invalid and duplicate counts never silently become zero or get added together', () => {
  for (const quantity of ['', ' ', null, true, -1, 1.5, '1,000', '2e2', 100001]) assert.throws(() => bundle([{ sku: 'A-L', quantity }]));
  assert.throws(() => bundle([{ sku: 'A-L', quantity: 1 }, { sku: 'a-l', quantity: 1 }]));
  assert.throws(() => D.fromText('A-L\t', branchId));
  assert.equal(D.fromText('SKU\tSố lượng\nA-L\t0\nA-M\t2', branchId).rows[0].quantity, 0);
  assert.throws(() => D.fromText('A-L\t2\t4', branchId));
});
test('exact SKU matching refuses parent codes, prefixes and duplicate IDs', () => {
  const rows = [{ SKUCode: 'ACC01-LK-L', InventoryItemID: 'L' }, { SKUCode: 'ACC01-LK-M', InventoryItemID: 'M' }];
  assert.equal(D.exactRecord(rows, 'acc01-lk-l').InventoryItemID, 'L');
  assert.throws(() => D.exactRecord(rows, 'ACC01-LK'));
  assert.throws(() => D.exactRecord([...rows, rows[0]], 'ACC01-LK-L'));
});
test('only one active base unit with factor one is usable', () => {
  assert.equal(D.baseUnit([unit], 'item-L').UnitID, 'unit');
  for (const change of [{ Inactive: true }, { IsBaseUnit: false }, { ConvertRate: 12 }, { InventoryItemID: 'other' }]) {
    assert.throws(() => D.baseUnit([{ ...unit, ...change }], 'item-L'));
  }
  assert.throws(() => D.baseUnit([unit, unit], 'item-L'));
});

function fixture({ branch = branchId, duplicate = false, wrongUnit = false, wrongSelection = false, unitFailure = false, overwriteRecord = false, rejectQuantity = false } = {}) {
  class Record {
    constructor(data) { this.data = data; }
    get(k) { return this.data[k]; }
  }
  const record = new Record(overwriteRecord ? { SKUCode: 'ACC01-LK-L', InventoryItemID: 'item-L', UnitID: 'unit', UnitName: 'Chiếc', QuantityAudit: 5 } : { QuantityAudit: 0 });
  const rows = duplicate ? [record, record] : [record];
  const item = new Record({ SKUCode: 'ACC01-LK-L', InventoryItemID: 'item-L' });
  let selected = false, activeColumn = null, pendingQty, saves = 0;
  const network = { sequence: 0, branch: () => branch,
    completed(kind) { if (unitFailure) throw Error('Synthetic read failure');
      if (!selected && !overwriteRecord) return null;
      return kind === 'units' ? { units: [unit] } : { done: true };
    } };
  const sku = { text: 'Mã SKU', dataIndex: 'InventoryItemID' }, qty = { text: 'Kiểm kê', dataIndex: 'QuantityAudit' };
  const field = { displayField: 'SKUCode', valueField: 'InventoryItemID', focus() {}, setRawValue() {}, doQuery(value) { this.lastQuery = value; },
    getStore: () => ({ isLoading: () => false, getRange: () => [item] }),
    getPicker: () => ({ getNode: () => ({ getClientRects: () => [1], dispatchEvent(event) {
      if (event.type === 'click') { selected = true; Object.assign(record.data, { SKUCode: wrongSelection ? 'OTHER' : 'ACC01-LK-L',
        InventoryItemID: 'item-L', UnitID: wrongUnit ? 'box' : 'unit', UnitName: 'Chiếc' }); }
    } }) }),
    setValue(value) { pendingQty = value; }, isValid: () => !rejectQuantity };
  const plugin = { editing: false,
    startEdit(r, column) { activeColumn = column; this.editing = true; this.activeEditor = { field }; },
    completeEdit() { if (activeColumn === qty) record.data.QuantityAudit = pendingQty; this.editing = false; } };
  const store = { getRange: () => rows, sync() { saves++; throw Error('Must not save'); } };
  const grid = { getColumnManager: () => ({ getColumns: () => [sku, qty,
    { text: 'Mã SKU', dataIndex: 'InventoryItemID', hidden: true },
    { text: 'Kiểm kê', dataIndex: 'ValueInAudit', isVisible: () => false }]
  }), findPlugin: () => plugin, getStore: () => store };
  const form = { title: 'Thêm mới kiểm kê kho', query: type => type === 'button' ? [{ text: 'Lưu', disabled: false, click() { saves++; } }] : [grid] };
  const win = { document: { querySelectorAll: () => [{ id: 'frmAuditwardDetail-1', getClientRects: () => [1] }] },
    Ext: { getCmp: () => form }, setTimeout: fn => setTimeout(fn, 0), MouseEvent: class { constructor(type) { this.type = type; } } };
  return { adapter: Main.createAdapter(win, network), record, network, get saves() { return saves; } };
}
test('Ext adapter selects exact picker record, waits for reads, commits zero and never saves', async () => {
  const f = fixture();
  const out = await D.run(bundle([{ sku: 'ACC01-LK-L', quantity: 0 }]), f.adapter);
  assert.equal(out.completed, true); assert.equal(f.record.data.QuantityAudit, 0); assert.equal(f.saves, 0);
});
test('existing quantity conflicts stop by default; explicit overwrite changes only the counted field', async () => {
  const f = fixture({ overwriteRecord: true });
  const input = bundle([{ sku: 'ACC01-LK-L', quantity: 2 }]);
  assert.equal((await D.run(input, f.adapter)).completed, false); assert.equal(f.record.data.QuantityAudit, 5);
  assert.equal((await D.run(input, f.adapter, { overwrite: true })).completed, true);
  assert.equal(f.record.data.QuantityAudit, 2); assert.equal(f.saves, 0);
});
test('branch mismatch fails before any SKU or quantity changes', async () => {
  const f = fixture({ branch: '22222222-2222-2222-2222-222222222222' });
  await assert.rejects(D.run(bundle([{ sku: 'ACC01-LK-L', quantity: 2 }]), f.adapter), /Chi nhánh/);
  assert.equal(f.record.data.SKUCode, undefined);
});
test('unit mismatch, failed reads and rejected quantities stop without completing the batch', async () => {
  for (const options of [{ wrongUnit: true }, { unitFailure: true }, { rejectQuantity: true }]) {
    const f = fixture(options);
    const out = await D.run(bundle([{ sku: 'ACC01-LK-L', quantity: 3 }]), f.adapter);
    assert.equal(out.completed, false); assert.equal(f.record.data.QuantityAudit, 0); assert.equal(f.saves, 0);
  }
});
test('runner stops at first error and reports unprocessed rows; cancellation never advances', async () => {
  const input = bundle([{ sku: 'A-L', quantity: 2 }, { sku: 'B-L', quantity: 3 }, { sku: 'C-L', quantity: 4 }]);
  const seen = [];
  const out = await D.run(input, { prepare() {}, fill(row) { seen.push(row.sku); if (row.sku === 'B-L') throw Error('Not found'); return 'filled'; } });
  assert.deepEqual(seen, ['A-L', 'B-L']); assert.equal(out.remaining, 1); assert.equal(out.results[0].status, 'filled');
  const controller = new AbortController(); const cancelled = [];
  await D.run(input, { prepare() {}, fill(row) { cancelled.push(row.sku); controller.abort(); } }, { signal: controller.signal });
  assert.deepEqual(cancelled, ['A-L']);
});
test('read observer captures only response metadata and does not rewrite requests', async () => {
  class XHR {
    open(method, url) { this.method = method; this.url = url; }
    setRequestHeader() {} addEventListener(name, fn) { this.done = fn; }
    send() { this.status = 200; this.responseType = 'json'; this.response = { Success: true, Code: 200, Data: [unit] }; this.done?.(); }
  }
  const win = { location: { href: 'https://cobedenim.mshopkeeper.vn/main', origin: 'https://cobedenim.mshopkeeper.vn' },
    XMLHttpRequest: XHR, sessionStorage: { length: 0 }, localStorage: { length: 0 } };
  const network = Main.observeReads(win); const xhr = new XHR();
  xhr.open('GET', '/backendg1/api/UnitConverts/GetUnitsByInventoryItemID?inventoryItemID=item-L');
  xhr.setRequestHeader('x-misa-branchid', branchId); xhr.send();
  assert.equal(network.branch(), branchId); assert.equal(network.completed('units', 'item-L', 0).units[0].UnitID, 'unit');
  assert.equal(xhr.method, 'GET'); assert.equal(xhr.url.includes('GetUnitsByInventoryItemID'), true);
});

test('transfer stays in trusted worker session storage and rejects other origins/frames', async () => {
  const data = {};
  const api = { runtime: { id: 'extension' }, storage: { session: {
    async set(values) { Object.assign(data, values); }, async get() { return data; }
  } } };
  const sender = { id: 'extension', tab: { id: 1 }, frameId: 0, url: 'https://tra-cuu-misa.pages.dev/admin-reports' };
  const set = { action: 'CTV_STOCKTAKE_TRANSFER_SET', bundle: { ...bundle([{ sku: 'A-L', quantity: 0 }]), token: 'must-not-persist' } };
  assert.equal((await Transfer.handle(set, sender, api)).success, true);
  const result = await Transfer.handle({ action: 'CTV_STOCKTAKE_TRANSFER_GET' }, { ...sender, url: 'https://cobedenim.mshopkeeper.vn/main' }, api);
  assert.equal(result.bundle.rows[0].quantity, 0); assert.equal(result.bundle.token, undefined);
  for (const bad of [{ ...sender, frameId: 1 }, { ...sender, id: 'other' }, { ...sender, url: 'https://other.pages.dev/admin-reports' }]) {
    await assert.rejects(Transfer.handle(set, bad, api));
  }
  await assert.rejects(Transfer.handle({ action: 'CTV_STOCKTAKE_TRANSFER_GET' }, sender, api));
});
