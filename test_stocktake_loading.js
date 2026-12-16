const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const { execFileSync } = require('node:child_process');
const crypto = require('node:crypto');
const read = name => fs.readFileSync(require('node:path').join(__dirname, name), 'utf8');
const branchId = '11111111-1111-1111-1111-111111111111';
const data = { schema: 'cobe-stocktake-v1', companyCode: 'cobedenim', branchId, rows: [{ sku: 'ACC01-LK-L', quantity: 0 }] };

function uiHarness({ reports = null } = {}) {
  const nodes = new Map(), listeners = {}, pageListeners = {};
  let markup = '', attached = 0, stored = data;
  const node = () => ({ hidden: false, disabled: false, value: '', dataset: {}, children: [], style: {}, events: {},
    classList: { add() {}, remove() {} }, addEventListener(name, callback) { this.events[name] = callback; },
    replaceChildren(...children) { this.children = children; }, append(...children) { this.children.push(...children); },
    querySelectorAll(selector) {
      const matches = [];
      const visit = item => { for (const child of item.children || []) {
        if (child.type === 'checkbox' && (selector !== 'input:checked' || child.checked)) matches.push(child);
        visit(child);
      } }; visit(this); return matches;
    } });
  const element = id => { if (!nodes.has(id)) nodes.set(id, node()); return nodes.get(id); };
  const shadow = { getElementById: element, set innerHTML(html) { markup = html; } };
  const win = { location: { hostname: 'cobedenim.mshopkeeper.vn', origin: 'https://cobedenim.mshopkeeper.vn', pathname: '/main' },
    addEventListener(name, callback) { pageListeners[name] = callback; },
    postMessage(request) {
      if (request.action === 'probe') queueMicrotask(() => pageListeners.message({ source: win, origin: win.location.origin,
        data: { type: 'CTV_STOCKTAKE_REPLY', id: request.id, payload: { ok: true, branchId } } }));
    } };
  win.top = win;
  if (reports) Object.assign(win.location, { hostname: 'tra-cuu-misa.pages.dev', origin: 'https://tra-cuu-misa.pages.dev', pathname: '/admin-reports' });
  const document = { readyState: 'complete',
    getElementById() { return attached ? {} : null; },
    createElement() { return { ...node(), attachShadow: () => shadow }; },
    body: { append() { attached++; } }, addEventListener() {} };
  const chrome = { runtime: { id: 'our-extension', onMessage: { addListener(callback) { listeners.open = callback; } },
    async sendMessage(message) {
      assert.equal(message.action, 'CTV_STOCKTAKE_TRANSFER_GET'); return { success: true, bundle: stored };
    } } };
  const context = { window: win, location: win.location, document, chrome, console, crypto, URL, setTimeout, clearTimeout,
    // Simulate browser pages/libraries with CommonJS-like globals. The entry must
    // not depend on, overwrite or export its core into these unrelated objects.
    module: { exports: { foreign: true } }, require() { throw Error('Foreign require used'); },
    async fetch(path) {
      if (path === '/api/staff-auth/me') return { ok: true, json: async () => ({ user: { role: 'admin', mustChangePassword: false } }) };
      assert.ok(path.includes('view=open'));
      return { ok: true, json: async () => ({ success: true, items: reports, totalPages: 1 }) };
    } };
  vm.runInNewContext(read('content/stocktake-content.entry.js'), context);
  return { element, context, get attached() { return attached; }, get markup() { return markup; },
    open(sender = { id: 'our-extension' }) {
      let response; listeners.open({ action: 'CTV_STOCKTAKE_OPEN' }, sender, result => { response = result; }); return response;
    }, setStored(value) { stored = value; } };
}

