// Read the selected POS customer model in MAIN world, without changing the POS or sending requests.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else factory().install(root);
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';
  function readSelectedCustomer(doc) {
    const field = doc.querySelector('[name="search-customer-input"]') || doc.querySelector('.customer-search');
    if (!field) return { found: false, reason: 'NO_CUSTOMER_FIELD' };
    const nameEl = field.querySelector('.text-weight-bold');
    const selectedName = nameEl ? String(nameEl.textContent || nameEl.innerText || '').trim() : '';
    if (!selectedName) return { found: false, reason: 'NO_CUSTOMER_SELECTED' };
    const candidates = new Map();
    function str(v) { return typeof v === 'string' ? v.trim() : ''; }
    function add(value) {
      if (Array.isArray(value)) { if (value.length === 1) add(value[0]); return; }
      if (typeof value === 'string') {
        if (/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value)) add({ CustomerID: value });
        return;
      }
      if (!value || typeof value !== 'object') return;
      const customerId = str(value.CustomerID || value.customerId || value.CustomerId || value.id || value.value);
      if (!customerId || customerId.length > 128 || /^0{8}-0{4}-0{4}-0{4}-0{12}$/.test(customerId)) return;
      const name = str(value.CustomerName || value.customerName || value.name || value.label) || selectedName;
      if (name.toLowerCase() !== selectedName.toLowerCase()) return;
      candidates.set(customerId, { found: true, customerId, name,
        tel: str(value.CustomerTel || value.Tel || value.tel || value.PhoneNumber),
        address: str(value.Address || value.CustomerAddress || value.address), source: 'selected_pos_model' });
    }
    // Scope to the actual selected q-select and known customer model properties on its ancestors.
    // Do not search lists/options by name: duplicate customer names must not pick an arbitrary ID.
    function inspect(component, isSelectedControl) {
      if (!component) return;
      const containers = [component.$props, component.$data, component.props, component.setupState];
      for (const container of containers) {
        if (!container) continue;
        if (isSelectedControl) for (const key of ['value', 'modelValue']) add(container[key]);
        for (const key of Object.keys(container)) {
          if (/^(selectedCustomer|currentCustomer|customer|customerInfo|customerSelected|selectedCustomerInfo)$/i.test(key)) add(container[key]);
        }
      }
    }
    const seen = new Set();
    let node = field;
    for (let depth = 0; node && depth < 5; depth++, node = node.parentElement) {
      let component = node.__vue__ || node.__vueParentComponent;
      for (let hop = 0; component && hop < 7; hop++) {
        if (seen.has(component)) break;
        seen.add(component);
        try { inspect(component, depth === 0 && hop === 0); } catch (_) {}
        component = component.$parent || component.parent;
      }
    }
    if (candidates.size !== 1) return { found: false, reason: candidates.size ? 'AMBIGUOUS_CUSTOMER_MODEL' : 'NO_SELECTED_CUSTOMER_MODEL' };
    return candidates.values().next().value;
  }
  function install(win) {
    if (win.origin === 'null' || !/^https?:\/\//.test(win.location.origin || '')) return;
    if (win.__CTV_CUSTOMER_CONTEXT_LOADED__) return;
    win.__CTV_CUSTOMER_CONTEXT_LOADED__ = true;
    win.addEventListener('message', (event) => {
      if (event.source !== win || event.origin !== win.location.origin || !event.data ||
          event.data.type !== '__CTV_READ_SELECTED_CUSTOMER__') return;
      const requestId = event.data.requestId;
      if (typeof requestId !== 'string' || requestId.length > 100) return;
      let customer;
      try { customer = readSelectedCustomer(win.document); }
      catch (_) { customer = { found: false, reason: 'CUSTOMER_MODEL_UNAVAILABLE' }; }
      win.postMessage({ type: '__CTV_SELECTED_CUSTOMER__', requestId, customer }, win.location.origin);
    });
  }
  return { readSelectedCustomer, install };
});
