// Runs only on the shop's MISA page and the inventory report administration page.
(function () {
  'use strict';
  if (window.origin === 'null' || !/^https?:\/\//.test(location.origin || '')) return;
  const onMisa = location.hostname === 'cobedenim.mshopkeeper.vn';
  const onReports = (location.origin === 'https://tra-cuu-misa.pages.dev' || location.origin === 'http://localhost:3000' ||
    location.origin === 'http://127.0.0.1:3000') && /^\/admin-reports(?:\.html)?\/?$/.test(location.pathname);
  if ((!onMisa && !onReports) || window.top !== window || window.__CTV_STOCKTAKE_UI__) return;
  window.__CTV_STOCKTAKE_UI__ = true;
  // The packaged entry supplies a private core in the same script execution.
  const D = typeof ctvStocktakeDomain !== 'undefined' ? ctvStocktakeDomain : globalThis.CTVStocktake;
  const pending = new Map();
  let root, bundle = null, busy = false, runId = '', selectedReports = [];
  function rpc(action, extra = {}) {
    const id = crypto.randomUUID();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { pending.delete(id); reject(new Error('Chưa nhận được phản hồi từ trang MISA. Tải lại trang sau khi cập nhật extension.')); }, action === 'run' ? 3600000 : 8000);
      pending.set(id, { resolve, reject, timer });
      if (action === 'run') runId = id;
      window.postMessage({ type: 'CTV_STOCKTAKE_REQUEST', id, action, ...extra }, location.origin);
    });
  }
  window.addEventListener('message', event => {
    if (event.source !== window || event.origin !== location.origin || !event.data) return;
    const { type, id, payload } = event.data;
    if (type === 'CTV_STOCKTAKE_REPLY' && pending.has(id)) {
      const item = pending.get(id); pending.delete(id); clearTimeout(item.timer);
      if (payload?.ok) item.resolve(payload); else item.reject(new Error(payload?.message || 'Không thực hiện được.'));
    } else if (type === 'CTV_STOCKTAKE_PROGRESS' && busy && id === runId) {
      status(`${payload.results.length}/${bundle.rows.length} · ${payload.sku}: ${payload.message}`);
    }
  });
  const el = id => root.getElementById(id);
  function status(text, error = false) {
    el('status').textContent = text; el('status').dataset.error = String(error);
  }
  function preview(next) {
    bundle = D.validateBundle(next);
    el('preview').replaceChildren();
    for (const row of bundle.rows) {
      const tr = document.createElement('tr');
      for (const value of [row.sku, row.quantity, row.reportCode || 'Nhập thủ công']) {
        const td = document.createElement('td'); td.textContent = value; tr.append(td);
      }
      el('preview').append(tr);
    }
    el('previewWrap').hidden = false;
    el('run').disabled = false;
    status(`${bundle.rows.length} SKU · Chi nhánh ${bundle.branchId}${bundle.createdAt ? ' · Tạo lúc ' + new Date(bundle.createdAt).toLocaleString('vi-VN') : ''}. Kiểm tra số lượng trước khi điền.`);
  }
  async function getJson(path) {
    const response = await fetch(path, { credentials: 'same-origin', cache: 'no-store', headers: { accept: 'application/json' } });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.success) throw new Error(data.message || 'Vui lòng đăng nhập tài khoản quản trị viên.');
    return data;
  }
  async function loadReports() {
    selectedReports = []; el('reports').replaceChildren();
    syncSelection(); status('Đang tải báo cáo đã duyệt…');
    const me = await fetch('/api/staff-auth/me', { credentials: 'same-origin', cache: 'no-store' });
    const identity = await me.json();
    if (!me.ok || identity.user?.role !== 'admin' || identity.user.mustChangePassword) throw new Error('Cần đăng nhập admin và hoàn tất đổi mật khẩu tạm.');
    let page = 1;
    do {
      const data = await getJson(`/api/admin/stock-reports?view=open&status=awaiting_misa_check&reportType=size_quantities&limit=50&page=${page}`);
      selectedReports.push(...data.items.filter(r => ['none', 'mismatched', 'failed'].includes(r.reconciliationStatus || 'none')));
      if (page >= data.totalPages) break;
      if (++page > 20) throw new Error('Có quá nhiều báo cáo. Hãy xử lý bớt trước khi chuyển.');
    } while (true);
    for (const report of selectedReports) {
      const label = document.createElement('label'); label.className = 'report-row';
      const input = document.createElement('input'); input.type = 'checkbox'; input.value = report.id;
      const span = document.createElement('span');
      span.textContent = `${report.reportCode} · ${report.productSku} · Rev ${report.currentRevision} · ${new Date(report.countedAt).toLocaleString('vi-VN')}${report.scope ? ' · ' + report.scope : ''}`;
      label.append(input, span); el('reports').append(label);
    }
    syncSelection();
    status(selectedReports.length ? 'Chọn báo cáo cần điền. Không chọn hai báo cáo có cùng SKU hoặc khác phạm vi kiểm đếm.' : 'Chưa có báo cáo số lượng từng size đã duyệt, đang chờ kiểm kê MISA.');
  }
  function syncSelection() {
    const inputs = [...el('reports').querySelectorAll('input[type="checkbox"]')];
    const checked = inputs.filter(input => input.checked).length;
    el('selectionCount').textContent = `Đã chọn ${checked}/${inputs.length} báo cáo`;
    el('selectAll').disabled = busy || !inputs.length || checked === inputs.length;
    el('clearSelection').disabled = busy || checked === 0;
    el('transfer').disabled = busy || checked === 0;
  }
  function setSelection(checked) {
    for (const input of el('reports').querySelectorAll('input[type="checkbox"]')) input.checked = checked;
    syncSelection();
  }
  async function transferReports() {
    const ids = [...el('reports').querySelectorAll('input:checked')].map(input => input.value);
    if (!ids.length) throw new Error('Hãy chọn báo cáo cần chuyển.');
    const reports = [];
    for (const id of ids) {
      const data = await getJson(`/api/admin/stock-reports/${encodeURIComponent(id)}`);
      if (['queued', 'running'].includes(data.latestJob?.status)) throw new Error('Báo cáo đang đối soát. Chờ hoàn tất trước.');
      const listed = selectedReports.find(r => r.id === id);
      if (data.report.currentRevision !== listed.currentRevision) throw new Error('Báo cáo đã đổi phiên bản. Tải lại danh sách để kiểm tra.');
      reports.push(data.report);
    }
    const next = D.fromReports(reports);
    const result = await chrome.runtime.sendMessage({ action: 'CTV_STOCKTAKE_TRANSFER_SET', bundle: next });
    if (!result?.success) throw new Error(result?.error || 'Không chuyển được dữ liệu vào extension.');
    preview(next);
    status(`Đã chuyển ${next.rows.length} SKU vào extension. Sang tab MISA → mở phiếu kiểm kê → bấm “Điền kiểm kê” → “Lấy dữ liệu đã chuyển”.`);
  }
  function setBusy(value) {
    busy = value;
    for (const id of ['run', 'receive', 'overwrite', 'loadReports', 'transfer', 'selectAll', 'clearSelection', 'close']) {
      const element = el(id); if (element) element.disabled = value || (id === 'run' && !bundle);
    }
    el('stop').hidden = !value;
    if (!value) syncSelection();
  }
  async function run() {
    if (busy || !bundle) return;
    setBusy(true); el('panel').classList.add('running');
    try {
      const probe = await rpc('probe');
      if (probe.branchId !== bundle.branchId) throw new Error('Chi nhánh MISA khác chi nhánh của dữ liệu kiểm kê.');
      const result = await rpc('run', { bundle, overwrite: el('overwrite').checked });
      status(result.message, !result.completed);
      el('results').replaceChildren();
      for (const row of result.results) {
        const line = document.createElement('div');
        line.textContent = `${row.sku}: ${row.status === 'filled' ? 'Đã điền ' + row.quantity : row.status === 'unchanged' ? 'Đã đúng, giữ nguyên' : 'Dừng · ' + row.message}`;
        el('results').append(line);
      }
      if (result.remaining) { const line = document.createElement('div'); line.textContent = `${result.remaining} SKU chưa thực hiện.`; el('results').append(line); }
    } finally { setBusy(false); el('panel').classList.remove('running'); }
  }
  function mount() {
    if (document.getElementById('ctv-stocktake-host')) return;
    const host = document.createElement('div'); host.id = 'ctv-stocktake-host';
    root = host.attachShadow({ mode: 'open' });
    root.innerHTML = `<style>
      :host{all:initial;font-family:Arial,sans-serif;color:#172033;font-size:14px}
      *{box-sizing:border-box} [hidden]{display:none!important}
      button{font:inherit;cursor:pointer;border:1px solid #cbd5e1;background:#fff;color:#172033;border-radius:8px;padding:10px 13px}
      button:disabled{opacity:.5;cursor:default}button:focus-visible,input:focus-visible{outline:2px solid #2563eb;outline-offset:2px}
      #panel{position:fixed;right:18px;top:80px;z-index:2147483601;width:min(580px,calc(100vw - 36px));max-height:calc(100dvh - 100px);overflow:auto;background:#fff;border:1px solid #cbd5e1;border-radius:14px;box-shadow:0 16px 60px #0005;padding:20px}
      #panel.running{width:min(360px,calc(100vw - 36px));opacity:.96}#panel.running .input-section,#panel.running #previewWrap{display:none}
      header{display:flex;align-items:center;justify-content:space-between;gap:12px}h2{font-size:19px;margin:0}p{font-size:13px;line-height:1.6;color:#475569;margin:12px 0}
      input[type=checkbox]{margin-right:8px}
      .actions{display:flex;flex-wrap:wrap;gap:8px;margin-top:12px}.primary{background:#1d4ed8;color:#fff;border-color:#1d4ed8}.danger{color:#be123c}
      #status{white-space:pre-wrap;font-size:13px;line-height:1.6;margin:14px 0;padding:12px;border-radius:8px;background:#eff6ff;overflow-wrap:anywhere}#status[data-error=true]{background:#fff1f2;color:#9f1239}
      #previewWrap{max-height:230px;overflow:auto;margin:12px 0;border:1px solid #e2e8f0;border-radius:8px}table{width:100%;border-collapse:collapse;font-size:12px}td,th{padding:9px;text-align:left;white-space:nowrap;border-bottom:1px solid #e2e8f0}th{position:sticky;top:0;background:#f8fafc}
      #reports{max-height:240px;overflow:auto}.report-row{display:flex;align-items:flex-start;padding:12px 0;border-bottom:1px solid #e2e8f0;font-size:13px;line-height:1.5}
      #results{font-size:12px;line-height:1.8;max-height:180px;overflow:auto}label{font-size:13px;line-height:1.6}
    </style>
    <section id="panel" aria-label="Điền phiếu kiểm kê" hidden>
      <header><h2>Điền phiếu kiểm kê</h2><button id="close" type="button" aria-label="Đóng bảng kiểm kê">×</button></header>
      <p>Chỉ điền SKU và số lượng thực đếm. Bạn tự kiểm tra rồi bấm <b>Lưu / Xử lý</b> trên MISA.</p>
      <div class="input-section">
        <div ${onMisa ? 'hidden' : ''}>
          <button id="loadReports" type="button">Tải báo cáo đã duyệt</button>
          <div class="actions"><button id="selectAll" type="button" disabled>Chọn tất cả</button><button id="clearSelection" type="button" disabled>Bỏ chọn tất cả</button></div>
          <p id="selectionCount" aria-live="polite">Đã chọn 0/0 báo cáo</p>
          <div id="reports"></div><button id="transfer" type="button" disabled>Chuyển báo cáo đã chọn</button>
        </div>
        <div ${onMisa ? '' : 'hidden'}>
          <button id="receive" type="button">Lấy dữ liệu đã chuyển</button>
        </div>
      </div>
      <div id="previewWrap" hidden><table><thead><tr><th>SKU</th><th>Kiểm kê</th><th>Báo cáo</th></tr></thead><tbody id="preview"></tbody></table></div>
      <div id="status" role="status" aria-live="polite">Mở phiếu MISA ở chế độ Thêm mới hoặc Sửa trước khi điền. Trong lúc chạy, không thao tác trên phiếu.</div>
      <div ${onMisa ? '' : 'hidden'}>
        <label><input id="overwrite" type="checkbox">Cho phép thay số lượng các SKU đã có trên phiếu</label>
        <div class="actions"><button id="run" class="primary" type="button" disabled>Điền vào phiếu đang mở</button><button id="stop" class="danger" type="button" hidden>Dừng</button></div>
      </div>
      <div id="results"></div>
    </section>`;
    document.body.append(host);
    el('close').addEventListener('click', () => { if (!busy) el('panel').hidden = true; });
    const handle = fn => async () => { try { await fn(); } catch (error) { status(error.message || 'Không thực hiện được.', true); } };
    el('loadReports').addEventListener('click', handle(loadReports));
    el('selectAll').addEventListener('click', () => setSelection(true));
    el('clearSelection').addEventListener('click', () => setSelection(false));
    el('reports').addEventListener('change', syncSelection);
    el('transfer').addEventListener('click', handle(transferReports));
    el('receive').addEventListener('click', handle(async () => {
      bundle = null; el('run').disabled = true; el('previewWrap').hidden = true;
      const data = await chrome.runtime.sendMessage({ action: 'CTV_STOCKTAKE_TRANSFER_GET' });
      if (!data?.success) throw new Error(data?.error || 'Không đọc được dữ liệu trong extension.');
      if (!data.bundle) throw new Error('Chưa có dữ liệu. Chọn báo cáo ở trang quản trị tra cứu và bấm Chuyển báo cáo đã chọn.');
      preview(data.bundle);
    }));
    el('run').addEventListener('click', handle(run));
    el('stop').addEventListener('click', handle(async () => { status('Đang dừng. Những dòng đã điền vẫn còn trên phiếu để bạn kiểm tra.'); await rpc('stop'); }));
  }
  // The panel is created only when explicitly opened from the extension popup.
  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message?.action !== 'CTV_STOCKTAKE_OPEN' || sender.id !== chrome.runtime.id) return;
    const open = () => {
      try {
        if (!D || typeof D.validateBundle !== 'function') throw new Error('Module kiểm kê chưa sẵn sàng. Reload extension rồi tải lại trang.');
        mount(); el('panel').hidden = false;
        sendResponse({ success: true });
      } catch (error) { sendResponse({ success: false, error: error.message }); }
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', open, { once: true }); else open();
    return true;
  });
})();