test('generated entries match current source and are referenced in the right MV3 worlds', () => {
  execFileSync(process.execPath, ['tools/build_stocktake.js', '--check'], { cwd: __dirname, stdio: 'pipe' });
  const manifest = JSON.parse(read('manifest.json'));
  assert.ok(manifest.content_scripts.some(s => s.world === 'MAIN' && s.js.includes('content/stocktake-page.entry.js')));
  assert.ok(manifest.content_scripts.some(s => !s.world && s.js.includes('content/stocktake-content.entry.js')));
  assert.ok(read('service-worker.js').includes("importScripts('content/stocktake-worker.entry.js')"));
});
test('content entry opens only from extension message, without a floating button', () => {
  const h = uiHarness();
  assert.equal(h.attached, 0);
  assert.equal(h.open({ id: 'foreign' }), undefined); assert.equal(h.attached, 0);
  assert.equal(h.open().success, true); assert.equal(h.attached, 1);
  assert.ok(!h.markup.includes('id="toggle"'));
  for (const id of ['file', 'paste', 'parse']) assert.ok(!h.markup.includes(`id="${id}"`));
  assert.equal(h.element('panel').hidden, false);
  h.element('close').events.click(); assert.equal(h.element('panel').hidden, true);
  h.open(); assert.equal(h.attached, 1); assert.equal(h.element('panel').hidden, false);
});
test('receiving report data works with no global core, despite polluted module globals', async () => {
  const h = uiHarness(); h.open();
  assert.equal(h.context.CTVStocktake, undefined);
  assert.equal(h.context.module.exports.foreign, true);
  await h.element('receive').events.click();
  assert.equal(h.element('run').disabled, false);
  assert.equal(h.element('preview').children[0].children[0].textContent, 'ACC01-LK-L');
  assert.equal(h.element('preview').children[0].children[1].textContent, 0);
  assert.ok(!h.element('status').textContent.includes('undefined'));
});
test('invalid received data leaves autofill disabled with a readable validation error', async () => {
  const h = uiHarness(); h.open(); h.setStored({ ...data, rows: [{ sku: 'A-L', quantity: null }] });
  await h.element('receive').events.click();
  assert.equal(h.element('run').disabled, true);
  assert.equal(h.element('status').dataset.error, 'true');
  assert.ok(h.element('status').textContent.includes('Số lượng'));
});
test('select all and clear selection cover eligible reports and update the transfer button', async () => {
  const reports = ['none', 'mismatched', 'reconciled'].map((reconciliationStatus, i) => ({ id: 'r'+i,
    reportCode: 'BC'+i, productSku: 'SKU'+i, currentRevision: 1, countedAt: new Date().toISOString(), reconciliationStatus }));
  const h = uiHarness({ reports }); h.open();
  await h.element('loadReports').events.click();
  assert.equal(h.element('reports').children.length,2);
  assert.equal(h.element('selectionCount').textContent,'Đã chọn 0/2 báo cáo');
  assert.equal(h.element('transfer').disabled,true);
  h.element('selectAll').events.click();
  assert.equal(h.element('selectionCount').textContent,'Đã chọn 2/2 báo cáo');
  assert.equal(h.element('transfer').disabled,false); assert.equal(h.element('selectAll').disabled,true);
  h.element('reports').children[0].children[0].checked=false;
  h.element('reports').events.change();
  assert.equal(h.element('selectionCount').textContent,'Đã chọn 1/2 báo cáo');
  assert.equal(h.element('selectAll').disabled,false);
  h.element('clearSelection').events.click();
  assert.equal(h.element('selectionCount').textContent,'Đã chọn 0/2 báo cáo');
  assert.equal(h.element('transfer').disabled,true); assert.equal(h.element('clearSelection').disabled,true);
});
test('main entry installs its adapter independently of the isolated content world', () => {
  class XHR { open() {} send() {} setRequestHeader() {} }
  const win = { location: { hostname: 'cobedenim.mshopkeeper.vn', origin: 'https://cobedenim.mshopkeeper.vn' },
    XMLHttpRequest: XHR, document: { addEventListener() {} }, addEventListener() {} };
  const context = { window: win, URL, module: { exports: {} }, require() { throw Error('Foreign require used'); } };
  vm.runInNewContext(read('content/stocktake-page.entry.js'), context);
  assert.equal(win.__CTV_STOCKTAKE_MAIN__, true);
});
test('worker entry loads its own validation core without any browser/content global', async () => {
  const self = {};
  vm.runInNewContext(read('content/stocktake-worker.entry.js'), { self, URL, module: { exports: {} }, require() { throw Error('Foreign require used'); } });
  let saved;
  const response = await self.CTVStocktakeTransfer.handle({ action: 'CTV_STOCKTAKE_TRANSFER_SET', bundle: data },
    { id: 'extension', tab: { id: 1 }, frameId: 0, url: 'https://tra-cuu-misa.pages.dev/admin-reports' },
    { runtime: { id: 'extension' }, storage: { session: { async set(value) { saved = value; } } } });
  assert.equal(response.success, true); assert.equal(saved.ctvStocktakeTransfer.rows[0].quantity, 0);
});

async function popup(url, send = async () => ({ success: true })) {
  const button = { addEventListener(name, callback) { this.click = callback; } }, feedback = {};
  let closed = false;
  const context = { document: { addEventListener(name, callback) { callback(); }, getElementById(id) { return id === 'btn-open-stocktake' ? button : feedback; } },
    chrome: { tabs: { query: async () => [{ id: 12, url }], sendMessage: send } }, URL,
    window: { close() { closed = true; } } };
  vm.runInNewContext(read('popup/stocktake-popup.js'), context);
  await button.click(); return { button, feedback, closed };
}
test('popup opens the current top-frame panel and closes only after acknowledgement', async () => {
  const r = await popup('https://cobedenim.mshopkeeper.vn/main', async (tabId, message, options) => {
    assert.equal(tabId, 12); assert.equal(message.action, 'CTV_STOCKTAKE_OPEN'); assert.equal(options.frameId, 0);
    return { success: true };
  });
  assert.equal(r.closed, true); assert.equal(r.button.disabled, false);
});
test('popup explains unsupported tabs and missing receivers without raw Chrome errors', async () => {
  const unsupported = await popup('https://example.org');
  assert.equal(unsupported.closed, false); assert.ok(unsupported.feedback.textContent.includes('Mở tab MISA'));
  const oldTab = await popup('https://tra-cuu-misa.pages.dev/admin-reports', async () => { throw Error('Receiving end does not exist'); });
  assert.equal(oldTab.closed, false); assert.ok(oldTab.feedback.textContent.includes('tải lại tab'));
  assert.ok(!oldTab.feedback.textContent.includes('Receiving end'));
});
