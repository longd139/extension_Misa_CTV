(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CTVStocktake = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  const MAX_ROWS = 200;
  const skuKey = value => String(value || '').trim().toUpperCase();
  function quantity(value) {
    if ((typeof value !== 'number' && typeof value !== 'string') ||
        !/^\d+$/.test(String(value).trim())) throw new Error('Số lượng phải là số nguyên từ 0 đến 100.000.');
    const n = Number(value);
    if (!Number.isSafeInteger(n) || n > 100000) throw new Error('Số lượng phải là số nguyên từ 0 đến 100.000.');
    return n;
  }
  function validateBundle(input) {
    if (!input || input.schema !== 'cobe-stocktake-v1' || input.companyCode !== 'cobedenim') {
      throw new Error('File không đúng định dạng phiếu kiểm kê Cobe Denim.');
    }
    if (typeof input.branchId !== 'string' || !/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(input.branchId)) {
      throw new Error('Thiếu chi nhánh hợp lệ của phiếu kiểm kê.');
    }
    if (!Array.isArray(input.rows) || !input.rows.length || input.rows.length > MAX_ROWS) {
      throw new Error(`Mỗi lượt cần từ 1 đến ${MAX_ROWS} SKU.`);
    }
    const seen = new Set();
    const rows = input.rows.map(row => {
      const sku = skuKey(row?.sku);
      if (!sku || sku.length > 128 || /[\s<>\x00-\x1f]/.test(sku)) throw new Error('SKU không hợp lệ.');
      if (seen.has(sku)) throw new Error(`SKU ${sku} xuất hiện nhiều lần. Chọn một báo cáo cho mỗi SKU, không cộng gộp tự động.`);
      seen.add(sku);
      return { sku, quantity: quantity(row.quantity), reportCode: String(row.reportCode || '').slice(0, 80),
        revision: Number.isSafeInteger(row.revision) ? row.revision : null };
    });
    return { schema: 'cobe-stocktake-v1', companyCode: 'cobedenim', branchId: input.branchId.toLowerCase(),
      createdAt: String(input.createdAt || ''), rows };
  }
  function fromReports(reports) {
    if (!Array.isArray(reports) || !reports.length) throw new Error('Hãy chọn ít nhất một báo cáo.');
    const branchId = reports[0].branchId;
    const rows = [];
    for (const r of reports) {
      if (r.branchId !== branchId) throw new Error('Các báo cáo phải thuộc cùng một chi nhánh.');
      if (r.status !== 'awaiting_misa_check' || r.reportType !== 'size_quantities' ||
          !['none', 'mismatched', 'failed'].includes(r.reconciliationStatus || 'none')) {
        throw new Error(`${r.reportCode || r.id}: chỉ nhận báo cáo số lượng từng size đã duyệt, chưa đối soát xong hoặc đang chạy.`);
      }
      if (!Array.isArray(r.payload?.items) || !r.payload.items.length) throw new Error('Báo cáo không có số lượng từng size.');
      for (const item of r.payload.items) rows.push({ sku: item.skuVariant, quantity: item.countedQty,
        reportCode: r.reportCode, revision: r.currentRevision });
    }
    return validateBundle({ schema: 'cobe-stocktake-v1', companyCode: 'cobedenim', branchId,
      createdAt: new Date().toISOString(), rows });
  }
  function fromText(text, branchId) {
    const clean = String(text || '').trim();
    if (clean.length > 300000) throw new Error('Dữ liệu quá lớn.');
    if (clean.startsWith('{')) return validateBundle(JSON.parse(clean));
    const lines = clean.split(/\r?\n/).filter(line => line.trim());
    if (/^(sku|mã sku)\t/i.test(lines[0] || '')) lines.shift();
    const rows = lines.map((line, index) => {
      const cells = line.split('\t');
      if (cells.length !== 2) throw new Error(`Dòng ${index + 1}: cần đúng 2 cột SKU và số lượng, ngăn bằng Tab.`);
      return { sku: cells[0], quantity: cells[1] };
    });
    return validateBundle({ schema: 'cobe-stocktake-v1', companyCode: 'cobedenim', branchId, rows });
  }
  function exactRecord(records, sku, read = (row, key) => row[key]) {
    const matches = records.filter(row => skuKey(read(row, 'SKUCode')) === skuKey(sku));
    if (matches.length !== 1 || !read(matches[0], 'InventoryItemID')) {
      throw new Error(`${sku}: không tìm được duy nhất một SKU khớp chính xác trong danh sách MISA.`);
    }
    return matches[0];
  }
  function baseUnit(units, itemId) {
    const matches = (Array.isArray(units) ? units : []).filter(u => u.InventoryItemID === itemId &&
      u.IsBaseUnit === true && u.Inactive === false && u.UnitID && Number(u.ConvertRate) === 1 && u.ConvertRateOperator === 'MUL');
    if (matches.length !== 1) throw new Error('Không xác định được đơn vị gốc đang hoạt động với hệ số 1.');
    return matches[0];
  }
  async function run(input, adapter, { overwrite = false, signal, onProgress = () => {} } = {}) {
    const bundle = validateBundle(input);
    const results = [];
    const check = () => { if (signal?.aborted) throw new Error('Đã dừng theo yêu cầu.'); };
    await adapter.prepare(bundle, check);
    for (const row of bundle.rows) {
      try {
        check();
        onProgress({ sku: row.sku, message: 'Đang chọn SKU và chờ đơn vị tính…', results: [...results] });
        const result = await adapter.fill(row, { overwrite, check });
        check();
        results.push({ sku: row.sku, quantity: row.quantity, status: result || 'filled' });
        onProgress({ sku: row.sku, message: 'Đã kiểm tra số lượng trên phiếu.', results: [...results] });
      } catch (error) {
        results.push({ sku: row.sku, status: 'stopped', message: String(error.message || error) });
        return { completed: false, results, remaining: bundle.rows.length - results.length,
          message: `${row.sku}: ${error.message || error} Kiểm tra dòng đang sửa trước khi chạy lại.` };
      }
    }
    return { completed: true, results, remaining: 0, message: 'Đã điền xong. Hãy kiểm tra phiếu rồi tự bấm Lưu / Xử lý trên MISA.' };
  }
  return { MAX_ROWS, skuKey, quantity, validateBundle, fromReports, fromText, exactRecord, baseUnit, run };
});
