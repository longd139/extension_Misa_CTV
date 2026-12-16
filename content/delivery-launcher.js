(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CTVDeliveryLauncher = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  function label(value) {
    return String(value || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/đ/g, 'd').replace(/\s+/g, ' ').trim();
  }
  function findAnchor(doc) {
    const valid = node => node.getClientRects().length && !node.closest('.pd-overlay, #menuScroll') &&
      ['hd luu tam', 'hoa don luu tam'].includes(label(node.textContent));
    const buttons = [...doc.querySelectorAll('button, [role="button"], .q-btn')].filter(valid);
    if (buttons.length === 1) return buttons[0];
    if (buttons.length > 1) return null;
    const leaves = [...doc.querySelectorAll('span, div')].filter(node =>
      !node.children.length && valid(node));
    if (leaves.length !== 1) return null;
    return leaves[0].closest('button, [role="button"], .q-btn, [tabindex]') || leaves[0].parentElement;
  }
  function mount(doc, onOpen, count) {
    const anchor = findAnchor(doc);
    if (!anchor || !anchor.parentElement) return false;
    // MISA nests the saved-invoice button inside a fixed 120px wrapper.
    // Insert beside its entire toolbar slot, not inside that narrow wrapper.
    const toolbar = anchor.closest('.misa-toolbar-left');
    let slot = anchor;
    if (toolbar) {
      while (slot.parentElement && slot.parentElement !== toolbar) slot = slot.parentElement;
      toolbar.classList.add('pd-has-delivery-launcher');
    } else {
      anchor.parentElement.classList.add('pd-delivery-actions-inline');
    }
    let button = doc.getElementById('pd-menu-item-partial');
    if (button && button.tagName !== 'BUTTON') { button.remove(); button = null; }
    if (!button) {
      button = doc.createElement('button');
      button.id = 'pd-menu-item-partial';
      button.type = 'button';
      button.className = 'pd-menu-item pd-topbar-launcher';
      button.title = 'Quản lý đơn Giao SG (Dữ liệu trên máy này)';
      button.setAttribute('aria-label', 'Mở quản lý Giao SG');
      button.innerHTML = '<span aria-hidden="true">📦</span><span>Giao SG</span><span id="pd-menu-badge-count" class="pd-menu-badge"></span>';
      button.addEventListener('click', event => { event.preventDefault(); event.stopPropagation(); onOpen(); });
    }
    if (slot.nextElementSibling !== button) slot.insertAdjacentElement('afterend', button);
    const badge = button.querySelector('#pd-menu-badge-count');
    const text = String(Math.max(0, Number(count) || 0));
    if (badge.textContent !== text) badge.textContent = text;
    badge.style.display = Number(count) > 0 ? 'inline-block' : 'none';
    return true;
  }
  return { label, findAnchor, mount };
});
