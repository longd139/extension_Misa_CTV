(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.PartialDeliveryLineTools = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  const ORIGIN = 'https://tra-cuu-misa.pages.dev';
  function invoiceLineValue(line) {
    if (!line || line.invoiceValueKnown === false || line.totalAmount === null || line.totalAmount === undefined ||
        typeof line.totalAmount === 'boolean' || String(line.totalAmount).trim() === '') return null;
    const value = Number(line.totalAmount);
    return Number.isFinite(value) && value >= 0 ? value : null;
  }
  function productImage(products, sku) {
    const key = String(sku || '').trim().toUpperCase();
    const matches = (Array.isArray(products) ? products : []).filter(p =>
      (p.variants || []).some(v => String(v.skuVariant || '').trim().toUpperCase() === key));
    if (!key || matches.length !== 1 || !matches[0].imageUrl) return '';
    try {
      const url = new URL(matches[0].imageUrl, ORIGIN);
      if (url.protocol !== 'https:') return '';
      return url.href;
    } catch (_) { return ''; }
  }
  function returnUpdate(line, total) {
    if (!line || !Number.isSafeInteger(total) || total < 0 || total > line.sentQty) throw new Error('Số lượng hoàn phải là số nguyên từ 0 đến số đã gửi.');
    if (total < line.receivedQty || total < line.restockedQty) throw new Error('Không thể giảm số hoàn thấp hơn số shop đã nhận về/nhập kho.');
    return { lineId: line.lineId, acceptedQty: line.sentQty - total, returnExpectedQty: total };
  }
  async function fetchImages(skus, fetchFn = fetch) {
    if (!Array.isArray(skus) || skus.length > 100) throw new Error('Tối đa 100 SKU mỗi lượt lấy ảnh.');
    const images = {};
    for (const raw of [...new Set(skus)]) {
      if (typeof raw !== 'string' || !raw.trim() || raw.length > 128) continue;
      try {
        const response = await fetchFn(ORIGIN + '/api/products?limit=100&q=' + encodeURIComponent(raw.trim()), {
          credentials: 'omit', cache: 'no-store', signal: AbortSignal.timeout(10000)
        });
        if (!response.ok) { if (response.status === 429) break; continue; }
        const body = await response.json();
        if (body.success !== true) continue;
        const image = productImage(body.products, raw);
        if (image) images[raw] = image;
      } catch (_) { /* A missing/offline image must not prevent other product lookups or editing. */ }
    }
    return images;
  }
  return { invoiceLineValue, productImage, fetchImages, returnUpdate };
});
