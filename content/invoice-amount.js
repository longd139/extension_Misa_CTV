(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CTVInvoiceAmount = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  function readFromPOS(doc) {
    const results = new Set();
    for (const label of doc.querySelectorAll('span, div, label')) {
      if (label.closest && label.closest('.pd-overlay, .ctv-invoice-modal-overlay')) continue;
      if (label.getClientRects && !label.getClientRects().length) continue;
      const direct = Array.from(label.childNodes || []).filter(n => n.nodeType === 3).map(n => n.textContent).join('').trim();
      if (direct !== 'Tổng tiền' && String(label.textContent || '').trim() !== 'Tổng tiền') continue;
      let child = label;
      let candidate = null;
      for (let level = 0; child.parentElement && level < 3; level++, child = child.parentElement) {
        const siblings = Array.from(child.parentElement.children || []).filter(n => n !== child &&
          !/badge|quantity|item-count/i.test(String(n.className || '')) &&
          !(n.querySelector && n.querySelector('.q-badge, [class*="badge"], [class*="quantity"]')));
        const money = siblings.map(node => {
          const raw = String(node.textContent || '').trim();
          const value = raw.replace(/\s*[đ₫]\s*$/i, '').trim();
          return { node, raw, value };
        }).filter(m => /^(?:\d+|\d{1,3}(?:[.,]\d{3})+)$/.test(m.value));
        // The count beside the label can be in a plain wrapper with no "badge" class.
        // Keep climbing to the actual total row; never stop at that first number.
        const plausible = money.filter(m => level > 0 || /[.,đ₫]/i.test(m.raw) || m.value === '0' ||
          /total|amount|money|price/i.test(String(m.node.className || '')));
        if (!plausible.length) continue;
        const chosen = plausible[plausible.length - 1];
        const amount = Number(chosen.value.replace(/[.,]/g, ''));
        if (Number.isSafeInteger(amount) && amount >= 0) candidate = amount;
      }
      if (candidate !== null) results.add(candidate);
    }
    if (results.size !== 1) throw new Error('Chưa đọc được tổng tiền hóa đơn hiện tại. Vui lòng nhập tiền hàng thủ công.');
    return results.values().next().value;
  }
  return { readFromPOS };
});
